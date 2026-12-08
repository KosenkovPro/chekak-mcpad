/**
 * The left sidebar.
 *
 * It holds the tree of the vault, the search over all notes, the bookmarks and
 * the tags. One mode is shown at a time, so the sidebar always stays narrow.
 */

import { useState } from "react";

import type { SearchHit, VaultFile } from "../bridge/types.ts";
import { Icon } from "./Icon.tsx";
import type { LeftMode } from "../workspace/types.ts";

export interface LeftSidebarProps {
  /** What the sidebar shows. */
  mode: LeftMode;
  /** The user picked another mode. */
  onModeChange: (mode: LeftMode) => void;
  /** Every file of the vault. */
  files: VaultFile[];
  /** The document the user looks at. */
  activePath: string | null;
  /** The user opened a file. */
  onOpen: (path: string) => void;
  /** The text of the search. */
  query: string;
  /** The user typed in the search. */
  onQueryChange: (query: string) => void;
  /** The matches of the search. */
  hits: SearchHit[];
  /** The search is running. */
  searching: boolean;
  /** The user asked for the search. */
  onSearch: () => void;
  /** The notes the user marked. */
  bookmarks: string[];
  /** The user marked a note or let it go. */
  onToggleBookmark: (path: string) => void;
  /** The tags of the vault with their number of notes. */
  tags: { tag: string; count: number }[];
  /** The user wants to see the notes of a tag. */
  onTag: (tag: string) => void;
}

/** One entry of the tree of the vault. */
interface TreeEntry {
  /** The name of the folder or of the file. */
  name: string;
  /** The path relative to the vault root. */
  path: string;
  /** A folder holds other entries. */
  kind: "folder" | "note" | "canvas" | "other";
  /** The entries inside a folder. */
  children: TreeEntry[];
}

/** The icon that stands for the kind of a file. */
function iconForKind(kind: TreeEntry["kind"]): string {
  switch (kind) {
    case "folder":
      return "folder";
    case "canvas":
      return "canvas";
    case "note":
      return "note";
    default:
      return "file";
  }
}

