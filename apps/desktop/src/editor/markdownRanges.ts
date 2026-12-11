/**
 * The syntax of a Markdown document, with exact positions.
 *
 * The editor keeps the raw text of the file as the only truth. This module
 * reads that text and tells where every piece of syntax stands: the heading
 * markers, the asterisks of an emphasis, the brackets of a link. The layer of
 * the live preview uses these positions to hide the markers and to style the
 * text, without ever changing the text itself.
 *
 * All positions are indices of the string, the same unit the editor counts in.
 * A document in UTF-8 and a document in UTF-16 therefore share one system of
 * coordinates: the first character of a line is always the character after the
 * previous line break, no matter how many bytes it takes in the file.
 */

import { frontmatterBlock } from "../workspace/markdown.ts";

/** What a piece of the syntax is. */
export type MdKind =
  | "heading"
  | "strong"
  | "emphasis"
  | "strongItalic"
  | "strike"
  | "code"
  | "link"
  | "wikilink"
  | "quote"
  | "list"
  | "checkbox"
  | "rule";

/** A part of the syntax that carries no meaning of its own. */
export interface MdMarker {
  /** Where the part starts. */
  from: number;
  /** Where the part ends. */
  to: number;
}

/** One piece of the syntax of a document. */
export interface MdRange {
  /** What the piece is. */
  kind: MdKind;
  /** Where the piece starts. */
  from: number;
  /** Where the piece ends. */
  to: number;
  /** The parts of the piece that may be hidden. */
  markers: MdMarker[];
  /** The level of a heading, from one to six. */
  level?: number;
  /** The address of a link. */
  url?: string;
  /** The name a wiki link points at. */
  target?: string;
  /** The state of a checkbox. */
  checked?: boolean;
}

/** A block of code between two fences. */
export interface MdCodeBlock {
  /** Where the code starts, without the opening fence. */
  from: number;
  /** Where the code ends, without the closing fence. */
  to: number;
  /** Where the opening fence stands. */
  openFrom: number;
  /** Where the opening fence ends. */
  openTo: number;
  /** Where the closing fence stands, minus one when the block is not closed. */
  closeFrom: number;
  /** Where the closing fence ends, minus one when the block is not closed. */
  closeTo: number;
  /** The language of the block. */
  lang: string;
}

/** The whole syntax of a document. */
export interface MdSyntax {
  /** Every piece of syntax, in the order they stand in the text. */
  ranges: MdRange[];
  /** The blocks of code of the document. */
  blocks: MdCodeBlock[];
}

/** One line of a document, with its place in the text. */
interface Line {
  from: number;
  to: number;
  text: string;
}

/** Splits a text into lines and keeps the place of every line. */
function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let from = 0;

  for (;;) {
    const breakAt = text.indexOf("\n", from);
    const raw = text.slice(from, breakAt < 0 ? text.length : breakAt);
    const withoutCarriage = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    lines.push({ from, to: from + withoutCarriage.length, text: withoutCarriage });

    if (breakAt < 0) break;
    from = breakAt + 1;
  }

  return lines;
}

/** Counts how many times a character follows itself at a place. */
function runLength(text: string, at: number, character: string): number {
  let length = 0;
  while (at + length < text.length && text[at + length] === character) length += 1;
  return length;
}

/**
 * Finds the place where a marker of emphasis ends.
 *
 * The stars of a strong marker close it, the single star closes an emphasis.
 * A run of stars belongs to the marker that lies inside it first: the star of
 * `**bold with *italic* inside**` that closes the italic is the first star of
 * the run at the end, the two stars that follow close the bold text.
 */
function findCloser(text: string, from: number, to: number, marker: string): number {
  const character = marker[0];
  const length = marker.length;
  let at = from;

  while (at < to) {
    const found = text.indexOf(character, at);
    if (found < 0 || found >= to) return -1;

    const run = runLength(text, found, character);
    if (length === 1) {
      // A single star closes an emphasis. A run of two stars belongs to a
      // strong marker that lies inside, a longer run leaves its first star to
      // the emphasis and the rest to the marker around it.
      if (run === 1 || run >= 3) return found;
    } else if (run >= length) {
      // The marker takes the last stars of the run.
      return found + run - length;
    }

    at = found + run;
  }

  return -1;
}

/** Finds the place where the label of a link ends. */
function findLabelEnd(text: string, from: number, to: number): number {
  let depth = 0;
  for (let at = from; at < to; at += 1) {
    const character = text[at];
    if (character === "\\") {
      at += 1;
      continue;
    }
    if (character === "[") depth += 1;
    else if (character === "]") {
      if (depth === 0) return at;
      depth -= 1;
    }
  }
  return -1;
}

/** Finds the place where the address of a link ends. */
function findUrlEnd(text: string, from: number, to: number): number {
  let depth = 0;
  for (let at = from; at < to; at += 1) {
    const character = text[at];
    if (character === "\\") {
      at += 1;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") {
      if (depth === 0) return at;
      depth -= 1;
    }
  }
  return -1;
}

