/**
 * The block above the text of a note: its name and its properties.
 *
 * The block is drawn by CodeMirror as a pair of block widgets, so it takes
 * part in the vertical layout of the editor: the numbers of the gutter follow
 * it and the text of the note scrolls under it. CodeMirror accepts block
 * widgets only from decoration sets that are given to it directly, therefore
 * the set lives in a compartment and every transaction that changes the
 * document or the selection brings it up to date in the same step.
 *
 * The text of the note stays the only truth. The block shows the properties
 * of the note while the caret stands outside of them and gives the raw YAML
 * back as soon as the caret steps in.
 */

import { Compartment, EditorSelection, EditorState } from "@codemirror/state";
import type { Extension, Range, StateEffect, Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";

import { frontmatterBlock } from "../workspace/markdown.ts";
import type { FrontmatterBlock } from "../workspace/markdown.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

/** How the value of a property is drawn. */
export type PropertyValueKind = "chip" | "invalid" | "text";

/** A value of a property. */
export interface PropertyValue {
  /** The text of the value. */
  text: string;
  /** How the value is drawn. */
  kind: PropertyValueKind;
}

/** A row of the block of the properties. */
export interface PropertyRow {
  /** The name of the property. */
  key: string;
  /** The name of the icon that stands before the key. */
  icon: string;
  /** The values of the property. */
  values: PropertyValue[];
}

/** What the block above the text shows. */
export interface HeaderState {
  /** The block of the properties of the note, when it has one. */
  properties: FrontmatterBlock | null;
  /** Whether the caret stands inside the properties. */
  caretInside: boolean;
  /** The name of the note. */
  title: string;
  /** Whether the properties are drawn instead of their text. */
  showProperties: boolean;
}

/** The markup of an icon, `null` when no set holds one of that name. */
export type IconMarkup = (name: string) => string | null;

/**
 * Whether a value can be a tag.
 *
 * A tag is made of letters, digits, underscores, dashes and slashes; a space
 * makes it impossible.
 */
export function isTag(value: string): boolean {
  return /^[\p{L}\p{N}_/-]+$/u.test(value);
}

/**
 * The rows of the block of the properties.
 *
 * The tags are drawn as chips, and a tag that cannot exist is crossed out. A
 * list of values is drawn as chips as well; a single value of another kind
 * stays plain text. The icon of a row is the tag for `tags` and the outline
 * for every other property.
 */
export function propertyRows(fields: Record<string, string[]>): PropertyRow[] {
  return Object.entries(fields).map(([key, values]) => {
    const list = key === "tags" || key === "aliases" || values.length > 1;

    return {
      key,
      icon: key === "tags" ? "tag" : "outline",
      values: values.map((text) => ({
        text,
        kind: key === "tags" ? (isTag(text) ? "chip" : "invalid") : list ? "chip" : "text",
      })),
    };
  });
}

/** Whether a selection touches the properties of the note. */
export function caretInProperties(
  properties: FrontmatterBlock | null,
  ranges: readonly { from: number; to: number }[],
): boolean {
  if (!properties) return false;
  // The block starts with the note, so every range reaches it from the left.
  return ranges.some((range) => range.from <= properties.to);
}

/**
 * Where the caret steps in when it comes up from the first line of the body.
 *
 * The block of the properties takes the place of their text while the caret
 * stands outside of it, and CodeMirror moves a caret that comes up from below
 * to the top of such a block: the properties then open at their first line and
 * the caret needs a move for every line of the block to reach the line it came
 * from. The caret steps in at the end of the block instead, the way it would
 * step onto the line above if the block were drawn as text.
 *
 * `null` means that the caret has nothing to step into: the editor moves it
 * the way it always does.
 */
export function propertiesEntry(
  properties: FrontmatterBlock | null,
  shown: boolean,
  doc: Text,
  ranges: readonly { from: number; to: number }[],
): number | null {
  if (!properties || !shown || ranges.length !== 1) return null;

  const range = ranges[0];
  if (range.from !== range.to) return null;

  // Nothing stands below a block that closes the note.
  const closing = doc.lineAt(properties.to);
  if (closing.number >= doc.lines) return null;

  const first = doc.line(closing.number + 1);
  if (range.from < first.from || range.from > first.to) return null;

  return properties.to;
}

/** The height of the block of the properties, for the moment before it is drawn. */
function propertiesHeight(rows: number): number {
  // 22px above the heading, its 24px row, 13px before the first row, then
  // the rows with 13px between them, and 32px below the last one.
  if (rows === 0) return 22 + 24 + 32;
  return 22 + 24 + 13 + rows * 24 + (rows - 1) * 13 + 32;
}

/** The name of the note above its text. */
class TitleWidget extends WidgetType {
  readonly title: string;

  constructor(title: string) {
    super();
    this.title = title;
  }

  eq(other: TitleWidget): boolean {
    return other.title === this.title;
  }

  get estimatedHeight(): number {
    // 23.4px above the row and the 30px row itself.
    return 53.4;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("div");
    box.className = "cm-note-title";
    box.textContent = this.title;

    // The name belongs to the file and not to the text: a click only gives
    // the focus back to the editor.
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      view.focus();
    });

    return box;
  }
}

