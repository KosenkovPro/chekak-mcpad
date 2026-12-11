import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { bridge } from "./bridge/index.ts";
import type {
  McpStatus,
  OpenDocument,
  PendingWrite,
  SearchHit,
  SessionState,
  VaultFile,
} from "./bridge/index.ts";
import { Editor } from "./editor/Editor.tsx";
import type { CursorPosition, EditorHandle } from "./editor/Editor.tsx";
import type { EditorMode } from "./editor/livePreview.ts";
import { readZoom, saveZoom } from "./editor/zoom.ts";
import { Breadcrumbs } from "./ui/Breadcrumbs.tsx";
import { CommandPalette } from "./ui/CommandPalette.tsx";
import { GraphView } from "./ui/GraphView.tsx";
import { LeftSidebar } from "./ui/LeftSidebar.tsx";
import type { MenuItem } from "./ui/Menu.tsx";
import { McpPanel } from "./ui/McpPanel.tsx";
import { PaneTree } from "./ui/PaneTree.tsx";
import { QuickSwitcher } from "./ui/QuickSwitcher.tsx";
import { Ribbon } from "./ui/Ribbon.tsx";
import { RightSidebar } from "./ui/RightSidebar.tsx";
import { SidebarHeader } from "./ui/SidebarHeader.tsx";
import { TabBar } from "./ui/TabBar.tsx";
import { TitleBar } from "./ui/TitleBar.tsx";
import { VaultRow } from "./ui/VaultRow.tsx";
import { applyTheme } from "./theme/apply.ts";
import {
  GRAPH_TAB,
  GRAPH_TAB_NAME,
  LOCAL_GRAPH_NAME,
  graphTabId,
  isGraphTab,
  localGraphPath,
} from "./workspace/graphTabs.ts";
import { buildTree, folderPaths } from "./workspace/fileTree.ts";
import {
  closePane,
  createWorkspace,
  findPane,
  firstLeaf,
  leaves,
  paneOfTab,
  pruneTree,
  restoreTree,
  setPaneTab,
  splitPane,
} from "./workspace/layout.ts";
import { noteName, parseHeadings, parseWikiLinks } from "./workspace/markdown.ts";
import { groupHits, holdsLink, linkPattern } from "./workspace/query.ts";
import type { HitsByFile } from "./workspace/query.ts";
import { scanTags } from "./workspace/scan.ts";
import type { TagCount } from "./workspace/scan.ts";
import { visibleFiles } from "./workspace/vaultFiles.ts";
import type {
  Command,
  HistoryEntry,
  LeftMode,
  PaneNode,
  RightMode,
  SplitDirection,
  Tab,
} from "./workspace/types.ts";

const AUTOSAVE_DELAY_MS = 1500;
const DRAFT_DELAY_MS = 600;

const ENCODINGS = [
  "UTF-8",
  "UTF-8 with BOM",
  "UTF-16 LE",
  "UTF-16 BE",
  "Windows-1251",
  "KOI8-R",
];

const LINE_ENDINGS = ["LF", "CRLF"];

/** The commands the menu of the note offers, in the order they stand in. */
const CRUMB_COMMANDS = [
  "save",
  "new-note",
  "split-right",
  "split-down",
  "close-pane",
  "graph",
  "local-graph",
];

/**
 * The key of the bookmarks and the layout of the working space.
 *
 * Every vault has its own key: the layout of one vault holds the panes and the
 * bookmarks of its notes, it must not leak into another vault.
 */
function workspaceKey(vault: string): string {
  return `mcpad.workspace:${vault}`;
}

/** The layout of the working space, as it is kept between the runs. */
interface WorkspaceLayout {
  /** The notes the user marked. */
  bookmarks: string[];
  /** The panes of the working space. */
  panes: PaneNode;
  /** The pane the user works in. */
  activePaneId: string;
}

