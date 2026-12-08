/**
 * The scan of the vault.
 *
 * The tags of the notes are not stored anywhere, therefore they have to be
 * looked for in the text of the notes. The scan happens in the background and
 * only reads the files that are small enough to be read quickly.
 */

import type { VaultFile } from "../bridge/types.ts";
import { parseTags } from "./markdown.ts";

/** The biggest file the scan of the tags reads. */
export const TAG_SCAN_LIMIT = 512 * 1024;

/** A tag of the vault and the number of notes that carry it. */
export interface TagCount {
  /** The tag without the hash. */
  tag: string;
  /** How many notes carry the tag. */
  count: number;
}

/**
 * Collects the tags of the vault.
 *
 * The notes that cannot be read are left out, a broken file never stops the
 * scan of the others.
 */
export async function scanTags(
  files: VaultFile[],
  read: (path: string) => Promise<string>,
): Promise<TagCount[]> {
  const counts = new Map<string, number>();

  for (const file of files) {
    if (file.kind !== "note" || file.size > TAG_SCAN_LIMIT) continue;

    try {
      const text = await read(file.path);
      for (const tag of parseTags(text)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    } catch {
      // A file that cannot be read is simply left out.
    }
  }

  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
