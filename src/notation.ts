// 记谱底层：WXF（世界象棋联合会）标准记谱，全部为 ASCII。
// 内部行号 row 0 为黑方底线、row 9 为红方底线；ICCS/UCCI 坐标的 rank = 9 - row（a0 = 红方左底角）。
import type { Cell, Grid, Piece, PieceType, Side } from "./types";

const FILES = "abcdefghi";

// 棋子字母沿用 UCCI/FEN 习惯
export const PIECE_LETTERS: Record<PieceType, string> = {
  general: "K",
  advisor: "A",
  elephant: "B",
  horse: "N",
  chariot: "R",
  cannon: "C",
  soldier: "P",
};

// 车、炮、兵/卒、将/帅按步数记；马、相/象、仕/士按目的路数记。
const STEP_COUNT_PIECES: ReadonlySet<PieceType> = new Set<PieceType>([
  "general",
  "chariot",
  "cannon",
  "soldier",
]);

// ICCS/UCCI 坐标
export function cellToSquare(cell: Cell): string {
  return `${FILES[cell.col]}${9 - cell.row}`;
}

export function squareToCell(square: string): Cell | null {
  const file = (square[0] ?? "").toLowerCase();
  const rank = Number(square.slice(1));
  const col = FILES.indexOf(file);
  if (col < 0 || !Number.isInteger(rank) || rank < 0 || rank > 9) return null;
  return { col, row: 9 - rank };
}

// 路数：双方各自从自己的右侧向左数 1-9。
// 黑方位于屏幕上方，所以黑方的 1 路是屏幕最左侧（col 0），红方相反。
export function fileNumber(side: Side, col: number): number {
  return side === "red" ? 9 - col : col + 1;
}

export interface FormattedMove {
  // 纯坐标，如 "h2e2"
  uci: string;
  // WXF 记谱，如 "C2.5"；同路同兵种用前缀 +（前）/ -（后）/ =（中间）消歧，如 "+R2+1"
  wxf: string;
}

// 同一路上同方同兵种多于一个时加前缀消歧（WXF 仅定义前/后；三子取中间为 =）。
function disambiguationPrefix(piece: Piece, grid: Grid, col: number): string {
  const sameFile: Piece[] = [];
  for (const row of grid) {
    const other = row[col];
    if (other && other.side === piece.side && other.type === piece.type) {
      sameFile.push(other);
    }
  }
  if (sameFile.length < 2) return "";

  // 靠近对方底线的为「前」：红方行号小者靠前，黑方行号大者靠前
  const frontFirst = piece.side === "red" ? 1 : -1;
  sameFile.sort((a, b) => (a.row - b.row) * frontFirst);
  const index = sameFile.findIndex((other) => other.id === piece.id);
  if (index < 0) return "";
  if (index === 0) return "+";
  if (index === sameFile.length - 1) return "-";
  return "=";
}

export function formatMove(
  grid: Grid,
  piece: Piece,
  from: Cell,
  to: Cell,
): FormattedMove {
  const side = piece.side;
  const dRow = to.row - from.row;
  // 红方朝行号减小的方向前进，黑方相反
  const forward = side === "red" ? -dRow : dRow;

  let symbol: string;
  let value: number;
  if (dRow === 0) {
    // 平：记目的路数
    symbol = ".";
    value = fileNumber(side, to.col);
  } else {
    symbol = forward > 0 ? "+" : "-";
    value = STEP_COUNT_PIECES.has(piece.type)
      ? Math.abs(dRow)
      : fileNumber(side, to.col);
  }

  const prefix = disambiguationPrefix(piece, grid, from.col);
  const file = fileNumber(side, from.col);
  return {
    uci: `${cellToSquare(from)}${cellToSquare(to)}`,
    wxf: `${prefix}${PIECE_LETTERS[piece.type]}${file}${symbol}${value}`,
  };
}
