//! The update of the application, as the shell wires it.
//!
//! Every rule of the update lives in `mcpad_app::update` and is tested there.
//! This module is the seam to the outside: the network (ureq over the TLS of
//! the system), the window (commands and events of Tauri) and the operating
//! system (replacing the file of the running application, asking for the
//! rights of an administrator when the folder is protected).
//!
//! The executable also works without the window. `--update-check` prints
//! whether a newer release exists, `--update-download <dir>` fetches the file
//! of the release, `--update-now` replaces the application without asking, and
//! `--update-apply …` is the helper that does the replacing.

use std::fs;
use std::io::{Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mcpad_app::update::{
    self, ApplyRequest, Asset, Downloaded, Platform, ReleaseSource, UpdateStatus, Version,
};
use mcpad_core::config::AppConfig;
use mcpad_core::paths::AppPaths;
use mcpad_core::{Error, Result};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

/// The event that tells the interface how far a download is.
pub const PROGRESS_EVENT: &str = "update://progress";

/// How long the helper waits for the application to close.
const EXIT_TIMEOUT: Duration = Duration::from_secs(60);

/// The largest answer of the releases API that is read, in bytes.
const MAX_RELEASE_BYTES: u64 = 8 * 1024 * 1024;

/// How far a download is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// The bytes written so far.
    pub received: u64,
    /// The size of the whole file, when the server names it.
    pub total: Option<u64>,
}

/// A file that was downloaded and passed its checksum.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedFile {
    /// Where the file lies.
    pub path: String,
    /// How many bytes it holds.
    pub size: u64,
    /// The checksum of the release it was verified against.
    pub digest: String,
}

impl From<&Downloaded> for DownloadedFile {
    fn from(downloaded: &Downloaded) -> Self {
        Self {
            path: downloaded.path.to_string_lossy().into_owned(),
            size: downloaded.size,
            digest: downloaded.digest.clone(),
        }
    }
}

/// The releases of GitHub, over the TLS of the system.
struct HttpSource {
    check: ureq::Agent,
    file: ureq::Agent,
    cancelled: Arc<AtomicBool>,
}

impl HttpSource {
    fn new() -> Self {
        let user_agent = format!("MCPad-update/{}", env!("CARGO_PKG_VERSION"));
        let tls = || {
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .build()
        };

        // A check is a small request that has to answer quickly.
        let check = ureq::config::Config::builder()
            .user_agent(user_agent.clone())
            .tls_config(tls())
            .timeout_global(Some(Duration::from_secs(30)))
            .build()
            .new_agent();
        // A download may take as long as the connection keeps moving.
        let file = ureq::config::Config::builder()
            .user_agent(user_agent)
            .tls_config(tls())
            .timeout_connect(Some(Duration::from_secs(30)))
            .timeout_recv_response(Some(Duration::from_secs(30)))
            .build()
            .new_agent();

        Self {
            check,
            file,
            cancelled: Arc::new(AtomicBool::new(false)),
        }
    }

    /// The address the releases are read from.
    fn base(&self) -> Result<String> {
        update::api_base(std::env::var("MCPAD_UPDATE_API").ok().as_deref())
    }
}

impl ReleaseSource for HttpSource {
    fn latest(&self) -> Result<Vec<u8>> {
        let url = update::latest_url(&self.base()?);
        let mut response = self
            .check
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .call()
            .map_err(network_error)?;
        response
            .body_mut()
            .with_config()
            .limit(MAX_RELEASE_BYTES)
            .read_to_vec()
            .map_err(network_error)
    }

