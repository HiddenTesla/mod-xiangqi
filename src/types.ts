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

// 前两种表示对局继续，draw 为和棋，后两种表示一方判负
export type GameStatus =
  | { status: "playing" | "check"; winner: null; loser: null }
  | { status: "draw"; winner: null; loser: null }
  | { status: "checkmate" | "stalemate"; winner: Side; loser: Side };

export type EndReason = "capture" | "checkmate" | "stalemate" | "draw";

// 一步棋的记录，供棋谱显示与悔棋使用
export interface MoveRecord {
  side: Side;
  type: PieceType;
  from: Cell;
  to: Cell;
  captured: Piece | null;
  // WXF 标准记谱，如 "C2.5"
  wxf: string;
  // ICCS/UCCI 纯坐标，如 "h2e2"
  uci: string;
}
