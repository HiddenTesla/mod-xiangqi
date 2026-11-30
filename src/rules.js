// 走法生成：只负责单个棋子的可行落点，不判断将军 / 将死。
import { COLS, ROWS } from "./board.js";

const ORTHOGONAL_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIAGONAL_DIRS = [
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
];

const ELEPHANT_STEPS = [
  { dx: 2, dy: 2 },
  { dx: 2, dy: -2 },
  { dx: -2, dy: 2 },
  { dx: -2, dy: -2 },
];

export function createGrid(pieces) {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (const piece of pieces) {
    grid[piece.row][piece.col] = piece;
  }
  return grid;
}

export function isInside(col, row) {
  return col >= 0 && col < COLS && row >= 0 && row < ROWS;
}

function isPalace(side, col, row) {
  if (col < 3 || col > 5) return false;
  return side === "red" ? row >= 7 && row <= 9 : row >= 0 && row <= 2;
}

function isOwnHalf(side, row) {
  return side === "red" ? row >= 5 : row <= 4;
}

function isEnemy(piece, target) {
  return Boolean(target) && target.side !== piece.side;
}

function addMove(moves, piece, target, col, row) {
  moves.push({ col, row, capture: isEnemy(piece, target) });
}

function chariotMoves(grid, piece) {
  const moves = [];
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

function horseMoves(grid, piece) {
  const moves = [];
  for (const step of HORSE_STEPS) {
    const legCol = piece.col + step.legX;
    const legRow = piece.row + step.legY;
    if (!isInside(legCol, legRow) || grid[legRow][legCol]) continue;

    const col = piece.col + step.dx;
    const row = piece.row + step.dy;
    if (!isInside(col, row)) continue;

    const target = grid[row][col];
    if (target && target.side === piece.side) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

function elephantMoves(grid, piece) {
  const moves = [];
  for (const step of ELEPHANT_STEPS) {
    const col = piece.col + step.dx;
    const row = piece.row + step.dy;
    if (!isInside(col, row) || !isOwnHalf(piece.side, row)) continue;

    // 塞象眼
    const eye = grid[piece.row + step.dy / 2][piece.col + step.dx / 2];
    if (eye) continue;

    const target = grid[row][col];
    if (target && target.side === piece.side) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

function advisorMoves(grid, piece) {
  const moves = [];
  for (const [dx, dy] of DIAGONAL_DIRS) {
    const col = piece.col + dx;
    const row = piece.row + dy;
    if (!isPalace(piece.side, col, row)) continue;

    const target = grid[row][col];
    if (target && target.side === piece.side) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

function generalMoves(grid, piece) {
  const moves = [];
  for (const [dx, dy] of ORTHOGONAL_DIRS) {
    const col = piece.col + dx;
    const row = piece.row + dy;
    if (!isPalace(piece.side, col, row)) continue;

    const target = grid[row][col];
    if (target && target.side === piece.side) continue;
    addMove(moves, piece, target, col, row);
  }

  // 白脸将：同一列且中间无子时可直接吃对方将
  for (const dy of [1, -1]) {
    let row = piece.row + dy;
    while (isInside(piece.col, row)) {
      const target = grid[row][piece.col];
      if (target) {
        if (target.type === "general" && target.side !== piece.side) {
          moves.push({ col: piece.col, row, capture: true });
        }
        break;
      }
      row += dy;
    }
  }
  return moves;
}

function cannonMoves(grid, piece) {
  const moves = [];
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

function soldierMoves(grid, piece) {
  const moves = [];
  const forward = piece.side === "red" ? -1 : 1;
  const steps = [[0, forward]];

  // 过河后可以左右移动
  const crossedRiver = piece.side === "red" ? piece.row <= 4 : piece.row >= 5;
  if (crossedRiver) steps.push([1, 0], [-1, 0]);

  for (const [dx, dy] of steps) {
    const col = piece.col + dx;
    const row = piece.row + dy;
    if (!isInside(col, row)) continue;

    const target = grid[row][col];
    if (target && target.side === piece.side) continue;
    addMove(moves, piece, target, col, row);
  }
  return moves;
}

const MOVE_GENERATORS = {
  chariot: chariotMoves,
  horse: horseMoves,
  elephant: elephantMoves,
  advisor: advisorMoves,
  general: generalMoves,
  cannon: cannonMoves,
  soldier: soldierMoves,
};

// 返回 [{ col, row, capture }]
export function getMoves(grid, piece) {
  return MOVE_GENERATORS[piece.type](grid, piece);
}

export function otherSide(side) {
  return side === "red" ? "black" : "red";
}

export function findGeneral(grid, side) {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (piece && piece.side === side && piece.type === "general") {
        return piece;
      }
    }
  }
  return null;
}

// 在棋盘副本上试走一步，返回新棋盘与被吃棋子，不改动原局面。
export function simulateMove(grid, from, to) {
  const next = grid.map((row) => row.slice());
  const piece = next[from.row][from.col];
  const captured = next[to.row][to.col];
  next[from.row][from.col] = null;
  next[to.row][to.col] = { ...piece, col: to.col, row: to.row };
  return { grid: next, captured };
}

// 某一方被哪些棋子攻击（含白脸将，因为将/帥的走法本身就包含同列对吃）
export function findCheckers(grid, side) {
  const general = findGeneral(grid, side);
  const attackers = [];
  if (!general) return attackers;

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (!piece || piece.side === side) continue;

      const attacks = MOVE_GENERATORS[piece.type](grid, piece);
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

export function isInCheck(grid, side) {
  return findCheckers(grid, side).length > 0;
}

// 该步走完后自家是否会被将军（送将 / 被将而不解将）
export function wouldLeaveInCheck(grid, piece, to) {
  const { grid: next } = simulateMove(
    grid,
    { col: piece.col, row: piece.row },
    to,
  );
  return isInCheck(next, piece.side);
}

// 全部伪合法走法，附带 legal 标记（legal=false 表示会送将）
export function getMoveHints(grid, piece) {
  return getMoves(grid, piece).map((move) => ({
    ...move,
    legal: !wouldLeaveInCheck(grid, piece, move),
  }));
}

// 只保留走完后自家不被将军的走法
export function getLegalMoves(grid, piece) {
  return getMoveHints(grid, piece).filter((move) => move.legal);
}

export function hasAnyLegalMove(grid, side) {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = grid[row][col];
      if (!piece || piece.side !== side) continue;
      if (getLegalMoves(grid, piece).length > 0) return true;
    }
  }
  return false;
}

// 对局状态：playing / check / checkmate（将死判负）/ stalemate（困毙判负）
export function getGameStatus(grid, side) {
  const check = isInCheck(grid, side);

  if (hasAnyLegalMove(grid, side)) {
    return { status: check ? "check" : "playing", winner: null, loser: null };
  }

  // 无子可动即判负：被将军是将死，未被将军是困毙（象棋规则中和棋不存在）
  return {
    status: check ? "checkmate" : "stalemate",
    winner: otherSide(side),
    loser: side,
  };
}

