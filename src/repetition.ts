// 重复局面（三次）判定：长将自动判定，其余重复局面交给玩家裁定。
import { getPositionKey, isInCheck, otherSide, simulateMove } from "./rules";
import { cloneGrid, state } from "./store";
import { SIDE_BLACK, SIDE_RED } from "./types";
import type { GameRules, Grid, MoveRecord, Side } from "./types";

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

// 重复局面的判定结果：判和（双方长将），或判某一方负（单方面长将）
export type RepetitionOutcome =
  | { kind: "draw" }
  | { kind: "loss"; loser: Side };

export interface RepetitionAnalysis {
  // 当前局面是否已经出现三次
  triple: boolean;
  // 可自动判定的长将结果（null 表示没有长将或无法自动判定）
  outcome: RepetitionOutcome | null;
}

// 分析「棋谱末尾局面」是否重复三次，以及重复周期内是否属于长将。
// 纯函数：实际对局（analyzeCurrentRepetition）与导入棋谱的「校验」共用。
// - 双方每手都将军 → 双方长将，判和；
// - 一方每手将军、对方一次都没有将军 → 该方单方面长将，判负；
// - 其余三次重复 → triple=true / outcome=null，由玩家裁定。
export function analyzeRepetition(
  history: MoveRecord[],
  keys: string[],
  grid: Grid,
  rules: GameRules,
): RepetitionAnalysis {
  const none: RepetitionAnalysis = { triple: false, outcome: null };
  // 键与棋谱必须一一对应，否则（回放/导入过程中的中间状态）不判定
  if (keys.length !== history.length + 1) return none;

  const current = keys[keys.length - 1];
  const occurrences: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === current) occurrences.push(i);
  }
  // 出现不足三次：继续对局
  if (occurrences.length < 3) return none;

  const start = occurrences[0];
  const end = keys.length - 1;

  // 重建重复周期起点的局面，再逐手重演，记录每一手是否将军
  let board = cloneGrid(grid);
  for (let i = history.length - 1; i >= start; i--) {
    undoOnBoard(board, history[i]);
  }

  const gaveCheck: boolean[] = [];
  for (let i = start; i < end; i++) {
    const record = history[i];
    const next = simulateMove(board, record.from, record.to).grid;
    gaveCheck.push(isInCheck(next, otherSide(record.side), rules));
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
  const redAlways = alwaysChecks(redPlies);
  const blackAlways = alwaysChecks(blackPlies);

  const analysis: RepetitionAnalysis = { triple: true, outcome: null };
  if (redAlways && blackAlways) {
    analysis.outcome = { kind: "draw" };
  } else if (redAlways && neverChecks(blackPlies)) {
    analysis.outcome = { kind: "loss", loser: SIDE_RED };
  } else if (blackAlways && neverChecks(redPlies)) {
    analysis.outcome = { kind: "loss", loser: SIDE_BLACK };
  }
  return analysis;
}

// 当前实际对局的重复局面分析
export function analyzeCurrentRepetition(): RepetitionAnalysis {
  return analyzeRepetition(
    state.history,
    state.positionKeys,
    state.grid,
    state.rules,
  );
}
