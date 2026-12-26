// 全局共享类型定义。

export const SIDE_RED   = "red";
export const SIDE_BLACK = "black";
// 中立：不属于红黑任何一方
export const SIDE_NEUTRAL = "neutral";
// 行棋方顺序：红先黑后
export const SIDES = [SIDE_RED, SIDE_BLACK] as const;

export type Side = (typeof SIDES)[number];
// 棋子的归属：红方、黑方或中立
export type PieceSide = Side | typeof SIDE_NEUTRAL;

// 兵种
export const PIECE_GENERAL  = "general";
export const PIECE_ADVISOR  = "advisor";
export const PIECE_ELEPHANT = "elephant";
export const PIECE_HORSE    = "horse";
export const PIECE_CHARIOT  = "chariot";
export const PIECE_CANNON   = "cannon";
export const PIECE_SOLDIER  = "soldier";

// 兵种顺序：与编辑面板棋盒的排列一致
export const PIECE_TYPES = [
  PIECE_GENERAL,
  PIECE_ADVISOR,
  PIECE_ELEPHANT,
  PIECE_HORSE,
  PIECE_CHARIOT,
  PIECE_CANNON,
  PIECE_SOLDIER,
] as const;

export type PlayerPieceType = (typeof PIECE_TYPES)[number];

// 中立棋子：不能移动，但会占点、挡路、当炮架、蹩马腿
// 俑：可被双方吃掉，吃后从棋盘移除
// 墩：不可被吃，永远占据该点
export const PIECE_YONG = "yong";
export const PIECE_DUN  = "dun";
export const NEUTRAL_PIECE_TYPES = [PIECE_YONG, PIECE_DUN] as const;

export type NeutralPieceType = (typeof NEUTRAL_PIECE_TYPES)[number];

// 全部兵种（含中立）
export const ALL_PIECE_TYPES = [
  ...PIECE_TYPES,
  ...NEUTRAL_PIECE_TYPES,
] as const;

export type PieceType = (typeof ALL_PIECE_TYPES)[number];

interface PieceBase {
  id: string;
  col: number;
  row: number;
  label: string;
  sideName: string;
}

// 红黑双方的棋子
export interface PlayerPiece extends PieceBase {
  side: Side;
  type: PlayerPieceType;
}

// 中立棋子
export interface NeutralPiece extends PieceBase {
  side: typeof SIDE_NEUTRAL;
  type: NeutralPieceType;
}

export type Piece = PlayerPiece | NeutralPiece;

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
  type: PlayerPieceType;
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

// 终局原因
export const END_CAPTURE           = "capture";
export const END_CHECKMATE         = "checkmate";
export const END_STALEMATE         = "stalemate";
export const END_DRAW              = "draw";
export const END_INSUFFICIENT      = "insufficient";
export const END_REPETITION        = "repetition";
export const END_MUTUAL_CHECK      = "mutual-check";
export const END_ADJUDICATED_WIN   = "adjudicated-win";
export const END_ADJUDICATED_DRAW  = "adjudicated-draw";

export const END_REASON_VALUES = [
  END_CAPTURE,
  END_CHECKMATE,
  END_STALEMATE,
  END_DRAW,
  END_INSUFFICIENT,
  END_REPETITION,
  END_MUTUAL_CHECK,
  END_ADJUDICATED_WIN,
  END_ADJUDICATED_DRAW,
] as const;

// 和棋原因：欠行判和 / 双方子力不足
export type DrawReason = typeof END_STALEMATE | typeof END_INSUFFICIENT;

// 前两种表示对局继续，draw 为和棋（reason 说明和棋原因），后两种表示一方判负
export type GameStatus =
  | { status: "playing" | "check"; winner: null; loser: null }
  | { status: "draw"; winner: null; loser: null; reason: DrawReason }
  | { status: "checkmate" | "stalemate"; winner: Side; loser: Side };

export type EndReason = (typeof END_REASON_VALUES)[number];

// 一方的对战方式：人类或电脑
export interface AiSettings {
  enabled: boolean;
  // 难度等级 0-10（0 = 猴子，纯随机），见 src/ai.ts 的 DIFFICULTIES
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
  type: PlayerPieceType;
  from: Cell;
  to: Cell;
  captured: Piece | null;
}
