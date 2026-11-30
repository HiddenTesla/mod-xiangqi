// 记谱底层：中文记谱、WXF 标准记谱与 ICCS/UCCI 坐标，按需渲染。
// 内部行号 row 0 为黑方底线、row 9 为红方底线；ICCS/UCCI 坐标的 rank = 9 - row（a0 = 红方左底角）。
import type { Cell, Grid, MoveRecord, Piece, PieceType, Side } from "./types";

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

// 棋谱可选的渲染方式
export type NotationStyle = "chinese" | "wxf" | "uci";

export const NOTATION_STYLE_NAMES: Record<NotationStyle, string> = {
  chinese: "中文",
  wxf: "WXF",
  uci: "UCI",
};

// 中文记谱的棋子名称（车/马/炮两面同字，帅/将、仕/士、相/象、兵/卒区分）
const CN_PIECE_NAMES: Record<Side, Record<PieceType, string>> = {
  red: {
    general: "帅",
    advisor: "仕",
    elephant: "相",
    horse: "马",
    chariot: "车",
    cannon: "炮",
    soldier: "兵",
  },
  black: {
    general: "将",
    advisor: "士",
    elephant: "象",
    horse: "马",
    chariot: "车",
    cannon: "炮",
    soldier: "卒",
  },
};

const CN_DIGITS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];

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

// 红方用汉字数字，黑方用阿拉伯数字
function numeral(side: Side, value: number): string {
  return side === "red"
    ? (CN_DIGITS[value - 1] ?? String(value))
    : String(value);
}

// 同一路上同方同兵种的棋子，按「前 → 后」排序（靠近对方底线者为前）
function sameFileLine(piece: Piece, grid: Grid, col: number): Piece[] {
  const line: Piece[] = [];
  for (const row of grid) {
    const other = row[col];
    if (other && other.side === piece.side && other.type === piece.type) {
      line.push(other);
    }
  }
  const frontFirst = piece.side === "red" ? 1 : -1;
  line.sort((a, b) => (a.row - b.row) * frontFirst);
  return line;
}

// WXF 消歧前缀：+（前）/ -（后）/ =（中间）。WXF 只定义前/后，三子取中间为 =
function wxfPrefix(piece: Piece, grid: Grid, col: number): string {
  const line = sameFileLine(piece, grid, col);
  if (line.length < 2) return "";
  const index = line.findIndex((other) => other.id === piece.id);
  if (index < 0) return "";
  if (index === 0) return "+";
  if (index === line.length - 1) return "-";
  return "=";
}

// 中文记谱消歧：前/后（两子）、前/中/后（三子）；四子以上用「前、二、三…、后」
function chinesePrefix(piece: Piece, grid: Grid, col: number): string {
  const line = sameFileLine(piece, grid, col);
  if (line.length < 2) return "";
  const index = line.findIndex((other) => other.id === piece.id);
  if (index < 0) return "";
  if (line.length === 2) return index === 0 ? "前" : "后";
  if (line.length === 3) return ["前", "中", "后"][index] ?? "";
  if (index === 0) return "前";
  if (index === line.length - 1) return "后";
  return numeral(piece.side, index + 1);
}

// 进/退/平 以及随兵种而变的数值
interface MoveGeometry {
  wxfSymbol: string;
  chineseAction: string;
  value: number;
}

function describeGeometry(piece: Piece, from: Cell, to: Cell): MoveGeometry {
  const side = piece.side;
  const dRow = to.row - from.row;
  // 红方朝行号减小的方向前进，黑方相反
  const forward = side === "red" ? -dRow : dRow;

  if (dRow === 0) {
    // 平：记目的路数
    return {
      wxfSymbol: ".",
      chineseAction: "平",
      value: fileNumber(side, to.col),
    };
  }

  return {
    wxfSymbol: forward > 0 ? "+" : "-",
    chineseAction: forward > 0 ? "进" : "退",
    value: STEP_COUNT_PIECES.has(piece.type)
      ? Math.abs(dRow)
      : fileNumber(side, to.col),
  };
}

export interface FormattedMove {
  // 中文记谱，如 "炮二平五"、"前马进七"
  chinese: string;
  // WXF 记谱，如 "C2.5"、"+R2+1"
  wxf: string;
  // ICCS/UCCI 纯坐标，如 "h2e2"
  uci: string;
}

export function formatMove(
  grid: Grid,
  piece: Piece,
  from: Cell,
  to: Cell,
): FormattedMove {
  const side = piece.side;
  const name = CN_PIECE_NAMES[side][piece.type];
  const { wxfSymbol, chineseAction, value } = describeGeometry(piece, from, to);
  const file = fileNumber(side, from.col);

  // 同路同兵种时不记起点路数，改用前/后 等前缀
  const prefix = chinesePrefix(piece, grid, from.col);
  const origin = prefix ? "" : numeral(side, file);

  return {
    chinese: `${prefix}${name}${origin}${chineseAction}${numeral(side, value)}`,
    wxf: `${wxfPrefix(piece, grid, from.col)}${PIECE_LETTERS[piece.type]}${file}${wxfSymbol}${value}`,
    uci: `${cellToSquare(from)}${cellToSquare(to)}`,
  };
}

// 复制棋盘，避免回放时改动真实棋子对象的 col/row
function cloneGrid(grid: Grid): Grid {
  return grid.map((row) => row.map((piece) => (piece ? { ...piece } : null)));
}

// 从当前局面倒推每一步走子前的局面，再渲染整份棋谱。
// 中文/WXF 记谱都依赖走子前的局面，因此不能只在落子时算好字符串。
export function formatHistory(
  history: MoveRecord[],
  grid: Grid,
): FormattedMove[] {
  const moves: FormattedMove[] = new Array<FormattedMove>(history.length);
  const replay = cloneGrid(grid);

  for (let i = history.length - 1; i >= 0; i--) {
    const record = history[i];
    const piece = replay[record.to.row][record.to.col];

    // 回退一步，得到该步走子前的局面
    replay[record.to.row][record.to.col] = record.captured
      ? { ...record.captured }
      : null;
    if (piece) {
      piece.col = record.from.col;
      piece.row = record.from.row;
      replay[record.from.row][record.from.col] = piece;
    }

    moves[i] = piece
      ? formatMove(replay, piece, record.from, record.to)
      : { chinese: "", wxf: "", uci: "" };
  }

  return moves;
}
