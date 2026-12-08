import assert from "node:assert/strict";
import { test } from "node:test";

import {
  noteName,
  parseFrontmatter,
  parseHeadings,
  parseTags,
  parseWikiLinks,
} from "./markdown.ts";

test("the headings of a note are found in their order", () => {
  const headings = parseHeadings("# Title\n\ntext\n\n## Section\n\n### Deep\n");
  assert.equal(headings.length, 3);
  assert.equal(headings[0].level, 1);
  assert.equal(headings[0].text, "Title");
  assert.equal(headings[0].line, 1);
  assert.equal(headings[1].level, 2);
  assert.equal(headings[2].level, 3);
});

test("a heading inside a block of code is not a heading", () => {
  const headings = parseHeadings("```\n# not a heading\n```\n\n# a heading\n");
  assert.equal(headings.length, 1);
  assert.equal(headings[0].text, "a heading");
});

test("a link names the note, the heading and the text", () => {
  const links = parseWikiLinks("See [[notes/Other]] and [[Idea#Section|this]].\n");
  assert.equal(links.length, 2);
  assert.equal(links[0].target, "notes/Other");
  assert.equal(links[0].heading, null);
  assert.equal(links[0].alias, null);
  assert.equal(links[1].target, "Idea");
  assert.equal(links[1].heading, "Section");
  assert.equal(links[1].alias, "this");
});

test("a link knows the line it stands on", () => {
  const links = parseWikiLinks("one\ntwo [[Note]]\n");
  assert.equal(links[0].line, 2);
});

test("the tags of a note are found without repetitions", () => {
  const tags = parseTags("# Title\n\nOne #idea and another #idea, a #work/task.\n");
  assert.deepEqual(tags, ["idea", "work/task"]);
});

test("a heading is not a tag", () => {
  assert.deepEqual(parseTags("# Title\n"), []);
});

test("a tag inside a block of code is not a tag", () => {
  assert.deepEqual(parseTags("```\n#code\n```\n"), []);
});

test("the properties of a note are read", () => {
  const { fields, body } = parseFrontmatter(
    "---\ntags:\n  - one\n  - two\naliases: Alias\ndate: 2026-01-02\n---\n# Title\n",
  );
  assert.deepEqual(fields.tags, ["one", "two"]);
  assert.deepEqual(fields.aliases, ["Alias"]);
  assert.deepEqual(fields.date, ["2026-01-02"]);
  assert.equal(body.trim(), "# Title");
});

test("a note without properties keeps its text", () => {
  const { fields, body } = parseFrontmatter("# Title\n\ntext\n");
  assert.deepEqual(fields, {});
  assert.equal(body, "# Title\n\ntext\n");
});

test("the name of a note drops the directory and the extension", () => {
  assert.equal(noteName("notes/deep/Other.md"), "Other");
  assert.equal(noteName("board/idea.canvas"), "idea");
});
