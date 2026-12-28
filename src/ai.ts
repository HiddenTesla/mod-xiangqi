// 中国象棋 AI：紧凑棋盘表示 + Alpha-Beta 搜索。
// 纯本地计算、不联网，由 src/ai-worker.ts 在 Web Worker 中调用，
// 也可在主线程同步调用（Worker 不可用时兜底）。
import { COLS, ROWS, createInitialPosition } from "./board";
import { PIECE_YONG, SIDE_NEUTRAL, SIDE_RED } from "./types";
import type { GameRules, Grid, PlayerPieceType, Side } from "./types";

const SIZE = COLS * ROWS;
const MAX_PLY = 64;
// 将杀分值；加减层数用于区分杀棋远近（越快将杀越好）
const MATE = 30000;
const INF = 1_000_000;

// ---------- 棋子编码 ----------

const GENERAL = 1;
const ADVISOR = 2;
const ELEPHANT = 3;
const HORSE = 4;
const CHARIOT = 5;
const CANNON = 6;
const SOLDIER = 7;
// 中立棋子编码（不属于红黑任何一方）
const YONG = 8; // 俑：可被吃
const DUN = 9; // 墩：不可被吃

const CODE_BY_TYPE: Record<PlayerPieceType, number> = {
  general: GENERAL,
  advisor: ADVISOR,
  elephant: ELEPHANT,
  horse: HORSE,
  chariot: CHARIOT,
  cannon: CANNON,
  soldier: SOLDIER,
};

// 子力价值，下标即兵种编码（将/帥由将杀判定体现，不参与子力比较）。
// 中立棋子不参与子力得失：俑只给很小的吃子排序分，墩不可被吃。
const VALUES = [0, 0, 200, 200, 420, 900, 450, 100, 60, 0];

const ORTHOGONAL_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const DIAGONAL_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const ELEPHANT_STEPS = [
  [2, 2],
  [2, -2],
  [-2, 2],
  [-2, -2],
] as const;

// 马从马所在格到目标格的位移，以及马腿相对马的位置
const HORSE_STEPS = [
  { dr: 1, dc: 2, legDr: 0, legDc: 1 },
  { dr: 1, dc: -2, legDr: 0, legDc: -1 },
  { dr: -1, dc: 2, legDr: 0, legDc: 1 },
  { dr: -1, dc: -2, legDr: 0, legDc: -1 },
  { dr: 2, dc: 1, legDr: 1, legDc: 0 },
  { dr: 2, dc: -1, legDr: 1, legDc: 0 },
  { dr: -2, dc: 1, legDr: -1, legDc: 0 },
  { dr: -2, dc: -1, legDr: -1, legDc: 0 },
] as const;

// ---------- 难度 ----------

export interface Difficulty {
  level: number;
  name: string;
  note: string;
  maxDepth: number;
  timeMs: number;
  // 随机走子的概率：低难度偶尔（或多数时候）随意走
  randomRate: number;
  // 多样度：在「最佳着法分数 - variety」之内的着法里按权重随机选，0 = 只走最佳
  variety: number;
}

export const DIFFICULTIES: readonly Difficulty[] = [
  {
    level: 0,
    name: "猴子",
    note: "完全不看棋理，随便挑一步",
    maxDepth: 0,
    timeMs: 0,
    randomRate: 1,
    variety: 0,
  },
  {
    level: 1,
    name: "入门",
    note: "多半随机走子",
    maxDepth: 1,
    timeMs: 80,
    randomRate: 0.9,
    variety: 60,
  },
  {
    level: 2,
    name: "新手",
    note: "只看一步，常走漏着",
    maxDepth: 1,
    timeMs: 120,
    randomRate: 0.55,
    variety: 45,
  },
  {
    level: 3,
    name: "初级",
    note: "看两步",
    maxDepth: 2,
    timeMs: 180,
    randomRate: 0.3,
    variety: 35,
  },
  {
    level: 4,
    name: "业余",
    note: "看两步，偶尔随意",
    maxDepth: 2,
    timeMs: 260,
    randomRate: 0.15,
    variety: 28,
  },
  {
    level: 5,
    name: "中级",
    note: "看三步",
    maxDepth: 3,
    timeMs: 360,
    randomRate: 0.08,
    variety: 22,
  },
  {
    level: 6,
    name: "熟练",
    note: "看四步",
    maxDepth: 4,
    timeMs: 500,
    randomRate: 0.03,
    variety: 16,
  },
  {
    level: 7,
    name: "高手",
    note: "看五步",
    maxDepth: 5,
    timeMs: 700,
    randomRate: 0.01,
    variety: 12,
  },
  {
    level: 8,
    name: "大师",
    note: "看六步",
    maxDepth: 6,
    timeMs: 1000,
    randomRate: 0,
    variety: 8,
  },
  {
    level: 9,
    name: "宗师",
    note: "限时深度搜索",
    maxDepth: 10,
    timeMs: 1600,
    randomRate: 0,
    variety: 6,
  },
  {
    level: 10,
    name: "无敌",
    note: "长时间思考",
    maxDepth: 16,
    timeMs: 2600,
    randomRate: 0,
    variety: 3,
  },
];

export const MIN_LEVEL = 0;
export const MAX_LEVEL = DIFFICULTIES.length - 1;

export function getDifficulty(level: number): Difficulty {
  const clamped = Math.min(
    MAX_LEVEL,
    Math.max(MIN_LEVEL, Math.round(level)),
  );
  return DIFFICULTIES[clamped - MIN_LEVEL];
}

// ---------- 开局库 ----------
// 开局库只给常见开局着法一点「偏好加分」，不写死概率：
// 同一局面下若有多个着法评分接近，仍按接近程度随机挑一个。

interface BookMove {
  from: number;
  to: number;
}

interface BookNode {
  move: BookMove;
  children?: BookNode[];
}

const squareIndex = (col: number, row: number): number => row * COLS + col;

const bookMove = (
  fromCol: number,
  fromRow: number,
  toCol: number,
  toRow: number,
): BookMove => ({
  from: squareIndex(fromCol, fromRow),
  to: squareIndex(toCol, toRow),
});

