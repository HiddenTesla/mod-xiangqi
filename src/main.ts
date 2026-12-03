import "./style.css";
import { findBestMove } from "./ai";
import type { AiMove, AiRequest, AiResponse } from "./ai";
import { createAiEditor, createHintLevelEditor } from "./ai-ui";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  CELL,
  COLS,
  PAD,
  ROWS,
  createBoardSvg,
  createInitialPosition,
  createPiece,
} from "./board";
import { requireElement } from "./dom";
import { parseFen, toFen } from "./fen";
import { applyFont, getStoredFontId } from "./fonts";
import { setupMenuBar } from "./menu";
import {
  NOTATION_STYLE_NAMES,
  NOTATION_STYLES,
  formatHistory,
  formatMove,
  type FormattedMove,
  type NotationStyle,
} from "./notation";
import {
  STANDARD_RULES,
  createGrid,
  findCheckers,
  getGameStatus,
  getLegalMoves,
  getMoveHints,
  isInCheck,
  isInside,
  isStandardElephantPoint,
  otherSide,
  simulateMove,
} from "./rules";
import { createRulesEditor, getActiveRuleNames } from "./rules-ui";
import { playSound, unlockAudio } from "./sound";
import type {
  AiConfig,
  Attacker,
  Cell,
  EndReason,
  GameRules,
  Grid,
  MoveHint,
  MoveRecord,
  Piece,
  PieceType,
  Side,
} from "./types";

interface HintState {
  move: Cell;
  attackers: Attacker[];
  pinned: boolean;
}

// 「提示」推荐的走法：只高亮、不落子
interface Suggestion {
  from: Cell;
  to: Cell;
}

// 行棋动画：起点相对落点的像素偏移 + 已开始的时间
interface MoveAnimationState {
  pieceId: string;
  offsetX: number;
  offsetY: number;
  duration: number;
  startedAt: number;
}

interface GameState {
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
  // 行棋动画等级：0 = 无动画，1（最慢）～5（最快）
  animationLevel: number;
  // 音效开关（默认开启）
  soundEnabled: boolean;
}

// 编辑局面时使用的画笔：放置指定棋子，或橡皮擦
type EditBrush =
  | { kind: "piece"; side: Side; type: PieceType }
  | { kind: "erase" };

// 进入编辑前的局面快照，用于「取消」恢复
interface EditSnapshot {
  grid: Grid;
  turn: Side;
  history: MoveRecord[];
  lastMove: { from: Cell; to: Cell } | null;
  check: boolean;
  winner: Side | null;
  endReason: EndReason | null;
  rules: GameRules;
}

interface EditState {
  active: boolean;
  brush: EditBrush;
  snapshot: EditSnapshot | null;
}

// 拖曳来源：棋盘上的棋子，或编辑面板棋盒（调色板）里的棋子
type DragSource =
  | {
      kind: "piece";
      pieceId: string;
      from: Cell;
      side: Side;
      type: PieceType;
      label: string;
    }
  | { kind: "palette"; side: Side; type: PieceType; label: string };

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  source: DragSource;
  sourceEl: HTMLElement | null;
  sourceSize: number;
  active: boolean;
  ghost: HTMLElement | null;
}

// 超过该距离才视为拖曳，避免影响单击
const DRAG_THRESHOLD = 4;

const boardEl = requireElement<HTMLElement>("#board");
const boardSideTopEl = requireElement<HTMLElement>("#board-side-top");
const boardSideBottomEl = requireElement<HTMLElement>("#board-side-bottom");
const gameEl = requireElement<HTMLElement>(".game");
const gameMainEl = requireElement<HTMLElement>(".game__main");
const boardColEl = requireElement<HTMLElement>(".game__board-col");
const statusEl = requireElement<HTMLElement>("#status");
const rulesListEl = requireElement<HTMLElement>("#rules-list");
const movesEl = requireElement<HTMLElement>("#moves");
const movesStylesEl = requireElement<HTMLElement>("#moves-styles");
const movesStyleButtons: HTMLButtonElement[] = [];
const undoButton = requireElement<HTMLButtonElement>("#undo-button");
const hintButton = requireElement<HTMLButtonElement>("#hint-button");
const resultDetailEl = requireElement<HTMLElement>("#game-result");
const faviconLink = requireElement<HTMLLinkElement>("#favicon");

const fenDialog = requireElement<HTMLDialogElement>("#fen-dialog");
const fenTitleEl = requireElement<HTMLElement>("#fen-title");
const fenHintEl = requireElement<HTMLElement>("#fen-hint");
const fenTextEl = requireElement<HTMLTextAreaElement>("#fen-text");
const fenErrorEl = requireElement<HTMLElement>("#fen-error");
const fenConfirmBtn = requireElement<HTMLButtonElement>("#fen-confirm");

const editPanel = requireElement<HTMLElement>("#edit-panel");
const editPalettesEl = requireElement<HTMLElement>(".edit-panel__palettes");
const editPaletteRed = requireElement<HTMLElement>("#edit-palette-red");
const editPaletteBlack = requireElement<HTMLElement>("#edit-palette-black");
const editEraseBtn = requireElement<HTMLButtonElement>("#edit-erase");
const editClearBtn = requireElement<HTMLButtonElement>("#edit-clear");
const editInitialBtn = requireElement<HTMLButtonElement>("#edit-initial");
const editFlipBtn = requireElement<HTMLButtonElement>("#edit-flip");
const editSwapBtn = requireElement<HTMLButtonElement>("#edit-swap");
const boardFlipMenuItem = requireElement<HTMLElement>(
  '[data-action="flip-board"]',
);
const editFenInput = requireElement<HTMLInputElement>("#edit-fen");
const editLoadFenBtn = requireElement<HTMLButtonElement>("#edit-load-fen");
const editWarningEl = requireElement<HTMLElement>("#edit-warning");
const editNoticeEl = requireElement<HTMLElement>("#edit-notice");
const editRulesEl = requireElement<HTMLElement>("#edit-rules");
const editCancelBtn = requireElement<HTMLButtonElement>("#edit-cancel");
const editDoneBtn = requireElement<HTMLButtonElement>("#edit-done");
const editTurnButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-edit-turn]"),
);

const confirmDialog = requireElement<HTMLDialogElement>("#confirm-dialog");
const confirmMessageEl = requireElement<HTMLElement>("#confirm-message");
const newGameDialog = requireElement<HTMLDialogElement>("#new-game-dialog");
const newGameRulesEl = requireElement<HTMLElement>("#new-game-rules");
const newGameAiEl = requireElement<HTMLElement>("#new-game-ai");
const aiDialog = requireElement<HTMLDialogElement>("#ai-dialog");
const aiOptionsEl = requireElement<HTMLElement>("#ai-options");
const hintLevelEl = requireElement<HTMLElement>("#ai-hint");

// 规则编辑器：新一局对话框与编辑面板共用同一套渲染/读取逻辑
const newGameRules = createRulesEditor(newGameRulesEl);
const editRules = createRulesEditor(editRulesEl, applyEditRules);

// 人机设置：对战设置对话框即时生效，新的一局对话框在开始时读取
const aiSettingsEditor = createAiEditor(aiOptionsEl, applyAiConfig);
const newGameAi = createAiEditor(newGameAiEl);

// 提示等级：与双方 AI 等级相互独立，修改后立即生效
const hintLevelEditor = createHintLevelEditor(hintLevelEl, (level) => {
  state.hintLevel = level;
  cancelHint();
  render();
});

const SIDE_NAMES: Record<Side, string> = {
  red: "红方",
  black: "黑方",
};

const END_REASONS: Record<EndReason, string> = {
  capture: "擒王",
  checkmate: "将死",
  stalemate: "困毙",
  draw: "黑方欠行",
  insufficient: "子力不足",
};

const END_DETAILS: Record<EndReason, (loser: Side) => string> = {
  capture: (loser) => `${SIDE_NAMES[loser]}的将/帥被擒`,
  checkmate: (loser) => `${SIDE_NAMES[loser]}被将死，无子可解`,
  stalemate: (loser) => `${SIDE_NAMES[loser]}无子可动，判负（困毙）`,
  draw: () => "黑方无子可动（欠行），按自定义规则判和",
  insufficient: () => "双方子力不足，无法将杀或困毙，判和",
};

// 悬浮在送将点位上多久后显示攻击者
const HINT_DELAY = 1000;

// 行棋动画等级：0 = 无动画，1（最慢）～5（最快）的耗时（ms）。
// 同一等级下耗时固定，与棋子走的距离无关。
const MOVE_ANIMATION_DURATIONS = [0, 700, 520, 380, 270, 180] as const;
const MAX_MOVE_ANIMATION_LEVEL = MOVE_ANIMATION_DURATIONS.length - 1;
const DEFAULT_MOVE_ANIMATION_LEVEL = 3;
const MOVE_ANIMATION_STORAGE_KEY = "xiangqi.moveAnimation";

function readStoredAnimationLevel(): number {
  try {
    const raw = localStorage.getItem(MOVE_ANIMATION_STORAGE_KEY);
    if (!raw) return DEFAULT_MOVE_ANIMATION_LEVEL;
    const level = Number(raw);
    if (Number.isInteger(level) && level >= 0 && level <= MAX_MOVE_ANIMATION_LEVEL) {
      return level;
    }
    // 记录非法时清理旧值
    localStorage.removeItem(MOVE_ANIMATION_STORAGE_KEY);
  } catch {
    // localStorage 不可用时用默认等级
  }
  return DEFAULT_MOVE_ANIMATION_LEVEL;
}

