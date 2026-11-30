import "./style.css";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  CELL,
  PAD,
  createBoardSvg,
  createInitialPosition,
} from "./board";
import { requireElement } from "./dom";
import { parseFen, toFen } from "./fen";
import { applyFont, getStoredFontId } from "./fonts";
import { setupMenuBar } from "./menu";
import { formatMove } from "./notation";
import {
  createGrid,
  findCheckers,
  getGameStatus,
  getMoveHints,
  isInCheck,
  isInside,
  otherSide,
  simulateMove,
} from "./rules";
import type {
  Attacker,
  Cell,
  EndReason,
  Grid,
  MoveHint,
  MoveRecord,
  Piece,
  Side,
} from "./types";

interface HintState {
  move: Cell;
  attackers: Attacker[];
  pinned: boolean;
}

interface GameState {
  grid: Grid;
  turn: Side;
  selected: Cell | null;
  moves: MoveHint[];
  lastMove: { from: Cell; to: Cell } | null;
  check: boolean;
  winner: Side | null;
  endReason: EndReason | null;
  hint: HintState | null;
  history: MoveRecord[];
}

const boardEl = requireElement<HTMLElement>("#board");
const statusEl = requireElement<HTMLElement>("#status");
const movesEl = requireElement<HTMLElement>("#moves");
const undoButton = requireElement<HTMLButtonElement>("#undo-button");
const resultDialog = requireElement<HTMLDialogElement>("#result-dialog");
const resultTextEl = requireElement<HTMLElement>("#result-text");
const resultDetailEl = requireElement<HTMLElement>("#result-detail");

const fenDialog = requireElement<HTMLDialogElement>("#fen-dialog");
const fenTitleEl = requireElement<HTMLElement>("#fen-title");
const fenHintEl = requireElement<HTMLElement>("#fen-hint");
const fenTextEl = requireElement<HTMLTextAreaElement>("#fen-text");
const fenErrorEl = requireElement<HTMLElement>("#fen-error");
const fenConfirmBtn = requireElement<HTMLButtonElement>("#fen-confirm");

const SIDE_NAMES: Record<Side, string> = {
  red: "红方",
  black: "黑方",
};

const END_REASONS: Record<EndReason, string> = {
  capture: "擒王",
  checkmate: "将死",
  stalemate: "困毙",
};

const END_DETAILS: Record<EndReason, (loser: Side) => string> = {
  capture: (loser) => `${SIDE_NAMES[loser]}的将/帥被擒`,
  checkmate: (loser) => `${SIDE_NAMES[loser]}被将死，无路可解`,
  stalemate: (loser) => `${SIDE_NAMES[loser]}无子可动（困毙）`,
};

// 悬浮在送将点位上多久后显示攻击者
const HINT_DELAY = 1000;

const state: GameState = {
  grid: createGrid(createInitialPosition()),
  turn: "red",
  selected: null,
  moves: [],
  lastMove: null,
  check: false,
  winner: null,
  endReason: null,
  // { move, attackers, pinned }：悬浮/点击送将点位的提示
  hint: null,
  history: [],
};

let markersEl: HTMLElement;
let piecesEl: HTMLElement;
let fxEl: HTMLElement;
let hintTimer = 0;
let hintPendingKey: string | null = null;

// 棋盘坐标转容器内的百分比位置。
function toPercentX(col: number): number {
  return ((PAD + col * CELL) / BOARD_WIDTH) * 100;
}

function toPercentY(row: number): number {
  return ((PAD + row * CELL) / BOARD_HEIGHT) * 100;
}

function isSameCell(a: Cell | null, b: Cell | null): boolean {
  return a !== null && b !== null && a.col === b.col && a.row === b.row;
}

function createLayer(className: string): HTMLElement {
  const el = document.createElement("div");
  el.className = `board__layer ${className}`;
  return el;
}

function setupBoard(): void {
  boardEl.replaceChildren();

  const svgWrap = createLayer("board__layer--board");
  svgWrap.innerHTML = createBoardSvg();
  boardEl.append(svgWrap);

  markersEl = createLayer("board__layer--markers");
  boardEl.append(markersEl);

  piecesEl = createLayer("board__layer--pieces");
  boardEl.append(piecesEl);

  fxEl = createLayer("board__layer--fx");
  boardEl.append(fxEl);
}

