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

const boardEl = document.querySelector("#board");
const statusEl = document.querySelector("#status");

// 棋盘坐标转容器内的百分比位置。
function toPercentX(col) {
  return ((PAD + col * CELL) / BOARD_WIDTH) * 100;
}

function toPercentY(row) {
  return ((PAD + row * CELL) / BOARD_HEIGHT) * 100;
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
  return el;
}

function renderBoard(pieces) {
  boardEl.replaceChildren();

  const svgWrap = document.createElement("div");
  svgWrap.className = "board__layer";
  svgWrap.innerHTML = createBoardSvg();
  boardEl.append(svgWrap);

  const pieceWrap = document.createElement("div");
  pieceWrap.className = "board__layer board__layer--pieces";
  for (const piece of pieces) {
    pieceWrap.append(createPieceEl(piece));
  }
  boardEl.append(pieceWrap);
}

function renderStatus(text) {
  statusEl.textContent = text;
}

renderBoard(createInitialPosition());
renderStatus("红方先行");

applyFont(getStoredFontId());
setupMenuBar();
