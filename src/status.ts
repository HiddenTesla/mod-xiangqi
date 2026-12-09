// 对局状态：状态栏、终局说明、页面图标、当前规则面板与红黑标识。
import {
  adjudicationEl,
  boardFlipMenuItem,
  boardSideBottomEl,
  boardSideTopEl,
  faviconLink,
  resultDetailEl,
  rulesListEl,
  statusEl,
} from "./elements";
import { ARIA, CLASS_NAME } from "./constants";
import { analyzeCurrentRepetition } from "./repetition";
import { getGameStatus, otherSide } from "./rules";
import { getActiveRuleNames } from "./rules-ui";
import {
  END_DETAILS,
  END_REASONS,
  SIDE_NAMES,
  boardFlipped,
  edit,
  state,
} from "./store";
import type { Side } from "./types";
import {
  END_ADJUDICATED_DRAW,
  END_DRAW,
  END_INSUFFICIENT,
  END_MUTUAL_CHECK,
  END_REPETITION,
  SIDE_BLACK,
  SIDE_RED,
} from "./types";

export function updateStatus(): void {
  if (edit.active) {
    statusEl.textContent = "编辑局面 · 左键放置/拖动，右键菜单";
    statusEl.dataset.turn = state.turn;
    statusEl.dataset.state = "edit";
    return;
  }

  const replay = state.replay;
  if (replay) {
    const phase = state.winner
      ? `${SIDE_NAMES[state.winner]}胜`
      : state.endReason
        ? "和棋"
        : `${SIDE_NAMES[state.turn]}行棋`;
    statusEl.textContent = `回放 ${replay.ply}/${replay.total} · ${phase}`;
    statusEl.dataset.turn =
      state.winner ?? (state.endReason ? "draw" : state.turn);
    statusEl.dataset.state = "replay";
    return;
  }

  if (state.thinking) {
    const level = state.ai[state.thinking].level;
    statusEl.textContent = `${SIDE_NAMES[state.thinking]}思考中…（等级 ${level}）`;
    statusEl.dataset.turn = state.thinking;
    statusEl.dataset.state = "thinking";
    return;
  }

  if (state.winner) {
    const reasonText = state.endReason ? ` · ${END_REASONS[state.endReason]}` : "";
    statusEl.textContent = `${SIDE_NAMES[state.winner]}胜${reasonText}`;
    statusEl.dataset.turn = state.winner;
    statusEl.dataset.state = "over";
    return;
  }

  if (
    state.endReason === END_DRAW ||
    state.endReason === END_INSUFFICIENT ||
    state.endReason === END_MUTUAL_CHECK ||
    state.endReason === END_ADJUDICATED_DRAW
  ) {
    statusEl.textContent = `和棋 · ${END_REASONS[state.endReason]}`;
    statusEl.dataset.turn = "draw";
    statusEl.dataset.state = "over";
    return;
  }

  // 重复局面但无法自动判定（非长将）：等待玩家裁定
  if (state.adjudication) {
    statusEl.textContent = "重复局面 · 请裁定";
    statusEl.dataset.turn = "draw";
    statusEl.dataset.state = "adjudicate";
    return;
  }

  statusEl.textContent = state.check
    ? `${SIDE_NAMES[state.turn]}行棋 · 将军`
    : `${SIDE_NAMES[state.turn]}行棋`;
  statusEl.dataset.turn = state.turn;
  statusEl.dataset.state = state.check ? "check" : "playing";
}

// 对局是否已结束（分出胜负、和棋或等待裁定），回放时同样不接受棋盘走子
export function isGameOver(): boolean {
  return state.endReason !== null || state.adjudication || state.replay !== null;
}

// 终局说明：将杀、困毙、欠行判和等，直接展示在状态栏下方
function getResultDetail(): string | null {
  const { winner, endReason } = state;
  if (!endReason) return null;
  const loser: Side = winner ? otherSide(winner) : state.turn;
  return END_DETAILS[endReason](loser);
}

export function syncResult(): void {
  const detail = edit.active
    ? null
    : state.adjudication
      ? "局面已三次重复且无法自动判定长将，请在下方选择裁定结果"
      : getResultDetail();
  resultDetailEl.hidden = detail === null;
  resultDetailEl.textContent = detail ?? "";
}

// 重复局面待裁定时显示「红胜 / 黑胜 / 和棋」按钮，编辑与回放期间隐藏
export function syncAdjudication(): void {
  adjudicationEl.hidden = !state.adjudication || edit.active || state.replay !== null;
}

