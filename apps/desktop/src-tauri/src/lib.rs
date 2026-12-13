//! The Tauri shell of MCPad.
//!
//! The shell owns the window and the vault that is currently open. All the
//! behaviour lives in the application service layer (`mcpad-app`), so the
//! commands here stay thin and the logic can be tested without a window.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use mcpad_app::{last_vault, remember_vault};
use mcpad_app::{OpenDocument, RenameReport, SearchOptions, SearchReport, VaultFile, VaultService};
use mcpad_core::config::AppConfig;
use mcpad_core::paths::AppPaths;
use mcpad_core::session::Session;
use mcpad_core::theme::Theme;
use mcpad_core::{Error, Result};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

mod links;
mod mcp;
mod update;

use mcp::{McpState, McpStatus, PendingWrite, SETTLED_EVENT};

/// State of the running application.
#[derive(Default)]
struct AppState {
    service: Mutex<Option<VaultService>>,
    /// The vault the application was started with.
    initial: Option<String>,
    /// The file the application was started with, relative to the vault.
    file: Option<String>,
}

impl AppState {
    fn service(&self) -> Result<VaultService> {
        let guard = self
            .service
            .lock()
            .map_err(|_| Error::message("the vault lock is poisoned"))?;
        guard
            .clone()
            .ok_or_else(|| Error::message("no vault is open"))
    }
}

/// Lists the files of the open vault.
#[tauri::command]
fn list_files(state: State<'_, AppState>) -> Result<Vec<VaultFile>> {
    state.service()?.list_files()
}

/// Lists the folders of the open vault, empty ones included.
#[tauri::command]
fn list_folders(state: State<'_, AppState>) -> Result<Vec<String>> {
    state.service()?.list_folders()
}

/// Creates a folder of the open vault.
#[tauri::command]
fn create_folder(path: String, state: State<'_, AppState>) -> Result<()> {
    state.service()?.create_folder(&path)
}

/// Renames a note or a folder of the open vault.
///
/// The entry stays in its folder. Unless `update_links` is turned off, every
/// note that points at the entry gets its links rewritten, and the answer
/// names the notes that were touched.
#[tauri::command]
fn rename_entry(
    from: String,
    to: String,
    update_links: Option<bool>,
    state: State<'_, AppState>,
) -> Result<RenameReport> {
    state
        .service()?
        .rename_entry(&from, &to, update_links.unwrap_or(true))
}

/// Reads a file of the open vault.
#[tauri::command]
fn read_file(path: String, state: State<'_, AppState>) -> Result<OpenDocument> {
    state.service()?.read_file(&path)
}

/// Reads a file of the open vault completely, no matter how big it is.
#[tauri::command]
fn read_file_full(path: String, state: State<'_, AppState>) -> Result<OpenDocument> {
    state.service()?.read_file_full(&path)
}

/// Writes a file of the open vault.
///
/// `complete` tells whether the text is the whole content of the file. A part
/// of a huge file is never written back, because that would cut the rest of
/// the note away.
///
/// The line ending the file was written with is returned, so the interface
/// shows what is on disk.
#[tauri::command]
fn write_file(
    path: String,
    text: String,
    encoding: Option<String>,
    line_ending: Option<String>,
    complete: Option<bool>,
    state: State<'_, AppState>,
) -> Result<String> {
    let written = state.service()?.write_file(
        &path,
        &text,
        encoding.as_deref(),
        line_ending.as_deref(),
        complete.unwrap_or(true),
    )?;
    Ok(written.label().to_string())
}

/// Converts a file to another encoding or line ending, in place.
#[tauri::command]
fn convert_file(
    path: String,
    encoding: Option<String>,
    line_ending: Option<String>,
    state: State<'_, AppState>,
) -> Result<()> {
    state
        .service()?
        .convert_file(&path, encoding.as_deref(), line_ending.as_deref())
}

/// Searches the names and the text of every file of the open vault.
///
/// One query finds the notes by their name and the lines that hold it. The
/// engine is the same one the MCP server offers, so the interface and an AI
/// agent see the same matches.
#[tauri::command]
fn search_vault(
    query: String,
    options: SearchOptions,
    state: State<'_, AppState>,
) -> Result<SearchReport> {
    state.service()?.search_vault(&query, &options)
}