/** Reads the saved layout of the working space of a vault. */
function loadLayout(vault: string): WorkspaceLayout | null {
  try {
    const raw = window.localStorage.getItem(workspaceKey(vault));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceLayout;
    if (!parsed || typeof parsed !== "object" || !parsed.panes) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Keeps the layout of the working space for the next run. */
function saveLayout(vault: string, layout: WorkspaceLayout): void {
  if (!vault) return;
  try {
    window.localStorage.setItem(workspaceKey(vault), JSON.stringify(layout));
  } catch {
    // A machine that forbids the storage still works, it just forgets the layout.
  }
}

/** The kind of a file, when the vault does not tell it. */
function kindOf(path: string): VaultFile["kind"] {
  if (path.endsWith(".canvas")) return "canvas";
  if (path.endsWith(".md")) return "note";
  return "other";
}

/** The name of a tab: a note shows no extension, every other file keeps its own. */
function tabName(path: string, kind: VaultFile["kind"]): string {
  return kind === "note" ? noteName(path) : (path.split("/").pop() ?? path);
}

/** The application shell of MCPad. */
export function App() {
  // The vault and its files.
  const [vaultPath, setVaultPath] = useState("");
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [documents, setDocuments] = useState<Record<string, OpenDocument>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});

  // The working space: the tabs, the panes and the two sidebars.
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [panes, setPanes] = useState<PaneNode>(() => createWorkspace());
  const [activePaneId, setActivePaneId] = useState<string>("");
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [leftMode, setLeftMode] = useState<LeftMode>("files");
  const [rightMode, setRightMode] = useState<RightMode>("outline");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // The windows that open over the working space.
  const [quickOpen, setQuickOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // The search and the scan of the vault.
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [backlinks, setBacklinks] = useState<HitsByFile>([]);
  const [mentions, setMentions] = useState<HitsByFile>([]);

  // The folders of the tree of the left sidebar that are collapsed.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // The path of the vault is edited in the row at the bottom of the sidebar.
  const [vaultEditing, setVaultEditing] = useState(false);

  // The mode of the editor the user looks at.
  const [editorMode, setEditorMode] = useState<EditorMode>("preview");

  // The size of the letters of the editor.
  const [zoom, setZoom] = useState<number>(() => readZoom());

  // The rest of the shell.
  const [cursor, setCursor] = useState<CursorPosition>({
    line: 1,
    column: 1,
    selected: 0,
    lines: 0,
    chars: 0,
  });
  const [themeNames, setThemeNames] = useState<string[]>([]);
  const [themeName, setThemeName] = useState("dark");
  const [focusFile, setFocusFile] = useState<string | null>(null);
  const [status, setStatus] = useState("Готово");
  const [gotoLine, setGotoLine] = useState("");
  const [mcpStatus, setMcpStatus] = useState<McpStatus>({
    enabled: false,
    url: null,
    port: null,
    token: null,
    pending: 0,
  });
  const [mcpWrites, setMcpWrites] = useState<PendingWrite[]>([]);
  const [mcpOpen, setMcpOpen] = useState(false);

  const saveTimers = useRef<Record<string, number>>({});
  const draftTimers = useRef<Record<string, number>>({});
  const restored = useRef(false);
  const editors = useRef<Record<string, EditorHandle | null>>({});
  const gotoInput = useRef<HTMLInputElement | null>(null);

  const activePane = findPane(panes, activePaneId);
  const activeTabId = activePane && activePane.kind === "leaf" ? activePane.tabId : null;
  const active = activeTabId ? documents[activeTabId] : undefined;

  const headings = useMemo(() => (active ? parseHeadings(active.text) : []), [active]);
  const outgoing = useMemo(() => (active ? parseWikiLinks(active.text) : []), [active]);

  const refreshFiles = useCallback(async () => {
    try {
      const list = await bridge.listFiles();
      const visible = visibleFiles(list);
      setFiles(visible);
      return visible;
    } catch (error) {
      setStatus(`Не удалось прочитать Vault: ${(error as Error).message}`);
      return [] as VaultFile[];
    }
  }, []);

  /** Keeps the size of the letters of the editor for the next run. */
  const changeZoom = useCallback((value: number) => {
    setZoom(value);
    saveZoom(value);
  }, []);

  /**
   * Brings a note to LF line endings, the way Obsidian does.
   *
   * Obsidian stores every note with LF and rewrites a note that arrives with
   * CRLF as soon as it is opened, so a vault looks the same whichever of the
   * two applications touched a note last. The words of the note are not
   * changed here, only the line endings on disk.
   */
  const withNoteLineEndings = useCallback(async (path: string, document: OpenDocument) => {
    if (kindOf(path) !== "note" || document.large || document.lineEnding === "LF") {
      return document;
    }
    try {
      const lineEnding = await bridge.writeFile(path, document.text, document.encoding, "LF", true);
      return { ...document, lineEnding };
    } catch (error) {
      setStatus(`Не удалось привести строки к LF: ${(error as Error).message}`);
      return document;
    }
  }, []);

  // Startup: theme, files, the session of the previous run and the layout.
  useEffect(() => {
    void (async () => {
      try {
        const themes = await bridge.listThemes();
        setThemeNames(themes);
        applyTheme(await bridge.loadTheme(themeName));

        // The vault of the previous run, or the one given on the command line,
        // is already opened by the shell. The interface only has to notice it.
        const initial = await bridge.initialVault();
        if (initial) {
          await bridge.openVault(initial);
          setVaultPath(initial);
        }

        // A document given on the command line opens in the first tab.
        const initialFile = await bridge.initialFile();

        const vaultFiles = await refreshFiles();

        let session: SessionState = { tabs: [], active: null, splits: [] };
        try {
          session = await bridge.loadSession();
        } catch {
          // A vault that is not open yet simply has no session to restore.
        }

        for (const tab of session.tabs) {
          try {
            const document = await withNoteLineEndings(tab.path, await bridge.readFile(tab.path));
            const draft = await bridge.loadDraft(tab.path);
            setDocuments((current) => ({
              ...current,
              [tab.path]: draft ? { ...document, text: draft } : document,
            }));
            if (draft) {
              setDirty((current) => ({ ...current, [tab.path]: true }));
            }
          } catch {
            // A file that vanished since the last run is simply skipped.
          }
        }

        const saved = loadLayout(initial ?? vaultPath);
        const restoredTabs: Tab[] = session.tabs.map((tab) => {
          const kind = kindOf(tab.path);
          return {
            id: tab.path,
            name: tabName(tab.path, kind),
            kind,
            pinned: tab.pinned ?? false,
          };
        });

        setTabs(restoredTabs);

        const paths = [
          session.active ?? session.tabs[0]?.path ?? null,
          ...(session.splits ?? []),
        ].filter((path): path is string => typeof path === "string" && path.length > 0);

        // The saved layout and the session may disagree, for instance when the
        // last run ended with an empty pane. The merge keeps both in step.
        const restoredLayout = restoreTree(saved?.panes ?? null, paths, saved?.activePaneId ?? null);

        // A pane that shows a file the vault does not hold would stay empty.
        const known = new Set(vaultFiles.map((file) => file.path));
        const tree =
          pruneTree(restoredLayout.tree, (path) => known.has(path) || isGraphTab(path)) ??
          createWorkspace(null);

        const wanted = findPane(tree, restoredLayout.activePaneId);
        const activeLeaf = wanted && wanted.kind === "leaf" ? wanted : firstLeaf(tree);

        setPanes(tree);
        setActivePaneId(activeLeaf.id);
        setBookmarks(saved?.bookmarks ?? []);

        // The document of the command line takes the place of the active tab.
        if (initialFile) {
          try {
            const document = await withNoteLineEndings(
              initialFile,
              await bridge.readFile(initialFile),
            );
            const draft = await bridge.loadDraft(initialFile);
            setDocuments((current) => ({
              ...current,
              [initialFile]: draft ? { ...document, text: draft } : document,
            }));
            if (draft) {
              setDirty((current) => ({ ...current, [initialFile]: true }));
            }
            setTabs((current) =>
              current.some((tab) => tab.id === initialFile)
                ? current
                : [
                    ...current,
                    {
                      id: initialFile,
                      name: tabName(initialFile, kindOf(initialFile)),
                      kind: kindOf(initialFile),
                      pinned: false,
                    },
                  ],
            );
            setPanes((current) => setPaneTab(current, activeLeaf.id, initialFile));
          } catch (error) {
            setStatus(`Не удалось открыть файл: ${(error as Error).message}`);
          }
        }

        restored.current = true;
      } catch (error) {
        setStatus(`Ошибка запуска: ${(error as Error).message}`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The session and the layout are written whenever the working space changes.
  useEffect(() => {
    if (!restored.current) return;

    // The graph lives in the interface alone; the session of the core knows
    // nothing about it.
    const session: SessionState = {
      tabs: tabs
        .filter((tab) => !isGraphTab(tab.id))
        .map((tab) => ({ path: tab.id, pinned: tab.pinned })),
      active: activeTabId && !isGraphTab(activeTabId) ? activeTabId : null,
      splits: leaves(panes)
        .slice(1)
        .map((leaf) => (leaf.kind === "leaf" ? leaf.tabId : null))
        .filter((path): path is string => typeof path === "string" && !isGraphTab(path)),
    };
    void bridge.saveSession(session).catch(() => undefined);
    saveLayout(vaultPath, { bookmarks, panes, activePaneId });
  }, [tabs, activeTabId, panes, bookmarks, activePaneId, vaultPath]);

  // The MCP server of the application and the changes that wait for the user.
  useEffect(() => {
    let alive = true;

    void (async () => {
      try {
        const [current, waiting] = await Promise.all([
          bridge.mcpStatus(),
          bridge.mcpPendingWrites(),
        ]);
        if (!alive) return;
        setMcpStatus(current);
        setMcpWrites(waiting);
      } catch {
        // A shell without the MCP server simply has nothing to show.
      }
    })();

    const stopPending = bridge.onMcpPending((request) => {
      setMcpWrites((current) =>
        current.some((item) => item.id === request.id) ? current : [...current, request],
      );
      setMcpStatus((current) => ({ ...current, pending: current.pending + 1 }));
      setMcpOpen(true);
    });

    const stopSettled = bridge.onMcpSettled((id) => {
      setMcpWrites((current) => current.filter((item) => item.id !== id));
      setMcpStatus((current) => ({
        ...current,
        pending: Math.max(0, current.pending - 1),
      }));
    });

    return () => {
      alive = false;
      stopPending();
      stopSettled();
    };
  }, []);

  // The tags of the vault are looked for in the background.
  useEffect(() => {
    let alive = true;

    void (async () => {
      const found = await scanTags(files, async (path) => {
        const document = await bridge.readFile(path);
        return document.text;
      });
      if (alive) setTags(found);
    })();

    return () => {
      alive = false;
    };
  }, [files]);

  // The notes that point at the note in front of the user.
  useEffect(() => {
    if (!activeTabId) {
      setBacklinks([]);
      setMentions([]);
      return;
    }

    let alive = true;
    const name = noteName(activeTabId);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const [links, plain] = await Promise.all([
            bridge.search(linkPattern(name), { regex: true, maxResults: 100 }),
            bridge.search(name, { maxResults: 100 }),
          ]);
          if (!alive) return;

          const linked = new Set(links.map((hit) => `${hit.path}:${hit.line}`));
          setBacklinks(groupHits(links));
          setMentions(
            groupHits(
              plain.filter(
                (hit) => !linked.has(`${hit.path}:${hit.line}`) && !holdsLink(hit.text, name),
              ),
            ),
          );
        } catch {
          // A vault that cannot be searched simply has no backlinks.
        }
      })();
    }, 400);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeTabId]);

  /** Remembers the place the user came from. */
  const pushHistory = useCallback(
    (tabId: string, paneId: string) => {
      const last = history[historyIndex];
      if (last && last.tabId === tabId && last.paneId === paneId) return;
      setHistory((current) => [...current.slice(0, historyIndex + 1), { tabId, paneId }]);
      setHistoryIndex(historyIndex + 1);
    },
    [history, historyIndex],
  );

  /** Shows a note in a pane and remembers the place. */
  const show = useCallback(
    (path: string, paneId: string) => {
      setPanes((current) => setPaneTab(current, paneId, path));
      setActivePaneId(paneId);
      pushHistory(path, paneId);
    },
    [pushHistory],
  );

  const openFile = useCallback(
    async (path: string, paneId?: string) => {
      try {
        const document = await withNoteLineEndings(path, await bridge.readFile(path));
        setDocuments((current) => ({ ...current, [path]: document }));
        setFocusFile(path);

        setTabs((current) => {
          if (current.some((tab) => tab.id === path)) return current;
          const file = files.find((item) => item.path === path);
          const kind = file?.kind ?? kindOf(path);
          return [
            ...current,
            {
              id: path,
              name: tabName(path, kind),
              kind,
              pinned: false,
            },
          ];
        });

        const target = paneId ?? activePaneId;
        show(path, target);
        setStatus(`${path} · ${document.encoding} · ${document.lineEnding}`);
      } catch (error) {
        setStatus(`Не удалось открыть: ${(error as Error).message}`);
      }
    },
    [activePaneId, files, show, withNoteLineEndings],
  );

  /**
   * Opens the graph of the vault or the local graph of a note.
   *
   * The graph stands in a tab of its own, the same way a note does.
   */
  const openGraph = useCallback(
    (scope: "global" | "local", path?: string | null) => {
      const id = graphTabId(scope, path);

      setTabs((current) => {
        if (current.some((tab) => tab.id === id)) return current;
        return [
          ...current,
          {
            id,
            name: scope === "local" ? LOCAL_GRAPH_NAME : GRAPH_TAB_NAME,
            kind: "other" as const,
            pinned: false,
            view: scope === "local" ? ("local-graph" as const) : ("graph" as const),
          },
        ];
      });

      // The graph reads the vault anew, so that it shows the notes as they
      // are now and not as they were when the vault was opened.
      void refreshFiles();

      show(id, activePaneId);
      setStatus(scope === "local" ? `Локальный граф: ${path}` : "Граф связей");
    },
    [activePaneId, refreshFiles, show],
  );

  const closeFile = useCallback((path: string) => {
    setTabs((current) => current.filter((tab) => tab.id !== path));
    setDocuments((current) => {
      const next = { ...current };
      delete next[path];
      return next;
    });
    setDirty((current) => {
      const next = { ...current };
      delete next[path];
      return next;
    });

    setPanes((current) => {
      const pane = paneOfTab(current, path);
      if (!pane) return current;
      const emptied = setPaneTab(current, pane.id, null);
      return leaves(emptied).length > 1 ? (closePane(emptied, pane.id) ?? emptied) : emptied;
    });

    setActivePaneId((current) => current);
    void bridge.discardDraft(path).catch(() => undefined);
  }, []);

  /** Pins a tab or lets it go. */
  const togglePin = useCallback((path: string) => {
    setTabs((current) =>
      current.map((tab) => (tab.id === path ? { ...tab, pinned: !tab.pinned } : tab)),
    );
  }, []);

  /** Moves a tab to another place in the row. */
  const moveTab = useCallback((from: string, to: string) => {
    setTabs((current) => {
      const index = current.findIndex((tab) => tab.id === from);
      if (index < 0) return current;
      const target = current.findIndex((tab) => tab.id === to);
      if (target < 0) return current;

      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }, []);

  /** Divides the pane the user works in. */
  const splitActive = useCallback(
    (direction: SplitDirection) => {
      if (!activePaneId) return;
      const result = splitPane(panes, activePaneId, direction, activeTabId);
      setPanes(result.tree);
      setActivePaneId(result.paneId);
      setStatus(direction === "columns" ? "Панель разделена вправо" : "Панель разделена вниз");
    },
    [activePaneId, activeTabId, panes],
  );

  /** Closes the pane the user works in. */
  const closeActivePane = useCallback(() => {
    if (!activePaneId) return;
    const next = closePane(panes, activePaneId);
    if (!next) return;
    setPanes(next);
    setActivePaneId(firstLeaf(next).id);
  }, [activePaneId, panes]);

  /** Marks a note or lets it go. */
  const toggleBookmark = useCallback((path: string) => {
    setBookmarks((current) =>
      current.includes(path) ? current.filter((item) => item !== path) : [...current, path],
    );
  }, []);

  /** Creates a note with the given name. */
  const newNote = useCallback(
    async (name?: string) => {
      const title = name?.trim() || "Без названия";
      let path = `${title}.md`;
      let counter = 1;
      while (files.some((file) => file.path === path)) {
        counter += 1;
        path = `${title} ${counter}.md`;
      }

      try {
        await bridge.writeFile(path, `# ${title}\n\n`, "UTF-8", "LF", true);
        await refreshFiles();
        await openFile(path);
        setStatus(`Создана заметка: ${path}`);
      } catch (error) {
        setStatus(`Не удалось создать заметку: ${(error as Error).message}`);
      }
    },
    [files, openFile, refreshFiles],
  );

  /** Searches the whole vault. */
  const runSearch = useCallback(async () => {
    const text = query.trim();
    if (text.length === 0) return;

    setSearching(true);
    try {
      const found = await bridge.search(text, { maxResults: 200 });
      setHits(found);
      setStatus(`Найдено: ${found.length}`);
    } catch (error) {
      setStatus(`Не удалось найти: ${(error as Error).message}`);
    } finally {
      setSearching(false);
    }
  }, [query]);

  /** Looks for the notes that carry a tag. */
  const searchTag = useCallback(async (tag: string) => {
    const text = `#${tag}`;
    setQuery(text);
    setLeftMode("search");
    setLeftOpen(true);
    setSearching(true);
    try {
      const found = await bridge.search(text, { maxResults: 200 });
      setHits(found);
      setStatus(`Найдено по тегу ${tag}: ${found.length}`);
    } catch (error) {
      setStatus(`Не удалось найти: ${(error as Error).message}`);
    } finally {
      setSearching(false);
    }
  }, []);

  /** Saves a file and drops its draft. */
  const persist = useCallback(
    async (path: string, text: string) => {
      const document = documents[path];
      try {
        const lineEnding = await bridge.writeFile(
          path,
          text,
          document?.encoding,
          document?.lineEnding,
          !document?.large,
        );
        await bridge.discardDraft(path);
        setDirty((current) => ({ ...current, [path]: false }));
        // A note is stored with LF whatever it had on disk, so the document
        // follows what was written and not what the file had when it was
        // opened.
        setDocuments((current) =>
          current[path] ? { ...current, [path]: { ...current[path], lineEnding } } : current,
        );
        setStatus(`Сохранено: ${path}`);
      } catch (error) {
        setStatus(`Не удалось сохранить: ${(error as Error).message}`);
      }
    },
    [documents],
  );

  /** Saves the note the user works in. */
  const saveActive = useCallback(() => {
    if (!activeTabId) return;
    const document = documents[activeTabId];
    if (!document) return;
    void persist(activeTabId, document.text);
  }, [activeTabId, documents, persist]);

  /** Loads a huge file completely, so it can be edited without a loss. */
  const loadFull = useCallback(async (path: string) => {
    try {
      const document = await bridge.readFileFull(path);
      setDocuments((current) => ({ ...current, [path]: document }));
      setStatus(`Файл загружен целиком: ${path}`);
    } catch (error) {
      setStatus(`Не удалось загрузить файл: ${(error as Error).message}`);
    }
  }, []);

  /** Moves the caret to the line the user typed in the status bar. */
  const jumpToLine = useCallback(() => {
    const line = Number.parseInt(gotoLine, 10);
    if (Number.isNaN(line)) return;
    editors.current[activePaneId]?.gotoLine(line);
    setGotoLine("");
  }, [activePaneId, gotoLine]);

  /** Called on every keystroke: schedules the autosave and keeps a draft. */
  const change = useCallback(
    (path: string, text: string) => {
      setDocuments((current) => ({ ...current, [path]: { ...current[path], text } }));
      setDirty((current) => ({ ...current, [path]: true }));

      window.clearTimeout(saveTimers.current[path]);
      saveTimers.current[path] = window.setTimeout(() => {
        void persist(path, text);
      }, AUTOSAVE_DELAY_MS);

      window.clearTimeout(draftTimers.current[path]);
      draftTimers.current[path] = window.setTimeout(() => {
        void bridge.saveDraft(path, text).catch(() => undefined);
      }, DRAFT_DELAY_MS);
    },
    [persist],
  );

  const selectTheme = useCallback(async (name: string) => {
    try {
      applyTheme(await bridge.loadTheme(name));
      setThemeName(name);
      setStatus(`Тема: ${name}`);
    } catch (error) {
      setStatus(`Тема не найдена: ${(error as Error).message}`);
    }
  }, []);

  const convert = useCallback(
    async (path: string, encoding?: string, lineEnding?: string) => {
      try {
        await bridge.convertFile(path, encoding, lineEnding);
        const document = await bridge.readFile(path);
        setDocuments((current) => ({ ...current, [path]: document }));
        setStatus(`Конвертировано: ${path} → ${document.encoding} / ${document.lineEnding}`);
      } catch (error) {
        setStatus(`Не удалось конвертировать: ${(error as Error).message}`);
      }
    },
    [],
  );

  const openVault = useCallback(
    async (path: string) => {
      try {
        await bridge.openVault(path);
        setVaultPath(path);
        setVaultEditing(false);
        await refreshFiles();
        setStatus(`Vault открыт: ${path}`);
      } catch (error) {
        setStatus(`Не удалось открыть Vault: ${(error as Error).message}`);
      }
    },
    [refreshFiles],
  );

  /** Shows a mode of the left sidebar, opening the sidebar when it is hidden. */
  const showLeftMode = useCallback((mode: LeftMode) => {
    setLeftMode(mode);
    setLeftOpen(true);
  }, []);

  /** Collapses a folder of the tree or opens it again. */
  const toggleCollapse = useCallback((path: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  /** Collapses every folder of the tree. */
  const collapseAll = useCallback(() => {
    setCollapsed(new Set(folderPaths(buildTree(files))));
  }, [files]);

  /** Goes one step back in the history of the navigation. */
  const goBack = useCallback(() => {
    if (historyIndex <= 0) return;
    const entry = history[historyIndex - 1];
    setHistoryIndex(historyIndex - 1);
    setPanes((current) => setPaneTab(current, entry.paneId, entry.tabId));
    setActivePaneId(entry.paneId);
  }, [history, historyIndex]);

  /** Goes one step forward in the history of the navigation. */
  const goForward = useCallback(() => {
    if (historyIndex < 0 || historyIndex >= history.length - 1) return;
    const entry = history[historyIndex + 1];
    setHistoryIndex(historyIndex + 1);
    setPanes((current) => setPaneTab(current, entry.paneId, entry.tabId));
    setActivePaneId(entry.paneId);
  }, [history, historyIndex]);

  /** Answers a change an AI agent asks for. */
  const resolveWrite = useCallback(
    async (id: string, allow: boolean) => {
      const request = mcpWrites.find((item) => item.id === id);
      try {
        const answered = await bridge.mcpResolveWrite(id, allow);
        if (!answered) {
          setMcpWrites((current) => current.filter((item) => item.id !== id));
          setStatus("Запрос уже не актуален");
          return;
        }

        if (allow && request) {
          await refreshFiles();
          // The file of the agent may be open in a tab: it has to show the new text.
          if (tabs.some((tab) => tab.id === request.path) && !dirty[request.path]) {
            try {
              const document = await bridge.readFile(request.path);
              setDocuments((current) => ({ ...current, [request.path]: document }));
            } catch {
              // The file may be gone already.
            }
          }
        }

        setStatus(
          allow
            ? `Изменение разрешено: ${request?.path ?? id}`
            : `Изменение отклонено: ${request?.path ?? id}`,
        );
      } catch (error) {
        setStatus(`Не удалось ответить на запрос: ${(error as Error).message}`);
      }
    },
    [dirty, mcpWrites, refreshFiles, tabs],
  );

  /**
   * Switches the editor of the working pane between the preview and the
   * source mode.
   */
  const toggleEditorMode = useCallback(() => {
    editors.current[activePaneId]?.toggleMode();
  }, [activePaneId]);

  // The shortcuts of the working space.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (ctrl && key === "o") {
        event.preventDefault();
        setQuickOpen(true);
      } else if (ctrl && key === "p") {
        event.preventDefault();
        setPaletteOpen(true);
      } else if (ctrl && key === "b") {
        event.preventDefault();
        setLeftOpen((current) => !current);
      } else if (ctrl && key === "f") {
        event.preventDefault();
        editors.current[activePaneId]?.openSearch();
      } else if (ctrl && key === "j") {
        event.preventDefault();
        setRightOpen((current) => !current);
      } else if (ctrl && key === "s") {
        event.preventDefault();
        saveActive();
      } else if (ctrl && key === "e") {
        event.preventDefault();
        toggleEditorMode();
      } else if (ctrl && event.shiftKey && key === "g") {
        event.preventDefault();
        openGraph("global");
      } else if (ctrl && event.key === "\\") {
        event.preventDefault();
        splitActive(event.shiftKey ? "rows" : "columns");
      } else if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
      } else if (event.altKey && event.key === "ArrowRight") {
        event.preventDefault();
        goForward();
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [activePaneId, goBack, goForward, openGraph, saveActive, splitActive, toggleEditorMode]);

  /** The actions of the command palette. */
  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      { id: "quick", title: "Быстрый переход к заметке", group: "Файл", run: () => setQuickOpen(true) },
      { id: "new-note", title: "Новая заметка", group: "Файл", run: () => void newNote() },
      { id: "save", title: "Сохранить заметку", group: "Файл", run: () => saveActive() },
      {
        id: "search",
        title: "Поиск по заметкам",
        group: "Файл",
        run: () => showLeftMode("search"),
      },
      { id: "split-right", title: "Разделить панель вправо", group: "Вид", run: () => splitActive("columns") },
      { id: "split-down", title: "Разделить панель вниз", group: "Вид", run: () => splitActive("rows") },
      { id: "close-pane", title: "Закрыть панель", group: "Вид", run: () => closeActivePane() },
      {
        id: "editor-mode",
        title: "Режим редактора: предпросмотр или исходный текст",
        group: "Вид",
        run: () => toggleEditorMode(),
      },
      {
        id: "toggle-left",
        title: "Показать или скрыть панель слева",
        group: "Вид",
        run: () => setLeftOpen((current) => !current),
      },
      {
        id: "toggle-right",
        title: "Показать или скрыть панель справа",
        group: "Вид",
        run: () => setRightOpen((current) => !current),
      },
      {
        id: "graph",
        title: "Граф связей",
        group: "Вид",
        run: () => openGraph("global"),
      },
      {
        id: "local-graph",
        title: "Локальный граф заметки",
        group: "Вид",
        run: () => {
          if (!activeTabId) {
            setStatus("Локальный граф открывается для заметки");
            return;
          }
          openGraph("local", activeTabId);
        },
      },
      { id: "back", title: "Назад по истории", group: "Навигация", run: () => goBack() },
      { id: "forward", title: "Вперёд по истории", group: "Навигация", run: () => goForward() },
    ];

    for (const name of themeNames) {
      list.push({
        id: `theme-${name}`,
        title: `Тема: ${name}`,
        group: "Вид",
        run: () => void selectTheme(name),
      });
    }

    return list;
  }, [
    activeTabId,
    closeActivePane,
    goBack,
    goForward,
    newNote,
    openGraph,
    saveActive,
    selectTheme,
    showLeftMode,
    splitActive,
    themeNames,
    toggleEditorMode,
  ]);

  /** The actions the menu of the note offers. */
  const crumbMenu = useMemo<MenuItem[]>(
    () =>
      commands
        .filter((command) => CRUMB_COMMANDS.includes(command.id))
        .map((command) => ({ id: command.id, title: command.title, run: command.run })),
    [commands],
  );

  /** Shows the document of a pane. */
  const renderLeaf = useCallback(
    (pane: { id: string; tabId: string | null }) => {
      if (pane.tabId && isGraphTab(pane.tabId)) {
        return (
          <GraphView
            files={files}
            vault={vaultPath}
            scope={pane.tabId === GRAPH_TAB ? "global" : "local"}
            localFile={localGraphPath(pane.tabId)}
            focusFile={focusFile}
            onOpen={(path) => void openFile(path)}
            onTag={(tag) => void searchTag(tag)}
          />
        );
      }

      const document = pane.tabId ? documents[pane.tabId] : undefined;
      if (!document) {
        return <div className="app-empty">Панель свободна</div>;
      }

      return (
        <>
          {document.large && (
            <div className="app-large-banner">
              <span>
                Файл большой: показан только начало. Редактирование отключено, чтобы не
                потерять остальное.
              </span>
              <button type="button" onClick={() => void loadFull(document.path)}>
                Загрузить целиком
              </button>
            </div>
          )}
          <Editor
            ref={(handle) => {
              editors.current[pane.id] = handle;
            }}
            value={document.text}
            documentKey={document.path}
            title={tabName(document.path, kindOf(document.path))}
            readOnly={document.large}
            onChange={(text) => change(document.path, text)}
            onCursor={pane.id === activePaneId ? setCursor : undefined}
            onModeChange={pane.id === activePaneId ? setEditorMode : undefined}
            onRequestGotoLine={() => gotoInput.current?.focus()}
            zoom={zoom}
            onZoomChange={changeZoom}
          />
        </>
      );
    },
    [activePaneId, change, changeZoom, documents, files, loadFull, openFile, searchTag, vaultPath, zoom],
  );

  const ordered = useMemo(
    () => [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)],
    [tabs],
  );

  /** The document the breadcrumbs name. */
  const activeTab = tabs.find((tab) => tab.id === activeTabId);

  return (
    <div className={`app${bridge.kind === "browser" ? " is-browser" : ""}`}>
      <TitleBar
        leftOpen={leftOpen}
        onToggleLeft={() => setLeftOpen((current) => !current)}
        vaultEditing={vaultEditing}
        onToggleVault={() => setVaultEditing((current) => !current)}
        searchActive={leftOpen && leftMode === "search"}
        onSearch={() => showLeftMode("search")}
        bookmarksActive={leftOpen && leftMode === "bookmarks"}
        onBookmarks={() => showLeftMode("bookmarks")}
        rightOpen={rightOpen}
        onToggleRight={() => setRightOpen((current) => !current)}
      >
        <TabBar
          tabs={ordered}
          activeId={activeTabId}
          dirty={dirty}
          onSelect={(id) => show(id, activePaneId)}
          onClose={closeFile}
          onTogglePin={togglePin}
          onMove={moveTab}
          onNew={() => void newNote()}
        />
      </TitleBar>

      <div className="app-body">
        <Ribbon
          onQuickOpen={() => setQuickOpen(true)}
          onGraph={() => openGraph("global")}
          onMcp={() => setMcpOpen((current) => !current)}
          onSplitColumns={() => splitActive("columns")}
          onSplitRows={() => splitActive("rows")}
        />

        {leftOpen && (
          <aside className="app-sidebar app-sidebar-left">
            <SidebarHeader
              mode={leftMode}
              onNew={() => void newNote()}
              onFiles={() => setLeftMode("files")}
              onTags={() => setLeftMode("tags")}
              onCollapseAll={collapseAll}
              onHide={() => setLeftOpen(false)}
            />
            <LeftSidebar
              mode={leftMode}
              files={files}
              activePath={activeTabId}
              onOpen={(path) => void openFile(path)}
              query={query}
              onQueryChange={setQuery}
              hits={hits}
              searching={searching}
              onSearch={() => void runSearch()}
              bookmarks={bookmarks}
              onToggleBookmark={toggleBookmark}
              tags={tags}
              onTag={(tag) => void searchTag(tag)}
              collapsed={collapsed}
              onToggleCollapse={toggleCollapse}
            />
            <VaultRow
              vaultPath={vaultPath}
              editing={vaultEditing}
              onToggleEditing={() => setVaultEditing((current) => !current)}
              onOpenVault={(path) => void openVault(path)}
              mcp={{ enabled: mcpStatus.enabled, pending: mcpWrites.length }}
              onMcp={() => setMcpOpen((current) => !current)}
              themes={themeNames.map((name) => ({ name, active: name === themeName }))}
              onTheme={(name) => void selectTheme(name)}
            />
          </aside>
        )}

        <main className="app-main">
          <Breadcrumbs
            title={activeTab?.name ?? ""}
            canGoBack={historyIndex > 0}
            canGoForward={historyIndex >= 0 && historyIndex < history.length - 1}
            onBack={goBack}
            onForward={goForward}
            sourceMode={editorMode === "source"}
            onToggleMode={toggleEditorMode}
            menu={crumbMenu}
            onOpenPalette={() => setPaletteOpen(true)}
          />

          <section className="app-editor">
            <PaneTree
              node={panes}
              activePaneId={activePaneId}
              renderLeaf={renderLeaf}
              onFocus={setActivePaneId}
            />
          </section>

          <footer className="app-statusbar">
            <span className="app-status-text">{status}</span>
            <span className="app-status-right">
              {active && (
                <>
                  <label className="app-goto">
                    Строка
                    <input
                      ref={gotoInput}
                      type="number"
                      min={1}
                      value={gotoLine}
                      placeholder={String(cursor.line)}
                      onChange={(event) => setGotoLine(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          jumpToLine();
                        }
                      }}
                    />
                  </label>
                  <label>
                    Кодировка
                    <select
                      value={active.encoding}
                      onChange={(event) => void convert(active.path, event.target.value)}
                    >
                      {ENCODINGS.map((label) => (
                        <option key={label} value={label}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {/* A note is always stored with LF, so there is nothing to choose. */}
                  {kindOf(active.path) !== "note" && (
                    <label>
                      Строки
                      <select
                        value={active.lineEnding}
                        onChange={(event) => void convert(active.path, undefined, event.target.value)}
                      >
                        {LINE_ENDINGS.map((label) => (
                          <option key={label} value={label}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
            </span>
          </footer>
        </main>

        {rightOpen && (
          <RightSidebar
            mode={rightMode}
            onModeChange={setRightMode}
            headings={headings}
            onHeading={(line) => editors.current[activePaneId]?.gotoLine(line)}
            outgoing={outgoing}
            backlinks={backlinks}
            mentions={mentions}
            onOpen={(path) => void openFile(path)}
          />
        )}
      </div>

      <QuickSwitcher
        open={quickOpen}
        files={files}
        onClose={() => setQuickOpen(false)}
        onOpen={(path) => {
          setQuickOpen(false);
          void openFile(path);
        }}
        onCreate={(name) => {
          setQuickOpen(false);
          void newNote(name);
        }}
      />

      <CommandPalette
        open={paletteOpen}
        commands={commands}
        onClose={() => setPaletteOpen(false)}
      />

      {mcpOpen && (
        <McpPanel
          status={mcpStatus}
          pending={mcpWrites}
          onResolve={(id, allow) => void resolveWrite(id, allow)}
          onClose={() => setMcpOpen(false)}
        />
      )}
    </div>
  );
}
