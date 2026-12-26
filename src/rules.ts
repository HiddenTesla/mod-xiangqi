// 走法生成与局面判定。
import { COLS, ROWS } from "./board";
import { SIDE_BLACK, SIDE_NEUTRAL, SIDE_RED, SIDES } from "./types";
import {
  PIECE_CANNON,
  PIECE_CHARIOT,
  PIECE_ELEPHANT,
  PIECE_GENERAL,
  PIECE_HORSE,
  PIECE_SOLDIER,
  PIECE_YONG,
  END_INSUFFICIENT,
  END_STALEMATE,
} from "./types";
import type {
  Attacker,
  Cell,
  GameRules,
  GameStatus,
  Grid,
  Move,
  MoveHint,
  Piece,
  PieceSide,
  PieceType,
  PlayerPiece,
  PlayerPieceType,
  Side,
} from "./types";

// 标准规则：所有开关关闭
export const STANDARD_RULES: GameRules = {
  blackHorseFree: false,
  blackStalemateDraw: false,
  blackFacingAllowed: false,
};

type MoveGenerator = (
  grid: Grid,
  piece: PlayerPiece,
  rules: GameRules,
) => Move[];

const ORTHOGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIAGONAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// dx / dy 为目标位移，legX / legY 为马腿（紧贴棋盘方向的第一格）。
const HORSE_STEPS = [
  { dx: 1, dy: 2, legX: 0, legY: 1 },
  { dx: -1, dy: 2, legX: 0, legY: 1 },
  { dx: 1, dy: -2, legX: 0, legY: -1 },
  { dx: -1, dy: -2, legX: 0, legY: -1 },
  { dx: 2, dy: 1, legX: 1, legY: 0 },
  { dx: 2, dy: -1, legX: 1, legY: 0 },
  { dx: -2, dy: 1, legX: -1, legY: 0 },
  { dx: -2, dy: -1, legX: -1, legY: 0 },
] as const;

const ELEPHANT_STEPS = [
  { dx: 2, dy: 2 },
  { dx: 2, dy: -2 },
  { dx: -2, dy: 2 },
  { dx: -2, dy: -2 },
] as const;

export function createGrid(pieces: Piece[]): Grid {
  const grid: Grid = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => null as Piece | null),
  );
  for (const piece of pieces) {
    grid[piece.row][piece.col] = piece;
  }
  return grid;
}

export function isInside(col: number, row: number): boolean {
  return col >= 0 && col < COLS && row >= 0 && row < ROWS;
}

// 局面键里用的字符代号（红黑双方各一套，避免与兵种混淆）
const SIDE_CODES: Record<PieceSide, string> = {
  red: "r",
  black: "b",
  neutral: "n",
};

const PIECE_CODES: Record<PieceType, string> = {
  general: "k",
  advisor: "a",
  elephant: "e",
  horse: "n",
  chariot: "r",
  cannon: "c",
  soldier: "p",
  yong: "y",
  dun: "d",
};

// 局面键：行棋方 + 每个交叉点上的棋子。
// 同方同兵种在同一位置即视为同一局面（重复局面判定用）。
export function getPositionKey(grid: Grid, turn: Side): string {
  const cells: string[] = [];
  for (const row of grid) {
    for (const piece of row) {
      cells.push(
        piece ? SIDE_CODES[piece.side] + PIECE_CODES[piece.type] : "..",
      );
    }
  }
  return `${SIDE_CODES[turn]}|${cells.join("")}`;
}

function isPalace(side: Side, col: number, row: number): boolean {
  if (col < 3 || col > 5) return false;
  return side === SIDE_RED ? row >= 7 && row <= 9 : row >= 0 && row <= 2;
}

function isOwnHalf(side: Side, row: number): boolean {
  return side === SIDE_RED ? row >= 5 : row <= 4;
}

// 可吃目标：对方棋子，或可被双方吃掉的中立棋子「俑」；
// 不可被吃的中立棋子「墩」只能挡路/当炮架，不能作为吃子目标。
function isEnemy(piece: PlayerPiece, target: Piece | null): boolean {
  if (!target) return false;
  if (target.side === SIDE_NEUTRAL) return target.type === PIECE_YONG;
  return target.side !== piece.side;
}

function addMove(
  moves: Move[],
  piece: PlayerPiece,
  target: Piece | null,
  col: number,
  row: number,
): void {
  moves.push({ col, row, capture: isEnemy(piece, target) });
}

function chariotMoves(grid: Grid, piece: PlayerPiece): Move[] {
  const moves: Move[] = [];
  for (const [dx, dy] of ORTHOGONAL_DIRS) {
    let col = piece.col + dx;
    let row = piece.row + dy;
    while (isInside(col, row)) {
      const target = grid[row][col];
      if (!target) {
        addMove(moves, piece, null, col, row);
      } else {
        if (isEnemy(piece, target)) addMove(moves, piece, target, col, row);
        break;
      }
      col += dx;
      row += dy;
    }
  }
  return moves;
}