const OPENING_TREE: BookNode[] = [
  {
    // 炮二平五（中炮）
    move: bookMove(7, 7, 4, 7),
    children: [
      {
        // 馬8进7（屏风马）
        move: bookMove(7, 0, 6, 2),
        children: [
          { move: bookMove(7, 9, 6, 7) }, // 马二进三
          { move: bookMove(8, 9, 7, 9) }, // 车一平二
        ],
      },
      {
        // 馬2进3（屏风马）
        move: bookMove(1, 0, 2, 2),
        children: [
          { move: bookMove(7, 9, 6, 7) }, // 马二进三
          { move: bookMove(8, 9, 7, 9) }, // 车一平二
        ],
      },
      {
        // 炮8平5（顺炮）
        move: bookMove(7, 2, 4, 2),
        children: [{ move: bookMove(7, 9, 6, 7) }],
      },
      {
        // 炮2平5（列炮）
        move: bookMove(1, 2, 4, 2),
        children: [{ move: bookMove(7, 9, 6, 7) }],
      },
    ],
  },
  {
    // 炮八平五（中炮）
    move: bookMove(1, 7, 4, 7),
    children: [
      {
        move: bookMove(7, 0, 6, 2), // 馬8进7
        children: [
          { move: bookMove(1, 9, 2, 7) }, // 马八进七
          { move: bookMove(7, 9, 6, 7) }, // 马二进三
        ],
      },
      {
        move: bookMove(1, 0, 2, 2), // 馬2进3
        children: [
          { move: bookMove(1, 9, 2, 7) },
          { move: bookMove(7, 9, 6, 7) },
        ],
      },
      {
        move: bookMove(7, 2, 4, 2), // 炮8平5
        children: [
          { move: bookMove(1, 9, 2, 7) },
          { move: bookMove(7, 9, 6, 7) },
        ],
      },
      {
        move: bookMove(1, 2, 4, 2), // 炮2平5
        children: [
          { move: bookMove(1, 9, 2, 7) },
          { move: bookMove(7, 9, 6, 7) },
        ],
      },
    ],
  },
  {
    // 兵七进一（仙人指路）
    move: bookMove(2, 6, 2, 5),
    children: [
      {
        move: bookMove(1, 2, 2, 2), // 炮2平3（卒底炮）
        children: [
          { move: bookMove(1, 9, 2, 7) }, // 马八进七
          { move: bookMove(7, 9, 6, 7) }, // 马二进三
        ],
      },
      {
        move: bookMove(7, 0, 6, 2), // 馬8进7
        children: [
          { move: bookMove(1, 9, 2, 7) },
          { move: bookMove(7, 9, 6, 7) },
        ],
      },
      {
        move: bookMove(6, 3, 6, 4), // 卒7进1
        children: [{ move: bookMove(1, 9, 2, 7) }],
      },
    ],
  },
  {
    // 相三进五（飞相局）
    move: bookMove(6, 9, 4, 7),
    children: [
      {
        move: bookMove(7, 2, 4, 2), // 炮8平5
        children: [
          { move: bookMove(2, 6, 2, 5) }, // 兵七进一
          { move: bookMove(1, 9, 2, 7) }, // 马八进七
        ],
      },
      {
        move: bookMove(7, 0, 6, 2), // 馬8进7
        children: [
          { move: bookMove(2, 6, 2, 5) },
          { move: bookMove(1, 9, 2, 7) },
        ],
      },
      {
        move: bookMove(2, 3, 2, 4), // 卒3进1
        children: [{ move: bookMove(1, 9, 2, 7) }],
      },
    ],
  },
  {
    // 马八进七（起马局）
    move: bookMove(1, 9, 2, 7),
    children: [
      {
        move: bookMove(2, 3, 2, 4), // 卒3进1
        children: [
          { move: bookMove(7, 9, 6, 7) }, // 马二进三
          { move: bookMove(0, 9, 1, 9) }, // 车九平八
        ],
      },
      {
        move: bookMove(7, 2, 4, 2), // 炮8平5
        children: [
          { move: bookMove(7, 9, 6, 7) },
          { move: bookMove(0, 9, 1, 9) },
        ],
      },
    ],
  },
];

// 开局库着法的搜索深度与时间上限：开局阶段局面简单
const BOOK_DEPTH = 4;
const BOOK_SEARCH_MS = 400;

function initialEnginePosition(): Int8Array {
  const pos = new Int8Array(SIZE);
  for (const piece of createInitialPosition()) {
    const code = CODE_BY_TYPE[piece.type];
    pos[piece.row * COLS + piece.col] = piece.side === SIDE_RED ? code : -code;
  }
  return pos;
}

// 局面键：与规则无关的紧凑字符串（含行棋方）
function positionKey(pos: Int8Array, side: 1 | -1): string {
  let key = side === 1 ? "r" : "b";
  for (let index = 0; index < SIZE; index++) {
    key += String.fromCharCode(pos[index] + 64);
  }
  return key;
}

function buildOpeningBook(): Map<string, Set<number>> {
  const book = new Map<string, Set<number>>();

  const walk = (nodes: BookNode[], pos: Int8Array, side: 1 | -1): void => {
    const key = positionKey(pos, side);
    let moves = book.get(key);
    if (!moves) {
      moves = new Set();
      book.set(key, moves);
    }
    for (const node of nodes) {
      moves.add(node.move.from * SIZE + node.move.to);
    }
    for (const node of nodes) {
      if (!node.children || node.children.length === 0) continue;
      const next = pos.slice();
      next[node.move.to] = next[node.move.from];
      next[node.move.from] = 0;
      walk(node.children, next, (side === 1 ? -1 : 1) as 1 | -1);
    }
  };

  walk(OPENING_TREE, initialEnginePosition(), 1);
  return book;
}

const OPENING_BOOK = buildOpeningBook();

// 当前局面下的开局库着法（只用于加分，不强制选择）
function getOpeningMoves(pos: Int8Array, side: 1 | -1): Set<number> | null {
  return OPENING_BOOK.get(positionKey(pos, side)) ?? null;
}

// 找到某一方将/帥所在格（没有则 -1）
function findGeneralSquare(pos: Int8Array, side: 1 | -1): number {
  const target = side * GENERAL;
  for (let index = 0; index < SIZE; index++) {
    if (pos[index] === target) return index;
  }
  return -1;
}

// 低等级随机走子时允许的静态评估落差，超过则视为送吃/明显亏损着法并排除
const RANDOM_SAFETY_MARGIN = 150;

function pickSafeRandomMove(
  scored: { move: number; score: number }[],
): number | null {
  if (scored.length === 0) return null;
  let best = -INF;
  for (const item of scored) {
    if (item.score > best) best = item.score;
  }
  const safe = scored.filter(
    (item) => best - item.score <= RANDOM_SAFETY_MARGIN,
  );
  if (safe.length === 0) return null;
  return safe[Math.floor(Math.random() * safe.length)].move;
}