/** Reads the inline syntax of a piece of text. */
export function scanInline(text: string, from: number, to: number): MdRange[] {
  const ranges: MdRange[] = [];
  let at = from;

  while (at < to) {
    const character = text[at];

    // An escaped character carries no meaning.
    if (character === "\\") {
      at += 2;
      continue;
    }

    // The code of a line: `text`.
    if (character === "`") {
      const length = runLength(text, at, "`");
      let closer = -1;
      let probe = at + length;
      while (probe < to) {
        const found = text.indexOf("`", probe);
        if (found < 0 || found >= to) break;
        if (runLength(text, found, "`") === length) {
          closer = found;
          break;
        }
        probe = found + 1;
      }
      if (closer >= 0) {
        ranges.push({
          kind: "code",
          from: at,
          to: closer + length,
          markers: [
            { from: at, to: at + length },
            { from: closer, to: closer + length },
          ],
        });
        at = closer + length;
        continue;
      }
      at += length;
      continue;
    }

    // The link to another note: [[name]] or [[name|alias]].
    if (character === "[" && text[at + 1] === "[") {
      const closer = text.indexOf("]]", at + 2);
      if (closer >= 0 && closer + 2 <= to) {
        const inner = text.slice(at + 2, closer);
        const pipe = inner.indexOf("|");
        const target = (pipe < 0 ? inner : inner.slice(0, pipe)).trim();
        const markers: MdMarker[] =
          pipe < 0
            ? [
                { from: at, to: at + 2 },
                { from: closer, to: closer + 2 },
              ]
            : [
                { from: at, to: at + 2 + pipe + 1 },
                { from: closer, to: closer + 2 },
              ];
        ranges.push({ kind: "wikilink", from: at, to: closer + 2, markers, target });
        at = closer + 2;
        continue;
      }
      at += 2;
      continue;
    }

    // The link to a place: [label](address).
    if (character === "[" || (character === "!" && text[at + 1] === "[")) {
      const labelStart = character === "!" ? at + 1 : at;
      const labelEnd = findLabelEnd(text, labelStart + 1, to);
      if (labelEnd > 0 && text[labelEnd + 1] === "(") {
        const urlEnd = findUrlEnd(text, labelEnd + 2, to);
        if (urlEnd > 0) {
          ranges.push({
            kind: "link",
            from: at,
            to: urlEnd + 1,
            markers: [
              { from: at, to: labelStart + 1 },
              { from: labelEnd, to: urlEnd + 1 },
            ],
            url: text.slice(labelEnd + 2, urlEnd),
          });
          ranges.push(...scanInline(text, labelStart + 1, labelEnd));
          at = urlEnd + 1;
          continue;
        }
      }
      at += character === "!" ? 2 : 1;
      continue;
    }

    // The crossed out text: ~~text~~.
    if (character === "~" && text[at + 1] === "~") {
      const closer = text.indexOf("~~", at + 2);
      if (closer >= 0 && closer + 2 <= to) {
        ranges.push({
          kind: "strike",
          from: at,
          to: closer + 2,
          markers: [
            { from: at, to: at + 2 },
            { from: closer, to: closer + 2 },
          ],
        });
        ranges.push(...scanInline(text, at + 2, closer));
        at = closer + 2;
        continue;
      }
      at += 2;
      continue;
    }

    // The bold and the italic text.
    if (character === "*" || character === "_") {
      const length = runLength(text, at, character);

      // Three stars mean a bold and an italic text at once.
      if (length >= 3) {
        const marker = character.repeat(3);
        const closer = findCloser(text, at + 3, to, marker);
        if (closer > 0) {
          ranges.push({
            kind: "strongItalic",
            from: at,
            to: closer + 3,
            markers: [
              { from: at, to: at + 3 },
              { from: closer, to: closer + 3 },
            ],
          });
          ranges.push(...scanInline(text, at + 3, closer));
          at = closer + 3;
          continue;
        }
      }

      // Two stars mean a bold text.
      if (length >= 2) {
        const marker = character.repeat(2);
        const closer = findCloser(text, at + 2, to, marker);
        if (closer > 0) {
          ranges.push({
            kind: "strong",
            from: at,
            to: closer + 2,
            markers: [
              { from: at, to: at + 2 },
              { from: closer, to: closer + 2 },
            ],
          });
          ranges.push(...scanInline(text, at + 2, closer));
          at = closer + 2;
          continue;
        }
      }

      // A single star means an italic text. An underscore inside a word does
      // not, so `some_name` stays a name.
      if (length === 1) {
        const before = at > 0 ? text[at - 1] : "";
        const after = text[at + 1] ?? "";
        const insideWord =
          character === "_" && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after);
        if (!insideWord) {
          const closer = findCloser(text, at + 1, to, character);
          if (closer > 0) {
            ranges.push({
              kind: "emphasis",
              from: at,
              to: closer + 1,
              markers: [
                { from: at, to: at + 1 },
                { from: closer, to: closer + 1 },
              ],
            });
            ranges.push(...scanInline(text, at + 1, closer));
            at = closer + 1;
            continue;
          }
        }
      }

      at += length;
      continue;
    }

    at += 1;
  }

  return ranges;
}

