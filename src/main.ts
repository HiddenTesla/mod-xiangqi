// 入口：装配各模块并注册页面事件。
import "./style.css";
import {
  applyAiConfig,
  cancelAi,
  maybeRunAi,
  openAiDialog,
  requestHint,
  setSideAi,
} from "./ai-turn";
import { setupBoard, toggleBoardFlip } from "./board-view";
import {
  handleBoardPointerDown,
  handlePalettePointerDown,
  handlePointerEnd,
  handlePointerMove,
} from "./drag";
import {
  closePieceMenu,
  exitEditMode,
  handleFenConfirm,
  openFenDialog,
  openPieceMenu,
  setupEditPanel,
  setupPieceMenu,
  startEdit,
  updateEditLayout,
} from "./edit-mode";
import { setupUnloadGuard } from "./edit-validation";
import {
  boardEl,
  boardSideBottomEl,
  boardSideTopEl,
  editPalettesEl,
  fenConfirmBtn,
  hintButton,
  undoButton,
} from "./elements";
import { applyFont, getStoredFontId } from "./fonts";
import { cellFromEvent } from "./geometry";
import {
  handleBoardClick,
  handleBoardLeave,
  handleBoardMove,
} from "./interaction";
import { setupMenuBar } from "./menu";
import { undoMove } from "./moves";
import { setupNotationStyles, syncNotationButtons } from "./moves-panel";
import {
  openNewGameDialog,
  resetGame,
  setupNewGameDialog,
} from "./new-game";
import type { NotationStyle } from "./notation";
import { render } from "./render";
import {
  setMoveAnimation,
  syncMoveAnimationMenu,
  syncSoundMenu,
  toggleSound,
} from "./settings";
import { unlockAudio } from "./sound";
import { evaluatePosition } from "./status";
import { edit, state } from "./store";
import { SIDE_BLACK, SIDE_RED } from "./types";

// 切换记谱方式：只影响显示，历史记录里不存文本
function setNotationStyle(style: NotationStyle): void {
  if (state.notationStyle === style) return;
  state.notationStyle = style;
  syncNotationButtons();
  // 整页重绘：提示标签按新记谱方式重新生成
  render();
}

setupEditPanel();
setupPieceMenu();
setupBoard();
setupNotationStyles(setNotationStyle);
render();
syncNotationButtons();
maybeRunAi();

window.addEventListener("resize", updateEditLayout);
setupUnloadGuard();
// 首次用户交互时解锁音频（自动播放策略）
document.addEventListener("pointerdown", unlockAudio, {
  capture: true,
  once: true,
});
document.addEventListener("keydown", unlockAudio, { capture: true, once: true });

boardEl.addEventListener("click", handleBoardClick);
boardEl.addEventListener("mousemove", handleBoardMove);
boardEl.addEventListener("mouseleave", handleBoardLeave);
boardEl.addEventListener("pointerdown", handleBoardPointerDown);
editPalettesEl.addEventListener("pointerdown", handlePalettePointerDown);
document.addEventListener("pointermove", handlePointerMove);
document.addEventListener("pointerup", handlePointerEnd);
document.addEventListener("pointercancel", handlePointerEnd);
boardEl.addEventListener("contextmenu", (event) => {
  if (!edit.active) return;
  event.preventDefault();
  const cell = cellFromEvent(event);
  if (!cell) {
    closePieceMenu();
    return;
  }
  openPieceMenu(cell, event.clientX, event.clientY);
});
undoButton.addEventListener("click", undoMove);
hintButton.addEventListener("click", requestHint);
for (const el of [boardSideTopEl, boardSideBottomEl]) {
  el.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>(".board-side__mode");
    if (!button) return;
    const side = el.dataset.side;
    if (side !== SIDE_RED && side !== SIDE_BLACK) return;
    setSideAi(side, button.dataset.aiMode === "ai");
  });
}
fenConfirmBtn.addEventListener("click", handleFenConfirm);
setupNewGameDialog();

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() !== "z") return;
  // 对话框打开或编辑局面时不拦截
  if (edit.active) return;
  if (document.querySelector("dialog[open]")) return;
  event.preventDefault();
  undoMove();
});

applyFont(getStoredFontId());
setupMenuBar({
  undo: undoMove,
  newGame: openNewGameDialog,
  aiSettings: openAiDialog,
  editPosition: startEdit,
  exportFen: () => openFenDialog("export"),
  flipBoard: toggleBoardFlip,
  setMoveAnimation,
  toggleSound,
});
syncMoveAnimationMenu();
syncSoundMenu();

if (import.meta.env.DEV) {
  // 开发期调试入口，便于构造将死 / 困毙局面
  Object.assign(window, {
    __xiangqi: {
      state,
      render,
      evaluatePosition,
      resetGame,
      undoMove,
      startEdit,
      exitEditMode,
      toggleBoardFlip,
      applyAiConfig,
      cancelAi,
      requestHint,
      setMoveAnimation,
      toggleSound,
    },
  });
}
