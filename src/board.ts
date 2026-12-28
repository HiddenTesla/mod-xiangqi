// 棋盘几何与初始布局定义。
// 坐标系统：以「格」为单位归一化，CELL 为每格在 SVG 中的用户单位长度。
import { getPieceLabel } from "./glyphs";
import type {
  NeutralPiece,
  NeutralPieceType,
  Piece,
  PieceSide,
  PieceType,
  PlayerPiece,
  PlayerPieceType,
  Side,
} from "./types";
import {
  PIECE_ADVISOR,
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_ELEPHANT,
  PIECE_GENERAL,
  PIECE_HORSE,
  PIECE_SOLDIER,
  SIDE_BLACK,
  SIDE_NEUTRAL,
  SIDE_RED,
} from "./types";

export const COLS = 9;
export const ROWS = 10;
export const CELL = 100;
export const PAD = 50;

export const BOARD_WIDTH = (COLS - 1) * CELL + PAD * 2;
export const BOARD_HEIGHT = (ROWS - 1) * CELL + PAD * 2;

const X0 = PAD;
const Y0 = PAD;
const X1 = PAD + (COLS - 1) * CELL;
const Y1 = PAD + (ROWS - 1) * CELL;
const RIVER_Y = Y0 + 4.5 * CELL;

// 棋盘坐标（列、行）转 SVG 坐标。
export function toSvgX(col: number): number {
  return X0 + col * CELL;
}

export function toSvgY(row: number): number {
  return Y0 + row * CELL;
}

const PIECE_SIDE_NAMES: Record<PieceSide, string> = {
  red: "红",
  black: "黑",
  neutral: "中立",
};

const BACK_ROW: PlayerPieceType[] = [
  PIECE_CHARIOT,
  PIECE_HORSE,
  PIECE_ELEPHANT,
  PIECE_ADVISOR,
  PIECE_GENERAL,
  PIECE_ADVISOR,
  PIECE_ELEPHANT,
  PIECE_HORSE,
  PIECE_CHARIOT,
];

// 生成单个棋子（初始布局、编辑摆放与 FEN 导入共用）。
export function createPiece(
  side: Side,
  type: PlayerPieceType,
  col: number,
  row: number,
  id: string,
): PlayerPiece;
export function createPiece(
  side: typeof SIDE_NEUTRAL,
  type: NeutralPieceType,
  col: number,
  row: number,
  id: string,
): NeutralPiece;
export function createPiece(
  side: PieceSide,
  type: PieceType,
  col: number,
  row: number,
  id: string,
): Piece;
export function createPiece(
  side: PieceSide,
  type: PieceType,
  col: number,
  row: number,
  id: string,
): Piece {
  const base = {
    id,
    col,
    row,
    label: getPieceLabel(side, type),
    sideName: PIECE_SIDE_NAMES[side],
  };
  if (side === SIDE_NEUTRAL) {
    return { ...base, side, type: type as NeutralPieceType };
  }
  return { ...base, side, type: type as PlayerPieceType };
}

// 生成初始局面。黑方在上（row 0），红方在下（row 9）。
export function createInitialPosition(): PlayerPiece[] {
  const pieces: PlayerPiece[] = [];
  let seq = 0;

  const add = (
    side: Side,
    type: PlayerPieceType,
    col: number,
    row: number,
  ): void => {
    pieces.push(createPiece(side, type, col, row, `${side}-${type}-${seq++}`));
  };

  // 黑方
  BACK_ROW.forEach((type, col) => add(SIDE_BLACK, type, col, 0));
  [1, 7].forEach((col) => add(SIDE_BLACK, PIECE_CANNON, col, 2));
  [0, 2, 4, 6, 8].forEach((col) =>
    add(SIDE_BLACK, PIECE_SOLDIER, col, 3),
  );

  // 红方
  BACK_ROW.forEach((type, col) => add(SIDE_RED, type, col, 9));
  [1, 7].forEach((col) => add(SIDE_RED, PIECE_CANNON, col, 7));
  [0, 2, 4, 6, 8].forEach((col) => add(SIDE_RED, PIECE_SOLDIER, col, 6));

  return pieces;
}