// 在「评分与最佳着法足够接近」的着法里，按接近程度加权随机挑一步。
// 评分相差不大时未必走 top 1；相差明显时只走最佳着法。
function pickVariedMove(
  roots: { move: number; score: number }[],
  variety: number,
  bestMove: number,
  generalFrom: number,
): number | null {
  if (roots.length <= 1) return null;

  let best = -INF;
  for (const root of roots) {
    if (root.score > best) best = root.score;
  }

  const candidates = roots.filter((root) => {
    if (root.move !== bestMove && generalFrom >= 0) {
      // 随机选择时不走将/帥（极少有真正等价的将帅走法）
      if (((root.move / SIZE) | 0) === generalFrom) return false;
    }
    return best - root.score <= variety;
  });
  if (candidates.length <= 1) return null;

  // 与最佳分越接近，权重越高
  const weights = candidates.map((root) => variety - (best - root.score) + 1);
  let total = 0;
  for (const weight of weights) total += weight;

  let roll = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return candidates[i].move;
  }
  return candidates[candidates.length - 1].move;
}

// ---------- 对外接口 ----------

export interface AiMove {
  from: { col: number; row: number };
  to: { col: number; row: number };
}

export interface AiRequest {
  id: number;
  grid: Grid;
  side: Side;
  rules: GameRules;
  level: number;
}

export interface AiResponse {
  id: number;
  move: AiMove | null;
}

// ---------- 局面转换 ----------

function toPosition(grid: Grid): Int8Array {
  const pos = new Int8Array(SIZE);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (!piece) continue;
      if (piece.side === SIDE_NEUTRAL) {
        pos[row * COLS + col] = piece.type === PIECE_YONG ? YONG : DUN;
        continue;
      }
      const code = CODE_BY_TYPE[piece.type];
      pos[row * COLS + col] = piece.side === SIDE_RED ? code : -code;
    }
  }
  return pos;
}

function decodeMove(move: number): AiMove {
  const from = (move / SIZE) | 0;
  const to = move - from * SIZE;
  return {
    from: { col: from % COLS, row: (from / COLS) | 0 },
    to: { col: to % COLS, row: (to / COLS) | 0 },
  };
}

// ---------- 位置评估 ----------

// 位置分（红方视角，行 0 为黑方底线；黑方镜像取表）
const POSITION_BONUS: Record<number, (row: number, col: number) => number> = {
  // 将/帥偏向留在底线（离开底线很多步都是白费一步棋）
  [GENERAL]: (row) => (row >= 9 ? 20 : 0),
  [ADVISOR]: () => 0,
  [ELEPHANT]: () => 0,
  [HORSE]: (row, col) =>
    (4 - Math.abs(col - 4)) * 4 + Math.max(0, 9 - row) * 2,
  [CHARIOT]: (row, col) =>
    (4 - Math.abs(col - 4)) * 2 + Math.max(0, 9 - row),
  [CANNON]: (row, col) => (4 - Math.abs(col - 4)) * 3 + (row >= 5 ? 2 : 0),
  [SOLDIER]: (row, col) => {
    const advance = Math.max(0, 6 - row);
    const crossed = row <= 4 ? 12 : 0;
    return advance * 8 + crossed + (4 - Math.abs(col - 4)) * 2;
  },
};

// 攻击力评估用的棋子价值（将/帥不参与吃子交换，给一个很高的值）
const ATTACK_VALUE = [0, 1200, 200, 200, 420, 900, 450, 100, 60, 0];
const ATTACK_NONE = 1 << 29;
// 攻击力表复用缓冲：索引 0 = 红方，1 = 黑方
const ATTACK_MAPS = [new Int32Array(SIZE), new Int32Array(SIZE)];
// 双方车马炮总价值达到该值时视为开局阶段
const PHASE_MAJOR_FULL = 5200;

function sideSlot(side: 1 | -1): 0 | 1 {
  return side === 1 ? 0 : 1;
}

// 生成某一方所有棋子的「可吃/可保护」格集合：
// map[格] = 能攻击到该格的最低攻击子价值，ATTACK_NONE 表示没有。
// 用于评估无根子（被攻击且无保护）和亏换子（有保护但被低价值子攻击）。
function markAttacks(
  pos: Int8Array,
  side: 1 | -1,
  rules: GameRules,
): Int32Array {
  const map = ATTACK_MAPS[sideSlot(side)];
  map.fill(ATTACK_NONE);

  for (let from = 0; from < SIZE; from++) {
    const value = pos[from];
    if (value === 0 || isNeutralCode(value) || sideOf(value) !== side) continue;
    const type = value > 0 ? value : -value;
    const attack = ATTACK_VALUE[type];
    const row = (from / COLS) | 0;
    const col = from % COLS;
    const mark = (toRow: number, toCol: number): void => {
      const index = toRow * COLS + toCol;
      if (attack < map[index]) map[index] = attack;
    };

    switch (type) {
      case GENERAL:
        for (const [dr, dc] of ORTHOGONAL_DIRS) {
          const toRow = row + dr;
          const toCol = col + dc;
          if (isInPalace(side, toRow, toCol)) mark(toRow, toCol);
        }
        break;
      case ADVISOR:
        for (const [dr, dc] of DIAGONAL_DIRS) {
          const toRow = row + dr;
          const toCol = col + dc;
          if (isInPalace(side, toRow, toCol)) mark(toRow, toCol);
        }
        break;
      case ELEPHANT:
        for (const [dr, dc] of ELEPHANT_STEPS) {
          const toRow = row + dr;
          const toCol = col + dc;
          if (!inBoard(toRow, toCol)) continue;
          if (side === 1 ? toRow < 5 : toRow > 4) continue;
          if (pos[(row + dr / 2) * COLS + col + dc / 2] !== 0) continue;
          mark(toRow, toCol);
        }
        break;
      case HORSE:
        for (const step of HORSE_STEPS) {
          const toRow = row + step.dr;
          const toCol = col + step.dc;
          if (!inBoard(toRow, toCol)) continue;
          // 自定义规则：黑马可以忽略马腿
          if (!(side === -1 && rules.blackHorseFree)) {
            const legRow = row + step.legDr;
            const legCol = col + step.legDc;
            if (pos[legRow * COLS + legCol] !== 0) continue;
          }
          mark(toRow, toCol);
        }
        break;
      case CHARIOT:
        for (const [dr, dc] of ORTHOGONAL_DIRS) {
          let toRow = row + dr;
          let toCol = col + dc;
          while (inBoard(toRow, toCol)) {
            mark(toRow, toCol);
            if (pos[toRow * COLS + toCol] !== 0) break;
            toRow += dr;
            toCol += dc;
          }
        }
        break;
      case CANNON:
        for (const [dr, dc] of ORTHOGONAL_DIRS) {
          let toRow = row + dr;
          let toCol = col + dc;
          // 找到炮架
          while (inBoard(toRow, toCol) && pos[toRow * COLS + toCol] === 0) {
            toRow += dr;
            toCol += dc;
          }
          if (!inBoard(toRow, toCol)) continue;
          // 越过炮架后第一个棋子格才是炮能攻击/保护的格
          toRow += dr;
          toCol += dc;
          while (inBoard(toRow, toCol) && pos[toRow * COLS + toCol] === 0) {
            toRow += dr;
            toCol += dc;
          }
          if (inBoard(toRow, toCol)) mark(toRow, toCol);
        }
        break;
      case SOLDIER: {
        const forward = side === 1 ? -1 : 1;
        const forwardRow = row + forward;
        if (forwardRow >= 0 && forwardRow < ROWS) mark(forwardRow, col);
        const crossed = side === 1 ? row <= 4 : row >= 5;
        if (crossed) {
          if (col > 0) mark(row, col - 1);
          if (col + 1 < COLS) mark(row, col + 1);
        }
        break;
      }
      default:
        break;
    }
  }
  return map;
}

