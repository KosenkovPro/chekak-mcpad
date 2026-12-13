/**
 * The row of the vault at the bottom of the left sidebar.
 *
 * The row names the open vault. Its name and its chevron open the path of the
 * vault for editing, so the vault can be changed without leaving the window.
 * On the right the row holds the state of the MCP server and the settings:
 * the themes of the application and the section about the program.
 */

import { useEffect, useRef, useState } from "react";

import { About } from "./About.tsx";
import { Icon } from "./Icon.tsx";
import { Menu } from "./Menu.tsx";
import type { MenuItem } from "./Menu.tsx";

export interface VaultRowProps {
  /** The path of the open vault, empty when no vault is open. */
  vaultPath: string;
  /** Whether the path is being edited. */
  editing: boolean;
  /** The user wants to edit the path or to stop editing it. */
  onToggleEditing: () => void;
  /** The user asks to open the vault at the given path. */
  onOpenVault: (path: string) => void;
  /** Whether the MCP server listens and how many changes wait for the user. */
  mcp: { enabled: boolean; pending: number };
  /** The user wants to see the MCP server. */
  onMcp: () => void;
  /** The themes of the application and the one in effect. */
  themes: { name: string; active: boolean }[];
  /** The user picked a theme. */
  onTheme: (name: string) => void;
}

/** The name of the vault: the last part of its path. */
function vaultName(path: string): string {
  const parts = path.split(/[\\/]+/).filter((part) => part.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

/** The row of the vault at the bottom of the left sidebar. */
export function VaultRow({
  vaultPath,
  editing,
  onToggleEditing,
  onOpenVault,
  mcp,
  onMcp,
  themes,
  onTheme,
}: VaultRowProps) {
  const [draft, setDraft] = useState(vaultPath);
  const [menuOpen, setMenuOpen] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  // Every time the path opens for editing it starts from the current vault.
  useEffect(() => {
    if (!editing) return;
    setDraft(vaultPath);
    input.current?.focus();
    input.current?.select();
  }, [editing, vaultPath]);

  const name = vaultName(vaultPath);
  const items: MenuItem[] = themes.map((theme) => ({
    id: theme.name,
    title: theme.name,
    checked: theme.active,
    run: () => onTheme(theme.name),
  }));

  return (
    <div className="app-vault-row">
      <button
        type="button"
        className={`app-vault-chevron${editing ? " is-open" : ""}`}
        onClick={onToggleEditing}
        aria-expanded={editing}
        title={editing ? "Скрыть путь" : "Путь к хранилищу"}
        aria-label={editing ? "Скрыть путь" : "Путь к хранилищу"}
      >
        <Icon name="vault-chevron" />
      </button>

      {editing ? (
        <input
          className="app-vault-path"
          ref={input}
          type="text"
          value={draft}
          placeholder="C:\путь\к\vault"
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              const path = draft.trim();
              if (path.length > 0) onOpenVault(path);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onToggleEditing();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className={`app-vault-name${name ? "" : " is-empty"}`}
          onClick={onToggleEditing}
          title={vaultPath || "Открыть хранилище"}
        >
          {name || "Открыть хранилище"}
        </button>
      )}

      <button
        type="button"
        className={`app-vault-icon app-vault-mcp${mcp.enabled ? " is-on" : ""}`}
        onClick={onMcp}
        title={mcp.enabled ? "MCP-сервер: работает" : "MCP-сервер: выключен"}
        aria-label="MCP-сервер"
      >
        <Icon name="robot" />
        {mcp.pending > 0 && <span className="app-mcp-badge">{mcp.pending}</span>}
      </button>

      <div className="app-menu-anchor is-up">
        <button
          type="button"
          className="app-vault-icon app-vault-settings"
          onClick={() => setMenuOpen((current) => !current)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Настройки"
          aria-label="Настройки"
        >
          <Icon name="settings" />
        </button>
        {menuOpen && (
          <Menu
            label="Настройки"
            caption="Тема"
            items={items}
            footer={<About onClose={() => setMenuOpen(false)} />}
            onClose={() => setMenuOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
