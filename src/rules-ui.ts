import { STANDARD_RULES } from "./rules";
import type { GameRules } from "./types";

export interface RuleOption {
  key: keyof GameRules;
  name: string;
  note: string;
}

// 规则集描述：新增规则时只需在此追加一项
export const RULE_OPTIONS: readonly RuleOption[] = [
  {
    key: "blackHorseFree",
    name: "黑马不受蹩脚限制",
    note: "黑方的马不会被马腿挡住",
  },
  {
    key: "blackStalemateDraw",
    name: "黑方欠行判和",
    note: "黑方无子可动时不判负，改为和棋",
  },
  {
    key: "blackFacingAllowed",
    name: "黑方可将帅见面",
    note: "黑方走成将帅见面按照将处理，红方须解将",
  },
];

export interface RulesEditor {
  // 用给定规则回填复选框
  render(rules: GameRules): void;
  // 读取当前勾选的规则
  read(): GameRules;
}

// 当前已启用的规则名称（供规则面板展示）
export function getActiveRuleNames(rules: GameRules): string[] {
  return RULE_OPTIONS.filter((option) => rules[option.key]).map(
    (option) => option.name,
  );
}

// 在容器内生成规则复选框；新的一局对话框与编辑棋局面板共用此实现
export function createRulesEditor(
  container: HTMLElement,
  onChange?: () => void,
): RulesEditor {
  const inputs = new Map<keyof GameRules, HTMLInputElement>();

  const labels = RULE_OPTIONS.map((option) => {
    const label = document.createElement("label");
    label.className = "rule-option";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = option.key;
    inputs.set(option.key, input);

    const body = document.createElement("span");
    body.className = "rule-option__body";

    const name = document.createElement("span");
    name.className = "rule-option__name";
    name.textContent = option.name;

    const note = document.createElement("span");
    note.className = "rule-option__note";
    note.textContent = option.note;

    body.append(name, note);
    label.append(input, body);
    return label;
  });

  container.replaceChildren(...labels);
  if (onChange) container.addEventListener("change", onChange);

  return {
    render(rules) {
      for (const [key, input] of inputs) input.checked = rules[key];
    },
    read() {
      const rules: GameRules = { ...STANDARD_RULES };
      for (const [key, input] of inputs) rules[key] = input.checked;
      return rules;
    },
  };
}
