/**
 * The rows of the answer of the search.
 *
 * The engine answers with the names of the files and with the lines that hold
 * the query. The window shows the names first and the lines after them: a
 * reader looks for a note and then for a place inside a note.
 */

import type { SearchReport } from "../bridge/types.ts";
import { escapeRegex } from "./query.ts";

/** One row the user can choose. */
export type SearchRow =
  | { kind: "file"; path: string }
  | { kind: "hit"; path: string; line: number; text: string };

/** The rows of the answer: the names first, the lines after them. */
export function searchRows(report: SearchReport): SearchRow[] {
  return [
    ...report.files.map((path) => ({ kind: "file" as const, path })),
    ...report.hits.map((hit) => ({
      kind: "hit" as const,
      path: hit.path,
      line: hit.line,
      text: hit.text,
    })),
  ];
}

/**
 * Whether the search offers a new note with the name the user typed.
 *
 * The offer stands when nothing was found: a note of that name would have
 * come up as a name. An expression is never a name, so the offer is made for a
 * plain query only.
 */
export function offersNewNote(query: string, regex: boolean, report: SearchReport): boolean {
  return !regex && query.trim().length > 0 && report.files.length === 0 && report.hits.length === 0;
}

/** A piece of a text: the text itself and whether the query matched it. */
export interface TextPart {
  text: string;
  match: boolean;
}

/** How a query is read when a text is highlighted. */
export interface HighlightOptions {
  /** The query is a regular expression. */
  regex: boolean;
  /** The query is matched with the case taken into account. */
  caseSensitive: boolean;
}

/** The most matches a text is cut into. */
const PART_LIMIT = 200;

/**
 * Splits a text into the pieces the query matches and the pieces it does not.
 *
 * A plain query is matched literally. An expression the browser cannot compile
 * leaves the text alone: the engine of the vault decides what matches, the
 * highlight is only a hint.
 */
export function highlightParts(
  text: string,
  query: string,
  options: HighlightOptions,
): TextPart[] {
  if (query.length === 0 || text.length === 0) return [{ text, match: false }];

  const source = options.regex ? query : escapeRegex(query);
  let pattern: RegExp;
  try {
    pattern = new RegExp(source, `g${options.caseSensitive ? "" : "i"}`);
  } catch {
    return [{ text, match: false }];
  }

  const parts: TextPart[] = [];
  let cursor = 0;
  let found = 0;
  let match = pattern.exec(text);

  while (match !== null && found < PART_LIMIT) {
    if (match[0].length > 0) {
      if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index), match: false });
      parts.push({ text: match[0], match: true });
      cursor = match.index + match[0].length;
      found += 1;
    } else {
      // An expression that matches an empty string would never move on.
      pattern.lastIndex += 1;
    }
    match = pattern.exec(text);
  }

  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts.length > 0 ? parts : [{ text, match: false }];
}
