/**
 * The actions of the vault at the top of the left sidebar.
 *
 * The four ways to create an entry stand on the left: a note, a folder, a
 * canvas and a database. The two ways to fold the tree of the files stand on
 * the right.
 */

import { Icon } from "./Icon.tsx";

export interface SidebarActionsProps {
  /** The user wants a new note. */
  onNewNote: () => void;
  /** The user wants a new folder. */
  onNewFolder: () => void;
  /** The user wants a new canvas. */
  onNewCanvas: () => void;
  /** The user wants a new database. */
  onNewBase: () => void;
  /** The user wants every folder of the tree opened. */
  onExpandAll: () => void;
  /** The user wants every folder of the tree collapsed. */
  onCollapseAll: () => void;
}

/** The actions of the left sidebar. */
export function SidebarActions({
  onNewNote,
  onNewFolder,
  onNewCanvas,
  onNewBase,
  onExpandAll,
  onCollapseAll,
}: SidebarActionsProps) {
  return (
    <div className="app-sidebar-actions">
      <button type="button" onClick={onNewNote} title="Новая заметка" aria-label="Новая заметка">
        <Icon name="new-note" />
      </button>
      <button type="button" onClick={onNewFolder} title="Новая папка" aria-label="Новая папка">
        <Icon name="folder-plus" />
      </button>
      <button type="button" onClick={onNewCanvas} title="Новый холст" aria-label="Новый холст">
        <Icon name="canvas" />
      </button>
      <button
        type="button"
        onClick={onNewBase}
        title="Создать базу данных"
        aria-label="Создать базу данных"
      >
        <Icon name="database" />
      </button>
      <span className="app-sidebar-fold">
        <button type="button" onClick={onExpandAll} title="Развернуть всё" aria-label="Развернуть всё">
          <Icon name="expand-all" />
        </button>
        <button type="button" onClick={onCollapseAll} title="Свернуть всё" aria-label="Свернуть всё">
          <Icon name="collapse-all" />
        </button>
      </span>
    </div>
  );
}
