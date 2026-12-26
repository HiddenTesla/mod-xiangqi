// 编辑局面的合法性检查：硬性错误（禁止完成）与「非标局面」提示。
import { COLS, ROWS, createInitialPosition, createPiece } from "./board";
import { PIECE_ID_PREFIX } from "./constants";
import {
  createGrid,
  isInCheck,
  isStandardElephantPoint,
  otherSide,
} from "./rules";
import { SIDE_NAMES, state } from "./store";
import { SIDE_NEUTRAL, SIDES, SIDE_RED } from "./types";
import {
  PIECE_ADVISOR,
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_ELEPHANT,
  PIECE_GENERAL,
  PIECE_HORSE,
  PIECE_SOLDIER,
} from "./types";
import type { Grid, PlayerPieceType, Side } from "./types";
// 编辑局面的合法性提示：将/帥数量与「先行方不能照将对方」
export function getEditIssues(): string[] {
  const issues: string[] = [];

  let redGenerals = 0;
  let blackGenerals = 0;
  for (const row of state.grid) {
    for (const piece of row) {
      if (
        !piece ||
        piece.side === SIDE_NEUTRAL ||
        piece.type !== PIECE_GENERAL
      ) {
        continue;
      }
      if (piece.side === SIDE_RED) redGenerals += 1;
      else blackGenerals += 1;
    }
  }
  if (redGenerals > 1) issues.push("红方将/帥多于一个");
  if (blackGenerals > 1) issues.push("黑方将/帥多于一个");

  // 轮到走棋的一方若正在照将对方，则局面不合法（对方来不及应将）
  if (isInCheck(state.grid, otherSide(state.turn), state.rules)) {
    issues.push(`先行方（${SIDE_NAMES[state.turn]}）正在照将对方`);
  }

  return issues;
}

// ---------- soft 检查：子力数量与仕相/兵卒位置（仅提示非标，不阻止完成） ----------

const SOFT_LIMITS: { type: PlayerPieceType; limit: number }[] = [
  { type: PIECE_ADVISOR, limit: 2 },
  { type: PIECE_ELEPHANT, limit: 2 },
  { type: PIECE_HORSE, limit: 2 },
  { type: PIECE_CHARIOT, limit: 2 },
  { type: PIECE_CANNON, limit: 2 },
  { type: PIECE_SOLDIER, limit: 5 },
];

type Point = readonly [row: number, col: number];

// 仕/士可站立的 5 个九宫交叉点
const ADVISOR_POINTS: Record<Side, readonly Point[]> = {
  red: [
    [7, 3],
    [7, 5],
    [8, 4],
    [9, 3],
    [9, 5],
  ],
  black: [
    [0, 3],
    [0, 5],
    [1, 4],
    [2, 3],
    [2, 5],
  ],
};

function isOnPoint(
  points: readonly Point[],
  row: number,
  col: number,
): boolean {
  return points.some(([r, c]) => r === row && c === col);
}

// 将/帥只能在己方九宫内（红 row 7-9，黑 row 0-2；列 3-5）
function isInPalace(side: Side, row: number, col: number): boolean {
  if (col < 3 || col > 5) return false;
  return side === SIDE_RED ? row >= 7 : row <= 2;
}

// 兵/卒在己方半场只能位于奇数列（第 1/3/5/7/9 列，对应 0 基偶数列）
function isSoldierFile(col: number): boolean {
  return col % 2 === 0;
}

