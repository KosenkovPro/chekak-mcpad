import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent } from "react";

import { errorMessage } from "./bridge/errors.ts";
import { bridge } from "./bridge/index.ts";
import type {
  McpStatus,
  OpenDocument,
  PendingWrite,
  RenameReport,
  SearchReport,
  SessionState,
  UpdateStatus,
  VaultFile,
} from "./bridge/index.ts";
import { Editor } from "./editor/Editor.tsx";
import type { CursorPosition, EditorHandle } from "./editor/Editor.tsx";
import { readLineNumbers, saveLineNumbers } from "./editor/lineNumbers.ts";
import type { EditorMode } from "./editor/livePreview.ts";
import { readZoom, saveZoom } from "./editor/zoom.ts";
import { Breadcrumbs } from "./ui/Breadcrumbs.tsx";
import { CommandPalette } from "./ui/CommandPalette.tsx";
import { GraphView } from "./ui/GraphView.tsx";
import { LeftSidebar } from "./ui/LeftSidebar.tsx";
import { Menu } from "./ui/Menu.tsx";
import type { MenuItem } from "./ui/Menu.tsx";
import { McpPanel } from "./ui/McpPanel.tsx";
import { PaneTree } from "./ui/PaneTree.tsx";
import { Ribbon } from "./ui/Ribbon.tsx";
import { RightSidebar } from "./ui/RightSidebar.tsx";
import { SearchWindow } from "./ui/SearchWindow.tsx";
import { SidebarActions } from "./ui/SidebarActions.tsx";
import { TabBar } from "./ui/TabBar.tsx";
import { TitleBar } from "./ui/TitleBar.tsx";
import { UpdateDialog } from "./ui/UpdateDialog.tsx";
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
import { buildTree, folderPaths, isTreeFolded } from "./workspace/fileTree.ts";
import { kindOf } from "./workspace/kinds.ts";
import {
  closePane,
  createWorkspace,
  findPane,
  firstLeaf,
  keepOnlyPane,
  leaves,
  mapTabs,
  paneAfterClose,
  paneOfTab,
  pruneTree,
  restoreTree,
  setPaneTab,
  splitPane,
} from "./workspace/layout.ts";
import { noteName, parseHeadings, parseWikiLinks } from "./workspace/markdown.ts";
import { parentFolder, uniquePath } from "./workspace/names.ts";
import { groupHits, holdsLink, linkPattern } from "./workspace/query.ts";
import { movedPath, movedTab, renamedPath } from "./workspace/rename.ts";
import type { HitsByFile } from "./workspace/query.ts";
import { scanTags } from "./workspace/scan.ts";
import type { TagCount } from "./workspace/scan.ts";
import { noteStats } from "./workspace/stats.ts";
import { isHiddenPath, visibleFiles } from "./workspace/vaultFiles.ts";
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

/** The content of a new canvas: an empty board of the JSON Canvas format. */
const CANVAS_TEMPLATE = '{\n  "nodes": [],\n  "edges": []\n}\n';

/** The content of a new database: one empty table of the `.base` format. */
const BASE_TEMPLATE = "views:\n  - type: table\n    name: Таблица\n";

