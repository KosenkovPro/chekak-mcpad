/**
 * The tree of panes.
 *
 * A leaf shows one document, a split holds two trees next to each other or one
 * under the other. The component only draws the tree; what a pane shows is
 * given by the caller.
 */

import type { ReactNode } from "react";

import type { PaneNode } from "../workspace/types.ts";

export interface PaneTreeProps {
  /** The node that is drawn. */
  node: PaneNode;
  /** The pane the user works in. */
  activePaneId: string;
  /** What a pane shows. */
  renderLeaf: (pane: { id: string; tabId: string | null }) => ReactNode;
  /** The user clicked into a pane. */
  onFocus: (paneId: string) => void;
}

/** The tree of panes. */
export function PaneTree({ node, activePaneId, renderLeaf, onFocus }: PaneTreeProps) {
  if (node.kind === "leaf") {
    return (
      <div
        className={`app-pane${node.id === activePaneId ? " is-active" : ""}`}
        onMouseDown={() => onFocus(node.id)}
      >
        {renderLeaf(node)}
      </div>
    );
  }

  return (
    <div className={`app-split app-split-${node.direction}`}>
      <PaneTree
        node={node.children[0]}
        activePaneId={activePaneId}
        renderLeaf={renderLeaf}
        onFocus={onFocus}
      />
      <PaneTree
        node={node.children[1]}
        activePaneId={activePaneId}
        renderLeaf={renderLeaf}
        onFocus={onFocus}
      />
    </div>
  );
}
