/**
 * The kinds of the files of a vault.
 *
 * The vault tells the kind of a file it lists. A path that comes from
 * somewhere else, a saved session or a command line, is told by its extension.
 */

import type { FileKind } from "../bridge/types.ts";

/** The kind of a file, when the vault does not tell it. */
export function kindOf(path: string): FileKind {
  if (path.endsWith(".canvas")) return "canvas";
  if (path.endsWith(".md")) return "note";
  return "other";
}
