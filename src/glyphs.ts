// 棋子用字方案：繁体/简体、红方车马是否使用单人旁，以及黑方炮的写法。
// 只影响显示用字（棋子、棋盒、右键菜单），不影响记谱与 FEN。
import {
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_DUN,
  PIECE_HORSE,
  PIECE_YONG,
  SIDE_BLACK,
  SIDE_NEUTRAL,
  SIDE_RED,
} from "./types";
import type {
  NeutralPieceType,
  PieceSide,
  PieceType,
  PlayerPieceType,
  Side,
} from "./types";

export type BlackCannonGlyph = "pao" | "pao2" | "bao";

export type PieceScript = "traditional" | "simplified";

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

export const DEFAULT_TRADITIONAL = true;
export const DEFAULT_RED_RADICAL = true;
export const DEFAULT_BLACK_CANNON_GLYPH: BlackCannonGlyph = "pao2";

const TRADITIONAL_STORAGE_KEY = "xiangqi.traditional";
const RED_RADICAL_STORAGE_KEY = "xiangqi.redRadical";
const BLACK_CANNON_STORAGE_KEY = "xiangqi.blackCannon";

// 黑方炮由「黑方炮的写法」单独控制（砲不视作繁体），不走这套繁简表。
const SCRIPT_LABELS: Record<
  PieceScript,
  Record<Side, Record<PlayerPieceType, string>>
> = {
  traditional: {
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
  },
  simplified: {
    [SIDE_RED]: {
      general: "帅",
      advisor: "仕",
      elephant: "相",
      horse: "马",
      chariot: "车",
      cannon: "炮",
      soldier: "兵",
    },
    [SIDE_BLACK]: {
      general: "将",
      advisor: "士",
      elephant: "象",
      horse: "马",
      chariot: "车",
      cannon: "炮",
      soldier: "卒",
    },
  },
};

// 红方车马的单人旁写法：简体也有对应字形（伡 / 㐷）。
const RADICAL_LABELS: Record<
  PieceScript,
  { chariot: string; horse: string }
> = {
  traditional: { chariot: "俥", horse: "傌" },
  simplified: { chariot: "伡", horse: "㐷" },
};

// 中立棋子用字不受繁简与红方单人旁方案影响。
const NEUTRAL_LABELS: Record<NeutralPieceType, string> = {
  [PIECE_YONG]: "俑",
  [PIECE_DUN]: "墩",
};

function readTraditional(): boolean {
  try {
    const stored = localStorage.getItem(TRADITIONAL_STORAGE_KEY);
    if (stored === "on") return true;
    if (stored === "off") return false;
    if (stored !== null) localStorage.removeItem(TRADITIONAL_STORAGE_KEY);
  } catch {
    // localStorage 不可用时使用默认值
  }
  return DEFAULT_TRADITIONAL;
}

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

let traditional = readTraditional();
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

export function getTraditional(): boolean {
  return traditional;
}

export function getRedRadical(): boolean {
  return redRadical;
}

export function getBlackCannonGlyph(): BlackCannonGlyph {
  return blackCannonGlyph;
}

export function setTraditional(enabled: boolean): void {
  traditional = enabled;
  try {
    localStorage.setItem(TRADITIONAL_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // 忽略隐私模式下的写入失败
  }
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
// 中立棋子固定用「俑」「墩」；
// 黑方炮只受「黑方炮的写法」影响（砲不随繁简变化）；
// 红方车马按「繁简 × 单人旁」四种组合取字。
export function getPieceLabel(side: PieceSide, type: PieceType): string {
  if (side === SIDE_NEUTRAL || type === PIECE_YONG || type === PIECE_DUN) {
    return NEUTRAL_LABELS[type === PIECE_DUN ? PIECE_DUN : PIECE_YONG];
  }
  if (side === SIDE_BLACK && type === PIECE_CANNON) {
    return getBlackCannonOption(blackCannonGlyph).label;
  }
  const script: PieceScript = traditional ? "traditional" : "simplified";
  if (side === SIDE_RED && redRadical) {
    if (type === PIECE_CHARIOT) return RADICAL_LABELS[script].chariot;
    if (type === PIECE_HORSE) return RADICAL_LABELS[script].horse;
  }
  return SCRIPT_LABELS[script][side][type];
}
