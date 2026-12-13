/**
 * The shapes of the working space.
 *
 * The working space is what the user sees: the tabs, the panes they are
 * spread over, the two sidebars and the history of the navigation. It lives in
 * the frontend, because it is a matter of the interface alone; the vault and
 * its files stay in the core.
 */

import type { FileKind } from "../bridge/types.ts";

export type { FileKind };

/** One open document. */
export interface Tab {
  /** Path of the file, relative to the vault root. */
  id: string;
  /** Name of the file, without the directory. */
  name: string;
  /** Kind of the file. */
  kind: FileKind;
  /** Whether the tab is pinned and stays in place. */
  pinned: boolean;
  /** What the tab shows, when it shows no file. */
  view?: "graph" | "local-graph";
}

/**
 * The direction a split puts its panes in.
 *
 * `columns` puts them next to each other, `rows` puts them one under the
 * other.
 */
export type SplitDirection = "columns" | "rows";

/** A node of the tree of panes. */
export type PaneNode =
  | {
      kind: "leaf";
      id: string;
      /** The tab this pane shows, if any. */
      tabId: string | null;
    }
  | {
      kind: "split";
      id: string;
      direction: SplitDirection;
      children: [PaneNode, PaneNode];
    };

/**
 * What the left sidebar shows.
 *
 * The search has a window of its own: it answers with names and with lines,
 * which a column of 300px cannot show.
 */
export type LeftMode = "files" | "bookmarks" | "tags";

/** What the right sidebar shows. */
export type RightMode = "outline" | "backlinks" | "outgoing";

/** One step of the navigation history. */
export interface HistoryEntry {
  /** The tab the user looked at. */
  tabId: string;
  /** The pane the tab was shown in. */
  paneId: string;
}

/** An action the user can call from the command palette. */
export interface Command {
  /** Stable name of the action. */
  id: string;
  /** What the user reads. */
  title: string;
  /** Where the action belongs, shown next to the title. */
  group: string;
  /** The action itself. */
  run: () => void;
}
