import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { VaultFile } from "../bridge/types.ts";
import { buildTree, folderPaths, isTreeFolded } from "./fileTree.ts";

/** A file of the vault for the tests. */
function file(path: string): VaultFile {
  return {
    path,
    name: path.split("/").pop() ?? path,
    kind: path.endsWith(".md") ? "note" : "other",
    size: 10,
  };
}

describe("the tree of the vault", () => {
  it("puts the files into their folders", () => {
    const tree = buildTree([file("notes/one.md"), file("notes/two.md"), file("readme.md")]);

    assert.equal(tree.length, 2);
    assert.equal(tree[0].kind, "folder");
    assert.equal(tree[0].name, "notes");
    assert.equal(tree[0].children.length, 2);
    assert.equal(tree[1].name, "readme.md");
  });

  it("sorts the folders before the files", () => {
    const tree = buildTree([file("readme.md"), file("notes/one.md")]);

    assert.equal(tree[0].name, "notes");
    assert.equal(tree[1].name, "readme.md");
  });

  it("lists the path of every folder, at any depth", () => {
    const tree = buildTree([
      file("notes/deep/one.md"),
      file("notes/two.md"),
      file("readme.md"),
      file("board/idea.canvas"),
    ]);

    assert.deepEqual(folderPaths(tree), ["board", "notes", "notes/deep"]);
  });

  it("lists no folder when the vault is flat", () => {
    assert.deepEqual(folderPaths(buildTree([file("readme.md")])), []);
  });

  it("shows a folder that holds no file", () => {
    const tree = buildTree([file("readme.md")], ["notes"]);

    assert.equal(tree.length, 2);
    assert.equal(tree[0].kind, "folder");
    assert.equal(tree[0].name, "notes");
    assert.equal(tree[0].children.length, 0);
    assert.deepEqual(folderPaths(tree), ["notes"]);
  });

  it("shows an empty folder inside another folder", () => {
    const tree = buildTree([file("notes/one.md")], ["notes/deep", "notes/deep/deeper"]);

    assert.deepEqual(folderPaths(tree), ["notes", "notes/deep", "notes/deep/deeper"]);
    assert.equal(tree[0].children.length, 2);
    assert.equal(tree[0].children[1].name, "one.md");
  });

  it("never doubles a folder that holds a file", () => {
    const tree = buildTree([file("notes/one.md")], ["notes", "notes/"]);

    assert.deepEqual(folderPaths(tree), ["notes"]);
    assert.equal(tree[0].children.length, 1);
  });
});

describe("the fold of the tree", () => {
  it("is folded when every folder is collapsed", () => {
    assert.equal(isTreeFolded(["notes", "notes/deep"], new Set(["notes", "notes/deep"])), true);
  });

  it("is open when a folder stands open", () => {
    assert.equal(isTreeFolded(["notes", "notes/deep"], new Set(["notes"])), false);
  });

  it("is open when no folder is collapsed", () => {
    assert.equal(isTreeFolded(["notes"], new Set()), false);
  });

  it("has nothing to fold in a flat vault", () => {
    assert.equal(isTreeFolded([], new Set()), false);
  });
});
