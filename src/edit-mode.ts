// 编辑局面：进入/退出编辑、清空/初始/交换、右键菜单、FEN 导入导出与布局。
import { cancelAi, cancelHint, maybeRunAi } from "./ai-turn";
import { COLS, ROWS, createInitialPosition, createPiece } from "./board";
import { toggleBoardFlip } from "./board-view";
import { ARIA, PIECE_ID_PREFIX } from "./constants";
import { setupEditPalette, syncEditBrush } from "./edit-ui";
import { getEditIssues, needsConfirmBeforeReset } from "./edit-validation";
import {
  boardColEl,
  boardEl,
  confirmDialog,
  confirmMessageEl,
  editCancelBtn,
  editClearBtn,
  editDoneBtn,
  editEraseBtn,
  editFenInput,
  editFlipBtn,
  editInitialBtn,
  editLoadFenBtn,
  editPanel,
  editSwapBtn,
  editTurnButtons,
  fenConfirmBtn,
  fenCheckBtn,
  fenDialog,
  fenErrorEl,
  fenFormatsEl,
  fenHintEl,
  fenResultEl,
  fenTextEl,
  fenTitleEl,
  gameEl,
  gameMainEl,
} from "./elements";
import { parseFen, toFen } from "./fen";
import {
  EXPORT_FORMATS,
  EXPORT_FORMAT_NAMES,
  exportRecord,
} from "./game-export";
import type { ExportFormat } from "./game-export";
import { clearHintTimer } from "./hint-hover";
import { cancelMoveAnimation } from "./move-animation";
import { render } from "./render";
import { endReplay } from "./replay";
import { createGrid, getPositionKey, isInCheck, otherSide } from "./rules";
import { evaluatePosition } from "./status";
import {
  boardFlipped,
  cloneGrid,
  edit,
  resetTerminalEffect,
  SIDE_NAMES,
  state,
} from "./store";
import {
  NEUTRAL_PIECE_TYPES,
  PIECE_DUN,
  PIECE_GENERAL,
  PIECE_TYPES,
  PIECE_YONG,
  SIDE_BLACK,
  SIDE_NEUTRAL,
  SIDE_RED,
} from "./types";
import type {
  Cell,
  Grid,
  NeutralPieceType,
  PieceSide,
  PieceType,
  PlayerPieceType,
  Side,
} from "./types";

let editPieceSeq = 0;

// 在交叉点放置/擦除棋子，不做任何合法性校验
export function editCell(cell: Cell, forceErase = false): void {
  if (!edit.active) return;
  const brush = edit.brush;
  if (forceErase || brush.kind === "erase") {
    state.grid[cell.row][cell.col] = null;
  } else {
    const id = `${PIECE_ID_PREFIX.edit}${++editPieceSeq}`;
    state.grid[cell.row][cell.col] =
      brush.side === SIDE_NEUTRAL
        ? createPiece(SIDE_NEUTRAL, brush.type, cell.col, cell.row, id)
        : createPiece(brush.side, brush.type, cell.col, cell.row, id);
  }
  render();
}

// 在交叉点放置指定棋子（右键菜单 / 棋盒拖放共用），不做合法性校验
export function placeEditPiece(
  cell: Cell,
  side: PieceSide,
  type: PieceType,
): void {
  const id = `${PIECE_ID_PREFIX.edit}${++editPieceSeq}`;
  state.grid[cell.row][cell.col] =
    side === SIDE_NEUTRAL
      ? createPiece(
          SIDE_NEUTRAL,
          type as NeutralPieceType,
          cell.col,
          cell.row,
          id,
        )
      : createPiece(side, type as PlayerPieceType, cell.col, cell.row, id);
  render();
}

