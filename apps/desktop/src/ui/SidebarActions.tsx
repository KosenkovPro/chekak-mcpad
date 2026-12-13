/**
 * The actions of the vault at the top of the left sidebar.
 *
 * The four ways to create an entry stand on the left: a note, a folder, a
 * canvas and a database. The one way to fold the tree of the files stands on
 * the right: it opens the tree when every folder is collapsed and collapses
 * the tree otherwise. A vault without folders shows no way to fold anything.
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
  /** Whether the vault holds folders that can be folded. */
  foldable: boolean;
  /** Whether every folder of the tree is collapsed. */
  folded: boolean;
  /** The user wants the tree folded or opened. */
  onToggleFold: () => void;
}

/** The actions of the left sidebar. */
export function SidebarActions({
  onNewNote,
  onNewFolder,
  onNewCanvas,
  onNewBase,
  foldable,
  folded,
  onToggleFold,
}: SidebarActionsProps) {
  const foldTitle = folded ? "Развернуть" : "Свернуть";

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
      {foldable && (
        <span className="app-sidebar-fold">
          <button type="button" onClick={onToggleFold} title={foldTitle} aria-label={foldTitle}>
            <Icon name={folded ? "expand-all" : "collapse-all"} />
          </button>
        </span>
      )}
    </div>
  );
}
