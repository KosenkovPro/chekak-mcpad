import { version } from "../../package.json";
import type { ThemeDocument } from "../theme/types.ts";
import type {
  AppInfo,
  Bridge,
  DownloadedFile,
  McpStatus,
  OpenDocument,
  PendingWrite,
  RenameReport,
  SearchHit,
  SearchOptions,
  SearchReport,
  SessionState,
  UpdateProgress,
  UpdateStatus,
  VaultFile,
} from "./types.ts";

const SAMPLE_FILES: Record<string, string> = {
  "notes/welcome.md": [
    "# Добро пожаловать в MCPad",
    "",
    "Этот файл живёт в памяти браузера. Когда ядро на Rust будет собрано,",
    "тот же интерфейс будет читать настоящий Vault.",
    "",
    "- обычный Markdown",
    "- без проприетарных форматов",
    "- с живым доступом агентов по MCP",
    "",
    "Дальше: [[architecture]], [[regex]] и [[ideas]].",
    "",
    "#тест #демо",
  ].join("\n"),
  "notes/architecture.md": [
    "# Архитектура",
    "",
    "| Слой | Технология |",
    "| --- | --- |",
    "| Ядро | Rust |",
    "| Интерфейс | Tauri v2 + CodeMirror 6 |",
    "| Холст | React Flow |",
    "",
    "Вернуться: [[welcome]]. Связи: [[ideas]].",
    "",
    "#архитектура",
  ].join("\n"),
  "notes/regex.md": [
    "# Проверка поиска",
    "",
    "первая строка",
    "вторая строка",
    "третья строка",
    "четвертая строка",
    "",
    "Смотри [[welcome]] и [[architecture]].",
    "",
    "#тест",
  ].join("\n"),
  "notes/ideas.md": [
    "# Идеи",
    "",
    "- быстрый поиск по заметкам",
    "- граф связей как в Obsidian",
    "- экспорт в PDF",
    "",
    "Подробнее: [[welcome]], [[architecture]].",
    "",
    "#идея",
  ].join("\n"),
  "board/idea.canvas": JSON.stringify(
    {
      nodes: [
        {
          id: "1",
          type: "text",
          text: "# Идея\n\nОписание узла",
          x: 0,
          y: 0,
          width: 320,
          height: 180,
        },
      ],
      edges: [],
    },
    null,
    2,
  ),
};

const drafts = new Map<string, string>();
/** The folders that hold no file, the way a vault keeps an empty folder. */
const folders = new Set<string>();
let session: SessionState = { tabs: [], active: null, splits: [] };

/** The handlers that watch how far a download of the stand is. */
const updateWatchers = new Set<(progress: UpdateProgress) => void>();
let updateCancelled = false;

/** The scenario of the update the stand plays, `?update=` names it. */
function updateScenario(): string {
  return new URLSearchParams(window.location.search).get("update") ?? "available";
}

/** The answer the stand gives when the interface asks for a newer release. */
function sampleUpdate(): UpdateStatus {
  const scenario = updateScenario();
  if (scenario === "up-to-date") {
    return { state: "upToDate", current: "0.2.1", latest: "0.2.1" };
  }
  if (scenario === "unsupported") {
    return {
      state: "unsupported",
      current: "0.2.1",
      latest: "0.9.0",
      page: "https://github.com/KosenkovPro/chekak-mcpad/releases/tag/v0.9.0",
    };
  }
  return {
    state: "available",
    current: "0.2.1",
    version: "0.9.0",
    asset: "MCPad_0.9.0_x64_portable.exe",
    size: 13_107_200,
    url: "https://github.com/KosenkovPro/chekak-mcpad/releases/download/v0.9.0/MCPad_0.9.0_x64_portable.exe",
    digest: "sha256:0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0",
    page: "https://github.com/KosenkovPro/chekak-mcpad/releases/tag/v0.9.0",
    notes: [
      "## Что нового",
      "",
      "- автоматическое обновление приложения",
      "- проверка SHA-256 скачанного файла",
      "",
    ].join("\n"),
  };
}

/** Waits a moment, so the stand shows what the shell does in its own time. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/** The path of the sample file that pretends to be huge. */
const BIG_PATH = "notes/big.md";

/** The number of lines the huge sample file shows without loading it fully. */
const BIG_PREVIEW_LINES = 5000;

/** The content of the huge sample file. */
const BIG_TEXT = Array.from(
  { length: BIG_PREVIEW_LINES },
  (_, index) => `строка ${index + 1} большого файла`,
).join("\n");

