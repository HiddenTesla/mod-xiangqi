// 棋谱导入：识别文本格式，重演着法得到完整对局。
import { cancelAi, cancelHint, maybeRunAi } from "./ai-turn";
import { createInitialPosition } from "./board";
import { deactivateEdit } from "./edit-mode";
import {
  importCheckBtn,
  importConfirmBtn,
  importDialog,
  importErrorEl,
  importResultEl,
  importTextEl,
} from "./elements";
import { parseFen, toFen } from "./fen";
import { clearHintTimer } from "./hint-hover";
import { cancelMoveAnimation } from "./move-animation";
import { squareToCell } from "./notation";
import { render } from "./render";
import { discardReplay } from "./replay";
import {
  createGrid,
  getGameStatus,
  getLegalMoves,
  otherSide,
} from "./rules";
import { evaluatePosition } from "./status";
import { analyzeRepetition, buildPositionKeys } from "./repetition";
import {
  cloneGrid,
  END_REASONS,
  resetTerminalEffect,
  SIDE_NAMES,
  state,
} from "./store";
import {
  END_DRAW,
  END_INSUFFICIENT,
  END_MUTUAL_CHECK,
  END_REPETITION,
  PIECE_GENERAL,
  SIDE_NEUTRAL,
  SIDE_RED,
} from "./types";
import type { GameRules, Grid, MoveRecord, Side } from "./types";

// 开局局面（startpos）
const DEFAULT_START_FEN = toFen(createGrid(createInitialPosition()), SIDE_RED);

// 4 位 UCCI 坐标着法，如 h2f2
const MOVE_TOKEN = /^[a-i][0-9][a-i][0-9]$/;

// 识别出的棋谱格式
export const RECORD_FORMATS = [
  "fen-moves",
  "startpos-moves",
  "moves",
  "fen",
  "pgn",
] as const;

export type RecordFormat = (typeof RECORD_FORMATS)[number];

export interface GameRecord {
  format: RecordFormat;
  startFen: string;
  startTurn: Side;
  moveTokens: string[];
  // 重演后的局面与棋谱
  finalGrid: Grid;
  finalTurn: Side;
  history: MoveRecord[];
}

export type ParseRecordResult =
  | { ok: true; record: GameRecord }
  | { ok: false; error: string };

// 统一空白：全角空格、换行、制表符都当作分隔符
function normalize(text: string): string {
  return text
    .replace(/\u3000/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// 形如 "rnbakabnr/9/…/RNBAKABNR w - - 0 1" 的 FEN
function isFenLike(text: string): boolean {
  const fields = text.split(" ");
  if (fields.length < 2) return false;
  return fields[0].split("/").length === 10;
}

// PGN 头标签：[Key "Value"]
const PGN_TAG = /\[\s*([A-Za-z][A-Za-z0-9_]*)\s+"([^"]*)"\s*\]/g;
const PGN_RESULT = /^(?:1-0|0-1|1\/2-1\/2|\*)$/;

function looksLikePgn(input: string): boolean {
  return /\[\s*[A-Za-z][A-Za-z0-9_]*\s+"/.test(input);
}

// 着法的容错写法：H2-F2、h2f2、h2xf2
function normalizeMoveToken(token: string): string {
  return token.toLowerCase().replace(/[-x]/g, "");
}

// PGN：只取 [FEN "…"] 标签与后面的着法，其余标签全部忽略
function parsePgnRecord(input: string): ParseRecordResult {
  const tags: { fen?: string } = {};
  const movetext = input.replace(
    PGN_TAG,
    (_match, key: string, value: string) => {
      if (key.toLowerCase() === "fen") tags.fen = value.trim();
      return " ";
    },
  );

  const parsedFen = parseFen(tags.fen ?? DEFAULT_START_FEN);
  if (!parsedFen.ok) {
    return { ok: false, error: `FEN 标签无效：${parsedFen.error}` };
  }

  const rawTokens = movetext
    .replace(/\{[^}]*\}/g, " ")
    .replace(/;[^\n]*/g, " ")
    .replace(/\d+\s*\.(?:\.\.)?/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0 && !PGN_RESULT.test(token));

  const moveTokens: string[] = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const token = normalizeMoveToken(rawTokens[i]);
    if (!MOVE_TOKEN.test(token)) {
      return {
        ok: false,
        error: `第 ${i + 1} 个着法（${rawTokens[i]}）无法识别：目前支持 ICCS/UCCI 坐标，如 H2-F2`,
      };
    }
    moveTokens.push(token);
  }

  const replay = replayMoves(
    parsedFen.grid,
    parsedFen.turn,
    moveTokens,
    state.rules,
  );
  if (!replay.ok) return replay;

  return {
    ok: true,
    record: {
      format: "pgn",
      startFen: toFen(parsedFen.grid, parsedFen.turn),
      startTurn: parsedFen.turn,
      moveTokens,
      finalGrid: replay.grid,
      finalTurn: replay.turn,
      history: replay.history,
    },
  };
}

