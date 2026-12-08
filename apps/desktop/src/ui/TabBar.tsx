/**
 * The bar of open documents.
 *
 * A tab can be dragged to another place, pinned so that it stays at the front
 * and closed with the mouse or with the middle button.
 */

import { useState } from "react";
import type { DragEvent } from "react";

import { Icon } from "./Icon.tsx";
import type { Tab } from "../workspace/types.ts";

export interface TabBarProps {
  /** The open documents, in the order they stand in. */
  tabs: Tab[];
  /** The document the user looks at. */
  activeId: string | null;
  /** The documents that have unsaved changes. */
  dirty: Record<string, boolean>;
  /** The user picked a tab. */
  onSelect(id: string): void;
  /** The user closed a tab. */
  onClose(id: string): void;
  /** The user pinned a tab or let it go. */
  onTogglePin(id: string): void;
  /** The user dragged a tab to another place. */
  onMove(from: string, to: string): void;
  /** The user wants a new note. */
  onNew(): void;
}

/** The icon that stands for the kind of a file. */
function iconForKind(kind: string): string {
  switch (kind) {
    case "canvas":
      return "canvas";
    case "note":
      return "note";
    default:
      return "file";
  }
}

/** The icon that stands for the tab. */
function iconForTab(tab: Tab): string {
  if (tab.view === "graph" || tab.view === "local-graph") return "graph";
  return iconForKind(tab.kind);
}

/** The bar of open documents. */
export function TabBar({
  tabs,
  activeId,
  dirty,
  onSelect,
  onClose,
  onTogglePin,
  onMove,
  onNew,
}: TabBarProps) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);

  const drop = (event: DragEvent<HTMLSpanElement>, id: string) => {
    event.preventDefault();
    const from = event.dataTransfer.getData("text/mcpad-tab");
    if (from && from !== id) onMove(from, id);
    event.dataTransfer.dropEffect = "move";
    setDragging(null);
    setTarget(null);
  };

  return (
    <nav className="app-tabs" aria-label="Открытые документы">
      {tabs.map((tab) => (
        <span
          key={tab.id}
          className={[
            "app-tab",
            tab.id === activeId ? "is-active" : "",
            tab.pinned ? "is-pinned" : "",
            dragging === tab.id ? "is-dragging" : "",
            target === tab.id ? "is-drop-target" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData("text/mcpad-tab", tab.id);
            event.dataTransfer.effectAllowed = "move";
            setDragging(tab.id);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setTarget(tab.id);
          }}
          onDragLeave={() => setTarget((current) => (current === tab.id ? null : current))}
          onDrop={(event) => drop(event, tab.id)}
          onDragEnd={() => {
            setDragging(null);
            setTarget(null);
          }}
        >
          <button
            type="button"
            className="app-tab-label"
            onClick={() => onSelect(tab.id)}
            onAuxClick={(event) => {
              if (event.button === 1) onClose(tab.id);
            }}
            title={tab.id}
          >
            <Icon name={iconForTab(tab)} title={tab.kind} />
            {dirty[tab.id] && <span className="app-tab-dot">•</span>}
            <span className="app-tab-name">{tab.name}</span>
          </button>
          <button
            type="button"
            className="app-tab-pin"
            onClick={() => onTogglePin(tab.id)}
            aria-label={tab.pinned ? `Открепить ${tab.name}` : `Закрепить ${tab.name}`}
            title={tab.pinned ? "Открепить" : "Закрепить"}
          >
            <Icon name={tab.pinned ? "pin" : "pin-outline"} />
          </button>
          <button
            type="button"
            className="app-tab-close"
            onClick={() => onClose(tab.id)}
            aria-label={`Закрыть ${tab.name}`}
            title="Закрыть"
          >
            <Icon name="close" />
          </button>
        </span>
      ))}
      <button type="button" className="app-tab-new" onClick={onNew} title="Новая заметка">
        <Icon name="file-plus" />
      </button>
    </nav>
  );
}
