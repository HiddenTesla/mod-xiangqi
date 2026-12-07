// 棋盘可选样式。全部由 CSS 变量驱动，不加载任何图片或字体。
export type BoardStyleId = "wood" | "bamboo" | "paper" | "ink";

export interface BoardStyle {
  id: BoardStyleId;
  name: string;
  note: string;
  // 棋盘底色（自上而下的三段渐变）
  background: readonly [string, string, string];
  // 棋盘线、九宫线与外框
  line: string;
  // 楚河漢界文字
  river: string;
}

export const DEFAULT_BOARD_STYLE_ID: BoardStyleId = "wood";

const STORAGE_KEY = "xiangqi.boardStyle";

export const BOARD_STYLES: readonly BoardStyle[] = [
  {
    id: "wood",
    name: "原木",
    note: "经典黄杨木色",
    background: ["#f4e0b6", "#e9cf9b", "#d9b77e"],
    line: "#6f4d26",
    river: "#8a6537",
  },
  {
    id: "bamboo",
    name: "竹青",
    note: "淡雅青绿，久看不累",
    background: ["#eef3d9", "#dfe8c0", "#cbd8a6"],
    line: "#4f6b3a",
    river: "#5f7d45",
  },
  {
    id: "paper",
    name: "宣纸",
    note: "素净米白，传统书卷气",
    background: ["#fdfbf3", "#f7f0e1", "#efe4cd"],
    line: "#7b6b53",
    river: "#8b7a5e",
  },
  {
    id: "ink",
    name: "墨玉",
    note: "深色棋面，夜战风格",
    background: ["#39414a", "#2c333a", "#20252a"],
    line: "#9fb2c1",
    river: "#c2d1dd",
  },
];

function isBoardStyleId(value: string): value is BoardStyleId {
  return BOARD_STYLES.some((style) => style.id === value);
}

export function getBoardStyle(styleId: string): BoardStyle {
  return BOARD_STYLES.find((style) => style.id === styleId) ?? BOARD_STYLES[0];
}

export function getStoredBoardStyleId(): BoardStyleId {
  try {
    const styleId = localStorage.getItem(STORAGE_KEY);
    if (!styleId) return DEFAULT_BOARD_STYLE_ID;
    if (isBoardStyleId(styleId)) return styleId;
    // 记录的是已移除的样式，清理旧值
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage 不可用时回退到默认样式
  }
  return DEFAULT_BOARD_STYLE_ID;
}

export function applyBoardStyle(styleId: string): BoardStyleId {
  const style = getBoardStyle(styleId);
  const root = document.documentElement;
  root.style.setProperty("--board-bg-top", style.background[0]);
  root.style.setProperty("--board-bg-mid", style.background[1]);
  root.style.setProperty("--board-bg-bottom", style.background[2]);
  root.style.setProperty("--board-line", style.line);
  root.style.setProperty("--board-river", style.river);
  return style.id;
}

export function saveBoardStyleId(styleId: BoardStyleId): void {
  try {
    localStorage.setItem(STORAGE_KEY, styleId);
  } catch {
    // 忽略隐私模式下的写入失败
  }
}
