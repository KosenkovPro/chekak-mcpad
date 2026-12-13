import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countCharacters, countWords, noteStats } from "./stats.ts";

describe("the words of a note", () => {
  it("counts the pieces between the spaces", () => {
    assert.equal(countWords("one two three"), 3);
    assert.equal(countWords("  one \n\n two\tthree  "), 3);
    assert.equal(countWords("Привет, мир!"), 2);
  });

  it("takes a piece with a letter or a digit for a word", () => {
    assert.equal(countWords("42 — это ответ"), 3);
    assert.equal(countWords("readme.md"), 1);
    assert.equal(countWords("2+2"), 1);
  });

  it("leaves the punctuation alone out", () => {
    assert.equal(countWords("... --- !!!"), 0);
    assert.equal(countWords("—"), 0);
  });

  it("counts nothing in an empty text", () => {
    assert.equal(countWords(""), 0);
    assert.equal(countWords("   \n\t "), 0);
  });
});

describe("the characters of a note", () => {
  it("counts every character but the line breaks", () => {
    assert.equal(countCharacters("abc"), 3);
    assert.equal(countCharacters("a\nb\r\nc"), 3);
    assert.equal(countCharacters(""), 0);
  });

  it("takes a character outside the basic plane for one", () => {
    assert.equal(countCharacters("😀"), 1);
    assert.equal(countCharacters("a😀b"), 3);
  });
});

describe("the numbers of a note", () => {
  it("leaves the properties out of the words and the characters", () => {
    const stats = noteStats("---\ntitle: Заметка\ntags: [one, two]\n---\n\nПривет, мир!\n");

    assert.equal(stats.properties, 2);
    assert.equal(stats.words, 2);
    assert.equal(stats.characters, 12);
  });

  it("counts the whole text of a note without properties", () => {
    const stats = noteStats("# Заголовок\n\nДва слова\n");

    assert.equal(stats.properties, 0);
    assert.equal(stats.words, 3);
    assert.equal(stats.characters, 20);
  });

  it("sees no property in a note that only opens the block", () => {
    const stats = noteStats("---\ntitle: Заметка\n\nСлово\n");

    assert.equal(stats.properties, 0);
    assert.equal(stats.words, 3);
  });

  it("counts an empty note", () => {
    assert.deepEqual(noteStats(""), { properties: 0, words: 0, characters: 0 });
  });
});