function saveAnimationLevel(level: number): void {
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

function saveSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // 忽略存储失败
  }
}

const state: GameState = {
  grid: createGrid(createInitialPosition()),
  turn: "red",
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
  animationLevel: readStoredAnimationLevel(),
  soundEnabled: readStoredSoundEnabled(),
};

const edit: EditState = {
  active: false,
  brush: { kind: "piece", side: "red", type: "soldier" },
  snapshot: null,
};

let markersEl: HTMLElement;
let piecesEl: HTMLElement;
let fxEl: HTMLElement;
let dropEl: HTMLElement;
let hintTimer = 0;
let hintPendingKey: string | null = null;
// 是否翻转棋盘视角（显示 → 翻转棋盘），仅影响显示与点击映射
let boardFlipped = false;
// 正在播放的行棋动画（渲染时据此让移动的棋子从起点滑到落点）
let moveAnimation: MoveAnimationState | null = null;
// 将杀/欠行的锁死特效是否已播过（避免每次重绘重播）
let terminalEffectShown = false;
// 等待动画结束后再响的落子声
let moveSoundTimer = 0;
// 终局判定音效（将杀 / 和棋）
let endSoundTimer = 0;
let dragState: DragState | null = null;
// 拖曳结束后浏览器可能补发一次 click，需要忽略
let suppressNextClick = false;

// 编辑时右键弹出的「放置/擦除」菜单
let pieceMenuEl: HTMLElement | null = null;
let pieceMenuBackdropEl: HTMLElement | null = null;
let pieceMenuCell: Cell | null = null;

// 棋盘坐标转容器内的百分比位置。
function toPercentX(col: number): number {
  return ((PAD + col * CELL) / BOARD_WIDTH) * 100;
}

function toPercentY(row: number): number {
  return ((PAD + row * CELL) / BOARD_HEIGHT) * 100;
}

// 显示用的百分比位置：翻转视角时绕棋盘中心镜像
function displayX(col: number): number {
  const x = toPercentX(col);
  return boardFlipped ? 100 - x : x;
}

function displayY(row: number): number {
  const y = toPercentY(row);
  return boardFlipped ? 100 - y : y;
}

// 取消未播完的行棋动画（悔棋、重开、编辑等场景）
function cancelMoveAnimation(): void {
  moveAnimation = null;
  window.clearTimeout(moveSoundTimer);
  moveSoundTimer = 0;
  window.clearTimeout(endSoundTimer);
  endSoundTimer = 0;
}

// 行棋音效：等棋子落到终点再响（无动画时立即响）
function scheduleMoveSound(kind: "move" | "capture"): void {
  window.clearTimeout(moveSoundTimer);
  if (!state.soundEnabled) return;
  const delay = moveAnimationRemaining();
  moveSoundTimer = window.setTimeout(() => {
    moveSoundTimer = 0;
    if (state.soundEnabled) playSound(kind);
  }, delay);
}

// 终局音效：将杀（含困毙）与和棋各一种，紧跟在落子声之后
function scheduleEndSound(): void {
  const endReason = state.endReason;
  if (!endReason) return;
  window.clearTimeout(endSoundTimer);
  if (!state.soundEnabled) return;
  const kind =
    endReason === "draw" || endReason === "insufficient"
      ? "draw"
      : "checkmate";
  const delay = moveAnimationRemaining() + 200;
  endSoundTimer = window.setTimeout(() => {
    endSoundTimer = 0;
    if (state.soundEnabled) playSound(kind);
  }, delay);
}

// 还剩多少毫秒播完；没有动画时为 0
function moveAnimationRemaining(): number {
  if (!moveAnimation) return 0;
  const elapsed = performance.now() - moveAnimation.startedAt;
  return Math.max(0, moveAnimation.duration - elapsed);
}

// 记录一步棋的动画：起点按当前显示方向（含翻转）折算成像素偏移
function startMoveAnimation(piece: Piece, from: Cell, to: Cell): void {
  const duration = MOVE_ANIMATION_DURATIONS[state.animationLevel] ?? 0;
  if (duration <= 0) {
    cancelMoveAnimation();
    return;
  }
  const rect = boardEl.getBoundingClientRect();
  moveAnimation = {
    pieceId: piece.id,
    offsetX: ((displayX(from.col) - displayX(to.col)) / 100) * rect.width,
    offsetY: ((displayY(from.row) - displayY(to.row)) / 100) * rect.height,
    duration,
    startedAt: performance.now(),
  };
}

// 渲染棋子时若它正在移动，用 Web Animations 从起点滑到落点。
// 动画途中可能因 AI 开始思考等原因重绘，此时按剩余比例接着走，不从头播放。
function applyMoveAnimation(el: HTMLElement, piece: Piece): void {
  const anim = moveAnimation;
  if (!anim || anim.pieceId !== piece.id) return;

  const remaining = moveAnimationRemaining();
  if (remaining <= 0) {
    cancelMoveAnimation();
    return;
  }

  const ratio = remaining / anim.duration;
  el.classList.add("piece--moving");
  const animation = el.animate(
    [
      {
        transform: `translate(-50%, -50%) translate(${anim.offsetX * ratio}px, ${anim.offsetY * ratio}px)`,
      },
      { transform: "translate(-50%, -50%)" },
    ],
    { duration: remaining, easing: "ease-in-out", fill: "none" },
  );
  animation.addEventListener("finish", () => {
    el.classList.remove("piece--moving");
  });
}

function isSameCell(a: Cell | null, b: Cell | null): boolean {
  return a !== null && b !== null && a.col === b.col && a.row === b.row;
}

function createLayer(className: string): HTMLElement {
  const el = document.createElement("div");
  el.className = `board__layer ${className}`;
  return el;
}

function setupBoard(): void {
  boardEl.replaceChildren();

  const svgWrap = createLayer("board__layer--board");
  svgWrap.innerHTML = createBoardSvg();
  boardEl.append(svgWrap);

  markersEl = createLayer("board__layer--markers");
  boardEl.append(markersEl);

  piecesEl = createLayer("board__layer--pieces");
  boardEl.append(piecesEl);

  fxEl = createLayer("board__layer--fx");
  boardEl.append(fxEl);

  dropEl = createLayer("board__layer--drop");
  boardEl.append(dropEl);
}

function createPieceEl(piece: Piece): HTMLElement {
  const el = document.createElement("div");
  el.className = `piece piece--${piece.side}`;
  el.textContent = piece.label;
  el.dataset.pieceId = piece.id;
  el.dataset.side = piece.side;
  el.dataset.type = piece.type;
  el.style.left = `${displayX(piece.col)}%`;
  el.style.top = `${displayY(piece.row)}%`;
  el.title = `${piece.sideName}方${piece.label}`;

  if (isSameCell(state.selected, piece)) {
    el.classList.add("piece--selected");
  }
  const captureMove = state.moves.find(
    (move) => move.capture && isSameCell(move, piece),
  );
  if (captureMove) {
    el.classList.add(
      captureMove.legal ? "piece--capture" : "piece--capture-forbidden",
    );
  }
  // 将杀：败方将/帥用红叉锁死，替代普通照将的呼吸红圈
  const matedGeneral =
    piece.type === "general" &&
    state.endReason === "checkmate" &&
    state.winner !== null &&
    piece.side !== state.winner;
  // 欠行/困毙：败方将/帥罩上灰网（判和时用冷蓝灰）
  const stalematedGeneral =
    piece.type === "general" &&
    ((state.endReason === "stalemate" &&
      state.winner !== null &&
      piece.side !== state.winner) ||
      (state.endReason === "draw" && piece.side === state.turn));
  if (matedGeneral) {
    el.classList.add("piece--mated");
    // 只在首次渲染时播一次锁死动画，翻转/重绘保持静态
    if (terminalEffectShown) el.classList.add("piece--mated--static");
    else terminalEffectShown = true;
  } else if (stalematedGeneral) {
    el.classList.add("piece--stalemated");
    if (state.endReason === "draw") {
      el.classList.add("piece--stalemated--draw");
    }
    if (terminalEffectShown) el.classList.add("piece--stalemated--static");
    else terminalEffectShown = true;
  } else if (
    piece.type === "general" &&
    piece.side === state.turn &&
    state.check
  ) {
    el.classList.add("piece--check");
  }
  if (state.lastMove && isSameCell(state.lastMove.to, piece)) {
    el.classList.add("piece--last");
  }
  applyMoveAnimation(el, piece);
  return el;
}

function createMarkerEl(move: MoveHint): HTMLElement {
  const el = document.createElement("div");
  el.className = move.legal ? "marker" : "marker marker--forbidden";
  el.style.left = `${displayX(move.col)}%`;
  el.style.top = `${displayY(move.row)}%`;
  if (!move.legal) el.title = "此走法会导致自家被将军";
  return el;
}

function renderPieces(): void {
  const els: HTMLElement[] = [];
  for (const row of state.grid) {
    for (const piece of row) {
      if (piece) els.push(createPieceEl(piece));
    }
  }
  piecesEl.replaceChildren(...els);
}

function renderMarkers(): void {
  const els: HTMLElement[] = [];

  // 上一步的起点：标记刚走的子原来的位置
  const lastMove = state.lastMove;
  if (lastMove) {
    const origin = document.createElement("div");
    origin.className = "origin-mark";
    origin.style.left = `${displayX(lastMove.from.col)}%`;
    origin.style.top = `${displayY(lastMove.from.row)}%`;
    origin.title = "上一步的起点";
    els.push(origin);
  }

  els.push(
    ...state.moves
      .filter((move) => !move.capture)
      .map((move) => createMarkerEl(move)),
  );
  markersEl.replaceChildren(...els);
}

