// 落子与悔棋：维护棋谱、行棋方与终局判定。
import { cancelAi, cancelHint, isAiSide, maybeRunAi } from "./ai-turn";
import { clearHintTimer } from "./hint-hover";
import {
  cancelMoveAnimation,
  scheduleEndSound,
  scheduleMoveSound,
  startMoveAnimation,
} from "./move-animation";
import { render } from "./render";
import { endReplay } from "./replay";
import { isInCheck, otherSide, getPositionKey } from "./rules";
import { evaluatePosition } from "./status";
import { edit, resetTerminalEffect, state } from "./store";
import {
  SIDE_BLACK,
  SIDE_NEUTRAL,
  SIDE_RED,
  PIECE_GENERAL,
  END_CAPTURE,
} from "./types";
import type { Cell } from "./types";

export function makeMove(from: Cell, to: Cell): void {
  const piece = state.grid[from.row][from.col];
  if (!piece || piece.side === SIDE_NEUTRAL) return;

  cancelHint();
  // 新的一步：允许将杀/欠行特效重新播放
  resetTerminalEffect();

  const captured = state.grid[to.row][to.col];
  state.history.push({
    side: piece.side,
    type: piece.type,
    from: { col: from.col, row: from.row },
    to: { col: to.col, row: to.row },
    captured,
  });

  state.grid[from.row][from.col] = null;
  piece.col = to.col;
  piece.row = to.row;
  state.grid[to.row][to.col] = piece;
  // 行棋动画（无动画等级下直接取消）与落子音效
  startMoveAnimation(piece, from, to);

  state.lastMove = { from, to };
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  clearHintTimer();
  state.turn = otherSide(state.turn);
  // 记录走完后的局面键，供重复局面（三次）判定
  state.positionKeys.push(getPositionKey(state.grid, state.turn));

  if (captured && captured.type === PIECE_GENERAL) {
    // 正常对局中不会出现，作为兜底
    state.winner = piece.side;
    state.endReason = END_CAPTURE;
  } else {
    evaluatePosition();
  }
  scheduleMoveSound(
    state.check && state.endReason !== "checkmate"
      ? "check"
      : captured
        ? "capture"
        : "move",
  );
  scheduleEndSound();

  render();
  maybeRunAi();
}

// 回退一步棋；没有可悔的棋时返回 false
function undoLastPly(): boolean {
  const record = state.history.pop();
  if (!record) return false;

  const piece = state.grid[record.to.row][record.to.col];
  if (piece) {
    state.grid[record.to.row][record.to.col] = record.captured;
    piece.col = record.from.col;
    piece.row = record.from.row;
    state.grid[record.from.row][record.from.col] = piece;
  }

  state.turn = record.side;
  state.winner = null;
  state.endReason = null;
  // 逐步回退局面键（与棋谱保持等长 + 1）
  state.positionKeys.length = state.history.length + 1;
  return true;
}

// 悔棋：回退最近一步；人机对局时一直退到人类行棋方，
// 避免退一步后 AI 立刻把棋走回去。
export function undoMove(): void {
  if (edit.active) return;
  // 回放中悔棋：先回到实时对局，再回退一步
  if (state.replay) endReplay();
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  resetTerminalEffect();
  if (!undoLastPly()) return;

  const anyHuman = !isAiSide(SIDE_RED) || !isAiSide(SIDE_BLACK);
  while (anyHuman && state.history.length > 0 && isAiSide(state.turn)) {
    undoLastPly();
  }

  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  clearHintTimer();
  state.adjudication = false;

  const previous = state.history[state.history.length - 1];
  state.lastMove = previous
    ? { from: { ...previous.from }, to: { ...previous.to } }
    : null;

  state.check = isInCheck(state.grid, state.turn, state.rules);
  render();
  maybeRunAi();
}
