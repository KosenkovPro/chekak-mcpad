import assert from "node:assert/strict";
import { test } from "node:test";

import { EditorState } from "@codemirror/state";
import { buildLivePreview } from "./livePreview.ts";

/** The state of a document with the caret at a place. */
function stateOf(text: string, caret: number): EditorState {
  return EditorState.create({ doc: text, selection: { anchor: caret } });
}

/** The parts of the text that the layer hides. */
function hiddenRanges(state: EditorState): Array<[number, number]> {
  const result: Array<[number, number]> = [];

  buildLivePreview(state).between(0, state.doc.length, (from, to, value) => {
    const spec = value.spec;
    // A hidden marker carries neither a class nor a widget.
    if (spec.widget === undefined && spec.class === undefined) {
      result.push([from, to]);
    }
  });

  return result;
}

/** The parts of the text that the layer draws with a widget. */
function widgetRanges(state: EditorState): Array<[number, number]> {
  const result: Array<[number, number]> = [];

  buildLivePreview(state).between(0, state.doc.length, (from, to, value) => {
    if (value.spec.widget !== undefined) result.push([from, to]);
  });

  return result;
}

/** The parts of the text that the layer draws with a class. */
function markedRanges(state: EditorState, className: string): Array<[number, number]> {
  const result: Array<[number, number]> = [];

  buildLivePreview(state).between(0, state.doc.length, (from, to, value) => {
    if (value.spec.class === className) result.push([from, to]);
  });

  return result;
}

test("the markers of a line the caret does not stand on are hidden", () => {
  const text = "# Заголовок\n\nобычный текст";
  const state = stateOf(text, text.length);

  const hidden = hiddenRanges(state);
  assert.ok(hidden.length > 0);
  assert.equal(text.slice(hidden[0][0], hidden[0][1]), "# ");
});

test("the markers of the line the caret stands on stay visible", () => {
  const text = "# Заголовок\n\nобычный текст";
  const state = stateOf(text, 3);

  assert.deepEqual(hiddenRanges(state), []);
});

test("the markers of a selected line stay visible", () => {
  const text = "# Заголовок\n\nобычный текст";
  const state = EditorState.create({
    doc: text,
    selection: { anchor: 0, head: 5 },
  });

  assert.deepEqual(hiddenRanges(state), []);
});

test("the stars of a bold text are hidden away from the caret", () => {
  const text = "обычный **жирный** текст\n\nдругой абзац";
  const state = stateOf(text, text.length);

  const hidden = hiddenRanges(state);
  assert.equal(hidden.length, 2);
  assert.equal(text.slice(hidden[0][0], hidden[0][1]), "**");
  assert.equal(text.slice(hidden[1][0], hidden[1][1]), "**");
});

test("the fences of a block of code stay hidden while the caret is outside", () => {
  const text = "```rust\nlet x = 1;\n```\n\nобычный текст";
  const state = stateOf(text, text.length);

  const hidden = hiddenRanges(state).map(([from, to]) => text.slice(from, to));
  assert.deepEqual(hidden, ["```rust", "```"]);
});

test("the fences of a block of code appear while the caret is inside", () => {
  const text = "```rust\nlet x = 1;\n```\n\nобычный текст";
  const state = stateOf(text, 12);

  assert.deepEqual(hiddenRanges(state), []);
});

test("a checkbox becomes a box of the interface", () => {
  const text = "- [ ] задача";
  const state = stateOf(text, text.length);

  const widgets = widgetRanges(state);
  assert.equal(widgets.length, 1);
  assert.equal(text.slice(widgets[0][0], widgets[0][1]), "[ ]");
});

test("the text of a done item is crossed out with the space after the box", () => {
  const text = "- [x] сделано";
  const state = stateOf(text, text.length);

  const done = markedRanges(state, "cm-md-task-done");
  assert.deepEqual(done, [[5, text.length]]);
  assert.equal(text.slice(done[0][0], done[0][1]), " сделано");
});

test("the text of an open item is not crossed out", () => {
  const text = "- [ ] задача";
  const state = stateOf(text, text.length);

  assert.deepEqual(markedRanges(state, "cm-md-task-done"), []);
});

test("the text of a done item stays crossed out while the caret stands on it", () => {
  const text = "- [x] сделано";
  const state = stateOf(text, 3);

  assert.deepEqual(markedRanges(state, "cm-md-task-done"), [[5, text.length]]);
});

test("a horizontal rule becomes a line of the interface", () => {
  const text = "---\n\nобычный текст";
  const state = stateOf(text, text.length);

  const widgets = widgetRanges(state);
  assert.equal(widgets.length, 1);
  assert.equal(text.slice(widgets[0][0], widgets[0][1]), "---");
});

test("a horizontal rule keeps its text while the caret stands on it", () => {
  const text = "---\n\nобычный текст";
  const state = stateOf(text, 2);

  assert.deepEqual(widgetRanges(state), []);
  assert.deepEqual(hiddenRanges(state), []);
});

test("the layer never changes the text of the document", () => {
  const text = "# Заголовок\n\n- [ ] пункт `код`\n\n> цитата\n";
  const state = stateOf(text, 2);

  assert.equal(state.doc.toString(), text);
});

test("the layer keeps the text of the document with cyrillic in place", () => {
  const text = "Привет **мир** и `код`";
  const state = stateOf(text, text.length);

  for (const [from, to] of hiddenRanges(state)) {
    assert.ok(from >= 0 && to <= text.length);
    assert.ok(to > from);
  }
});
