import assert from "node:assert/strict";
import { test } from "node:test";

import {
  closePane,
  createWorkspace,
  findPane,
  firstLeaf,
  leaves,
  paneOfTab,
  pruneTree,
  restoreTree,
  setPaneTab,
  splitPane,
  treeFromTabs,
  visibleTabs,
} from "./layout.ts";

test("a fresh workspace is one empty pane", () => {
  const tree = createWorkspace();
  assert.equal(tree.kind, "leaf");
  assert.equal(leaves(tree).length, 1);
  assert.equal(tree.kind === "leaf" ? tree.tabId : "x", null);
});

test("a split keeps the document in the first half", () => {
  const tree = createWorkspace("notes/a.md");
  const leaf = firstLeaf(tree);
  const split = splitPane(tree, leaf.id, "columns");

  assert.equal(split.tree.kind, "split");
  assert.equal(leaves(split.tree).length, 2);
  assert.equal(paneOfTab(split.tree, "notes/a.md")?.id, leaf.id);
  assert.equal(findPane(split.tree, split.paneId)?.kind, "leaf");
});

test("a split of a split keeps both halves", () => {
  const tree = createWorkspace("a.md");
  const first = splitPane(tree, firstLeaf(tree).id, "columns");
  const second = splitPane(first.tree, first.paneId, "rows");

  assert.equal(leaves(second.tree).length, 3);

  const root = second.tree;
  assert.ok(root.kind === "split");
  assert.equal(root.direction, "columns");

  const nested = root.children[1];
  assert.ok(nested.kind === "split");
  assert.equal(nested.direction, "rows");
});

test("closing a pane collapses the split", () => {
  const tree = createWorkspace("a.md");
  const leaf = firstLeaf(tree);
  const split = splitPane(tree, leaf.id, "columns");

  const closed = closePane(split.tree, split.paneId);
  assert.ok(closed);
  assert.equal(leaves(closed).length, 1);
  assert.equal(closed.kind, "leaf");
});

test("closing the last pane leaves nothing behind", () => {
  const tree = createWorkspace("a.md");
  const closed = closePane(tree, firstLeaf(tree).id);
  assert.equal(closed, null);
});

test("a pane shows another document", () => {
  const tree = createWorkspace("a.md");
  const leaf = firstLeaf(tree);
  const changed = setPaneTab(tree, leaf.id, "b.md");

  assert.equal(paneOfTab(changed, "b.md")?.id, leaf.id);
  assert.equal(paneOfTab(changed, "a.md"), null);
});

test("the visible documents are named once", () => {
  const tree = createWorkspace("a.md");
  const split = splitPane(tree, firstLeaf(tree).id, "columns", "a.md");

  assert.deepEqual(visibleTabs(split.tree), ["a.md"]);
});

test("a tree of panes is built from a list of documents", () => {
  const tree = treeFromTabs(["a.md", "b.md", "c.md"]);
  assert.equal(leaves(tree).length, 3);
  assert.deepEqual(visibleTabs(tree), ["a.md", "b.md", "c.md"]);
});

test("a tree of panes of one document holds one pane", () => {
  const tree = treeFromTabs(["a.md"]);
  assert.equal(leaves(tree).length, 1);
  assert.deepEqual(visibleTabs(tree), ["a.md"]);
});

test("the session opens the document when no layout was saved", () => {
  const restored = restoreTree(null, ["a.md", "b.md"]);
  assert.deepEqual(visibleTabs(restored.tree), ["a.md", "b.md"]);
  assert.equal(paneOfTab(restored.tree, "a.md")?.id, restored.activePaneId);
});

test("an empty saved pane does not hide the restored document", () => {
  const saved = createWorkspace();
  const restored = restoreTree(saved, ["a.md"]);

  assert.deepEqual(visibleTabs(restored.tree), ["a.md"]);
  assert.equal(paneOfTab(restored.tree, "a.md")?.id, restored.activePaneId);
});

test("a saved layout that shows no document takes the session", () => {
  const saved = splitPane(createWorkspace(), firstLeaf(createWorkspace()).id, "columns").tree;
  const restored = restoreTree(saved, ["a.md"]);

  assert.deepEqual(visibleTabs(restored.tree), ["a.md"]);
  assert.equal(paneOfTab(restored.tree, "a.md")?.id, restored.activePaneId);
});

test("the saved layout wins when it shows the document", () => {
  const saved = createWorkspace("a.md");
  const restored = restoreTree(saved, ["a.md"]);

  assert.deepEqual(visibleTabs(restored.tree), ["a.md"]);
  assert.equal(restored.activePaneId, saved.id);
});

test("a layout without any document falls back to the session", () => {
  const restored = restoreTree(null, []);
  assert.equal(restored.tree.kind, "leaf");
  assert.equal(leaves(restored.tree).length, 1);
});

test("a pane that shows an unknown file is removed", () => {
  const tree = splitPane(createWorkspace("a.md"), firstLeaf(createWorkspace("a.md")).id, "columns", "b.md").tree;
  const pruned = pruneTree(tree, (path) => path === "a.md");

  assert.ok(pruned);
  assert.deepEqual(visibleTabs(pruned), ["a.md"]);
});

test("a pane without a document stays", () => {
  const tree = createWorkspace();
  const pruned = pruneTree(tree, () => false);

  assert.ok(pruned);
  assert.equal(pruned.kind, "leaf");
  assert.deepEqual(visibleTabs(pruned), []);
});

test("a tree of unknown files is gone", () => {
  const tree = createWorkspace("a.md");
  assert.equal(pruneTree(tree, () => false), null);
});