// 送将点位提示 + 「提示」推荐走法：共用特效层
function renderAttackers(): void {
  const els: HTMLElement[] = [];
  const hint = state.hint;
  if (hint) {
    for (const attacker of hint.attackers) {
      const el = document.createElement("div");
      el.className = hint.pinned
        ? "attacker-ring attacker-ring--pinned"
        : "attacker-ring";
      el.style.left = `${displayX(attacker.col)}%`;
      el.style.top = `${displayY(attacker.row)}%`;
      els.push(el);
    }
  }
  els.push(...createSuggestionEls());
  fxEl.replaceChildren(...els);
}

// 「提示」推荐走法：起点虚线圈、落点实线圈 + 记谱标签
function createSuggestionEls(): HTMLElement[] {
  const suggestion = state.suggestion;
  if (!suggestion) return [];

  const from = document.createElement("div");
  from.className = "hint-ring hint-ring--from";
  from.style.left = `${displayX(suggestion.from.col)}%`;
  from.style.top = `${displayY(suggestion.from.row)}%`;

  const to = document.createElement("div");
  to.className = "hint-ring hint-ring--to";
  to.style.left = `${displayX(suggestion.to.col)}%`;
  to.style.top = `${displayY(suggestion.to.row)}%`;

  const els: HTMLElement[] = [from, to];
  const piece = state.grid[suggestion.from.row][suggestion.from.col];
  if (piece) {
    const text = formatMove(
      state.grid,
      piece,
      suggestion.from,
      suggestion.to,
    )[state.notationStyle];
    const label = document.createElement("div");
    label.className = "hint-label";
    label.style.left = `${displayX(suggestion.to.col)}%`;
    label.style.top = `${displayY(suggestion.to.row)}%`;
    label.textContent = `提示 ${text}`;
    els.push(label);
  }
  return els;
}