    fn download(
        &self,
        url: &str,
        destination: &Path,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<()> {
        let mut response = self.file.get(url).call().map_err(network_error)?;
        let total = response.body().content_length();
        let mut reader = response.body_mut().as_reader();
        let mut file = fs::File::create(destination).map_err(|e| Error::io(destination, e))?;
        let mut buffer = vec![0u8; 64 * 1024];
        let mut written = 0u64;

        loop {
            if self.cancelled.load(Ordering::Relaxed) {
                return Err(Error::message("the download was cancelled"));
            }
            let read = reader
                .read(&mut buffer)
                .map_err(|e| Error::io(destination, e))?;
            if read == 0 {
                break;
            }
            file.write_all(&buffer[..read])
                .map_err(|e| Error::io(destination, e))?;
            written += read as u64;
            progress(written, total);
        }
        file.flush().map_err(|e| Error::io(destination, e))?;
        Ok(())
    }
}

/// Turns a failure of the network into an error a person can read.
fn network_error(error: ureq::Error) -> Error {
    match error {
        ureq::Error::StatusCode(403) => Error::message(
            "GitHub refused the request: the limit of requests without a token is reached, try again later",
        ),
        ureq::Error::StatusCode(404) => {
            Error::message("the repository has no published release")
        }
        ureq::Error::StatusCode(code) => {
            Error::message(format!("GitHub answered with the status {code}"))
        }
        ureq::Error::Io(error) => Error::IoBare(error),
        ureq::Error::Timeout(_) => Error::message("the request to GitHub timed out"),
        other => Error::message(format!("the request to GitHub failed: {other}")),
    }
}

/// The update of the running application.
#[derive(Clone)]
pub struct Updates {
    inner: Arc<Inner>,
}

struct Inner {
    source: HttpSource,
    /// The file of the newer release the last check found.
    asset: Mutex<Option<Asset>>,
    /// The file that was downloaded and passed its checksum.
    downloaded: Mutex<Option<Downloaded>>,
}

impl Default for Updates {
    fn default() -> Self {
        Self::new()
    }
}

impl Updates {
    /// Builds the state of the update.
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Inner {
                source: HttpSource::new(),
                asset: Mutex::new(None),
                downloaded: Mutex::new(None),
            }),
        }
    }

    fn asset(&self) -> std::sync::MutexGuard<'_, Option<Asset>> {
        self.inner
            .asset
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn downloaded(&self) -> std::sync::MutexGuard<'_, Option<Downloaded>> {
        self.inner
            .downloaded
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// Asks the repository whether a newer release exists.
    pub fn check(&self) -> Result<UpdateStatus> {
        let status = update::check(&self.inner.source, &current_version()?, Platform::current())?;
        let asset = match &status {
            UpdateStatus::Available {
                asset,
                size,
                url,
                digest,
                ..
            } => Some(Asset {
                name: asset.clone(),
                size: *size,
                digest: Some(digest.clone()),
                url: url.clone(),
            }),
            _ => None,
        };
        *self.asset() = asset;
        remember_check();
        Ok(status)
    }

    /// The check the application makes on its own when it starts.
    ///
    /// Nothing is asked when the check is turned off or when the repository was
    /// asked less than a day ago.
    pub fn startup_check(&self) -> Result<Option<UpdateStatus>> {
        let config = load_config();
        if !config.update.check_on_start
            || !update::is_check_due(config.update.last_check, unix_now())
        {
            return Ok(None);
        }
        self.check().map(Some)
    }

    /// Downloads the file of the newer release into the data directory.
    pub fn download(&self, progress: &mut dyn FnMut(u64, Option<u64>)) -> Result<Downloaded> {
        let asset = self
            .asset()
            .clone()
            .ok_or_else(|| Error::message("no update is available, check for updates first"))?;
        let directory = downloads_dir()?;
        self.inner.source.cancelled.store(false, Ordering::Relaxed);

        let downloaded = update::download(&self.inner.source, &asset, &directory, progress)?;
        *self.downloaded() = Some(downloaded.clone());
        Ok(downloaded)
    }

    /// Asks a download that is running to stop.
    pub fn cancel(&self) {
        self.inner.source.cancelled.store(true, Ordering::Relaxed);
    }

    /// Starts the helper that replaces the application.
    ///
    /// The application has to leave afterwards: the helper waits for it and
    /// then moves the new file into its place. The answer tells whether the
    /// helper was started with the rights of an administrator.
    pub fn apply(&self) -> Result<bool> {
        let downloaded = self
            .downloaded()
            .clone()
            .ok_or_else(|| Error::message("no update file is downloaded"))?;
        let request = ApplyRequest {
            downloaded: downloaded.path,
            target: target()?,
            pid: std::process::id(),
            digest: downloaded.digest,
        };
        start_helper(&request)
    }
}

/// The version of this build.
fn current_version() -> Result<Version> {
    Version::parse(env!("CARGO_PKG_VERSION")).map_err(|error| {
        Error::message(format!(
            "the version of this build is not a version: {error}"
        ))
    })
}

/// The file an update replaces.
pub fn target() -> Result<PathBuf> {
    let current = std::env::current_exe().map_err(|error| Error::io("the application", error))?;
    let image = std::env::var_os("APPIMAGE").map(PathBuf::from);
    Ok(update::update_target(&current, image.as_deref()))
}