function evaluatePosition(
  pos: Int8Array,
  side: 1 | -1,
  rules: GameRules,
  includeThreats = false,
): number {
  // 先统计双方车马炮总价值，判断开局/残局阶段
  let redMajor = 0;
  let blackMajor = 0;
  for (let index = 0; index < SIZE; index++) {
    const value = pos[index];
    if (!value) continue;
    const type = value > 0 ? value : -value;
    if (type === HORSE || type === CHARIOT || type === CANNON) {
      if (value > 0) redMajor += VALUES[type];
      else blackMajor += VALUES[type];
    }
  }
  const majorTotal = redMajor + blackMajor;
  const phase = Math.min(1, majorTotal / PHASE_MAJOR_FULL);
  const late = 1 - phase;
  // 残局兵价值更高
  const soldierBonus = 80 * late;

  let score = 0;
  for (let index = 0; index < SIZE; index++) {
    const value = pos[index];
    if (!value || isNeutralCode(value)) continue;
    const type = value > 0 ? value : -value;
    const row = (index / COLS) | 0;
    const col = index % COLS;
    const red = value > 0;
    const tableRow = red ? row : ROWS - 1 - row;
    let pieceValue = VALUES[type] + POSITION_BONUS[type](tableRow, col);
    if (type === SOLDIER) pieceValue += soldierBonus;
    score += red ? pieceValue : -pieceValue;
  }
  score = side === 1 ? score : -score;
  // 常规搜索/静态搜索的吃子着法已经能体现子力得失；这里若再惩罚行棋方
  // 自己的受攻棋子，会把本可在下一手逃走的子误判为已丢（且导致偶奇深度评分振荡），
  // 因此只在根节点安全筛选（给刚走完的一方使用）时启用。
  if (!includeThreats) return score;

  const enemyMap = markAttacks(pos, side === 1 ? -1 : 1, rules);
  const ownMap = markAttacks(pos, side, rules);
  const enemyMajor = side === 1 ? blackMajor : redMajor;
  // 对方大子越多，己方仕相越关键；对方无进攻子力时仕相价值降低
  const defenseWeight = 0.3 + 0.7 * Math.min(1, enemyMajor / 1600);

  let threatLoss = 0;
  for (let index = 0; index < SIZE; index++) {
    const value = pos[index];
    if (value === 0 || sideOf(value) !== side) continue;
    const type = value > 0 ? value : -value;
    if (type === GENERAL) continue;

    const cheapestAttacker = enemyMap[index];
    if (cheapestAttacker >= ATTACK_NONE) continue;
    const defended = ownMap[index] < ATTACK_NONE;

    let pieceValue = VALUES[type];
    let weight = 1;
    if (type === SOLDIER) {
      const row = (index / COLS) | 0;
      const crossed = side === 1 ? row <= 4 : row >= 5;
      pieceValue += soldierBonus;
      // 开局兵较轻，残局兵按大子级别对待
      weight = (0.55 + 0.45 * late) * (crossed ? 1 : 0.6);
    } else if (type === ADVISOR || type === ELEPHANT) {
      weight = defenseWeight;
    } else if (type === HORSE || type === CANNON) {
      weight = 0.95;
    }

    // 无根子：被吃则整子损失；有根子：交换后净损失 = 子价值 - 对方攻击子价值
    const loss = defended
      ? Math.max(0, pieceValue - cheapestAttacker) * weight
      : pieceValue * weight;
    threatLoss += loss;
  }

  return score - threatLoss;
}

// ---------- Zobrist / 置换表 ----------

let seed = 0x1a2b3c4d;

function nextKey(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
}

// 7 种兵种 × 红黑（14）+ 2 种中立棋子（俑/墩）
const ZOBRIST_PIECE = new Int32Array(16 * SIZE);
for (let i = 0; i < ZOBRIST_PIECE.length; i++) ZOBRIST_PIECE[i] = nextKey();
const ZOBRIST_SIDE = nextKey();
const ZOBRIST_RULES = Array.from({ length: 8 }, () => nextKey());

// 棋子编码 -> Zobrist 表基址（7 种兵种 × 红黑 + 2 种中立）
function pieceKeyBase(value: number): number {
  if (value === YONG) return 14 * SIZE;
  if (value === DUN) return 15 * SIZE;
  const type = value > 0 ? value : -value;
  return ((type - 1) * 2 + (value > 0 ? 0 : 1)) * SIZE;
}

const TT_BITS = 19;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const ttKeys = new Int32Array(TT_SIZE);
const ttMoves = new Int32Array(TT_SIZE);
const ttScores = new Int32Array(TT_SIZE);
const ttDepths = new Int8Array(TT_SIZE);
// 0 = 空 / 1 = 精确 / 2 = 下界 / 3 = 上界
const ttFlags = new Int8Array(TT_SIZE);

function scoreToTT(score: number, ply: number): number {
  if (score > MATE - MAX_PLY) return score + ply;
  if (score < -MATE + MAX_PLY) return score - ply;
  return score;
}

function scoreFromTT(score: number, ply: number): number {
  if (score > MATE - MAX_PLY) return score - ply;
  if (score < -MATE + MAX_PLY) return score + ply;
  return score;
}

// ---------- 棋盘工具 ----------

function isInPalace(side: 1 | -1, row: number, col: number): boolean {
  if (col < 3 || col > 5) return false;
  return side === 1 ? row >= 7 && row <= 9 : row >= 0 && row <= 2;
}

