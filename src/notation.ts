// 记谱底层：中文记谱、WXF 标准记谱与 ICCS/UCCI 坐标，按需渲染。
// 内部行号 row 0 为黑方底线、row 9 为红方底线；ICCS/UCCI 坐标的 rank = 9 - row（a0 = 红方左底角）。
import { SIDE_NEUTRAL, SIDE_RED } from "./types";
import {
  PIECE_ADVISOR,
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_ELEPHANT,
  PIECE_GENERAL,
  PIECE_SOLDIER,
} from "./types";
import type {
  Cell,
  Grid,
  MoveRecord,
  PlayerPiece,
  PlayerPieceType,
  Side,
} from "./types";

const FILES = "abcdefghi";

// 棋子字母沿用 UCCI/FEN 习惯
export const PIECE_LETTERS: Record<PlayerPieceType, string> = {
  general: "K",
  advisor: "A",
  elephant: "B",
  horse: "N",
  chariot: "R",
  cannon: "C",
  soldier: "P",
};

// 车、炮、兵/卒、将/帅按步数记；马、相/象、仕/士按目的路数记。
const STEP_COUNT_PIECES: ReadonlySet<PlayerPieceType> =
  new Set<PlayerPieceType>([
    PIECE_GENERAL,
    PIECE_CHARIOT,
    PIECE_CANNON,
    PIECE_SOLDIER,
  ]);

// 棋谱可选的渲染方式
// chinese：中文记谱，黑方用全角数字（规范显示）；chineseHalf：中文记谱，黑方用半角数字
export type NotationStyle = "chinese" | "chineseHalf" | "wxf" | "uci";

export const NOTATION_STYLE_NAMES: Record<NotationStyle, string> = {
  chinese: "中文",
  chineseHalf: "中文半角",
  wxf: "WXF",
  uci: "UCI",
};

// 按钮显示顺序
export const NOTATION_STYLES: readonly NotationStyle[] = [
  "chinese",
  "chineseHalf",
  "wxf",
  "uci",
];

// 中文记谱的棋子名称（车/马/炮两面同字，帅/将、仕/士、相/象、兵/卒区分）
const CN_PIECE_NAMES: Record<Side, Record<PlayerPieceType, string>> = {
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

// 中文记谱：红方用汉字数字，黑方用全角阿拉伯数字（《中国象棋电脑应用规范》）
const CN_DIGITS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
const FULLWIDTH_DIGITS = [
  "０",
  "１",
  "２",
  "３",
  "４",
  "５",
  "６",
  "７",
  "８",
  "９",
];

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
  return side === SIDE_RED ? 9 - col : col + 1;
}

// 路数/步数的数字：红方汉字；黑方默认全角，可按需用半角
function numeral(side: Side, value: number, halfWidth = false): string {
  if (side === SIDE_RED) return CN_DIGITS[value - 1] ?? String(value);
  if (halfWidth) return String(value);
  return FULLWIDTH_DIGITS[value] ?? String(value);
}

// 同一路上同方同兵种的棋子，按「前 → 后」排序（靠近对方底线者为前）
function sameFileLine(
  piece: PlayerPiece,
  grid: Grid,
  col: number,
): PlayerPiece[] {
  const line: PlayerPiece[] = [];
  for (const row of grid) {
    const other = row[col];
    if (
      other &&
      other.side !== SIDE_NEUTRAL &&
      other.side === piece.side &&
      other.type === piece.type
    ) {
      line.push(other);
    }
  }
  const frontFirst = piece.side === SIDE_RED ? 1 : -1;
  line.sort((a, b) => (a.row - b.row) * frontFirst);
  return line;
}

// 仕/相 在同一路上不需要前/后：能退的一定在前，能进的一定在后，动作字已能区分
function needsOrderPrefix(type: PlayerPieceType): boolean {
  return type !== PIECE_ADVISOR && type !== PIECE_ELEPHANT;
}