// 按着法依次走子，同时生成 MoveRecord；任何一步不合法都返回错误
function replayMoves(
  startGrid: Grid,
  startTurn: Side,
  moveTokens: string[],
  rules: GameRules,
):
  | { ok: true; grid: Grid; turn: Side; history: MoveRecord[] }
  | { ok: false; error: string } {
  const grid = cloneGrid(startGrid);
  const history: MoveRecord[] = [];
  let turn = startTurn;

  for (let i = 0; i < moveTokens.length; i += 1) {
    const token = moveTokens[i];
    const label = `第 ${i + 1} 步（${token}）`;
    if (!MOVE_TOKEN.test(token)) {
      return { ok: false, error: `${label}：着法应为 4 位 UCCI 坐标` };
    }

    const from = squareToCell(token.slice(0, 2));
    const to = squareToCell(token.slice(2));
    if (!from || !to) {
      return { ok: false, error: `${label}：坐标超出棋盘` };
    }

    const piece = grid[from.row][from.col];
    if (!piece) {
      return { ok: false, error: `${label}：起点没有棋子` };
    }
    if (piece.side === SIDE_NEUTRAL) {
      return { ok: false, error: `${label}：中立棋子不能移动` };
    }
    if (piece.side !== turn) {
      return { ok: false, error: `${label}：该步应由${SIDE_NAMES[turn]}走棋` };
    }

    const legal = getLegalMoves(grid, piece, rules).some(
      (cell) => cell.col === to.col && cell.row === to.row,
    );
    if (!legal) {
      return { ok: false, error: `${label}：不是合法的走法` };
    }

    const captured = grid[to.row][to.col];
    history.push({
      side: piece.side,
      type: piece.type,
      from: { col: from.col, row: from.row },
      to: { col: to.col, row: to.row },
      captured,
    });
    grid[from.row][from.col] = null;
    piece.col = to.col;
    piece.row = to.row;
    grid[to.row][to.col] = piece;
    turn = otherSide(turn);
  }

  return { ok: true, grid, turn, history };
}

// 识别并解析棋谱文本。
// 支持的写法：
//   [FEN "…"] + 着法（PGN，如 1. H2-F2 H7-H2 *）
//   <FEN> moves h2f2 h7h2 …
//   fen <FEN> moves …
//   startpos moves h2f2 …
//   h2f2 h7h2 …（只有着法，默认从开局开始）
//   <FEN>（只导入局面）
export function parseGameRecord(input: string): ParseRecordResult {
  const text = normalize(input);
  if (!text) return { ok: false, error: "请先粘贴棋谱文本" };
  if (looksLikePgn(input)) return parsePgnRecord(input);

  const tokens = text.split(" ");
  const movesIndex = tokens.findIndex(
    (token) => token.toLowerCase() === "moves",
  );
  const head = (
    movesIndex >= 0 ? tokens.slice(0, movesIndex) : tokens
  ).slice();

  // 允许 UCI 风格的 position 前缀与 fen 前缀
  if (head[0]?.toLowerCase() === "position") head.shift();
  if (head[0]?.toLowerCase() === "fen") head.shift();

  const startpos = head.some((token) => token.toLowerCase() === "startpos");
  const fenText = startpos ? DEFAULT_START_FEN : head.join(" ");
  // 只有着法：没有任何局面描述，全部是 4 位 UCCI 坐标
  const bareMoves =
    movesIndex < 0 &&
    tokens.length > 0 &&
    tokens.every((token) => MOVE_TOKEN.test(token.toLowerCase()));

  let startFen: string;
  let format: RecordFormat;
  if (startpos) {
    startFen = DEFAULT_START_FEN;
    format = "startpos-moves";
  } else if (isFenLike(fenText)) {
    startFen = fenText;
    format = movesIndex < 0 ? "fen" : "fen-moves";
  } else if (bareMoves) {
    startFen = DEFAULT_START_FEN;
    format = "moves";
  } else {
    return {
      ok: false,
      error:
        "无法识别的棋谱格式：请使用 PGN、FEN + moves 着法、startpos moves 着法、只有着法或纯 FEN",
    };
  }

  const parsedFen = parseFen(startFen);
  if (!parsedFen.ok) return { ok: false, error: parsedFen.error };

  const rawMoves =
    movesIndex >= 0
      ? tokens.slice(movesIndex + 1)
      : bareMoves
        ? tokens
        : [];
  if (movesIndex >= 0 && rawMoves.length === 0) {
    return { ok: false, error: "moves 之后没有着法" };
  }
  const moveTokens = rawMoves.map((token) => token.toLowerCase());

  const replay = replayMoves(
    parsedFen.grid,
    parsedFen.turn,
    moveTokens,
    state.rules,
  );
  if (!replay.ok) return replay;

  return {
    ok: true,
    record: {
      format,
      startFen,
      startTurn: parsedFen.turn,
      moveTokens,
      finalGrid: replay.grid,
      finalTurn: replay.turn,
      history: replay.history,
    },
  };
}