export function setupEditPanel(): void {
  setupEditPalette();
  setupExportFormats();

  editEraseBtn.addEventListener("click", () => {
    edit.brush = { kind: "erase" };
    syncEditBrush();
  });

  editClearBtn.addEventListener("click", () => {
    void clearBoard();
  });

  editInitialBtn.addEventListener("click", () => {
    void resetToInitial();
  });

  editFlipBtn.addEventListener("click", () => {
    toggleBoardFlip();
  });
  editSwapBtn.addEventListener("click", swapSides);

  editLoadFenBtn.addEventListener("click", () => openFenDialog("import"));
  editFenInput.addEventListener("focus", () => editFenInput.select());
  fenCheckBtn.addEventListener("click", handleFenCheck);
  fenTextEl.addEventListener("input", clearFenMessages);

  for (const option of editTurnButtons) {
    option.addEventListener("click", () => {
      if (!edit.active) return;
      const side = option.dataset.editTurn;
      if (side !== SIDE_RED && side !== SIDE_BLACK) return;
      state.turn = side;
      render();
    });
  }

  editCancelBtn.addEventListener("click", () => exitEditMode(false));
  editDoneBtn.addEventListener("click", () => exitEditMode(true));
}

// ---------- 右键菜单：放置 / 擦除 ----------

let pieceMenuEl: HTMLElement | null = null;
let pieceMenuBackdropEl: HTMLElement | null = null;
let pieceMenuCell: Cell | null = null;

// 右键菜单：在该交叉点放置任意红/黑棋子，或擦除
export function setupPieceMenu(): void {
  const backdrop = document.createElement("div");
  backdrop.className = "piece-menu-backdrop";
  backdrop.hidden = true;
  backdrop.addEventListener("click", closePieceMenu);
  backdrop.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    closePieceMenu();
  });
  document.body.append(backdrop);
  pieceMenuBackdropEl = backdrop;

  const menu = document.createElement("div");
  menu.className = "piece-menu";
  menu.id = "piece-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute(ARIA.label, "在该点放置棋子或擦除");
  menu.hidden = true;
  menu.addEventListener("contextmenu", (event) => event.preventDefault());

  const addPieceButton = (
    row: HTMLElement,
    side: PieceSide,
    type: PieceType,
    label: string,
    title: string,
  ): void => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `edit-piece edit-piece--${side}`;
    button.textContent = label;
    button.title = title;
    button.dataset.side = side;
    button.dataset.type = type;
    button.addEventListener("click", () => {
      if (!pieceMenuCell) return;
      placeEditPiece(pieceMenuCell, side, type);
      closePieceMenu();
    });
    row.append(button);
  };

  // 黑方在上、红方在下，与棋盘/棋盒顺序一致（翻转时由 CSS 反转）
  for (const side of [SIDE_BLACK, SIDE_RED] as const) {
    const row = document.createElement("div");
    row.className = `piece-menu__row piece-menu__row--${side}`;
    for (const type of PIECE_TYPES) {
      const { label } = createPiece(side, type, 0, 0, PIECE_ID_PREFIX.menu);
      addPieceButton(row, side, type, label, `${SIDE_NAMES[side]}${label}`);
    }
    menu.append(row);

    // 中立棋子在红黑之间单独占一行
    if (side === SIDE_BLACK) {
      const neutralRow = document.createElement("div");
      neutralRow.className = "piece-menu__row piece-menu__row--neutral";
      for (const type of NEUTRAL_PIECE_TYPES) {
        const { label } = createPiece(
          SIDE_NEUTRAL,
          type,
          0,
          0,
          PIECE_ID_PREFIX.menu,
        );
        addPieceButton(
          neutralRow,
          SIDE_NEUTRAL,
          type,
          label,
          type === PIECE_YONG ? "俑·中立，可被双方吃掉" : "墩·中立，不可被吃",
        );
      }
      menu.append(neutralRow);
    }
  }

  const erase = document.createElement("button");
  erase.type = "button";
  erase.className = "piece-menu__erase";
  erase.textContent = "擦除该点";
  erase.addEventListener("click", () => {
    if (!pieceMenuCell) return;
    state.grid[pieceMenuCell.row][pieceMenuCell.col] = null;
    closePieceMenu();
    render();
  });
  menu.append(erase);

  document.body.append(menu);
  pieceMenuEl = menu;

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !pieceMenuEl || pieceMenuEl.hidden) return;
    event.preventDefault();
    closePieceMenu();
  });
  window.addEventListener("resize", closePieceMenu);
  window.addEventListener("scroll", closePieceMenu, true);
}