/// Reads the persisted session of the vault.
#[tauri::command]
fn load_session(state: State<'_, AppState>) -> Result<Session> {
    Ok(state.service()?.load_session())
}

/// Writes the persisted session of the vault.
#[tauri::command]
fn save_session(session: Session, state: State<'_, AppState>) -> Result<()> {
    state.service()?.save_session(&session)
}

/// Stores the unsaved content of a file.
#[tauri::command]
fn save_draft(path: String, text: String, state: State<'_, AppState>) -> Result<()> {
    state.service()?.save_draft(&path, &text)
}

/// Reads the unsaved content of a file.
#[tauri::command]
fn load_draft(path: String, state: State<'_, AppState>) -> Result<Option<String>> {
    Ok(state.service()?.load_draft(&path))
}

/// Removes the unsaved content of a file.
#[tauri::command]
fn discard_draft(path: String, state: State<'_, AppState>) -> Result<()> {
    state.service()?.discard_draft(&path)
}

/// The built-in themes, compiled into the application.
///
/// A release must not depend on the directory it was built in, so the
/// documents are embedded instead of being read from the file system.
const BUILT_IN_THEMES: [(&str, &str); 3] = [
    ("dark", include_str!("../../../../theme/themes/dark.json")),
    ("light", include_str!("../../../../theme/themes/light.json")),
    (
        "high-contrast",
        include_str!("../../../../theme/themes/high-contrast.json"),
    ),
];

/// Names of the built-in themes.
#[tauri::command]
fn list_themes() -> Vec<String> {
    BUILT_IN_THEMES
        .iter()
        .map(|(name, _)| (*name).to_string())
        .collect()
}

/// Loads a theme by name.
#[tauri::command]
fn load_theme(name: String) -> Result<serde_json::Value> {
    let theme = built_in_theme(&name)?;
    serde_json::to_value(theme).map_err(Error::from)
}

/// Parses an embedded theme.
fn built_in_theme(name: &str) -> Result<Theme> {
    let source = BUILT_IN_THEMES
        .iter()
        .find(|(built_in, _)| *built_in == name)
        .map(|(_, source)| *source)
        .ok_or_else(|| Error::Config(format!("there is no built-in theme `{name}`")))?;
    Theme::from_json(source)
}

/// What the interface shows about the application itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    /// The version of this build.
    version: String,
    /// The language of the interface, `ru` or `en`.
    locale: String,
}

/// The version of the build and the language of the interface.
#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        locale: interface_locale(&load_config().locale).to_string(),
    }
}

/// The language the interface is written in.
///
/// The configuration names it. English is the only other language the
/// interface has words for, so everything else is shown in Russian.
fn interface_locale(configured: &str) -> &'static str {
    if configured.trim().to_ascii_lowercase().starts_with("en") {
        "en"
    } else {
        "ru"
    }
}

/// The configuration of the application, defaults when it cannot be read.
fn load_config() -> AppConfig {
    AppPaths::detect()
        .map(|paths| AppConfig::load(&paths.config_file()).unwrap_or_default())
        .unwrap_or_default()
}

/// Opens a link of the application in the browser of the system.
#[tauri::command]
fn open_link(url: String) -> Result<()> {
    links::open(&url)
}

/// The vault the application was started with, if there is one.
#[tauri::command]
fn initial_vault(state: State<'_, AppState>) -> Option<String> {
    state.initial.clone()
}

/// The file the application was started with, relative to the vault.
///
/// A document given on the command line opens in the first tab, the way a text
/// editor opens it.
#[tauri::command]
fn initial_file(state: State<'_, AppState>) -> Option<String> {
    state.file.clone()
}

/// The status of the MCP server of the application.
#[tauri::command]
fn mcp_status(state: State<'_, McpState>) -> McpStatus {
    state.status()
}

/// The changes of the AI clients that wait for the answer of the user.
#[tauri::command]
fn mcp_pending_writes(state: State<'_, McpState>) -> Vec<PendingWrite> {
    state.pending()
}

/// Answers a change of an AI client.
#[tauri::command]
fn mcp_resolve_write(id: String, allow: bool, app: AppHandle, state: State<'_, McpState>) -> bool {
    let answered = state.resolve(&id, allow);
    if answered {
        let _ = app.emit(SETTLED_EVENT, id);
    }
    answered
}

