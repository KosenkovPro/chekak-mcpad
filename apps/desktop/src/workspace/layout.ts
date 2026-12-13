/**
 * The tree of panes.
 *
 * The working area is a tree: a leaf shows one document, a split holds two
 * trees next to each other or one under the other. Every function here works
 * on the tree alone and returns a new tree, so the interface can keep the old
 * one for the undo and for the tests.
 */

import type { PaneNode, SplitDirection } from "./types.ts";

/** The number a name of the given kind ends with, 0 when it ends with none. */
function numberOf(id: string, prefix: string): number {
  const head = `${prefix}-`;
  if (!id.startsWith(head)) return 0;
  const tail = id.slice(head.length);
  return /^\d+$/.test(tail) ? Number.parseInt(tail, 10) : 0;
}

/** The kind of a name: everything in front of its last dash. */
function prefixOf(id: string): string {
  const dash = id.lastIndexOf("-");
  return dash > 0 ? id.slice(0, dash) : id;
}

/** The largest number the names of the given kind end with, 0 when there is none. */
function highestNumber(node: PaneNode, prefix: string): number {
  const own = numberOf(node.id, prefix);
  if (node.kind === "leaf") return own;
  return Math.max(
    own,
    highestNumber(node.children[0], prefix),
    highestNumber(node.children[1], prefix),
  );
}

/**
 * A name that no node of the tree carries.
 *
 * The name comes from the tree and not from a counter: a layout that comes
 * back from a previous run keeps the names it was saved with, and a counter
 * that starts over would hand a new pane a name another pane already holds.
 * Two panes under one name make the shell close, fill or focus the wrong one.
 */
export function nextPaneId(tree: PaneNode | null, prefix = "pane"): string {
  return `${prefix}-${tree ? highestNumber(tree, prefix) + 1 : 1}`;
}

/** A pane that shows one document, or nothing at all. */
function createLeaf(tree: PaneNode | null, tabId: string | null = null): PaneNode {
  return { kind: "leaf", id: nextPaneId(tree, "pane"), tabId };
}

/** A tree of one pane. */
export function createWorkspace(tabId: string | null = null): PaneNode {
  return createLeaf(null, tabId);
}

/**
 * Gives every node of a tree a name of its own.
 *
 * A layout saved by an older version can hold the same name twice. The first
 * node keeps its name, every later one gets a new one, so the shell can tell
 * the panes apart again.
 */
export function uniqueNames(node: PaneNode): PaneNode {
  const used = new Set<string>();

  const walk = (current: PaneNode): PaneNode => {
    let id = current.id;

    if (used.has(id)) {
      const prefix = prefixOf(id);
      let number = highestNumber(node, prefix) + 1;
      while (used.has(`${prefix}-${number}`)) number += 1;
      id = `${prefix}-${number}`;
    }

    used.add(id);
    if (current.kind === "leaf") return { ...current, id };
    return { ...current, id, children: [walk(current.children[0]), walk(current.children[1])] };
  };

  return walk(node);
}

/** The pane with the given name, if the tree holds it. */
export function findPane(node: PaneNode, id: string): PaneNode | null {
  if (node.id === id) return node;
  if (node.kind === "leaf") return null;
  return findPane(node.children[0], id) ?? findPane(node.children[1], id);
}

/**
 * Replaces the pane with the given name.
 *
 * A replacement of `null` removes the pane: a split that loses one of its
 * children collapses into the other one.
 */
function replacePane(node: PaneNode, id: string, next: PaneNode | null): PaneNode | null {
  if (node.kind === "leaf") {
    return node.id === id ? next : node;
  }

  const first = replacePane(node.children[0], id, next);
  const second = replacePane(node.children[1], id, next);

  if (first === null) return second;
  if (second === null) return first;
  return { ...node, children: [first, second] };
}

/** Every leaf of the tree, from the left to the right. */
export function leaves(node: PaneNode): PaneNode[] {
  if (node.kind === "leaf") return [node];
  return [...leaves(node.children[0]), ...leaves(node.children[1])];
}

/** The first leaf of the tree. */
export function firstLeaf(node: PaneNode): PaneNode {
  return node.kind === "leaf" ? node : firstLeaf(node.children[0]);
}

/** The pane that shows the given tab. */
export function paneOfTab(node: PaneNode, tabId: string): PaneNode | null {
  if (node.kind === "leaf") {
    return node.tabId === tabId ? node : null;
  }
  return paneOfTab(node.children[0], tabId) ?? paneOfTab(node.children[1], tabId);
}

/**
 * Splits a pane in two.
 *
 * The old pane keeps its document and becomes the first half of the split, the
 * second half starts empty.
 */
export function splitPane(
  node: PaneNode,
  id: string,
  direction: SplitDirection,
  tabId: string | null = null,
): { tree: PaneNode; paneId: string } {
  const leaf = findPane(node, id);
  const fresh = createLeaf(node, tabId);
  if (!leaf || leaf.kind !== "leaf") {
    return { tree: node, paneId: fresh.id };
  }

  const split: PaneNode = {
    kind: "split",
    id: nextPaneId(node, "split"),
    direction,
    children: [leaf, fresh],
  };

  return { tree: replacePane(node, id, split) ?? split, paneId: fresh.id };
}

