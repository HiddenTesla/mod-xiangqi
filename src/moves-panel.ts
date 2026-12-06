// 棋谱面板：按回合渲染着法，并提供记谱方式切换按钮。
import { ARIA } from "./constants";
import { movesEl, movesStylesEl } from "./elements";
import {
  NOTATION_STYLE_NAMES,
  NOTATION_STYLES,
  formatHistory,
  type FormattedMove,
  type NotationStyle,
} from "./notation";
import { state } from "./store";
import { SIDE_BLACK, SIDE_RED } from "./types";
import type { Side } from "./types";

const movesStyleButtons: HTMLButtonElement[] = [];

function createMoveEl(
  move: FormattedMove | undefined,
  side: Side,
  isLatest: boolean,
): HTMLElement {
  const el = document.createElement("span");
  el.className = `moves__san moves__san--${side}`;
  if (!move) return el;

  el.textContent = move[state.notationStyle];
  el.dataset.uci = move.uci;
  if (isLatest) el.classList.add("is-latest");
  return el;
}

// 该回合红方没有着法（黑方先行）时的占位符
function createGapEl(): HTMLElement {
  const el = document.createElement("span");
  el.className = "moves__san moves__gap";
  el.textContent = "…";
  el.title = "本回合红方未走子";
  return el;
}

// 棋谱：红、黑各一列，每行一个回合。
// 黑方先行时首回合左列留空，黑方着法仍在右列。
export function renderMoves(): void {
  const history = state.history;
  const moves = formatHistory(history, state.grid);

  // 按行棋方落位：红方开新回合，黑方补到当前回合的右列
  const rounds: { red?: number; black?: number }[] = [];
  for (let i = 0; i < history.length; i += 1) {
    const last = rounds[rounds.length - 1];
    if (history[i].side === SIDE_RED) {
      rounds.push({ red: i });
    } else if (last && last.black === undefined) {
      last.black = i;
    } else {
      rounds.push({ black: i });
    }
  }

  const pick = (index: number | undefined): FormattedMove | undefined =>
    index === undefined ? undefined : moves[index];

  const rows: HTMLElement[] = rounds.map((round, rowIndex) => {
    const row = document.createElement("li");
    row.className = "moves__row";

    const no = document.createElement("span");
    no.className = "moves__no";
    no.textContent = `${rowIndex + 1}.`;
    row.append(no);

    const lastIndex = history.length - 1;
    row.append(
      round.red === undefined
        ? createGapEl()
        : createMoveEl(pick(round.red), SIDE_RED, round.red === lastIndex),
    );
    row.append(
      createMoveEl(pick(round.black), SIDE_BLACK, round.black === lastIndex),
    );
    return row;
  });

  if (rows.length === 0) {
    const empty = document.createElement("li");
    empty.className = "moves__empty";
    empty.textContent = "尚无着法";
    rows.push(empty);
  }

  movesEl.replaceChildren(...rows);
  movesEl.scrollTop = movesEl.scrollHeight;
}

// 记谱方式切换按钮（中文 / 中文半角 / WXF / UCI）
export function setupNotationStyles(
  onSelect: (style: NotationStyle) => void,
): void {
  for (const style of NOTATION_STYLES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "moves__style";
    button.dataset.notation = style;
    button.textContent = NOTATION_STYLE_NAMES[style];
    button.addEventListener("click", () => onSelect(style));
    movesStyleButtons.push(button);
  }
  movesStylesEl.replaceChildren(...movesStyleButtons);
}

// 同步记谱方式按钮的按下状态
export function syncNotationButtons(): void {
  for (const button of movesStyleButtons) {
    const active = button.dataset.notation === state.notationStyle;
    button.setAttribute(ARIA.pressed, String(active));
  }
}
