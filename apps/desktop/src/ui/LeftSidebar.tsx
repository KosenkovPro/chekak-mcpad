/**
 * The left sidebar.
 *
 * It holds the tree of the vault, the search over all notes, the bookmarks and
 * the tags. One mode is shown at a time, so the sidebar always stays narrow.
 * The field of the search stands above the modes: it filters the files of the
 * vault by their name at any moment.
 */

import { useMemo, useState } from "react";

import type { SearchHit, VaultFile } from "../bridge/types.ts";
import { buildTree, filterTree } from "../workspace/fileTree.ts";
import type { TreeEntry } from "../workspace/fileTree.ts";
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
  /** The text that filters the files by their name. */
  filter: string;
  /** The user typed in the filter. */
  onFilterChange: (filter: string) => void;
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

/** The modes of the sidebar with their icons. */
const MODES: { mode: LeftMode; icon: string; title: string }[] = [
  { mode: "files", icon: "folder", title: "Файлы" },
  { mode: "search", icon: "search", title: "Поиск по тексту" },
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
  filter,
  onFilterChange,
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
  const tree = useMemo(
    () => filterTree(buildTree(files), filter),
    [files, filter],
  );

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
      <div className="app-sidebar-search app-sidebar-filter">
        <Icon name="search" />
        <input
          type="text"
          value={filter}
          placeholder="Поиск файлов"
          spellCheck={false}
          onChange={(event) => onFilterChange(event.target.value)}
        />
      </div>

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
