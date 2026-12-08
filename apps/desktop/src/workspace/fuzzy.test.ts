import assert from "node:assert/strict";
import { test } from "node:test";

import { fuzzyMatch, fuzzyRank } from "./fuzzy.ts";

test("a query that does not fit does not match", () => {
  assert.equal(fuzzyMatch("xyz", "Заметка"), null);
});

test("the letters of a query are found in their order", () => {
  const match = fuzzyMatch("nt", "notes");
  assert.ok(match);
  assert.deepEqual(match.positions, [0, 2]);
});

test("a match at the start of a word is worth more", () => {
  const word = fuzzyMatch("no", "notes");
  const middle = fuzzyMatch("no", "abcno");
  assert.ok(word);
  assert.ok(middle);
  assert.ok(word.score > middle.score);
});

test("letters that follow each other are worth more", () => {
  const together = fuzzyMatch("abc", "abc");
  const apart = fuzzyMatch("abc", "a-b-c");
  assert.ok(together);
  assert.ok(apart);
  assert.ok(together.score > apart.score);
});

test("an empty query matches everything", () => {
  const match = fuzzyMatch("", "anything");
  assert.ok(match);
  assert.equal(match.score, 0);
});

test("the list is ranked and the misses are left out", () => {
  const items = ["notes/Second.md", "notes/First.md", "unrelated.md"];
  const ranked = fuzzyRank("first", items, (item) => item);

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].item, "notes/First.md");
});
