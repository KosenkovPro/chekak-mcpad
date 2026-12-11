import assert from "node:assert/strict";
import { test } from "node:test";

import { EditorState } from "@codemirror/state";

import { frontmatterBlock } from "../workspace/markdown.ts";
import { editorText } from "./text.ts";

test("every kind of line break becomes one character", () => {
  assert.equal(editorText("a\r\nb\rc\nd"), "a\nb\nc\nd");
  assert.equal(editorText("a\nb"), "a\nb");
  assert.equal(editorText(""), "");
  assert.equal(editorText("без переводов"), "без переводов");
});

test("the text is the one CodeMirror holds", () => {
  const texts = ["a\r\nb\rc\nd", "a\nb", "", "один\r\nдва\r\n", "a\rb\r", "a\n\rb"];

  for (const text of texts) {
    const doc = EditorState.create({ doc: text }).doc;
    assert.equal(editorText(text), doc.toString());
  }
});

test("a place read from the text belongs to the line of the editor", () => {
  const text = "---\r\ntags: one\r\naliases: Home\r\n---\r\n\r\n# Заголовок\r\n";
  const doc = EditorState.create({ doc: text }).doc;
  const properties = frontmatterBlock(editorText(text));
  assert.ok(properties);

  // The closing line holds the last character of the block, in front of its break.
  const closing = doc.lineAt(properties.to);
  assert.equal(closing.number, 4);
  assert.equal(closing.text, "---");
  assert.equal(properties.to, closing.to);
  assert.ok(properties.to <= doc.length);
});
