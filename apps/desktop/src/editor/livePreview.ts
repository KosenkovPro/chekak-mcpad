/**
 * The layer of the live preview.
 *
 * The document keeps its raw text: the layer only draws the text and hides the
 * markers of the Markdown syntax. The markers of the line the caret stands on
 * stay visible, so the user always edits the source of the note and never a
 * copy of it.
 *
 * The layer is a set of decorations of the editor, therefore the positions of
 * the caret, the selection, the scroll and the history of the changes belong
 * to the document itself. Switching to the source mode removes the decorations
 * and gives the same text back, one character for one character.
 */

import { EditorState } from "@codemirror/state";
import type { Extension, Range, RangeSet } from "@codemirror/state";
import { BlockWrapper, Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";

import { parseMarkdown } from "./markdownRanges.ts";
import type { MdRange } from "./markdownRanges.ts";

/** The way the editor shows a note. */
export type EditorMode = "preview" | "source";

/** The line of a horizontal rule. */
class RuleWidget extends WidgetType {
  toDOM(): HTMLElement {
    const line = document.createElement("div");
    line.className = "cm-md-rule";
    line.setAttribute("aria-hidden", "true");
    return line;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/**
 * The box of a checkbox of a list.
 *
 * The widget writes the new state into the text of the note, so the file on
 * the disk keeps the `- [ ]` and the `- [x]` as they are.
 */
class CheckboxWidget extends WidgetType {
  /** Whether the box carries a mark. */
  readonly checked: boolean;
  /** Where the box stands in the text. */
  readonly from: number;
  /** Where the box ends in the text. */
  readonly to: number;

  constructor(checked: boolean, from: number, to: number) {
    super();
    this.checked = checked;
    this.from = from;
    this.to = to;
  }

  eq(other: CheckboxWidget): boolean {
    return (
      other.checked === this.checked &&
      other.from === this.from &&
      other.to === this.to
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("span");
    box.className = `cm-md-checkbox${this.checked ? " is-checked" : ""}`;
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(this.checked));
    box.title = this.checked ? "Снять отметку" : "Отметить";

    // The mark is drawn, not typed: its size and its stroke do not depend on
    // the font the system happens to have.
    if (this.checked) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const mark = document.createElementNS("http://www.w3.org/2000/svg", "path");
      mark.setAttribute("d", "M4.8 12.6l4.8 4.89 9.6-10.98");
      svg.appendChild(mark);
      box.appendChild(svg);
    }

    // The caret must not jump into the line when the box is pressed.
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    box.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: this.checked ? "[ ]" : "[x]" },
        userEvent: "input.complete",
      });
    });

    return box;
  }

  ignoreEvent(event: Event): boolean {
    return event.type !== "click";
  }
}

/** The lines the user works on: the line of the caret and the selected lines. */
function focusedLines(state: EditorState): Set<number> {
  const lines = new Set<number>();

  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number += 1) lines.add(number);
  }

  return lines;
}

/** The class that draws a piece of syntax. */
function styleClass(range: MdRange): string {
  switch (range.kind) {
    case "heading":
      return `cm-md-heading cm-md-h${range.level ?? 1}`;
    case "strong":
      return "cm-md-strong";
    case "emphasis":
      return "cm-md-em";
    case "strongItalic":
      return "cm-md-strong cm-md-em";
    case "strike":
      return "cm-md-strike";
    case "code":
      return "cm-md-code";
    case "link":
      return "cm-md-link";
    case "wikilink":
      return "cm-md-wikilink";
    case "quote":
      return "cm-md-quote";
    case "list":
      return "cm-md-list";
    default:
      return "";
  }
}

/**
 * Builds the decorations of the live preview.
 *
 * Every piece of syntax becomes a decoration of the text. The markers of the
 * pieces that do not lie on a line the user works on are replaced by nothing,
 * the rest of the text keeps its place and its meaning.
 */
