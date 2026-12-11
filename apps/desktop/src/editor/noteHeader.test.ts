import assert from "node:assert/strict";
import { test } from "node:test";

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";

import { frontmatterBlock } from "../workspace/markdown.ts";
import {
  buildHeader,
  caretInProperties,
  createNoteHeader,
  isTag,
  propertiesEntry,
  propertyRows,
} from "./noteHeader.ts";
import type { HeaderState } from "./noteHeader.ts";
import { editorText } from "./text.ts";

/** No icon set in the tests: the widgets are never drawn. */
const noIcon = () => null;

/** The ranges of the decorations of a set, with the kind of the decoration. */
function ranges(set: DecorationSet): Array<{ from: number; to: number; block: boolean }> {
  const result: Array<{ from: number; to: number; block: boolean }> = [];

  set.between(0, Number.MAX_SAFE_INTEGER, (from, to, value) => {
    result.push({ from, to, block: value.spec.block === true });
  });

  return result;
}

/** The decoration sets a state holds directly, the way the editor reads them. */
function direct(state: EditorState): DecorationSet[] {
  return state
    .facet(EditorView.decorations)
    .filter((value): value is DecorationSet => typeof value !== "function");
}

/** The state of a note whose caret stands in its text. */
function headerState(text: string, title = "Заметка"): HeaderState {
  const properties = frontmatterBlock(text);
  return {
    properties,
    caretInside: false,
    title,
    showProperties: true,
  };
}

test("a tag is made of letters, digits, underscores, dashes and slashes", () => {
  assert.equal(isTag("проект"), true);
  assert.equal(isTag("work/task_2"), true);
  assert.equal(isTag("точка входа"), false);
  assert.equal(isTag(""), false);
});

test("the tags are chips, and a tag that cannot exist is crossed out", () => {
  const [row] = propertyRows({ tags: ["проект", "точка входа"] });

  assert.equal(row.key, "tags");
  assert.equal(row.icon, "tag");
  assert.deepEqual(row.values, [
    { text: "проект", kind: "chip" },
    { text: "точка входа", kind: "invalid" },
  ]);
});

test("a list of values is drawn as chips, a single value stays text", () => {
  const rows = propertyRows({ aliases: ["Дом", "Home"], title: ["Заголовок"], date: [] });

  assert.deepEqual(
    rows.map((row) => row.icon),
    ["outline", "outline", "outline"],
  );
  assert.deepEqual(rows[0].values, [
    { text: "Дом", kind: "chip" },
    { text: "Home", kind: "chip" },
  ]);
  assert.deepEqual(rows[1].values, [{ text: "Заголовок", kind: "text" }]);
  assert.deepEqual(rows[2].values, []);
});

test("the caret stands in the properties when a selection reaches them", () => {
  const properties = frontmatterBlock("---\ntags: one\n---\nbody");
  assert.ok(properties);

  assert.equal(caretInProperties(properties, [{ from: properties.to + 1, to: properties.to + 1 }]), false);
  assert.equal(caretInProperties(properties, [{ from: 0, to: 0 }]), true);
  assert.equal(caretInProperties(properties, [{ from: properties.to, to: properties.to }]), true);
  // A selection that starts in the text and reaches back into the properties.
  assert.equal(caretInProperties(properties, [{ from: 0, to: properties.to + 5 }]), true);
  assert.equal(caretInProperties(null, [{ from: 0, to: 0 }]), false);
});

test("a caret that comes up from the first line of the body steps in at the end of the block", () => {
  const text = "---\ntags: one\n---\nbody\nmore";
  const doc = EditorState.create({ doc: text }).doc;
  const properties = frontmatterBlock(text);
  assert.ok(properties);
  const first = properties.to + 1;

  assert.equal(propertiesEntry(properties, true, doc, [{ from: first, to: first }]), properties.to);
  assert.equal(propertiesEntry(properties, true, doc, [{ from: first + 2, to: first + 2 }]), properties.to);

  // The second line of the body, the block itself and the text above it.
  assert.equal(propertiesEntry(properties, true, doc, [{ from: first + 5, to: first + 5 }]), null);
  assert.equal(propertiesEntry(properties, true, doc, [{ from: properties.to, to: properties.to }]), null);
  assert.equal(propertiesEntry(properties, true, doc, [{ from: 0, to: 0 }]), null);

  // A selection is left alone, and so is a note that shows the text of its properties.
  assert.equal(propertiesEntry(properties, true, doc, [{ from: first, to: first + 2 }]), null);
  assert.equal(propertiesEntry(properties, false, doc, [{ from: first, to: first }]), null);
  assert.equal(propertiesEntry(null, true, doc, [{ from: first, to: first }]), null);
});