/** The commands the menu of the note offers, in the order they stand in. */
const CRUMB_COMMANDS = [
  "save",
  "new-note",
  "rename",
  "split-right",
  "split-down",
  "close-pane",
  "close-other-panes",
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

/** The name of a tab: a note shows no extension, every other file keeps its own. */
function tabName(path: string, kind: VaultFile["kind"]): string {
  return kind === "note" ? noteName(path) : (path.split("/").pop() ?? path);
}

/**
 * Whether the key that was pressed is the given letter.
 *
 * A layout gives `key` a character of its own: the Russian one reports `ы`
 * where the Latin one reports `s`. The shortcuts of the shell follow the place
 * of the key on the keyboard, so they work whatever the layout is.
 */
function isLetter(event: KeyboardEvent, letter: string): boolean {
  return event.code === `Key${letter.toUpperCase()}` || event.key.toLowerCase() === letter;
}

/** Whether the key that was pressed is the backslash, with or without Shift. */
function isBackslash(event: KeyboardEvent): boolean {
  return event.code === "Backslash" || event.key === "\\";
}

/** The application shell of MCPad. */
export function App() {
  // The vault and its files.
  const [vaultPath, setVaultPath] = useState("");
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [documents, setDocuments] = useState<Record<string, OpenDocument>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});

  // The working space: the tabs, the panes and the two sidebars.
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [panes, setPanes] = useState<PaneNode>(() => createWorkspace());
  const [activePaneId, setActivePaneId] = useState<string>("");
  /** The pane whose menu is open, and the place of the click that opened it. */
  const [paneMenu, setPaneMenu] = useState<{ paneId: string; x: number; y: number } | null>(null);
  /** The menu of the left sidebar, with the folder and the entry the user clicked on. */
  const [sidebarMenu, setSidebarMenu] = useState<{
    x: number;
    y: number;
    folder: string;
    entry: string | null;
  } | null>(null);
  /** The entry of the tree whose name is being typed. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The line of a file the user picked in the search; the editor goes there. */
  const [jump, setJump] = useState<{ path: string; line: number } | null>(null);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [leftMode, setLeftMode] = useState<LeftMode>("files");
  const [rightMode, setRightMode] = useState<RightMode>("outline");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // The windows that open over the working space.
  const [searchOpen, setSearchOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // The update of the application.
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateCheckOnOpen, setUpdateCheckOnOpen] = useState(true);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  // The search and the scan of the vault.
  const [query, setQuery] = useState("");
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [report, setReport] = useState<SearchReport>({ files: [], hits: [] });
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  /** Grows whenever the vault changes under an open search, so the search runs again. */
  const [searchTick, setSearchTick] = useState(0);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [backlinks, setBacklinks] = useState<HitsByFile>([]);
  const [mentions, setMentions] = useState<HitsByFile>([]);

  // The folders of the tree of the left sidebar that are collapsed.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  /** Whether the tree of the vault that was opened still has to be folded. */
  const foldPending = useRef(true);

  // The path of the vault is edited in the row at the bottom of the sidebar.
  const [vaultEditing, setVaultEditing] = useState(false);

  // The mode of the editor the user looks at.
  const [editorMode, setEditorMode] = useState<EditorMode>("preview");

  // The size of the letters of the editor.
  const [zoom, setZoom] = useState<number>(() => readZoom());

  // Whether the lines of the editor are numbered.
  const [lineNumbers, setLineNumbers] = useState<boolean>(() => readLineNumbers());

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
  /**
   * The name the editor of a document keeps when the path of the document
   * changes: a renamed note is the same note, its caret and its history stay.
   */
  const editorKeys = useRef<Record<string, string>>({});
  const restored = useRef(false);
  const editors = useRef<Record<string, EditorHandle | null>>({});
  const gotoInput = useRef<HTMLInputElement | null>(null);

  const activePane = findPane(panes, activePaneId);
  const activeTabId = activePane && activePane.kind === "leaf" ? activePane.tabId : null;
  const active = activeTabId ? documents[activeTabId] : undefined;

  const headings = useMemo(() => (active ? parseHeadings(active.text) : []), [active]);
  const outgoing = useMemo(() => (active ? parseWikiLinks(active.text) : []), [active]);

  /** Every folder of the tree of the left sidebar, at any depth. */
  const treeFolders = useMemo(() => folderPaths(buildTree(files, folders)), [files, folders]);
  /** Whether every folder of the tree of the left sidebar is collapsed. */
  const treeFolded = isTreeFolded(treeFolders, collapsed);

  /** The numbers the status bar shows about the document in front of the user. */
  const stats = useMemo(() => (active ? noteStats(active.text) : null), [active]);
  /** How many links point at the note in front of the user. */
  const backlinkCount = useMemo(
    () => backlinks.reduce((total, group) => total + group.hits.length, 0),
    [backlinks],
  );

  const refreshFiles = useCallback(async () => {
    try {
      const [list, folderList] = await Promise.all([bridge.listFiles(), bridge.listFolders()]);
      const visible = visibleFiles(list);
      const visibleFolders = folderList.filter((path) => !isHiddenPath(path));
      setFiles(visible);
      setFolders(visibleFolders);

      // The tree of a vault that has just been opened starts folded, in the
      // same render as its files: the user opens the folders they need.
      if (foldPending.current) {
        foldPending.current = false;
        setCollapsed(new Set(folderPaths(buildTree(visible, visibleFolders))));
      }

      return visible;
    } catch (error) {
      setStatus(`Не удалось прочитать Vault: ${errorMessage(error)}`);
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
      setStatus(`Не удалось привести строки к LF: ${errorMessage(error)}`);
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
            setStatus(`Не удалось открыть файл: ${errorMessage(error)}`);
          }
        }

        restored.current = true;
      } catch (error) {
        setStatus(`Ошибка запуска: ${errorMessage(error)}`);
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

  // The application asks the repository for a newer release when it starts.
  useEffect(() => {
    let alive = true;

    void (async () => {
      try {
        const answer = await bridge.updateStartupCheck();
        if (alive && answer) setUpdateStatus(answer);
      } catch {
        // A start without the network simply says nothing about updates.
      }
    })();

    return () => {
      alive = false;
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

          const linked = new Set(links.hits.map((hit) => `${hit.path}:${hit.line}`));
          setBacklinks(groupHits(links.hits));
          setMentions(
            groupHits(
              plain.hits.filter(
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

  /** Opens a file in a pane; `false` means the file could not be read. */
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
        return true;
      } catch (error) {
        setStatus(`Не удалось открыть: ${errorMessage(error)}`);
        return false;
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

  /** Closes a pane; the pane that takes its place becomes the working one. */
  const closePaneById = useCallback(
    (paneId: string) => {
      const next = closePane(panes, paneId);
      if (!next) return;
      setPanes(next);
      setActivePaneId(paneAfterClose(panes, paneId, activePaneId));
    },
    [activePaneId, panes],
  );

  /** Closes the pane the user works in. */
  const closeActivePane = useCallback(() => {
    closePaneById(activePaneId);
  }, [activePaneId, closePaneById]);

  /** Closes every pane but the given one, which becomes the working pane. */
  const keepOnlyPaneById = useCallback(
    (paneId: string) => {
      const kept = keepOnlyPane(panes, paneId);
      if (!kept) return;
      setPanes(kept);
      setActivePaneId(kept.id);
      setStatus("Закрыты все панели, кроме текущей");
    },
    [panes],
  );

  /** Closes every pane but the one the user works in. */
  const closeOtherPanes = useCallback(() => {
    keepOnlyPaneById(activePaneId);
  }, [activePaneId, keepOnlyPaneById]);

  /** Marks a note or lets it go. */
  const toggleBookmark = useCallback((path: string) => {
    setBookmarks((current) =>
      current.includes(path) ? current.filter((item) => item !== path) : [...current, path],
    );
  }, []);

  /** Whether a path of the vault is taken by a file or by a folder. */
  const pathTaken = useCallback(
    (path: string) =>
      files.some((file) => file.path === path) ||
      folders.some((folder) => folder === path || folder.startsWith(`${path}/`)),
    [files, folders],
  );

  /** Opens the folder a new entry was created in, so the user sees the entry. */
  const revealFolder = useCallback((folder: string) => {
    if (folder.length === 0) return;
    setCollapsed((current) => {
      if (!current.has(folder)) return current;
      const next = new Set(current);
      next.delete(folder);
      return next;
    });
  }, []);

  /** Creates a note with the given name in the given folder. */
  const newNote = useCallback(
    async (name?: string, folder = "") => {
      const title = name?.trim() || "Без названия";
      const path = uniquePath(folder, title, ".md", pathTaken);

      try {
        await bridge.writeFile(path, `# ${title}\n\n`, "UTF-8", "LF", true);
        await refreshFiles();
        await openFile(path);
        setStatus(`Создана заметка: ${path}`);
      } catch (error) {
        setStatus(`Не удалось создать заметку: ${errorMessage(error)}`);
      }
    },
    [openFile, pathTaken, refreshFiles],
  );

  /** Creates a folder in the given folder. */
  const newFolder = useCallback(
    async (folder = "") => {
      const path = uniquePath(folder, "Новая папка", "", pathTaken);

      try {
        await bridge.createFolder(path);
        await refreshFiles();
        revealFolder(folder);
        setStatus(`Создана папка: ${path}`);
      } catch (error) {
        setStatus(`Не удалось создать папку: ${errorMessage(error)}`);
      }
    },
    [pathTaken, refreshFiles, revealFolder],
  );

  /** Creates a canvas in the given folder and opens it. */
  const newCanvas = useCallback(
    async (folder = "") => {
      const path = uniquePath(folder, "Без названия", ".canvas", pathTaken);

      try {
        await bridge.writeFile(path, CANVAS_TEMPLATE, "UTF-8", "LF", true);
        await refreshFiles();
        await openFile(path);
        setStatus(`Создан холст: ${path}`);
      } catch (error) {
        setStatus(`Не удалось создать холст: ${errorMessage(error)}`);
      }
    },
    [openFile, pathTaken, refreshFiles],
  );

  /** Creates a database in the given folder and opens it. */
  const newBase = useCallback(
    async (folder = "") => {
      const path = uniquePath(folder, "Без названия", ".base", pathTaken);

      try {
        await bridge.writeFile(path, BASE_TEMPLATE, "UTF-8", "LF", true);
        await refreshFiles();
        await openFile(path);
        setStatus(`Создана база данных: ${path}`);
      } catch (error) {
        setStatus(`Не удалось создать базу данных: ${errorMessage(error)}`);
      }
    },
    [openFile, pathTaken, refreshFiles],
  );

  // The search answers a moment after the last keystroke, so typing stays smooth.
  useEffect(() => {
    if (!searchOpen) return;

    const text = query.trim();
    if (text.length === 0) {
      setReport({ files: [], hits: [] });
      setSearchError("");
      setSearching(false);
      return;
    }

    let alive = true;
    setSearching(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const found = await bridge.search(text, { regex, caseSensitive, maxResults: 200 });
          if (!alive) return;
          setReport(found);
          setSearchError("");
          setStatus(`Найдено: файлов ${found.files.length}, совпадений ${found.hits.length}`);
        } catch (error) {
          if (!alive) return;
          const message = errorMessage(error);
          setReport({ files: [], hits: [] });
          setSearchError(
            message.includes("invalid regular expression")
              ? "Неверное регулярное выражение"
              : message,
          );
          setStatus(`Не удалось найти: ${message}`);
        } finally {
          if (alive) setSearching(false);
        }
      })();
    }, 200);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [caseSensitive, query, regex, searchOpen, searchTick]);

  /** Looks for the notes that carry a tag. */
  const searchTag = useCallback((tag: string) => {
    setRegex(false);
    setQuery(`#${tag}`);
    setSearchOpen(true);
  }, []);

  /** Opens a file the search answered with, at the line it named. */
  const openHit = useCallback(
    async (path: string, line?: number) => {
      setSearchOpen(false);
      if (line === undefined) {
        await openFile(path);
        return;
      }
      setJump({ path, line });
      if (!(await openFile(path))) setJump(null);
    },
    [openFile],
  );

  // The editor goes to the line of a hit once the document stands in front of the user.
  useEffect(() => {
    if (!jump || activeTabId !== jump.path) return;
    editors.current[activePaneId]?.gotoLine(jump.line);
    setJump(null);
  }, [activePaneId, activeTabId, jump]);

  /** Saves a file and drops its draft; `false` means the file was not written. */
  const persist = useCallback(
    async (path: string, text: string): Promise<boolean> => {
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
        return true;
      } catch (error) {
        setStatus(`Не удалось сохранить: ${errorMessage(error)}`);
        return false;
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
      setStatus(`Не удалось загрузить файл: ${errorMessage(error)}`);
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
      setStatus(`Тема не найдена: ${errorMessage(error)}`);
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
        setStatus(`Не удалось конвертировать: ${errorMessage(error)}`);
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
        // The tree of another vault starts folded as well.
        foldPending.current = true;
        await refreshFiles();
        setStatus(`Vault открыт: ${path}`);
      } catch (error) {
        setStatus(`Не удалось открыть Vault: ${errorMessage(error)}`);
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

  /** Folds every folder of the tree or opens them all again. */
  const toggleFold = useCallback(() => {
    showLeftMode("files");
    setCollapsed(treeFolded ? new Set() : new Set(treeFolders));
  }, [showLeftMode, treeFolded, treeFolders]);

  /** Shows the numbers of the lines of the editor or hides them. */
  const toggleLineNumbers = useCallback(() => {
    setLineNumbers((current) => !current);
  }, []);

  /** Opens the window of the update and asks the repository for a new release. */
  const openUpdateCheck = useCallback(() => {
    setUpdateCheckOnOpen(true);
    setUpdateOpen(true);
  }, []);

  /** Opens the window of the update on the release the start has found. */
  const openUpdateDetails = useCallback(() => {
    setUpdateCheckOnOpen(false);
    setUpdateOpen(true);
  }, []);

  /**
   * Writes the notes that are not saved and replaces the application.
   *
   * The application leaves while the helper moves the new file into its place
   * and starts it again.
   */
  const applyUpdate = useCallback(async () => {
    for (const path of Object.keys(dirty)) {
      if (!dirty[path]) continue;
      const document = documents[path];
      if (!document) continue;

      window.clearTimeout(saveTimers.current[path]);
      window.clearTimeout(draftTimers.current[path]);
      delete saveTimers.current[path];
      delete draftTimers.current[path];

      if (!(await persist(path, document.text))) {
        throw new Error("Не удалось сохранить заметку, обновление отменено");
      }
    }
    await bridge.updateApply();
  }, [dirty, documents, persist]);

  // The choice of the numbers of the lines belongs to the application, so it is
  // kept for the next run.
  useEffect(() => {
    saveLineNumbers(lineNumbers);
  }, [lineNumbers]);

  /** Opens the name of an entry for editing, in the tree of the left sidebar. */
  const startRename = useCallback(
    (path: string) => {
      setSidebarMenu(null);
      showLeftMode("files");
      // The folder that holds the entry has to be open, or the field is hidden.
      revealFolder(parentFolder(path));
      setRenaming(path);
    },
    [revealFolder, showLeftMode],
  );

  /** Lets the old name of the entry stand. */
  const cancelRename = useCallback(() => {
    setRenaming(null);
  }, []);

  /** Renames an entry and moves everything of the shell that remembers its path. */
  const commitRename = useCallback(
    async (from: string, typed: string) => {
      setRenaming(null);

      const note = kindOf(from) === "note" && !folders.includes(from);
      const answer = renamedPath(from, typed, note);
      if (!answer.ok) {
        setStatus(answer.error);
        return;
      }

      const to = answer.path;
      if (to === from) return;

      // The name is checked here to answer at once; the vault refuses a taken
      // name as well. A name that differs by the letter case alone is free.
      if (to.toLowerCase() !== from.toLowerCase() && pathTaken(to)) {
        setStatus(`Имя занято: ${to}`);
        return;
      }

      // The notes that are open and unsaved are written first: the links of a
      // note are rewritten on disk, and the disk has to hold what the user sees.
      for (const path of Object.keys(dirty)) {
        if (!dirty[path]) continue;
        const document = documents[path];
        if (!document) continue;

        window.clearTimeout(saveTimers.current[path]);
        window.clearTimeout(draftTimers.current[path]);
        delete saveTimers.current[path];
        delete draftTimers.current[path];

        if (!(await persist(path, document.text))) {
          setStatus("Не удалось сохранить заметку, переименование отменено");
          return;
        }
      }

      let report: RenameReport;
      try {
        report = await bridge.rename(from, to, true);
      } catch (error) {
        setStatus(`Не удалось переименовать: ${errorMessage(error)}`);
        return;
      }

      const move = (path: string): string => movedPath(path, from, to);
      const moveTab = (id: string): string => movedTab(id, from, to);

      setTabs((current) =>
        current.map((tab) => {
          const id = moveTab(tab.id);
          if (id === tab.id) return tab;
          return { ...tab, id, name: tab.view ? tab.name : tabName(id, tab.kind) };
        }),
      );
      setDocuments((current) => {
        const next: Record<string, OpenDocument> = {};
        for (const [path, document] of Object.entries(current)) {
          const moved = move(path);
          next[moved] = moved === path ? document : { ...document, path: moved };
        }
        return next;
      });
      setDirty((current) => {
        const next: Record<string, boolean> = {};
        for (const [path, flag] of Object.entries(current)) next[move(path)] = flag;
        return next;
      });
      setPanes((current) => mapTabs(current, moveTab));
      setBookmarks((current) => current.map(move));
      setCollapsed((current) => new Set([...current].map(move)));
      setHistory((current) => current.map((entry) => ({ ...entry, tabId: moveTab(entry.tabId) })));
      setFocusFile((current) => (current === null ? null : move(current)));

      // The editor of a document keeps its caret and its history: the note is
      // the same one under another name.
      const keys: Record<string, string> = {};
      for (const [path, key] of Object.entries(editorKeys.current)) keys[move(path)] = key;
      editorKeys.current = keys;

      // The notes whose links were rewritten show the new text.
      for (const path of report.updated) {
        try {
          const document = await bridge.readFile(path);
          setDocuments((current) => (current[path] ? { ...current, [path]: document } : current));
        } catch {
          // A note that cannot be read keeps the text it has.
        }
      }

      await refreshFiles();
      setSearchTick((current) => current + 1);

      if (report.failed.length > 0) {
        setStatus(`Переименовано: ${to}; не удалось обновить ссылки в: ${report.failed.join(", ")}`);
        return;
      }
      const links =
        report.links === 0
          ? ""
          : `, ссылок обновлено: ${report.links} в ${report.updated.length} заметках`;
      setStatus(`Переименовано: ${to}${links}`);
    },
    [dirty, documents, folders, pathTaken, persist, refreshFiles],
  );

  /** Opens the menu of the left sidebar where the user clicked. */
  const openSidebarMenu = useCallback((event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    // A field of the sidebar keeps the menu of the system.
    if (target?.closest("input, textarea, select")) return;
    event.preventDefault();

    // The menu creates its entries in the folder the user clicked on; a click
    // on an empty place creates them in the root of the vault. An entry the
    // user clicked on can be renamed.
    const row = target?.closest("[data-folder]") as HTMLElement | null;
    const entry = target?.closest("[data-entry]") as HTMLElement | null;
    setSidebarMenu({
      x: Math.min(event.clientX, window.innerWidth - 240),
      y: Math.min(event.clientY, window.innerHeight - 180),
      folder: row?.dataset.folder ?? "",
      entry: entry?.dataset.entry ?? null,
    });
  }, []);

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
        setStatus(`Не удалось ответить на запрос: ${errorMessage(error)}`);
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
      // The search window answers to its own keys while it is open, and so
      // does the field that takes a new name.
      if (searchOpen || renaming) return;
      const ctrl = event.ctrlKey || event.metaKey;

      if (ctrl && isLetter(event, "o")) {
        event.preventDefault();
        setSearchOpen(true);
      } else if (ctrl && event.shiftKey && isLetter(event, "f")) {
        event.preventDefault();
        setSearchOpen(true);
      } else if (ctrl && isLetter(event, "p")) {
        event.preventDefault();
        setPaletteOpen(true);
      } else if (ctrl && isLetter(event, "b")) {
        event.preventDefault();
        setLeftOpen((current) => !current);
      } else if (ctrl && isLetter(event, "f")) {
        event.preventDefault();
        editors.current[activePaneId]?.openSearch();
      } else if (ctrl && isLetter(event, "j")) {
        event.preventDefault();
        setRightOpen((current) => !current);
      } else if (ctrl && isLetter(event, "s")) {
        event.preventDefault();
        saveActive();
      } else if (ctrl && isLetter(event, "e")) {
        event.preventDefault();
        toggleEditorMode();
      } else if (ctrl && event.shiftKey && isLetter(event, "g")) {
        event.preventDefault();
        openGraph("global");
      } else if (ctrl && isBackslash(event)) {
        event.preventDefault();
        splitActive(event.shiftKey ? "rows" : "columns");
      } else if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
      } else if (event.altKey && event.key === "ArrowRight") {
        event.preventDefault();
        goForward();
      } else if (event.key === "F2") {
        event.preventDefault();
        // A field of the shell keeps the key: F2 belongs to the note that is
        // in front of the user.
        const target = event.target;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
        if (activeTabId && !isGraphTab(activeTabId)) startRename(activeTabId);
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    activePaneId,
    activeTabId,
    goBack,
    goForward,
    openGraph,
    renaming,
    saveActive,
    searchOpen,
    splitActive,
    startRename,
    toggleEditorMode,
  ]);

  /** The actions of the command palette. */
  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      { id: "new-note", title: "Новая заметка", group: "Файл", run: () => void newNote() },
      { id: "new-folder", title: "Новая папка", group: "Файл", run: () => void newFolder() },
      { id: "new-canvas", title: "Новый холст", group: "Файл", run: () => void newCanvas() },
      {
        id: "new-base",
        title: "Создать базу данных",
        group: "Файл",
        run: () => void newBase(),
      },
      { id: "save", title: "Сохранить заметку", group: "Файл", run: () => saveActive() },
      {
        id: "rename",
        title: "Переименовать заметку",
        group: "Файл",
        run: () => {
          if (!activeTabId || isGraphTab(activeTabId)) {
            setStatus("Переименование доступно для открытой заметки");
            return;
          }
          startRename(activeTabId);
        },
      },
      {
        id: "search",
        title: "Поиск по заметкам и файлам",
        group: "Файл",
        run: () => setSearchOpen(true),
      },
      { id: "split-right", title: "Разделить панель вправо", group: "Вид", run: () => splitActive("columns") },
      { id: "split-down", title: "Разделить панель вниз", group: "Вид", run: () => splitActive("rows") },
      { id: "close-pane", title: "Закрыть панель", group: "Вид", run: () => closeActivePane() },
      {
        id: "close-other-panes",
        title: "Закрыть все панели",
        group: "Вид",
        run: () => closeOtherPanes(),
      },
      {
        id: "editor-mode",
        title: "Режим редактора: предпросмотр или исходный текст",
        group: "Вид",
        run: () => toggleEditorMode(),
      },
      {
        id: "line-numbers",
        title: "Нумерация строк: показать или скрыть",
        group: "Вид",
        run: () => toggleLineNumbers(),
      },
      {
        id: "toggle-fold",
        title: treeFolded ? "Развернуть дерево" : "Свернуть дерево",
        group: "Вид",
        run: () => toggleFold(),
      },
      { id: "show-files", title: "Показать файлы", group: "Вид", run: () => showLeftMode("files") },
      { id: "show-tags", title: "Показать теги", group: "Вид", run: () => showLeftMode("tags") },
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
      {
        id: "check-updates",
        title: "Проверить обновления",
        group: "Справка",
        run: () => openUpdateCheck(),
      },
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
    closeOtherPanes,
    goBack,
    goForward,
    newBase,
    newCanvas,
    newFolder,
    newNote,
    openGraph,
    openUpdateCheck,
    saveActive,
    selectTheme,
    showLeftMode,
    splitActive,
    startRename,
    themeNames,
    toggleEditorMode,
    toggleFold,
    toggleLineNumbers,
    treeFolded,
  ]);

  /** The actions the menu of the note offers. */
  const crumbMenu = useMemo<MenuItem[]>(
    () =>
      commands
        .filter((command) => CRUMB_COMMANDS.includes(command.id))
        .map((command) => ({ id: command.id, title: command.title, run: command.run })),
    [commands],
  );

  /** The actions of the menu of the left sidebar, in the folder that was clicked on. */
  const sidebarItems = useMemo<MenuItem[]>(() => {
    const entry = sidebarMenu?.entry ?? null;
    const folder = sidebarMenu?.folder ?? "";
    return [
      ...(entry
        ? [{ id: "rename", title: "Переименовать", icon: "edit", run: () => startRename(entry) }]
        : []),
      {
        id: "new-note",
        title: "Новая заметка",
        icon: "new-note",
        run: () => void newNote(undefined, folder),
      },
      {
        id: "new-folder",
        title: "Новая папка",
        icon: "folder-plus",
        run: () => void newFolder(folder),
      },
      {
        id: "new-canvas",
        title: "Новый холст",
        icon: "canvas",
        run: () => void newCanvas(folder),
      },
      {
        id: "new-base",
        title: "Создать базу данных",
        icon: "database",
        run: () => void newBase(folder),
      },
    ];
  }, [newBase, newCanvas, newFolder, newNote, sidebarMenu, startRename]);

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
            documentKey={editorKeys.current[document.path] ?? document.path}
            title={tabName(document.path, kindOf(document.path))}
            readOnly={document.large}
            onChange={(text) => change(document.path, text)}
            onCursor={pane.id === activePaneId ? setCursor : undefined}
            onModeChange={pane.id === activePaneId ? setEditorMode : undefined}
            onRequestGotoLine={() => gotoInput.current?.focus()}
            zoom={zoom}
            onZoomChange={changeZoom}
            lineNumbers={lineNumbers}
          />
        </>
      );
    },
    [
      activePaneId,
      change,
      changeZoom,
      documents,
      files,
      lineNumbers,
      loadFull,
      openFile,
      searchTag,
      vaultPath,
      zoom,
    ],
  );

  /** The name of the document a pane shows in its title. */
  const paneTitle = useCallback(
    (pane: { id: string; tabId: string | null }) => {
      if (!pane.tabId) return "Панель свободна";
      if (pane.tabId === GRAPH_TAB) return GRAPH_TAB_NAME;
      if (isGraphTab(pane.tabId)) return LOCAL_GRAPH_NAME;
      return tabs.find((tab) => tab.id === pane.tabId)?.name ?? tabName(pane.tabId, kindOf(pane.tabId));
    },
    [tabs],
  );

  /** Whether the working space is split, so that every pane carries a title. */
  const split = useMemo(() => leaves(panes).length > 1, [panes]);

  const ordered = useMemo(
    () => [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)],
    [tabs],
  );

  /** The document the breadcrumbs name. */
  const activeTab = tabs.find((tab) => tab.id === activeTabId);

  /** The release the start has found, as long as the user has not hidden it. */
  const updateNotice =
    !updateDismissed && updateStatus?.state === "available" ? updateStatus : null;

  return (
    <div className={`app${bridge.kind === "browser" ? " is-browser" : ""}`}>
      <TitleBar
        leftOpen={leftOpen}
        onToggleLeft={() => setLeftOpen((current) => !current)}
        vaultEditing={vaultEditing}
        onToggleVault={() => setVaultEditing((current) => !current)}
        searchActive={searchOpen}
        onSearch={() => setSearchOpen(true)}
        bookmarksActive={leftOpen && leftMode === "bookmarks"}
        onBookmarks={() =>
          leftOpen && leftMode === "bookmarks" ? setLeftMode("files") : showLeftMode("bookmarks")
        }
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
          onSearch={() => setSearchOpen(true)}
          onGraph={() => openGraph("global")}
          onMcp={() => setMcpOpen((current) => !current)}
          onSplitColumns={() => splitActive("columns")}
          onSplitRows={() => splitActive("rows")}
        />

        {leftOpen && (
          <aside className="app-sidebar app-sidebar-left" onContextMenu={openSidebarMenu}>
            <SidebarActions
              onNewNote={() => void newNote()}
              onNewFolder={() => void newFolder()}
              onNewCanvas={() => void newCanvas()}
              onNewBase={() => void newBase()}
              foldable={treeFolders.length > 0}
              folded={treeFolded}
              onToggleFold={toggleFold}
            />
            <LeftSidebar
              mode={leftMode}
              files={files}
              folders={folders}
              activePath={activeTabId}
              onOpen={(path) => void openFile(path)}
              bookmarks={bookmarks}
              onToggleBookmark={toggleBookmark}
              tags={tags}
              onTag={(tag) => void searchTag(tag)}
              collapsed={collapsed}
              onToggleCollapse={toggleCollapse}
              renaming={renaming}
              onRename={(path, name) => void commitRename(path, name)}
              onRenameCancel={cancelRename}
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
            lineNumbers={lineNumbers}
            onToggleLineNumbers={toggleLineNumbers}
            menu={crumbMenu}
            onOpenPalette={() => setPaletteOpen(true)}
          />

          {updateNotice && (
            <div className="app-update-notice">
              <span>Доступно обновление MCPad {updateNotice.version}</span>
              <span className="app-update-notice-actions">
                <button type="button" onClick={openUpdateDetails}>
                  Подробнее
                </button>
                <button type="button" onClick={() => setUpdateDismissed(true)}>
                  Скрыть
                </button>
              </span>
            </div>
          )}

          <section className="app-editor">
            <PaneTree
              node={panes}
              activePaneId={activePaneId}
              renderLeaf={renderLeaf}
              onFocus={setActivePaneId}
              split={split}
              paneTitle={paneTitle}
              onClose={closePaneById}
              onMenu={
                split
                  ? (paneId, x, y) =>
                      setPaneMenu({
                        paneId,
                        x: Math.min(x, window.innerWidth - 240),
                        y: Math.min(y, window.innerHeight - 80),
                      })
                  : undefined
              }
            />
          </section>

          <footer className="app-statusbar">
            <span className="app-status-text">{status}</span>
            {active && stats && (
              <span className="app-status-stats">
                <span>Обратных ссылок: {backlinkCount}</span>
                <span>Свойств: {stats.properties}</span>
                {/* Only the beginning of a huge file stands in the editor, its text cannot be counted. */}
                {!active.large && <span>Слов: {stats.words}</span>}
                {!active.large && <span>Символов: {stats.characters}</span>}
              </span>
            )}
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
              <button type="button" className="app-update-button" onClick={openUpdateCheck}>
                Обновления
              </button>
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

      <SearchWindow
        open={searchOpen}
        query={query}
        onQueryChange={setQuery}
        regex={regex}
        onRegexChange={setRegex}
        caseSensitive={caseSensitive}
        onCaseChange={setCaseSensitive}
        report={report}
        searching={searching}
        error={searchError}
        onOpen={(path, line) => void openHit(path, line)}
        onCreate={(name) => {
          setSearchOpen(false);
          void newNote(name);
        }}
        onClose={() => setSearchOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        commands={commands}
        onClose={() => setPaletteOpen(false)}
      />

      <UpdateDialog
        open={updateOpen}
        status={updateStatus}
        checkOnOpen={updateCheckOnOpen}
        onStatus={setUpdateStatus}
        onApply={applyUpdate}
        onClose={() => setUpdateOpen(false)}
      />

      {mcpOpen && (
        <McpPanel
          status={mcpStatus}
          pending={mcpWrites}
          onResolve={(id, allow) => void resolveWrite(id, allow)}
          onClose={() => setMcpOpen(false)}
        />
      )}

      {paneMenu && (
        <Menu
          className="is-context"
          style={{ left: paneMenu.x, top: paneMenu.y }}
          label="Меню панели"
          items={[
            {
              id: "close-pane",
              title: "Закрыть панель",
              run: () => closePaneById(paneMenu.paneId),
            },
            {
              id: "close-other-panes",
              title: "Закрыть все панели",
              run: () => keepOnlyPaneById(paneMenu.paneId),
            },
          ]}
          onClose={() => setPaneMenu(null)}
        />
      )}

      {sidebarMenu && (
        <Menu
          className="is-context"
          style={{ left: sidebarMenu.x, top: sidebarMenu.y }}
          label="Меню левой панели"
          items={sidebarItems}
          onClose={() => setSidebarMenu(null)}
        />
      )}
    </div>
  );
}
