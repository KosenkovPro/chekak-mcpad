/**
 * The breadcrumbs of the editor.
 *
 * The row stands above the note, on the background of the editor, so the
 * active tab flows into it. On the left it holds the steps of the history and
 * the name of the note, on the right the switch of the editor mode and the
 * menu of the note.
 */

import { useState } from "react";

import { Icon } from "./Icon.tsx";
import { Menu } from "./Menu.tsx";
import type { MenuItem } from "./Menu.tsx";

export interface BreadcrumbsProps {
  /** The name of the note in front of the user. */
  title: string;
  /** Whether there is a place to go back to. */
  canGoBack: boolean;
  /** Whether there is a place to go forward to. */
  canGoForward: boolean;
  /** The user wants to go one step back. */
  onBack: () => void;
  /** The user wants to go one step forward. */
  onForward: () => void;
  /** Whether the editor shows the source of the note. */
  sourceMode: boolean;
  /** The user wants to switch the mode of the editor. */
  onToggleMode: () => void;
  /** Whether the editor numbers its lines. */
  lineNumbers: boolean;
  /** The user wants to switch the numbers of the lines on or off. */
  onToggleLineNumbers: () => void;
  /** The actions of the menu of the note. */
  menu: MenuItem[];
  /** The user wants to see every command. */
  onOpenPalette: () => void;
}

/** The breadcrumbs of the editor. */
export function Breadcrumbs({
  title,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  sourceMode,
  onToggleMode,
  lineNumbers,
  onToggleLineNumbers,
  menu,
  onOpenPalette,
}: BreadcrumbsProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="app-breadcrumbs">
      <button
        type="button"
        className="app-crumb-arrow"
        onClick={onBack}
        disabled={!canGoBack}
        title="Назад (Alt+←)"
        aria-label="Назад"
      >
        <Icon name="back" />
      </button>
      <button
        type="button"
        className="app-crumb-arrow"
        onClick={onForward}
        disabled={!canGoForward}
        title="Вперёд (Alt+→)"
        aria-label="Вперёд"
      >
        <Icon name="forward" />
      </button>
      <span className="app-crumb-title">{title}</span>

      <button
        type="button"
        className="app-crumb-mode"
        onClick={onToggleMode}
        aria-pressed={sourceMode}
        title={sourceMode ? "Предпросмотр (Ctrl+E)" : "Исходный текст (Ctrl+E)"}
      >
        <Icon name={sourceMode ? "book" : "code-wide"} />
      </button>
      <button
        type="button"
        className="app-crumb-numbers"
        onClick={onToggleLineNumbers}
        aria-pressed={lineNumbers}
        title={lineNumbers ? "Скрыть нумерацию строк" : "Показать нумерацию строк"}
        aria-label="Нумерация строк"
      >
        <Icon name="line-numbers" />
      </button>
      <div className="app-menu-anchor">
        <button
          type="button"
          className="app-crumb-menu"
          onClick={() => setMenuOpen((current) => !current)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Меню заметки"
          aria-label="Меню заметки"
        >
          <Icon name="dots" />
        </button>
        {menuOpen && (
          <Menu
            label="Меню заметки"
            items={[
              ...menu,
              { id: "palette", title: "Все команды (Ctrl+P)", run: onOpenPalette },
            ]}
            onClose={() => setMenuOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
