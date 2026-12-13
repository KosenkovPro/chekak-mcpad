/**
 * The words of the update of the application.
 *
 * Everything the dialog shows is derived from the answer of the shell, so the
 * rules live here and can be tested without a window.
 */

/** The size of a file in the words of the interface. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

/** The part of a checksum a person can compare at a glance. */
export function shortDigest(digest: string): string {
  const hex = digest.replace(/^sha256:/i, "");
  return hex.length > 16 ? `${hex.slice(0, 8)}…${hex.slice(-8)}` : hex;
}

/** How far a download is, in percent; `null` when the size is unknown. */
export function progressPercent(received: number, total: number | null): number | null {
  if (total === null || total <= 0) return null;
  return Math.min(100, Math.floor((received * 100) / total));
}
