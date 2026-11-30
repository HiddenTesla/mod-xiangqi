import "./style.css";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  CELL,
  PAD,
  createBoardSvg,
  createInitialPosition,
} from "./board.js";
import { applyFont, getStoredFontId } from "./fonts.js";
import { setupMenuBar } from "./menu.js";
import {
  createGrid,
  findCheckers,
  getGameStatus,
  getMoveHints,
  isInside,
  otherSide,
  simulateMove,
} from "./rules.js";

const boardEl = document.querySelector("#board");
const statusEl = document.querySelector("#status");
const resultDialog = document.querySelector("#result-dialog");
const resultTextEl = document.querySelector("#result-text");
const resultDetailEl = document.querySelector("#result-detail");

const SIDE_NAMES = {
  red: "红方",
  black: "黑方",
};

const END_REASONS = {
  capture: "擒王",
  checkmate: "将死",
  stalemate: "困毙",
};

const END_DETAILS = {
  capture: (loser) => `${SIDE_NAMES[loser]}的将/帥被擒`,
  checkmate: (loser) => `${SIDE_NAMES[loser]}被将死，无路可解`,
  stalemate: (loser) => `${SIDE_NAMES[loser]}无子可动（困毙）`,
};

// 悬浮在送将点位上多久后显示攻击者
const HINT_DELAY = 1000;

const state = {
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
};

let markersEl;
let piecesEl;
let fxEl;
let hintTimer = 0;
let hintPendingKey = null;

// 棋盘坐标转容器内的百分比位置。
function toPercentX(col) {
  return ((PAD + col * CELL) / BOARD_WIDTH) * 100;
}

function toPercentY(row) {
  return ((PAD + row * CELL) / BOARD_HEIGHT) * 100;
}

function isSameCell(a, b) {
  return Boolean(a) && Boolean(b) && a.col === b.col && a.row === b.row;
}

function createLayer(className) {
  const el = document.createElement("div");
  el.className = `board__layer ${className}`;
  return el;
}

function setupBoard() {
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

function createPieceEl(piece) {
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

function createMarkerEl(move) {
  const el = document.createElement("div");
  el.className = move.legal ? "marker" : "marker marker--forbidden";
  el.style.left = `${toPercentX(move.col)}%`;
  el.style.top = `${toPercentY(move.row)}%`;
  if (!move.legal) el.title = "此走法会导致自家被将军";
  return el;
}

function renderPieces() {
  const els = [];
  for (const row of state.grid) {
    for (const piece of row) {
      if (piece) els.push(createPieceEl(piece));
    }
  }
  piecesEl.replaceChildren(...els);
}

function renderMarkers() {
  const els = state.moves
    .filter((move) => !move.capture)
    .map((move) => createMarkerEl(move));
  markersEl.replaceChildren(...els);
}

// 送将点位提示：圈出所有正在攻击我方将/帥的棋子
function renderAttackers() {
  if (!state.hint) {
    fxEl.replaceChildren();
    return;
  }

  const els = state.hint.attackers.map((attacker) => {
    const el = document.createElement("div");
    el.className = state.hint.pinned
      ? "attacker-ring attacker-ring--pinned"
      : "attacker-ring";
    el.style.left = `${toPercentX(attacker.col)}%`;
    el.style.top = `${toPercentY(attacker.row)}%`;
    return el;
  });
  fxEl.replaceChildren(...els);
}

// 点击送将点位后让被高亮的攻击者震动一下
function shakeAttackers() {
  if (!state.hint) return;

  for (const ring of fxEl.querySelectorAll(".attacker-ring")) {
    ring.classList.add("is-shaking");
  }
  for (const attacker of state.hint.attackers) {
    const el = piecesEl.querySelector(`[data-piece-id="${attacker.id}"]`);
    if (el) el.classList.add("is-shaking");
  }
}

function updateStatus() {
  if (state.winner) {
    statusEl.textContent = `${SIDE_NAMES[state.winner]}胜 · ${END_REASONS[state.endReason]}`;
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

function render() {
  renderPieces();
  renderMarkers();
  renderAttackers();
  updateStatus();
}

// 把鼠标位置换算成最近的交叉点，偏离太远则视为点空白。
function cellFromEvent(event) {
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

function clearHintTimer() {
  if (hintTimer) {
    window.clearTimeout(hintTimer);
    hintTimer = 0;
  }
  hintPendingKey = null;
}

function clearHint() {
  clearHintTimer();
  if (!state.hint) return;
  state.hint = null;
  render();
}

function moveKey(move) {
  return `${move.col},${move.row}`;
}

// 计算走完这步后究竟有哪些棋子攻击我方将/帥
function showHint(move, pinned) {
  if (!state.selected) return;

  const { grid: after } = simulateMove(state.grid, state.selected, move);
  state.hint = {
    move: { col: move.col, row: move.row },
    attackers: findCheckers(after, state.turn),
    pinned,
  };
  render();
  if (pinned) shakeAttackers();
}

// 悬浮在送将点位上超过 HINT_DELAY 才提示
function handleBoardHover(cell) {
  const move = cell
    ? state.moves.find(
        (candidate) => candidate.col === cell.col && candidate.row === cell.row,
      )
    : null;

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

function selectPiece(cell) {
  clearHintTimer();
  state.hint = null;
  state.selected = { col: cell.col, row: cell.row };
  state.moves = getMoveHints(state.grid, state.grid[cell.row][cell.col]);
  render();
}

function clearSelection() {
  clearHintTimer();
  if (!state.selected && !state.hint) return;
  state.hint = null;
  state.selected = null;
  state.moves = [];
  render();
}

// 走完一步后判断：是否将军、是否无路可走（将死 / 困毙均判负）
function evaluatePosition() {
  const result = getGameStatus(state.grid, state.turn);
  state.check = result.status === "check" || result.status === "checkmate";

  if (result.winner) {
    state.winner = result.winner;
    state.endReason = result.status;
    showResultDialog();
  }
}

function showResultDialog() {
  const winner = state.winner;
  const loser = otherSide(winner);

  resultTextEl.textContent = `${SIDE_NAMES[winner]}胜`;
  resultDetailEl.textContent = END_DETAILS[state.endReason](loser);
  resultDialog.returnValue = "";
  resultDialog.showModal();
}

function resetGame() {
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
  });
  render();
}

function makeMove(from, to) {
  const piece = state.grid[from.row][from.col];
  const captured = state.grid[to.row][to.col];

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

function handleBoardClick(event) {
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
      makeMove(state.selected, cell);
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

function handleBoardMove(event) {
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

function handleBoardLeave() {
  clearHintTimer();
  if (state.hint && !state.hint.pinned) clearHint();
}

setupBoard();
render();

boardEl.addEventListener("click", handleBoardClick);
boardEl.addEventListener("mousemove", handleBoardMove);
boardEl.addEventListener("mouseleave", handleBoardLeave);

resultDialog.addEventListener("close", () => {
  if (resultDialog.returnValue === "restart") resetGame();
});

applyFont(getStoredFontId());
setupMenuBar();

if (import.meta.env.DEV) {
  // 开发期调试入口，便于构造将死 / 困毙局面
  window.__xiangqi = { state, render, evaluatePosition, resetGame };
}

