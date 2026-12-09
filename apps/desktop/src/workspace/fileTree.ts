/**
 * The tree of the files of the vault.
 *
 * The tree is built out of the flat list of the files of the vault, therefore
 * the sidebar only has to draw it. The module knows nothing about the screen,
 * so the tree and the filter can be checked by the tests.
 */

import type { VaultFile } from "../bridge/types.ts";

/** One entry of the tree of the vault. */
export interface TreeEntry {
  /** The name of the folder or of the file. */
  name: string;
  /** The path relative to the vault root. */
  path: string;
  /** A folder holds other entries. */
  kind: "folder" | "note" | "canvas" | "other";
  /** The entries inside a folder. */
  children: TreeEntry[];
}

/** Builds the tree of the vault out of the flat list of its files. */
export function buildTree(files: VaultFile[]): TreeEntry[] {
  const root: TreeEntry[] = [];

  for (const file of files) {
    const parts = file.path.split("/");
    let level = root;
    let prefix = "";

    for (const part of parts.slice(0, -1)) {
      prefix = prefix.length > 0 ? `${prefix}/${part}` : part;
      let folder = level.find((entry) => entry.kind === "folder" && entry.name === part);
      if (!folder) {
        folder = { name: part, path: prefix, kind: "folder", children: [] };
        level.push(folder);
      }
      level = folder.children;
    }

    level.push({
      name: parts[parts.length - 1],
      path: file.path,
      kind: file.kind,
      children: [],
    });
  }

  const sort = (entries: TreeEntry[]): void => {
    entries.sort((a, b) => {
      if (a.kind === "folder" && b.kind !== "folder") return -1;
      if (a.kind !== "folder" && b.kind === "folder") return 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) sort(entry.children);
  };

  sort(root);
  return root;
}

/**
 * Keeps only the entries whose name holds the query.
 *
 * A folder stays when its own name holds the query or when it holds a file
 * that does, therefore the way to the file is never lost.
 */
export function filterTree(entries: TreeEntry[], query: string): TreeEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;

  const result: TreeEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "folder") {
      const children = filterTree(entry.children, needle);
      if (children.length > 0) {
        result.push({ ...entry, children });
      } else if (entry.name.toLowerCase().includes(needle)) {
        result.push({ ...entry, children: entry.children });
      }
    } else if (entry.name.toLowerCase().includes(needle)) {
      result.push(entry);
    }
  }
  return result;
}
