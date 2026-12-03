// 中国象棋 AI：紧凑棋盘表示 + Alpha-Beta 搜索。
// 纯本地计算、不联网，由 src/ai-worker.ts 在 Web Worker 中调用，
// 也可在主线程同步调用（Worker 不可用时兜底）。
import { COLS, ROWS } from "./board";
import type { GameRules, Grid, PieceType, Side } from "./types";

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

const CODE_BY_TYPE: Record<PieceType, number> = {
  general: GENERAL,
  advisor: ADVISOR,
  elephant: ELEPHANT,
  horse: HORSE,
  chariot: CHARIOT,
  cannon: CANNON,
  soldier: SOLDIER,
};

// 子力价值，下标即兵种编码（将/帥由将杀判定体现，不参与子力比较）
const VALUES = [0, 0, 200, 200, 420, 900, 450, 100];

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
}

export const DIFFICULTIES: readonly Difficulty[] = [
  {
    level: 1,
    name: "入门",
    note: "多半随机走子",
    maxDepth: 1,
    timeMs: 80,
    randomRate: 0.9,
  },
  {
    level: 2,
    name: "新手",
    note: "只看一步，常走漏着",
    maxDepth: 1,
    timeMs: 120,
    randomRate: 0.55,
  },
  {
    level: 3,
    name: "初级",
    note: "看两步",
    maxDepth: 2,
    timeMs: 180,
    randomRate: 0.3,
  },
  {
    level: 4,
    name: "业余",
    note: "看两步，偶尔随意",
    maxDepth: 2,
    timeMs: 260,
    randomRate: 0.15,
  },
  {
    level: 5,
    name: "中级",
    note: "看三步",
    maxDepth: 3,
    timeMs: 360,
    randomRate: 0.08,
  },
  {
    level: 6,
    name: "熟练",
    note: "看四步",
    maxDepth: 4,
    timeMs: 500,
    randomRate: 0.03,
  },
  {
    level: 7,
    name: "高手",
    note: "看五步",
    maxDepth: 5,
    timeMs: 700,
    randomRate: 0.01,
  },
  {
    level: 8,
    name: "大师",
    note: "看六步",
    maxDepth: 6,
    timeMs: 1000,
    randomRate: 0,
  },
  {
    level: 9,
    name: "宗师",
    note: "限时深度搜索",
    maxDepth: 10,
    timeMs: 1600,
    randomRate: 0,
  },
  {
    level: 10,
    name: "无敌",
    note: "长时间思考",
    maxDepth: 16,
    timeMs: 2600,
    randomRate: 0,
  },
];

export const MIN_LEVEL = 1;
export const MAX_LEVEL = DIFFICULTIES.length;

export function getDifficulty(level: number): Difficulty {
  const clamped = Math.min(
    MAX_LEVEL,
    Math.max(MIN_LEVEL, Math.round(level)),
  );
  return DIFFICULTIES[clamped - 1];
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
      const code = CODE_BY_TYPE[piece.type];
      pos[row * COLS + col] = piece.side === "red" ? code : -code;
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
  [GENERAL]: (row) => (row >= 8 ? 4 : 0),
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

function evaluatePosition(pos: Int8Array, side: 1 | -1): number {
  let score = 0;
  for (let index = 0; index < SIZE; index++) {
    const value = pos[index];
    if (!value) continue;
    const type = value > 0 ? value : -value;
    const row = (index / COLS) | 0;
    const col = index % COLS;
    const red = value > 0;
    const tableRow = red ? row : ROWS - 1 - row;
    const pieceValue = VALUES[type] + POSITION_BONUS[type](tableRow, col);
    score += red ? pieceValue : -pieceValue;
  }
  return side === 1 ? score : -score;
}

// ---------- Zobrist / 置换表 ----------

let seed = 0x1a2b3c4d;

function nextKey(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
}

const ZOBRIST_PIECE = new Int32Array(14 * SIZE);
for (let i = 0; i < ZOBRIST_PIECE.length; i++) ZOBRIST_PIECE[i] = nextKey();
const ZOBRIST_SIDE = nextKey();
const ZOBRIST_RULES = Array.from({ length: 8 }, () => nextKey());

// 棋子编码 -> Zobrist 表基址（7 种兵种 × 红黑）
function pieceKeyBase(value: number): number {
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

function sideOf(value: number): 1 | -1 {
  return value > 0 ? 1 : -1;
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
  private readonly deadline: number;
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
        if (target !== 0 && sideOf(target) === side) return;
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
                if (sideOf(target) !== side) {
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
                if (sideOf(target) !== side) {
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

  iterate(maxDepth: number): { move: number; score: number; depth: number } {
    let bestMove = 0;
    let bestScore = 0;
    let completedDepth = 0;

    for (let depth = 1; depth <= maxDepth; depth++) {
      try {
        const result = this.searchRoot(depth, bestMove);
        bestMove = result.move;
        bestScore = result.score;
        completedDepth = depth;
        // 已找到己方必胜杀棋，无需继续加深
        if (bestScore >= MATE - MAX_PLY) break;
      } catch (error) {
        if (error !== ABORT) throw error;
        break;
      }
      if (performance.now() >= this.deadline) break;
    }

    return { move: bestMove, score: bestScore, depth: completedDepth };
  }

  private searchRoot(
    depth: number,
    preferred: number,
  ): { move: number; score: number } {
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
      }
      if (score > alpha) alpha = score;
    }

    if (legal === 0) return { move: 0, score: -MATE };
    return { move: bestMove, score: best };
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
    if (ply >= MAX_PLY - 2) return evaluatePosition(this.pos, side);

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
    const stand = evaluatePosition(this.pos, side);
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
  const rootSide: 1 | -1 = side === "red" ? 1 : -1;
  const search = new Search(position, rootSide, rules, difficulty.timeMs);
  const legal = search.legalRootMoves();
  if (legal.length === 0) return null;

  let chosen = legal[0];
  if (difficulty.randomRate > 0 && Math.random() < difficulty.randomRate) {
    chosen = legal[Math.floor(Math.random() * legal.length)];
  } else {
    const result = search.iterate(difficulty.maxDepth);
    if (result.move !== 0) chosen = result.move;
  }

  return decodeMove(chosen);
}