/// Turns a failure of the window into an error of the application.
fn window_error(action: &str, error: tauri::Error) -> Error {
    Error::message(format!("the window cannot be {action}: {error}"))
}

/// Starts dragging the window by the empty part of its title bar.
#[tauri::command]
fn window_start_dragging(window: tauri::WebviewWindow) -> Result<()> {
    window
        .start_dragging()
        .map_err(|error| window_error("dragged", error))
}

/// Minimizes the window.
#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) -> Result<()> {
    window
        .minimize()
        .map_err(|error| window_error("minimized", error))
}

/// Maximizes the window, or brings it back to the size it had before.
#[tauri::command]
fn window_toggle_maximize(window: tauri::WebviewWindow) -> Result<()> {
    if window
        .is_maximized()
        .map_err(|error| window_error("checked", error))?
    {
        window
            .unmaximize()
            .map_err(|error| window_error("restored", error))
    } else {
        window
            .maximize()
            .map_err(|error| window_error("maximized", error))
    }
}

/// Closes the window the way the button of the system does.
#[tauri::command]
fn window_close(window: tauri::WebviewWindow) -> Result<()> {
    window
        .close()
        .map_err(|error| window_error("closed", error))
}

/// Tells whether the window fills the screen.
#[tauri::command]
fn window_is_maximized(window: tauri::WebviewWindow) -> Result<bool> {
    window
        .is_maximized()
        .map_err(|error| window_error("checked", error))
}

/// Opens a vault and makes it the working directory of the application.
#[tauri::command]
fn open_vault(root: String, state: State<'_, AppState>, mcp: State<'_, McpState>) -> Result<()> {
    let service = VaultService::open(&root)?;
    let mut guard = state
        .service
        .lock()
        .map_err(|_| Error::message("the vault lock is poisoned"))?;
    *guard = Some(service);
    // The vault is remembered, so the next start reopens it without a dialog.
    let _ = remember_vault(Path::new(&root));
    // The MCP server follows the vault of the application.
    mcp.bind_vault(Path::new(&root))?;
    Ok(())
}

/// Decides which vault the application starts with and which file it opens.
///
/// The path from the command line wins, then the vault of the previous run.
fn resolve_target(argument: Option<String>) -> (Option<String>, Option<String>) {
    let known = last_vault();
    match argument {
        Some(raw) => {
            let (vault, file) = split_target(Path::new(&raw), known.as_deref());
            (vault.map(|path| path.to_string_lossy().into_owned()), file)
        }
        None => (known.map(|path| path.to_string_lossy().into_owned()), None),
    }
}

/// Splits the target of the command line into a vault and a file.
///
/// A file opens the directory that holds it as the vault, the way a text
/// editor opens a document. A directory is the vault itself. A file of a vault
/// the application already knows keeps that vault.
fn split_target(argument: &Path, known: Option<&Path>) -> (Option<PathBuf>, Option<String>) {
    let path = absolute_path(argument);
    let is_file = std::fs::metadata(&path)
        .map(|meta| meta.is_file())
        .unwrap_or(false);
    if !is_file {
        return (Some(path), None);
    }

    if let Some(vault) = known {
        if let Ok(relative) = path.strip_prefix(vault) {
            let name = relative.to_string_lossy().replace('\\', "/");
            if !name.is_empty() {
                return (Some(vault.to_path_buf()), Some(name));
            }
        }
    }

    let Some(parent) = path.parent() else {
        return (Some(path), None);
    };
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    (Some(parent.to_path_buf()), Some(name))
}

/// Makes a path absolute, so the vault of the application never depends on the
/// current directory of the process.
fn absolute_path(path: &Path) -> PathBuf {
    if path.is_absolute() {
        return path.to_path_buf();
    }
    std::env::current_dir()
        .map(|dir| dir.join(path))
        .unwrap_or_else(|_| path.to_path_buf())
}

