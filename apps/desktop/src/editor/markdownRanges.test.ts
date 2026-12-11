import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMarkdown, scanInline } from "./markdownRanges.ts";

/** The kinds of the syntax of a document, in the order they stand in it. */
function kinds(text: string): string[] {
  return parseMarkdown(text).ranges.map((range) => range.kind);
}

/** The text a marker covers. */
function marked(text: string, index = 0): string {
  const range = parseMarkdown(text).ranges[index];
  assert.ok(range, "the range is there");
  return range.markers.map((marker) => text.slice(marker.from, marker.to)).join("|");
}

test("a heading keeps its hashes as a marker", () => {
  const text = "# Заголовок";
  const [heading] = parseMarkdown(text).ranges;

  assert.equal(heading.kind, "heading");
  assert.equal(heading.level, 1);
  assert.equal(text.slice(heading.from, heading.to), "Заголовок");
  assert.equal(marked(text), "# ");
});

test("the level of a heading follows the number of hashes", () => {
  const text = "### Третий";
  const [heading] = parseMarkdown(text).ranges;

  assert.equal(heading.level, 3);
  assert.equal(marked(text), "### ");
});

test("a hash without a space is not a heading", () => {
  assert.deepEqual(kinds("#tag"), []);
});

test("the closing hashes of a heading are a marker", () => {
  const text = "# Заголовок ###";
  const [heading] = parseMarkdown(text).ranges;

  assert.equal(text.slice(heading.from, heading.to), "Заголовок");
  assert.equal(marked(text), "# | ###");
});

test("the positions of a marker are exact in a text with cyrillic", () => {
  const text = "Привет **мир**";
  const [strong] = parseMarkdown(text).ranges;

  assert.equal(strong.kind, "strong");
  assert.equal(text.slice(strong.from, strong.to), "**мир**");
  assert.deepEqual(
    strong.markers.map((marker) => text.slice(marker.from, marker.to)),
    ["**", "**"],
  );
  // The star stands after six letters, every letter is one character.
  assert.equal(strong.from, 7);
  assert.equal(strong.to, 14);
});

test("a text with an emoji keeps its positions", () => {
  const text = "🙂 *да*";
  const [emphasis] = parseMarkdown(text).ranges;

  assert.equal(text.slice(emphasis.from, emphasis.to), "*да*");
  assert.equal(emphasis.from, 3);
});

test("a bold text with an italic inside keeps both", () => {
  const text = "**жирный с *курсивом***";
  const { ranges } = parseMarkdown(text);

  const strong = ranges.find((range) => range.kind === "strong");
  const italic = ranges.find((range) => range.kind === "emphasis");

  assert.ok(strong);
  assert.ok(italic);
  assert.equal(text.slice(strong.from, strong.to), "**жирный с *курсивом***");
  assert.equal(text.slice(italic.from, italic.to), "*курсивом*");
  // The italic lies inside the bold text.
  assert.ok(italic.from > strong.from && italic.to < strong.to);
});

test("three stars make a bold and an italic text", () => {
  const text = "***и то и другое***";
  const [range] = parseMarkdown(text).ranges;

  assert.equal(range.kind, "strongItalic");
  assert.equal(text.slice(range.from, range.to), "***и то и другое***");
  assert.equal(marked(text), "***|***");
});

test("an underscore inside a word is not an italic marker", () => {
  assert.deepEqual(kinds("some_name_here"), []);
});

test("a line of code keeps its backticks", () => {
  const text = "вызов `функция()` идёт";
  const [code] = parseMarkdown(text).ranges;

  assert.equal(code.kind, "code");
  assert.equal(text.slice(code.from, code.to), "`функция()`");
  assert.equal(marked(text), "`|`");
});

test("a crossed out text keeps its tildes", () => {
  const text = "это ~~не важно~~ совсем";
  const [strike] = parseMarkdown(text).ranges;

  assert.equal(strike.kind, "strike");
  assert.equal(text.slice(strike.from, strike.to), "~~не важно~~");
});

test("a link keeps its brackets and its address", () => {
  const text = "смотри [документ](https://example.com/путь) тут";
  const [link] = parseMarkdown(text).ranges;

  assert.equal(link.kind, "link");
  assert.equal(link.url, "https://example.com/путь");
  assert.equal(text.slice(link.from, link.to), "[документ](https://example.com/путь)");
  assert.deepEqual(
    link.markers.map((marker) => text.slice(marker.from, marker.to)),
    ["[", "](https://example.com/путь)"],
  );
});

