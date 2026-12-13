/**
 * The numbers the status bar shows about the note in front of the user.
 *
 * Obsidian shows the same numbers at the bottom of a note: the links that
 * point at it, the properties it declares, the words and the characters it
 * holds. The words and the characters belong to the body of the note, the
 * block of the properties is no part of them.
 */

import { parseFrontmatter } from "./markdown.ts";

/** The numbers of a note. */
export interface NoteStats {
  /** How many properties the note declares. */
  properties: number;
  /** How many words the body of the note holds. */
  words: number;
  /** How many characters the body of the note holds, without the line breaks. */
  characters: number;
}

/** A piece between two spaces. */
const FRAGMENT = /\S+/g;

/** A piece that holds a letter or a digit is a word, punctuation alone is not. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Counts the words of a text: the pieces between the spaces that hold a letter or a digit. */
export function countWords(text: string): number {
  let words = 0;
  FRAGMENT.lastIndex = 0;

  for (let match = FRAGMENT.exec(text); match !== null; match = FRAGMENT.exec(text)) {
    if (LETTER_OR_DIGIT.test(match[0])) words += 1;
  }

  return words;
}

/** Counts the characters of a text, without the line breaks. */
export function countCharacters(text: string): number {
  let characters = 0;
  for (const character of text) {
    if (character !== "\n" && character !== "\r") characters += 1;
  }
  return characters;
}

/** Counts the properties, the words and the characters of a note. */
export function noteStats(text: string): NoteStats {
  const { fields, body } = parseFrontmatter(text);
  return {
    properties: Object.keys(fields).length,
    words: countWords(body),
    characters: countCharacters(body),
  };
}