function inBoard(row: number, col: number): boolean {
  return row >= 0 && row < ROWS && col >= 0 && col < COLS;
}

function isNeutralCode(value: number): boolean {
  return value === YONG || value === DUN;
}

// 中立棋子没有行棋方，返回 0
function sideOf(value: number): 1 | -1 | 0 {
  if (isNeutralCode(value)) return 0;
  return value > 0 ? 1 : -1;
}

// 能否吃掉目标：对方棋子或可被双方吃掉的中立棋子「俑」；「墩」不可被吃
function canCapture(target: number, side: 1 | -1): boolean {
  if (target === 0) return false;
  if (target === YONG) return true;
  if (target === DUN) return false;
  return sideOf(target) !== side;
}

// target 是否被 bySide 一方攻击（用于判断己方将/帥是否被将军）
function isAttacked(
  pos: Int8Array,
  target: number,
  bySide: 1 | -1,
  rules: GameRules,
): boolean {
  const targetRow = (target / COLS) | 0;
  const targetCol = target % COLS;

  // 車 / 炮 / 将（同列照面）
  for (const [dr, dc] of ORTHOGONAL_DIRS) {
    let row = targetRow + dr;
    let col = targetCol + dc;
    let screen = 0;
    while (inBoard(row, col)) {
      const value = pos[row * COLS + col];
      if (value !== 0) {
        const enemySide = sideOf(value);
        const type = value > 0 ? value : -value;
        if (screen === 0) {
          if (enemySide === bySide) {
            if (type === CHARIOT) return true;
            if (type === GENERAL && dc === 0) {
              // 将帅照面：允许黑方主动见面时，红帅的直射不成立
              if (!(bySide === 1 && rules.blackFacingAllowed)) return true;
            }
          }
          screen = 1;
        } else {
          if (enemySide === bySide && type === CANNON) return true;
          break;
        }
      }
      row += dr;
      col += dc;
    }
  }

  // 马
  for (const step of HORSE_STEPS) {
    const row = targetRow - step.dr;
    const col = targetCol - step.dc;
    if (!inBoard(row, col)) continue;
    const value = pos[row * COLS + col];
    if (value === 0 || sideOf(value) !== bySide) continue;
    if ((value > 0 ? value : -value) !== HORSE) continue;
    // 自定义规则：黑马可以忽略马腿
    if (bySide === -1 && rules.blackHorseFree) return true;
    const legRow = row + step.legDr;
    const legCol = col + step.legDc;
    if (pos[legRow * COLS + legCol] === 0) return true;
  }

  // 兵 / 卒（红兵向前即行号减小，所以红兵在目标下方一格）
  const behind = bySide === 1 ? 1 : -1;
  const soldierRow = targetRow + behind;
  if (
    soldierRow >= 0 &&
    soldierRow < ROWS &&
    pos[soldierRow * COLS + targetCol] === bySide * SOLDIER
  ) {
    return true;
  }
  if (bySide === 1 ? targetRow <= 4 : targetRow >= 5) {
    for (const dc of [-1, 1] as const) {
      const col = targetCol + dc;
      if (col < 0 || col >= COLS) continue;
      if (pos[targetRow * COLS + col] === bySide * SOLDIER) return true;
    }
  }

  // 士 / 象 / 将（常规对局中不会发生，兼容自由摆子的非常规局面）
  for (const [dr, dc] of DIAGONAL_DIRS) {
    const row = targetRow + dr;
    const col = targetCol + dc;
    if (!inBoard(row, col)) continue;
    if (
      pos[row * COLS + col] === bySide * ADVISOR &&
      isInPalace(bySide, targetRow, targetCol)
    ) {
      return true;
    }
  }
  for (const [dr, dc] of ELEPHANT_STEPS) {
    const row = targetRow + dr;
    const col = targetCol + dc;
    if (!inBoard(row, col)) continue;
    if (pos[row * COLS + col] !== bySide * ELEPHANT) continue;
    if (bySide === 1 ? targetRow < 5 : targetRow > 4) continue;
    const eyeRow = targetRow + dr / 2;
    const eyeCol = targetCol + dc / 2;
    if (pos[eyeRow * COLS + eyeCol] === 0) return true;
  }
  for (const [dr, dc] of ORTHOGONAL_DIRS) {
    const row = targetRow + dr;
    const col = targetCol + dc;
    if (!inBoard(row, col)) continue;
    if (pos[row * COLS + col] === bySide * GENERAL) return true;
  }

  return false;
}

function sortByScore(moves: number[], scores: number[]): void {
  for (let i = 1; i < moves.length; i++) {
    const move = moves[i];
    const score = scores[i];
    let j = i - 1;
    while (j >= 0 && scores[j] < score) {
      moves[j + 1] = moves[j];
      scores[j + 1] = scores[j];
      j--;
    }
    moves[j + 1] = move;
    scores[j + 1] = score;
  }
}

// 时间用尽时抛出，快速退出递归
const ABORT = { aborted: true } as const;

class Search {
  private readonly pos: Int8Array;
  private readonly rootSide: 1 | -1;
  private readonly rules: GameRules;
  // 思考时限；「多样度」探测时会临时缩短
  private deadline: number;
  private readonly kings: [number, number];
  private hash: number;
  private nodes = 0;

  private readonly hashStack = new Int32Array(MAX_PLY + 1);
  private readonly capturedStack = new Int8Array(MAX_PLY + 1);
  private readonly moveBuffers: number[][] = [];
  private readonly scoreBuffers: number[][] = [];
  private readonly killers = new Int32Array(MAX_PLY * 2);
  private readonly history = new Int32Array(SIZE * SIZE);

  constructor(pos: Int8Array, side: 1 | -1, rules: GameRules, timeMs: number) {
    this.pos = pos;
    this.rootSide = side;
    this.rules = rules;
    this.deadline = performance.now() + timeMs;
    this.kings = [-1, -1];
    for (let index = 0; index < SIZE; index++) {
      const value = pos[index];
      if (value === GENERAL) this.kings[0] = index;
      else if (value === -GENERAL) this.kings[1] = index;
    }
    this.hash = this.computeHash();
  }

  private computeHash(): number {
    const ruleKey =
      (this.rules.blackHorseFree ? 1 : 0) |
      (this.rules.blackStalemateDraw ? 2 : 0) |
      (this.rules.blackFacingAllowed ? 4 : 0);
    let hash = this.rootSide === 1 ? 0 : ZOBRIST_SIDE;
    hash ^= ZOBRIST_RULES[ruleKey];
    for (let index = 0; index < SIZE; index++) {
      const value = this.pos[index];
      if (value !== 0) hash ^= ZOBRIST_PIECE[pieceKeyBase(value) + index];
    }
    return hash;
  }