test("a wiki link keeps its double brackets", () => {
  const text = "смотри [[другая заметка]] тут";
  const [link] = parseMarkdown(text).ranges;

  assert.equal(link.kind, "wikilink");
  assert.equal(link.target, "другая заметка");
  assert.equal(marked(text), "[[|]]");
});

test("a wiki link with an alias hides the name of the note", () => {
  const text = "смотри [[заметка|показать]] тут";
  const [link] = parseMarkdown(text).ranges;

  assert.equal(link.target, "заметка");
  assert.deepEqual(
    link.markers.map((marker) => text.slice(marker.from, marker.to)),
    ["[[заметка|", "]]"],
  );
});

test("a quote keeps its angle brackets", () => {
  const text = "> цитата";
  const [quote] = parseMarkdown(text).ranges;

  assert.equal(quote.kind, "quote");
  assert.equal(marked(text), "> ");
});

test("a list keeps its marker", () => {
  const text = "- пункт";
  const [list] = parseMarkdown(text).ranges;

  assert.equal(list.kind, "list");
  assert.equal(marked(text), "- ");
});

test("a numbered list keeps its marker", () => {
  const text = "1. пункт";
  const [list] = parseMarkdown(text).ranges;

  assert.equal(list.kind, "list");
  assert.equal(marked(text), "1. ");
});

test("a checkbox knows its state", () => {
  const text = "- [ ] задача";
  const [list, checkbox] = parseMarkdown(text).ranges;

  assert.equal(list.kind, "list");
  assert.equal(checkbox.kind, "checkbox");
  assert.equal(checkbox.checked, false);
  assert.equal(text.slice(checkbox.from, checkbox.to), "[ ]");
});

test("a checked checkbox knows its state", () => {
  const text = "- [x] задача";
  const checkbox = parseMarkdown(text).ranges.find((range) => range.kind === "checkbox");

  assert.ok(checkbox);
  assert.equal(checkbox.checked, true);
});

test("a horizontal rule fills its line", () => {
  const text = "---";
  const [rule] = parseMarkdown(text).ranges;

  assert.equal(rule.kind, "rule");
  assert.equal(rule.from, 0);
  assert.equal(rule.to, 3);
});

test("the properties of a note are not Markdown", () => {
  const text = "---\ntags: one\n# comment\n---\n# Заголовок\n";

  // Neither the `---` of the properties nor a hash among them is syntax.
  assert.deepEqual(kinds(text), ["heading"]);
  assert.ok(text.slice(parseMarkdown(text).ranges[0].from).startsWith("Заголовок"));
});

test("a note that opens with a rule and never closes it keeps its rule", () => {
  assert.deepEqual(kinds("---\n\nобычный текст"), ["rule"]);
});

test("a block of code keeps its content apart from its fences", () => {
  const text = "```rust\nlet x = 1;\nlet y = 2;\n```";
  const { blocks, ranges } = parseMarkdown(text);

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].lang, "rust");
  assert.equal(text.slice(blocks[0].from, blocks[0].to), "let x = 1;\nlet y = 2;");
  assert.equal(text.slice(blocks[0].openFrom, blocks[0].openTo), "```rust");
  assert.equal(text.slice(blocks[0].closeFrom, blocks[0].closeTo), "```");
  // The code of the block carries no inline syntax.
  assert.deepEqual(ranges, []);
});

test("a block of code that is not closed ends at the end of the text", () => {
  const text = "```\nlet x = 1;";
  const { blocks } = parseMarkdown(text);

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].closeFrom, -1);
  assert.equal(text.slice(blocks[0].from, blocks[0].to), "let x = 1;");
});

test("the syntax inside a block of code is not read", () => {
  const text = "```\n# не заголовок\n**не жирный**\n```";
  assert.deepEqual(kinds(text), []);
});

test("an empty line carries no syntax", () => {
  assert.deepEqual(kinds("\n\n   \n"), []);
});

test("an empty document carries no syntax", () => {
  assert.deepEqual(kinds(""), []);
});

test("the positions of every piece of a document follow each other", () => {
  const text = "# Заголовок\n\n- [ ] пункт со **жирным** текстом\n\n> цитата\n";
  const { ranges } = parseMarkdown(text);

  for (const range of ranges) {
    assert.ok(range.from <= range.to, "the range is not inverted");
    assert.ok(range.to <= text.length, "the range stays inside the text");
  }
});

test("the inline syntax of a line is read on its own", () => {
  const ranges = scanInline("**жирный**", 0, 9);

  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].kind, "strong");
});
