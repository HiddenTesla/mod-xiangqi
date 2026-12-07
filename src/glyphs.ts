// 棋子用字方案：红方车马是否使用单人旁，以及黑方炮的写法。
// 只影响显示用字（棋子、棋盒、右键菜单），不影响记谱与 FEN。
import {
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_HORSE,
  SIDE_BLACK,
  SIDE_RED,
} from "./types";
import type { PieceType, Side } from "./types";

export type BlackCannonGlyph = "pao" | "pao2" | "bao";

export interface BlackCannonOption {
  id: BlackCannonGlyph;
  label: string;
  note: string;
}

export const BLACK_CANNON_OPTIONS: readonly BlackCannonOption[] = [
  { id: "pao", label: "炮", note: "火字旁，简体写法" },
  { id: "pao2", label: "砲", note: "石字旁，传统写法" },
  { id: "bao", label: "包", note: "古谱写法" },
];

export const DEFAULT_RED_RADICAL = true;
export const DEFAULT_BLACK_CANNON_GLYPH: BlackCannonGlyph = "pao2";

const RED_RADICAL_STORAGE_KEY = "xiangqi.redRadical";
const BLACK_CANNON_STORAGE_KEY = "xiangqi.blackCannon";

const BASE_LABELS: Record<Side, Record<PieceType, string>> = {
  [SIDE_RED]: {
    general: "帥",
    advisor: "仕",
    elephant: "相",
    horse: "馬",
    chariot: "車",
    cannon: "炮",
    soldier: "兵",
  },
  [SIDE_BLACK]: {
    general: "將",
    advisor: "士",
    elephant: "象",
    horse: "馬",
    chariot: "車",
    cannon: "砲",
    soldier: "卒",
  },
};

export function isBlackCannonGlyph(value: string): value is BlackCannonGlyph {
  return BLACK_CANNON_OPTIONS.some((option) => option.id === value);
}

function readRedRadical(): boolean {
  try {
    const stored = localStorage.getItem(RED_RADICAL_STORAGE_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
    if (stored !== null) localStorage.removeItem(RED_RADICAL_STORAGE_KEY);
  } catch {
    // localStorage 不可用时使用默认值
  }
  return DEFAULT_RED_RADICAL;
}

function readBlackCannonGlyph(): BlackCannonGlyph {
  try {
    const stored = localStorage.getItem(BLACK_CANNON_STORAGE_KEY);
    if (stored && isBlackCannonGlyph(stored)) return stored;
    if (stored !== null) localStorage.removeItem(BLACK_CANNON_STORAGE_KEY);
  } catch {
    // localStorage 不可用时使用默认值
  }
  return DEFAULT_BLACK_CANNON_GLYPH;
}

let redRadical = readRedRadical();
let blackCannonGlyph = readBlackCannonGlyph();

export function getBlackCannonOption(
  glyph: BlackCannonGlyph,
): BlackCannonOption {
  return (
    BLACK_CANNON_OPTIONS.find((option) => option.id === glyph) ??
    BLACK_CANNON_OPTIONS[0]
  );
}

export function getRedRadical(): boolean {
  return redRadical;
}

export function getBlackCannonGlyph(): BlackCannonGlyph {
  return blackCannonGlyph;
}

export function setRedRadical(enabled: boolean): void {
  redRadical = enabled;
  try {
    localStorage.setItem(RED_RADICAL_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // 忽略隐私模式下的写入失败
  }
}

export function setBlackCannonGlyph(glyph: BlackCannonGlyph): void {
  blackCannonGlyph = glyph;
  try {
    localStorage.setItem(BLACK_CANNON_STORAGE_KEY, glyph);
  } catch {
    // 忽略隐私模式下的写入失败
  }
}

// 按当前用字方案取棋子的显示文字。
export function getPieceLabel(side: Side, type: PieceType): string {
  if (side === SIDE_RED && redRadical) {
    if (type === PIECE_CHARIOT) return "俥";
    if (type === PIECE_HORSE) return "傌";
  }
  if (side === SIDE_BLACK && type === PIECE_CANNON) {
    return getBlackCannonOption(blackCannonGlyph).label;
  }
  return BASE_LABELS[side][type];
}