/** The block of the properties in the place of their text. */
class PropertiesWidget extends WidgetType {
  readonly rows: PropertyRow[];
  private readonly icon: IconMarkup;

  constructor(rows: PropertyRow[], icon: IconMarkup) {
    super();
    this.rows = rows;
    this.icon = icon;
  }

  eq(other: PropertiesWidget): boolean {
    return JSON.stringify(other.rows) === JSON.stringify(this.rows);
  }

  get estimatedHeight(): number {
    return propertiesHeight(this.rows.length);
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("div");
    box.className = "cm-note-properties";

    const heading = document.createElement("div");
    heading.className = "cm-note-properties-title";
    heading.textContent = "Свойства";
    box.appendChild(heading);

    for (const row of this.rows) {
      const line = document.createElement("div");
      line.className = "cm-note-property";

      const icon = document.createElementNS(SVG_NS, "svg");
      icon.setAttribute("class", "cm-note-property-icon");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("fill", "none");
      icon.setAttribute("stroke", "currentColor");
      icon.setAttribute("stroke-linecap", "round");
      icon.setAttribute("stroke-linejoin", "round");
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = this.icon(row.icon) ?? "";
      line.appendChild(icon);

      const key = document.createElement("span");
      key.className = "cm-note-property-key";
      key.textContent = row.key;
      line.appendChild(key);

      const values = document.createElement("span");
      values.className = "cm-note-property-values";
      for (const value of row.values) {
        const item = document.createElement("span");
        item.className = `cm-note-property-value is-${value.kind}`;
        item.textContent = value.text;
        values.appendChild(item);
      }
      line.appendChild(values);

      box.appendChild(line);
    }

    // A click opens the text of the properties: the caret steps into the YAML
    // and the block gives way to it.
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: 0 } });
      view.focus();
    });

    return box;
  }
}

/** The decorations of the block above the text. */
export function buildHeader(state: HeaderState, icon: IconMarkup): DecorationSet {
  const decorations: Range<Decoration>[] = [];

  if (state.title.length > 0) {
    decorations.push(
      Decoration.widget({ widget: new TitleWidget(state.title), block: true, side: -1 }).range(0),
    );
  }

  const properties = state.properties;
  if (properties && state.showProperties && !state.caretInside) {
    decorations.push(
      Decoration.replace({
        widget: new PropertiesWidget(propertyRows(properties.fields), icon),
        block: true,
      }).range(properties.from, properties.to),
    );
  }

  return Decoration.set(decorations, true);
}

/**
 * Keeps the column of the block half a gutter to the left of the text.
 *
 * The column of the text stands in the middle of the editor together with the
 * gutter, the column of the block in the middle of the whole editor. In a
 * narrow window the shift is limited to the free space on the left, so the
 * block never runs over the numbers of the lines.
 */
