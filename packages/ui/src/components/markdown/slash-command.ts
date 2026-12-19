import { Extension } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import type { Translate } from "../../i18n";
import { SlashMenu, type SlashMenuHandle } from "./SlashMenu";
import { CODE_CELL_ITEMS, SLASH_ITEMS, filterSlashItems, type CodeCellLanguage, type SlashItem } from "./slash-items";

export interface SlashCommandOptions {
  /** Read on every selection so the host can swap the callback without rebuilding the editor. */
  getInsertCodeCell: () => ((language: CodeCellLanguage) => void) | undefined;
  /** Read on every keystroke, so the menu follows a language switch without rebuilding the editor. */
  getTranslate: () => Translate;
}

/** `/` opens the block menu; the menu is a floating listbox rendered next to the caret. */
export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: "slashCommand",

  addOptions: () => ({ getInsertCodeCell: () => undefined, getTranslate: () => (key) => key }),

  addProseMirrorPlugins() {
    const { getInsertCodeCell, getTranslate } = this.options;
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        char: "/",
        items: ({ query }) =>
          filterSlashItems(getInsertCodeCell() ? [...SLASH_ITEMS, ...CODE_CELL_ITEMS] : SLASH_ITEMS, query, getTranslate()),
        command: ({ editor, range, props }) => props.run(editor, range, getInsertCodeCell()),
        render: () => {
          let renderer: ReactRenderer<SlashMenuHandle> | undefined;

          const place = (props: SuggestionProps<SlashItem, SlashItem>) => {
            const rect = props.clientRect?.();
            if (!renderer || !rect) return;
            const reference = { getBoundingClientRect: () => rect };
            const element = renderer.element;
            // Measured on the next frame, once React has drawn the items: an empty menu never needs to flip up.
            requestAnimationFrame(() =>
              void computePosition(reference, element, {
                strategy: "fixed",
                placement: "bottom-start",
                middleware: [offset(6), flip(), shift({ padding: 8 })],
              }).then(({ x, y }) => Object.assign(element.style, { left: `${x}px`, top: `${y}px` })),
            );
          };

          return {
            onStart: (props) => {
              renderer = new ReactRenderer(SlashMenu, {
                editor: props.editor,
                props: { items: props.items, onSelect: (item: SlashItem) => props.command(item), owner: props.editor.view.dom },
              });
              Object.assign(renderer.element.style, { position: "fixed", zIndex: "50" });
              renderer.element.setAttribute("data-markdown-floating", "");
              document.body.appendChild(renderer.element);
              place(props);
            },
            onUpdate: (props) => {
              renderer?.updateProps({ items: props.items, onSelect: (item: SlashItem) => props.command(item) });
              place(props);
            },
            onKeyDown: ({ event }: SuggestionKeyDownProps) => renderer?.ref?.onKeyDown(event) ?? false,
            onExit: () => {
              renderer?.destroy();
              renderer?.element.remove();
              renderer = undefined;
            },
          };
        },
      }),
    ];
  },
});