// 在鼠标位置打开菜单，并限制在视口内
export function openPieceMenu(
  cell: Cell,
  clientX: number,
  clientY: number,
): void {
  if (!pieceMenuEl || !pieceMenuBackdropEl) return;
  pieceMenuCell = cell;
  pieceMenuEl.classList.toggle("is-flipped", boardFlipped);
  pieceMenuBackdropEl.hidden = false;
  pieceMenuEl.hidden = false;

  const rect = pieceMenuEl.getBoundingClientRect();
  const margin = 8;
  const x = Math.max(
    margin,
    Math.min(clientX, window.innerWidth - rect.width - margin),
  );
  const y = Math.max(
    margin,
    Math.min(clientY, window.innerHeight - rect.height - margin),
  );
  pieceMenuEl.style.left = `${x}px`;
  pieceMenuEl.style.top = `${y}px`;
  pieceMenuEl.querySelector<HTMLElement>("button")?.focus();
}

export function closePieceMenu(): void {
  pieceMenuCell = null;
  if (pieceMenuEl) pieceMenuEl.hidden = true;
  if (pieceMenuBackdropEl) pieceMenuBackdropEl.hidden = true;
  const active = document.activeElement;
  if (active instanceof HTMLElement && pieceMenuEl?.contains(active)) {
    active.blur();
  }
}

// ---------- 编辑模式 ----------

// 进入编辑模式：记录快照，清除行棋相关状态
export function startEdit(): void {
  if (edit.active) return;
  // 回放中进入编辑：先回到实时对局再快照
  if (state.replay) endReplay();
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  resetTerminalEffect();
  clearHintTimer();
  edit.snapshot = {
    grid: cloneGrid(state.grid),
    turn: state.turn,
    history: state.history.map((record) => ({
      ...record,
      from: { ...record.from },
      to: { ...record.to },
    })),
    lastMove: state.lastMove
      ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } }
      : null,
    check: state.check,
    winner: state.winner,
    endReason: state.endReason,
    rules: { ...state.rules },
    positionKeys: [...state.positionKeys],
    adjudication: state.adjudication,
  };

  edit.active = true;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  state.lastMove = null;
  state.check = false;
  state.winner = null;
  state.endReason = null;
  state.adjudication = false;

  gameEl.classList.add("is-editing");
  editPanel.hidden = false;
  updateEditLayout();
  render();
}

// 页面够宽时把编辑面板放到棋盘左侧，太窄（页面瘦长）时仍放在下方
export function updateEditLayout(): void {
  // 窄屏下主区域已改为上下堆叠，编辑面板保持在棋盘下方
  const stacked = getComputedStyle(gameMainEl).flexDirection === "column";
  if (!edit.active || stacked) {
    gameEl.classList.remove("is-edit-left");
    return;
  }

  const gameStyle = getComputedStyle(gameEl);
  const editWidth = parseFloat(gameStyle.getPropertyValue("--edit-w")) || 268;
  const movesWidth = parseFloat(gameStyle.getPropertyValue("--moves-w")) || 232;
  const horizontalPadding =
    parseFloat(gameStyle.paddingLeft) + parseFloat(gameStyle.paddingRight);
  const mainGap = parseFloat(getComputedStyle(gameMainEl).columnGap) || 0;
  const columnGap = parseFloat(getComputedStyle(boardColEl).columnGap) || 0;

  // 左侧编辑栏 + 棋盘 + 棋谱面板 + 各列间距 + 页面左右内边距
  const needed =
    editWidth +
    columnGap +
    boardEl.getBoundingClientRect().width +
    mainGap +
    movesWidth +
    horizontalPadding;

  gameEl.classList.toggle(
    "is-edit-left",
    needed <= document.documentElement.clientWidth,
  );
}

