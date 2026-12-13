/**
 * Access to the Rust core.
 *
 * The frontend never touches the file system directly. It calls the bridge,
 * which is either the Tauri implementation (real vault, real files) or the
 * browser implementation used for UI work without a compiled backend.
 */

import type { ThemeDocument } from "../theme/types.ts";

export type FileKind = "note" | "canvas" | "other";

export interface VaultFile {
  /** Path relative to the vault root. */
  path: string;
  /** File name including the extension. */
  name: string;
  /** Kind of the file. */
  kind: FileKind;
  /** Size in bytes. */
  size: number;
}

export interface OpenDocument {
  /** Path relative to the vault root. */
  path: string;
  /** Content of the file. */
  text: string;
  /** Encoding label, for example `UTF-8`. */
  encoding: string;
  /** Line ending label, `LF` or `CRLF`. */
  lineEnding: string;
  /** Whether the file was opened in lazy mode because it is huge. */
  large: boolean;
}

/** One open tab, mirrored from the session of the core. */
export interface TabState {
  /** Path relative to the vault root. */
  path: string;
  /** Caret position as line and column. */
  caret?: [number, number] | null;
  /** Vertical scroll offset. */
  scroll?: number;
  /** Whether the tab is pinned. */
  pinned?: boolean;
}

/** How a search is performed. */
export interface SearchOptions {
  /** Treat the query as a regular expression instead of plain text. */
  regex?: boolean;
  /** Compare the query with the text exactly, ignoring the letter case. */
  caseSensitive?: boolean;
  /** Only look inside this directory of the vault. */
  prefix?: string | null;
  /** Stop the search after this many matches. */
  maxResults?: number;
  /** Skip files that are bigger than this. */
  maxFileBytes?: number;
}

/** A single match inside a file. */
export interface SearchHit {
  /** Path of the file, relative to the vault root. */
  path: string;
  /** Number of the line, counted from one. */
  line: number;
  /** The text of the line, shortened when it is very long. */
  text: string;
}

/** The answer of a search over the names and the text of the files. */
export interface SearchReport {
  /** The paths of the files whose path matches the query. */
  files: string[];
  /** The lines that match the query. */
  hits: SearchHit[];
}

/** The answer of a rename. */
export interface RenameReport {
  /** The path of the entry after the rename. */
  path: string;
  /** The notes whose links were rewritten, with the paths they have after the rename. */
  updated: string[];
  /** How many links were rewritten. */
  links: number;
  /** The notes whose links could not be rewritten. */
  failed: string[];
}

/** The persisted editor session. */
export interface SessionState {
  /** Open tabs, in the order they were opened. */
  tabs: TabState[];
  /** Path of the active tab. */
  active?: string | null;
  /** Splits of the editor layout. */
  splits?: string[];
}

/** The state of the MCP server of the application. */
export interface McpStatus {
  /** Whether the server listens. */
  enabled: boolean;
  /** The address of the protocol. */
  url: string | null;
  /** The port of the server. */
  port: number | null;
  /** The token a client has to send. */
  token: string | null;
  /** The number of the changes that wait for the answer of the user. */
  pending: number;
}

/** A change of an AI agent that waits for the answer of the user. */
export interface PendingWrite {
  /** The identifier of the request. */
  id: string;
  /** The tool that asks for the change. */
  tool: string;
  /** Path of the file, relative to the vault. */
  path: string;
  /** A short description of the change. */
  summary: string;
  /** The beginning of the new content. */
  preview: string | null;
}

/** The answer of a check for a newer release of the application. */
export type UpdateStatus =
  | {
      state: "upToDate";
      /** The version that runs. */
      current: string;
      /** The version of the latest release. */
      latest: string;
    }
  | {
      state: "available";
      /** The version that runs. */
      current: string;
      /** The version of the release. */
      version: string;
      /** The name of the file to download. */
      asset: string;
      /** The size of the file in bytes. */
      size: number;
      /** The address of the file. */
      url: string;
      /** The checksum the downloaded bytes have to match. */
      digest: string;
      /** The page of the release. */
      page: string;
      /** The notes of the release, in Markdown. */
      notes: string;
    }
  | {
      state: "unsupported";
      /** The version that runs. */
      current: string;
      /** The version of the latest release. */
      latest: string;
      /** The page of the release, for a download by hand. */
      page: string;
    };

/** How far a download of an update is. */
export interface UpdateProgress {
  /** The bytes written so far. */
  received: number;
  /** The size of the whole file, when the server names it. */
  total: number | null;
}

/** A file of a release that was downloaded and passed its checksum. */
export interface DownloadedFile {
  /** Where the file lies. */
  path: string;
  /** How many bytes it holds. */
  size: number;
  /** The checksum of the release it was verified against. */
  digest: string;
}

