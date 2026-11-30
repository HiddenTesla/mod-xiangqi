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
import { createGrid, getMoves, isInside } from "./rules.js";

const boardEl = document.querySelector("#board");
const statusEl = document.querySelector("#status");

const SIDE_NAMES = {
  red: "红方",
  black: "黑方",
};

const state = {
  grid: createGrid(createInitialPosition()),
  turn: "red",
  selected: null,
  moves: [],
  lastMove: null,
  winner: null,
};

let markersEl;
let piecesEl;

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
  if (state.moves.some((move) => move.capture && isSameCell(move, piece))) {
    el.classList.add("piece--capture");
  }
  if (state.lastMove && isSameCell(state.lastMove.to, piece)) {
    el.classList.add("piece--last");
  }
  return el;
}

function createMarkerEl(cell) {
  const el = document.createElement("div");
  el.className = "marker";
  el.style.left = `${toPercentX(cell.col)}%`;
  el.style.top = `${toPercentY(cell.row)}%`;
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

function updateStatus() {
  if (state.winner) {
    statusEl.textContent = `${SIDE_NAMES[state.winner]}胜`;
    statusEl.dataset.turn = state.winner;
    return;
  }
  statusEl.textContent = `${SIDE_NAMES[state.turn]}行棋`;
  statusEl.dataset.turn = state.turn;
}

function render() {
  renderPieces();
  renderMarkers();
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

function selectPiece(cell) {
  state.selected = { col: cell.col, row: cell.row };
  state.moves = getMoves(state.grid, state.grid[cell.row][cell.col]);
  render();
}

function clearSelection() {
  if (!state.selected) return;
  state.selected = null;
  state.moves = [];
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

  if (captured && captured.type === "general") {
    // 基础版本以吃掉对方将/帥判定胜负
    state.winner = piece.side;
  } else {
    state.turn = state.turn === "red" ? "black" : "red";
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
    makeMove(state.selected, cell);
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
  let interactive = false;
  const cell = state.winner ? null : cellFromEvent(event);
  if (cell) {
    const piece = state.grid[cell.row][cell.col];
    interactive =
      (piece && piece.side === state.turn) ||
      state.moves.some((move) => move.col === cell.col && move.row === cell.row);
  }
  boardEl.style.cursor = interactive ? "pointer" : "default";
}

setupBoard();
render();

boardEl.addEventListener("click", handleBoardClick);
boardEl.addEventListener("mousemove", handleBoardMove);

applyFont(getStoredFontId());
setupMenuBar();