// 两张静态 SVG：红方行棋显示「帥」，黑方行棋显示「將」，这里只切换 href
const FAVICON_HREFS: Record<Side, string> = {
  red: `${import.meta.env.BASE_URL}favicon-red.svg`,
  black: `${import.meta.env.BASE_URL}favicon-black.svg`,
};

// 记住上次的图标，避免每帧重复写 href
let faviconSide: Side | null = null;

export function syncFavicon(): void {
  const side = state.turn;
  if (side === faviconSide) return;
  faviconSide = side;
  faviconLink.href = FAVICON_HREFS[side];
}

// 棋盘左侧的「当前规则」面板：无自定义规则时显示「无」
export function syncRulesPanel(): void {
  const names = getActiveRuleNames(state.rules);
  const empty = names.length === 0;
  const items = (empty ? ["无"] : names).map((name) => {
    const li = document.createElement("li");
    li.className = empty
      ? "rules-panel__item rules-panel__item--empty"
      : "rules-panel__item";
    li.textContent = name;
    return li;
  });
  rulesListEl.replaceChildren(...items);
}

// 棋盘上下两端的红黑标识：翻转视角时对调，避免靠将/帥位置猜测朝向
export function syncSideLabels(): void {
  setSideLabel(boardSideTopEl, boardFlipped ? SIDE_RED : SIDE_BLACK);
  setSideLabel(boardSideBottomEl, boardFlipped ? SIDE_BLACK : SIDE_RED);
  // 勾选态以 boardFlipped 为准：人机设置可能自动翻转视角
  boardFlipMenuItem.setAttribute(ARIA.checked, String(boardFlipped));
}

// 棋盘上下标识：红黑位置随翻转对调，并同步该侧的人类/AI 切换
function setSideLabel(el: HTMLElement, side: Side): void {
  el.dataset.side = side;
  el.classList.toggle("board-side--red", side === SIDE_RED);
  el.classList.toggle("board-side--black", side === SIDE_BLACK);

  const nameEl = el.querySelector<HTMLElement>(".board-side__name");
  if (nameEl) nameEl.textContent = SIDE_NAMES[side];

  const modesEl = el.querySelector<HTMLElement>(".board-side__modes");
  if (modesEl) {
    modesEl.setAttribute(ARIA.label, `${SIDE_NAMES[side]}对战方式`);
    // 编辑与回放期间都隐藏人机切换，避免误改设置
    modesEl.hidden = edit.active || state.replay !== null;
  }

  const aiEnabled = state.ai[side].enabled;
  for (const button of el.querySelectorAll<HTMLButtonElement>(
    ".board-side__mode",
  )) {
    const isAi = button.dataset.aiMode === "ai";
    const active = isAi === aiEnabled;
    button.classList.toggle(CLASS_NAME.isActive, active);
    button.setAttribute(ARIA.pressed, String(active));
    button.title = isAi
      ? `${SIDE_NAMES[side]}由电脑走（等级 ${state.ai[side].level}）`
      : `${SIDE_NAMES[side]}由玩家走`;
  }
}

// 走完一步后判断：是否将军、是否无路可走（将死 / 困毙判负，或自定义规则下和棋）
export function evaluatePosition(): void {
  const result = getGameStatus(state.grid, state.turn, state.rules);
  state.check = result.status === "check" || result.status === "checkmate";
  // 每次重新判定都先撤销待裁定标记，由当前局面重新决定
  if (state.replay === null) state.adjudication = false;

  if (result.status === "draw") {
    state.winner = null;
    state.endReason =
      result.reason === END_INSUFFICIENT ? END_INSUFFICIENT : END_DRAW;
    return;
  }

  if (result.winner) {
    state.winner = result.winner;
    state.endReason = result.status;
    return;
  }

  // 局面仍可继续：当前局面第三次出现时按长将规则判定。
  // 回放时 history 只是棋谱的一段，与局面键不对应，跳过判定。
  if (state.replay === null) {
    const analysis = analyzeCurrentRepetition();
    if (analysis.outcome?.kind === "draw") {
      state.winner = null;
      state.endReason = END_MUTUAL_CHECK;
      return;
    }
    if (analysis.outcome?.kind === "loss") {
      state.winner = otherSide(analysis.outcome.loser);
      state.endReason = END_REPETITION;
      return;
    }
    // 其余重复局面（没有长将）规则复杂，且国规/亚规不同：
    // 这里只提示需要裁定，胜负交给玩家。
    if (analysis.triple) {
      state.winner = null;
      state.endReason = null;
      state.adjudication = true;
      return;
    }
  }

  // 局面仍可继续：清除可能残留的终局标记（供重新判定时使用）
  state.winner = null;
  state.endReason = null;
}
