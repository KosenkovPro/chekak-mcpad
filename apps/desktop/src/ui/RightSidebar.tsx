/**
 * The right sidebar.
 *
 * It tells what the user needs to know about the note in front of them: the
 * headings of the note, the notes that point at it and the notes it points at.
 */

import type { SearchHit } from "../bridge/types.ts";
import { Icon } from "./Icon.tsx";
import type { Heading, WikiLink } from "../workspace/markdown.ts";
import type { RightMode } from "../workspace/types.ts";

export interface RightSidebarProps {
  /** What the sidebar shows. */
  mode: RightMode;
  /** The user picked another mode. */
  onModeChange: (mode: RightMode) => void;
  /** The headings of the note in front of the user. */
  headings: Heading[];
  /** The user wants to go to a heading. */
  onHeading: (line: number) => void;
  /** The links the note holds. */
  outgoing: WikiLink[];
  /** The notes that point at the note, with the place of the link. */
  backlinks: { path: string; hits: SearchHit[] }[];
  /** The notes that only mention the name of the note. */
  mentions: { path: string; hits: SearchHit[] }[];
  /** The user wants to open a note. */
  onOpen: (path: string) => void;
}

/** The modes of the sidebar with their icons. */
const MODES: { mode: RightMode; icon: string; title: string }[] = [
  { mode: "outline", icon: "outline", title: "Структура" },
  { mode: "backlinks", icon: "backlink", title: "Обратные ссылки" },
  { mode: "outgoing", icon: "outgoing", title: "Исходящие ссылки" },
];

/** The right sidebar of the working space. */
export function RightSidebar({
  mode,
  onModeChange,
  headings,
  onHeading,
  outgoing,
  backlinks,
  mentions,
  onOpen,
}: RightSidebarProps) {
  return (
    <aside className="app-sidebar app-sidebar-right">
      <div className="app-sidebar-modes" role="tablist" aria-label="Панели справа">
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

      <div className="app-sidebar-body">
        {mode === "outline" && (
          <>
            {headings.length === 0 && <div className="app-sidebar-note">Заголовков нет</div>}
            <ul className="app-outline">
              {headings.map((heading, index) => (
                <li key={`${heading.line}:${index}`} style={{ paddingLeft: `${(heading.level - 1) * 12}px` }}>
                  <button type="button" onClick={() => onHeading(heading.line)} title={heading.text}>
                    {heading.text}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {mode === "backlinks" && (
          <>
            {backlinks.length === 0 && mentions.length === 0 && (
              <div className="app-sidebar-note">Ссылок на эту заметку нет</div>
            )}
            {backlinks.map((entry) => (
              <div key={entry.path} className="app-backlink">
                <button type="button" className="app-backlink-file" onClick={() => onOpen(entry.path)}>
                  <Icon name="backlink" />
                  {entry.path}
                </button>
                {entry.hits.map((hit, index) => (
                  <div key={`${hit.line}:${index}`} className="app-backlink-text">
                    {hit.text}
                  </div>
                ))}
              </div>
            ))}
            {mentions.length > 0 && (
              <>
                <div className="app-sidebar-note">Упоминания без ссылки</div>
                {mentions.map((entry) => (
                  <div key={entry.path} className="app-backlink">
                    <button type="button" className="app-backlink-file" onClick={() => onOpen(entry.path)}>
                      <Icon name="file-search" />
                      {entry.path}
                    </button>
                    {entry.hits.map((hit, index) => (
                      <div key={`${hit.line}:${index}`} className="app-backlink-text">
                        {hit.text}
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {mode === "outgoing" && (
          <>
            {outgoing.length === 0 && <div className="app-sidebar-note">Ссылок на другие заметки нет</div>}
            <ul className="app-outline">
              {outgoing.map((link, index) => (
                <li key={`${link.target}:${link.line}:${index}`}>
                  <button type="button" onClick={() => onOpen(link.target)} title={link.target}>
                    <Icon name="outgoing" />
                    {link.alias ?? link.target}
                    {link.heading && <span className="app-link-heading"># {link.heading}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
