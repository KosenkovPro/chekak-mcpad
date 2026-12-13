/**
 * The search of the vault.
 *
 * One window answers both questions at once: which notes carry the query in
 * their name and which lines of which files hold it. The engine of the vault
 * reads the names and the text with the same matcher, a plain query or a
 * regular expression, the way `grep` reads a line.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import type { SearchReport } from "../bridge/types.ts";
import { kindOf } from "../workspace/kinds.ts";
import { highlightParts, offersNewNote, searchRows } from "../workspace/searchRows.ts";
import type { HighlightOptions, SearchRow } from "../workspace/searchRows.ts";
import { Icon } from "./Icon.tsx";

export interface SearchWindowProps {
  /** Whether the window is open. */
  open: boolean;
  /** The text of the search. */
  query: string;
  /** The user typed in the search. */
  onQueryChange: (query: string) => void;
  /** The query is a regular expression. */
  regex: boolean;
  /** The user switched the regular expressions on or off. */
  onRegexChange: (on: boolean) => void;
  /** The query is matched with the case taken into account. */
  caseSensitive: boolean;
  /** The user switched the letter case on or off. */
  onCaseChange: (on: boolean) => void;
  /** The answer of the engine. */
  report: SearchReport;
  /** The search is running. */
  searching: boolean;
  /** The reason the search failed, an empty text when it did not. */
  error: string;
  /** The user picked a file, or a line of a file. */
  onOpen: (path: string, line?: number) => void;
  /** The user wants a new note with this name. */
  onCreate: (name: string) => void;
  /** The user closed the window. */
  onClose: () => void;
}

/** The icon of a file of the answer. */
function iconOf(path: string): string {
  if (path.endsWith(".base")) return "database";
  const kind = kindOf(path);
  return kind === "note" ? "note" : kind === "canvas" ? "canvas" : "file";
}

/** A text whose matches are marked. */
function Highlighted({ text, query, options }: { text: string; query: string; options: HighlightOptions }) {
  return (
    <>
      {highlightParts(text, query, options).map((part, index) =>
        part.match ? (
          <mark key={index} className="app-search-mark">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** The search of the working space. */
export function SearchWindow({
  open,
  query,
  onQueryChange,
  regex,
  onRegexChange,
  caseSensitive,
  onCaseChange,
  report,
  searching,
  error,
  onOpen,
  onCreate,
  onClose,
}: SearchWindowProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const [selected, setSelected] = useState(0);

  const rows = useMemo(() => searchRows(report), [report]);
  const text = query.trim();
  const create = !searching && !error && offersNewNote(query, regex, report);
  const total = rows.length + (create ? 1 : 0);
  const options: HighlightOptions = { regex, caseSensitive };

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    input.current?.select();
  }, [open]);

  useEffect(() => {
    setSelected(0);
  }, [rows, create]);

  if (!open) return null;

  const choose = (index: number) => {
    if (create && index === rows.length) {
      onCreate(text);
      return;
    }
    const row = rows[index];
    if (!row) return;
    if (row.kind === "file") onOpen(row.path);
    else onOpen(row.path, row.line);
  };

  const renderRow = (row: SearchRow, index: number) => {
    const active = selected === index ? " is-active" : "";

    if (row.kind === "file") {
      return (
        <li key={`file:${row.path}`}>
          <button
            type="button"
            className={`app-search-row${active}`}
            onMouseEnter={() => setSelected(index)}
            onClick={() => choose(index)}
            title={row.path}
          >
            <Icon name={iconOf(row.path)} />
            <span className="app-search-path">
              <Highlighted text={row.path} query={text} options={options} />
            </span>
          </button>
        </li>
      );
    }

    const previous = rows[index - 1];
    const startsFile = !previous || previous.kind !== "hit" || previous.path !== row.path;

    return (
      <li key={`hit:${row.path}:${row.line}:${index}`}>
        {startsFile && (
          <div className="app-search-file">
            <Icon name={iconOf(row.path)} />
            {row.path}
          </div>
        )}
        <button
          type="button"
          className={`app-search-row app-search-hit${active}`}
          onMouseEnter={() => setSelected(index)}
          onClick={() => choose(index)}
          title={`${row.path}:${row.line}`}
        >
          <span className="app-search-line">{row.line}</span>
          <span className="app-search-text">
            <Highlighted text={row.text} query={text} options={options} />
          </span>
        </button>
      </li>
    );
  };

  const fileCount = report.files.length;
  const hitCount = report.hits.length;

  return (
    <div className="app-modal" role="dialog" aria-modal="true" aria-label="Поиск" onClick={onClose}>
      <div className="app-quick" onClick={(event) => event.stopPropagation()}>
        <div className="app-quick-input">
          <input
            ref={input}
            type="text"
            value={query}
            placeholder="Поиск по заметкам и файлам"
            spellCheck={false}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelected((current) => Math.min(current + 1, Math.max(0, total - 1)));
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
                onQueryChange("");
                input.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          )}
          <button
            type="button"
            className={`app-search-flag${regex ? " is-active" : ""}`}
            aria-pressed={regex}
            title="Регулярное выражение"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onRegexChange(!regex)}
          >
            .*
          </button>
          <button
            type="button"
            className={`app-search-flag${caseSensitive ? " is-active" : ""}`}
            aria-pressed={caseSensitive}
            title="Учитывать регистр"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onCaseChange(!caseSensitive)}
          >
            Аа
          </button>
        </div>

        <div className="app-search-body">
          {error && <div className="app-search-note is-error">{error}</div>}
          {!error && searching && rows.length === 0 && <div className="app-search-note">Ищем…</div>}
          {!error && !searching && text.length === 0 && (
            <div className="app-search-note">Введите текст или регулярное выражение</div>
          )}
          {!error && !searching && text.length > 0 && total === 0 && (
            <div className="app-search-note">Ничего не найдено</div>
          )}

          <ul className="app-quick-list">
            {fileCount > 0 && (
              <li className="app-search-caption">
                Файлы · {fileCount}
              </li>
            )}
            {rows.slice(0, fileCount).map(renderRow)}
            {hitCount > 0 && (
              <li className="app-search-caption">
                Совпадения в тексте · {hitCount}
              </li>
            )}
            {rows.slice(fileCount).map((row, index) => renderRow(row, index + fileCount))}
            {create && (
              <li>
                <button
                  type="button"
                  className={`app-search-row${selected === rows.length ? " is-active" : ""}`}
                  onMouseEnter={() => setSelected(rows.length)}
                  onClick={() => choose(rows.length)}
                >
                  <Icon name="file-plus" />
                  <span className="app-search-path">Создать заметку «{text}»</span>
                </button>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
