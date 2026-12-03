// 全局共享类型定义。
export type Side = "red" | "black";

export type PieceType =
  | "general"
  | "advisor"
  | "elephant"
  | "horse"
  | "chariot"
  | "cannon"
  | "soldier";

export interface Piece {
  id: string;
  side: Side;
  type: PieceType;
  col: number;
  row: number;
  label: string;
  sideName: string;
}

export interface Cell {
  col: number;
  row: number;
}

// 行优先的棋盘：grid[row][col]
export type Grid = (Piece | null)[][];

export interface Move {
  col: number;
  row: number;
  capture: boolean;
}

// 伪合法走法 + 是否合法（legal=false 表示走后自家会被将军）
export interface MoveHint extends Move {
  legal: boolean;
}

export interface Attacker {
  id: string;
  type: PieceType;
  col: number;
  row: number;
}

// 自定义走法规则开关
export interface GameRules {
  // 黑马不受蹩脚（马腿）限制
  blackHorseFree: boolean;
  // 黑方欠行（无子可动）时不判负，改为和棋
  blackStalemateDraw: boolean;
  // 黑方可以走成「将帅见面」，该局面视为黑方照将（红方不能无视）
  blackFacingAllowed: boolean;
}

// 和棋原因：欠行判和 / 双方子力不足
export type DrawReason = "stalemate" | "insufficient";

// 前两种表示对局继续，draw 为和棋（reason 说明和棋原因），后两种表示一方判负
export type GameStatus =
  | { status: "playing" | "check"; winner: null; loser: null }
  | { status: "draw"; winner: null; loser: null; reason: DrawReason }
  | { status: "checkmate" | "stalemate"; winner: Side; loser: Side };

export type EndReason =
  | "capture"
  | "checkmate"
  | "stalemate"
  | "draw"
  | "insufficient";

// 一方的对战方式：人类或电脑
export interface AiSettings {
  enabled: boolean;
  // 难度等级 1-10，见 src/ai.ts 的 DIFFICULTIES
  level: number;
}

// 红黑双方各自的对战方式
export interface AiConfig {
  red: AiSettings;
  black: AiSettings;
}

// 一步棋的记录，供棋谱显示与悔棋使用。
// 记谱文本不在这里存，由 formatHistory() 回放局面后按所选记谱方式渲染。
export interface MoveRecord {
  side: Side;
  type: PieceType;
  from: Cell;
  to: Cell;
  captured: Piece | null;
}