// 仅关闭编辑界面，不处理局面（供直接覆盖局面的场景使用）
export function deactivateEdit(): void {
  if (!edit.active) return;
  closePieceMenu();
  edit.active = false;
  edit.snapshot = null;
  editPanel.hidden = true;
  gameEl.classList.remove("is-editing");
  gameEl.classList.remove("is-edit-left");
}

// 结束编辑：save=true 保留摆好的局面并清空棋谱，否则恢复到编辑前
export function exitEditMode(save: boolean): void {
  if (!edit.active) return;
  // 局面不满足限制时不允许完成（与按钮禁用双重保险）
  if (save && getEditIssues().length > 0) return;
  const snapshot = edit.snapshot;
  // 摆好的局面可能本身就是将杀/欠行，需要重新播特效
  resetTerminalEffect();
  deactivateEdit();

  if (save) {
    state.history = [];
    state.lastMove = null;
    state.selected = null;
    state.moves = [];
    state.hint = null;
    state.winner = null;
    state.endReason = null;
    state.adjudication = false;
    state.check = isInCheck(state.grid, state.turn, state.rules);
    // 编辑后的局面与旧棋谱无关，局面键从头开始
    state.positionKeys = [getPositionKey(state.grid, state.turn)];
    // 摆好的局面若先行方已被将死（或欠行判负/判和），立即按终局处理
    evaluatePosition();
  } else if (snapshot) {
    state.grid = snapshot.grid;
    state.turn = snapshot.turn;
    state.history = snapshot.history;
    state.positionKeys = snapshot.positionKeys;
    state.adjudication = snapshot.adjudication;
    state.lastMove = snapshot.lastMove;
    state.check = snapshot.check;
    state.winner = snapshot.winner;
    state.endReason = snapshot.endReason;
    state.rules = snapshot.rules;
    state.selected = null;
    state.moves = [];
    state.hint = null;
  }

  render();
  maybeRunAi();
}

// 通用确认框：返回用户是否点击了「确定」
function confirmAction(message: string): Promise<boolean> {
  confirmMessageEl.textContent = message;
  confirmDialog.returnValue = "";
  confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmDialog.addEventListener(
      "close",
      () => resolve(confirmDialog.returnValue === "confirm"),
      { once: true },
    );
  });
}

// 清空棋盘：保留双方将/帥在原位
async function clearBoard(): Promise<void> {
  if (!edit.active) return;
  if (needsConfirmBeforeReset()) {
    const ok = await confirmAction(
      "当前局面与初始局面差异较大，确定清空棋盘吗？清空后将只保留双方将/帥。",
    );
    if (!ok) return;
  }

  for (const row of state.grid) row.fill(null);
  const centerCol = 4;
  state.grid[0][centerCol] = createPiece(
    SIDE_BLACK,
    PIECE_GENERAL,
    centerCol,
    0,
    `${PIECE_ID_PREFIX.edit}${++editPieceSeq}`,
  );
  state.grid[ROWS - 1][centerCol] = createPiece(
    SIDE_RED,
    PIECE_GENERAL,
    centerCol,
    ROWS - 1,
    `${PIECE_ID_PREFIX.edit}${++editPieceSeq}`,
  );
  render();
}

// 在编辑中恢复初始局面
async function resetToInitial(): Promise<void> {
  if (!edit.active) return;
  if (needsConfirmBeforeReset()) {
    const ok = await confirmAction(
      "当前局面与初始局面差异较大，确定恢复初始局面吗？",
    );
    if (!ok) return;
  }

  state.grid = createGrid(createInitialPosition());
  render();
}

