// 棋盘坐标换算：内部行列 ↔ 容器百分比位置 ↔ 鼠标位置。
import { BOARD_HEIGHT, BOARD_WIDTH, CELL, PAD } from "./board";
import { boardEl } from "./elements";
import { isInside } from "./rules";
import { boardFlipped } from "./store";
import type { Cell } from "./types";

// 棋盘坐标转容器内的百分比位置。
export function toPercentX(col: number): number {
  return ((PAD + col * CELL) / BOARD_WIDTH) * 100;
}

export function toPercentY(row: number): number {
  return ((PAD + row * CELL) / BOARD_HEIGHT) * 100;
}

// 显示用的百分比位置：翻转视角时绕棋盘中心镜像
export function displayX(col: number): number {
  const x = toPercentX(col);
  return boardFlipped ? 100 - x : x;
}

export function displayY(row: number): number {
  const y = toPercentY(row);
  return boardFlipped ? 100 - y : y;
}

// 把鼠标位置换算成最近的交叉点，偏离太远则视为点空白。
export function cellFromEvent(event: MouseEvent): Cell | null {
  const rect = boardEl.getBoundingClientRect();
  let x = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
  let y = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;
  // 翻转视角下，先把指针位置映射回棋盘坐标
  if (boardFlipped) {
    x = BOARD_WIDTH - x;
    y = BOARD_HEIGHT - y;
  }
  const col = Math.round((x - PAD) / CELL);
  const row = Math.round((y - PAD) / CELL);
  if (!isInside(col, row)) return null;

  const dx = x - (PAD + col * CELL);
  const dy = y - (PAD + row * CELL);
  if (Math.hypot(dx, dy) > CELL * 0.6) return null;
  return { col, row };
}