test("several carets are left to the editor", () => {
  const text = "---\ntags: one\n---\nbody\nmore";
  const doc = EditorState.create({ doc: text }).doc;
  const properties = frontmatterBlock(text);
  assert.ok(properties);
  const first = properties.to + 1;

  assert.equal(
    propertiesEntry(properties, true, doc, [
      { from: first, to: first },
      { from: first + 5, to: first + 5 },
    ]),
    null,
  );
  assert.equal(
    propertiesEntry(properties, true, doc, [
      { from: first, to: first },
      { from: first + 2, to: first + 2 },
    ]),
    null,
  );
});

test("a note that ends with its properties has no line to come from", () => {
  const text = "---\ntags: one\n---";
  const doc = EditorState.create({ doc: text }).doc;
  const properties = frontmatterBlock(text);
  assert.ok(properties);

  assert.equal(
    propertiesEntry(properties, true, doc, [{ from: properties.to, to: properties.to }]),
    null,
  );
});

test("a text with CRLF steps in from the first line of the body as well", () => {
  const text = "---\r\ntags: one\r\n---\r\nbody";
  const doc = EditorState.create({ doc: text }).doc;
  // The editor reads the places of the properties from the text it holds.
  const properties = frontmatterBlock(editorText(text));
  assert.ok(properties);

  const closing = doc.lineAt(properties.to);
  const first = doc.line(closing.number + 1);
  assert.equal(first.text, "body");
  assert.equal(
    propertiesEntry(properties, true, doc, [{ from: first.from, to: first.from }]),
    properties.to,
  );
});

test("a note without properties shows its name alone", () => {
  const set = buildHeader(headerState("# Заголовок\n"), noIcon);

  assert.deepEqual(ranges(set), [{ from: 0, to: 0, block: true }]);
});

test("the properties take the place of their text while the caret is outside", () => {
  const text = "---\ntags: one\n---\nbody";
  const properties = frontmatterBlock(text);
  assert.ok(properties);
  const set = buildHeader(headerState(text), noIcon);

  assert.deepEqual(ranges(set), [
    { from: 0, to: 0, block: true },
    { from: 0, to: properties.to, block: true },
  ]);
  assert.equal(text.slice(properties.to), "\nbody");
});

test("the text of the properties comes back while the caret is inside", () => {
  const state = { ...headerState("---\ntags: one\n---\nbody"), caretInside: true };

  assert.deepEqual(ranges(buildHeader(state, noIcon)), [{ from: 0, to: 0, block: true }]);
});

test("the source mode shows the text of the properties", () => {
  const state = { ...headerState("---\ntags: one\n---\nbody"), showProperties: false };

  assert.deepEqual(ranges(buildHeader(state, noIcon)), [{ from: 0, to: 0, block: true }]);
});

test("a note without a name shows its properties alone", () => {
  const text = "---\ntags: one\n---\nbody";
  const properties = frontmatterBlock(text);
  assert.ok(properties);
  const set = buildHeader(headerState(text, ""), noIcon);

  assert.deepEqual(ranges(set), [{ from: 0, to: properties.to, block: true }]);
});

test("the block follows the caret in the same transaction", () => {
  const text = "---\ntags: one\n---\nbody";
  const properties = frontmatterBlock(text);
  assert.ok(properties);

  const header = createNoteHeader(noIcon);
  const state = EditorState.create({
    doc: text,
    selection: { anchor: properties.to + 1 },
    extensions: [header.initial(headerState(text))],
  });

  // The caret stands in the text: the name and the properties.
  assert.equal(direct(state).length, 1);
  assert.equal(ranges(direct(state)[0]).length, 2);

  const moved = state.update({ selection: { anchor: 0 } });
  assert.equal(ranges(direct(moved.state)[0]).length, 1);
});

test("the block follows the text in the same transaction", () => {
  const text = "---\ntags: one\n---\nbody";
  const properties = frontmatterBlock(text);
  assert.ok(properties);

  const header = createNoteHeader(noIcon);
  const state = EditorState.create({
    doc: text,
    selection: { anchor: properties.to + 1 },
    extensions: [header.initial(headerState(text))],
  });

  // The closing line loses its dashes: the properties are no longer there.
  const broken = state.update({
    changes: { from: properties.to - 3, to: properties.to, insert: "x" },
  });
  assert.deepEqual(ranges(direct(broken.state)[0]), [{ from: 0, to: 0, block: true }]);

  // The dashes come back, and with them the properties.
  const closed = broken.state.update({
    changes: { from: properties.to - 3, to: properties.to - 2, insert: "---" },
  });
  assert.equal(ranges(direct(closed.state)[0]).length, 2);
});

test("a transaction that changes neither the text nor the caret leaves the block alone", () => {
  const text = "---\ntags: one\n---\nbody";
  const header = createNoteHeader(noIcon);
  const state = EditorState.create({
    doc: text,
    selection: { anchor: text.length },
    extensions: [header.initial(headerState(text))],
  });

  assert.equal(state.update({}).effects.length, 0);
});