/** The path an entry has after a rename, when it is the entry or lies inside it. */
function moved(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** The folder a path lies in; the root of the vault is an empty string. */
function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** The path a relative destination names, or `null` when it leaves the vault. */
function resolve(dir: string, raw: string): string | null {
  const parts: string[] = [];
  for (const part of `${dir}/${raw}`.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.length > 0 ? parts.join("/") : null;
}

/** The path of an entry as a link of a note in `dir` writes it. */
function relative(dir: string, path: string): string {
  const from = dir.split("/").filter((part) => part.length > 0);
  const to = path.split("/");
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common += 1;
  const up = from.slice(common).map(() => "..");
  return [...up, ...to.slice(common)].join("/");
}

/**
 * Rewrites the links of a note that point at the renamed entry.
 *
 * The stand keeps the rules plain: a wiki link follows when its target names
 * the entry as a path or as a bare name, a Markdown link follows when its
 * destination is the path of the entry. The tests of the Rust core are the
 * authority on the rules; this only lets the interface be tried without it.
 */
function rewriteLinks(
  text: string,
  dir: string,
  from: string,
  to: string,
  folder: boolean,
): [string, number] {
  const bare = (path: string): string => path.replace(/\.md$/i, "");
  const name = from.split("/").pop() ?? from;
  const newName = to.split("/").pop() ?? to;
  let links = 0;

  let out = text.replace(/\[\[([^[\]\n]+)\]\]/g, (whole, inner: string) => {
    const [head, ...alias] = inner.split("|");
    const [raw, ...heading] = head.split("#");
    const target = raw.trim();

    let next: string | null = null;
    if (folder) {
      if (target.startsWith(`${from}/`)) next = `${to}${target.slice(from.length)}`;
    } else {
      const forms: [string, string][] = [
        [from, to],
        [bare(from), bare(to)],
        [name, newName],
        [bare(name), bare(newName)],
      ];
      next = forms.find(([old]) => old === target)?.[1] ?? null;
    }
    if (next === null) return whole;

    links += 1;
    const tail = `${heading.length > 0 ? `#${heading.join("#")}` : ""}${alias.length > 0 ? `|${alias.join("|")}` : ""}`;
    return `[[${raw.replace(target, next)}${tail}]]`;
  });

  out = out.replace(/\]\(([^)\s]+)\)/g, (whole, destination: string) => {
    if (
      destination.startsWith("#") ||
      destination.startsWith("<") ||
      destination.includes("://") ||
      destination.includes("%")
    ) {
      return whole;
    }

    const [raw, ...anchor] = destination.split("#");
    const fromRoot = raw.startsWith("/");
    const path = fromRoot ? resolve("", raw.slice(1)) : resolve(dir, raw);
    if (path === null) return whole;

    let next: string | null = null;
    if (folder) {
      if (path === from) next = to;
      else if (path.startsWith(`${from}/`)) next = `${to}${path.slice(from.length)}`;
    } else if (path === from) {
      next = to;
    }
    if (next === null) return whole;

    links += 1;
    // A note that lies inside the renamed folder moves with it, so its
    // relative links are written for the folder it will stand in.
    const relativePath = relative(folder ? moved(dir, from, to) : dir, next);
    const written = fromRoot
      ? `/${next}`
      : `${raw.startsWith("./") && !relativePath.startsWith("..") ? "./" : ""}${relativePath}`;
    return `](${written}${anchor.length > 0 ? `#${anchor.join("#")}` : ""})`;
  });

  return [out, links];
}

/**
 * Bridge used while the desktop shell runs in a plain browser.
 *
 * It keeps the vault in memory and serves the real theme files, so the whole
 * interface can be developed and reviewed without a compiled backend.
 */