function cloneRecord(record: MoveRecord): MoveRecord {
  return {
    side: record.side,
    type: record.type,
    from: { ...record.from },
    to: { ...record.to },
    captured: record.captured ? { ...record.captured } : null,
  };
}

// 把导入的对局应用到当前界面：棋盘停在最后一手，棋谱可点击回看
export function applyGameRecord(record: GameRecord): void {
  clearHintTimer();
  cancelAi();
  cancelHint();
  cancelMoveAnimation();
  resetTerminalEffect();
  deactivateEdit();
  discardReplay();

  const last = record.history[record.history.length - 1];
  state.grid = cloneGrid(record.finalGrid);
  state.turn = record.finalTurn;
  state.history = record.history.map(cloneRecord);
  state.lastMove = last
    ? { from: { ...last.from }, to: { ...last.to } }
    : null;
  state.selected = null;
  state.moves = [];
  state.hint = null;
  state.suggestion = null;
  state.check = false;
  state.winner = null;
  state.endReason = null;
  state.replay = null;
  state.adjudication = false;
  // 按导入的棋谱重建局面键（供重复局面判定与后续对局使用）
  state.positionKeys = buildPositionKeys(state.history, state.grid, state.turn);
  // 导入的棋谱用于复盘：双方都先交回人类，避免 AI 立刻续着，
  // 需要时可在棋盘上下标识里重新切回 AI（难度等级保留）
  state.ai = {
    red: { enabled: false, level: state.ai.red.level },
    black: { enabled: false, level: state.ai.black.level },
  };

  evaluatePosition();
  render();
  maybeRunAi();
}

const FORMAT_NAMES: Record<RecordFormat, string> = {
  "fen-moves": "FEN + 着法",
  "startpos-moves": "startpos + 着法",
  moves: "仅着法（从标准开局开始）",
  fen: "仅 FEN（没有着法）",
  pgn: "PGN（ICCS 着法）",
};

// 最终局面的描述，判定口径与对局中的终局显示一致
function describeFinal(record: GameRecord): string {
  const result = getGameStatus(record.finalGrid, record.finalTurn, state.rules);

  if (result.status === "draw") {
    return `和棋 · ${
      END_REASONS[
        result.reason === "insufficient" ? END_INSUFFICIENT : END_DRAW
      ]
    }`;
  }
  if (result.status === "checkmate" || result.status === "stalemate") {
    return `${SIDE_NAMES[result.winner]}胜 · ${END_REASONS[result.status]}`;
  }

  // 对局尚未结束：检查重复局面（与对局中的自动判定一致）
  const keys = buildPositionKeys(
    record.history,
    record.finalGrid,
    record.finalTurn,
  );
  const analysis = analyzeRepetition(
    record.history,
    keys,
    record.finalGrid,
    state.rules,
  );
  if (analysis.outcome?.kind === "draw") {
    return `和棋 · ${END_REASONS[END_MUTUAL_CHECK]}`;
  }
  if (analysis.outcome?.kind === "loss") {
    const winner = otherSide(analysis.outcome.loser);
    return `${SIDE_NAMES[winner]}胜 · ${END_REASONS[END_REPETITION]}`;
  }
  if (analysis.triple) {
    return `重复局面（需裁定）· ${SIDE_NAMES[record.finalTurn]}行棋`;
  }

  return result.status === "check"
    ? `${SIDE_NAMES[record.finalTurn]}行棋 · 将军`
    : `${SIDE_NAMES[record.finalTurn]}行棋`;
}