/** Removes a pane. The tree is gone when the last pane is removed. */
export function closePane(node: PaneNode, id: string): PaneNode | null {
  return replacePane(node, id, null);
}

/**
 * Removes every pane but the one with the given name.
 *
 * The pane that stays keeps its document and becomes the whole working space,
 * the way it is after every other pane was closed one by one.
 */
export function keepOnlyPane(node: PaneNode, id: string): PaneNode | null {
  const kept = findPane(node, id);
  if (!kept) return null;
  return kept.kind === "leaf" ? kept : firstLeaf(kept);
}

/**
 * The pane the user works in after a pane is closed.
 *
 * The pane that follows the closed one takes its place, the last pane closes
 * onto the one before it. A pane that was not the working one leaves the
 * working pane alone, and the last pane of the working space stays.
 */
export function paneAfterClose(node: PaneNode, closedId: string, activeId: string): string {
  const next = closePane(node, closedId);
  if (!next || closedId !== activeId) return activeId;

  const index = leaves(node).findIndex((leaf) => leaf.id === closedId);
  const left = leaves(next);
  return left[Math.min(Math.max(index, 0), left.length - 1)].id;
}

/** Shows another document in a pane. */
export function setPaneTab(node: PaneNode, id: string, tabId: string | null): PaneNode {
  const leaf = findPane(node, id);
  if (!leaf || leaf.kind !== "leaf") return node;
  return replacePane(node, id, { ...leaf, tabId }) ?? node;
}

/**
 * Applies a change to the document every pane shows.
 *
 * A rename reaches the layout through this function: a pane shows a tab by
 * its path, and the path of a renamed note is another one.
 */
export function mapTabs(node: PaneNode, change: (tabId: string) => string): PaneNode {
  if (node.kind === "leaf") {
    return node.tabId === null ? node : { ...node, tabId: change(node.tabId) };
  }
  return {
    ...node,
    children: [mapTabs(node.children[0], change), mapTabs(node.children[1], change)],
  };
}

/** The tabs the panes show, without repetitions. */
export function visibleTabs(node: PaneNode): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const leaf of leaves(node)) {
    if (leaf.kind === "leaf" && leaf.tabId && !seen.has(leaf.tabId)) {
      seen.add(leaf.tabId);
      result.push(leaf.tabId);
    }
  }

  return result;
}

/**
 * Rebuilds a tree of panes from a list of tabs.
 *
 * The first tab fills the first pane, the others fill the panes of the splits.
 */
export function treeFromTabs(tabs: string[]): PaneNode {
  if (tabs.length === 0) return createLeaf(null);
  if (tabs.length === 1) return createLeaf(null, tabs[0]);

  let tree = createLeaf(null, tabs[0]);
  for (const tab of tabs.slice(1)) {
    const panes = leaves(tree);
    const last = panes[panes.length - 1];
    tree = splitPane(tree, last.id, "columns", tab).tree;
  }
  return tree;
}

/**
 * Removes the panes that show a document the vault does not hold.
 *
 * A file can vanish between two runs, and a layout can reach a working space
 * that belongs to another vault. Such panes would show nothing forever.
 */
export function pruneTree(
  node: PaneNode,
  allowed: (path: string) => boolean,
): PaneNode | null {
  if (node.kind === "leaf") {
    if (node.tabId === null || allowed(node.tabId)) return node;
    return null;
  }

  const first = pruneTree(node.children[0], allowed);
  const second = pruneTree(node.children[1], allowed);

  if (first === null) return second;
  if (second === null) return first;
  return { ...node, children: [first, second] };
}

/**
 * Puts the saved layout and the session of the previous run together.
 *
 * The saved layout wins, but it has to stay consistent with the session: an
 * empty tree, or a tree that shows no document at all, would hide every file
 * the session restores. The active document is bound to a pane when no pane
 * shows it, so the editor always opens on the file the user left behind.
 */
export function restoreTree(
  saved: PaneNode | null,
  paths: string[],
  activePaneId?: string | null,
): { tree: PaneNode; activePaneId: string } {
  const wanted = paths.filter((path) => typeof path === "string" && path.length > 0);
  const usable =
    saved && (saved.kind === "leaf" || saved.kind === "split") ? saved : null;

  // A saved layout may hold a name twice; the shell has to tell the panes apart.
  let tree = usable && leaves(usable).length > 0 ? uniqueNames(usable) : treeFromTabs(wanted);

  const activePath = wanted[0] ?? null;
  if (activePath && !paneOfTab(tree, activePath)) {
    const preferred = activePaneId ? findPane(tree, activePaneId) : null;
    const target = preferred && preferred.kind === "leaf" ? preferred : firstLeaf(tree);
    tree = setPaneTab(tree, target.id, activePath);
  }

  const shown = activePath ? paneOfTab(tree, activePath) : null;
  const preferred = activePaneId ? findPane(tree, activePaneId) : null;
  const chosen =
    (shown && shown.kind === "leaf" ? shown : null) ??
    (preferred && preferred.kind === "leaf" ? preferred : null) ??
    firstLeaf(tree);

  return { tree, activePaneId: chosen.id };
}