/// The folder the files of the releases are downloaded into.
fn downloads_dir() -> Result<PathBuf> {
    let paths = AppPaths::detect()?;
    Ok(paths.data_dir.join("updates"))
}

/// The configuration of the application, defaults when it cannot be read.
fn load_config() -> AppConfig {
    AppPaths::detect()
        .map(|paths| AppConfig::load(&paths.config_file()).unwrap_or_default())
        .unwrap_or_default()
}

/// Stores the moment the repository was asked, so the next start stays quiet
/// for a day.
fn remember_check() {
    let Ok(paths) = AppPaths::detect() else {
        return;
    };
    let file = paths.config_file();
    let mut config = AppConfig::load(&file).unwrap_or_default();
    config.update.last_check = Some(unix_now());
    if let Err(error) = config.save(&file) {
        eprintln!("mcpad: the time of the update check was not stored: {error}");
    }
}

/// Seconds since the Unix epoch.
fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default()
}

/// Removes what an earlier update left next to the application.
///
/// The helper that replaced the file still runs from the old one for a moment,
/// so the backup can only go once that process is gone.
pub fn cleanup_later(target: PathBuf) {
    std::thread::spawn(move || {
        for _ in 0..15 {
            if !update::backup_path(&target).exists() && !update::staged_path(&target).exists() {
                break;
            }
            update::cleanup(&target);
            if !update::backup_path(&target).exists() {
                break;
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

/// Whether a failure means the folder of the application is protected.
fn is_permission_denied(error: &Error) -> bool {
    match error {
        Error::Io { source, .. } | Error::IoBare(source) => {
            source.kind() == std::io::ErrorKind::PermissionDenied
        }
        _ => false,
    }
}

/// Starts the helper that replaces the file of the application.
///
/// The new file is staged first: when the folder of the application does not
/// let the user write, the helper is started with the rights of an
/// administrator instead, which asks the user for them.
fn start_helper(request: &ApplyRequest) -> Result<bool> {
    let executable =
        std::env::current_exe().map_err(|error| Error::io("the application", error))?;
    let arguments = update::apply_arguments(request);

    let elevated = match update::stage(&request.downloaded, &request.digest, &request.target) {
        Ok(_) => false,
        Err(error) if is_permission_denied(&error) => true,
        Err(error) => return Err(error),
    };

    if elevated {
        return run_elevated(&executable, &arguments);
    }
    std::process::Command::new(&executable)
        .args(&arguments)
        .spawn()
        .map_err(|error| Error::io(&executable, error))?;
    Ok(false)
}

/// Starts the helper with the rights of an administrator.
#[cfg(windows)]
fn run_elevated(executable: &Path, arguments: &[String]) -> Result<bool> {
    use std::os::windows::ffi::OsStrExt as _;
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let file: Vec<u16> = executable
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let directory = executable.parent().map(|parent| {
        parent
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect::<Vec<u16>>()
    });
    let verb = wide("runas");
    let parameters = wide(&join_arguments(arguments));

    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR(parameters.as_ptr()),
            directory
                .as_ref()
                .map_or(PCWSTR::null(), |dir| PCWSTR(dir.as_ptr())),
            SW_HIDE,
        )
    };
    // A value of 32 or less is an error code, not a handle.
    if result.0 as usize <= 32 {
        return Err(Error::message(format!(
            "Windows did not start the update with the rights of an administrator (code {})",
            result.0 as usize
        )));
    }
    Ok(true)
}

/// Starts the helper with the rights of an administrator.
///
/// Only Windows asks the user for them; everywhere else the folder has to be
/// one the user can write to.
#[cfg(not(windows))]
fn run_elevated(_executable: &Path, _arguments: &[String]) -> Result<bool> {
    Err(Error::message(
        "the folder of the application is not writable, start MCPad with the rights of an administrator or move it to a folder you own",
    ))
}

/// A text as a wide string with the terminator Windows expects.
#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// The arguments of the helper as one string, the way `ShellExecuteW` takes
/// them.
fn join_arguments(arguments: &[String]) -> String {
    arguments
        .iter()
        .map(|argument| quote_argument(argument))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Quotes an argument the way the command line of Windows is parsed.
fn quote_argument(argument: &str) -> String {
    if !argument.is_empty() && !argument.chars().any(|ch| ch.is_whitespace() || ch == '"') {
        return argument.to_string();
    }

    let mut quoted = String::with_capacity(argument.len() + 2);
    quoted.push('"');
    let mut backslashes = 0;
    for ch in argument.chars() {
        match ch {
            '\\' => backslashes += 1,
            '"' => {
                quoted.push_str(&"\\".repeat(backslashes * 2 + 1));
                quoted.push('"');
                backslashes = 0;
            }
            _ => {
                quoted.push_str(&"\\".repeat(backslashes));
                backslashes = 0;
                quoted.push(ch);
            }
        }
    }
    quoted.push_str(&"\\".repeat(backslashes * 2));
    quoted.push('"');
    quoted
}

/// Waits until the application that is being replaced has left.
#[cfg(windows)]
fn wait_for_exit(pid: u32) -> Result<()> {
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE,
    };

    let timeout = EXIT_TIMEOUT.as_millis().min(u32::MAX as u128) as u32;
    // A process that is already gone cannot be opened, which is the normal
    // case when the application closed quickly.
    let Ok(handle) = (unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) }) else {
        return Ok(());
    };
    let waited = unsafe { WaitForSingleObject(handle, timeout) };
    unsafe {
        let _ = CloseHandle(handle);
    }
    if waited == WAIT_OBJECT_0 {
        Ok(())
    } else {
        Err(Error::message(
            "the application did not close in time, the update was not applied",
        ))
    }
}

/// Waits until the application that is being replaced has left.
#[cfg(not(windows))]
fn wait_for_exit(pid: u32) -> Result<()> {
    let deadline = std::time::Instant::now() + EXIT_TIMEOUT;
    while std::time::Instant::now() < deadline {
        if !process_exists(pid) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Err(Error::message(
        "the application did not close in time, the update was not applied",
    ))
}

/// Whether a process is still running, as `ps` sees it.
#[cfg(not(windows))]
fn process_exists(pid: u32) -> bool {
    std::process::Command::new("ps")
        .args(["-p", &pid.to_string()])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

/// Replaces the file of the application and starts the new one.
///
/// This runs in a process of its own: the application that is replaced has to
/// be gone before its file can be moved.
fn replace(request: &ApplyRequest) -> Result<()> {
    wait_for_exit(request.pid)?;
    update::verify_digest(&request.downloaded, &request.digest)?;
    update::stage(&request.downloaded, &request.digest, &request.target)?;
    update::swap(&request.target)?;
    // The copy in the downloads folder is not needed any more.
    let _ = fs::remove_file(&request.downloaded);
    start(&request.target)
}

/// Starts the application from its file.
///
/// A helper that was started with the rights of an administrator gives the
/// application back to the ordinary rights of the user: the desktop shell
/// opens the file the way a double click would. An application that kept the
/// rights of an administrator after its update would write every note with
/// them.
fn start(target: &Path) -> Result<()> {
    #[cfg(windows)]
    {
        if is_elevated() {
            return start_through_the_shell(target);
        }
    }

    let mut command = std::process::Command::new(target);
    if let Some(parent) = target.parent() {
        command.current_dir(parent);
    }
    command.spawn().map_err(|error| Error::io(target, error))?;
    Ok(())
}

/// Whether this process runs with the rights of an administrator.
#[cfg(windows)]
fn is_elevated() -> bool {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    let mut token = HANDLE::default();
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.is_err() {
        return false;
    }

    let mut elevation = TOKEN_ELEVATION::default();
    let mut length = 0u32;
    let read = unsafe {
        GetTokenInformation(
            token,
            TokenElevation,
            Some(std::ptr::from_mut(&mut elevation).cast()),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut length,
        )
    };
    unsafe {
        let _ = CloseHandle(token);
    }

    read.is_ok() && elevation.TokenIsElevated != 0
}

/// Starts the file through the desktop shell.
///
/// The shell of the desktop runs with the ordinary rights of the user, and a
/// file it is asked to open starts with the same rights.
#[cfg(windows)]
fn start_through_the_shell(target: &Path) -> Result<()> {
    std::process::Command::new("explorer.exe")
        .arg(target)
        .spawn()
        .map_err(|error| Error::io("explorer.exe", error))?;
    Ok(())
}

/// Tells the user why the update failed; the helper has no window of its own.
fn report_failure(error: &Error) {
    eprintln!("mcpad: the update failed: {error}");
    if let Ok(paths) = AppPaths::detect() {
        let _ = paths.ensure();
        let log = paths.log_dir.join("update.log");
        if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&log) {
            let _ = writeln!(file, "{} {error}", unix_now());
        }
    }
    #[cfg(windows)]
    {
        use windows::core::PCWSTR;
        use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

        let text = wide(&format!("Не удалось обновить MCPad.\n\n{error}"));
        let title = wide("Обновление MCPad");
        unsafe {
            MessageBoxW(
                None,
                PCWSTR(text.as_ptr()),
                PCWSTR(title.as_ptr()),
                MB_OK | MB_ICONERROR,
            );
        }
    }
}

/// Opens a page of the releases in the browser of the system.
pub fn open_page(url: &str) -> Result<()> {
    if !url.starts_with("https://github.com/") {
        return Err(Error::message("only a page of GitHub can be opened"));
    }
    open_url(url)
}

#[cfg(windows)]
fn open_url(url: &str) -> Result<()> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let verb = wide("open");
    let page = wide(url);
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(page.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if result.0 as usize <= 32 {
        return Err(Error::message("the browser could not be opened"));
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_url(url: &str) -> Result<()> {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(url)
        .spawn()
        .map_err(|error| Error::io(opener, error))?;
    Ok(())
}

/// What the command line asks the update to do, when it asks anything.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Mode {
    /// Print whether a newer release exists.
    Check,
    /// Download a file of the latest release into a directory.
    Download {
        /// Where the file is written.
        directory: PathBuf,
        /// The file to download, the one of this platform when it is missing.
        asset: Option<String>,
    },
    /// Check, download and replace the application without the interface.
    Now,
    /// Replace the file of the application that is closing: the helper.
    Apply(ApplyRequest),
}

/// Reads the mode of the update from the arguments of the command line.
pub fn mode(args: &[String]) -> Option<Mode> {
    match args.first().map(String::as_str) {
        Some("--update-check") => Some(Mode::Check),
        Some("--update-download") => {
            let directory = args
                .get(1)
                .filter(|value| !value.is_empty() && !value.starts_with("--"))
                .map(PathBuf::from)?;
            let asset = match args.get(2).map(String::as_str) {
                Some("--asset") => args.get(3).cloned(),
                _ => None,
            };
            Some(Mode::Download { directory, asset })
        }
        Some("--update-now") => Some(Mode::Now),
        Some(update::APPLY_FLAG) => update::parse_apply_arguments(args).map(Mode::Apply),
        _ => None,
    }
}

/// Runs a mode of the command line and returns the code the process exits with.
pub fn run_mode(mode: Mode) -> i32 {
    let result = match mode {
        Mode::Check => Updates::new()
            .check()
            .map(|status| println!("{}", describe(&status))),
        Mode::Download { directory, asset } => download_to(&directory, asset.as_deref()),
        Mode::Now => update_now(),
        Mode::Apply(request) => {
            let result = replace(&request);
            if let Err(error) = &result {
                report_failure(error);
            }
            result
        }
    };

    match result {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("mcpad: {error}");
            1
        }
    }
}

/// The answer of a check in words, for the command line.
fn describe(status: &UpdateStatus) -> String {
    match status {
        UpdateStatus::UpToDate { current, latest } => {
            format!("MCPad {current} is up to date, the latest release is {latest}")
        }
        UpdateStatus::Available {
            current,
            version,
            asset,
            size,
            url,
            digest,
            page,
            ..
        } => format!(
            "MCPad {current} can be updated to {version}\n  file:   {asset} ({size} bytes)\n  sha256: {digest}\n  url:    {url}\n  page:   {page}"
        ),
        UpdateStatus::Unsupported {
            current,
            latest,
            page,
        } => format!(
            "MCPad {current} is not the latest release ({latest}), but this platform cannot replace its own file\n  page:   {page}"
        ),
    }
}

/// Downloads a file of the latest release into a directory.
fn download_to(directory: &Path, asset: Option<&str>) -> Result<()> {
    let updates = Updates::new();
    let asset = match asset {
        Some(name) => find_asset(&updates.inner.source, name)?,
        None => match updates.check()? {
            UpdateStatus::Available { .. } => updates
                .asset()
                .clone()
                .expect("a check that found an update remembers its file"),
            status => {
                println!("{}", describe(&status));
                return Ok(());
            }
        },
    };

    let mut step = 0;
    let downloaded = update::download(
        &updates.inner.source,
        &asset,
        directory,
        &mut |received, total| {
            let percent = total
                .filter(|total| *total > 0)
                .map_or(0, |total| received * 100 / total);
            if percent / 10 != step {
                step = percent / 10;
                eprintln!("mcpad: {percent}%");
            }
        },
    )?;

    println!("{}", downloaded.path.display());
    println!("{} bytes", downloaded.size);
    println!("{}", downloaded.digest);
    Ok(())
}

/// The file of the latest release that carries a name.
fn find_asset(source: &dyn ReleaseSource, name: &str) -> Result<Asset> {
    let release = update::parse_release(&source.latest()?)?;
    release
        .assets
        .into_iter()
        .find(|asset| asset.name == name)
        .ok_or_else(|| {
            Error::message(format!(
                "the latest release {} does not carry {name}",
                release.tag
            ))
        })
}

/// Checks, downloads and replaces the application without the interface.
fn update_now() -> Result<()> {
    let updates = Updates::new();
    match updates.check()? {
        UpdateStatus::Available { .. } => {}
        status => {
            println!("{}", describe(&status));
            return Ok(());
        }
    }

    let downloaded = updates.download(&mut |_, _| {})?;
    println!(
        "downloaded {} ({} bytes)",
        downloaded.path.display(),
        downloaded.size
    );
    let elevated = updates.apply()?;
    println!(
        "the file of the application is being replaced{}, MCPad restarts",
        if elevated {
            " with the rights of an administrator"
        } else {
            ""
        }
    );
    Ok(())
}

/// Runs a piece of work that blocks the thread it runs on.
async fn blocking<T, F>(work: F) -> Result<T>
where
    F: FnOnce() -> Result<T> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| Error::message(format!("the update task failed: {error}")))?
}

