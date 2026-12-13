/**
 * The paths the working space carries when an entry of the vault is renamed.
 *
 * A rename changes the path of the entry itself and of everything inside it,
 * when it is a folder. Every part of the shell that remembers a path — a tab,
 * an open document, a pane, a bookmark, a collapsed folder, a step of the
 * history — has to follow, otherwise the interface keeps pointing at a file
 * that is gone. The rules live here, so they can be tested without a vault.
 */

import { graphTabId, localGraphPath } from "./graphTabs.ts";
import { parentFolder } from "./names.ts";

/** The path an entry has after the rename, when it is the entry or lies inside it. */
export function movedPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** The name a tab carries after the rename. */
export function movedTab(id: string, from: string, to: string): string {
  const local = localGraphPath(id);
  if (local !== null) return graphTabId("local", movedPath(local, from, to));
  return movedPath(id, from, to);
}

/** The answer of the name the user typed: the new path, or why it is refused. */
export type RenamedPath = { ok: true; path: string } | { ok: false; error: string };

/** The characters a name of a note cannot hold: those of a file and those of a wiki link. */
const FORBIDDEN = /[\\/:*?"<>|#^[\]\u0000-\u001f]/;

/**
 * The path an entry takes when the user types `typed`.
 *
 * The entry stays in its folder. A note keeps its `.md` extension, the way
 * Obsidian keeps it: the extension is added when the user does not type it.
 */
export function renamedPath(path: string, typed: string, note: boolean): RenamedPath {
  const name = typed.trim();

  if (name.length === 0) return { ok: false, error: "Имя не может быть пустым" };
  if (FORBIDDEN.test(name)) {
    return { ok: false, error: 'Имя не может содержать символы \\ / : * ? " < > | # ^ [ ]' };
  }
  if (name.startsWith(".")) return { ok: false, error: "Имя не может начинаться с точки" };
  if (name.endsWith(".")) return { ok: false, error: "Имя не может заканчиваться точкой" };

  const file = note && !/\.md$/i.test(name) ? `${name}.md` : name;
  const folder = parentFolder(path);
  return { ok: true, path: folder.length > 0 ? `${folder}/${file}` : file };
}