/** What the shell says about the application itself. */
export interface AppInfo {
  /** The version of the build that runs. */
  version: string;
  /** The language of the interface, `ru` or `en`. */
  locale: string;
}

export interface Bridge {
  /** Which implementation is active. */
  readonly kind: "tauri" | "browser";
  /** The version of the build and the language of the interface. */
  appInfo(): Promise<AppInfo>;
  /** The vault the application was started with, if there is one. */
  initialVault(): Promise<string | null>;
  /** The file the application was started with, relative to the vault. */
  initialFile(): Promise<string | null>;
  /** Opens a vault directory. */
  openVault(root: string): Promise<void>;
  /** Lists the files of the open vault. */
  listFiles(): Promise<VaultFile[]>;
  /** Lists the folders of the open vault, empty ones included. */
  listFolders(): Promise<string[]>;
  /** Creates a folder of the open vault. */
  createFolder(path: string): Promise<void>;
  /**
   * Renames a note or a folder of the open vault.
   *
   * The entry stays in its folder. Unless `updateLinks` is turned off, every
   * note that points at the entry gets its links rewritten.
   */
  rename(from: string, to: string, updateLinks?: boolean): Promise<RenameReport>;
  /** Reads a file of the open vault. */
  readFile(path: string): Promise<OpenDocument>;
  /** Reads a file of the open vault completely, no matter how big it is. */
  readFileFull(path: string): Promise<OpenDocument>;
  /**
   * Writes a file of the open vault, atomically.
   *
   * The line ending the file was written with is returned: a note is always
   * stored with `LF`, whatever it had on disk.
   */
  writeFile(
    path: string,
    text: string,
    encoding?: string,
    lineEnding?: string,
    complete?: boolean,
  ): Promise<string>;
  /** Converts a file to another encoding or line ending, in place. */
  convertFile(path: string, encoding?: string, lineEnding?: string): Promise<void>;
  /** Searches the names and the text of every file of the open vault. */
  search(query: string, options?: SearchOptions): Promise<SearchReport>;
  /** Reads the persisted session. */
  loadSession(): Promise<SessionState>;
  /** Writes the persisted session. */
  saveSession(session: SessionState): Promise<void>;
  /** Stores the unsaved content of a file. */
  saveDraft(path: string, text: string): Promise<void>;
  /** Reads the unsaved content of a file. */
  loadDraft(path: string): Promise<string | null>;
  /** Removes the unsaved content of a file. */
  discardDraft(path: string): Promise<void>;
  /** Names of the available themes. */
  listThemes(): Promise<string[]>;
  /** Loads a theme by name. */
  loadTheme(name: string): Promise<ThemeDocument>;
  /** The state of the MCP server. */
  mcpStatus(): Promise<McpStatus>;
  /** The changes of the AI agents that wait for the answer of the user. */
  mcpPendingWrites(): Promise<PendingWrite[]>;
  /** Answers a change of an AI agent. */
  mcpResolveWrite(id: string, allow: boolean): Promise<boolean>;
  /** Watches for the changes that wait for the answer of the user. */
  onMcpPending(handler: (request: PendingWrite) => void): () => void;
  /** Watches for the changes that were answered. */
  onMcpSettled(handler: (id: string) => void): () => void;
  /** Asks the repository whether a newer release exists. */
  updateCheck(): Promise<UpdateStatus>;
  /**
   * The check the application makes on its own when it starts.
   *
   * The answer is `null` when the check is turned off or when the repository
   * was asked less than a day ago.
   */
  updateStartupCheck(): Promise<UpdateStatus | null>;
  /** Downloads the file of the newer release and verifies its checksum. */
  updateDownload(): Promise<DownloadedFile>;
  /** Asks a download that is running to stop. */
  updateCancelDownload(): Promise<void>;
  /** Replaces the application with the downloaded file and restarts it. */
  updateApply(): Promise<void>;
  /** Opens the page of a release in the browser of the system. */
  updateOpenPage(url: string): Promise<void>;
  /** Opens a link of the application in the browser of the system. */
  openLink(url: string): Promise<void>;
  /** Watches how far a download is. */
  onUpdateProgress(handler: (progress: UpdateProgress) => void): () => void;
  /** Starts dragging the window by the empty part of its title bar. */
  windowStartDragging(): Promise<void>;
  /** Minimizes the window. */
  windowMinimize(): Promise<void>;
  /** Maximizes the window, or brings it back to the size it had before. */
  windowToggleMaximize(): Promise<void>;
  /** Closes the window the way the button of the system does. */
  windowClose(): Promise<void>;
  /** Tells whether the window fills the screen. */
  windowIsMaximized(): Promise<boolean>;
}

/** Decides which implementation to use. */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
