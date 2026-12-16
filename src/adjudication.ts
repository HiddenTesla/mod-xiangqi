// 重复局面裁定：没有长将的重复局面规则复杂（国规/亚规不同），
// 本项目只识别局面并提示，胜负交给玩家选择红胜 / 黑胜 / 和棋。
import { cancelAi, cancelHint } from "./ai-turn";
import { adjudicationEl } from "./elements";
import { cancelMoveAnimation, scheduleEndSound } from "./move-animation";
import { render } from "./render";
import { state } from "./store";
import {
  END_ADJUDICATED_DRAW,
  END_ADJUDICATED_WIN,
  SIDE_BLACK,
  SIDE_RED,
} from "./types";
import type { Side } from "./types";

export type AdjudicationChoice = Side | "draw";

// 应用玩家的裁定结果并结束对局
export function resolveAdjudication(choice: AdjudicationChoice): void {
  if (!state.adjudication) return;
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  state.adjudication = false;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  if (choice === "draw") {
    state.winner = null;
    state.endReason = END_ADJUDICATED_DRAW;
  } else {
    state.winner = choice;
    state.endReason = END_ADJUDICATED_WIN;
  }
  scheduleEndSound();
  render();
}

// 裁定按钮：红胜 / 黑胜 / 和棋
export function setupAdjudication(): void {
  adjudicationEl.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>("[data-adjudicate]");
    if (!button) return;
    const value = button.dataset.adjudicate;
    if (value === "draw") {
      resolveAdjudication("draw");
    } else if (value === "red") {
      resolveAdjudication(SIDE_RED);
    } else if (value === "black") {
      resolveAdjudication(SIDE_BLACK);
    }
  });
}
