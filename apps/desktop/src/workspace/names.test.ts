import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parentFolder, uniquePath } from "./names.ts";

describe("the names of the new entries", () => {
  it("takes the base name when nobody uses it", () => {
    assert.equal(uniquePath("", "Без названия", ".md", () => false), "Без названия.md");
  });

  it("numbers the name as soon as it is taken", () => {
    const taken = new Set(["Без названия.md", "Без названия 2.md"]);
    assert.equal(uniquePath("", "Без названия", ".md", (path) => taken.has(path)), "Без названия 3.md");
  });

  it("keeps a number that is free between two taken ones", () => {
    const taken = new Set(["Без названия.md", "Без названия 3.md"]);
    assert.equal(uniquePath("", "Без названия", ".md", (path) => taken.has(path)), "Без названия 2.md");
  });

  it("puts the entry into its folder", () => {
    assert.equal(uniquePath("notes", "Новая папка", "", () => false), "notes/Новая папка");
  });

  it("names a folder without an extension", () => {
    const taken = new Set(["Новая папка"]);
    assert.equal(uniquePath("", "Новая папка", "", (path) => taken.has(path)), "Новая папка 2");
  });

  it("finds the folder of a path", () => {
    assert.equal(parentFolder("notes/deep/one.md"), "notes/deep");
    assert.equal(parentFolder("readme.md"), "");
  });
});
