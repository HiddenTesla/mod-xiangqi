// 记谱底层：国际象棋式的长代数记法（LAN），全部为 ASCII。
// 坐标与 UCCI 一致：列 a-i 自左向右（a = 红方左端），行 0-9 自红方底线向上。
import type { Cell, Piece, PieceType } from "./types";

const FILES = "abcdefghi";

// 棋子字母沿用国象习惯，便于后续做中文渲染时映射
export const PIECE_LETTERS: Record<PieceType, string> = {
  general: "K",
  advisor: "A",
  elephant: "B",
  horse: "N",
  chariot: "R",
  cannon: "C",
  soldier: "P",
};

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

export interface FormattedMove {
  // 纯坐标，如 "h2e2"
  uci: string;
  // 带棋子字母：吃子用 "x"，否则用 "-"，如 "Ch2xe2"
  ascii: string;
}

export function formatMove(
  piece: Piece,
  from: Cell,
  to: Cell,
  captured: Piece | null,
): FormattedMove {
  const fromSquare = cellToSquare(from);
  const toSquare = cellToSquare(to);
  return {
    uci: `${fromSquare}${toSquare}`,
    ascii: `${PIECE_LETTERS[piece.type]}${fromSquare}${captured ? "x" : "-"}${toSquare}`,
  };
}