function createPieceEl(piece: Piece): HTMLElement {
  const el = document.createElement("div");
  el.className = `piece piece--${piece.side}`;
  el.textContent = piece.label;
  el.dataset.pieceId = piece.id;
  el.dataset.side = piece.side;
  el.dataset.type = piece.type;
  el.style.left = `${toPercentX(piece.col)}%`;
  el.style.top = `${toPercentY(piece.row)}%`;
  el.title = `${piece.sideName}方${piece.label}`;

  if (isSameCell(state.selected, piece)) {
    el.classList.add("piece--selected");
  }
  const captureMove = state.moves.find(
    (move) => move.capture && isSameCell(move, piece),
  );
  if (captureMove) {
    el.classList.add(
      captureMove.legal ? "piece--capture" : "piece--capture-forbidden",
    );
  }
  if (piece.type === "general" && piece.side === state.turn && state.check) {
    el.classList.add("piece--check");
  }
  if (state.lastMove && isSameCell(state.lastMove.to, piece)) {
    el.classList.add("piece--last");
  }
  return el;
}

function createMarkerEl(move: MoveHint): HTMLElement {
  const el = document.createElement("div");
  el.className = move.legal ? "marker" : "marker marker--forbidden";
  el.style.left = `${toPercentX(move.col)}%`;
  el.style.top = `${toPercentY(move.row)}%`;
  if (!move.legal) el.title = "此走法会导致自家被将军";
  return el;
}

function renderPieces(): void {
  const els: HTMLElement[] = [];
  for (const row of state.grid) {
    for (const piece of row) {
      if (piece) els.push(createPieceEl(piece));
    }
  }
  piecesEl.replaceChildren(...els);
}

function renderMarkers(): void {
  const els = state.moves
    .filter((move) => !move.capture)
    .map((move) => createMarkerEl(move));
  markersEl.replaceChildren(...els);
}

// 送将点位提示：圈出所有正在攻击我方将/帥的棋子
function renderAttackers(): void {
  if (!state.hint) {
    fxEl.replaceChildren();
    return;
  }

  const hint = state.hint;
  const els = hint.attackers.map((attacker) => {
    const el = document.createElement("div");
    el.className = hint.pinned
      ? "attacker-ring attacker-ring--pinned"
      : "attacker-ring";
    el.style.left = `${toPercentX(attacker.col)}%`;
    el.style.top = `${toPercentY(attacker.row)}%`;
    return el;
  });
  fxEl.replaceChildren(...els);
}

// 点击送将点位后让被高亮的攻击者震动一下
function shakeAttackers(): void {
  if (!state.hint) return;

  for (const ring of fxEl.querySelectorAll(".attacker-ring")) {
    ring.classList.add("is-shaking");
  }
  for (const attacker of state.hint.attackers) {
    const el = piecesEl.querySelector<HTMLElement>(
      `[data-piece-id="${attacker.id}"]`,
    );
    if (el) el.classList.add("is-shaking");
  }
}

function createSanEl(
  record: MoveRecord | undefined,
  side: Side,
  isLatest: boolean,
): HTMLElement {
  const el = document.createElement("span");
  el.className = `moves__san moves__san--${side}`;
  if (!record) return el;

  el.textContent = record.ascii;
  el.dataset.uci = record.uci;
  if (isLatest) el.classList.add("is-latest");
  return el;
}

// 棋谱：红、黑各一列，每行一个完整回合
function renderMoves(): void {
  const rows: HTMLElement[] = [];
  const history = state.history;

  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement("li");
    row.className = "moves__row";

    const no = document.createElement("span");
    no.className = "moves__no";
    no.textContent = `${i / 2 + 1}.`;
    row.append(no);

    row.append(createSanEl(history[i], "red", i === history.length - 1));
    row.append(
      createSanEl(history[i + 1], "black", i + 1 === history.length - 1),
    );
    rows.push(row);
  }

  if (rows.length === 0) {
    const empty = document.createElement("li");
    empty.className = "moves__empty";
    empty.textContent = "尚无着法";
    rows.push(empty);
  }

  movesEl.replaceChildren(...rows);
  movesEl.scrollTop = movesEl.scrollHeight;
}

function updateStatus(): void {
  if (state.winner) {
    const reasonText = state.endReason ? ` · ${END_REASONS[state.endReason]}` : "";
    statusEl.textContent = `${SIDE_NAMES[state.winner]}胜${reasonText}`;
    statusEl.dataset.turn = state.winner;
    statusEl.dataset.state = "over";
    return;
  }

  statusEl.textContent = state.check
    ? `${SIDE_NAMES[state.turn]}行棋 · 将军`
    : `${SIDE_NAMES[state.turn]}行棋`;
  statusEl.dataset.turn = state.turn;
  statusEl.dataset.state = state.check ? "check" : "playing";
}

function render(): void {
  renderPieces();
  renderMarkers();
  renderAttackers();
  renderMoves();
  updateStatus();
  updateControls();
}

// 按钮可用性：没有棋谱时不能悔棋
function updateControls(): void {
  undoButton.disabled = state.history.length === 0;
}

