import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { highlightParts, offersNewNote, searchRows } from "./searchRows.ts";

const plain = { regex: false, caseSensitive: false };

describe("the rows of the search", () => {
  it("puts the names before the lines", () => {
    const rows = searchRows({
      files: ["notes/regex.md"],
      hits: [{ path: "notes/welcome.md", line: 12, text: "Дальше: [[regex]]" }],
    });

    assert.deepEqual(rows, [
      { kind: "file", path: "notes/regex.md" },
      { kind: "hit", path: "notes/welcome.md", line: 12, text: "Дальше: [[regex]]" },
    ]);
  });

  it("offers a new note only when nothing was found", () => {
    const empty = { files: [], hits: [] };
    const found = { files: ["notes/regex.md"], hits: [] };

    assert.equal(offersNewNote("привет", false, empty), true);
    assert.equal(offersNewNote("привет", false, found), false);
    assert.equal(offersNewNote("привет", true, empty), false);
    assert.equal(offersNewNote("   ", false, empty), false);
  });
});

describe("the highlight of a match", () => {
  it("cuts a plain query out of the text", () => {
    assert.deepEqual(highlightParts("Дальше: regex и идеи", "regex", plain), [
      { text: "Дальше: ", match: false },
      { text: "regex", match: true },
      { text: " и идеи", match: false },
    ]);
  });

  it("ignores the letter case unless it is asked for", () => {
    const parts = highlightParts("Первая строка", "первая", plain);
    assert.deepEqual(parts, [
      { text: "Первая", match: true },
      { text: " строка", match: false },
    ]);

    const exact = highlightParts("Первая строка", "первая", { regex: false, caseSensitive: true });
    assert.deepEqual(exact, [{ text: "Первая строка", match: false }]);
  });

  it("treats a plain query as text and not as an expression", () => {
    const parts = highlightParts("цена 1.5 и 1x5", "1.5", plain);
    assert.deepEqual(parts, [
      { text: "цена ", match: false },
      { text: "1.5", match: true },
      { text: " и 1x5", match: false },
    ]);
  });

  it("marks every match of an expression", () => {
    const parts = highlightParts("a1 b22 c333", "\\d+", { regex: true, caseSensitive: false });
    assert.deepEqual(parts, [
      { text: "a", match: false },
      { text: "1", match: true },
      { text: " b", match: false },
      { text: "22", match: true },
      { text: " c", match: false },
      { text: "333", match: true },
    ]);
  });

  it("leaves the text alone when the expression is broken", () => {
    assert.deepEqual(highlightParts("строка", "([", { regex: true, caseSensitive: false }), [
      { text: "строка", match: false },
    ]);
  });

  it("survives an expression that matches an empty string", () => {
    const parts = highlightParts("abc", "x*", { regex: true, caseSensitive: false });
    assert.equal(parts.map((part) => part.text).join(""), "abc");
  });

  it("keeps a text without a query as it is", () => {
    assert.deepEqual(highlightParts("строка", "", plain), [{ text: "строка", match: false }]);
  });
});