/** Reads the whole syntax of a document. */
export function parseMarkdown(text: string): MdSyntax {
  const ranges: MdRange[] = [];
  const blocks: MdCodeBlock[] = [];
  const lines = splitLines(text);

  // The properties of a note are YAML and not Markdown: their lines keep
  // their text, so a `---` in front of them is no horizontal rule and a `#`
  // among them is no heading.
  const properties = frontmatterBlock(text);
  let index = 0;
  if (properties) {
    while (index < lines.length && lines[index].from <= properties.to) index += 1;
  }

  while (index < lines.length) {
    const line = lines[index];

    // The block of code between two fences.
    const fence = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/.exec(line.text);
    if (fence) {
      const marker = fence[2];
      const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}[ \\t]*$`);

      let last = index + 1;
      let closer = -1;
      while (last < lines.length) {
        if (closing.test(lines[last].text)) {
          closer = last;
          break;
        }
        last += 1;
      }

      const contentFrom = index + 1 < lines.length ? lines[index + 1].from : line.to;
      let contentTo =
        closer >= 0 ? lines[closer].from : lines[lines.length - 1].to;
      // The break before the closing fence belongs to neither of them.
      if (contentTo > contentFrom && text[contentTo - 1] === "\n") contentTo -= 1;

      blocks.push({
        from: contentFrom,
        to: Math.max(contentFrom, contentTo),
        openFrom: line.from,
        openTo: line.to,
        closeFrom: closer >= 0 ? lines[closer].from : -1,
        closeTo: closer >= 0 ? lines[closer].to : -1,
        lang: fence[3].trim(),
      });

      index = closer >= 0 ? closer + 1 : lines.length;
      continue;
    }

    // The line of a horizontal rule.
    if (/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line.text)) {
      ranges.push({
        kind: "rule",
        from: line.from,
        to: line.to,
        markers: [{ from: line.from, to: line.to }],
      });
      index += 1;
      continue;
    }

    // The heading of a section.
    const heading = /^( {0,3})(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line.text);
    if (heading) {
      const hashesFrom = line.from + heading[1].length;
      const hashesTo = hashesFrom + heading[2].length;
      const spaces = /^[ \t]*/.exec(line.text.slice(heading[1].length + heading[2].length))?.[0] ?? "";
      const contentFrom = hashesTo + spaces.length;

      let contentTo = line.to;
      const trailing = /[ \t]+#+[ \t]*$/.exec(line.text);
      if (trailing) contentTo = line.from + trailing.index;

      const markers: MdMarker[] = [{ from: hashesFrom, to: contentFrom }];
      if (contentTo < line.to) markers.push({ from: contentTo, to: line.to });

      ranges.push({
        kind: "heading",
        from: contentFrom,
        to: contentTo,
        markers,
        level: heading[2].length,
      });
      ranges.push(...scanInline(text, contentFrom, contentTo));
      index += 1;
      continue;
    }

    // The line of a quote.
    const quote = /^( {0,3})(>+)([ \t]?)(.*)$/.exec(line.text);
    if (quote) {
      const markerFrom = line.from + quote[1].length;
      const afterMarkers = markerFrom + quote[2].length;
      const markerTo = afterMarkers + quote[3].length;
      const contentFrom = markerTo;

      ranges.push({
        kind: "quote",
        from: line.from,
        to: line.to,
        markers: [{ from: markerFrom, to: markerTo }],
      });
      ranges.push(...scanInline(text, contentFrom, line.to));
      index += 1;
      continue;
    }

    // The line of a list.
    const item = /^( *)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/.exec(line.text);
    if (item) {
      const markerFrom = line.from + item[1].length;
      const markerTo = markerFrom + item[2].length + item[3].length;

      ranges.push({
        kind: "list",
        from: line.from,
        to: line.to,
        markers: [{ from: markerFrom, to: markerTo }],
      });

      let contentFrom = markerTo;
      const task = /^\[([ xX])\]([ \t]+)/.exec(item[4]);
      if (task) {
        const boxFrom = contentFrom;
        const boxTo = contentFrom + 3;
        ranges.push({
          kind: "checkbox",
          from: boxFrom,
          to: boxTo,
          markers: [{ from: boxFrom, to: boxTo }],
          checked: task[1] !== " ",
        });
        contentFrom = boxTo + task[2].length;
      }

      ranges.push(...scanInline(text, contentFrom, line.to));
      index += 1;
      continue;
    }

    // A plain line of the text.
    ranges.push(...scanInline(text, line.from, line.to));
    index += 1;
  }

  return { ranges, blocks };
}