function horseMoves(grid: Grid, piece: PlayerPiece, rules: GameRules): Move[] {
  const moves: Move[] = [];
  // 自定义规则：黑马可以忽略马腿（但目标格仍需在盘内）
  const ignoreLeg = piece.side === SIDE_BLACK && rules.blackHorseFree;

  for (const step of HORSE_STEPS) {
    const col = piece.col + step.dx;
    const row = piece.row + step.dy;
    if (!isInside(col, row)) continue;

    if (!ignoreLeg) {
      const legCol = piece.col + step.legX;
      const legRow = piece.row + step.legY;
      if (!isInside(legCol, legRow) || grid[legRow][legCol]) continue;
    }

    const target = grid[row][col];
    if (target && !isEnemy(piece, target)) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

function elephantMoves(grid: Grid, piece: PlayerPiece): Move[] {
  const moves: Move[] = [];
  for (const step of ELEPHANT_STEPS) {
    const col = piece.col + step.dx;
    const row = piece.row + step.dy;
    if (!isInside(col, row) || !isOwnHalf(piece.side, row)) continue;

    // 塞象眼
    const eye = grid[piece.row + step.dy / 2][piece.col + step.dx / 2];
    if (eye) continue;

    const target = grid[row][col];
    if (target && !isEnemy(piece, target)) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

function advisorMoves(grid: Grid, piece: PlayerPiece): Move[] {
  const moves: Move[] = [];
  for (const [dx, dy] of DIAGONAL_DIRS) {
    const col = piece.col + dx;
    const row = piece.row + dy;
    if (!isPalace(piece.side, col, row)) continue;

    const target = grid[row][col];
    if (target && !isEnemy(piece, target)) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

function generalMoves(grid: Grid, piece: PlayerPiece, rules: GameRules): Move[] {
  const moves: Move[] = [];
  for (const [dx, dy] of ORTHOGONAL_DIRS) {
    const col = piece.col + dx;
    const row = piece.row + dy;
    if (!isPalace(piece.side, col, row)) continue;

    const target = grid[row][col];
    if (target && !isEnemy(piece, target)) continue;
    addMove(moves, piece, target, col, row);
  }

  // 白脸将：同一列且中间无子时可直接吃对方将
  // 自定义规则下：黑方的将/帥走法保留（使黑方走成见面时能照将），
  // 红方的飞将走法取消——红方不能用将/帥去「吃」黑将，只能垫子或逃帅解将。
  if (rules.blackFacingAllowed && piece.side === SIDE_RED) return moves;

  for (const dy of [1, -1]) {
    let row = piece.row + dy;
    while (isInside(piece.col, row)) {
      const target = grid[row][piece.col];
      if (target) {
        if (target.type === PIECE_GENERAL && target.side !== piece.side) {
          moves.push({ col: piece.col, row, capture: true });
        }
        break;
      }
      row += dy;
    }
  }
  return moves;
}

function cannonMoves(grid: Grid, piece: PlayerPiece): Move[] {
  const moves: Move[] = [];
  for (const [dx, dy] of ORTHOGONAL_DIRS) {
    let col = piece.col + dx;
    let row = piece.row + dy;

    // 不吃子时走法同车
    while (isInside(col, row) && !grid[row][col]) {
      addMove(moves, piece, null, col, row);
      col += dx;
      row += dy;
    }

    // 越过炮架后，第一个棋子若是对方棋子则可吃
    if (!isInside(col, row)) continue;
    col += dx;
    row += dy;
    while (isInside(col, row)) {
      const target = grid[row][col];
      if (target) {
        if (isEnemy(piece, target)) addMove(moves, piece, target, col, row);
        break;
      }
      col += dx;
      row += dy;
    }
  }
  return moves;
}

function soldierMoves(grid: Grid, piece: PlayerPiece): Move[] {
  const moves: Move[] = [];
  const forward = piece.side === SIDE_RED ? -1 : 1;
  const steps: [number, number][] = [[0, forward]];

  // 过河后可以左右移动
  const crossedRiver = piece.side === SIDE_RED ? piece.row <= 4 : piece.row >= 5;
  if (crossedRiver) steps.push([1, 0], [-1, 0]);

  for (const [dx, dy] of steps) {
    const col = piece.col + dx;
    const row = piece.row + dy;
    if (!isInside(col, row)) continue;

    const target = grid[row][col];
    if (target && !isEnemy(piece, target)) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

const MOVE_GENERATORS: Record<PlayerPieceType, MoveGenerator> = {
  chariot: chariotMoves,
  horse: horseMoves,
  elephant: elephantMoves,
  advisor: advisorMoves,
  general: generalMoves,
  cannon: cannonMoves,
  soldier: soldierMoves,
};

// 返回 [{ col, row, capture }]；中立棋子不能移动，始终返回空数组
export function getMoves(
  grid: Grid,
  piece: Piece,
  rules: GameRules = STANDARD_RULES,
): Move[] {
  if (piece.side === SIDE_NEUTRAL) return [];
  return MOVE_GENERATORS[piece.type](grid, piece, rules);
}

export function otherSide(side: Side): Side {
  return side === SIDE_RED ? SIDE_BLACK : SIDE_RED;
}

export function findGeneral(grid: Grid, side: Side): Piece | null {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (piece && piece.side === side && piece.type === PIECE_GENERAL) {
        return piece;
      }
    }
  }
  return null;
}

// 在棋盘副本上试走一步，返回新棋盘与被吃棋子，不改动原局面。
export function simulateMove(
  grid: Grid,
  from: Cell,
  to: Cell,
): { grid: Grid; captured: Piece | null } {
  const next = grid.map((row) => row.slice());
  const piece = next[from.row][from.col];
  const captured = next[to.row][to.col];
  if (!piece) return { grid: next, captured };

  next[from.row][from.col] = null;
  next[to.row][to.col] = { ...piece, col: to.col, row: to.row };
  return { grid: next, captured };
}

// 某一方被哪些棋子攻击（含白脸将，因为将/帥的走法本身就包含同列对吃）
export function findCheckers(
  grid: Grid,
  side: Side,
  rules: GameRules = STANDARD_RULES,
): Attacker[] {
  const general = findGeneral(grid, side);
  const attackers: Attacker[] = [];
  if (!general) return attackers;

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (!piece || piece.side === SIDE_NEUTRAL || piece.side === side) {
        continue;
      }

      const attacks = MOVE_GENERATORS[piece.type](grid, piece, rules);
      const hitsGeneral = attacks.some(
        (move) =>
          move.capture && move.col === general.col && move.row === general.row,
      );
      if (hitsGeneral) {
        attackers.push({
          id: piece.id,
          type: piece.type,
          col: piece.col,
          row: piece.row,
        });
      }
    }
  }
  return attackers;
}

export function isInCheck(
  grid: Grid,
  side: Side,
  rules: GameRules = STANDARD_RULES,
): boolean {
  return findCheckers(grid, side, rules).length > 0;
}

// 该步走完后自家是否会被将军（送将 / 被将而不解将）
export function wouldLeaveInCheck(
  grid: Grid,
  piece: PlayerPiece,
  to: Cell,
  rules: GameRules = STANDARD_RULES,
): boolean {
  const { grid: next } = simulateMove(
    grid,
    { col: piece.col, row: piece.row },
    to,
  );
  return isInCheck(next, piece.side, rules);
}

// 全部伪合法走法，附带 legal 标记（legal=false 表示会送将）
export function getMoveHints(
  grid: Grid,
  piece: Piece,
  rules: GameRules = STANDARD_RULES,
): MoveHint[] {
  if (piece.side === SIDE_NEUTRAL) return [];
  return MOVE_GENERATORS[piece.type](grid, piece, rules).map((move) => ({
    ...move,
    legal: !wouldLeaveInCheck(grid, piece, move, rules),
  }));
}

// 只保留走完后自家不被将军的走法
export function getLegalMoves(
  grid: Grid,
  piece: Piece,
  rules: GameRules = STANDARD_RULES,
): MoveHint[] {
  return getMoveHints(grid, piece, rules).filter((move) => move.legal);
}

export function hasAnyLegalMove(
  grid: Grid,
  side: Side,
  rules: GameRules = STANDARD_RULES,
): boolean {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (!piece || piece.side === SIDE_NEUTRAL || piece.side !== side) {
        continue;
      }
      if (getLegalMoves(grid, piece, rules).length > 0) return true;
    }
  }
  return false;
}

// 相/象的 7 个标准象位（己方半场）
const ELEPHANT_POINTS: Record<Side, ReadonlyArray<readonly [number, number]>> = {
  red: [[9, 2], [9, 6], [7, 0], [7, 4], [7, 8], [5, 2], [5, 6]],
  black: [[0, 2], [0, 6], [2, 0], [2, 4], [2, 8], [4, 2], [4, 6]],
};

// 相/象是否在标准象位上
export function isStandardElephantPoint(
  side: Side,
  row: number,
  col: number,
): boolean {
  return ELEPHANT_POINTS[side].some(([r, c]) => r === row && c === col);
}

// 子力不足：双方理论上无法将杀或困毙的几种典型局面，应判和。
// 仅在双方都有将/帥时生效。已覆盖：
// 1) 双方均无车/马/炮；兵/卒若有，也只能停在对方底线（底兵）；
// 2) 一方无车马兵仕、仅有一炮，另一方仅剩单将；
// 3) 同 2，但另一方除将外只有若干底兵。
// （炮方的相若存在必须位于标准象位，否则可形成炮架将杀；相的数量不计。）
export function hasInsufficientMaterial(grid: Grid): boolean {
  const bySide: Record<Side, PlayerPiece[]> = { red: [], black: [] };
  for (const row of grid) {
    for (const piece of row) {
      if (!piece) continue;
      // 中立棋子可能充当炮架（墩）或阻塞点，无法套用标准子力不足判定
      if (piece.side === SIDE_NEUTRAL) return false;
      bySide[piece.side].push(piece);
    }
  }

  const countGenerals = (side: Side): number =>
    bySide[side].filter((piece) => piece.type === PIECE_GENERAL).length;

  // 双方都必须有将/帥
  if (countGenerals(SIDE_RED) === 0 || countGenerals(SIDE_BLACK) === 0) {
    return false;
  }

  // 单炮方：无车马兵仕，恰好一门炮；相须在标准象位
  const isCannonSide = (pieces: PlayerPiece[]): boolean => {
    if (pieces.filter((piece) => piece.type === PIECE_CANNON).length !== 1) {
      return false;
    }
    const hasOther = pieces.some(
      (piece) =>
        piece.type !== PIECE_GENERAL &&
        piece.type !== PIECE_CANNON &&
        piece.type !== PIECE_ELEPHANT,
    );
    if (hasOther) return false;
    return !pieces.some(
      (piece) =>
        piece.type === PIECE_ELEPHANT &&
        !isStandardElephantPoint(piece.side, piece.row, piece.col),
    );
  };

  // 另一方：只剩将/帥，可有若干底兵（不能有别子）
  const isLoneGeneralWithBottomSoldiers = (
    pieces: PlayerPiece[],
    side: Side,
  ): boolean => {
    const baseline = side === SIDE_RED ? 0 : ROWS - 1;
    if (
      pieces.some(
        (piece) =>
          piece.type !== PIECE_GENERAL && piece.type !== PIECE_SOLDIER,
      )
    ) {
      return false;
    }
    return !pieces.some(
      (piece) => piece.type === PIECE_SOLDIER && piece.row !== baseline,
    );
  };

  // 情况 2 / 3：单炮对单将（可含底兵）
  if (countGenerals(SIDE_RED) === 1 && countGenerals(SIDE_BLACK) === 1) {
    for (const side of SIDES) {
      const other = otherSide(side);
      if (
        isCannonSide(bySide[side]) &&
        isLoneGeneralWithBottomSoldiers(bySide[other], other)
      ) {
        return true;
      }
    }
  }

  // 情况 1：双方均无车/马/炮；兵/卒只能是底兵
  for (const side of SIDES) {
    for (const piece of bySide[side]) {
      if (
        piece.type === PIECE_CHARIOT ||
        piece.type === PIECE_HORSE ||
        piece.type === PIECE_CANNON
      ) {
        return false;
      }
      // 红兵底线在第 0 行，黑卒底线在第 ROWS-1 行；其它位置的兵仍有杀伤力
      if (piece.type === PIECE_SOLDIER) {
        const baseline = piece.side === SIDE_RED ? 0 : ROWS - 1;
        if (piece.row !== baseline) return false;
      }
    }
  }
  return true;
}

// 对局状态：playing / check / checkmate（将死判负）/ stalemate（困毙判负）/ draw（和棋）
export function getGameStatus(
  grid: Grid,
  side: Side,
  rules: GameRules = STANDARD_RULES,
): GameStatus {
  const check = isInCheck(grid, side, rules);

  if (hasAnyLegalMove(grid, side, rules)) {
    // 双方均无进攻子力时已无法将杀或困毙，直接判和
    if (hasInsufficientMaterial(grid)) {
      return {
        status: "draw",
        winner: null,
        loser: null,
        reason: END_INSUFFICIENT,
      };
    }
    return { status: check ? "check" : "playing", winner: null, loser: null };
  }

  // 自定义规则：黑方欠行时不判负，而是和棋
  if (!check && side === SIDE_BLACK && rules.blackStalemateDraw) {
    return {
      status: "draw",
      winner: null,
      loser: null,
      reason: END_STALEMATE,
    };
  }

  // 无子可动即判负：被将军是将死，未被将军是困毙（标准规则下象棋无和棋）
  return {
    status: check ? "checkmate" : "stalemate",
    winner: otherSide(side),
    loser: side,
  };
}