function line(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cls = "",
): string {
  const classAttr = cls ? ` class="${cls}"` : "";
  return `<line${classAttr} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`;
}

// 炮位、兵位的小拐角标记。
function positionMarks(col: number, row: number): string {
  const x = toSvgX(col);
  const y = toSvgY(row);
  const gap = 12;
  const len = 20;
  const marks: string[] = [];

  const directions: [number, number][] = [];
  if (col > 0) directions.push([-1, -1], [-1, 1]);
  if (col < COLS - 1) directions.push([1, -1], [1, 1]);

  for (const [dx, dy] of directions) {
    const ox = x + dx * gap;
    const oy = y + dy * gap;
    marks.push(line(ox, oy, ox + dx * len, oy));
    marks.push(line(ox, oy, ox, oy + dy * len));
  }

  return marks.join("");
}

// 生成整张棋盘的 SVG 字符串。
export function createBoardSvg(): string {
  const layers: string[] = [];

  layers.push(`<defs>
    <linearGradient id="board-wood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" class="board__wood-stop board__wood-stop--top" />
      <stop offset="0.55" class="board__wood-stop board__wood-stop--mid" />
      <stop offset="1" class="board__wood-stop board__wood-stop--bottom" />
    </linearGradient>
  </defs>`);

  layers.push(
    `<rect class="board__background" x="0" y="0" width="${BOARD_WIDTH}" height="${BOARD_HEIGHT}" rx="18" fill="url(#board-wood)" />`,
  );

  const grid: string[] = [];
  for (let row = 0; row < ROWS; row++) {
    grid.push(line(X0, toSvgY(row), X1, toSvgY(row)));
  }
  for (let col = 0; col < COLS; col++) {
    const x = toSvgX(col);
    if (col === 0 || col === COLS - 1) {
      grid.push(line(x, Y0, x, Y1));
    } else {
      // 中间竖线在河界处断开
      grid.push(line(x, Y0, x, toSvgY(4)));
      grid.push(line(x, toSvgY(5), x, Y1));
    }
  }
  // 九宫斜线
  grid.push(line(toSvgX(3), Y0, toSvgX(5), toSvgY(2)));
  grid.push(line(toSvgX(5), Y0, toSvgX(3), toSvgY(2)));
  grid.push(line(toSvgX(3), toSvgY(7), toSvgX(5), Y1));
  grid.push(line(toSvgX(5), toSvgY(7), toSvgX(3), Y1));

  layers.push(`<g class="board__grid">${grid.join("")}</g>`);

  const marks: string[] = [];
  [2, 7].forEach((row) => {
    [1, 7].forEach((col) => marks.push(positionMarks(col, row)));
  });
  [3, 6].forEach((row) => {
    [0, 2, 4, 6, 8].forEach((col) => marks.push(positionMarks(col, row)));
  });
  layers.push(`<g class="board__marks">${marks.join("")}</g>`);

  layers.push(
    `<rect class="board__frame" x="${X0}" y="${Y0}" width="${X1 - X0}" height="${Y1 - Y0}" />`,
  );
  layers.push(
    `<rect class="board__frame board__frame--outer" x="${X0 - 18}" y="${Y0 - 18}" width="${X1 - X0 + 36}" height="${Y1 - Y0 + 36}" rx="4" />`,
  );

  layers.push(
    `<text class="board__river" x="${toSvgX(2)}" y="${RIVER_Y}" text-anchor="middle" dominant-baseline="central">楚 河</text>`,
    `<text class="board__river" x="${toSvgX(6)}" y="${RIVER_Y}" text-anchor="middle" dominant-baseline="central">漢 界</text>`,
  );

  return `<svg class="board__svg" viewBox="0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}" role="img" aria-label="中国象棋棋盘">${layers.join("")}</svg>`;
}
