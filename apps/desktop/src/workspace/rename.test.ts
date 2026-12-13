import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GRAPH_TAB } from "./graphTabs.ts";
import { movedPath, movedTab, renamedPath } from "./rename.ts";

describe("the paths a rename moves", () => {
  it("moves the entry itself", () => {
    assert.equal(movedPath("notes/a.md", "notes/a.md", "notes/c.md"), "notes/c.md");
  });

  it("moves everything inside a renamed folder", () => {
    assert.equal(movedPath("notes/old/a.md", "notes/old", "notes/new"), "notes/new/a.md");
    assert.equal(movedPath("notes/old/deep/b.md", "notes/old", "notes/new"), "notes/new/deep/b.md");
  });

  it("leaves a path that only starts with the same letters alone", () => {
    assert.equal(movedPath("notes/older/a.md", "notes/old", "notes/new"), "notes/older/a.md");
    assert.equal(movedPath("other/a.md", "notes", "journal"), "other/a.md");
  });

  it("moves the tab of a local graph with its note", () => {
    assert.equal(movedTab("@local:notes/a.md", "notes/a.md", "notes/c.md"), "@local:notes/c.md");
    assert.equal(movedTab("@local:notes/old/a.md", "notes/old", "notes/new"), "@local:notes/new/a.md");
  });

  it("leaves the tab of the whole graph alone", () => {
    assert.equal(movedTab(GRAPH_TAB, "notes/a.md", "notes/c.md"), GRAPH_TAB);
  });
});

describe("the name the user types", () => {
  it("keeps the folder of the entry", () => {
    assert.deepEqual(renamedPath("notes/a.md", "c", true), { ok: true, path: "notes/c.md" });
    assert.deepEqual(renamedPath("a.md", "c", true), { ok: true, path: "c.md" });
  });

  it("adds the extension of a note", () => {
    assert.deepEqual(renamedPath("notes/a.md", "Идея", true), { ok: true, path: "notes/Идея.md" });
  });

  it("keeps an extension the user typed", () => {
    assert.deepEqual(renamedPath("notes/a.md", "Идея.md", true), { ok: true, path: "notes/Идея.md" });
    assert.deepEqual(renamedPath("notes/a.md", "Идея.MD", true), { ok: true, path: "notes/Идея.MD" });
  });

  it("leaves a folder and another file without an extension of their own", () => {
    assert.deepEqual(renamedPath("notes/old", "new", false), { ok: true, path: "notes/new" });
    assert.deepEqual(renamedPath("board/idea.canvas", "plan", false), { ok: true, path: "board/plan" });
  });

  it("trims the spaces around the name", () => {
    assert.deepEqual(renamedPath("notes/a.md", "  c  ", true), { ok: true, path: "notes/c.md" });
  });

  it("refuses an empty name", () => {
    assert.deepEqual(renamedPath("notes/a.md", "   ", true), {
      ok: false,
      error: "Имя не может быть пустым",
    });
  });

  it("refuses the characters a name cannot hold", () => {
    for (const name of ["a/b", "a\\b", "a:b", "a*b", "a?b", 'a"b', "a<b", "a>b", "a|b", "a#b", "a^b", "a[b", "a]b"]) {
      const answer = renamedPath("notes/a.md", name, true);
      assert.equal(answer.ok, false, name);
    }
  });

  it("refuses a name that starts or ends with a dot", () => {
    assert.deepEqual(renamedPath("notes/a.md", ".hidden", true), {
      ok: false,
      error: "Имя не может начинаться с точки",
    });
    assert.deepEqual(renamedPath("notes/a.md", "..", true), {
      ok: false,
      error: "Имя не может начинаться с точки",
    });
    assert.deepEqual(renamedPath("notes/a.md", "a.", true), {
      ok: false,
      error: "Имя не может заканчиваться точкой",
    });
  });
});
