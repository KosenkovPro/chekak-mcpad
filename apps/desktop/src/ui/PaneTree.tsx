/**
 * The tree of panes.
 *
 * A leaf shows one document, a split holds two trees next to each other or one
 * under the other. The component only draws the tree; what a pane shows is
 * given by the caller.
 *
 * A split working space gives every pane a title of its own: the name of the
 * document and the cross that closes the pane. The menu of a pane opens with
 * the right mouse button everywhere in the pane, except in the text of the
 * editor and in the graph, which keep the menu of the browser.
 */

import type { ReactNode } from "react";

import type { PaneNode } from "../workspace/types.ts";
import { Icon } from "./Icon.tsx";

export interface PaneTreeProps {
  /** The node that is drawn. */
  node: PaneNode;
  /** The pane the user works in. */
  activePaneId: string;
  /** What a pane shows. */
  renderLeaf: (pane: { id: string; tabId: string | null }) => ReactNode;
  /** The user clicked into a pane. */
  onFocus: (paneId: string) => void;
  /** Whether the working space is split, so that every pane carries a title. */
  split?: boolean;
  /** The name of the document a pane shows. */
  paneTitle?: (pane: { id: string; tabId: string | null }) => string;
  /** The user wants a pane closed. */
  onClose?: (paneId: string) => void;
  /** The user asked for the menu of a pane, at the place of the click. */
  onMenu?: (paneId: string, x: number, y: number) => void;
}

/** The tree of panes. */
export function PaneTree({
  node,
  activePaneId,
  renderLeaf,
  onFocus,
  split,
  paneTitle,
  onClose,
  onMenu,
}: PaneTreeProps) {
  if (node.kind === "leaf") {
    return (
      <div
        className={`app-pane${node.id === activePaneId ? " is-active" : ""}`}
        onMouseDown={() => onFocus(node.id)}
        onContextMenu={(event) => {
          if (!onMenu) return;
          const target = event.target as Element | null;
          // The text of the editor and the graph keep the menu of the browser:
          // it carries the copy and the paste, which the shell has no command
          // for. The gutter and the empty room of a pane open the menu of the pane.
          if (target?.closest(".cm-content, .graph-view")) return;
          event.preventDefault();
          onMenu(node.id, event.clientX, event.clientY);
        }}
      >
        {split && (
          <div className="app-pane-title">
            <span className="app-pane-name">{paneTitle ? paneTitle(node) : ""}</span>
            <button
              type="button"
              className="app-pane-close"
              title="Закрыть панель"
              aria-label="Закрыть панель"
              onClick={() => onClose?.(node.id)}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {renderLeaf(node)}
      </div>
    );
  }

  const shared = { activePaneId, renderLeaf, onFocus, split, paneTitle, onClose, onMenu };

  return (
    <div className={`app-split app-split-${node.direction}`}>
      <PaneTree node={node.children[0]} {...shared} />
      <PaneTree node={node.children[1]} {...shared} />
    </div>
  );
}