const headerShift = ViewPlugin.fromClass(
  class {
    private readonly observer: ResizeObserver;

    constructor(view: EditorView) {
      this.observer = new ResizeObserver(() => this.measure(view));
      this.observer.observe(view.dom);
      this.observer.observe(view.contentDOM);
      this.measure(view);
    }

    update(update: ViewUpdate): void {
      // A new digit in the numbers makes the gutter wider.
      if (update.docChanged && update.state.doc.lines !== update.startState.doc.lines) {
        this.measure(update.view);
      }
    }

    measure(view: EditorView): void {
      const gutters = view.dom.querySelector(".cm-gutters");
      const gutter = gutters ? gutters.getBoundingClientRect().width : 0;
      const free =
        (view.scrollDOM.clientWidth - gutter - view.contentDOM.getBoundingClientRect().width) / 2;
      const shift = Math.max(0, Math.min(gutter / 2, free));
      view.dom.style.setProperty("--mcpad-note-header-shift", `${shift}px`);
    }

    destroy(): void {
      this.observer.disconnect();
    }
  },
);

/** The block above the text of a note, kept in step with its document. */
export interface NoteHeader {
  /** The extension a state starts with. */
  initial(state: HeaderState): Extension;
  /** The effects that bring the block up to date after the name or the mode changed. */
  effects(view: EditorView, title: string, showProperties: boolean): StateEffect<unknown>[];
  /**
   * Steps into the properties from the first line of the body.
   *
   * `false` means that the caret stood somewhere else and the editor has to
   * move it itself. A selection is left alone as well: it reaches over the
   * whole block, the way CodeMirror does it.
   */
  stepIntoProperties(view: EditorView): boolean;
}

/**
 * Builds the block above the text for one editor.
 *
 * The name of the note and the mode of the editor are told by the shell; the
 * document and the selection are read from every transaction, so the block
 * never lags behind the text.
 */
export function createNoteHeader(icon: IconMarkup): NoteHeader {
  const block = new Compartment();
  let title = "";
  let showProperties = true;
  let readDoc: Text | null = null;
  let readBlock: FrontmatterBlock | null = null;

  // The properties are read once for a text, however many times it is asked for.
  const read = (doc: Text): FrontmatterBlock | null => {
    if (readDoc !== doc) {
      readDoc = doc;
      readBlock = frontmatterBlock(doc.toString());
    }
    return readBlock;
  };

  const set = (state: HeaderState): Extension => {
    title = state.title;
    showProperties = state.showProperties;
    return block.of(EditorView.decorations.of(buildHeader(state, icon)));
  };

  return {
    initial(state) {
      return [
        set(state),
        headerShift,
        EditorState.transactionExtender.of((tr) => {
          // The shell tells the name and the mode; the text and the caret are
          // read here.
          if (!tr.docChanged && !tr.selection) return null;

          const properties = read(tr.newDoc);
          return {
            effects: block.reconfigure(
              EditorView.decorations.of(
                buildHeader(
                  {
                    properties,
                    caretInside: caretInProperties(properties, tr.newSelection.ranges),
                    title,
                    showProperties,
                  },
                  icon,
                ),
              ),
            ),
          };
        }),
      ];
    },

    effects(view, nextTitle, nextShowProperties) {
      if (nextTitle === title && nextShowProperties === showProperties) return [];

      title = nextTitle;
      showProperties = nextShowProperties;

      const properties = read(view.state.doc);
      return [
        block.reconfigure(
          EditorView.decorations.of(
            buildHeader(
              {
                properties,
                caretInside: caretInProperties(properties, view.state.selection.ranges),
                title,
                showProperties,
              },
              icon,
            ),
          ),
        ),
      ];
    },

    stepIntoProperties(view) {
      const properties = read(view.state.doc);
      if (!properties) return false;

      const selection = view.state.selection;
      const ranges = selection.ranges;
      const shown = showProperties && !caretInProperties(properties, ranges);
      const target = propertiesEntry(properties, shown, view.state.doc, ranges);
      if (target === null) return false;

      // The move CodeMirror would make tells whether the row above the caret
      // is the row that touches the block: a line that is wrapped is walked
      // row by row, and only its first row steps in.
      const moved = view.moveVertically(selection.main, false);
      if (moved.head > properties.to) return false;

      // The move keeps the column it started from, the way the moves of
      // CodeMirror do, so a caret that walks through the properties and back
      // returns to the place it left.
      const goal = moved.goalColumn;

      view.dispatch({
        // A range that is given on its own becomes a new one and loses the
        // column it was meant to keep.
        selection: EditorSelection.create([EditorSelection.cursor(target, 0, undefined, goal)]),
        scrollIntoView: true,
        userEvent: "select",
      });
      return true;
    },
  };
}