export function buildLivePreview(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  const syntax = parseMarkdown(text);
  const focused = focusedLines(state);
  const decorations: Range<Decoration>[] = [];

  const hide = (from: number, to: number) => {
    if (to > from) decorations.push(Decoration.replace({}).range(from, to));
  };

  const mark = (from: number, to: number, className: string) => {
    if (to > from) decorations.push(Decoration.mark({ class: className }).range(from, to));
  };

  for (const range of syntax.ranges) {
    // The checkbox is a control of the interface and not a piece of text, it
    // stays a box in every line so that it can always be pressed.
    if (range.kind === "checkbox") {
      decorations.push(
        Decoration.replace({ widget: new CheckboxWidget(range.checked ?? false, range.from, range.to) }).range(
          range.from,
          range.to,
        ),
      );

      // The text of a done item is crossed out together with the space that
      // follows the box, the box itself stays a box of the interface.
      const item = state.doc.lineAt(range.from);
      if (range.checked && range.to < item.to) {
        mark(range.to, item.to, "cm-md-task-done");
      }

      continue;
    }

    if (range.kind === "rule") {
      const line = state.doc.lineAt(range.from).number;
      if (focused.has(line)) {
        mark(range.from, range.to, "cm-md-rule-text");
      } else {
        decorations.push(
          Decoration.replace({ widget: new RuleWidget() }).range(range.from, range.to),
        );
      }
      continue;
    }

    const line = state.doc.lineAt(range.from).number;
    const onFocusedLine = focused.has(line);

    const className = styleClass(range);
    if (className) mark(range.from, range.to, className);

    if (!onFocusedLine) {
      for (const marker of range.markers) hide(marker.from, marker.to);
    }
  }

  for (const block of syntax.blocks) {
    const first = state.doc.lineAt(block.from).number;
    const last = state.doc.lineAt(Math.max(block.from, block.to - 1)).number;
    const openLine = state.doc.lineAt(block.openFrom).number;

    let inside = false;
    for (const line of focused) {
      if (line >= first && line <= last) inside = true;
      if (line === openLine) inside = true;
      if (block.closeFrom >= 0 && line === state.doc.lineAt(block.closeFrom).number) inside = true;
    }

    mark(block.from, block.to, "cm-md-codeblock");

    // The fences stay visible while the caret stands inside the block.
    if (!inside) {
      hide(block.openFrom, block.openTo);
      if (block.closeFrom >= 0) hide(block.closeFrom, block.closeTo);
    }
  }

  return Decoration.set(decorations, true);
}

/** The wrapper that holds the gap above a heading. */
const HEADING_GAP = BlockWrapper.create({
  tagName: "div",
  attributes: { class: "cm-md-heading-gap" },
});

/**
 * Builds the wrappers that hold the gap above every heading.
 *
 * The gap stands outside of the line of the heading, so CodeMirror measures it
 * as the space above the block and the number of the gutter stays at the
 * height of the heading itself. The first line of a document starts at the top
 * of the editor and has no gap above it.
 */
export function buildHeadingGaps(state: EditorState): RangeSet<BlockWrapper> {
  const syntax = parseMarkdown(state.doc.toString());
  const wrappers: Range<BlockWrapper>[] = [];

  for (const range of syntax.ranges) {
    if (range.kind !== "heading") continue;
    const line = state.doc.lineAt(range.from);
    if (line.from === 0) continue;
    wrappers.push(HEADING_GAP.range(line.from, line.to));
  }

  return BlockWrapper.set(wrappers, true);
}

/** The extension that draws the note as a preview. */
export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    gaps: RangeSet<BlockWrapper>;

    constructor(view: EditorView) {
      this.decorations = buildLivePreview(view.state);
      this.gaps = buildHeadingGaps(view.state);
    }

    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.gaps = buildHeadingGaps(update.state);
      }
      if (update.docChanged || update.selectionSet) {
        this.decorations = buildLivePreview(update.state);
      }
    }
  },
  {
    decorations: (value) => value.decorations,
    provide: (plugin) =>
      EditorView.blockWrappers.of((view) => view.plugin(plugin)?.gaps ?? BlockWrapper.set([])),
  },
);

/** The extensions of the live preview. */
export function previewExtensions(): Extension {
  return [
    livePreview,
    EditorView.contentAttributes.of({ class: "cm-mcpad-preview" }),
  ];
}

/** The extensions of the source mode. */
export function sourceExtensions(): Extension {
  return [EditorView.contentAttributes.of({ class: "cm-mcpad-source" })];
}
