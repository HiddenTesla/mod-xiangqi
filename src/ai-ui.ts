// 人机对战设置编辑器：每一方都可以选择人类 / AI，并单独设置难度。
// 新的一局对话框与「人机设置」对话框共用此实现（与 rules-ui.ts 同构）。
import { DIFFICULTIES } from "./ai";
import type { AiConfig, AiSettings, Side } from "./types";

export interface AiEditor {
  render(config: AiConfig): void;
  read(): AiConfig;
}

const SIDE_LABELS: Record<Side, string> = {
  red: "红方",
  black: "黑方",
};

const DEFAULT_LEVEL = 4;

function cloneConfig(config: AiConfig): AiConfig {
  return {
    red: { ...config.red },
    black: { ...config.black },
  };
}

export function createAiEditor(
  container: HTMLElement,
  onChange?: (config: AiConfig) => void,
): AiEditor {
  const config: AiConfig = {
    red: { enabled: false, level: DEFAULT_LEVEL },
    black: { enabled: false, level: DEFAULT_LEVEL },
  };

  interface Row {
    modeButtons: Map<"human" | "ai", HTMLButtonElement>;
    level: HTMLSelectElement;
  }

  const rows = new Map<Side, Row>();

  const emit = (): void => {
    onChange?.(cloneConfig(config));
  };

  const sync = (): void => {
    for (const side of ["red", "black"] as const) {
      const row = rows.get(side);
      const settings = config[side];
      if (!row) continue;
      for (const [mode, button] of row.modeButtons) {
        const active = (mode === "ai") === settings.enabled;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      }
      row.level.disabled = !settings.enabled;
      row.level.value = String(settings.level);
    }
  };

  const rowEls = (["red", "black"] as const).map((side) => {
    const rowEl = document.createElement("div");
    rowEl.className = "ai-row";
    rowEl.dataset.side = side;

    const label = document.createElement("span");
    label.className = `ai-row__side ai-row__side--${side}`;
    label.textContent = SIDE_LABELS[side];

    const modes = document.createElement("div");
    modes.className = "ai-row__modes";
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", `${SIDE_LABELS[side]}对战方式`);

    const modeButtons = new Map<"human" | "ai", HTMLButtonElement>();
    for (const mode of ["human", "ai"] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ai-row__mode";
      button.dataset.mode = mode;
      button.textContent = mode === "human" ? "人类" : "AI";
      button.addEventListener("click", () => {
        const settings: AiSettings = config[side];
        settings.enabled = mode === "ai";
        sync();
        emit();
      });
      modes.append(button);
      modeButtons.set(mode, button);
    }

    const level = document.createElement("select");
    level.className = "ai-row__level";
    level.setAttribute("aria-label", `${SIDE_LABELS[side]}难度`);
    for (const difficulty of DIFFICULTIES) {
      const option = document.createElement("option");
      option.value = String(difficulty.level);
      option.textContent = `${difficulty.level} · ${difficulty.name}`;
      option.title = difficulty.note;
      level.append(option);
    }
    level.addEventListener("change", () => {
      config[side].level = Number(level.value);
      emit();
    });

    rowEl.append(label, modes, level);
    rows.set(side, { modeButtons, level });
    return rowEl;
  });

  container.replaceChildren(...rowEls);

  return {
    render(next) {
      config.red = { ...next.red };
      config.black = { ...next.black };
      sync();
    },
    read() {
      return cloneConfig(config);
    },
  };
}
