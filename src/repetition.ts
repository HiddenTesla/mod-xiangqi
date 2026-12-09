// 重复局面（三次）判定：目前只实现单方面长将判负。
import { getPositionKey, isInCheck, otherSide, simulateMove } from "./rules";
import { cloneGrid, state } from "./store";
import { SIDE_BLACK, SIDE_RED } from "./types";
import type { Grid, MoveRecord, Side } from "./types";

export { getPositionKey };

// 在棋盘副本上撤销一步（供倒推出历史局面使用）
function undoOnBoard(board: Grid, record: MoveRecord): void {
  const piece = board[record.to.row][record.to.col];
  if (!piece) return;
  board[record.to.row][record.to.col] = record.captured;
  board[record.from.row][record.from.col] = piece;
}

// 从当前局面倒推每一手之后的局面键：keys[i] = 第 i 手走完时的局面（keys[0] = 开局前）
export function buildPositionKeys(
  history: MoveRecord[],
  grid: Grid,
  turn: Side,
): string[] {
  const board = cloneGrid(grid);
  const keys: string[] = new Array<string>(history.length + 1);
  keys[history.length] = getPositionKey(board, turn);
  for (let i = history.length - 1; i >= 0; i--) {
    undoOnBoard(board, history[i]);
    keys[i] = getPositionKey(board, history[i].side);
  }
  return keys;
}

// 当前局面第三次出现时，检查这段重复周期内是否有一方：
// 每手都在将军，而对方一次也没有将军 —— 是则该方单方面长将，判负。
// 返回长将方（判负方）；没有可判负的情况返回 null。
export function findPerpetualCheckLoser(): Side | null {
  const history = state.history;
  const keys = state.positionKeys;
  // 键与棋谱必须一一对应，否则（回放/导入过程中的中间状态）不判定
  if (keys.length !== history.length + 1) return null;

  const current = keys[keys.length - 1];
  const occurrences: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === current) occurrences.push(i);
  }
  // 出现不足三次：继续对局
  if (occurrences.length < 3) return null;

  const start = occurrences[0];
  const end = keys.length - 1;

  // 重建重复周期起点的局面，再逐手重演，记录每一手是否将军
  let board = cloneGrid(state.grid);
  for (let i = history.length - 1; i >= start; i--) {
    undoOnBoard(board, history[i]);
  }

  const gaveCheck: boolean[] = [];
  for (let i = start; i < end; i++) {
    const record = history[i];
    const next = simulateMove(board, record.from, record.to).grid;
    gaveCheck.push(isInCheck(next, otherSide(record.side), state.rules));
    board = next;
  }

  // 周期内某一方走过的所有手（相对 gaveCheck 的下标）
  const pliesOf = (side: Side): number[] => {
    const plies: number[] = [];
    for (let i = start; i < end; i++) {
      if (history[i].side === side) plies.push(i - start);
    }
    return plies;
  };

  const alwaysChecks = (plies: number[]): boolean =>
    plies.length > 0 && plies.every((ply) => gaveCheck[ply]);
  const neverChecks = (plies: number[]): boolean =>
    plies.every((ply) => !gaveCheck[ply]);

  const redPlies = pliesOf(SIDE_RED);
  const blackPlies = pliesOf(SIDE_BLACK);

  if (alwaysChecks(redPlies) && neverChecks(blackPlies)) return SIDE_RED;
  if (alwaysChecks(blackPlies) && neverChecks(redPlies)) return SIDE_BLACK;
  return null;
}