// 交换：红黑双方互换——棋子换成对方同兵种，同时以棋盘中心旋转 180°，
// 让双方仍各自位于自己的半场/九宫，避免产生非标局面。
function swapSides(): void {
  if (!edit.active) return;
  clearHintTimer();
  cancelMoveAnimation();

  const next: Grid = state.grid.map((row) => row.map(() => null));
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = state.grid[row][col];
      if (!piece) continue;
      const targetRow = ROWS - 1 - row;
      const targetCol = COLS - 1 - col;
      // 中立棋子不换边，只随棋盘一起旋转 180°
      next[targetRow][targetCol] =
        piece.side === SIDE_NEUTRAL
          ? createPiece(
              SIDE_NEUTRAL,
              piece.type,
              targetCol,
              targetRow,
              piece.id,
            )
          : createPiece(
              otherSide(piece.side),
              piece.type,
              targetCol,
              targetRow,
              piece.id,
            );
    }
  }

  state.grid = next;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  render();
}

// 编辑模式下载入的 FEN：替换编辑中的局面，仍留在编辑状态
function loadIntoEdit(grid: Grid, turn: Side): void {
  if (!edit.active) return;
  clearHintTimer();
  cancelMoveAnimation();
  state.grid = grid;
  state.turn = turn;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  state.lastMove = null;
  state.check = false;
  render();
}

// ---------- FEN 对话框 ----------

type FenMode = "export" | "import";

let fenMode: FenMode = "export";
let fenButtonTimer = 0;
// 导出格式：FEN / FEN + 着法 / PGN
let exportFormat: ExportFormat = "fen";
const exportFormatButtons: HTMLButtonElement[] = [];

// 标准开局的 FEN，用于判断「标准开局 / 自定义局面」
const INITIAL_FEN = toFen(createGrid(createInitialPosition()), SIDE_RED);

function clearFenMessages(): void {
  fenErrorEl.textContent = "";
  fenErrorEl.hidden = true;
  fenResultEl.textContent = "";
  fenResultEl.hidden = true;
}

// 「校验」成功后的局面摘要（只检查 FEN 格式，与导入一致）
function describeFen(grid: Grid, turn: Side): string[] {
  const counts: Record<Side, number> = { [SIDE_RED]: 0, [SIDE_BLACK]: 0 };
  const generals: Record<Side, number> = { [SIDE_RED]: 0, [SIDE_BLACK]: 0 };
  const neutrals: Record<NeutralPieceType, number> = {
    [PIECE_YONG]: 0,
    [PIECE_DUN]: 0,
  };

  for (const row of grid) {
    for (const piece of row) {
      if (!piece) continue;
      if (piece.side === SIDE_NEUTRAL) {
        neutrals[piece.type] += 1;
        continue;
      }
      counts[piece.side] += 1;
      if (piece.type === PIECE_GENERAL) generals[piece.side] += 1;
    }
  }

  const neutralTotal = neutrals[PIECE_YONG] + neutrals[PIECE_DUN];
  const lines = [
    "✓ FEN 格式有效",
    `局面：${toFen(grid, turn) === INITIAL_FEN ? "标准开局" : "自定义局面"}`,
    `走子方：${SIDE_NAMES[turn]}先行`,
    `棋子：红 ${counts[SIDE_RED]} · 黑 ${counts[SIDE_BLACK]}${
      neutralTotal > 0
        ? ` · 中立 俑 ${neutrals[PIECE_YONG]} 墩 ${neutrals[PIECE_DUN]}`
        : ""
    }`,
  ];

  if (generals[SIDE_RED] === 0) lines.push("注意：没有红方帅");
  else if (generals[SIDE_RED] > 1) {
    lines.push(`注意：有 ${generals[SIDE_RED]} 个红方帅`);
  }
  if (generals[SIDE_BLACK] === 0) lines.push("注意：没有黑方将");
  else if (generals[SIDE_BLACK] > 1) {
    lines.push(`注意：有 ${generals[SIDE_BLACK]} 个黑方将`);
  }

  return lines;
}