  private sideAt(ply: number): 1 | -1 {
    return ply % 2 === 0 ? this.rootSide : (-this.rootSide as 1 | -1);
  }

  private isChecked(side: 1 | -1): boolean {
    const king = side === 1 ? this.kings[0] : this.kings[1];
    if (king < 0) return false;
    return isAttacked(
      this.pos,
      king,
      side === 1 ? -1 : 1,
      this.rules,
    );
  }

  private make(move: number, ply: number): number {
    const from = (move / SIZE) | 0;
    const to = move - from * SIZE;
    const moving = this.pos[from];
    const captured = this.pos[to];

    this.capturedStack[ply] = captured;
    this.hashStack[ply] = this.hash;

    this.pos[to] = moving;
    this.pos[from] = 0;
    if (moving === GENERAL) this.kings[0] = to;
    else if (moving === -GENERAL) this.kings[1] = to;
    if (captured === GENERAL) this.kings[0] = -1;
    else if (captured === -GENERAL) this.kings[1] = -1;

    this.hash ^= ZOBRIST_PIECE[pieceKeyBase(moving) + from];
    this.hash ^= ZOBRIST_PIECE[pieceKeyBase(moving) + to];
    if (captured !== 0) {
      this.hash ^= ZOBRIST_PIECE[pieceKeyBase(captured) + to];
    }
    this.hash ^= ZOBRIST_SIDE;

    return captured;
  }

  private unmake(move: number, ply: number): void {
    const from = (move / SIZE) | 0;
    const to = move - from * SIZE;
    const moving = this.pos[to];
    const captured = this.capturedStack[ply];

    this.pos[from] = moving;
    this.pos[to] = captured;
    if (moving === GENERAL) this.kings[0] = from;
    else if (moving === -GENERAL) this.kings[1] = from;
    if (captured === GENERAL) this.kings[0] = to;
    else if (captured === -GENERAL) this.kings[1] = to;

    this.hash = this.hashStack[ply];
  }

  private movesAt(ply: number): number[] {
    let buffer = this.moveBuffers[ply];
    if (!buffer) {
      buffer = [];
      this.moveBuffers[ply] = buffer;
    }
    buffer.length = 0;
    return buffer;
  }

  private scoresAt(ply: number): number[] {
    let buffer = this.scoreBuffers[ply];
    if (!buffer) {
      buffer = [];
      this.scoreBuffers[ply] = buffer;
    }
    buffer.length = 0;
    return buffer;
  }

  // 生成伪合法走法（未过滤送将）
  private generate(side: 1 | -1, moves: number[]): void {
    const pos = this.pos;

    for (let from = 0; from < SIZE; from++) {
      const value = pos[from];
      if (value === 0 || sideOf(value) !== side) continue;

      const type = value > 0 ? value : -value;
      const row = (from / COLS) | 0;
      const col = from % COLS;
      const base = from * SIZE;

      const add = (toRow: number, toCol: number): void => {
        const target = pos[toRow * COLS + toCol];
        if (target !== 0 && !canCapture(target, side)) return;
        moves.push(base + toRow * COLS + toCol);
      };

      switch (type) {
        case GENERAL: {
          for (const [dr, dc] of ORTHOGONAL_DIRS) {
            const toRow = row + dr;
            const toCol = col + dc;
            if (!isInPalace(side, toRow, toCol)) continue;
            add(toRow, toCol);
          }
          // 白脸将：同列直射对方将/帥
          if (!(side === 1 && this.rules.blackFacingAllowed)) {
            const forward = side === 1 ? -1 : 1;
            let toRow = row + forward;
            while (toRow >= 0 && toRow < ROWS) {
              const target = pos[toRow * COLS + col];
              if (target !== 0) {
                if (target === -side * GENERAL) {
                  moves.push(base + toRow * COLS + col);
                }
                break;
              }
              toRow += forward;
            }
          }
          break;
        }
        case ADVISOR: {
          for (const [dr, dc] of DIAGONAL_DIRS) {
            const toRow = row + dr;
            const toCol = col + dc;
            if (!isInPalace(side, toRow, toCol)) continue;
            add(toRow, toCol);
          }
          break;
        }
        case ELEPHANT: {
          for (const [dr, dc] of ELEPHANT_STEPS) {
            const toRow = row + dr;
            const toCol = col + dc;
            if (!inBoard(toRow, toCol)) continue;
            // 象不过河
            if (side === 1 ? toRow < 5 : toRow > 4) continue;
            const eyeRow = row + dr / 2;
            const eyeCol = col + dc / 2;
            if (pos[eyeRow * COLS + eyeCol] !== 0) continue;
            add(toRow, toCol);
          }
          break;
        }
        case HORSE: {
          for (const step of HORSE_STEPS) {
            const toRow = row + step.dr;
            const toCol = col + step.dc;
            if (!inBoard(toRow, toCol)) continue;
            // 自定义规则：黑马可以忽略马腿
            if (!(side === -1 && this.rules.blackHorseFree)) {
              const legRow = row + step.legDr;
              const legCol = col + step.legDc;
              if (pos[legRow * COLS + legCol] !== 0) continue;
            }
            add(toRow, toCol);
          }
          break;
        }
        case CHARIOT: {
          for (const [dr, dc] of ORTHOGONAL_DIRS) {
            let toRow = row + dr;
            let toCol = col + dc;
            while (inBoard(toRow, toCol)) {
              const target = pos[toRow * COLS + toCol];
              if (target === 0) {
                moves.push(base + toRow * COLS + toCol);
              } else {
                if (canCapture(target, side)) {
                  moves.push(base + toRow * COLS + toCol);
                }
                break;
              }
              toRow += dr;
              toCol += dc;
            }
          }
          break;
        }
        case CANNON: {
          for (const [dr, dc] of ORTHOGONAL_DIRS) {
            let toRow = row + dr;
            let toCol = col + dc;
            let screen = false;
            while (inBoard(toRow, toCol)) {
              const target = pos[toRow * COLS + toCol];
              if (!screen) {
                if (target === 0) {
                  moves.push(base + toRow * COLS + toCol);
                } else {
                  screen = true;
                }
              } else if (target !== 0) {
                if (canCapture(target, side)) {
                  moves.push(base + toRow * COLS + toCol);
                }
                break;
              }
              toRow += dr;
              toCol += dc;
            }
          }
          break;
        }
        case SOLDIER: {
          const forward = side === 1 ? -1 : 1;
          const forwardRow = row + forward;
          if (forwardRow >= 0 && forwardRow < ROWS) {
            add(forwardRow, col);
          }
          // 过河后可横走
          const crossed = side === 1 ? row <= 4 : row >= 5;
          if (crossed) {
            for (const dc of [-1, 1] as const) {
              const toCol = col + dc;
              if (toCol < 0 || toCol >= COLS) continue;
              add(row, toCol);
            }
          }
          break;
        }
        default:
          break;
      }
    }
  }

