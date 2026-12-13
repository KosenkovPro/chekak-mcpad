/**
 * The title bar of the window.
 *
 * The window has no frame of its own, so the bar carries the buttons of the
 * window: the empty parts of the bar move the window, a double click fills the
 * screen. The left part holds the buttons of the sidebars and of the vault,
 * the tabs of the editor stand in the middle, the buttons of the window stand
 * on the right. The name of the product follows the bookmarks and opens the
 * site of the product.
 */

import { useEffect, useState } from "react";
import type { MouseEvent, ReactNode } from "react";

import { bridge } from "../bridge/index.ts";
import { Icon } from "./Icon.tsx";
import { SITE_URL } from "./links.ts";

export interface TitleBarProps {
  /** Whether the left sidebar is open. */
  leftOpen: boolean;
  /** The user wants to show or hide the left sidebar. */
  onToggleLeft: () => void;
  /** Whether the path of the vault is being edited. */
  vaultEditing: boolean;
  /** The user wants to edit the path of the vault or to stop. */
  onToggleVault: () => void;
  /** Whether the window of the search is open. */
  searchActive: boolean;
  /** The user wants to search the notes and the files. */
  onSearch: () => void;
  /** Whether the left sidebar shows the bookmarks. */
  bookmarksActive: boolean;
  /** The user wants to see the bookmarks or to go back to the files. */
  onBookmarks: () => void;
  /** Whether the right sidebar is open. */
  rightOpen: boolean;
  /** The user wants to show or hide the right sidebar. */
  onToggleRight: () => void;
  /** The tabs of the editor. */
  children: ReactNode;
}

/** The three buttons of the window itself. */
function WindowButtons() {
  const [maximized, setMaximized] = useState(false);

  // The window may be maximized by the system, by a double click on the bar
  // or by the button, so the state is read from the window itself.
  useEffect(() => {
    if (bridge.kind !== "tauri") return;
    let alive = true;

    const sync = () => {
      void bridge.windowIsMaximized().then((value) => {
        if (alive) setMaximized(value);
      });
    };

    sync();
    window.addEventListener("resize", sync);
    return () => {
      alive = false;
      window.removeEventListener("resize", sync);
    };
  }, []);

  const toggle = async () => {
    await bridge.windowToggleMaximize();
    setMaximized(await bridge.windowIsMaximized());
  };

  return (
    <>
      <button
        type="button"
        className="app-window-button"
        onClick={() => void bridge.windowMinimize()}
        title="Свернуть"
        aria-label="Свернуть"
      >
        <Icon name="minimize" />
      </button>
      <button
        type="button"
        className="app-window-button"
        onClick={() => void toggle()}
        title={maximized ? "Восстановить" : "Развернуть"}
        aria-label={maximized ? "Восстановить" : "Развернуть"}
      >
        <Icon name={maximized ? "window-restore" : "maximize"} />
      </button>
      <button
        type="button"
        className="app-window-button"
        onClick={() => void bridge.windowClose()}
        title="Закрыть"
        aria-label="Закрыть"
      >
        <Icon name="close-window" />
      </button>
    </>
  );
}

/** The title bar of the window. */
export function TitleBar({
  leftOpen,
  onToggleLeft,
  vaultEditing,
  onToggleVault,
  searchActive,
  onSearch,
  bookmarksActive,
  onBookmarks,
  rightOpen,
  onToggleRight,
  children,
}: TitleBarProps) {
  const onMouseDown = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0) return;

    // The controls and the tabs keep their own clicks, the rest moves the window.
    const target = event.target as HTMLElement;
    if (target.closest("button, input, a, .app-tab")) return;

    event.preventDefault();
    if (event.detail === 2) void bridge.windowToggleMaximize();
    else void bridge.windowStartDragging();
  };

  return (
    <header className="app-titlebar" onMouseDown={onMouseDown}>
      <div className="app-titlebar-left">
        <button
          type="button"
          className="app-titlebar-panel"
          onClick={onToggleLeft}
          aria-pressed={leftOpen}
          title="Панель слева (Ctrl+B)"
        >
          <Icon name="panel-left" />
        </button>
        <div className="app-titlebar-group">
          <button
            type="button"
            className={`app-titlebar-button app-titlebar-vault${vaultEditing ? " is-active" : ""}`}
            onClick={onToggleVault}
            aria-pressed={vaultEditing}
            title="Хранилище"
          >
            <Icon name="folder" />
          </button>
          <button
            type="button"
            className={`app-titlebar-button${searchActive ? " is-active" : ""}`}
            onClick={onSearch}
            aria-pressed={searchActive}
            title="Поиск по заметкам и файлам (Ctrl+O)"
          >
            <Icon name="search" />
          </button>
          <button
            type="button"
            className={`app-titlebar-button${bookmarksActive ? " is-active" : ""}`}
            onClick={onBookmarks}
            aria-pressed={bookmarksActive}
            title="Закладки"
          >
            <Icon name="bookmark" />
          </button>
        </div>
        <button
          type="button"
          className="app-titlebar-brand"
          onClick={() => void bridge.openLink(SITE_URL)}
          title="Открыть сайт CheKak"
        >
          CheKak: MCPad
        </button>
      </div>

      <div className="app-titlebar-center">{children}</div>

      <div className="app-titlebar-right">
        <button
          type="button"
          className={`app-titlebar-side${rightOpen ? " is-active" : ""}`}
          onClick={onToggleRight}
          aria-pressed={rightOpen}
          title="Панель справа (Ctrl+J)"
        >
          <Icon name="panel-right" />
        </button>
        <WindowButtons />
      </div>
    </header>
  );
}