export function getSoftIssues(): string[] {
  const issues: string[] = [];
  const counts: Record<Side, Partial<Record<PlayerPieceType, number>>> = {
    red: {},
    black: {},
  };
  const misplacedAdvisor: Record<Side, boolean> = { red: false, black: false };
  const misplacedElephant: Record<Side, boolean> = { red: false, black: false };
  const misplacedGeneral: Record<Side, boolean> = { red: false, black: false };
  const badSoldierFile: Record<Side, boolean> = { red: false, black: false };
  const nearBaselineSoldiers: Record<Side, boolean> = {
    red: false,
    black: false,
  };
  const stackedSoldiers: Record<Side, boolean> = { red: false, black: false };
  const ownHalfSoldierFiles: Record<Side, Set<number>> = {
    red: new Set(),
    black: new Set(),
  };

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = state.grid[row][col];
      if (!piece || piece.side === SIDE_NEUTRAL) continue;
      const { side, type } = piece;
      counts[side][type] = (counts[side][type] ?? 0) + 1;

      switch (type) {
        case PIECE_GENERAL:
          if (!isInPalace(side, row, col)) misplacedGeneral[side] = true;
          break;
        case PIECE_ADVISOR:
          if (!isOnPoint(ADVISOR_POINTS[side], row, col)) {
            misplacedAdvisor[side] = true;
          }
          break;
        case PIECE_ELEPHANT:
          if (!isStandardElephantPoint(side, row, col)) {
            misplacedElephant[side] = true;
          }
          break;
        case PIECE_SOLDIER: {
          // 红方己方半场为 row 5-9，黑方为 row 0-4
          const inOwnHalf = side === SIDE_RED ? row >= 5 : row <= 4;
          if (!inOwnHalf) break;
          // 靠近底线的三行：红 row 7-9，黑 row 0-2（兵/卒不可能后退到这里）
          if (side === SIDE_RED ? row >= 7 : row <= 2) {
            nearBaselineSoldiers[side] = true;
          }
          if (!isSoldierFile(col)) {
            badSoldierFile[side] = true;
          }
          if (ownHalfSoldierFiles[side].has(col)) {
            stackedSoldiers[side] = true;
          } else {
            ownHalfSoldierFiles[side].add(col);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  for (const side of SIDES) {
    for (const { type, limit } of SOFT_LIMITS) {
      const count = counts[side][type] ?? 0;
      if (count <= limit) continue;
      const { label } = createPiece(side, type, 0, 0, PIECE_ID_PREFIX.soft);
      issues.push(`${SIDE_NAMES[side]}${label}超过 ${limit} 个`);
    }

    const labelOf = (type: PlayerPieceType): string =>
      createPiece(side, type, 0, 0, PIECE_ID_PREFIX.soft).label;
    const advisorLabel = labelOf(PIECE_ADVISOR);
    const elephantLabel = labelOf(PIECE_ELEPHANT);
    const soldierLabel = labelOf(PIECE_SOLDIER);
    const generalLabel = labelOf(PIECE_GENERAL);

    if (misplacedGeneral[side]) {
      issues.push(`${SIDE_NAMES[side]}${generalLabel}不在九宫内`);
    }
    if (misplacedAdvisor[side]) {
      issues.push(`${SIDE_NAMES[side]}${advisorLabel}不在标准位置`);
    }
    if (misplacedElephant[side]) {
      issues.push(`${SIDE_NAMES[side]}${elephantLabel}不在标准位置`);
    }
    if (badSoldierFile[side]) {
      issues.push(`${SIDE_NAMES[side]}${soldierLabel}在己方半场不在奇数列`);
    }
    if (nearBaselineSoldiers[side]) {
      issues.push(
        `${SIDE_NAMES[side]}${soldierLabel}在己方半场靠近底线的三行`,
      );
    }
    if (stackedSoldiers[side]) {
      issues.push(`${SIDE_NAMES[side]}己方半场存在叠兵`);
    }
  }

  return issues;
}

function countPieces(grid: Grid): number {
  let count = 0;
  for (const row of grid) {
    for (const piece of row) {
      if (piece) count += 1;
    }
  }
  return count;
}

// 与初始局面不同的交叉点数量
function countDiffFromInitial(grid: Grid): number {
  const initial = createGrid(createInitialPosition());
  let diff = 0;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const current = grid[row][col];
      const target = initial[row][col];
      const same =
        current && target
          ? current.side === target.side && current.type === target.type
          : current === target;
      if (!same) diff += 1;
    }
  }
  return diff;
}

// 子数不少于 6，且与初始局面差异不小于 4 时，清空/恢复前需要确认
export function needsConfirmBeforeReset(): boolean {
  return countPieces(state.grid) >= 6 && countDiffFromInitial(state.grid) >= 4;
}

// 关页面前保护：与编辑器「清空/恢复初始」同一判定——
// 当前局面与初始（开局）或清空局面差异较大时，请浏览器弹出确认
export function setupUnloadGuard(): void {
  window.addEventListener("beforeunload", (event) => {
    if (!needsConfirmBeforeReset()) return;
    event.preventDefault();
    // 旧版浏览器需写入 returnValue 才会弹出确认
    event.returnValue = "";
  });
}
