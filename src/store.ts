// 对局状态、界面标志与共享常量：所有模块共用同一份 state。
import { createInitialPosition } from "./board";
import type { NotationStyle } from "./notation";
import { STANDARD_RULES, createGrid, getPositionKey } from "./rules";
import { PIECE_SOLDIER, SIDE_NEUTRAL, SIDE_RED } from "./types";
import type {
  AiConfig,
  Attacker,
  Cell,
  EndReason,
  GameRules,
  Grid,
  MoveHint,
  MoveRecord,
  NeutralPieceType,
  PlayerPieceType,
  Side,
} from "./types";

export interface HintState {
  move: Cell;
  attackers: Attacker[];
  pinned: boolean;
}

// 「提示」推荐的走法：只高亮、不落子
export interface Suggestion {
  from: Cell;
  to: Cell;
}

// 回放状态：当前显示的是棋谱中第 ply 步之后的局面
export interface ReplayView {
  ply: number;
  // 棋谱总步数
  total: number;
}

export interface GameState {
  grid: Grid;
  turn: Side;
  selected: Cell | null;
  moves: MoveHint[];
  lastMove: { from: Cell; to: Cell } | null;
  check: boolean;
  winner: Side | null;
  endReason: EndReason | null;
  hint: HintState | null;
  history: MoveRecord[];
  rules: GameRules;
  // 棋谱渲染方式：中文 / WXF / UCI
  notationStyle: NotationStyle;
  // 红黑双方各自是人类还是电脑
  ai: AiConfig;
  // 正在思考的一方（null 表示没有 AI 在思考）
  thinking: Side | null;
  // 「提示」功能使用的难度等级（与双方 AI 无关）
  hintLevel: number;
  // AI 推荐的走法（高亮显示，不自动执行）
  suggestion: Suggestion | null;
  // 回放/回看状态（null 表示正在实时对局）
  replay: ReplayView | null;
  // 重复局面待裁定：无法自动判定长将时，由玩家选择红胜 / 黑胜 / 和棋
  adjudication: boolean;
  // 每手之后的局面键：positionKeys[i] = 第 i 手走完时的局面（[0] = 开局前），
  // 与 history 等长 + 1，用于重复局面（三次）判定
  positionKeys: string[];
  // 行棋动画等级：0 = 无动画，1（最慢）～5（最快）
  animationLevel: number;
  // 音效开关（默认开启）
  soundEnabled: boolean;
}

// 编辑局面时使用的画笔：放置指定棋子（含中立棋子），或橡皮擦
export type EditBrush =
  | { kind: "piece"; side: Side; type: PlayerPieceType }
  | { kind: "piece"; side: typeof SIDE_NEUTRAL; type: NeutralPieceType }
  | { kind: "erase" };

// 进入编辑前的局面快照，用于「取消」恢复
export interface EditSnapshot {
  grid: Grid;
  turn: Side;
  history: MoveRecord[];
  lastMove: { from: Cell; to: Cell } | null;
  check: boolean;
  winner: Side | null;
  endReason: EndReason | null;
  rules: GameRules;
  positionKeys: string[];
  adjudication: boolean;
}

export interface EditState {
  active: boolean;
  brush: EditBrush;
  snapshot: EditSnapshot | null;
}

export const SIDE_NAMES: Record<Side, string> = {
  red: "红方",
  black: "黑方",
};

export const END_REASONS: Record<EndReason, string> = {
  capture: "擒王",
  checkmate: "将死",
  stalemate: "困毙",
  draw: "黑方欠行",
  insufficient: "子力不足",
  repetition: "长将",
  "mutual-check": "双方长将",
  "adjudicated-win": "裁定",
  "adjudicated-draw": "裁定",
};

export const END_DETAILS: Record<EndReason, (loser: Side) => string> = {
  capture: (loser) => `${SIDE_NAMES[loser]}的将/帥被擒`,
  checkmate: (loser) => `${SIDE_NAMES[loser]}被将死，无子可解`,
  stalemate: (loser) => `${SIDE_NAMES[loser]}无子可动，判负（困毙）`,
  draw: () => "黑方无子可动（欠行），按自定义规则判和",
  insufficient: () => "双方子力不足，无法将杀或困毙，判和",
  repetition: (loser) => `${SIDE_NAMES[loser]}单方面长将（局面三次重复），判负`,
  "mutual-check": () => "双方互相长将（局面三次重复），判和",
  "adjudicated-win": (loser) =>
    `重复局面无法自动判定，经玩家裁定：${SIDE_NAMES[loser]}负`,
  "adjudicated-draw": () => "重复局面无法自动判定，经玩家裁定为和棋",
};

