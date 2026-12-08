/**
 * The Markdown the vault is written in.
 *
 * The interface has to know the headings of a note, the links between the
 * notes and the tags of a note, because it shows them in the sidebars and
 * later in the graph. Everything here works on plain text and never touches
 * the file system, therefore it can be tested without a vault.
 */

/** A heading of a note. */
export interface Heading {
  /** The level of the heading, from one to six. */
  level: number;
  /** The text of the heading. */
  text: string;
  /** The line the heading stands on, counted from one. */
  line: number;
}

/** A link to another note. */
export interface WikiLink {
  /** The note the link points at. */
  target: string;
  /** The heading inside the note, if the link names one. */
  heading: string | null;
  /** The text that stands for the link, if it differs. */
  alias: string | null;
  /** The line the link stands on, counted from one. */
  line: number;
}

/** The properties of a note, written in YAML at the top of the file. */
export interface Frontmatter {
  /** The fields of the note. A field with several values holds a list. */
  fields: Record<string, string[]>;
  /** The text of the note without the properties. */
  body: string;
}

/** The lines that are inside a fenced block of code. */
function codeLines(text: string): Set<number> {
  const inside = new Set<number>();
  let fenced = false;

  text.split("\n").forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return;
    }
    if (fenced) inside.add(index);
  });

  return inside;
}

/** The headings of a note, in the order they stand in it. */
export function parseHeadings(text: string): Heading[] {
  const code = codeLines(text);
  const headings: Heading[] = [];

  text.split("\n").forEach((line, index) => {
    if (code.has(index)) return;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) return;
    headings.push({
      level: match[1].length,
      text: match[2].trim(),
      line: index + 1,
    });
  });

  return headings;
}

/** The links to other notes that a note holds. */
export function parseWikiLinks(text: string): WikiLink[] {
  const links: WikiLink[] = [];

  text.split("\n").forEach((line, index) => {
    const pattern = /\[\[([^\]]+)\]\]/g;
    let match = pattern.exec(line);
    while (match !== null) {
      const raw = match[1];
      const aliasSplit = raw.split("|");
      const target = aliasSplit[0].trim();
      const alias = aliasSplit.length > 1 ? aliasSplit.slice(1).join("|").trim() : null;
      const headingSplit = target.split("#");
      const name = headingSplit[0].trim();
      const heading = headingSplit.length > 1 ? headingSplit.slice(1).join("#").trim() : null;

      links.push({
        target: name,
        heading: heading && heading.length > 0 ? heading : null,
        alias: alias && alias.length > 0 ? alias : null,
        line: index + 1,
      });

      match = pattern.exec(line);
    }
  });

  return links;
}

/** The tags of a note, without the repetitions. */
export function parseTags(text: string): string[] {
  const code = codeLines(text);
  const tags = new Set<string>();

  text.split("\n").forEach((line, index) => {
    if (code.has(index)) return;
    // A line that starts with a hash is a heading, not a tag.
    const withoutHeading = line.replace(/^#{1,6}\s+/, "");
    const pattern = /(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}_/-]*)/gu;
    let match = pattern.exec(withoutHeading);
    while (match !== null) {
      tags.add(match[1]);
      match = pattern.exec(withoutHeading);
    }
  });

  return [...tags].sort();
}

/**
 * The properties of a note.
 *
 * Only the plain forms are understood: `key: value` and a list of values below
 * a key. A note without properties keeps its text as it is.
 */
export function parseFrontmatter(text: string): Frontmatter {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") {
    return { fields: {}, body: text };
  }

  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end < 0) {
    return { fields: {}, body: text };
  }

  const fields: Record<string, string[]> = {};
  let current: string | null = null;

  for (const line of lines.slice(1, end)) {
    const list = /^\s*-\s+(.*)$/.exec(line);
    if (list && current) {
      fields[current].push(list[1].trim());
      continue;
    }

    const pair = /^([A-Za-z0-9_\-\u0400-\u04ff]+)\s*:\s*(.*)$/.exec(line);
    if (!pair) continue;

    current = pair[1];
    const value = pair[2].trim();

    // A list can stand in one line: `tags: [one, two]`.
    if (value.startsWith("[") && value.endsWith("]")) {
      fields[current] = value
        .slice(1, -1)
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      continue;
    }

    fields[current] = value.length > 0 ? [value] : [];
  }

  return { fields, body: lines.slice(end + 1).join("\n") };
}

/** The name of a note without the directory and without the extension. */
export function noteName(path: string): string {
  const file = path.split("/").pop() ?? path;
  return file.replace(/\.[^.]+$/, "");
}