// 把鼠标位置换算成最近的交叉点，偏离太远则视为点空白。
function cellFromEvent(event: MouseEvent): Cell | null {
  const rect = boardEl.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
  const y = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;
  const col = Math.round((x - PAD) / CELL);
  const row = Math.round((y - PAD) / CELL);
  if (!isInside(col, row)) return null;

  const dx = x - (PAD + col * CELL);
  const dy = y - (PAD + row * CELL);
  if (Math.hypot(dx, dy) > CELL * 0.6) return null;
  return { col, row };
}

function clearHintTimer(): void {
  if (hintTimer) {
    window.clearTimeout(hintTimer);
    hintTimer = 0;
  }
  hintPendingKey = null;
}

function clearHint(): void {
  clearHintTimer();
  if (!state.hint) return;
  state.hint = null;
  render();
}

function moveKey(move: Cell): string {
  return `${move.col},${move.row}`;
}

// 计算走完这步后究竟有哪些棋子攻击我方将/帥
function showHint(move: MoveHint, pinned: boolean): void {
  const selected = state.selected;
  if (!selected) return;

  const { grid: after } = simulateMove(state.grid, selected, move);
  state.hint = {
    move: { col: move.col, row: move.row },
    attackers: findCheckers(after, state.turn),
    pinned,
  };
  render();
  if (pinned) shakeAttackers();
}

// 悬浮在送将点位上超过 HINT_DELAY 才提示
function handleBoardHover(cell: Cell | null): void {
  const move = cell
    ? state.moves.find(
        (candidate) => candidate.col === cell.col && candidate.row === cell.row,
      )
    : undefined;

  if (!move || move.legal) {
    clearHintTimer();
    if (state.hint && !state.hint.pinned) clearHint();
    return;
  }

  if (state.hint && isSameCell(state.hint.move, move)) {
    clearHintTimer();
    return;
  }

  const key = moveKey(move);
  if (hintPendingKey === key) return;

  clearHintTimer();
  hintPendingKey = key;
  hintTimer = window.setTimeout(() => {
    hintTimer = 0;
    hintPendingKey = null;
    const current = state.moves.find(
      (candidate) => candidate.col === move.col && candidate.row === move.row,
    );
    if (!current || current.legal) return;
    showHint(current, false);
  }, HINT_DELAY);
}

function selectPiece(cell: Cell): void {
  const piece = state.grid[cell.row][cell.col];
  if (!piece) return;

  clearHintTimer();
  state.hint = null;
  state.selected = { col: cell.col, row: cell.row };
  state.moves = getMoveHints(state.grid, piece);
  render();
}

function clearSelection(): void {
  clearHintTimer();
  if (!state.selected && !state.hint) return;
  state.hint = null;
  state.selected = null;
  state.moves = [];
  render();
}

// 走完一步后判断：是否将军、是否无路可走（将死 / 困毙均判负）
function evaluatePosition(): void {
  const result = getGameStatus(state.grid, state.turn);
  state.check = result.status === "check" || result.status === "checkmate";

  if (result.winner) {
    state.winner = result.winner;
    state.endReason = result.status;
    showResultDialog();
  }
}

function showResultDialog(): void {
  const { winner, endReason } = state;
  if (!winner || !endReason) return;

  const loser = otherSide(winner);
  resultTextEl.textContent = `${SIDE_NAMES[winner]}胜`;
  resultDetailEl.textContent = END_DETAILS[endReason](loser);
  resultDialog.returnValue = "";
  resultDialog.showModal();
}

function resetGame(): void {
  clearHintTimer();
  Object.assign(state, {
    grid: createGrid(createInitialPosition()),
    turn: "red",
    selected: null,
    moves: [],
    lastMove: null,
    check: false,
    winner: null,
    endReason: null,
    hint: null,
    history: [],
  } satisfies GameState);
  render();
}

type FenMode = "export" | "import";

let fenMode: FenMode = "export";
let fenButtonTimer = 0;

function openFenDialog(mode: FenMode): void {
  fenMode = mode;
  const exporting = mode === "export";

  fenTitleEl.textContent = exporting ? "导出 FEN" : "导入 FEN";
  fenHintEl.textContent = exporting
    ? "当前局面的 FEN，可复制保存或分享。"
    : "粘贴 FEN 后点击「导入」，将替换当前局面（不做合法性校验）。";
  fenTextEl.readOnly = exporting;
  fenTextEl.value = exporting ? toFen(state.grid, state.turn) : "";
  fenErrorEl.hidden = true;
  fenErrorEl.textContent = "";
  fenConfirmBtn.textContent = exporting ? "复制" : "导入";

  fenDialog.showModal();
  fenTextEl.focus();
  if (exporting) fenTextEl.select();
}