// 点击送将点位后让被高亮的攻击者震动一下
function shakeAttackers(): void {
  if (!state.hint) return;

  for (const ring of fxEl.querySelectorAll(".attacker-ring")) {
    ring.classList.add("is-shaking");
  }
  for (const attacker of state.hint.attackers) {
    const el = piecesEl.querySelector<HTMLElement>(
      `[data-piece-id="${attacker.id}"]`,
    );
    if (el) el.classList.add("is-shaking");
  }
}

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
function renderMoves(): void {
  const history = state.history;
  const moves = formatHistory(history, state.grid);

  // 按行棋方落位：红方开新回合，黑方补到当前回合的右列
  const rounds: { red?: number; black?: number }[] = [];
  for (let i = 0; i < history.length; i += 1) {
    const last = rounds[rounds.length - 1];
    if (history[i].side === "red") {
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
        : createMoveEl(pick(round.red), "red", round.red === lastIndex),
    );
    row.append(
      createMoveEl(pick(round.black), "black", round.black === lastIndex),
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
function setupNotationStyles(): void {
  for (const style of NOTATION_STYLES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "moves__style";
    button.dataset.notation = style;
    button.textContent = NOTATION_STYLE_NAMES[style];
    button.addEventListener("click", () => setNotationStyle(style));
    movesStyleButtons.push(button);
  }
  movesStylesEl.replaceChildren(...movesStyleButtons);
}

// 同步记谱方式按钮的按下状态
function syncNotationButtons(): void {
  for (const button of movesStyleButtons) {
    const active = button.dataset.notation === state.notationStyle;
    button.setAttribute("aria-pressed", String(active));
  }
}

// 切换记谱方式：只影响显示，历史记录里不存文本
function setNotationStyle(style: NotationStyle): void {
  if (state.notationStyle === style) return;
  state.notationStyle = style;
  syncNotationButtons();
  // 整页重绘：提示标签按新记谱方式重新生成
  render();
}

function updateStatus(): void {
  if (edit.active) {
    statusEl.textContent = "编辑局面 · 左键放置/拖动，右键菜单";
    statusEl.dataset.turn = state.turn;
    statusEl.dataset.state = "edit";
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

  if (state.endReason === "draw" || state.endReason === "insufficient") {
    statusEl.textContent = `和棋 · ${END_REASONS[state.endReason]}`;
    statusEl.dataset.turn = "draw";
    statusEl.dataset.state = "over";
    return;
  }

  statusEl.textContent = state.check
    ? `${SIDE_NAMES[state.turn]}行棋 · 将军`
    : `${SIDE_NAMES[state.turn]}行棋`;
  statusEl.dataset.turn = state.turn;
  statusEl.dataset.state = state.check ? "check" : "playing";
}

// 对局是否已结束（分出胜负或和棋）
function isGameOver(): boolean {
  return state.endReason !== null;
}

// 终局说明：将杀、困毙、欠行判和等，直接展示在状态栏下方
function getResultDetail(): string | null {
  const { winner, endReason } = state;
  if (!endReason) return null;
  const loser: Side = winner ? otherSide(winner) : state.turn;
  return END_DETAILS[endReason](loser);
}

function syncResult(): void {
  const detail = edit.active ? null : getResultDetail();
  resultDetailEl.hidden = detail === null;
  resultDetailEl.textContent = detail ?? "";
}

// ---------- 页面图标 ----------

// 两张静态 SVG：红方行棋显示「帥」，黑方行棋显示「將」，这里只切换 href
const FAVICON_HREFS: Record<Side, string> = {
  red: `${import.meta.env.BASE_URL}favicon-red.svg`,
  black: `${import.meta.env.BASE_URL}favicon-black.svg`,
};

// 记住上次的图标，避免每帧重复写 href
let faviconSide: Side | null = null;

function syncFavicon(): void {
  const side = state.turn;
  if (side === faviconSide) return;
  faviconSide = side;
  faviconLink.href = FAVICON_HREFS[side];
}

function render(): void {
  renderPieces();
  renderMarkers();
  renderAttackers();
  renderMoves();
  updateStatus();
  syncFavicon();
  syncResult();
  updateControls();
  syncRulesPanel();
  syncSideLabels();
  syncEditPalettes();
  syncEditBrush();
  syncEditFlip();
  syncEditFen();
  syncEditRules();
  syncEditIssues();
}

// 棋盘左侧的「当前规则」面板：无自定义规则时显示「无」
function syncRulesPanel(): void {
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
function syncSideLabels(): void {
  setSideLabel(boardSideTopEl, boardFlipped ? "red" : "black");
  setSideLabel(boardSideBottomEl, boardFlipped ? "black" : "red");
}

// 棋盘上下标识：红黑位置随翻转对调，并同步该侧的人类/AI 切换
function setSideLabel(el: HTMLElement, side: Side): void {
  el.dataset.side = side;
  el.classList.toggle("board-side--red", side === "red");
  el.classList.toggle("board-side--black", side === "black");

  const nameEl = el.querySelector<HTMLElement>(".board-side__name");
  if (nameEl) nameEl.textContent = SIDE_NAMES[side];

  const modesEl = el.querySelector<HTMLElement>(".board-side__modes");
  if (modesEl) {
    modesEl.setAttribute("aria-label", `${SIDE_NAMES[side]}对战方式`);
    modesEl.hidden = edit.active;
  }

  const aiEnabled = state.ai[side].enabled;
  for (const button of el.querySelectorAll<HTMLButtonElement>(
    ".board-side__mode",
  )) {
    const isAi = button.dataset.aiMode === "ai";
    const active = isAi === aiEnabled;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
    button.title = isAi
      ? `${SIDE_NAMES[side]}由电脑走（等级 ${state.ai[side].level}）`
      : `${SIDE_NAMES[side]}由玩家走`;
  }
}

// 主界面直接切换某一方的人类 / AI
function setSideAi(side: Side, enabled: boolean): void {
  if (state.ai[side].enabled === enabled) return;
  const next: AiConfig = {
    red: { ...state.ai.red },
    black: { ...state.ai.black },
  };
  next[side].enabled = enabled;
  applyAiConfig(next);
}

// 棋盒（调色板）行顺序跟随棋盘朝向：标准视图黑方在上，翻转后红方在上
function syncEditPalettes(): void {
  editPalettesEl.classList.toggle("is-flipped", boardFlipped);
}

// 翻转棋盘视角：棋子与棋盘显示上下镜像，对局状态不变
function toggleBoardFlip(): boolean {
  boardFlipped = !boardFlipped;
  closePieceMenu();
  // 编辑器按钮与「显示 → 翻转棋盘」共用同一状态
  boardFlipMenuItem.setAttribute("aria-checked", String(boardFlipped));
  render();
  return boardFlipped;
}

// 编辑面板内回显当前规则
function syncEditRules(): void {
  if (edit.active) editRules.render(state.rules);
}

// 编辑面板内切换规则：立即生效，影响将/帥判定与提示
function applyEditRules(): void {
  if (!edit.active) return;
  state.rules = editRules.read();
  render();
}

// 按钮可用性：没有棋谱时不能悔棋；AI 思考或提示计算中禁用提示
function updateControls(): void {
  undoButton.hidden = edit.active;
  undoButton.disabled = edit.active || state.history.length === 0;

  hintButton.hidden = edit.active;
  hintButton.disabled =
    edit.active ||
    isGameOver() ||
    state.thinking !== null ||
    isAiSide(state.turn) ||
    hintPending !== null;
  hintButton.title = `提示：让 AI 推荐一步（等级 ${state.hintLevel}），不会落子`;
}

// 把鼠标位置换算成最近的交叉点，偏离太远则视为点空白。
function cellFromEvent(event: MouseEvent): Cell | null {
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

function clearHintTimer(): void {
  if (hintTimer) {
    window.clearTimeout(hintTimer);
    hintTimer = 0;
  }
  hintPendingKey = null;
}

function clearHint(): void {
  clearHintTimer();
  if (!state.hint) return;
  state.hint = null;
  render();
}

function moveKey(move: Cell): string {
  return `${move.col},${move.row}`;
}

// 计算走完这步后究竟有哪些棋子攻击我方将/帥
function showHint(move: MoveHint, pinned: boolean): void {
  const selected = state.selected;
  if (!selected) return;

  const { grid: after } = simulateMove(state.grid, selected, move);
  state.hint = {
    move: { col: move.col, row: move.row },
    attackers: findCheckers(after, state.turn, state.rules),
    pinned,
  };
  render();
  if (pinned) shakeAttackers();
}

// 悬浮在送将点位上超过 HINT_DELAY 才提示
function handleBoardHover(cell: Cell | null): void {
  const move = cell
    ? state.moves.find(
        (candidate) => candidate.col === cell.col && candidate.row === cell.row,
      )
    : undefined;

  if (!move || move.legal) {
    clearHintTimer();
    if (state.hint && !state.hint.pinned) clearHint();
    return;
  }

  if (state.hint && isSameCell(state.hint.move, move)) {
    clearHintTimer();
    return;
  }

  const key = moveKey(move);
  if (hintPendingKey === key) return;

  clearHintTimer();
  hintPendingKey = key;
  hintTimer = window.setTimeout(() => {
    hintTimer = 0;
    hintPendingKey = null;
    const current = state.moves.find(
      (candidate) => candidate.col === move.col && candidate.row === move.row,
    );
    if (!current || current.legal) return;
    showHint(current, false);
  }, HINT_DELAY);
}

function selectPiece(cell: Cell): void {
  if (state.thinking) return;
  const piece = state.grid[cell.row][cell.col];
  if (!piece) return;

  cancelHint();
  clearHintTimer();
  state.hint = null;
  state.suggestion = null;
  state.selected = { col: cell.col, row: cell.row };
  state.moves = getMoveHints(state.grid, piece, state.rules);
  render();
}

function clearSelection(): void {
  cancelHint();
  clearHintTimer();
  if (!state.selected && !state.hint && !state.suggestion) return;
  state.hint = null;
  state.selected = null;
  state.moves = [];
  state.suggestion = null;
  render();
}

// 走完一步后判断：是否将军、是否无路可走（将死 / 困毙判负，或自定义规则下和棋）
function evaluatePosition(): void {
  const result = getGameStatus(state.grid, state.turn, state.rules);
  state.check = result.status === "check" || result.status === "checkmate";

  if (result.status === "draw") {
    state.winner = null;
    state.endReason =
      result.reason === "insufficient" ? "insufficient" : "draw";
    return;
  }

  if (result.winner) {
    state.winner = result.winner;
    state.endReason = result.status;
    return;
  }

  // 局面仍可继续：清除可能残留的终局标记（供重新判定时使用）
  state.winner = null;
  state.endReason = null;
}

// ---------- 人机对战 ----------

// AI 思考前的短暂延迟，让「思考中」状态先渲染出来
const AI_THINK_DELAY = 160;

interface AiPending {
  id: number;
  side: Side;
  grid: Grid;
  rules: GameRules;
  level: number;
}

let aiWorker: Worker | null = null;
let aiWorkerFailed = false;
let aiInFlight = false;
let aiRequestId = 0;
let aiTimer = 0;
let aiPending: AiPending | null = null;

function isAiSide(side: Side): boolean {
  return state.ai[side].enabled;
}

// 懒创建 Worker；失败时返回 null，调用方退回主线程计算
function getAiWorker(): Worker | null {
  if (aiWorker) return aiWorker;
  if (aiWorkerFailed) return null;
  try {
    const worker = new Worker(new URL("./ai-worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent<AiResponse>) => {
      aiInFlight = false;
      hintInFlight = false;
      const pendingHint = hintPending;
      if (pendingHint && pendingHint.id === event.data.id) {
        hintPending = null;
        finishHint(pendingHint, event.data.move);
        return;
      }
      handleAiResult(event.data.id, event.data.move);
    });
    worker.addEventListener("error", () => {
      aiInFlight = false;
      hintInFlight = false;
      aiWorker = null;
      aiWorkerFailed = true;
      const hint = hintPending;
      if (hint) {
        hintPending = null;
        // Worker 不可用：改在主线程同步计算
        finishHint(
          hint,
          findBestMove(hint.grid, hint.side, hint.rules, hint.level),
        );
        return;
      }
      const pending = aiPending;
      if (!pending) return;
      handleAiResult(
        pending.id,
        findBestMove(pending.grid, pending.side, pending.rules, pending.level),
      );
    });
    aiWorker = worker;
    return worker;
  } catch {
    aiWorkerFailed = true;
    return null;
  }
}

// 取消进行中的思考（新局 / 悔棋 / 编辑 / 修改人机设置时）
function cancelAi(): void {
  if (aiTimer) {
    window.clearTimeout(aiTimer);
    aiTimer = 0;
  }
  aiRequestId += 1;
  aiPending = null;
  if (aiInFlight) {
    aiInFlight = false;
    aiWorker?.terminate();
    aiWorker = null;
    aiWorkerFailed = false;
  }
  state.thinking = null;
}

function startAiTurn(): void {
  const side = state.turn;
  cancelHint();
  state.thinking = side;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  clearHintTimer();

  const id = aiRequestId + 1;
  aiRequestId = id;
  aiPending = {
    id,
    side,
    // 思考期间局面不得变化，用快照交给引擎
    grid: cloneGrid(state.grid),
    rules: { ...state.rules },
    level: state.ai[side].level,
  };
  render();

  // 等对手的行棋动画播完再开始思考，避免动画被 AI 的落子打断
  aiTimer = window.setTimeout(
    () => launchAiSearch(id),
    AI_THINK_DELAY + moveAnimationRemaining(),
  );
}

function launchAiSearch(id: number): void {
  aiTimer = 0;
  const pending = aiPending;
  if (!pending || pending.id !== id) return;

  const worker = getAiWorker();
  if (worker) {
    aiInFlight = true;
    const request: AiRequest = {
      id,
      grid: pending.grid,
      side: pending.side,
      rules: pending.rules,
      level: pending.level,
    };
    worker.postMessage(request);
    return;
  }

  // 无 Worker：排到下一轮事件循环计算
  window.setTimeout(() => {
    const current = aiPending;
    if (!current || current.id !== id) return;
    handleAiResult(
      id,
      findBestMove(current.grid, current.side, current.rules, current.level),
    );
  }, 0);
}

function handleAiResult(id: number, move: AiMove | null): void {
  if (id !== aiRequestId) return;
  const pending = aiPending;
  aiPending = null;
  if (!pending) return;
  state.thinking = null;

  if (edit.active || isGameOver() || state.turn !== pending.side) {
    render();
    return;
  }

  if (!move) {
    // 无合法着法：交给终局判定（将死 / 困毙 / 欠行判和）
    evaluatePosition();
    render();
    return;
  }

  const piece = state.grid[move.from.row][move.from.col];
  if (!piece || piece.side !== pending.side) {
    render();
    return;
  }

  // 双保险：AI 着法必须是当前规则下的合法着法
  const legal = getLegalMoves(state.grid, piece, state.rules).some(
    (candidate) =>
      candidate.col === move.to.col && candidate.row === move.to.row,
  );
  if (!legal) {
    render();
    return;
  }

  makeMove(move.from, move.to);
}

// 轮到 AI 且对局仍在进行时开始思考
function maybeRunAi(): void {
  if (edit.active || isGameOver()) return;
  if (state.thinking) return;
  if (!isAiSide(state.turn)) return;
  startAiTurn();
}

// 应用人机设置（立即生效）
function applyAiConfig(config: AiConfig): void {
  cancelAi();
  cancelHint();
  state.ai = {
    red: { ...config.red },
    black: { ...config.black },
  };
  render();
  maybeRunAi();
}

// 行棋动画等级：显示 → 行棋动画（0 = 无动画，1～5 由慢到快）
function setMoveAnimation(level: number): void {
  if (!Number.isInteger(level) || level < 0 || level > MAX_MOVE_ANIMATION_LEVEL) {
    return;
  }
  state.animationLevel = level;
  saveAnimationLevel(level);
  syncMoveAnimationMenu();
}

// 同步菜单里动画等级的勾选状态
function syncMoveAnimationMenu(): void {
  const items = document.querySelectorAll<HTMLElement>(
    '[data-action="move-animation"]',
  );
  for (const item of items) {
    item.setAttribute(
      "aria-checked",
      String(Number(item.dataset.level) === state.animationLevel),
    );
  }
}

// 音效开关：显示 → 音效（默认开启）
function toggleSound(): boolean {
  state.soundEnabled = !state.soundEnabled;
  saveSoundEnabled(state.soundEnabled);
  syncSoundMenu();
  // 打开时试听一声，便于确认效果
  if (state.soundEnabled) playSound("move");
  return state.soundEnabled;
}

function syncSoundMenu(): void {
  const item = document.querySelector<HTMLElement>(
    '[data-action="toggle-sound"]',
  );
  item?.setAttribute("aria-checked", String(state.soundEnabled));
}

function openAiDialog(): void {
  aiSettingsEditor.render(state.ai);
  hintLevelEditor.render(state.hintLevel);
  aiDialog.returnValue = "";
  aiDialog.showModal();
}

// ---------- 提示：AI 推荐一步，但不落子 ----------

interface HintRequestState {
  id: number;
  side: Side;
  grid: Grid;
  rules: GameRules;
  level: number;
}

let hintRequestId = 0;
let hintInFlight = false;
let hintPending: HintRequestState | null = null;

// 取消尚未返回的提示（新局 / 悔棋 / 落子 / 编辑 / 修改难度时）
function cancelHint(): void {
  hintRequestId += 1;
  hintPending = null;
  if (hintInFlight) {
    hintInFlight = false;
    aiWorker?.terminate();
    aiWorker = null;
    aiWorkerFailed = false;
  }
}

function requestHint(): void {
  if (edit.active || isGameOver()) return;
  if (state.thinking || isAiSide(state.turn)) return;
  if (hintPending) return;

  const id = hintRequestId + 1;
  hintRequestId = id;
  hintPending = {
    id,
    side: state.turn,
    // 与 AI 走子使用同一套引擎，只是不把结果应用到棋盘
    grid: cloneGrid(state.grid),
    rules: { ...state.rules },
    level: state.hintLevel,
  };

  clearHintTimer();
  state.hint = null;
  state.suggestion = null;
  state.selected = null;
  state.moves = [];
  render();

  window.setTimeout(() => launchHintSearch(id), 0);
}

function launchHintSearch(id: number): void {
  const pending = hintPending;
  if (!pending || pending.id !== id) return;

  const worker = getAiWorker();
  if (worker) {
    hintInFlight = true;
    const request: AiRequest = {
      id,
      grid: pending.grid,
      side: pending.side,
      rules: pending.rules,
      level: pending.level,
    };
    worker.postMessage(request);
    return;
  }

  window.setTimeout(() => {
    const current = hintPending;
    if (!current || current.id !== id) return;
    finishHint(
      current,
      findBestMove(current.grid, current.side, current.rules, current.level),
    );
  }, 0);
}

function finishHint(pending: HintRequestState, move: AiMove | null): void {
  if (pending.id !== hintRequestId) return;
  hintPending = null;

  if (
    edit.active ||
    isGameOver() ||
    state.thinking ||
    state.turn !== pending.side
  ) {
    render();
    return;
  }

  if (!move) {
    render();
    return;
  }

  const piece = state.grid[move.from.row][move.from.col];
  if (!piece || piece.side !== pending.side) {
    render();
    return;
  }

  // 只高亮，不落子：选中起点并标出推荐目标
  state.suggestion = {
    from: { col: move.from.col, row: move.from.row },
    to: { col: move.to.col, row: move.to.row },
  };
  state.selected = { col: move.from.col, row: move.from.row };
  state.moves = getMoveHints(state.grid, piece, state.rules);
  state.hint = null;
  render();
}

function resetGame(
  rules: GameRules = state.rules,
  ai: AiConfig = state.ai,
): void {
  clearHintTimer();
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  terminalEffectShown = false;
  deactivateEdit();
  Object.assign(state, {
    grid: createGrid(createInitialPosition()),
    turn: "red",
    selected: null,
    moves: [],
    lastMove: null,
    check: false,
    winner: null,
    endReason: null,
    hint: null,
    history: [],
    rules: { ...rules },
    // 记谱方式是界面偏好，重新开局时保留
    notationStyle: state.notationStyle,
    // 人机设置同样在重新开局时保留（可在新一局对话框中修改）
    ai: { red: { ...ai.red }, black: { ...ai.black } },
    thinking: null,
    // 提示等级是界面偏好，也保留
    hintLevel: state.hintLevel,
    suggestion: null,
    // 行棋动画等级同样是界面偏好
    animationLevel: state.animationLevel,
    // 音效开关同样是界面偏好
    soundEnabled: state.soundEnabled,
  } satisfies GameState);
  render();
  maybeRunAi();
}

// 新的一局：先弹出规则对话框，确认后再重置对局
function openNewGameDialog(): void {
  newGameRules.render(state.rules);
  newGameAi.render(state.ai);
  newGameDialog.returnValue = "";
  newGameDialog.showModal();
}

type FenMode = "export" | "import";

let fenMode: FenMode = "export";
let fenButtonTimer = 0;

function openFenDialog(mode: FenMode): void {
  fenMode = mode;
  const exporting = mode === "export";

  fenTitleEl.textContent = exporting ? "导出 FEN" : "从 FEN 输入";
  fenHintEl.textContent = exporting
    ? "当前局面的 FEN，可复制保存或分享。"
    : "粘贴 FEN 后点击「导入」，载入当前编辑局面（不做合法性校验）。";
  fenTextEl.readOnly = exporting;
  fenTextEl.value = exporting ? toFen(state.grid, state.turn) : "";
  fenErrorEl.hidden = true;
  fenErrorEl.textContent = "";
  fenConfirmBtn.textContent = exporting ? "复制" : "导入";

  fenDialog.showModal();
  fenTextEl.focus();
  if (exporting) fenTextEl.select();
}

// ---------- 编辑棋局 ----------

const EDIT_TYPES: PieceType[] = [
  "general",
  "advisor",
  "elephant",
  "horse",
  "chariot",
  "cannon",
  "soldier",
];

const paletteButtons: { el: HTMLButtonElement; brush: EditBrush }[] = [];
let editPieceSeq = 0;

function isSameBrush(a: EditBrush, b: EditBrush): boolean {
  if (a.kind === "erase" || b.kind === "erase") return a.kind === b.kind;
  return a.side === b.side && a.type === b.type;
}

// 刷新画笔、橡皮擦与走子方按钮的选中态
function syncEditBrush(): void {
  for (const { el, brush } of paletteButtons) {
    const active = edit.active && isSameBrush(edit.brush, brush);
    el.classList.toggle("is-active", active);
    el.setAttribute("aria-pressed", String(active));
  }

  const erasing = edit.active && edit.brush.kind === "erase";
  editEraseBtn.classList.toggle("is-active", erasing);
  editEraseBtn.setAttribute("aria-pressed", String(erasing));

  for (const option of editTurnButtons) {
    const active = edit.active && option.dataset.editTurn === state.turn;
    option.classList.toggle("is-active", active);
    option.setAttribute("aria-pressed", String(active));
  }
}

// 编辑器的「翻转」按钮是视角开关，与当前翻转状态同步
function syncEditFlip(): void {
  editFlipBtn.classList.toggle("is-active", boardFlipped);
  editFlipBtn.setAttribute("aria-pressed", String(boardFlipped));
}

// 在编辑面板内实时回显当前局面的 FEN
function syncEditFen(): void {
  editFenInput.value = edit.active ? toFen(state.grid, state.turn) : "";
}

// 编辑局面的合法性提示：将/帥数量与「先行方不能照将对方」
function getEditIssues(): string[] {
  const issues: string[] = [];

  let redGenerals = 0;
  let blackGenerals = 0;
  for (const row of state.grid) {
    for (const piece of row) {
      if (piece?.type !== "general") continue;
      if (piece.side === "red") redGenerals += 1;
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

const SOFT_LIMITS: { type: PieceType; limit: number }[] = [
  { type: "advisor", limit: 2 },
  { type: "elephant", limit: 2 },
  { type: "horse", limit: 2 },
  { type: "chariot", limit: 2 },
  { type: "cannon", limit: 2 },
  { type: "soldier", limit: 5 },
];

type Point = readonly [row: number, col: number];

// 仕/士可站立的 5 个九宫交叉点
const ADVISOR_POINTS: Record<Side, readonly Point[]> = {
  red: [[7, 3], [7, 5], [8, 4], [9, 3], [9, 5]],
  black: [[0, 3], [0, 5], [1, 4], [2, 3], [2, 5]],
};

function isOnPoint(points: readonly Point[], row: number, col: number): boolean {
  return points.some(([r, c]) => r === row && c === col);
}

// 将/帥只能在己方九宫内（红 row 7-9，黑 row 0-2；列 3-5）
function isInPalace(side: Side, row: number, col: number): boolean {
  if (col < 3 || col > 5) return false;
  return side === "red" ? row >= 7 : row <= 2;
}

// 兵/卒在己方半场只能位于奇数列（第 1/3/5/7/9 列，对应 0 基偶数列）
function isSoldierFile(col: number): boolean {
  return col % 2 === 0;
}

function getSoftIssues(): string[] {
  const issues: string[] = [];
  const counts: Record<Side, Partial<Record<PieceType, number>>> = {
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
      if (!piece) continue;
      const { side, type } = piece;
      counts[side][type] = (counts[side][type] ?? 0) + 1;

      switch (type) {
        case "general":
          if (!isInPalace(side, row, col)) misplacedGeneral[side] = true;
          break;
        case "advisor":
          if (!isOnPoint(ADVISOR_POINTS[side], row, col)) {
            misplacedAdvisor[side] = true;
          }
          break;
        case "elephant":
          if (!isStandardElephantPoint(side, row, col)) {
            misplacedElephant[side] = true;
          }
          break;
        case "soldier": {
          // 红方己方半场为 row 5-9，黑方为 row 0-4
          const inOwnHalf = side === "red" ? row >= 5 : row <= 4;
          if (!inOwnHalf) break;
          // 靠近底线的三行：红 row 7-9，黑 row 0-2（兵/卒不可能后退到这里）
          if (side === "red" ? row >= 7 : row <= 2) {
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

  for (const side of ["red", "black"] as const) {
    for (const { type, limit } of SOFT_LIMITS) {
      const count = counts[side][type] ?? 0;
      if (count <= limit) continue;
      const { label } = createPiece(side, type, 0, 0, "soft");
      issues.push(`${SIDE_NAMES[side]}${label}超过 ${limit} 个`);
    }

    const advisorLabel = createPiece(side, "advisor", 0, 0, "soft").label;
    const elephantLabel = createPiece(side, "elephant", 0, 0, "soft").label;
    const soldierLabel = createPiece(side, "soldier", 0, 0, "soft").label;
    const generalLabel = createPiece(side, "general", 0, 0, "soft").label;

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

// 刷新编辑校验提示，并据此启用/禁用「完成」
function syncEditIssues(): void {
  if (!edit.active) {
    editDoneBtn.disabled = false;
    editWarningEl.hidden = true;
    editWarningEl.textContent = "";
    editNoticeEl.hidden = true;
    editNoticeEl.textContent = "";
    return;
  }

  const issues = getEditIssues();
  editDoneBtn.disabled = issues.length > 0;
  editWarningEl.hidden = issues.length === 0;
  editWarningEl.textContent = issues.join("；");

  // soft 检查：仅提示为非标局面，不禁用「完成」
  const softIssues = getSoftIssues();
  editNoticeEl.hidden = softIssues.length === 0;
  editNoticeEl.textContent =
    softIssues.length > 0 ? `非标局面：${softIssues.join("；")}` : "";
}

// 通用确认框：返回用户是否点击了「确定」
function confirmAction(message: string): Promise<boolean> {
  confirmMessageEl.textContent = message;
  confirmDialog.returnValue = "";
  confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmDialog.addEventListener(
      "close",
      () => resolve(confirmDialog.returnValue === "confirm"),
      { once: true },
    );
  });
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
function needsConfirmBeforeReset(): boolean {
  return countPieces(state.grid) >= 6 && countDiffFromInitial(state.grid) >= 4;
}

// 关页面前保护：与编辑器「清空/恢复初始」同一判定——
// 当前局面与初始（开局）或清空局面差异较大时，请浏览器弹出确认
function setupUnloadGuard(): void {
  window.addEventListener("beforeunload", (event) => {
    if (!needsConfirmBeforeReset()) return;
    event.preventDefault();
    // 旧版浏览器需写入 returnValue 才会弹出确认
    event.returnValue = "";
  });
}

function cloneGrid(grid: Grid): Grid {
  return grid.map((row) => row.map((piece) => (piece ? { ...piece } : null)));
}

// 在交叉点放置/擦除棋子，不做任何合法性校验
function editCell(cell: Cell, forceErase = false): void {
  if (!edit.active) return;
  const brush = edit.brush;
  if (forceErase || brush.kind === "erase") {
    state.grid[cell.row][cell.col] = null;
  } else {
    state.grid[cell.row][cell.col] = createPiece(
      brush.side,
      brush.type,
      cell.col,
      cell.row,
      `edit-${++editPieceSeq}`,
    );
  }
  render();
}

// 在交叉点放置指定棋子（右键菜单 / 棋盒拖放共用），不做合法性校验
function placeEditPiece(cell: Cell, side: Side, type: PieceType): void {
  state.grid[cell.row][cell.col] = createPiece(
    side,
    type,
    cell.col,
    cell.row,
    `edit-${++editPieceSeq}`,
  );
  render();
}

function setupEditPanel(): void {
  const palettes: Record<Side, HTMLElement> = {
    red: editPaletteRed,
    black: editPaletteBlack,
  };

  for (const side of ["red", "black"] as const) {
    for (const type of EDIT_TYPES) {
      const { label } = createPiece(side, type, 0, 0, "palette");
      const button = document.createElement("button");
      button.type = "button";
      button.className = `edit-piece edit-piece--${side}`;
      button.textContent = label;
      button.title = `${SIDE_NAMES[side]}${label}（可拖到棋盘）`;
      button.dataset.side = side;
      button.dataset.type = type;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        edit.brush = { kind: "piece", side, type };
        syncEditBrush();
      });
      palettes[side].append(button);
      paletteButtons.push({ el: button, brush: { kind: "piece", side, type } });
    }
  }

  editEraseBtn.addEventListener("click", () => {
    edit.brush = { kind: "erase" };
    syncEditBrush();
  });

  editClearBtn.addEventListener("click", () => {
    void clearBoard();
  });

  editInitialBtn.addEventListener("click", () => {
    void resetToInitial();
  });

  editFlipBtn.addEventListener("click", () => {
    toggleBoardFlip();
  });
  editSwapBtn.addEventListener("click", swapSides);

  editLoadFenBtn.addEventListener("click", () => openFenDialog("import"));
  editFenInput.addEventListener("focus", () => editFenInput.select());

  for (const option of editTurnButtons) {
    option.addEventListener("click", () => {
      if (!edit.active) return;
      const side = option.dataset.editTurn;
      if (side !== "red" && side !== "black") return;
      state.turn = side;
      render();
    });
  }

  editCancelBtn.addEventListener("click", () => exitEditMode(false));
  editDoneBtn.addEventListener("click", () => exitEditMode(true));
}

// 右键菜单：在该交叉点放置任意红/黑棋子，或擦除
function setupPieceMenu(): void {
  const backdrop = document.createElement("div");
  backdrop.className = "piece-menu-backdrop";
  backdrop.hidden = true;
  backdrop.addEventListener("click", closePieceMenu);
  backdrop.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    closePieceMenu();
  });
  document.body.append(backdrop);
  pieceMenuBackdropEl = backdrop;

  const menu = document.createElement("div");
  menu.className = "piece-menu";
  menu.id = "piece-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "在该点放置棋子或擦除");
  menu.hidden = true;
  menu.addEventListener("contextmenu", (event) => event.preventDefault());

  // 黑方在上、红方在下，与棋盘/棋盒顺序一致（翻转时由 CSS 反转）
  for (const side of ["black", "red"] as const) {
    const row = document.createElement("div");
    row.className = `piece-menu__row piece-menu__row--${side}`;
    for (const type of EDIT_TYPES) {
      const { label } = createPiece(side, type, 0, 0, "menu");
      const button = document.createElement("button");
      button.type = "button";
      button.className = `edit-piece edit-piece--${side}`;
      button.textContent = label;
      button.title = `${SIDE_NAMES[side]}${label}`;
      button.addEventListener("click", () => {
        if (!pieceMenuCell) return;
        placeEditPiece(pieceMenuCell, side, type);
        closePieceMenu();
      });
      row.append(button);
    }
    menu.append(row);
  }

  const erase = document.createElement("button");
  erase.type = "button";
  erase.className = "piece-menu__erase";
  erase.textContent = "擦除该点";
  erase.addEventListener("click", () => {
    if (!pieceMenuCell) return;
    state.grid[pieceMenuCell.row][pieceMenuCell.col] = null;
    closePieceMenu();
    render();
  });
  menu.append(erase);

  document.body.append(menu);
  pieceMenuEl = menu;

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !pieceMenuEl || pieceMenuEl.hidden) return;
    event.preventDefault();
    closePieceMenu();
  });
  window.addEventListener("resize", closePieceMenu);
  window.addEventListener("scroll", closePieceMenu, true);
}

// 在鼠标位置打开菜单，并限制在视口内
function openPieceMenu(cell: Cell, clientX: number, clientY: number): void {
  if (!pieceMenuEl || !pieceMenuBackdropEl) return;
  pieceMenuCell = cell;
  pieceMenuEl.classList.toggle("is-flipped", boardFlipped);
  pieceMenuBackdropEl.hidden = false;
  pieceMenuEl.hidden = false;

  const rect = pieceMenuEl.getBoundingClientRect();
  const margin = 8;
  const x = Math.max(
    margin,
    Math.min(clientX, window.innerWidth - rect.width - margin),
  );
  const y = Math.max(
    margin,
    Math.min(clientY, window.innerHeight - rect.height - margin),
  );
  pieceMenuEl.style.left = `${x}px`;
  pieceMenuEl.style.top = `${y}px`;
  pieceMenuEl.querySelector<HTMLElement>("button")?.focus();
}

function closePieceMenu(): void {
  pieceMenuCell = null;
  if (pieceMenuEl) pieceMenuEl.hidden = true;
  if (pieceMenuBackdropEl) pieceMenuBackdropEl.hidden = true;
  const active = document.activeElement;
  if (active instanceof HTMLElement && pieceMenuEl?.contains(active)) {
    active.blur();
  }
}

// 进入编辑模式：记录快照，清除行棋相关状态
function startEdit(): void {
  if (edit.active) return;
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  terminalEffectShown = false;
  clearHintTimer();
  edit.snapshot = {
    grid: cloneGrid(state.grid),
    turn: state.turn,
    history: state.history.map((record) => ({
      ...record,
      from: { ...record.from },
      to: { ...record.to },
    })),
    lastMove: state.lastMove
      ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } }
      : null,
    check: state.check,
    winner: state.winner,
    endReason: state.endReason,
    rules: { ...state.rules },
  };

  edit.active = true;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  state.lastMove = null;
  state.check = false;
  state.winner = null;
  state.endReason = null;

  gameEl.classList.add("is-editing");
  editPanel.hidden = false;
  updateEditLayout();
  render();
}

// 页面够宽时把编辑面板放到棋盘左侧，太窄（页面瘦长）时仍放在下方
function updateEditLayout(): void {
  // 窄屏下主区域已改为上下堆叠，编辑面板保持在棋盘下方
  const stacked = getComputedStyle(gameMainEl).flexDirection === "column";
  if (!edit.active || stacked) {
    gameEl.classList.remove("is-edit-left");
    return;
  }

  const gameStyle = getComputedStyle(gameEl);
  const editWidth = parseFloat(gameStyle.getPropertyValue("--edit-w")) || 268;
  const movesWidth = parseFloat(gameStyle.getPropertyValue("--moves-w")) || 232;
  const horizontalPadding =
    parseFloat(gameStyle.paddingLeft) + parseFloat(gameStyle.paddingRight);
  const mainGap = parseFloat(getComputedStyle(gameMainEl).columnGap) || 0;
  const columnGap = parseFloat(getComputedStyle(boardColEl).columnGap) || 0;

  // 左侧编辑栏 + 棋盘 + 棋谱面板 + 各列间距 + 页面左右内边距
  const needed =
    editWidth +
    columnGap +
    boardEl.getBoundingClientRect().width +
    mainGap +
    movesWidth +
    horizontalPadding;

  gameEl.classList.toggle(
    "is-edit-left",
    needed <= document.documentElement.clientWidth,
  );
}

// 仅关闭编辑界面，不处理局面（供直接覆盖局面的场景使用）
function deactivateEdit(): void {
  if (!edit.active) return;
  closePieceMenu();
  edit.active = false;
  edit.snapshot = null;
  editPanel.hidden = true;
  gameEl.classList.remove("is-editing");
  gameEl.classList.remove("is-edit-left");
}

// 结束编辑：save=true 保留摆好的局面并清空棋谱，否则恢复到编辑前
function exitEditMode(save: boolean): void {
  if (!edit.active) return;
  // 局面不满足限制时不允许完成（与按钮禁用双重保险）
  if (save && getEditIssues().length > 0) return;
  const snapshot = edit.snapshot;
  // 摆好的局面可能本身就是将杀/欠行，需要重新播特效
  terminalEffectShown = false;
  deactivateEdit();

  if (save) {
    state.history = [];
    state.lastMove = null;
    state.selected = null;
    state.moves = [];
    state.hint = null;
    state.winner = null;
    state.endReason = null;
    state.check = isInCheck(state.grid, state.turn, state.rules);
    // 摆好的局面若先行方已被将死（或欠行判负/判和），立即按终局处理
    evaluatePosition();
  } else if (snapshot) {
    state.grid = snapshot.grid;
    state.turn = snapshot.turn;
    state.history = snapshot.history;
    state.lastMove = snapshot.lastMove;
    state.check = snapshot.check;
    state.winner = snapshot.winner;
    state.endReason = snapshot.endReason;
    state.rules = snapshot.rules;
    state.selected = null;
    state.moves = [];
    state.hint = null;
  }

  render();
  maybeRunAi();
}

// 清空棋盘：保留双方将/帥在原位
async function clearBoard(): Promise<void> {
  if (!edit.active) return;
  if (needsConfirmBeforeReset()) {
    const ok = await confirmAction(
      "当前局面与初始局面差异较大，确定清空棋盘吗？清空后将只保留双方将/帥。",
    );
    if (!ok) return;
  }

  for (const row of state.grid) row.fill(null);
  const centerCol = 4;
  state.grid[0][centerCol] = createPiece(
    "black",
    "general",
    centerCol,
    0,
    `edit-${++editPieceSeq}`,
  );
  state.grid[ROWS - 1][centerCol] = createPiece(
    "red",
    "general",
    centerCol,
    ROWS - 1,
    `edit-${++editPieceSeq}`,
  );
  render();
}

// 在编辑中恢复初始局面
async function resetToInitial(): Promise<void> {
  if (!edit.active) return;
  if (needsConfirmBeforeReset()) {
    const ok = await confirmAction(
      "当前局面与初始局面差异较大，确定恢复初始局面吗？",
    );
    if (!ok) return;
  }

  state.grid = createGrid(createInitialPosition());
  render();
}

// 交换：红黑双方互换——棋子换成对方同兵种，同时以棋盘中心旋转 180°，
// 让双方仍各自位于自己的半场/九宫，避免产生非标局面。
function swapSides(): void {
  if (!edit.active) return;
  clearHintTimer();
  cancelMoveAnimation();

  const next: Grid = state.grid.map((row) => row.map(() => null));
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const piece = state.grid[row][col];
      if (!piece) continue;
      const targetRow = ROWS - 1 - row;
      const targetCol = COLS - 1 - col;
      next[targetRow][targetCol] = createPiece(
        otherSide(piece.side),
        piece.type,
        targetCol,
        targetRow,
        piece.id,
      );
    }
  }

  state.grid = next;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  render();
}

// 编辑模式下载入的 FEN：替换编辑中的局面，仍留在编辑状态
function loadIntoEdit(grid: Grid, turn: Side): void {
  if (!edit.active) return;
  clearHintTimer();
  cancelMoveAnimation();
  state.grid = grid;
  state.turn = turn;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  state.lastMove = null;
  state.check = false;
  render();
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    fenTextEl.select();
    return document.execCommand("copy");
  }
}

function handleFenConfirm(): void {
  if (fenMode === "export") {
    void copyText(fenTextEl.value).then((ok) => {
      fenConfirmBtn.textContent = ok ? "已复制" : "复制失败";
      window.clearTimeout(fenButtonTimer);
      fenButtonTimer = window.setTimeout(() => {
        fenConfirmBtn.textContent = "复制";
      }, 1200);
    });
    return;
  }

  const result = parseFen(fenTextEl.value);
  if (!result.ok) {
    fenErrorEl.textContent = result.error;
    fenErrorEl.hidden = false;
    return;
  }

  if (!edit.active) return;

  loadIntoEdit(result.grid, result.turn);
  fenDialog.close("imported");
}

function makeMove(from: Cell, to: Cell): void {
  const piece = state.grid[from.row][from.col];
  if (!piece) return;

  cancelHint();
  // 新的一步：允许将杀/欠行特效重新播放
  terminalEffectShown = false;

  const captured = state.grid[to.row][to.col];
  state.history.push({
    side: piece.side,
    type: piece.type,
    from: { col: from.col, row: from.row },
    to: { col: to.col, row: to.row },
    captured,
  });

  state.grid[from.row][from.col] = null;
  piece.col = to.col;
  piece.row = to.row;
  state.grid[to.row][to.col] = piece;
  // 行棋动画（无动画等级下直接取消）与落子音效
  startMoveAnimation(piece, from, to);
  scheduleMoveSound(captured ? "capture" : "move");

  state.lastMove = { from, to };
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  clearHintTimer();
  state.turn = otherSide(state.turn);

  if (captured && captured.type === "general") {
    // 正常对局中不会出现，作为兜底
    state.winner = piece.side;
    state.endReason = "capture";
  } else {
    evaluatePosition();
  }
  scheduleEndSound();

  render();
  maybeRunAi();
}

// 回退一步棋；没有可悔的棋时返回 false
function undoLastPly(): boolean {
  const record = state.history.pop();
  if (!record) return false;

  const piece = state.grid[record.to.row][record.to.col];
  if (piece) {
    state.grid[record.to.row][record.to.col] = record.captured;
    piece.col = record.from.col;
    piece.row = record.from.row;
    state.grid[record.from.row][record.from.col] = piece;
  }

  state.turn = record.side;
  state.winner = null;
  state.endReason = null;
  return true;
}

// 悔棋：回退最近一步；人机对局时一直退到人类行棋方，
// 避免退一步后 AI 立刻把棋走回去。
function undoMove(): void {
  if (edit.active) return;
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  terminalEffectShown = false;
  if (!undoLastPly()) return;

  const anyHuman = !isAiSide("red") || !isAiSide("black");
  while (anyHuman && state.history.length > 0 && isAiSide(state.turn)) {
    undoLastPly();
  }

  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  clearHintTimer();

  const previous = state.history[state.history.length - 1];
  state.lastMove = previous
    ? { from: { ...previous.from }, to: { ...previous.to } }
    : null;

  state.check = isInCheck(state.grid, state.turn, state.rules);
  render();
  maybeRunAi();
}

function handleBoardClick(event: MouseEvent): void {
  // 拖曳结束后的合成 click 不作为落子/放置处理
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }

  const cell = cellFromEvent(event);

  if (edit.active) {
    if (cell) editCell(cell);
    return;
  }

  // AI 思考中不接受棋盘操作
  if (state.thinking) return;
  if (isGameOver()) return;
  if (!cell) {
    clearSelection();
    return;
  }

  const move = state.moves.find(
    (candidate) => candidate.col === cell.col && candidate.row === cell.row,
  );
  if (move) {
    if (move.legal) {
      const selected = state.selected;
      if (selected) makeMove(selected, cell);
    } else {
      // 送将走法不执行，但点击可固定高亮攻击者并让其震动
      showHint(move, true);
    }
    return;
  }

  const piece = state.grid[cell.row][cell.col];
  if (piece && piece.side === state.turn) {
    selectPiece(cell);
    return;
  }

  clearSelection();
}

function handleBoardMove(event: MouseEvent): void {
  // 拖曳中不更新悬停光标与提示
  if (dragState?.active) return;

  if (edit.active) {
    boardEl.style.cursor = "crosshair";
    return;
  }

  let cursor = "default";
  const cell = isGameOver() || state.thinking ? null : cellFromEvent(event);
  if (cell) {
    const move = state.moves.find(
      (candidate) => candidate.col === cell.col && candidate.row === cell.row,
    );
    if (move) {
      cursor = move.legal ? "pointer" : "not-allowed";
    } else {
      const piece = state.grid[cell.row][cell.col];
      if (piece && piece.side === state.turn) cursor = "pointer";
    }
  }
  boardEl.style.cursor = cursor;

  if (!isGameOver() && !state.thinking) handleBoardHover(cell);
}

function handleBoardLeave(): void {
  clearHintTimer();
  if (state.hint && !state.hint.pinned) clearHint();
}

// ---------- 拖曳 ----------

// 棋盘上的棋子：编辑时可拖任意子，对局中只能拖行棋方的子
function handleBoardPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || dragState) return;

  const cell = cellFromEvent(event);
  if (!cell) return;
  const piece = state.grid[cell.row][cell.col];
  if (!piece) return;

  if (!edit.active) {
    if (isGameOver() || state.thinking || piece.side !== state.turn) return;
  }

  const pieceEl = piecesEl.querySelector<HTMLElement>(
    `[data-piece-id="${piece.id}"]`,
  );
  startPendingDrag(
    event,
    {
      kind: "piece",
      pieceId: piece.id,
      from: cell,
      side: piece.side,
      type: piece.type,
      label: piece.label,
    },
    pieceEl,
  );
}

