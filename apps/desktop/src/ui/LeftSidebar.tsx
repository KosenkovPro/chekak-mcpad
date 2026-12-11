/**
 * The body of the left sidebar.
 *
 * It holds the tree of the vault, the search over all notes, the bookmarks and
 * the tags. One mode is shown at a time, so the sidebar always stays narrow.
 * The header above the body and the row of the vault below it belong to the
 * shell; this component draws the mode the user is looking at.
 */

import { useMemo } from "react";

import type { SearchHit, VaultFile } from "../bridge/types.ts";
import { buildTree } from "../workspace/fileTree.ts";
import type { TreeEntry } from "../workspace/fileTree.ts";
import { noteName } from "../workspace/markdown.ts";
import { Icon } from "./Icon.tsx";
import type { LeftMode } from "../workspace/types.ts";

export interface LeftSidebarProps {
  /** What the sidebar shows. */
  mode: LeftMode;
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
  /** The folders of the tree that are collapsed. */
  collapsed: Set<string>;
  /** The user collapsed a folder or opened it. */
  onToggleCollapse: (path: string) => void;
}

/** The body of the left sidebar. */
export function LeftSidebar({
  mode,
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
  collapsed,
  onToggleCollapse,
}: LeftSidebarProps) {
  const tree = useMemo(() => buildTree(files), [files]);

  const renderEntries = (entries: TreeEntry[], depth: number) =>
    entries.map((entry) => {
      if (entry.kind === "folder") {
        const isCollapsed = collapsed.has(entry.path);
        return (
          <li key={entry.path}>
            <button
              type="button"
              className="app-tree-dir"
              style={{ paddingLeft: `${depth * 12 + 4}px` }}
              onClick={() => onToggleCollapse(entry.path)}
              title={entry.path}
            >
              <Icon name={isCollapsed ? "chevron-right" : "chevron-down"} />
              {entry.name}
            </button>
            {!isCollapsed && <ul className="app-tree-files">{renderEntries(entry.children, depth + 1)}</ul>}
          </li>
        );
      }

      const isBookmark = bookmarks.includes(entry.path);
      // A note shows no extension, every other file keeps its own.
      const name = entry.kind === "note" ? noteName(entry.path) : entry.name;
      return (
        <li key={entry.path}>
          <button
            type="button"
            className={`app-tree-file${entry.path === activePath ? " is-active" : ""}`}
            style={{ paddingLeft: `${depth * 12 + 24}px` }}
            onClick={() => onOpen(entry.path)}
            onAuxClick={(event) => {
              if (event.button === 1) onToggleBookmark(entry.path);
            }}
            title={entry.path}
          >
            <span className="app-tree-name">{name}</span>
          </button>
          <button
            type="button"
            className={`app-tree-bookmark${isBookmark ? " is-active" : ""}`}
            onClick={() => onToggleBookmark(entry.path)}
            aria-label={isBookmark ? `Убрать из закладок ${name}` : `В закладки ${name}`}
            title={isBookmark ? "Убрать из закладок" : "В закладки"}
          >
            <Icon name="bookmark" />
          </button>
        </li>
      );
    });

  return (
    <div className="app-sidebar-body">
      {mode === "files" && <ul className="app-tree">{renderEntries(tree, 0)}</ul>}

      {mode === "search" && (
        <>
          <div className="app-sidebar-search">
            <Icon name="search" />
            <input
              type="text"
              value={query}
              placeholder="Поиск по заметкам"
              spellCheck={false}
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
        </>
      )}

      {mode === "bookmarks" && (
        <>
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
        </>
      )}

      {mode === "tags" && (
        <>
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
        </>
      )}
    </div>
  );
}
