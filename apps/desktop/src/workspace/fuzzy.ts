/**
 * The fuzzy search of the quick switcher and the command palette.
 *
 * The search looks for the letters of the query in the target, in the order
 * they are written, and prefers the targets where the letters follow each
 * other and start a word.
 */

/** The result of a fuzzy search. */
export interface FuzzyMatch {
  /** How well the target fits the query. A bigger number is better. */
  score: number;
  /** The places of the target that the query matched. */
  positions: number[];
}

/**
 * Matches a query with a target.
 *
 * A target that does not carry every letter of the query does not match at
 * all, therefore the result is `null` and not a score of zero.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return { score: 0, positions: [] };
  }

  const haystack = target.toLowerCase();
  const positions: number[] = [];
  let score = 0;
  let previous = -1;

  for (const letter of needle) {
    const found = haystack.indexOf(letter, previous + 1);
    if (found < 0) return null;

    const startsWord = found === 0 || /[\s\-_./]/.test(haystack[found - 1]);
    score += startsWord ? 12 : 4;
    if (previous >= 0 && found === previous + 1) {
      score += 8;
    }

    positions.push(found);
    previous = found;
  }

  // A short target that matches well is better than a long one.
  score += Math.max(0, 24 - target.length);

  return { score, positions };
}

/**
 * Ranks a list of targets by the query.
 *
 * The best matches come first, the targets that do not match are left out.
 */
export function fuzzyRank<T>(
  query: string,
  items: T[],
  text: (item: T) => string,
): { item: T; score: number; positions: number[] }[] {
  if (query.trim().length === 0) {
    return items.map((item) => ({ item, score: 0, positions: [] }));
  }

  return items
    .map((item) => {
      const match = fuzzyMatch(query, text(item));
      return match ? { item, score: match.score, positions: match.positions } : null;
    })
    .filter((entry): entry is { item: T; score: number; positions: number[] } => entry !== null)
    .sort((a, b) => b.score - a.score);
}