/// Asks the repository whether a newer release exists.
#[tauri::command]
pub async fn update_check(updates: State<'_, Updates>) -> Result<UpdateStatus> {
    let updates = updates.inner().clone();
    blocking(move || updates.check()).await
}

/// The check the application makes on its own when it starts.
#[tauri::command]
pub async fn update_startup_check(updates: State<'_, Updates>) -> Result<Option<UpdateStatus>> {
    let updates = updates.inner().clone();
    blocking(move || updates.startup_check()).await
}

/// Downloads the file of the newer release.
#[tauri::command]
pub async fn update_download(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<DownloadedFile> {
    let updates = updates.inner().clone();
    blocking(move || {
        let mut step = u64::MAX;
        let downloaded = updates.download(&mut |received, total| {
            // The interface is told when a hundredth of the file is done, not
            // for every chunk of the network.
            let next = total
                .filter(|total| *total > 0)
                .map_or(received, |total| received * 100 / total);
            if next != step {
                step = next;
                let _ = app.emit(PROGRESS_EVENT, Progress { received, total });
            }
        })?;
        Ok(DownloadedFile::from(&downloaded))
    })
    .await
}

/// Asks a download that is running to stop.
#[tauri::command]
pub fn update_cancel_download(updates: State<'_, Updates>) {
    updates.cancel();
}

/// Replaces the application with the downloaded file and restarts it.
#[tauri::command]
pub async fn update_apply(app: AppHandle, updates: State<'_, Updates>) -> Result<()> {
    let updates = updates.inner().clone();
    blocking(move || updates.apply()).await?;
    // The helper waits for this process to be gone before it moves the file.
    app.exit(0);
    Ok(())
}

/// Opens the page of a release in the browser of the system.
#[tauri::command]
pub fn update_open_page(url: String) -> Result<()> {
    open_page(&url)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    #[test]
    fn the_command_line_names_the_modes() {
        assert_eq!(mode(&args(&["--update-check"])), Some(Mode::Check));
        assert_eq!(mode(&args(&["--update-now"])), Some(Mode::Now));
        assert_eq!(
            mode(&args(&["--update-download", "C:\\updates"])),
            Some(Mode::Download {
                directory: PathBuf::from("C:\\updates"),
                asset: None
            })
        );
        assert_eq!(
            mode(&args(&[
                "--update-download",
                "C:\\updates",
                "--asset",
                "MCPad_0.2.1_x64-setup.exe"
            ])),
            Some(Mode::Download {
                directory: PathBuf::from("C:\\updates"),
                asset: Some("MCPad_0.2.1_x64-setup.exe".to_string())
            })
        );
    }

    #[test]
    fn an_ordinary_start_is_not_a_mode() {
        assert_eq!(mode(&args(&["C:\\vault"])), None);
        assert_eq!(mode(&args(&[])), None);
        assert_eq!(mode(&args(&["--update-download"])), None);
    }

    #[test]
    fn the_helper_is_read_from_its_arguments() {
        let parsed = mode(&args(&[
            "--update-apply",
            "C:\\downloads\\MCPad_0.3.0_x64_portable.exe",
            "C:\\app\\mcpad-desktop.exe",
            "4242",
            "sha256:ab",
        ]));

        assert_eq!(
            parsed,
            Some(Mode::Apply(ApplyRequest {
                downloaded: PathBuf::from("C:\\downloads\\MCPad_0.3.0_x64_portable.exe"),
                target: PathBuf::from("C:\\app\\mcpad-desktop.exe"),
                pid: 4242,
                digest: "sha256:ab".to_string(),
            }))
        );
    }

    #[test]
    fn a_plain_argument_is_left_alone() {
        assert_eq!(quote_argument("--update-apply"), "--update-apply");
        assert_eq!(quote_argument("C:\\app\\mcpad.exe"), "C:\\app\\mcpad.exe");
    }

    #[test]
    fn an_argument_with_spaces_is_quoted() {
        assert_eq!(
            quote_argument("C:\\Program Files\\MCPad\\new.exe"),
            "\"C:\\Program Files\\MCPad\\new.exe\""
        );
    }

    #[test]
    fn a_quote_inside_an_argument_is_escaped() {
        assert_eq!(quote_argument("a\"b"), "\"a\\\"b\"");
        assert_eq!(quote_argument(""), "\"\"");
        // Backslashes are doubled only before a quote and at the end of a
        // quoted argument, anywhere else they stand for themselves.
        assert_eq!(
            quote_argument("C:\\Program Files\\"),
            "\"C:\\Program Files\\\\\""
        );
        assert_eq!(quote_argument("a\\"), "a\\");
    }

    #[test]
    fn the_arguments_of_the_helper_form_a_command_line() {
        let line = join_arguments(&args(&[
            "--update-apply",
            "C:\\Program Files\\new.exe",
            "12",
        ]));
        assert_eq!(line, "--update-apply \"C:\\Program Files\\new.exe\" 12");
    }

    #[test]
    fn a_protected_folder_is_recognised() {
        let denied = Error::io(
            "C:\\app",
            std::io::Error::from(std::io::ErrorKind::PermissionDenied),
        );
        let missing = Error::io(
            "C:\\app",
            std::io::Error::from(std::io::ErrorKind::NotFound),
        );

        assert!(is_permission_denied(&denied));
        assert!(!is_permission_denied(&missing));
        assert!(!is_permission_denied(&Error::message("nope")));
    }

    #[test]
    fn the_version_of_the_build_is_a_version() {
        assert_eq!(
            current_version().unwrap().to_string(),
            env!("CARGO_PKG_VERSION")
        );
    }

    #[test]
    fn a_check_is_described_in_words() {
        let up_to_date = UpdateStatus::UpToDate {
            current: "0.2.1".to_string(),
            latest: "0.2.1".to_string(),
        };
        let available = UpdateStatus::Available {
            current: "0.2.1".to_string(),
            version: "0.3.0".to_string(),
            asset: "MCPad_0.3.0_x64_portable.exe".to_string(),
            size: 12,
            url: "https://example.invalid/file".to_string(),
            digest: "sha256:ab".to_string(),
            page: "https://github.com/KosenkovPro/chekak-mcpad/releases/tag/v0.3.0".to_string(),
            notes: String::new(),
        };

        assert!(describe(&up_to_date).contains("is up to date"));
        let text = describe(&available);
        assert!(text.contains("can be updated to 0.3.0"), "{text}");
        assert!(text.contains("MCPad_0.3.0_x64_portable.exe"), "{text}");
        assert!(text.contains("sha256:ab"), "{text}");
    }

    #[test]
    fn only_a_page_of_github_is_opened() {
        assert!(open_page("https://example.invalid/").is_err());
        assert!(open_page("file:///C:/Windows").is_err());
    }
}