/// Starts the desktop shell.
///
/// The first argument is the vault to open, exactly like the planned `ckm .`
/// command of the command line interface. A file opens its directory as the
/// vault and the document itself in the first tab.
pub fn run() {
    // The update works without a window, so the flags that ask for it are read
    // before the shell is built.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(mode) = update::mode(&args) {
        std::process::exit(update::run_mode(mode));
    }
    // What an earlier update left next to the application goes away at the
    // next start.
    if let Ok(target) = update::target() {
        update::cleanup_later(target);
    }

    let argument = args.into_iter().next().filter(|arg| !arg.starts_with('-'));
    let (initial, file) = resolve_target(argument);

    tauri::Builder::default()
        .setup(move |app| {
            // The vault is opened before the window appears, so the interface
            // starts with a ready tree instead of an empty screen.
            let service = initial
                .as_ref()
                .and_then(|root| VaultService::open(root).ok());
            if service.is_some() {
                if let Some(root) = initial.as_ref() {
                    let _ = remember_vault(Path::new(root));
                }
            }
            app.manage(AppState {
                service: Mutex::new(service),
                initial: initial.clone(),
                file: file.clone(),
            });

            // The MCP server listens on the loopback interface from the start
            // and follows the vault of the application.
            let mcp = McpState::start(app.handle())?;
            if let Some(root) = initial.as_ref() {
                let _ = mcp.bind_vault(Path::new(root));
            }
            app.manage(mcp);
            app.manage(update::Updates::new());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_files,
            list_folders,
            create_folder,
            rename_entry,
            read_file,
            read_file_full,
            write_file,
            convert_file,
            search_vault,
            load_session,
            save_session,
            save_draft,
            load_draft,
            discard_draft,
            list_themes,
            load_theme,
            app_info,
            open_link,
            initial_vault,
            initial_file,
            open_vault,
            mcp_status,
            mcp_pending_writes,
            mcp_resolve_write,
            update::update_check,
            update::update_startup_check,
            update::update_download,
            update::update_cancel_download,
            update::update_apply,
            update::update_open_page,
            window_start_dragging,
            window_minimize,
            window_toggle_maximize,
            window_close,
            window_is_maximized
        ])
        .run(tauri::generate_context!())
        .expect("failed to start the MCPad shell");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_opens_the_directory_that_holds_it() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("note.md");
        std::fs::write(&file, "# note").unwrap();

        let (vault, name) = split_target(&file, None);

        assert_eq!(vault, Some(dir.path().to_path_buf()));
        assert_eq!(name, Some("note.md".to_string()));
    }

    #[test]
    fn a_directory_is_the_vault_itself() {
        let dir = tempfile::tempdir().unwrap();

        let (vault, name) = split_target(dir.path(), None);

        assert_eq!(vault, Some(dir.path().to_path_buf()));
        assert_eq!(name, None);
    }

    #[test]
    fn a_file_of_a_known_vault_keeps_that_vault() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("notes").join("note.md");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "# note").unwrap();

        let (vault, name) = split_target(&file, Some(dir.path()));

        assert_eq!(vault, Some(dir.path().to_path_buf()));
        assert_eq!(name, Some("notes/note.md".to_string()));
    }

    #[test]
    fn a_missing_path_stays_the_vault() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("nowhere");

        let (vault, name) = split_target(&missing, None);

        assert_eq!(vault, Some(missing));
        assert_eq!(name, None);
    }

    #[test]
    fn every_built_in_theme_is_embedded_and_parses() {
        let names = list_themes();
        assert_eq!(names, ["dark", "light", "high-contrast"]);

        for name in names {
            let theme = built_in_theme(&name).expect("a built-in theme must parse");
            assert_eq!(theme.mode.as_str(), name);
        }
    }

    #[test]
    fn an_unknown_theme_is_reported() {
        assert!(built_in_theme("nope").is_err());
    }

    #[test]
    fn the_language_of_the_interface_follows_the_configuration() {
        assert_eq!(interface_locale("ru"), "ru");
        assert_eq!(interface_locale("en"), "en");
        assert_eq!(interface_locale("en-US"), "en");
        assert_eq!(interface_locale(" EN "), "en");
        assert_eq!(interface_locale("de"), "ru");
        assert_eq!(interface_locale(""), "ru");
    }

    #[test]
    fn the_shell_names_the_version_of_its_build() {
        assert_eq!(app_info().version, env!("CARGO_PKG_VERSION"));
    }
}
