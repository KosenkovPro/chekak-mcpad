import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type { ThemeDocument } from "../theme/types.ts";
import type {
  AppInfo,
  Bridge,
  DownloadedFile,
  McpStatus,
  OpenDocument,
  PendingWrite,
  RenameReport,
  SearchOptions,
  SearchReport,
  SessionState,
  UpdateProgress,
  UpdateStatus,
  VaultFile,
} from "./types.ts";

/** Bridge backed by the Rust core through Tauri commands. */
export const tauriBridge: Bridge = {
  kind: "tauri",

  async appInfo(): Promise<AppInfo> {
    return invoke<AppInfo>("app_info");
  },

  async initialVault(): Promise<string | null> {
    return invoke<string | null>("initial_vault");
  },

  async initialFile(): Promise<string | null> {
    return invoke<string | null>("initial_file");
  },

  async openVault(root: string): Promise<void> {
    await invoke("open_vault", { root });
  },

  async listFiles(): Promise<VaultFile[]> {
    return invoke<VaultFile[]>("list_files");
  },

  async listFolders(): Promise<string[]> {
    return invoke<string[]>("list_folders");
  },

  async createFolder(path: string): Promise<void> {
    await invoke("create_folder", { path });
  },

  async rename(from: string, to: string, updateLinks = true): Promise<RenameReport> {
    return invoke<RenameReport>("rename_entry", { from, to, updateLinks });
  },

  async readFile(path: string): Promise<OpenDocument> {
    return invoke<OpenDocument>("read_file", { path });
  },

  async readFileFull(path: string): Promise<OpenDocument> {
    return invoke<OpenDocument>("read_file_full", { path });
  },

  async writeFile(
    path: string,
    text: string,
    encoding?: string,
    lineEnding?: string,
    complete = true,
  ): Promise<string> {
    return invoke<string>("write_file", { path, text, encoding, lineEnding, complete });
  },

  async convertFile(path: string, encoding?: string, lineEnding?: string): Promise<void> {
    await invoke("convert_file", { path, encoding, lineEnding });
  },

  async search(query: string, options: SearchOptions = {}): Promise<SearchReport> {
    // The names of the fields are the ones of the Rust struct, therefore they
    // are written in snake case here.
    return invoke<SearchReport>("search_vault", {
      query,
      options: {
        regex: options.regex ?? false,
        case_sensitive: options.caseSensitive ?? false,
        prefix: options.prefix ?? null,
        max_results: options.maxResults ?? 100,
        max_file_bytes: options.maxFileBytes ?? 1024 * 1024,
      },
    });
  },

  async loadSession(): Promise<SessionState> {
    return invoke<SessionState>("load_session");
  },

  async saveSession(session: SessionState): Promise<void> {
    await invoke("save_session", { session });
  },

  async saveDraft(path: string, text: string): Promise<void> {
    await invoke("save_draft", { path, text });
  },

  async loadDraft(path: string): Promise<string | null> {
    return invoke<string | null>("load_draft", { path });
  },

  async discardDraft(path: string): Promise<void> {
    await invoke("discard_draft", { path });
  },

  async listThemes(): Promise<string[]> {
    return invoke<string[]>("list_themes");
  },

  async loadTheme(name: string): Promise<ThemeDocument> {
    return invoke<ThemeDocument>("load_theme", { name });
  },

  async mcpStatus(): Promise<McpStatus> {
    return invoke<McpStatus>("mcp_status");
  },

  async mcpPendingWrites(): Promise<PendingWrite[]> {
    return invoke<PendingWrite[]>("mcp_pending_writes");
  },

  async mcpResolveWrite(id: string, allow: boolean): Promise<boolean> {
    return invoke<boolean>("mcp_resolve_write", { id, allow });
  },

  onMcpPending(handler: (request: PendingWrite) => void): () => void {
    return watch("mcp://pending-write", handler);
  },

  onMcpSettled(handler: (id: string) => void): () => void {
    return watch<string>("mcp://write-settled", handler);
  },

  async updateCheck(): Promise<UpdateStatus> {
    return invoke<UpdateStatus>("update_check");
  },

  async updateStartupCheck(): Promise<UpdateStatus | null> {
    return invoke<UpdateStatus | null>("update_startup_check");
  },

  async updateDownload(): Promise<DownloadedFile> {
    return invoke<DownloadedFile>("update_download");
  },

  async updateCancelDownload(): Promise<void> {
    await invoke("update_cancel_download");
  },

  async updateApply(): Promise<void> {
    await invoke("update_apply");
  },

  async updateOpenPage(url: string): Promise<void> {
    await invoke("update_open_page", { url });
  },

  async openLink(url: string): Promise<void> {
    await invoke("open_link", { url });
  },

  onUpdateProgress(handler: (progress: UpdateProgress) => void): () => void {
    return watch<UpdateProgress>("update://progress", handler);
  },

  async windowStartDragging(): Promise<void> {
    await invoke("window_start_dragging");
  },

  async windowMinimize(): Promise<void> {
    await invoke("window_minimize");
  },

  async windowToggleMaximize(): Promise<void> {
    await invoke("window_toggle_maximize");
  },

  async windowClose(): Promise<void> {
    await invoke("window_close");
  },

  async windowIsMaximized(): Promise<boolean> {
    return invoke<boolean>("window_is_maximized");
  },
};

/**
 * Subscribes to an event of the shell.
 *
 * The subscription is set up in the background, therefore the cleanup has to
 * wait for it: a listener that is disposed right away must not stay behind.
 */
function watch<T>(event: string, handler: (payload: T) => void): () => void {
  let stopped = false;
  let unlisten: (() => void) | undefined;

  void listen<T>(event, (message) => handler(message.payload)).then((dispose) => {
    if (stopped) {
      dispose();
    } else {
      unlisten = dispose;
    }
  });

  return () => {
    stopped = true;
    unlisten?.();
  };
}