  private scoreMoves(
    moves: number[],
    scores: number[],
    preferred: number,
    ply: number,
  ): void {
    const killer1 = this.killers[ply * 2];
    const killer2 = this.killers[ply * 2 + 1];

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      if (move === preferred) {
        scores[i] = 1_000_000;
        continue;
      }
      const from = (move / SIZE) | 0;
      const to = move - from * SIZE;
      const victim = this.pos[to];
      if (victim !== 0) {
        const victimType = victim > 0 ? victim : -victim;
        const attackerType = Math.abs(this.pos[from]);
        scores[i] = 100_000 + VALUES[victimType] * 16 - VALUES[attackerType];
      } else if (move === killer1) {
        scores[i] = 90_000;
      } else if (move === killer2) {
        scores[i] = 80_000;
      } else {
        scores[i] = this.history[move];
      }
    }
  }

  legalRootMoves(): number[] {
    const moves = this.movesAt(0);
    this.generate(this.rootSide, moves);
    const legal: number[] = [];
    for (const move of moves) {
      this.make(move, 0);
      if (!this.isChecked(this.rootSide)) legal.push(move);
      this.unmake(move, 0);
    }
    return legal;
  }

  // 对根节点每个合法着法做一次静态安全评估（走后按己方视角计算悬挂子损失），
  // 供低等级随机走子时过滤直接送吃的着法。
  rootSafetyScores(moves: number[]): { move: number; score: number }[] {
    const side = this.rootSide;
    const results: { move: number; score: number }[] = [];
    for (const move of moves) {
      this.make(move, 0);
      results.push({
        move,
        score: evaluatePosition(this.pos, side, this.rules, true),
      });
      this.unmake(move, 0);
    }
    return results;
  }

  // 对给定着法逐个搜索，返回同深度的精确分（供开局库内部比较使用）
  moveScores(moves: number[], depth: number): { move: number; score: number }[] {
    if (depth <= 0) return [];
    const side = this.rootSide;
    const results: { move: number; score: number }[] = [];
    try {
      for (const move of moves) {
        this.make(move, 0);
        if (this.isChecked(side)) {
          this.unmake(move, 0);
          continue;
        }
        const score = -this.search(depth - 1, -INF, INF, 1);
        this.unmake(move, 0);
        results.push({ move, score });
      }
    } catch (error) {
      if (error !== ABORT) throw error;
    }
    return results;
  }

  // 收集与最佳着法分差不超过 variety 的着法（分数为同深度的精确值），
  // 用于增加同一局面下的应着变化。
  varietyCandidates(
    depth: number,
    bestScore: number,
    variety: number,
  ): { move: number; score: number }[] {
    if (variety <= 0 || depth <= 0) return [];
    const remaining = this.deadline - performance.now();
    if (remaining <= 0) return [];

    const saved = this.deadline;
    // 只用剩余时间的一部分做探测（最多 150ms），避免把思考时间拖满
    this.deadline = performance.now() + Math.min(remaining * 0.5, 150);
    try {
      return this.collectVarietyCandidates(depth, bestScore, variety);
    } finally {
      this.deadline = saved;
    }
  }

  private collectVarietyCandidates(
    depth: number,
    bestScore: number,
    variety: number,
  ): { move: number; score: number }[] {
    const side = this.rootSide;
    const floor = bestScore - variety - 1;
    const moves = this.movesAt(0);
    this.generate(side, moves);
    const scores = this.scoresAt(0);
    this.scoreMoves(moves, scores, 0, 0);
    sortByScore(moves, scores);

    const candidates: { move: number; score: number }[] = [];
    try {
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        this.make(move, 0);
        if (this.isChecked(side)) {
          this.unmake(move, 0);
          continue;
        }
        // 固定下界：明显低于阈值的着法会被快速裁掉
        const score = -this.search(depth - 1, -INF, -floor, 1);
        this.unmake(move, 0);
        if (score > floor) candidates.push({ move, score });
      }
    } catch (error) {
      if (error !== ABORT) throw error;
    }
    return candidates;
  }

  iterate(maxDepth: number): {
    move: number;
    score: number;
    depth: number;
    roots: { move: number; score: number }[];
  } {
    let bestMove = 0;
    let bestScore = 0;
    let completedDepth = 0;
    let roots: { move: number; score: number }[] = [];

    for (let depth = 1; depth <= maxDepth; depth++) {
      try {
        const result = this.searchRoot(depth, bestMove);
        bestMove = result.move;
        bestScore = result.score;
        completedDepth = depth;
        roots = result.roots;
        // 已找到己方必胜杀棋，无需继续加深
        if (bestScore >= MATE - MAX_PLY) break;
      } catch (error) {
        if (error !== ABORT) throw error;
        break;
      }
      if (performance.now() >= this.deadline) break;
    }

    return {
      move: bestMove,
      score: bestScore,
      depth: completedDepth,
      roots,
    };
  }

  private searchRoot(depth: number, preferred: number): {
    move: number;
    score: number;
    roots: { move: number; score: number }[];
  } {
    const side = this.rootSide;
    const moves = this.movesAt(0);
    this.generate(side, moves);
    const scores = this.scoresAt(0);
    this.scoreMoves(moves, scores, preferred, 0);
    sortByScore(moves, scores);

    let best = -INF;
    let bestMove = 0;
    let legal = 0;
    let alpha = -INF;
    const beta = INF;
    const roots: { move: number; score: number }[] = [];

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      this.make(move, 0);
      if (this.isChecked(side)) {
        this.unmake(move, 0);
        continue;
      }
      legal += 1;
      const score = -this.search(depth - 1, -beta, -alpha, 1);
      this.unmake(move, 0);
      if (score > best) {
        best = score;
        bestMove = move;
        // 只有提升 alpha 的着法分数是精确值，可用于「多样度」挑选
        roots.push({ move, score });
      }
      if (score > alpha) alpha = score;
    }

    if (legal === 0) return { move: 0, score: -MATE, roots };
    return { move: bestMove, score: best, roots };
  }

  private search(
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
  ): number {
    this.nodes += 1;
    if ((this.nodes & 1023) === 0 && performance.now() >= this.deadline) {
      throw ABORT;
    }

    const side = this.sideAt(ply);
    if (ply >= MAX_PLY - 2) {
      return evaluatePosition(this.pos, side, this.rules);
    }

    const inCheck = this.isChecked(side);
    if (depth <= 0) {
      if (!inCheck) return this.quiescence(alpha, beta, ply);
      depth = 1;
    } else if (inCheck) {
      depth += 1;
    }

    const originalAlpha = alpha;
    const hash = this.hash;
    const slot = hash & TT_MASK;
    let ttMove = 0;
    if (ttKeys[slot] === hash) {
      ttMove = ttMoves[slot];
      if (ttDepths[slot] >= depth) {
        const stored = scoreFromTT(ttScores[slot], ply);
        const flag = ttFlags[slot];
        if (flag === 1) return stored;
        if (flag === 2 && stored >= beta) return stored;
        if (flag === 3 && stored <= alpha) return stored;
      }
    }

    const moves = this.movesAt(ply);
    this.generate(side, moves);
    const scores = this.scoresAt(ply);
    this.scoreMoves(moves, scores, ttMove, ply);
    sortByScore(moves, scores);

    let best = -INF;
    let bestMove = 0;
    let legal = 0;

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      const captured = this.make(move, ply);
      if (this.isChecked(side)) {
        this.unmake(move, ply);
        continue;
      }
      legal += 1;
      if (captured === -side * GENERAL) {
        this.unmake(move, ply);
        return MATE - ply;
      }

      let score: number;
      if (legal === 1) {
        score = -this.search(depth - 1, -beta, -alpha, ply + 1);
      } else {
        score = -this.search(depth - 1, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && score < beta) {
          score = -this.search(depth - 1, -beta, -alpha, ply + 1);
        }
      }
      this.unmake(move, ply);

      if (score > best) {
        best = score;
        bestMove = move;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (captured === 0) {
          this.killers[ply * 2 + 1] = this.killers[ply * 2];
          this.killers[ply * 2] = move;
          this.history[move] += depth * depth;
        }
        break;
      }
    }

    if (legal === 0) {
      if (inCheck) return -MATE + ply;
      // 自定义规则：黑方欠行判和
      if (side === -1 && this.rules.blackStalemateDraw) return 0;
      return -MATE + ply;
    }

    const flag = best <= originalAlpha ? 3 : best >= beta ? 2 : 1;
    ttKeys[slot] = hash;
    ttMoves[slot] = bestMove;
    ttScores[slot] = scoreToTT(best, ply);
    ttDepths[slot] = depth;
    ttFlags[slot] = flag;

    return best;
  }

  private quiescence(alpha: number, beta: number, ply: number): number {
    this.nodes += 1;
    if ((this.nodes & 1023) === 0 && performance.now() >= this.deadline) {
      throw ABORT;
    }
    const side = this.sideAt(ply);
    const stand = evaluatePosition(this.pos, side, this.rules);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply >= MAX_PLY - 2) return stand;

    const moves = this.movesAt(ply);
    this.generate(side, moves);
    const scores = this.scoresAt(ply);

    // 只保留吃子，按 MVV-LVA 排序
    let count = 0;
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      const from = (move / SIZE) | 0;
      const to = move - from * SIZE;
      const victim = this.pos[to];
      if (victim === 0) continue;
      const victimType = victim > 0 ? victim : -victim;
      const attackerType = Math.abs(this.pos[from]);
      moves[count] = move;
      scores[count] = VALUES[victimType] * 16 - VALUES[attackerType];
      count += 1;
    }
    moves.length = count;
    sortByScore(moves, scores);

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      this.make(move, ply);
      if (this.isChecked(side)) {
        this.unmake(move, ply);
        continue;
      }
      const score = -this.quiescence(-beta, -alpha, ply + 1);
      this.unmake(move, ply);
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }

    return alpha;
  }
}