// 「校验」：只检查 FEN 能否解析，不改变编辑局面
export function handleFenCheck(): void {
  if (fenMode !== "import") return;
  clearFenMessages();

  const result = parseFen(fenTextEl.value);
  if (!result.ok) {
    fenErrorEl.textContent = result.error;
    fenErrorEl.hidden = false;
    return;
  }

  fenResultEl.textContent = describeFen(result.grid, result.turn).join("\n");
  fenResultEl.hidden = false;
}

function setupExportFormats(): void {
  for (const format of EXPORT_FORMATS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "moves__style";
    button.dataset.exportFormat = format;
    button.textContent = EXPORT_FORMAT_NAMES[format];
    button.addEventListener("click", () => {
      exportFormat = format;
      syncExportFormat();
    });
    exportFormatButtons.push(button);
  }
  fenFormatsEl.replaceChildren(...exportFormatButtons);
}

// 编辑局面时棋盘与棋谱不再对应，只允许导出当前局面的 FEN
function canExportMoves(): boolean {
  return !edit.active && state.history.length > 0;
}

// 按当前导出格式重新生成文本并同步按钮状态
function syncExportFormat(): void {
  const withMoves = canExportMoves();
  if (!withMoves && exportFormat !== "fen") exportFormat = "fen";

  for (const button of exportFormatButtons) {
    const format = button.dataset.exportFormat as ExportFormat;
    const disabled = format !== "fen" && !withMoves;
    button.disabled = disabled;
    button.title = disabled ? "当前没有可导出的着法" : "";
    button.setAttribute(ARIA.pressed, String(format === exportFormat));
  }

  fenTextEl.value = exportRecord(exportFormat);
}

export function openFenDialog(mode: FenMode): void {
  fenMode = mode;
  const exporting = mode === "export";

  fenTitleEl.textContent = exporting ? "导出" : "载入 FEN";
  fenHintEl.textContent = exporting
    ? "选择导出格式后复制，生成的内容都可以直接粘贴回「导入棋谱」。"
    : "已填入当前编辑局面的 FEN，可修改后点「校验」检查，再点「导入」载入（只接受 FEN，不做合法性校验）。";
  fenFormatsEl.hidden = !exporting;
  fenCheckBtn.hidden = exporting;
  fenTextEl.readOnly = exporting;
  // 载入时保留当前局面的 FEN 作为起点，便于在它基础上修改
  fenTextEl.value = exporting ? "" : toFen(state.grid, state.turn);
  clearFenMessages();
  fenConfirmBtn.textContent = exporting ? "复制" : "导入";

  if (exporting) syncExportFormat();

  fenDialog.showModal();
  fenTextEl.focus();
  if (exporting) {
    fenTextEl.select();
  } else {
    const end = fenTextEl.value.length;
    fenTextEl.setSelectionRange(end, end);
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    fenTextEl.select();
    return document.execCommand("copy");
  }
}

export function handleFenConfirm(): void {
  if (fenMode === "export") {
    void copyText(fenTextEl.value).then((ok) => {
      fenConfirmBtn.textContent = ok ? "已复制" : "复制失败";
      window.clearTimeout(fenButtonTimer);
      fenButtonTimer = window.setTimeout(() => {
        fenConfirmBtn.textContent = "复制";
      }, 1200);
    });
    return;
  }

  clearFenMessages();
  const result = parseFen(fenTextEl.value);
  if (!result.ok) {
    fenErrorEl.textContent = result.error;
    fenErrorEl.hidden = false;
    return;
  }

  if (!edit.active) return;

  loadIntoEdit(result.grid, result.turn);
  fenDialog.close("imported");
}