// 行棋动画等级：0 = 无动画，1（最慢）～5（最快）的耗时（ms）。
// 同一等级下耗时固定，与棋子走的距离无关。
export const MOVE_ANIMATION_DURATIONS = [0, 700, 520, 380, 270, 180] as const;
export const MAX_MOVE_ANIMATION_LEVEL = MOVE_ANIMATION_DURATIONS.length - 1;
export const DEFAULT_MOVE_ANIMATION_LEVEL = 3;
const MOVE_ANIMATION_STORAGE_KEY = "xiangqi.moveAnimation";

function readStoredAnimationLevel(): number {
  try {
    const raw = localStorage.getItem(MOVE_ANIMATION_STORAGE_KEY);
    if (!raw) return DEFAULT_MOVE_ANIMATION_LEVEL;
    const level = Number(raw);
    if (
      Number.isInteger(level) &&
      level >= 0 &&
      level <= MAX_MOVE_ANIMATION_LEVEL
    ) {
      return level;
    }
    // 记录非法时清理旧值
    localStorage.removeItem(MOVE_ANIMATION_STORAGE_KEY);
  } catch {
    // localStorage 不可用时用默认等级
  }
  return DEFAULT_MOVE_ANIMATION_LEVEL;
}

export function saveAnimationLevel(level: number): void {
  try {
    localStorage.setItem(MOVE_ANIMATION_STORAGE_KEY, String(level));
  } catch {
    // 忽略存储失败
  }
}

// 音效开关（默认开启）
const SOUND_STORAGE_KEY = "xiangqi.sound";

function readStoredSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // 忽略存储失败
  }
}

export const state: GameState = {
  grid: createGrid(createInitialPosition()),
  turn: SIDE_RED,
  selected: null,
  moves: [],
  lastMove: null,
  check: false,
  winner: null,
  endReason: null,
  // { move, attackers, pinned }：悬浮/点击送将点位的提示
  hint: null,
  history: [],
  rules: { ...STANDARD_RULES },
  notationStyle: "chinese",
  ai: {
    red: { enabled: false, level: 4 },
    black: { enabled: true, level: 4 },
  },
  thinking: null,
  hintLevel: 6,
  suggestion: null,
  replay: null,
  positionKeys: [],
  adjudication: false,
  animationLevel: readStoredAnimationLevel(),
  soundEnabled: readStoredSoundEnabled(),
};

// 开局前的局面键（之后每走一手由 makeMove 追加）
state.positionKeys.push(getPositionKey(state.grid, state.turn));

export const edit: EditState = {
  active: false,
  brush: { kind: "piece", side: SIDE_RED, type: PIECE_SOLDIER },
  snapshot: null,
};

// 是否翻转棋盘视角（显示 → 翻转棋盘），仅影响显示与点击映射
export let boardFlipped = false;

export function setBoardFlipped(value: boolean): void {
  boardFlipped = value;
}

// 人机设置：视角跟随玩家的执子方（由调用方 render）
// AI 执红、玩家执黑 → 红上黑下；玩家执红、AI 执黑 → 红下黑上；其余组合不改动
export function syncBoardFlipForAi(ai: AiConfig): void {
  if (ai.red.enabled && !ai.black.enabled) boardFlipped = true;
  else if (!ai.red.enabled && ai.black.enabled) boardFlipped = false;
}

// 将杀/欠行的锁死特效是否已播过（避免每次重绘重播）
export let terminalEffectShown = false;

export function markTerminalEffectShown(): void {
  terminalEffectShown = true;
}

export function resetTerminalEffect(): void {
  terminalEffectShown = false;
}

export function cloneGrid(grid: Grid): Grid {
  return grid.map((row) => row.map((piece) => (piece ? { ...piece } : null)));
}

export function isSameCell(a: Cell | null, b: Cell | null): boolean {
  return a !== null && b !== null && a.col === b.col && a.row === b.row;
}