// 棋盒里的棋子：拖到棋盘上放置
function handlePalettePointerDown(event: PointerEvent): void {
  if (!edit.active || event.button !== 0 || dragState) return;

  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLElement>(".edit-piece");
  if (!button) return;

  const { side, type } = button.dataset;
  if (side !== "red" && side !== "black") return;
  if (!type) return;

  startPendingDrag(
    event,
    { kind: "palette", side, type: type as PieceType, label: button.textContent ?? "" },
    button,
  );
}

function startPendingDrag(
  event: PointerEvent,
  source: DragSource,
  sourceEl: HTMLElement | null,
): void {
  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    source,
    sourceEl,
    sourceSize: sourceEl?.getBoundingClientRect().width ?? 0,
    active: false,
    ghost: null,
  };
}

function handlePointerMove(event: PointerEvent): void {
  const drag = dragState;
  if (!drag || event.pointerId !== drag.pointerId) return;

  if (!drag.active) {
    const distance = Math.hypot(
      event.clientX - drag.startX,
      event.clientY - drag.startY,
    );
    if (distance < DRAG_THRESHOLD) return;
    beginDrag(drag, event);
  }

  moveGhost(drag, event.clientX, event.clientY);
  updateDropIndicator(cellFromEvent(event));
}

function beginDrag(drag: DragState, event: PointerEvent): void {
  drag.active = true;
  clearHintTimer();

  // 对局中拖动自己的子：先选中，显示可走点位
  if (drag.source.kind === "piece" && !edit.active) {
    selectPiece(drag.source.from);
  }

  // 重新查询元素（上面可能刚重绘过棋子）
  const sourceEl =
    drag.source.kind === "piece"
      ? piecesEl.querySelector<HTMLElement>(
          `[data-piece-id="${drag.source.pieceId}"]`,
        )
      : drag.sourceEl;
  drag.sourceEl = sourceEl;
  sourceEl?.classList.add("is-drag-source");

  const size =
    sourceEl?.getBoundingClientRect().width || drag.sourceSize || 48;
  const scale =
    parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--piece-font-scale",
      ),
    ) || 0.58;

  const ghost = document.createElement("div");
  ghost.className = `piece piece--${drag.source.side} drag-ghost`;
  ghost.textContent = drag.source.label;
  ghost.style.width = `${size}px`;
  ghost.style.height = `${size}px`;
  ghost.style.fontSize = `${size * scale}px`;
  document.body.append(ghost);
  drag.ghost = ghost;
  gameEl.classList.add("is-dragging");
  boardEl.style.cursor = "grabbing";

  moveGhost(drag, event.clientX, event.clientY);
}

