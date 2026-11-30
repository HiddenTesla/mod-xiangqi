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
