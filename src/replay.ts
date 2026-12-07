// 对局回放：把棋盘还原到棋谱中任意一步之后的局面。
import { cancelAi, cancelHint, maybeRunAi } from "./ai-turn";
import { clearHintTimer } from "./hint-hover";
import { cancelMoveAnimation } from "./move-animation";
import { formatHistory } from "./notation";
import { render } from "./render";
import { otherSide } from "./rules";
import { evaluatePosition } from "./status";
import { cloneGrid, edit, resetTerminalEffect, state } from "./store";
import type { MovesView } from "./moves-panel";
import type { FormattedMove } from "./notation";
import type { Cell, EndReason, Grid, MoveRecord, Side } from "./types";

interface ReplayFrame {
  grid: Grid;
  turn: Side;
}

// 进入回放前的实时对局快照，退出回放时原样恢复
interface ReplaySnapshot {
  grid: Grid;
  turn: Side;
  history: MoveRecord[];
  lastMove: { from: Cell; to: Cell } | null;
  check: boolean;
  winner: Side | null;
  endReason: EndReason | null;
}

let frames: ReplayFrame[] | null = null;
let snapshot: ReplaySnapshot | null = null;
// 完整棋谱的记谱文本（含当前步之后的着法），供棋谱面板整份显示
let viewMoves: FormattedMove[] | null = null;

function cloneRecord(record: MoveRecord): MoveRecord {
  return {
    side: record.side,
    type: record.type,
    from: { ...record.from },
    to: { ...record.to },
    captured: record.captured ? { ...record.captured } : null,
  };
}

// 按棋谱从当前局面倒推，得到开局前的局面（导出棋谱时也用到）
export function findStartPosition(
  history: MoveRecord[],
  grid: Grid,
  turn: Side,
): { grid: Grid; turn: Side } {
  const replay = cloneGrid(grid);
  let startTurn = turn;

  for (let i = history.length - 1; i >= 0; i -= 1) {
    const record = history[i];
    const piece = replay[record.to.row][record.to.col];
    replay[record.to.row][record.to.col] = record.captured
      ? { ...record.captured }
      : null;
    if (piece) {
      piece.col = record.from.col;
      piece.row = record.from.row;
      replay[record.from.row][record.from.col] = piece;
    }
    startTurn = record.side;
  }

  return { grid: replay, turn: startTurn };
}

// 正向重演一遍，得到开局前以及每一步之后的局面
function buildFrames(history: MoveRecord[], grid: Grid): ReplayFrame[] {
  const start = findStartPosition(history, grid, state.turn);
  const result: ReplayFrame[] = [start];
  let current = start.grid;

  for (const record of history) {
    const next = cloneGrid(current);
    const piece = next[record.from.row][record.from.col];
    if (piece) {
      next[record.from.row][record.from.col] = null;
      piece.col = record.to.col;
      piece.row = record.to.row;
      next[record.to.row][record.to.col] = piece;
    }
    result.push({ grid: next, turn: otherSide(record.side) });
    current = next;
  }

  return result;
}

// 进入回放：保存实时对局快照，并停掉 AI / 提示 / 动画
function beginReplay(): void {
  const history = state.history;
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  clearHintTimer();
  resetTerminalEffect();

  snapshot = {
    grid: cloneGrid(state.grid),
    turn: state.turn,
    history: history.map(cloneRecord),
    lastMove: state.lastMove
      ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } }
      : null,
    check: state.check,
    winner: state.winner,
    endReason: state.endReason,
  };
  frames = buildFrames(history, state.grid);
  // 在切走局面之前先把整份棋谱记谱算好
  viewMoves = formatHistory(history, state.grid);

  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
}

// 显示第 ply 步之后的局面（ply = 0 表示开局前）
function showFrame(ply: number): void {
  if (!frames || !snapshot) return;

  const frame = frames[ply];
  state.grid = cloneGrid(frame.grid);
  state.turn = frame.turn;
  // state.history 只保留到当前步，与棋盘、状态栏保持一致；
  // 棋谱面板另外用 getReplayView() 显示完整棋谱
  state.history = snapshot.history.slice(0, ply);
  state.lastMove =
    ply > 0
      ? {
          from: { ...snapshot.history[ply - 1].from },
          to: { ...snapshot.history[ply - 1].to },
        }
      : null;
  state.check = false;
  state.winner = null;
  state.endReason = null;
  state.replay = { ply, total: frames.length - 1 };

  resetTerminalEffect();
  evaluatePosition();
  render();
}

// 退出回放：恢复实时对局（不自动启动 AI，由调用方决定）
export function endReplay(): void {
  if (!state.replay) return;

  const saved = snapshot;
  frames = null;
  snapshot = null;
  viewMoves = null;
  state.replay = null;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;

  if (saved) {
    state.grid = saved.grid;
    state.turn = saved.turn;
    state.history = saved.history;
    state.lastMove = saved.lastMove;
    state.check = saved.check;
    state.winner = saved.winner;
    state.endReason = saved.endReason;
  }

  render();
}

// 丢弃回放状态且不恢复局面（重新开局时使用）
export function discardReplay(): void {
  frames = null;
  snapshot = null;
  viewMoves = null;
  state.replay = null;
}

// 棋谱面板用：回放时提供完整着法列表与当前步数
export function getReplayView(): MovesView | null {
  if (!state.replay || !snapshot || !viewMoves) return null;
  return { history: snapshot.history, moves: viewMoves, ply: state.replay.ply };
}

// 点击棋谱中的某一步：把棋盘切到这一步之后的局面。
// 点击已显示的一步或最后一步则返回实时对局。
export function previewPly(ply: number): void {
  // 编辑局面时棋谱不属于当前局面，不参与回看
  if (edit.active) return;
  if (!state.replay) {
    if (ply < 0 || ply >= state.history.length) return;
    beginReplay();
  }
  if (!frames) return;

  const total = frames.length - 1;
  // 已经在最前面（含 imported 棋谱的开局前局面）就不再退
  if (ply < 0) return;
  const target = Math.min(ply, total);
  if (target === total || target === state.replay?.ply) {
    endReplay();
    // 回到实时局面后，若轮到 AI 则重新开始思考
    maybeRunAi();
    return;
  }

  showFrame(target);
}
