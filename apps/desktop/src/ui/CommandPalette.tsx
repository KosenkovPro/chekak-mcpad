/**
 * The command palette.
 *
 * It calls every action of the interface with a few letters, so the user does
 * not have to remember where a button stands.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { Icon } from "./Icon.tsx";
import { fuzzyRank } from "../workspace/fuzzy.ts";
import type { Command } from "../workspace/types.ts";

export interface CommandPaletteProps {
  /** Whether the window is open. */
  open: boolean;
  /** The actions the user can call. */
  commands: Command[];
  /** The user closed the window. */
  onClose: () => void;
}

/** The command palette of the working space. */
export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement | null>(null);

  const ranked = useMemo(
    () => fuzzyRank(query, commands, (command) => `${command.title} ${command.group}`),
    [commands, query],
  );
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
    const command = items[index];
    if (!command) return;
    onClose();
    command.item.run();
  };

  return (
    <div className="app-modal" role="dialog" aria-modal="true" aria-label="Команды">
      <div className="app-quick" onClick={(event) => event.stopPropagation()}>
        <div className="app-quick-input">
          <input
            ref={input}
            type="text"
            value={query}
            placeholder="Выполнить команду"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelected((current) => Math.min(current + 1, items.length - 1));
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
          {items.map((entry, index) => (
            <li key={entry.item.id}>
              <button
                type="button"
                className={selected === index ? "is-active" : ""}
                onMouseEnter={() => setSelected(index)}
                onClick={() => choose(index)}
              >
                <Icon name="settings" />
                <span className="app-quick-path">{entry.item.title}</span>
                <span className="app-quick-group">{entry.item.group}</span>
              </button>
            </li>
          ))}

          {items.length === 0 && <li className="app-quick-empty">Команда не найдена</li>}
        </ul>
      </div>
    </div>
  );
}
