/**
 * The questions the interface asks the vault.
 *
 * The search of the core answers with the lines that match. The sidebar needs
 * them grouped by the file they stand in, and it has to tell a real link from
 * a plain mention of the name of a note.
 */

import type { SearchHit } from "../bridge/types.ts";

/** The matches of a search, grouped by the file they stand in. */
export type HitsByFile = { path: string; hits: SearchHit[] }[];

/** Escapes the text so that it can be used inside a regular expression. */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Groups the matches of a search by their file. */
export function groupHits(hits: SearchHit[]): HitsByFile {
  const groups = new Map<string, SearchHit[]>();

  for (const hit of hits) {
    const bucket = groups.get(hit.path) ?? [];
    bucket.push(hit);
    groups.set(hit.path, bucket);
  }

  return [...groups.entries()].map(([path, entries]) => ({ path, hits: entries }));
}

/**
 * Whether the line holds a link to the note with the given name.
 *
 * A mention of the name alone is not a link: the note has to be written
 * between the two brackets.
 */
export function holdsLink(line: string, name: string): boolean {
  return line.includes(`[[${name}`);
}

/** The regular expression that finds the links to the note with the given name. */
export function linkPattern(name: string): string {
  return `\\[\\[${escapeRegex(name)}(?:#|\\||\\]|$)`;
}
