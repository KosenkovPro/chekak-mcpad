/**
 * The body of the left sidebar.
 *
 * It holds the tree of the vault, the bookmarks and the tags. One mode is
 * shown at a time, so the sidebar always stays narrow. The search has a window
 * of its own: it answers with names and with lines, which a narrow column
 * cannot show. The actions above the body and the row of the vault below it
 * belong to the shell; this component draws the mode the user is looking at.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import type { VaultFile } from "../bridge/types.ts";
import { buildTree } from "../workspace/fileTree.ts";
import type { TreeEntry } from "../workspace/fileTree.ts";
import { noteName } from "../workspace/markdown.ts";
import { parentFolder } from "../workspace/names.ts";
import { Icon } from "./Icon.tsx";
import type { LeftMode } from "../workspace/types.ts";

export interface LeftSidebarProps {
  /** What the sidebar shows. */
  mode: LeftMode;
  /** Every file of the vault. */
  files: VaultFile[];
  /** The folders of the vault that hold no file. */
  folders: string[];
  /** The document the user looks at. */
  activePath: string | null;
  /** The user opened a file. */
  onOpen: (path: string) => void;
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
  /** The entry whose name is being typed, if any. */
  renaming: string | null;
  /** The user confirmed a new name for the entry. */
  onRename: (path: string, name: string) => void;
  /** The user let the old name of the entry stand. */
  onRenameCancel: () => void;
}

interface RenameFieldProps {
  /** The name the field starts with. */
  initial: string;
  /** How far from the left edge the field stands. */
  indent: number;
  /** The user confirmed the name. */
  onCommit: (name: string) => void;
  /** The user let the old name stand. */
  onCancel: () => void;
}

/**
 * The field that takes the new name of an entry, in the place of its row.
 *
 * Enter and a click elsewhere confirm the name, Escape lets the old one stand.
 * The field answers once, whatever comes first: a click outside of it both
 * takes the focus away and ends the rename.
 */
function RenameField({ initial, indent, onCommit, onCancel }: RenameFieldProps) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(value);
    else onCancel();
  };

  return (
    <div className="app-tree-rename" style={{ paddingLeft: `${indent}px` }}>
      <input
        ref={input}
        type="text"
        value={value}
        aria-label="Новое имя"
        spellCheck={false}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            finish(false);
          }
        }}
        onBlur={() => finish(true)}
      />
    </div>
  );
}

/** The body of the left sidebar. */
export function LeftSidebar({
  mode,
  files,
  folders,
  activePath,
  onOpen,
  bookmarks,
  onToggleBookmark,
  tags,
  onTag,
  collapsed,
  onToggleCollapse,
  renaming,
  onRename,
  onRenameCancel,
}: LeftSidebarProps) {
  const tree = useMemo(() => buildTree(files, folders), [files, folders]);

  const renderEntries = (entries: TreeEntry[], depth: number) =>
    entries.map((entry) => {
      if (entry.kind === "folder") {
        const isCollapsed = collapsed.has(entry.path);
        const field = (
          <RenameField
            initial={entry.name}
            indent={depth * 12 + 24}
            onCommit={(name) => onRename(entry.path, name)}
            onCancel={onRenameCancel}
          />
        );
        return (
          <li key={entry.path}>
            {renaming === entry.path ? (
              field
            ) : (
              <button
                type="button"
                className="app-tree-dir"
                style={{ paddingLeft: `${depth * 12 + 4}px` }}
                onClick={() => onToggleCollapse(entry.path)}
                title={entry.path}
                // The menu of the sidebar creates its entries in the folder the
                // user clicked on, and renames the entry itself.
                data-folder={entry.path}
                data-entry={entry.path}
              >
                <Icon name={isCollapsed ? "chevron-right" : "chevron-down"} />
                {entry.name}
              </button>
            )}
            {!isCollapsed && <ul className="app-tree-files">{renderEntries(entry.children, depth + 1)}</ul>}
          </li>
        );
      }

      const isBookmark = bookmarks.includes(entry.path);
      // A note shows no extension, every other file keeps its own.
      const name = entry.kind === "note" ? noteName(entry.path) : entry.name;
      if (renaming === entry.path) {
        return (
          <li key={entry.path}>
            <RenameField
              initial={name}
              indent={depth * 12 + 24}
              onCommit={(next) => onRename(entry.path, next)}
              onCancel={onRenameCancel}
            />
          </li>
        );
      }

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
            data-folder={parentFolder(entry.path)}
            data-entry={entry.path}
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
