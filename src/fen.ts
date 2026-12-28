// FEN 棋谱（中国象棋标准 FEN，兼容 UCCI / X-FEN 子力布局部分）。
// 例：rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1
// 中立棋子扩展：y = 俑（可被吃），d = 墩（不可被吃），不区分红黑。
import { COLS, ROWS, createPiece } from "./board";
import { SIDE_BLACK, SIDE_NEUTRAL, SIDE_RED } from "./types";
import {
  PIECE_ADVISOR,
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_DUN,
  PIECE_ELEPHANT,
  PIECE_GENERAL,
  PIECE_HORSE,
  PIECE_SOLDIER,
  PIECE_YONG,
} from "./types";
import type {
  Grid,
  NeutralPieceType,
  Piece,
  PieceType,
  PlayerPieceType,
  Side,
} from "./types";

const TYPE_TO_LETTER: Record<PieceType, string> = {
  general: "k",
  advisor: "a",
  elephant: "b",
  horse: "n",
  chariot: "r",
  cannon: "c",
  soldier: "p",
  yong: "y",
  dun: "d",
};

const LETTER_TO_TYPE: Record<string, PlayerPieceType> = {
  k: PIECE_GENERAL,
  a: PIECE_ADVISOR,
  b: PIECE_ELEPHANT,
  n: PIECE_HORSE,
  r: PIECE_CHARIOT,
  c: PIECE_CANNON,
  p: PIECE_SOLDIER,
};

const NEUTRAL_LETTER_TO_TYPE: Record<string, NeutralPieceType> = {
  y: PIECE_YONG,
  d: PIECE_DUN,
};

// 行优先第 0 行是黑方底线，与 FEN 的书写顺序一致。
export function toFen(grid: Grid, turn: Side): string {
  const ranks: string[] = [];

  for (let row = 0; row < ROWS; row++) {
    let rank = "";
    let empty = 0;

    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty > 0) {
        rank += String(empty);
        empty = 0;
      }
      const letter = TYPE_TO_LETTER[piece.type];
      rank +=
        piece.side === SIDE_NEUTRAL
          ? letter
          : piece.side === SIDE_RED
            ? letter.toUpperCase()
            : letter;
    }

    if (empty > 0) rank += String(empty);
    ranks.push(rank);
  }

  return `${ranks.join("/")} ${turn === SIDE_RED ? "w" : "b"} - - 0 1`;
}

export type ParseFenResult =
  | { ok: true; grid: Grid; turn: Side }
  | { ok: false; error: string };

// 只校验格式（行数、列数、字符、走子方），不检查子力数量与局面合法性。
export function parseFen(input: string): ParseFenResult {
  const [boardField, sideField] = input.trim().split(/\s+/);
  if (!boardField) return { ok: false, error: "FEN 为空" };

  const rows = boardField.split("/");
  if (rows.length !== ROWS) {
    return { ok: false, error: `棋盘应有 ${ROWS} 行，实际 ${rows.length} 行` };
  }

  const grid: Grid = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => null as Piece | null),
  );
  let seq = 0;

  for (let row = 0; row < ROWS; row++) {
    let col = 0;
    for (const ch of rows[row]) {
      if (ch >= "1" && ch <= "9") {
        col += Number(ch);
        continue;
      }

      const lower = ch.toLowerCase();
      const neutralType = NEUTRAL_LETTER_TO_TYPE[lower];
      const type = LETTER_TO_TYPE[lower];
      if (!neutralType && !type) {
        return { ok: false, error: `第 ${row + 1} 行含非法字符「${ch}」` };
      }
      if (col >= COLS) {
        return { ok: false, error: `第 ${row + 1} 行超过 ${COLS} 列` };
      }

      if (neutralType) {
        grid[row][col] = createPiece(
          SIDE_NEUTRAL,
          neutralType,
          col,
          row,
          `fen-${seq++}`,
        );
      } else {
        const side: Side = ch === ch.toUpperCase() ? SIDE_RED : SIDE_BLACK;
        grid[row][col] = createPiece(
          side,
          type as PlayerPieceType,
          col,
          row,
          `fen-${seq++}`,
        );
      }
      col += 1;
    }

    if (col !== COLS) {
      return { ok: false, error: `第 ${row + 1} 行应为 ${COLS} 列，实际 ${col} 列` };
    }
  }

  const turn: Side =
    (sideField ?? "w").toLowerCase() === "b" ? SIDE_BLACK : SIDE_RED;
  return { ok: true, grid, turn };
}