function moveGhost(drag: DragState, x: number, y: number): void {
  if (!drag.ghost) return;
  drag.ghost.style.left = `${x}px`;
  drag.ghost.style.top = `${y}px`;
}

// 目标交叉点的落点框：对局中区分合法/送将/无效
function updateDropIndicator(cell: Cell | null): void {
  dropEl.replaceChildren();
  const drag = dragState;
  if (!drag || !drag.active || !cell) return;

  const el = document.createElement("div");
  el.className = "drop-cell";
  if (!edit.active) {
    const move = state.moves.find(
      (candidate) => candidate.col === cell.col && candidate.row === cell.row,
    );
    if (!move) el.classList.add("drop-cell--muted");
    else if (!move.legal) el.classList.add("drop-cell--forbidden");
  }
  el.style.left = `${displayX(cell.col)}%`;
  el.style.top = `${displayY(cell.row)}%`;
  dropEl.append(el);
}

function handlePointerEnd(event: PointerEvent): void {
  const drag = dragState;
  if (!drag || event.pointerId !== drag.pointerId) return;
  dragState = null;

  if (!drag.active) return; // 只是单击，交给 click 处理

  const cell = cellFromEvent(event);
  const cancelled = event.type === "pointercancel";

  drag.ghost?.remove();
  dropEl.replaceChildren();
  gameEl.classList.remove("is-dragging");
  boardEl.style.cursor = edit.active ? "crosshair" : "default";
  if (drag.source.kind === "piece") {
    piecesEl
      .querySelector<HTMLElement>(`[data-piece-id="${drag.source.pieceId}"]`)
      ?.classList.remove("is-drag-source");
  } else {
    drag.sourceEl?.classList.remove("is-drag-source");
  }

  // 忽略拖曳后补发的 click
  suppressNextClick = true;
  window.setTimeout(() => {
    suppressNextClick = false;
  }, 300);

  if (cancelled) return;

  if (edit.active) {
    finishEditDrop(drag, cell);
    return;
  }

  if (drag.source.kind !== "piece" || !cell) return;
  const move = state.moves.find(
    (candidate) => candidate.col === cell.col && candidate.row === cell.row,
  );
  if (!move) return;
  if (move.legal) {
    makeMove(drag.source.from, cell);
  } else {
    // 与点击送将点位一致：仅提示并震动，不执行
    showHint(move, true);
  }
}

