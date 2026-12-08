/**
 * The tree of panes.
 *
 * The working area is a tree: a leaf shows one document, a split holds two
 * trees next to each other or one under the other. Every function here works
 * on the tree alone and returns a new tree, so the interface can keep the old
 * one for the undo and for the tests.
 */

import type { PaneNode, SplitDirection } from "./types.ts";

let counter = 0;

/** A name that no other pane carries. */
export function nextPaneId(prefix = "pane"): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

/** A pane that shows one document, or nothing at all. */
export function createLeaf(tabId: string | null = null): PaneNode {
  return { kind: "leaf", id: nextPaneId(), tabId };
}

/** A tree of one pane. */
export function createWorkspace(tabId: string | null = null): PaneNode {
  return createLeaf(tabId);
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
  const fresh = createLeaf(tabId);
  if (!leaf || leaf.kind !== "leaf") {
    return { tree: node, paneId: fresh.id };
  }

  const split: PaneNode = {
    kind: "split",
    id: nextPaneId("split"),
    direction,
    children: [leaf, fresh],
  };

  return { tree: replacePane(node, id, split) ?? split, paneId: fresh.id };
}

/** Removes a pane. The tree is gone when the last pane is removed. */
export function closePane(node: PaneNode, id: string): PaneNode | null {
  return replacePane(node, id, null);
}

/** Shows another document in a pane. */
export function setPaneTab(node: PaneNode, id: string, tabId: string | null): PaneNode {
  const leaf = findPane(node, id);
  if (!leaf || leaf.kind !== "leaf") return node;
  return replacePane(node, id, { ...leaf, tabId }) ?? node;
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
  if (tabs.length === 0) return createLeaf();
  if (tabs.length === 1) return createLeaf(tabs[0]);

  let tree = createLeaf(tabs[0]);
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

  let tree = usable && leaves(usable).length > 0 ? usable : treeFromTabs(wanted);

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
