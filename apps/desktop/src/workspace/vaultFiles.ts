/**
 * The files of the vault that the user sees.
 *
 * Obsidian keeps the folders and the files whose name begins with a dot out
 * of sight: the settings of the vault, the notes of the plugins and the other
 * service files stay in the vault, but they do not show up in the tree of the
 * files, in the search and in the graph. MCPad keeps the same rule, so that a
 * vault that has been used in Obsidian looks the same in both programs.
 */

/** Whether the file lies in a hidden folder or is hidden itself. */
export function isHiddenPath(path: string): boolean {
  return path
    .split("/")
    .some((part) => part.length > 1 && part.startsWith("."));
}

/** The files that the user sees, in the order they came in. */
export function visibleFiles<T extends { path: string }>(files: T[]): T[] {
  return files.filter((file) => !isHiddenPath(file.path));
}