// 编辑模式下放置/移动棋子（拖动即覆盖目标点）
function finishEditDrop(
  drag: DragState,
  cell: Cell | null,
): void {
  if (!cell) return;

  if (drag.source.kind === "palette") {
    placeEditPiece(cell, drag.source.side, drag.source.type);
    return;
  }

  if (isSameCell(drag.source.from, cell)) return;
  const piece = state.grid[drag.source.from.row][drag.source.from.col];
  if (!piece) return;
  state.grid[drag.source.from.row][drag.source.from.col] = null;
  piece.col = cell.col;
  piece.row = cell.row;
  state.grid[cell.row][cell.col] = piece;
  render();
}

setupEditPanel();
setupPieceMenu();
setupBoard();
setupNotationStyles();
render();
syncNotationButtons();
maybeRunAi();

window.addEventListener("resize", updateEditLayout);
setupUnloadGuard();
// 首次用户交互时解锁音频（自动播放策略）
document.addEventListener("pointerdown", unlockAudio, {
  capture: true,
  once: true,
});
document.addEventListener("keydown", unlockAudio, { capture: true, once: true });

boardEl.addEventListener("click", handleBoardClick);
boardEl.addEventListener("mousemove", handleBoardMove);
boardEl.addEventListener("mouseleave", handleBoardLeave);
boardEl.addEventListener("pointerdown", handleBoardPointerDown);
editPalettesEl.addEventListener("pointerdown", handlePalettePointerDown);
document.addEventListener("pointermove", handlePointerMove);
document.addEventListener("pointerup", handlePointerEnd);
document.addEventListener("pointercancel", handlePointerEnd);
boardEl.addEventListener("contextmenu", (event) => {
  if (!edit.active) return;
  event.preventDefault();
  const cell = cellFromEvent(event);
  if (!cell) {
    closePieceMenu();
    return;
  }
  openPieceMenu(cell, event.clientX, event.clientY);
});
undoButton.addEventListener("click", undoMove);
hintButton.addEventListener("click", requestHint);
for (const el of [boardSideTopEl, boardSideBottomEl]) {
  el.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>(".board-side__mode");
    if (!button) return;
    const side = el.dataset.side;
    if (side !== "red" && side !== "black") return;
    setSideAi(side, button.dataset.aiMode === "ai");
  });
}
fenConfirmBtn.addEventListener("click", handleFenConfirm);

newGameDialog.addEventListener("close", () => {
  if (newGameDialog.returnValue !== "start") return;
  resetGame(newGameRules.read(), newGameAi.read());
});

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() !== "z") return;
  // 对话框打开或编辑局面时不拦截
  if (edit.active) return;
  if (document.querySelector("dialog[open]")) return;
  event.preventDefault();
  undoMove();
});

applyFont(getStoredFontId());
setupMenuBar({
  undo: undoMove,
  newGame: openNewGameDialog,
  aiSettings: openAiDialog,
  editPosition: startEdit,
  exportFen: () => openFenDialog("export"),
  flipBoard: toggleBoardFlip,
  setMoveAnimation,
  toggleSound,
});
syncMoveAnimationMenu();
syncSoundMenu();

if (import.meta.env.DEV) {
  // 开发期调试入口，便于构造将死 / 困毙局面
  Object.assign(window, {
    __xiangqi: {
      state,
      render,
      evaluatePosition,
      resetGame,
      undoMove,
      startEdit,
      exitEditMode,
      toggleBoardFlip,
      applyAiConfig,
      cancelAi,
      requestHint,
      setMoveAnimation,
      toggleSound,
    },
  });
}
