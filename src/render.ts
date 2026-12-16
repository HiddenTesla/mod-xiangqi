// 整页重绘：棋盘、棋谱、状态栏与各面板的同步入口。
import { updateControls } from "./ai-turn";
import {
  renderAttackers,
  renderMarkers,
  renderPieces,
} from "./board-view";
import {
  syncEditBrush,
  syncEditFen,
  syncEditFlip,
  syncEditIssues,
  syncEditPalettes,
  syncEditRules,
} from "./edit-ui";
import { renderMoves } from "./moves-panel";
import {
  syncAdjudication,
  syncFavicon,
  syncResult,
  syncRulesPanel,
  syncSideLabels,
  updateStatus,
} from "./status";

export function render(): void {
  renderPieces();
  renderMarkers();
  renderAttackers();
  renderMoves();
  updateStatus();
  syncFavicon();
  syncResult();
  syncAdjudication();
  updateControls();
  syncRulesPanel();
  syncSideLabels();
  syncEditPalettes();
  syncEditBrush();
  syncEditFlip();
  syncEditFen();
  syncEditRules();
  syncEditIssues();
}
