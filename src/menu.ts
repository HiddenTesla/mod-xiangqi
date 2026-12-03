import { requireElement } from "./dom";
import {
  DEFAULT_FONT_ID,
  PIECE_FONTS,
  applyFont,
  getStoredFontId,
  saveFontId,
} from "./fonts";

interface FontDialogHandle {
  open(): void;
  setFont(fontId: string): void;
}

export interface MenuActions {
  undo?: () => void;
  newGame?: () => void;
  aiSettings?: () => void;
  editPosition?: () => void;
  exportFen?: () => void;
  // 返回翻转后的状态，用于同步菜单勾选
  flipBoard?: () => boolean;
}

// 字体对话框：打开时渲染候选字体，确认后应用并持久化。
function createFontDialog(): FontDialogHandle {
  const dialog = requireElement<HTMLDialogElement>("#font-dialog");
  const form = requireElement<HTMLFormElement>("#font-form");
  const optionsEl = requireElement<HTMLElement>("#font-options");
  let currentId = getStoredFontId();

  const renderOptions = (selectedId: string): void => {
    const options = PIECE_FONTS.map((font) => {
      const label = document.createElement("label");
      label.className = "font-option";

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "piece-font";
      input.value = font.id;
      input.checked = font.id === selectedId;

      const preview = document.createElement("span");
      preview.className = "font-option__preview";
      preview.style.fontFamily = font.stack;
      preview.textContent = "車馬帥兵";

      const name = document.createElement("span");
      name.className = "font-option__name";
      name.textContent = font.name;

      const note = document.createElement("span");
      note.className = "font-option__note";
      note.textContent = font.note;

      label.append(input, preview, name, note);
      return label;
    });
    optionsEl.replaceChildren(...options);
  };

  dialog.addEventListener("click", (event) => {
    // 点击遮罩层关闭
    if (event.target === dialog) {
      dialog.close("cancel");
    }
  });

  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    dialog.close("cancel");
  });

  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "apply") return;
    const checked = form.querySelector<HTMLInputElement>(
      'input[name="piece-font"]:checked',
    );
    if (!checked) return;
    currentId = applyFont(checked.value);
    saveFontId(currentId);
  });

  return {
    open() {
      renderOptions(currentId);
      dialog.showModal();
    },
    setFont(fontId: string) {
      currentId = applyFont(fontId);
      saveFontId(currentId);
    },
  };
}

export function setupMenuBar(actions: MenuActions = {}): void {
  const fontDialog = createFontDialog();
  const menubar = requireElement<HTMLElement>(".menubar");
  const items = Array.from(menubar.querySelectorAll<HTMLElement>(".menubar__item"));

  // 记录由悬停切换打开的菜单，避免紧接着的点击把它关掉
  let hoverOpenedItem: HTMLElement | null = null;

  const closeMenus = (): void => {
    hoverOpenedItem = null;
    for (const item of items) {
      item.classList.remove("is-open");
      requireElement(".menubar__button", item).setAttribute(
        "aria-expanded",
        "false",
      );
      requireElement<HTMLElement>(".menu", item).hidden = true;
    }
  };

  const openMenu = (item: HTMLElement): void => {
    item.classList.add("is-open");
    requireElement(".menubar__button", item).setAttribute("aria-expanded", "true");
    const menu = requireElement<HTMLElement>(".menu", item);
    menu.hidden = false;
    menu.querySelector<HTMLElement>(".menu__item")?.focus();
  };

  for (const item of items) {
    const button = requireElement<HTMLButtonElement>(".menubar__button", item);

    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (hoverOpenedItem === item) {
        hoverOpenedItem = null;
        return;
      }
      const willOpen = !item.classList.contains("is-open");
      closeMenus();
      if (willOpen) openMenu(item);
    });

    // 已有菜单展开时，鼠标移入其它一级菜单直接切换
    item.addEventListener("pointerenter", () => {
      if (item.classList.contains("is-open")) return;
      if (!menubar.querySelector(".menubar__item.is-open")) return;
      closeMenus();
      item.classList.add("is-open");
      requireElement(".menubar__button", item).setAttribute(
        "aria-expanded",
        "true",
      );
      requireElement<HTMLElement>(".menu", item).hidden = false;
      hoverOpenedItem = item;
    });
  }

  menubar.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const actionEl = target.closest<HTMLElement>("[data-action]");
    if (!actionEl) return;
    closeMenus();

    const action = actionEl.dataset.action;
    switch (action) {
      case "open-font-dialog":
        fontDialog.open();
        break;
      case "reset-font":
        fontDialog.setFont(DEFAULT_FONT_ID);
        break;
      case "undo":
        actions.undo?.();
        break;
      case "new-game":
        actions.newGame?.();
        break;
      case "ai-settings":
        actions.aiSettings?.();
        break;
      case "edit-position":
        actions.editPosition?.();
        break;
      case "export-fen":
        actions.exportFen?.();
        break;
      case "flip-board": {
        const flipped = actions.flipBoard?.();
        if (typeof flipped === "boolean") {
          actionEl.setAttribute("aria-checked", String(flipped));
        }
        break;
      }
      default:
        break;
    }
  });

  document.addEventListener("pointerdown", (event) => {
    const target = event.target;
    if (target instanceof Element && !target.closest(".menubar__item")) {
      closeMenus();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closeMenus();
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".menubar")) {
      active.blur();
    }
  });
}
