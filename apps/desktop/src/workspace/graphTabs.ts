/**
 * The tabs that show a graph.
 *
 * A graph stands in a tab like a note does. The tab of the whole vault has
 * its own name, the tab of the local graph carries the note it belongs to.
 */

/** The tab of the graph of the whole vault. */
export const GRAPH_TAB = "@graph";

/** The beginning of the name of the tab of a local graph. */
export const LOCAL_GRAPH_PREFIX = "@local:";

/** The name of the tab of the graph of the whole vault. */
export const GRAPH_TAB_NAME = "Граф";

/** The name of the tab of the local graph. */
export const LOCAL_GRAPH_NAME = "Локальный граф";

/** Does the tab show a graph? */
export function isGraphTab(id: string | null | undefined): boolean {
  if (!id) return false;
  return id === GRAPH_TAB || id.startsWith(LOCAL_GRAPH_PREFIX);
}

/** The name of the tab of a graph. */
export function graphTabId(scope: "global" | "local", path?: string | null): string {
  if (scope === "local" && path) return `${LOCAL_GRAPH_PREFIX}${path}`;
  return GRAPH_TAB;
}

/** The note the local graph belongs to. */
export function localGraphPath(id: string | null | undefined): string | null {
  if (!id || !id.startsWith(LOCAL_GRAPH_PREFIX)) return null;
  return id.slice(LOCAL_GRAPH_PREFIX.length);
}
