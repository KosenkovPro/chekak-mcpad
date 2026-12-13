import assert from "node:assert/strict";
import { test } from "node:test";

import type { PaneNode } from "./types.ts";
import {
  closePane,
  createWorkspace,
  findPane,
  firstLeaf,
  keepOnlyPane,
  leaves,
  mapTabs,
  paneAfterClose,
  paneOfTab,
  pruneTree,
  restoreTree,
  setPaneTab,
  splitPane,
  treeFromTabs,
  uniqueNames,
  visibleTabs,
} from "./layout.ts";

/** A layout of two panes that carry the same name, the way an old run saved it. */
function doubledTree(): PaneNode {
  return {
    kind: "split",
    id: "split-1",
    direction: "columns",
    children: [
      { kind: "leaf", id: "pane-1", tabId: "a.md" },
      { kind: "leaf", id: "pane-1", tabId: "b.md" },
    ],
  };
}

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

test("the pane next to a closed one takes its place", () => {
  const tree = treeFromTabs(["a.md", "b.md", "c.md"]);
  const [first, second, third] = leaves(tree);

  assert.equal(paneAfterClose(tree, second.id, second.id), third.id);
  assert.equal(paneAfterClose(tree, third.id, third.id), second.id);
  assert.equal(paneAfterClose(tree, first.id, first.id), second.id);
});

test("closing another pane keeps the working pane", () => {
  const tree = treeFromTabs(["a.md", "b.md"]);
  const [first, second] = leaves(tree);

  assert.equal(paneAfterClose(tree, second.id, first.id), first.id);
});

test("the last pane of the working space stays", () => {
  const tree = createWorkspace("a.md");

  assert.equal(paneAfterClose(tree, tree.id, tree.id), tree.id);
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

test("a new pane never takes the name of another pane", () => {
  const saved = treeFromTabs(["a.md", "b.md", "c.md"]);
  const before = leaves(saved).map((leaf) => leaf.id);
  const split = splitPane(saved, before[0], "columns", "d.md");

  const after = leaves(split.tree).map((leaf) => leaf.id);
  assert.equal(new Set(after).size, after.length);
  assert.ok(!before.includes(split.paneId));
});

test("closing the new pane leaves the pane it was split from", () => {
  const saved = treeFromTabs(["a.md", "b.md"]);
  const [first] = leaves(saved);
  const split = splitPane(saved, first.id, "columns", "a.md");

  const closed = closePane(split.tree, split.paneId);
  assert.ok(closed);
  assert.equal(leaves(closed).length, 2);
  assert.deepEqual(visibleTabs(closed), ["a.md", "b.md"]);
});

test("a layout that holds a name twice gets names of its own", () => {
  const repaired = uniqueNames(doubledTree());
  const ids = leaves(repaired).map((leaf) => leaf.id);

  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids[0], "pane-1");
  assert.deepEqual(visibleTabs(repaired), ["a.md", "b.md"]);
});

test("a saved layout with a doubled name opens with names of its own", () => {
  const restored = restoreTree(doubledTree(), ["a.md", "b.md"]);
  const ids = leaves(restored.tree).map((leaf) => leaf.id);

  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(visibleTabs(restored.tree), ["a.md", "b.md"]);
});

test("closing a pane of a doubled layout closes one pane only", () => {
  const repaired = uniqueNames(doubledTree());
  const [, second] = leaves(repaired);
  const closed = closePane(repaired, second.id);

  assert.ok(closed);
  assert.equal(leaves(closed).length, 1);
  assert.deepEqual(visibleTabs(closed), ["a.md"]);
});

test("closing every pane but one leaves that pane", () => {
  const tree = treeFromTabs(["a.md", "b.md", "c.md"]);
  const [, second] = leaves(tree);

  const kept = keepOnlyPane(tree, second.id);
  assert.ok(kept);
  assert.equal(kept.kind, "leaf");
  assert.equal(kept.id, second.id);
  assert.equal(kept.kind === "leaf" ? kept.tabId : null, "b.md");
  assert.equal(leaves(kept).length, 1);
});

test("closing every pane but an unknown one leaves the panes alone", () => {
  const tree = treeFromTabs(["a.md", "b.md"]);
  assert.equal(keepOnlyPane(tree, "pane-404"), null);
});

test("a rename reaches every pane that shows the note", () => {
  const tree = treeFromTabs(["notes/a.md", "notes/b.md", "notes/a.md"]);
  const renamed = mapTabs(tree, (tabId) => (tabId === "notes/a.md" ? "notes/c.md" : tabId));

  assert.deepEqual(visibleTabs(renamed), ["notes/c.md", "notes/b.md"]);
  assert.deepEqual(
    leaves(renamed).map((leaf) => leaf.id),
    leaves(tree).map((leaf) => leaf.id),
  );
});

test("a rename leaves a pane without a document alone", () => {
  const tree = createWorkspace();
  const renamed = mapTabs(tree, () => "notes/c.md");

  assert.equal(renamed.kind === "leaf" ? renamed.tabId : "x", null);
});