/** Builds the tree of the vault out of the flat list of its files. */
export function buildTree(files: VaultFile[]): TreeEntry[] {
  const root: TreeEntry[] = [];

  for (const file of files) {
    const parts = file.path.split("/");
    let level = root;
    let prefix = "";

    for (const part of parts.slice(0, -1)) {
      prefix = prefix.length > 0 ? `${prefix}/${part}` : part;
      let folder = level.find((entry) => entry.kind === "folder" && entry.name === part);
      if (!folder) {
        folder = { name: part, path: prefix, kind: "folder", children: [] };
        level.push(folder);
      }
      level = folder.children;
    }

    level.push({
      name: parts[parts.length - 1],
      path: file.path,
      kind: file.kind,
      children: [],
    });
  }

  const sort = (entries: TreeEntry[]): void => {
    entries.sort((a, b) => {
      if (a.kind === "folder" && b.kind !== "folder") return -1;
      if (a.kind !== "folder" && b.kind === "folder") return 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) sort(entry.children);
  };

  sort(root);
  return root;
}

/** The modes of the sidebar with their icons. */
const MODES: { mode: LeftMode; icon: string; title: string }[] = [
  { mode: "files", icon: "folder", title: "Файлы" },
  { mode: "search", icon: "search", title: "Поиск" },
  { mode: "bookmarks", icon: "bookmark", title: "Закладки" },
  { mode: "tags", icon: "tag", title: "Теги" },
];

/** The left sidebar of the working space. */
export function LeftSidebar({
  mode,
  onModeChange,
  files,
  activePath,
  onOpen,
  query,
  onQueryChange,
  hits,
  searching,
  onSearch,
  bookmarks,
  onToggleBookmark,
  tags,
  onTag,
}: LeftSidebarProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = buildTree(files);

  const toggle = (path: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderEntries = (entries: TreeEntry[], depth: number) =>
    entries.map((entry) => {
      if (entry.kind === "folder") {
        const isCollapsed = collapsed.has(entry.path);
        return (
          <li key={entry.path}>
            <button
              type="button"
              className="app-tree-dir"
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
              onClick={() => toggle(entry.path)}
              title={entry.path}
            >
              <Icon name={isCollapsed ? "chevron-right" : "chevron-left"} />
              <Icon name="folder" />
              {entry.name}
            </button>
            {!isCollapsed && <ul className="app-tree-files">{renderEntries(entry.children, depth + 1)}</ul>}
          </li>
        );
      }

      const isBookmark = bookmarks.includes(entry.path);
      return (
        <li key={entry.path}>
          <button
            type="button"
            className={`app-tree-file${entry.path === activePath ? " is-active" : ""}`}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            onClick={() => onOpen(entry.path)}
            onAuxClick={(event) => {
              if (event.button === 1) onToggleBookmark(entry.path);
            }}
            title={entry.path}
          >
            <Icon name={iconForKind(entry.kind)} title={entry.kind} />
            <span className="app-tree-name">{entry.name}</span>
          </button>
          <button
            type="button"
            className={`app-tree-bookmark${isBookmark ? " is-active" : ""}`}
            onClick={() => onToggleBookmark(entry.path)}
            aria-label={isBookmark ? `Убрать из закладок ${entry.name}` : `В закладки ${entry.name}`}
            title={isBookmark ? "Убрать из закладок" : "В закладки"}
          >
            <Icon name="bookmark" />
          </button>
        </li>
      );
    });

  return (
    <aside className="app-sidebar app-sidebar-left">
      <div className="app-sidebar-modes" role="tablist" aria-label="Панели слева">
        {MODES.map((entry) => (
          <button
            key={entry.mode}
            type="button"
            role="tab"
            aria-selected={mode === entry.mode}
            className={mode === entry.mode ? "is-active" : ""}
            onClick={() => onModeChange(entry.mode)}
            title={entry.title}
          >
            <Icon name={entry.icon} title={entry.title} />
          </button>
        ))}
      </div>

      {mode === "files" && (
        <div className="app-sidebar-body">
          <ul className="app-tree">{renderEntries(tree, 0)}</ul>
        </div>
      )}

      {mode === "search" && (
        <div className="app-sidebar-body">
          <div className="app-sidebar-search">
            <Icon name="search" />
            <input
              type="text"
              value={query}
              placeholder="Поиск по заметкам"
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onSearch();
              }}
            />
          </div>
          {searching && <div className="app-sidebar-note">Ищем…</div>}
          {!searching && hits.length === 0 && query.trim().length > 0 && (
            <div className="app-sidebar-note">Ничего не найдено</div>
          )}
          <ul className="app-hit-list">
            {hits.map((hit, index) => (
              <li key={`${hit.path}:${hit.line}:${index}`}>
                <button type="button" onClick={() => onOpen(hit.path)} title={hit.path}>
                  <span className="app-hit-file">
                    <Icon name="file-search" />
                    {hit.path}
                  </span>
                  <span className="app-hit-text">
                    {hit.line}: {hit.text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {mode === "bookmarks" && (
        <div className="app-sidebar-body">
          {bookmarks.length === 0 && (
            <div className="app-sidebar-note">Закладок пока нет. Средняя кнопка мыши над файлом добавляет заметку сюда.</div>
          )}
          <ul className="app-hit-list">
            {bookmarks.map((path) => (
              <li key={path}>
                <button type="button" onClick={() => onOpen(path)} title={path}>
                  <span className="app-hit-file">
                    <Icon name="bookmark" />
                    {path}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {mode === "tags" && (
        <div className="app-sidebar-body">
          {tags.length === 0 && <div className="app-sidebar-note">Тегов пока нет</div>}
          <ul className="app-hit-list">
            {tags.map((entry) => (
              <li key={entry.tag}>
                <button type="button" onClick={() => onTag(entry.tag)} title={`#${entry.tag}`}>
                  <span className="app-hit-file">
                    <Icon name="tag" />
                    #{entry.tag}
                  </span>
                  <span className="app-hit-count">{entry.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
