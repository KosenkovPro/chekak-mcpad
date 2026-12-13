/**
 * The ribbon of icons.
 *
 * The ribbon stands at the left edge of the window under the title bar and
 * holds the actions that are not bound to a single note.
 */

import { Icon } from "./Icon.tsx";

export interface RibbonProps {
  /** The user wants to search the notes and the files. */
  onSearch: () => void;
  /** The user wants to see the graph of the vault. */
  onGraph: () => void;
  /** The user wants to see the MCP server. */
  onMcp: () => void;
  /** The user wants to divide the pane to the right. */
  onSplitColumns: () => void;
  /** The user wants to divide the pane downwards. */
  onSplitRows: () => void;
}

/** The ribbon of icons. */
export function Ribbon({
  onSearch,
  onGraph,
  onMcp,
  onSplitColumns,
  onSplitRows,
}: RibbonProps) {
  return (
    <nav className="app-ribbon" aria-label="Лента">
      <button type="button" onClick={onSearch} title="Поиск по заметкам и файлам (Ctrl+O)">
        <Icon name="search" />
      </button>
      <button type="button" onClick={onGraph} title="Граф связей (Ctrl+Shift+G)">
        <Icon name="graph" />
      </button>
      <button type="button" onClick={onMcp} title="MCP-сервер">
        <Icon name="robot" />
      </button>
      <button type="button" onClick={onSplitColumns} title="Разделить вправо (Ctrl+\)">
        <Icon name="split-columns" />
      </button>
      <button type="button" onClick={onSplitRows} title="Разделить вниз (Ctrl+Shift+\)">
        <Icon name="split-rows" />
      </button>
    </nav>
  );
}
