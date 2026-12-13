/**
 * The tree of the files of the vault.
 *
 * The tree is built out of the flat list of the files of the vault, therefore
 * the sidebar only has to draw it. The module knows nothing about the screen,
 * so the tree can be checked by the tests.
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

/**
 * Builds the tree of the vault out of the flat list of its files.
 *
 * `folders` names the folders that hold no file: a new folder is empty, and it
 * has to stand in the tree from the moment it is created.
 */
export function buildTree(files: VaultFile[], folders: string[] = []): TreeEntry[] {
  const root: TreeEntry[] = [];

  /** Walks down to the folder the parts name and returns its entries. */
  const descend = (parts: string[]): TreeEntry[] => {
    let level = root;
    let prefix = "";

    for (const part of parts) {
      prefix = prefix.length > 0 ? `${prefix}/${part}` : part;
      let folder = level.find((entry) => entry.kind === "folder" && entry.name === part);
      if (!folder) {
        folder = { name: part, path: prefix, kind: "folder", children: [] };
        level.push(folder);
      }
      level = folder.children;
    }

    return level;
  };

  for (const path of folders) {
    descend(path.split("/").filter((part) => part.length > 0));
  }

  for (const file of files) {
    const parts = file.path.split("/");
    descend(parts.slice(0, -1)).push({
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
 * The paths of every folder of the tree, at any depth.
 *
 * The sidebar collapses a folder by its path, so the list is what the shell
 * needs to collapse the whole tree at once.
 */
export function folderPaths(entries: TreeEntry[]): string[] {
  const paths: string[] = [];
  for (const entry of entries) {
    if (entry.kind !== "folder") continue;
    paths.push(entry.path, ...folderPaths(entry.children));
  }
  return paths;
}

/**
 * Whether every folder of the tree is collapsed.
 *
 * A vault without folders has nothing to fold, so its tree is never folded.
 */
export function isTreeFolded(folders: string[], collapsed: Set<string>): boolean {
  return folders.length > 0 && folders.every((path) => collapsed.has(path));
}