// 为某一方搜索最佳着法；无合法着法时返回 null
export function findBestMove(
  grid: Grid,
  side: Side,
  rules: GameRules,
  level: number,
): AiMove | null {
  const difficulty = getDifficulty(level);
  const position = toPosition(grid);
  const rootSide: 1 | -1 = side === SIDE_RED ? 1 : -1;

  // 「猴子」：不搜索、不看开局库，只在全部合法着法里随便挑一步
  if (difficulty.level === MIN_LEVEL) {
    const search = new Search(position, rootSide, rules, 0);
    const legal = search.legalRootMoves();
    if (legal.length === 0) return null;
    return decodeMove(legal[Math.floor(Math.random() * legal.length)]);
  }

  const generalFrom = findGeneralSquare(position, rootSide);
  const bookMoves = getOpeningMoves(position, rootSide);
  const search = new Search(
    position,
    rootSide,
    rules,
    bookMoves ? Math.min(difficulty.timeMs, BOOK_SEARCH_MS) : difficulty.timeMs,
  );
  const legal = search.legalRootMoves();
  if (legal.length === 0) return null;

  // 开局库局面：只在库中着法里按评分挑选（评分接近时随机，不必是 top 1）
  if (bookMoves) {
    const legalBook = legal.filter((move) => bookMoves.has(move));
    if (legalBook.length > 0) {
      const depth = Math.min(BOOK_DEPTH, Math.max(2, difficulty.maxDepth));
      const scored = search.moveScores(legalBook, depth);
      if (scored.length > 0) {
        scored.sort((a, b) => b.score - a.score);
        const top = scored[0].move;
        const varied = pickVariedMove(
          scored,
          difficulty.variety,
          top,
          generalFrom,
        );
        return decodeMove(varied ?? top);
      }
    }
  }

  let chosen = legal[0];
  if (difficulty.randomRate > 0 && Math.random() < difficulty.randomRate) {
    const safety = search.rootSafetyScores(legal);
    chosen =
      pickSafeRandomMove(safety) ??
      legal[Math.floor(Math.random() * legal.length)];
  } else {
    const result = search.iterate(difficulty.maxDepth);
    if (result.move !== 0) chosen = result.move;

    // 若多个可行着法评分接近，按接近程度加权随机挑一个，未必是 top 1
    let candidates = result.roots;
    if (result.depth > 0) {
      const probed = search.varietyCandidates(
        result.depth,
        result.score,
        difficulty.variety,
      );
      if (probed.length > candidates.length) candidates = probed;
    }
    const varied = pickVariedMove(
      candidates,
      difficulty.variety,
      result.move,
      generalFrom,
    );
    if (varied !== null) chosen = varied;
  }

  return decodeMove(chosen);
}