export const browserBridge: Bridge = {
  kind: "browser",

  async appInfo(): Promise<AppInfo> {
    // The stand follows `?locale=en`, so the section can be seen in the other
    // language without a configuration file.
    const locale = new URLSearchParams(window.location.search).get("locale") === "en" ? "en" : "ru";
    return { version, locale };
  },

  async initialVault(): Promise<string | null> {
    return null;
  },

  async initialFile(): Promise<string | null> {
    return null;
  },

  async openVault(): Promise<void> {
    // Nothing to do, the browser bridge always uses the sample vault.
  },

  async listFiles(): Promise<VaultFile[]> {
    const files: VaultFile[] = Object.entries(SAMPLE_FILES).map(([path, text]) => ({
      path,
      name: path.split("/").pop() ?? path,
      kind: path.endsWith(".md") ? "note" : path.endsWith(".canvas") ? "canvas" : "other",
      size: new TextEncoder().encode(text).length,
    }));

    // The huge sample file is not a part of the map until it is written, so
    // it is added here; a written copy must not show up twice.
    if (!(BIG_PATH in SAMPLE_FILES)) {
      files.push({
        path: BIG_PATH,
        name: "big.md",
        kind: "note",
        size: new TextEncoder().encode(BIG_TEXT).length,
      });
    }

    return files;
  },

  async listFolders(): Promise<string[]> {
    return [...folders].sort();
  },

  async createFolder(path: string): Promise<void> {
    if (folders.has(path) || path in SAMPLE_FILES) {
      throw new Error(`Папка уже есть: ${path}`);
    }
    folders.add(path);
  },

  async rename(from: string, to: string, updateLinks = true): Promise<RenameReport> {
    if (from === BIG_PATH) {
      throw new Error("Большой файл стенда не переименовывается");
    }
    if (from === to) {
      throw new Error(`Запись уже называется «${from}»`);
    }
    if (folderOf(from) !== folderOf(to)) {
      throw new Error("Переименование оставляет запись в её папке");
    }

    const inside = (path: string): boolean => path.startsWith(`${from}/`);
    const folder = folders.has(from) || Object.keys(SAMPLE_FILES).some(inside);
    if (!folder && !(from in SAMPLE_FILES)) {
      throw new Error(`Нет такой записи: ${from}`);
    }

    const taken = (path: string): boolean =>
      path in SAMPLE_FILES ||
      folders.has(path) ||
      [...folders].some((folder) => folder.startsWith(`${path}/`));
    if (taken(to) && to.toLowerCase() !== from.toLowerCase()) {
      throw new Error(`Имя занято: ${to}`);
    }

    // The links are resolved against the vault as it is before the rename.
    const next: Record<string, string> = {};
    const updated: string[] = [];
    let links = 0;

    for (const [path, text] of Object.entries(SAMPLE_FILES)) {
      const movedPath = moved(path, from, to);
      if (!updateLinks || !path.endsWith(".md")) {
        next[movedPath] = text;
        continue;
      }
      const [rewritten, count] = rewriteLinks(text, folderOf(path), from, to, folder);
      next[movedPath] = rewritten;
      if (count > 0) {
        updated.push(movedPath);
        links += count;
      }
    }

    for (const key of Object.keys(SAMPLE_FILES)) delete SAMPLE_FILES[key];
    Object.assign(SAMPLE_FILES, next);

    const movedFolders = [...folders].map((path) => moved(path, from, to));
    folders.clear();
    for (const path of movedFolders) folders.add(path);

    return { path: to, updated, links, failed: [] };
  },

  async readFile(path: string): Promise<OpenDocument> {
    if (path === BIG_PATH) {
      return {
        path,
        text: BIG_TEXT.split("\n").slice(0, BIG_PREVIEW_LINES).join("\n"),
        encoding: "UTF-8",
        lineEnding: "LF",
        large: true,
      };
    }

    const text = SAMPLE_FILES[path];
    if (text === undefined) {
      throw new Error(`Файл не найден: ${path}`);
    }
    return {
      path,
      text,
      encoding: "UTF-8",
      lineEnding: text.includes("\r\n") ? "CRLF" : "LF",
      large: false,
    };
  },

  async readFileFull(path: string): Promise<OpenDocument> {
    if (path === BIG_PATH) {
      return {
        path,
        text: BIG_TEXT,
        encoding: "UTF-8",
        lineEnding: "LF",
        large: false,
      };
    }
    return browserBridge.readFile(path);
  },

  async writeFile(
    path: string,
    text: string,
    _encoding?: string,
    lineEnding?: string,
    _complete?: boolean,
  ): Promise<string> {
    // A note is stored with LF, the way the vault service stores it.
    if (path.endsWith(".md")) {
      SAMPLE_FILES[path] = text.replace(/\r\n?/g, "\n");
      return "LF";
    }
    SAMPLE_FILES[path] = text;
    return lineEnding ?? "LF";
  },

  async convertFile(): Promise<void> {
    // The browser bridge has no encoding conversion.
  },

  async search(query: string, options: SearchOptions = {}): Promise<SearchReport> {
    const limit = options.maxResults ?? 100;
    const flags = options.caseSensitive ? "" : "i";
    let pattern: RegExp | null = null;

    if (options.regex) {
      try {
        pattern = new RegExp(query, flags);
      } catch {
        throw new Error("invalid regular expression");
      }
    }

    const matches = (text: string): boolean => {
      if (pattern) return pattern.test(text);
      if (options.caseSensitive) return text.includes(query);
      return text.toLowerCase().includes(query.toLowerCase());
    };

    const entries: [string, string][] = Object.entries(SAMPLE_FILES);
    if (!(BIG_PATH in SAMPLE_FILES)) entries.push([BIG_PATH, BIG_TEXT]);

    const files: string[] = [];
    const hits: SearchHit[] = [];

    for (const [path] of entries) {
      if (files.length >= limit) break;
      if (matches(path)) files.push(path);
    }

    for (const [path, text] of entries) {
      for (const [index, line] of text.split("\n").entries()) {
        if (hits.length >= limit) return { files, hits };
        if (!matches(line)) continue;
        hits.push({ path, line: index + 1, text: line.slice(0, 400) });
      }
    }

    return { files, hits };
  },

  async loadSession(): Promise<SessionState> {
    return session;
  },

  async saveSession(next: SessionState): Promise<void> {
    session = next;
  },

  async saveDraft(path: string, text: string): Promise<void> {
    drafts.set(path, text);
  },

  async loadDraft(path: string): Promise<string | null> {
    return drafts.get(path) ?? null;
  },

  async discardDraft(path: string): Promise<void> {
    drafts.delete(path);
  },

  async listThemes(): Promise<string[]> {
    return ["dark", "light", "high-contrast"];
  },

  async loadTheme(name: string): Promise<ThemeDocument> {
    const response = await fetch(`/themes/${name}.json`);
    if (!response.ok) {
      throw new Error(`Тема не найдена: ${name}`);
    }
    return (await response.json()) as ThemeDocument;
  },

  async mcpStatus(): Promise<McpStatus> {
    // The browser has no server of its own, the panel shows that plainly.
    return {
      enabled: false,
      url: null,
      port: null,
      token: null,
      pending: 0,
    };
  },

  async mcpPendingWrites(): Promise<PendingWrite[]> {
    return [];
  },

  async mcpResolveWrite(): Promise<boolean> {
    return false;
  },

  onMcpPending(): () => void {
    return () => undefined;
  },

  onMcpSettled(): () => void {
    return () => undefined;
  },

  async updateCheck(): Promise<UpdateStatus> {
    await wait(400);
    if (updateScenario() === "error") {
      throw new Error("the request to GitHub timed out");
    }
    return sampleUpdate();
  },

  async updateStartupCheck(): Promise<UpdateStatus | null> {
    return browserBridge.updateCheck();
  },

  async updateDownload(): Promise<DownloadedFile> {
    const status = sampleUpdate();
    if (status.state !== "available") {
      throw new Error("no update is available, check for updates first");
    }

    updateCancelled = false;
    for (let step = 1; step <= 10; step += 1) {
      await wait(120);
      if (updateCancelled) throw new Error("the download was cancelled");
      const progress: UpdateProgress = {
        received: Math.round((status.size * step) / 10),
        total: status.size,
      };
      for (const watcher of updateWatchers) watcher(progress);
    }

    return {
      path: `C:\\Users\\user\\AppData\\Local\\MCPad\\updates\\${status.asset}`,
      size: status.size,
      digest: status.digest,
    };
  },

  async updateCancelDownload(): Promise<void> {
    updateCancelled = true;
  },

  async updateApply(): Promise<void> {
    // A tab of the browser stays open: the stand only shows what the shell does.
    await wait(600);
  },

  async updateOpenPage(url: string): Promise<void> {
    window.open(url, "_blank", "noopener");
  },

  async openLink(url: string): Promise<void> {
    window.open(url, "_blank", "noopener");
  },

  onUpdateProgress(handler: (progress: UpdateProgress) => void): () => void {
    updateWatchers.add(handler);
    return () => {
      updateWatchers.delete(handler);
    };
  },

  async windowStartDragging(): Promise<void> {
    // A browser tab has no window of its own to move.
  },

  async windowMinimize(): Promise<void> {
    // A browser tab has no window of its own to minimize.
  },

  async windowToggleMaximize(): Promise<void> {
    // A browser tab has no window of its own to maximize.
  },

  async windowClose(): Promise<void> {
    // A browser tab is never closed by the shell.
  },

  async windowIsMaximized(): Promise<boolean> {
    return false;
  },
};
