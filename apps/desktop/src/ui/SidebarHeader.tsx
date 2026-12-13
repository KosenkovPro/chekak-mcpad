/**
 * The header of the left sidebar.
 *
 * The header holds the actions of the sidebar itself: the two modes the
 * sidebar shows from here and the chevron that hides the sidebar. The ways to
 * create an entry and to fold the tree stand above it.
 */

import { Icon } from "./Icon.tsx";
import type { LeftMode } from "../workspace/types.ts";

export interface SidebarHeaderProps {
  /** What the sidebar shows. */
  mode: LeftMode;
  /** The user wants to see the files. */
  onFiles: () => void;
  /** The user wants to see the tags. */
  onTags: () => void;
  /** The user wants to hide the sidebar. */
  onHide: () => void;
}

/** The header of the left sidebar. */
export function SidebarHeader({ mode, onFiles, onTags, onHide }: SidebarHeaderProps) {
  return (
    <div className="app-sidebar-header">
      <button
        type="button"
        className={`app-sidebar-files${mode === "files" ? " is-active" : ""}`}
        onClick={onFiles}
        title="Файлы"
      >
        <Icon name="folder" />
      </button>
      <button
        type="button"
        className={mode === "tags" ? "is-active" : undefined}
        onClick={onTags}
        title="Теги"
      >
        <Icon name="tag" />
      </button>
      <button type="button" onClick={onHide} title="Скрыть панель">
        <Icon name="sidebar-hide" />
      </button>
    </div>
  );
}