// 起始局面的提醒：将/帥数量不标准时给出提示（仍可解析）
function startWarnings(fen: string): string[] {
  const parsed = parseFen(fen);
  if (!parsed.ok) return [];

  const counts = { red: 0, black: 0 };
  for (const row of parsed.grid) {
    for (const piece of row) {
      if (
        piece &&
        piece.side !== SIDE_NEUTRAL &&
        piece.type === PIECE_GENERAL
      ) {
        counts[piece.side] += 1;
      }
    }
  }

  const lines: string[] = [];
  if (counts.red !== 1) {
    lines.push(
      counts.red === 0
        ? "注意：起始局面没有红方帅"
        : `注意：起始局面有 ${counts.red} 个红方帅`,
    );
  }
  if (counts.black !== 1) {
    lines.push(
      counts.black === 0
        ? "注意：起始局面没有黑方将"
        : `注意：起始局面有 ${counts.black} 个黑方将`,
    );
  }
  return lines;
}

// 解析成功后的反馈文本（每行一条）
export function describeRecord(record: GameRecord): string[] {
  const black = record.history.filter((move) => move.side !== SIDE_RED).length;
  const red = record.history.length - black;
  const standard = record.startFen === DEFAULT_START_FEN;

  return [
    `✓ 可解析为对局：${FORMAT_NAMES[record.format]}`,
    `起始：${standard ? "标准开局" : "自定义局面"}，${
      SIDE_NAMES[record.startTurn]
    }先行`,
    `着法：共 ${record.history.length} 步（红 ${red} · 黑 ${black}）`,
    `结束：${describeFinal(record)}`,
    ...startWarnings(record.startFen),
  ];
}

// 只检查文本能否解析为对局，不改变当前棋局
export function checkGameRecord(
  text: string,
):
  | { ok: true; format: RecordFormat; plies: number; summary: string }
  | { ok: false; error: string } {
  const parsed = parseGameRecord(text);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    format: parsed.record.format,
    plies: parsed.record.history.length,
    summary: describeRecord(parsed.record).join("\n"),
  };
}

// 文本 → 导入，供对话框与调试入口共用
export function importGameText(
  text: string,
): { ok: true; format: RecordFormat; plies: number } | { ok: false; error: string } {
  const parsed = parseGameRecord(text);
  if (!parsed.ok) return parsed;
  applyGameRecord(parsed.record);
  return {
    ok: true,
    format: parsed.record.format,
    plies: parsed.record.history.length,
  };
}

function clearImportMessages(): void {
  importErrorEl.textContent = "";
  importErrorEl.hidden = true;
  importResultEl.textContent = "";
  importResultEl.hidden = true;
}

function showImportError(message: string): void {
  clearImportMessages();
  importErrorEl.textContent = message;
  importErrorEl.hidden = false;
}

export function openImportDialog(): void {
  importTextEl.value = "";
  clearImportMessages();
  importDialog.returnValue = "";
  importDialog.showModal();
  importTextEl.focus();
}

// 「解析」：检查文本能否解析为对局，并把结果反馈在对话框里
export function handleImportCheck(): void {
  clearImportMessages();
  const result = checkGameRecord(importTextEl.value);
  if (!result.ok) {
    showImportError(result.error);
    return;
  }
  importResultEl.textContent = result.summary;
  importResultEl.hidden = false;
}

export function handleImportConfirm(): void {
  clearImportMessages();
  const result = importGameText(importTextEl.value);
  if (!result.ok) {
    showImportError(result.error);
    return;
  }
  importDialog.close("imported");
}

export function setupImportDialog(): void {
  importCheckBtn.addEventListener("click", handleImportCheck);
  importConfirmBtn.addEventListener("click", handleImportConfirm);
  // 修改文本后清掉上一次的解析反馈
  importTextEl.addEventListener("input", clearImportMessages);
  // Ctrl/⌘ + Enter 直接导入
  importTextEl.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    handleImportConfirm();
  });
}