// 中文前缀：两子 前/后；三子 前/中/后；四子以上用「一、二、三…」代替「前」与起点路数
function orderPrefix(lineSize: number, index: number): string {
  if (lineSize === 2) return index === 0 ? "前" : "后";
  if (lineSize === 3) return ["前", "中", "后"][index] ?? "";
  return CN_DIGITS[index] ?? String(index + 1);
}

// WXF 前缀：+（前）/ -（后）/ =（中间）；WXF 语法只有这三个符号
function wxfOrderPrefix(lineSize: number, index: number): string {
  if (index === 0) return "+";
  if (index === lineSize - 1) return "-";
  return "=";
}

// 其他路上是否也有两个以上同方同兵种的棋子：
// 此时「前/后」无法定位是哪一路，必须同时报出起点路数（如「前兵三进一」）
function hasDuplicateOtherLine(piece: PlayerPiece, grid: Grid): boolean {
  const counts = new Map<number, number>();
  for (const row of grid) {
    for (const other of row) {
      if (
        !other ||
        other.side === SIDE_NEUTRAL ||
        other.side !== piece.side ||
        other.type !== piece.type
      ) {
        continue;
      }
      counts.set(other.col, (counts.get(other.col) ?? 0) + 1);
    }
  }
  let duplicated = 0;
  for (const count of counts.values()) {
    if (count > 1) duplicated += 1;
  }
  return duplicated > 1;
}

// 进/退/平 以及随兵种而变的数值
interface MoveGeometry {
  wxfSymbol: string;
  chineseAction: string;
  value: number;
}

function describeGeometry(
  piece: PlayerPiece,
  from: Cell,
  to: Cell,
): MoveGeometry {
  const side = piece.side;
  const dRow = to.row - from.row;
  // 红方朝行号减小的方向前进，黑方相反
  const forward = side === SIDE_RED ? -dRow : dRow;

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
  // 中文记谱（黑方全角数字），如 "炮二平五"、"前兵三进一"、"马８进７"
  chinese: string;
  // 中文记谱（黑方半角数字），如 "马8进7"
  chineseHalf: string;
  // WXF 记谱，如 "C2.5"、"+R2+1"
  wxf: string;
  // ICCS/UCCI 纯坐标，如 "h2e2"
  uci: string;
}

export function formatMove(
  grid: Grid,
  piece: PlayerPiece,
  from: Cell,
  to: Cell,
): FormattedMove {
  const side = piece.side;
  const name = CN_PIECE_NAMES[side][piece.type];
  const { wxfSymbol, chineseAction, value } = describeGeometry(piece, from, to);
  const file = fileNumber(side, from.col);

  // 同一路上有多个同兵种时，用前/后等前缀代替起点路数；
  // 若别路也有多个同兵种，前缀不足以定位，需同时报出起点路数。
  const line = sameFileLine(piece, grid, from.col);
  const index = line.findIndex((other) => other.id === piece.id);
  const useOrder = needsOrderPrefix(piece.type) && line.length > 1 && index >= 0;
  const origin =
    useOrder && !hasDuplicateOtherLine(piece, grid) ? null : file;
  const prefix = useOrder ? orderPrefix(line.length, index) : "";

  const chineseText = (halfWidth: boolean): string => {
    const originText = origin === null ? "" : numeral(side, origin, halfWidth);
    return `${prefix}${name}${originText}${chineseAction}${numeral(side, value, halfWidth)}`;
  };

  return {
    chinese: chineseText(false),
    chineseHalf: chineseText(true),
    wxf: `${useOrder ? wxfOrderPrefix(line.length, index) : ""}${PIECE_LETTERS[piece.type]}${file}${wxfSymbol}${value}`,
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

    moves[i] =
      piece && piece.side !== SIDE_NEUTRAL
        ? formatMove(replay, piece, record.from, record.to)
        : { chinese: "", chineseHalf: "", wxf: "", uci: "" };
  }

  return moves;
}