// 导入局面：清空棋谱与胜负状态，按 FEN 重建
function applyPosition(grid: Grid, turn: Side): void {
  clearHintTimer();
  Object.assign(state, {
    grid,
    turn,
    selected: null,
    moves: [],
    lastMove: null,
    history: [],
    winner: null,
    endReason: null,
    hint: null,
    check: isInCheck(grid, turn),
  } satisfies GameState);
  render();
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

function handleFenConfirm(): void {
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

  const result = parseFen(fenTextEl.value);
  if (!result.ok) {
    fenErrorEl.textContent = result.error;
    fenErrorEl.hidden = false;
    return;
  }

  applyPosition(result.grid, result.turn);
  fenDialog.close("imported");
}

function makeMove(from: Cell, to: Cell): void {
  const piece = state.grid[from.row][from.col];
  if (!piece) return;

  const captured = state.grid[to.row][to.col];
  const { uci, ascii } = formatMove(piece, from, to, captured);
  state.history.push({
    side: piece.side,
    type: piece.type,
    from: { col: from.col, row: from.row },
    to: { col: to.col, row: to.row },
    captured,
    ascii,
    uci,
  });

  state.grid[from.row][from.col] = null;
  piece.col = to.col;
  piece.row = to.row;
  state.grid[to.row][to.col] = piece;

  state.lastMove = { from, to };
  state.selected = null;
  state.moves = [];
  state.hint = null;
  clearHintTimer();
  state.turn = otherSide(state.turn);

  if (captured && captured.type === "general") {
    // 正常对局中不会出现，作为兜底
    state.winner = piece.side;
    state.endReason = "capture";
  } else {
    evaluatePosition();
  }

  render();
}

// 悔棋：回退最近一步（一个半回合）
function undoMove(): void {
  const record = state.history.pop();
  if (!record) return;

  if (resultDialog.open) resultDialog.close("undo");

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
  state.selected = null;
  state.moves = [];
  state.hint = null;
  clearHintTimer();

  const previous = state.history[state.history.length - 1];
  state.lastMove = previous
    ? { from: { ...previous.from }, to: { ...previous.to } }
    : null;

  state.check = isInCheck(state.grid, state.turn);
  render();
}

function handleBoardClick(event: MouseEvent): void {
  if (state.winner) return;

  const cell = cellFromEvent(event);
  if (!cell) {
    clearSelection();
    return;
  }

  const move = state.moves.find(
    (candidate) => candidate.col === cell.col && candidate.row === cell.row,
  );
  if (move) {
    if (move.legal) {
      const selected = state.selected;
      if (selected) makeMove(selected, cell);
    } else {
      // 送将走法不执行，但点击可固定高亮攻击者并让其震动
      showHint(move, true);
    }
    return;
  }

  const piece = state.grid[cell.row][cell.col];
  if (piece && piece.side === state.turn) {
    selectPiece(cell);
    return;
  }

  clearSelection();
}

function handleBoardMove(event: MouseEvent): void {
  let cursor = "default";
  const cell = state.winner ? null : cellFromEvent(event);
  if (cell) {
    const move = state.moves.find(
      (candidate) => candidate.col === cell.col && candidate.row === cell.row,
    );
    if (move) {
      cursor = move.legal ? "pointer" : "not-allowed";
    } else {
      const piece = state.grid[cell.row][cell.col];
      if (piece && piece.side === state.turn) cursor = "pointer";
    }
  }
  boardEl.style.cursor = cursor;

  if (!state.winner) handleBoardHover(cell);
}

function handleBoardLeave(): void {
  clearHintTimer();
  if (state.hint && !state.hint.pinned) clearHint();
}

setupBoard();
render();

boardEl.addEventListener("click", handleBoardClick);
boardEl.addEventListener("mousemove", handleBoardMove);
boardEl.addEventListener("mouseleave", handleBoardLeave);
undoButton.addEventListener("click", undoMove);
fenConfirmBtn.addEventListener("click", handleFenConfirm);

resultDialog.addEventListener("close", () => {
  if (resultDialog.returnValue === "restart") resetGame();
});

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() !== "z") return;
  // 对话框打开时不拦截
  if (document.querySelector("dialog[open]")) return;
  event.preventDefault();
  undoMove();
});

applyFont(getStoredFontId());
setupMenuBar({
  undo: undoMove,
  restart: resetGame,
  exportFen: () => openFenDialog("export"),
  importFen: () => openFenDialog("import"),
});

if (import.meta.env.DEV) {
  // 开发期调试入口，便于构造将死 / 困毙局面
  Object.assign(window, {
    __xiangqi: { state, render, evaluatePosition, resetGame, undoMove },
  });
}
