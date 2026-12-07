// 棋谱导出：仅 FEN、FEN + 着法（UCCI 坐标）、PGN（ICCS 着法）。
import { toFen } from "./fen";
import { cellToSquare } from "./notation";
import { findStartPosition } from "./replay";
import { state } from "./store";
import { SIDE_RED } from "./types";
import type { MoveRecord } from "./types";

export const EXPORT_FORMATS = ["fen", "fen-moves", "pgn"] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_FORMAT_NAMES: Record<ExportFormat, string> = {
  fen: "FEN",
  "fen-moves": "FEN + 着法",
  pgn: "PGN",
};

// 导出时用的着法坐标：h2f2（与导入的 FEN + moves 一致）
function moveToken(record: MoveRecord): string {
  return `${cellToSquare(record.from)}${cellToSquare(record.to)}`;
}

// PGN 中常见的写法：大写 + 连字符，如 H2-F2
function pgnToken(record: MoveRecord): string {
  return `${cellToSquare(record.from)}-${cellToSquare(record.to)}`.toUpperCase();
}

// 结果标记：红胜 1-0、黑胜 0-1、和棋 1/2-1/2、未结束 *
function resultToken(): string {
  if (state.winner) return state.winner === SIDE_RED ? "1-0" : "0-1";
  return state.endReason ? "1/2-1/2" : "*";
}

// 仅 FEN：当前局面
export function exportFen(): string {
  return toFen(state.grid, state.turn);
}

// FEN + 着法：从开局局面开始，附上全部着法（UCCI 坐标）
export function exportFenMoves(): string {
  const start = findStartPosition(state.history, state.grid, state.turn);
  const fen = toFen(start.grid, start.turn);
  const tokens = state.history.map(moveToken);
  return tokens.length > 0 ? `${fen} moves ${tokens.join(" ")}` : fen;
}

// PGN 的回合行：红方开新回合，黑方补到当前回合；黑方先行时记作 “1. ... H9-G7”
function pgnRows(history: MoveRecord[]): string[] {
  const rows: { no: number; red?: string; black?: string }[] = [];

  for (const record of history) {
    const last = rows[rows.length - 1];
    if (record.side === SIDE_RED) {
      rows.push({ no: rows.length + 1, red: pgnToken(record) });
    } else if (last && last.black === undefined) {
      last.black = pgnToken(record);
    } else {
      rows.push({ no: rows.length + 1, black: pgnToken(record) });
    }
  }

  return rows.map((row) => {
    const red = row.red ?? "...";
    return row.black ? `${row.no}. ${red} ${row.black}` : `${row.no}. ${red}`;
  });
}

// PGN：FEN 标签 + ICCS 着法，可直接粘贴回导入对话框
export function exportPgn(): string {
  const start = findStartPosition(state.history, state.grid, state.turn);
  const result = resultToken();
  const rows = pgnRows(state.history);

  const lines = [
    `[Game "Chinese Chess"]`,
    `[FEN "${toFen(start.grid, start.turn)}"]`,
    `[Format "ICCS"]`,
    `[Result "${result}"]`,
    "",
    ...rows,
  ];
  // 有着法时，着法与结果标记之间空一行
  if (rows.length > 0) lines.push("");
  lines.push(result);

  return lines.join("\n");
}

export function exportRecord(format: ExportFormat): string {
  switch (format) {
    case "fen-moves":
      return exportFenMoves();
    case "pgn":
      return exportPgn();
    default:
      return exportFen();
  }
}
