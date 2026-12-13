/**
 * The names of the new entries of the vault.
 *
 * A new note, a new folder, a new canvas and a new database all start with a
 * name of their own and take a number as soon as the name is taken. The rule
 * lives here, so the four actions of the sidebar never invent a name twice.
 */

/**
 * Builds the path of a new entry nobody uses yet.
 *
 * The first free name is the base itself, the next ones carry a number:
 * `Без названия.md`, `Без названия 2.md`, `Без названия 3.md`. A folder is
 * empty, `taken` tells whether a path is in use.
 */
export function uniquePath(
  folder: string,
  base: string,
  extension: string,
  taken: (path: string) => boolean,
): string {
  const join = (name: string): string => (folder.length > 0 ? `${folder}/${name}` : name);

  let name = `${base}${extension}`;
  let counter = 1;
  while (taken(join(name))) {
    counter += 1;
    name = `${base} ${counter}${extension}`;
  }

  return join(name);
}

/** The folder a path stands in; the root of the vault is an empty string. */
export function parentFolder(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}
