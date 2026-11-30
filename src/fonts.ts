// 棋子可选字体。全部为系统字体，不产生任何网络请求。
// stack 同时给出英文名与中文名，以兼容 Windows / macOS / Linux。
export type FontId = "kaiti" | "lishu" | "songti" | "heiti";

export interface PieceFont {
  id: FontId;
  name: string;
  note: string;
  stack: string;
  // 字号相对棋子直径的比例，用于不同字体的视觉大小微调
  scale: number;
}

export const DEFAULT_FONT_ID: FontId = "kaiti";

const STORAGE_KEY = "xiangqi.pieceFont";

export const PIECE_FONTS: readonly PieceFont[] = [
  {
    id: "kaiti",
    name: "楷体",
    note: "毛笔楷书，传统象棋首选",
    stack: '"KaiTi", "STKaiti", "Kaiti SC", "Kaiti TC", "楷体", serif',
    scale: 0.58,
  },
  {
    id: "lishu",
    name: "隶书",
    note: "蚕头燕尾，字形扁平古雅",
    stack: '"LiSu", "Baoli SC", "STLiti", "隶书", serif',
    scale: 0.56,
  },
  {
    id: "songti",
    name: "宋体",
    note: "横细竖粗，印刷感强",
    stack: '"SimSun", "Songti SC", "STSong", "宋体", serif',
    scale: 0.56,
  },
  {
    id: "heiti",
    name: "黑体",
    note: "现代无衬线，厚重醒目",
    stack: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", "黑体", sans-serif',
    scale: 0.54,
  },
];

function isFontId(value: string): value is FontId {
  return PIECE_FONTS.some((font) => font.id === value);
}

export function getFont(fontId: string): PieceFont {
  return PIECE_FONTS.find((font) => font.id === fontId) ?? PIECE_FONTS[0];
}

export function getStoredFontId(): FontId {
  try {
    const fontId = localStorage.getItem(STORAGE_KEY);
    if (!fontId) return DEFAULT_FONT_ID;
    if (isFontId(fontId)) return fontId;
    // 记录的是已移除的字体（例如行楷），清理旧值
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage 不可用时回退到默认字体
  }
  return DEFAULT_FONT_ID;
}

export function applyFont(fontId: string): FontId {
  const font = getFont(fontId);
  const root = document.documentElement;
  root.style.setProperty("--piece-font", font.stack);
  root.style.setProperty("--piece-font-scale", String(font.scale));
  return font.id;
}

export function saveFontId(fontId: FontId): void {
  try {
    localStorage.setItem(STORAGE_KEY, fontId);
  } catch {
    // 忽略隐私模式下的写入失败
  }
}
