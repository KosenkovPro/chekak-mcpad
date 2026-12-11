/**
 * The quick switcher.
 *
 * It opens any note, any canvas or any other file of the vault with a few
 * letters, and it creates a note that does not exist yet.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import type { VaultFile } from "../bridge/types.ts";
import { Icon } from "./Icon.tsx";
import { fuzzyRank } from "../workspace/fuzzy.ts";
import { noteName } from "../workspace/markdown.ts";

export interface QuickSwitcherProps {
  /** Whether the window is open. */
  open: boolean;
  /** Every file of the vault. */
  files: VaultFile[];
  /** The user closed the window. */
  onClose: () => void;
  /** The user picked a file. */
  onOpen: (path: string) => void;
  /** The user wants a new note with this name. */
  onCreate: (name: string) => void;
}

/** The quick switcher of the working space. */
export function QuickSwitcher({ open, files, onClose, onOpen, onCreate }: QuickSwitcherProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement | null>(null);

  const ranked = useMemo(
    () => fuzzyRank(query, files, (file) => `${file.path} ${noteName(file.path)}`),
    [files, query],
  );

  const exact = files.some((file) => noteName(file.path) === query.trim());
  const canCreate = query.trim().length > 0 && !exact;
  const items = ranked.slice(0, 50);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelected(0);
    input.current?.focus();
  }, [open]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  if (!open) return null;

  const choose = (index: number) => {
    if (canCreate && index === 0) {
      onCreate(query.trim());
      return;
    }
    const entry = items[index - (canCreate ? 1 : 0)];
    if (entry) onOpen(entry.item.path);
  };

  return (
    <div className="app-modal" role="dialog" aria-modal="true" aria-label="Быстрый переход">
      <div className="app-quick" onClick={(event) => event.stopPropagation()}>
        <div className="app-quick-input">
          <input
            ref={input}
            type="text"
            value={query}
            placeholder="Перейти к заметке или создать новую"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelected((current) => Math.min(current + 1, items.length + (canCreate ? 1 : 0) - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setSelected((current) => Math.max(current - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(selected);
              }
            }}
          />
          {query.length > 0 && (
            <button
              type="button"
              className="app-quick-clear"
              aria-label="Очистить"
              title="Очистить"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setQuery("");
                input.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>

        <ul className="app-quick-list">
          {canCreate && (
            <li>
              <button
                type="button"
                className={selected === 0 ? "is-active" : ""}
                onMouseEnter={() => setSelected(0)}
                onClick={() => choose(0)}
              >
                <Icon name="file-plus" />
                Создать заметку «{query.trim()}»
              </button>
            </li>
          )}

          {items.map((entry, index) => {
            const position = index + (canCreate ? 1 : 0);
            return (
              <li key={entry.item.path}>
                <button
                  type="button"
                  className={selected === position ? "is-active" : ""}
                  onMouseEnter={() => setSelected(position)}
                  onClick={() => choose(position)}
                  title={entry.item.path}
                >
                  <Icon name={entry.item.kind === "canvas" ? "canvas" : "note"} />
                  <span className="app-quick-path">{entry.item.path}</span>
                </button>
              </li>
            );
          })}

          {items.length === 0 && !canCreate && (
            <li className="app-quick-empty">Ничего не найдено</li>
          )}
        </ul>
      </div>
    </div>
  );
}
