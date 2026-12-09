import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { VaultFile } from "../bridge/types.ts";
import { buildTree, filterTree } from "./fileTree.ts";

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

  it("keeps only the files whose name holds the query", () => {
    const tree = buildTree([file("notes/one.md"), file("notes/two.md"), file("readme.md")]);

    const filtered = filterTree(tree, "one");

    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].name, "notes");
    assert.equal(filtered[0].children.length, 1);
    assert.equal(filtered[0].children[0].name, "one.md");
  });

  it("keeps the whole folder when its own name holds the query", () => {
    const tree = buildTree([file("notes/one.md"), file("notes/two.md"), file("readme.md")]);

    const filtered = filterTree(tree, "notes");

    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].children.length, 2);
  });

  it("does not care about the case of the query", () => {
    const tree = buildTree([file("notes/One.md")]);

    assert.equal(filterTree(tree, "one").length, 1);
    assert.equal(filterTree(tree, "ONE").length, 1);
  });

  it("keeps everything without a query", () => {
    const tree = buildTree([file("notes/one.md"), file("readme.md")]);

    assert.equal(filterTree(tree, "   ").length, 2);
  });

  it("finds nothing by a query of a file that is not there", () => {
    const tree = buildTree([file("notes/one.md")]);

    assert.equal(filterTree(tree, "missing").length, 0);
  });
});
