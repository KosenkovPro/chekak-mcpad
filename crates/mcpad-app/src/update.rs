//! The update of the application itself.
//!
//! MCPad ships as a portable executable: a new version is a new file that
//! replaces the one the application runs from. The releases live on GitHub,
//! every asset of a release carries a SHA-256 digest in the API, and the file
//! is only applied when the digest of the downloaded bytes matches it.
//!
//! Nothing here talks to the network: [`ReleaseSource`] is the seam the shell
//! implements, so every rule can be tested without a server.

use std::cmp::Ordering;
use std::fmt;
use std::fmt::Write as _;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use mcpad_core::{Error, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The repository the releases are read from.
pub const REPOSITORY: &str = "KosenkovPro/chekak-mcpad";

/// The address the releases are read from, unless a test points it elsewhere.
pub const DEFAULT_API: &str = "https://api.github.com/repos/KosenkovPro/chekak-mcpad";

/// How long a check is good for. GitHub allows sixty requests an hour without
/// a token, so the application asks at most once a day on its own.
pub const CHECK_INTERVAL_SECONDS: u64 = 24 * 60 * 60;

/// The flag that turns the executable into the helper that replaces the file.
pub const APPLY_FLAG: &str = "--update-apply";

/// The platform an update is fetched for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    /// Windows on x86-64.
    Windows,
    /// Linux on x86-64.
    Linux,
    /// macOS, where the application is a bundle and cannot replace itself.
    MacOs,
    /// Anything else.
    Other,
}

impl Platform {
    /// The platform this build runs on.
    pub fn current() -> Self {
        if cfg!(target_os = "windows") {
            Platform::Windows
        } else if cfg!(target_os = "linux") {
            Platform::Linux
        } else if cfg!(target_os = "macos") {
            Platform::MacOs
        } else {
            Platform::Other
        }
    }

    /// The name of the file a release carries for this platform.
    ///
    /// The portable executable and the AppImage are single files that replace
    /// themselves; a macOS bundle does not, so there is nothing to pick.
    pub fn asset_name(&self, version: &str) -> Option<String> {
        match self {
            Platform::Windows => Some(format!("MCPad_{version}_x64_portable.exe")),
            Platform::Linux => Some(format!("MCPad_{version}_amd64.AppImage")),
            Platform::MacOs | Platform::Other => None,
        }
    }
}

/// A version of the application, as the tags of the releases spell it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Version {
    /// The first number.
    pub major: u64,
    /// The second number.
    pub minor: u64,
    /// The third number.
    pub patch: u64,
    /// The identifiers of a prerelease, `0.3.0-beta.1` has two.
    pub pre: Vec<String>,
}

impl Version {
    /// Reads a version from `0.2.1`, `v0.2.1` or `v0.3.0-beta.1`.
    pub fn parse(text: &str) -> Result<Self> {
        let text = text.trim();
        let text = text
            .strip_prefix('v')
            .or_else(|| text.strip_prefix('V'))
            .unwrap_or(text);
        // The build metadata never tells which release is newer.
        let text = text.split('+').next().unwrap_or(text);

        let (core, pre) = match text.split_once('-') {
            Some((core, pre)) => (core, Some(pre)),
            None => (text, None),
        };

        let mut numbers = core.split('.');
        let part = |part: Option<&str>| -> Result<u64> {
            let part = part.ok_or_else(|| Error::message(format!("`{text}` is not a version")))?;
            part.parse::<u64>()
                .map_err(|_| Error::message(format!("`{text}` is not a version")))
        };
        let major = part(numbers.next())?;
        // A tag may leave the last numbers out, `v1.2` is `1.2.0`.
        let minor = match numbers.next() {
            Some(value) => part(Some(value))?,
            None => 0,
        };
        let patch = match numbers.next() {
            Some(value) => part(Some(value))?,
            None => 0,
        };
        if numbers.next().is_some() {
            return Err(Error::message(format!("`{text}` is not a version")));
        }

        let pre = match pre {
            Some(pre) if !pre.is_empty() => pre.split('.').map(|part| part.to_string()).collect(),
            _ => Vec::new(),
        };

        Ok(Self {
            major,
            minor,
            patch,
            pre,
        })
    }

    /// Whether this version came out later than `other`.
    pub fn is_newer_than(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Greater
    }
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        self.major
            .cmp(&other.major)
            .then(self.minor.cmp(&other.minor))
            .then(self.patch.cmp(&other.patch))
            .then_with(|| compare_prerelease(&self.pre, &other.pre))
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl fmt::Display for Version {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}.{}.{}", self.major, self.minor, self.patch)?;
        if !self.pre.is_empty() {
            write!(formatter, "-{}", self.pre.join("."))?;
        }
        Ok(())
    }
}

/// Compares the identifiers of two prereleases, the rules of semver.
fn compare_prerelease(left: &[String], right: &[String]) -> Ordering {
    match (left.is_empty(), right.is_empty()) {
        (true, true) => Ordering::Equal,
        // A release is newer than any of its prereleases.
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            for (one, other) in left.iter().zip(right.iter()) {
                let order = match (one.parse::<u64>(), other.parse::<u64>()) {
                    (Ok(one), Ok(other)) => one.cmp(&other),
                    // Numbers stand before words.
                    (Ok(_), Err(_)) => Ordering::Less,
                    (Err(_), Ok(_)) => Ordering::Greater,
                    (Err(_), Err(_)) => one.cmp(other),
                };
                if order != Ordering::Equal {
                    return order;
                }
            }
            left.len().cmp(&right.len())
        }
    }
}

/// A file of a release.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asset {
    /// The name of the file, the way the release spells it.
    pub name: String,
    /// The size in bytes.
    pub size: u64,
    /// The digest GitHub computed when the file was uploaded, `sha256:…`.
    pub digest: Option<String>,
    /// The address the file is downloaded from.
    pub url: String,
}

/// A release of the repository.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Release {
    /// The tag, `v0.2.1`.
    pub tag: String,
    /// The version the tag spells.
    pub version: Version,
    /// The title of the release.
    pub title: String,
    /// The notes of the release, in Markdown.
    pub notes: String,
    /// The page a person reads.
    pub page: String,
    /// Whether the release is a draft nobody can download yet.
    pub draft: bool,
    /// Whether the release is a prerelease.
    pub prerelease: bool,
    /// The files of the release.
    pub assets: Vec<Asset>,
}

#[derive(Debug, Deserialize)]
struct RawRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<RawAsset>,
}

#[derive(Debug, Deserialize)]
struct RawAsset {
    name: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    digest: Option<String>,
    browser_download_url: String,
}

/// Reads the answer of the releases API.
pub fn parse_release(bytes: &[u8]) -> Result<Release> {
    let raw: RawRelease = serde_json::from_slice(bytes)?;
    let version = Version::parse(&raw.tag_name)?;
    Ok(Release {
        tag: raw.tag_name,
        version,
        title: raw.name.unwrap_or_default(),
        notes: raw.body.unwrap_or_default(),
        page: raw.html_url,
        draft: raw.draft,
        prerelease: raw.prerelease,
        assets: raw
            .assets
            .into_iter()
            .map(|asset| Asset {
                name: asset.name,
                size: asset.size,
                digest: asset.digest,
                url: asset.browser_download_url,
            })
            .collect(),
    })
}

/// The answer of a check, in the shape the interface reads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum UpdateStatus {
    /// The release of the repository is not newer than the running build.
    UpToDate {
        /// The version that runs.
        current: String,
        /// The version of the latest release.
        latest: String,
    },
    /// A newer release carries a file for this platform.
    Available {
        /// The version that runs.
        current: String,
        /// The version of the release.
        version: String,
        /// The name of the file to download.
        asset: String,
        /// The size of the file in bytes.
        size: u64,
        /// The address of the file.
        url: String,
        /// The digest the downloaded bytes have to match.
        digest: String,
        /// The page of the release.
        page: String,
        /// The notes of the release.
        notes: String,
    },
    /// A newer release exists, but this platform cannot replace its own file.
    Unsupported {
        /// The version that runs.
        current: String,
        /// The version of the latest release.
        latest: String,
        /// The page of the release, for a download by hand.
        page: String,
    },
}

impl UpdateStatus {
    /// The version of the release the status talks about.
    pub fn version(&self) -> &str {
        match self {
            UpdateStatus::UpToDate { latest, .. } | UpdateStatus::Unsupported { latest, .. } => {
                latest
            }
            UpdateStatus::Available { version, .. } => version,
        }
    }

    /// Whether the status carries a file to download.
    pub fn is_available(&self) -> bool {
        matches!(self, UpdateStatus::Available { .. })
    }
}

/// The network the update is fetched from.
pub trait ReleaseSource {
    /// The answer of the releases API, `GET /releases/latest`.
    fn latest(&self) -> Result<Vec<u8>>;

    /// Downloads `url` into `destination`, telling how far it got.
    ///
    /// `progress` receives the number of bytes written so far and the size of
    /// the whole file when the server names it.
    fn download(
        &self,
        url: &str,
        destination: &Path,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<()>;
}

/// Asks the repository whether a newer release exists.
pub fn check(
    source: &dyn ReleaseSource,
    current: &Version,
    platform: Platform,
) -> Result<UpdateStatus> {
    let release = parse_release(&source.latest()?)?;
    let current_text = current.to_string();
    let latest = release.version.to_string();

    if release.draft || release.prerelease || !release.version.is_newer_than(current) {
        return Ok(UpdateStatus::UpToDate {
            current: current_text,
            latest,
        });
    }

    let Some(name) = platform.asset_name(&latest) else {
        return Ok(UpdateStatus::Unsupported {
            current: current_text,
            latest,
            page: release.page,
        });
    };

    let asset = release
        .assets
        .iter()
        .find(|asset| asset.name == name)
        .ok_or_else(|| {
            Error::message(format!(
                "the release {latest} does not carry {name}, download the update by hand"
            ))
        })?;
    let digest = asset.digest.clone().ok_or_else(|| {
        Error::message(format!(
            "the file {name} of the release {latest} has no checksum"
        ))
    })?;
    if !is_allowed_download(&asset.url) {
        return Err(Error::message(format!(
            "the address of {name} in the release {latest} is not protected"
        )));
    }

    Ok(UpdateStatus::Available {
        current: current_text,
        version: latest,
        asset: asset.name.clone(),
        size: asset.size,
        url: asset.url.clone(),
        digest,
        page: release.page,
        notes: release.notes,
    })
}

/// A file that was downloaded and passed its checksum.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Downloaded {
    /// Where the file lies.
    pub path: PathBuf,
    /// How many bytes it holds.
    pub size: u64,
    /// The digest it was verified against.
    pub digest: String,
}

/// Downloads an asset into `directory` and verifies it.
///
/// The bytes are written to a `.part` file first; the file only gets its name
/// once the size and the digest of the release match. A failure leaves nothing
/// behind.
pub fn download(
    source: &dyn ReleaseSource,
    asset: &Asset,
    directory: &Path,
    progress: &mut dyn FnMut(u64, Option<u64>),
) -> Result<Downloaded> {
    let digest = asset
        .digest
        .as_deref()
        .ok_or_else(|| Error::message("the asset has no checksum"))?;
    if !is_allowed_download(&asset.url) {
        return Err(Error::message("the address of the file is not protected"));
    }
    let name = plain_file_name(&asset.name)?;
    let target = directory.join(name);
    let part = directory.join(format!("{name}.part"));

    fs::create_dir_all(directory).map_err(|e| Error::io(directory, e))?;
    let _ = fs::remove_file(&part);

    let written = (|| -> Result<u64> {
        source.download(&asset.url, &part, progress)?;
        let size = fs::metadata(&part).map_err(|e| Error::io(&part, e))?.len();
        if asset.size > 0 && size != asset.size {
            return Err(Error::message(format!(
                "downloaded {size} bytes, the release holds {} bytes",
                asset.size
            )));
        }
        verify_digest(&part, digest)?;
        Ok(size)
    })();

    let size = match written {
        Ok(size) => size,
        Err(error) => {
            let _ = fs::remove_file(&part);
            return Err(error);
        }
    };

    fs::rename(&part, &target).map_err(|e| Error::io(&target, e))?;
    Ok(Downloaded {
        path: target,
        size,
        digest: digest.to_string(),
    })
}

/// The SHA-256 of a file, as lower case hexadecimal.
pub fn sha256_of(path: &Path) -> Result<String> {
    let mut file = fs::File::open(path).map_err(|e| Error::io(path, e))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|e| Error::io(path, e))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }

    let mut text = String::with_capacity(64);
    for byte in hasher.finalize() {
        let _ = write!(text, "{byte:02x}");
    }
    Ok(text)
}

/// Checks a file against the digest of the release, `sha256:…`.
pub fn verify_digest(path: &Path, expected: &str) -> Result<String> {
    let expected = expected.trim();
    let hex = expected
        .strip_prefix("sha256:")
        .or_else(|| expected.strip_prefix("SHA256:"))
        .ok_or_else(|| Error::message("a checksum has to look like sha256:…"))?;
    if hex.len() != 64 || !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(Error::message("the checksum of the release is malformed"));
    }

    let actual = sha256_of(path)?;
    if !actual.eq_ignore_ascii_case(hex) {
        return Err(Error::message(
            "the checksum of the downloaded file does not match the checksum of the release",
        ));
    }
    Ok(actual)
}

/// The file the new executable is staged as, next to the one it replaces.
pub fn staged_path(target: &Path) -> PathBuf {
    sibling(target, ".new")
}

/// The name the replaced executable keeps until the next start.
pub fn backup_path(target: &Path) -> PathBuf {
    sibling(target, ".old")
}

fn sibling(target: &Path, suffix: &str) -> PathBuf {
    let mut name = target.file_name().unwrap_or_default().to_os_string();
    name.push(suffix);
    target.with_file_name(name)
}

/// Copies the downloaded file next to the target, where the swap can reach it.
///
/// The copy is verified again: the file waited in a folder the user owns, and
/// only the bytes the release named may replace the application.
pub fn stage(downloaded: &Path, digest: &str, target: &Path) -> Result<PathBuf> {
    let staged = staged_path(target);
    fs::copy(downloaded, &staged).map_err(|e| Error::io(&staged, e))?;
    if let Err(error) = verify_digest(&staged, digest) {
        let _ = fs::remove_file(&staged);
        return Err(error);
    }
    make_executable(&staged)?;
    Ok(staged)
}

/// Makes the staged file runnable.
///
/// A file that was downloaded never carries the right to run on the systems
/// that keep it in the permissions; an AppImage that lost it would not start.
#[cfg(unix)]
fn make_executable(staged: &Path) -> Result<()> {
    use std::os::unix::fs::PermissionsExt as _;

    let mode = fs::metadata(staged)
        .map_err(|e| Error::io(staged, e))?
        .permissions()
        .mode();
    fs::set_permissions(staged, fs::Permissions::from_mode(mode | 0o100))
        .map_err(|e| Error::io(staged, e))
}

/// Makes the staged file runnable, which Windows does not keep in permissions.
#[cfg(not(unix))]
fn make_executable(_staged: &Path) -> Result<()> {
    Ok(())
}

/// Replaces `target` with the staged file.
///
/// The old file is moved aside first, so a failure while the new file is moved
/// in puts the old one back. The backup is removed when the system lets go of
/// it; a file that stays behind is cleaned on the next start.
pub fn swap(target: &Path) -> Result<()> {
    let staged = staged_path(target);
    let backup = backup_path(target);
    if !staged.is_file() {
        return Err(Error::message("there is no staged update file"));
    }

    let _ = fs::remove_file(&backup);
    fs::rename(target, &backup).map_err(|e| Error::io(target, e))?;
    if let Err(error) = fs::rename(&staged, target) {
        let _ = fs::rename(&backup, target);
        return Err(Error::io(target, error));
    }
    let _ = fs::remove_file(&backup);
    Ok(())
}

/// Removes what an earlier update left next to the application.
pub fn cleanup(target: &Path) {
    for path in [backup_path(target), staged_path(target)] {
        let _ = fs::remove_file(path);
    }
}

/// What the helper needs to replace the application.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApplyRequest {
    /// The downloaded file.
    pub downloaded: PathBuf,
    /// The file it replaces.
    pub target: PathBuf,
    /// The process that has to leave before the file is replaced.
    pub pid: u32,
    /// The digest the downloaded file has to match.
    pub digest: String,
}

/// The arguments that start the helper.
pub fn apply_arguments(request: &ApplyRequest) -> Vec<String> {
    vec![
        APPLY_FLAG.to_string(),
        request.downloaded.to_string_lossy().into_owned(),
        request.target.to_string_lossy().into_owned(),
        request.pid.to_string(),
        request.digest.clone(),
    ]
}

/// Reads the arguments the helper was started with.
pub fn parse_apply_arguments(args: &[String]) -> Option<ApplyRequest> {
    if args.len() != 5 || args[0] != APPLY_FLAG {
        return None;
    }
    Some(ApplyRequest {
        downloaded: PathBuf::from(&args[1]),
        target: PathBuf::from(&args[2]),
        pid: args[3].parse().ok()?,
        digest: args[4].clone(),
    })
}

/// The file an update replaces.
///
/// An AppImage runs from a mount and names the file it was started from in
/// `APPIMAGE`; that file is the one to replace. Everything else runs from its
/// own file.
pub fn update_target(current: &Path, app_image: Option<&Path>) -> PathBuf {
    match app_image {
        Some(image) if image.is_file() => image.to_path_buf(),
        _ => current.to_path_buf(),
    }
}

/// Whether a check is due.
pub fn is_check_due(last_check: Option<u64>, now: u64) -> bool {
    match last_check {
        None => true,
        // A clock that went back leaves a check in the future, which is no
        // reason to stay quiet for a day.
        Some(last) if last > now => true,
        Some(last) => now - last >= CHECK_INTERVAL_SECONDS,
    }
}

/// The address the releases are read from.
///
/// A test may point the application at a server on the machine itself, and
/// only there: a release address that comes from anywhere else stays GitHub.
pub fn api_base(override_value: Option<&str>) -> Result<String> {
    match override_value
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        None => Ok(DEFAULT_API.to_string()),
        Some(value) if is_loopback_http(value) => Ok(value.trim_end_matches('/').to_string()),
        Some(_) => Err(Error::message(
            "MCPAD_UPDATE_API only accepts an address on this machine",
        )),
    }
}

/// The address of the latest release of a base.
pub fn latest_url(base: &str) -> String {
    format!("{}/releases/latest", base.trim_end_matches('/'))
}

/// Whether a file may be downloaded from `url`.
///
/// Anything over HTTPS is fine; plain HTTP only for a server on this machine,
/// which is where the tests serve their releases.
pub fn is_allowed_download(url: &str) -> bool {
    if url.starts_with("https://") {
        return true;
    }
    is_loopback_http(url)
}

fn is_loopback_http(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let host = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default()
        .rsplit_once(':')
        .map(|(host, port)| {
            if port.bytes().all(|byte| byte.is_ascii_digit()) {
                host
            } else {
                ""
            }
        })
        .unwrap_or_else(|| rest.split(['/', '?', '#']).next().unwrap_or_default());
    matches!(host, "127.0.0.1" | "localhost" | "[::1]")
}

/// The name of an asset, when it names a file and nothing else.
fn plain_file_name(name: &str) -> Result<&str> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains(['/', '\\', ':'])
        || trimmed.chars().any(char::is_control)
    {
        return Err(Error::message(format!("`{name}` is not a file name")));
    }
    Ok(trimmed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::io::Write as _;
    struct FakeSource {
        release: Vec<u8>,
        files: HashMap<String, Vec<u8>>,
        broken: bool,
    }

    impl FakeSource {
        fn new(release: serde_json::Value, files: &[(&str, &[u8])]) -> Self {
            Self {
                release: serde_json::to_vec(&release).unwrap(),
                files: files
                    .iter()
                    .map(|(url, bytes)| (url.to_string(), bytes.to_vec()))
                    .collect(),
                broken: false,
            }
        }
    }

    impl ReleaseSource for FakeSource {
        fn latest(&self) -> Result<Vec<u8>> {
            if self.broken {
                return Err(Error::message("the network is down"));
            }
            Ok(self.release.clone())
        }

        fn download(
            &self,
            url: &str,
            destination: &Path,
            progress: &mut dyn FnMut(u64, Option<u64>),
        ) -> Result<()> {
            let bytes = self
                .files
                .get(url)
                .ok_or_else(|| Error::message(format!("there is no file at {url}")))?;
            let mut file = fs::File::create(destination).map_err(|e| Error::io(destination, e))?;
            let mut written = 0u64;
            for chunk in bytes.chunks(8) {
                file.write_all(chunk)
                    .map_err(|e| Error::io(destination, e))?;
                written += chunk.len() as u64;
                progress(written, Some(bytes.len() as u64));
            }
            Ok(())
        }
    }

    fn digest_of(bytes: &[u8]) -> String {
        format!("sha256:{}", sha256_of_bytes(bytes))
    }

    fn sha256_of_bytes(bytes: &[u8]) -> String {
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        let mut text = String::new();
        for byte in hasher.finalize() {
            let _ = write!(text, "{byte:02x}");
        }
        text
    }

    fn release_json(version: &str, assets: serde_json::Value) -> serde_json::Value {
        serde_json::json!({
            "tag_name": format!("v{version}"),
            "name": format!("MCPad v{version}"),
            "body": "Что нового",
            "html_url": format!("https://github.com/KosenkovPro/chekak-mcpad/releases/tag/v{version}"),
            "draft": false,
            "prerelease": false,
            "assets": assets,
        })
    }

    fn portable_asset(version: &str, bytes: &[u8]) -> serde_json::Value {
        serde_json::json!({
            "name": format!("MCPad_{version}_x64_portable.exe"),
            "size": bytes.len(),
            "digest": digest_of(bytes),
            "browser_download_url": format!("https://github.com/KosenkovPro/chekak-mcpad/releases/download/v{version}/MCPad_{version}_x64_portable.exe"),
        })
    }

    fn asset_of(version: &str, bytes: &[u8]) -> Asset {
        Asset {
            name: format!("MCPad_{version}_x64_portable.exe"),
            size: bytes.len() as u64,
            digest: Some(digest_of(bytes)),
            url: format!(
                "https://github.com/KosenkovPro/chekak-mcpad/releases/download/v{version}/MCPad_{version}_x64_portable.exe"
            ),
        }
    }

    #[test]
    fn a_version_is_read_from_a_tag() {
        let version = Version::parse("v0.2.1").unwrap();
        assert_eq!(
            version,
            Version {
                major: 0,
                minor: 2,
                patch: 1,
                pre: Vec::new()
            }
        );
        assert_eq!(version.to_string(), "0.2.1");
    }

    #[test]
    fn a_version_without_the_v_is_read_too() {
        assert_eq!(Version::parse("1.2.3").unwrap().to_string(), "1.2.3");
        assert_eq!(Version::parse(" v1.2 ").unwrap().to_string(), "1.2.0");
    }

    #[test]
    fn a_prerelease_is_older_than_its_release() {
        let beta = Version::parse("v0.3.0-beta.1").unwrap();
        let release = Version::parse("v0.3.0").unwrap();
        assert!(release.is_newer_than(&beta));
        assert!(!beta.is_newer_than(&release));
        assert_eq!(beta.to_string(), "0.3.0-beta.1");
    }

    #[test]
    fn prereleases_are_ordered_by_their_identifiers() {
        let first = Version::parse("0.3.0-alpha").unwrap();
        let second = Version::parse("0.3.0-alpha.1").unwrap();
        let third = Version::parse("0.3.0-beta").unwrap();
        let fourth = Version::parse("0.3.0-beta.2").unwrap();
        assert!(second.is_newer_than(&first));
        assert!(third.is_newer_than(&second));
        assert!(fourth.is_newer_than(&third));
        assert!(!third.is_newer_than(&fourth));
    }

    #[test]
    fn the_numbers_of_a_version_decide() {
        let older = Version::parse("0.2.9").unwrap();
        let newer = Version::parse("0.3.0").unwrap();
        let newest = Version::parse("1.0.0").unwrap();
        assert!(newer.is_newer_than(&older));
        assert!(newest.is_newer_than(&newer));
        assert!(!older.is_newer_than(&older));
    }

    #[test]
    fn a_broken_version_is_refused() {
        for text in ["", "v", "0.2.1.4", "0.x.1", "release-1"] {
            assert!(
                Version::parse(text).is_err(),
                "{text} must not be a version"
            );
        }
    }

    #[test]
    fn a_release_is_read_from_the_answer_of_github() {
        let release = parse_release(
            &serde_json::to_vec(&release_json("0.3.0", serde_json::json!([]))).unwrap(),
        )
        .unwrap();
        assert_eq!(release.tag, "v0.3.0");
        assert_eq!(release.version.to_string(), "0.3.0");
        assert_eq!(release.title, "MCPad v0.3.0");
        assert_eq!(release.notes, "Что нового");
        assert!(release.page.ends_with("/releases/tag/v0.3.0"));
        assert!(!release.draft && !release.prerelease);
    }

    #[test]
    fn an_asset_without_a_digest_keeps_none() {
        let json = release_json(
            "0.3.0",
            serde_json::json!([{ "name": "a", "size": 1, "browser_download_url": "https://example.com/a" }]),
        );
        let release = parse_release(&serde_json::to_vec(&json).unwrap()).unwrap();
        assert_eq!(release.assets.len(), 1);
        assert_eq!(release.assets[0].digest, None);
        assert_eq!(release.assets[0].size, 1);
    }

    #[test]
    fn an_answer_that_is_not_a_release_is_refused() {
        assert!(parse_release(b"{\"message\":\"Not Found\"}").is_err());
        assert!(parse_release(b"<html>").is_err());
    }

    #[test]
    fn the_windows_asset_is_the_portable_executable() {
        assert_eq!(
            Platform::Windows.asset_name("0.3.0").as_deref(),
            Some("MCPad_0.3.0_x64_portable.exe")
        );
    }

    #[test]
    fn the_linux_asset_is_the_app_image() {
        assert_eq!(
            Platform::Linux.asset_name("0.3.0").as_deref(),
            Some("MCPad_0.3.0_amd64.AppImage")
        );
    }

    #[test]
    fn macos_has_no_asset_of_its_own() {
        assert_eq!(Platform::MacOs.asset_name("0.3.0"), None);
        assert_eq!(Platform::Other.asset_name("0.3.0"), None);
    }

    #[test]
    fn an_older_release_is_not_an_update() {
        let source = FakeSource::new(release_json("0.2.0", serde_json::json!([])), &[]);
        let status = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap();
        assert_eq!(
            status,
            UpdateStatus::UpToDate {
                current: "0.2.1".into(),
                latest: "0.2.0".into()
            }
        );
    }

    #[test]
    fn the_same_release_is_not_an_update() {
        let source = FakeSource::new(release_json("0.2.1", serde_json::json!([])), &[]);
        let status = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap();
        assert!(!status.is_available());
        assert_eq!(status.version(), "0.2.1");
    }

    #[test]
    fn a_prerelease_is_not_an_update() {
        let mut json = release_json("0.3.0", serde_json::json!([]));
        json["prerelease"] = serde_json::Value::Bool(true);
        let source = FakeSource::new(json, &[]);
        let status = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap();
        assert!(!status.is_available());
    }

    #[test]
    fn a_newer_release_with_the_portable_file_is_an_update() {
        let bytes = b"new executable";
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([portable_asset("0.3.0", bytes)])),
            &[],
        );
        let status = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap();
        match status {
            UpdateStatus::Available {
                current,
                version,
                asset,
                size,
                url,
                digest,
                page,
                notes,
            } => {
                assert_eq!(current, "0.2.1");
                assert_eq!(version, "0.3.0");
                assert_eq!(asset, "MCPad_0.3.0_x64_portable.exe");
                assert_eq!(size, bytes.len() as u64);
                assert!(url.ends_with("MCPad_0.3.0_x64_portable.exe"));
                assert_eq!(digest, digest_of(bytes));
                assert!(page.ends_with("/releases/tag/v0.3.0"));
                assert_eq!(notes, "Что нового");
            }
            other => panic!("unexpected status: {other:?}"),
        }
    }

    #[test]
    fn a_newer_release_without_a_digest_is_refused() {
        let mut asset = portable_asset("0.3.0", b"x");
        asset.as_object_mut().unwrap().remove("digest");
        let source = FakeSource::new(release_json("0.3.0", serde_json::json!([asset])), &[]);
        let error = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap_err();
        assert!(error.to_string().contains("has no checksum"), "{error}");
    }

    #[test]
    fn a_newer_release_without_the_portable_file_is_refused() {
        let source = FakeSource::new(
            release_json(
                "0.3.0",
                serde_json::json!([{ "name": "MCPad_0.3.0_x64_en-US.msi", "size": 1, "digest": digest_of(b"x"), "browser_download_url": "https://example.com/a.msi" }]),
            ),
            &[],
        );
        let error = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap_err();
        assert!(
            error.to_string().contains("MCPad_0.3.0_x64_portable.exe"),
            "{error}"
        );
    }

    #[test]
    fn a_newer_release_on_macos_is_reported_as_unsupported() {
        let source = FakeSource::new(release_json("0.3.0", serde_json::json!([])), &[]);
        let status = check(&source, &Version::parse("0.2.1").unwrap(), Platform::MacOs).unwrap();
        assert_eq!(
            status,
            UpdateStatus::Unsupported {
                current: "0.2.1".into(),
                latest: "0.3.0".into(),
                page: "https://github.com/KosenkovPro/chekak-mcpad/releases/tag/v0.3.0".into(),
            }
        );
    }

    #[test]
    fn a_release_that_points_at_a_plain_http_address_is_refused() {
        let mut asset = portable_asset("0.3.0", b"x");
        asset["browser_download_url"] =
            serde_json::Value::String("http://example.com/a.exe".into());
        let source = FakeSource::new(release_json("0.3.0", serde_json::json!([asset])), &[]);
        let error = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap_err();
        assert!(error.to_string().contains("is not protected"), "{error}");
    }

    #[test]
    fn a_failure_of_the_network_reaches_the_caller() {
        let mut source = FakeSource::new(release_json("0.3.0", serde_json::json!([])), &[]);
        source.broken = true;
        let error = check(
            &source,
            &Version::parse("0.2.1").unwrap(),
            Platform::Windows,
        )
        .unwrap_err();
        assert!(error.to_string().contains("the network is down"), "{error}");
    }

    #[test]
    fn the_status_is_sent_to_the_interface_as_a_tagged_object() {
        let status = UpdateStatus::UpToDate {
            current: "0.2.1".into(),
            latest: "0.2.1".into(),
        };
        let json = serde_json::to_value(&status).unwrap();
        assert_eq!(json["state"], "upToDate");
        assert_eq!(json["current"], "0.2.1");
        assert_eq!(json["latest"], "0.2.1");
    }

    #[test]
    fn a_download_is_written_and_verified() {
        let dir = tempfile::tempdir().unwrap();
        let bytes = b"the new executable of MCPad";
        let asset = asset_of("0.3.0", bytes);
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([])),
            &[(asset.url.as_str(), bytes)],
        );

        let mut progress = Vec::new();
        let downloaded = download(&source, &asset, dir.path(), &mut |written, total| {
            progress.push((written, total))
        })
        .unwrap();

        assert_eq!(
            downloaded.path,
            dir.path().join("MCPad_0.3.0_x64_portable.exe")
        );
        assert_eq!(fs::read(&downloaded.path).unwrap(), bytes);
        assert_eq!(downloaded.size, bytes.len() as u64);
        assert_eq!(downloaded.digest, digest_of(bytes));
        assert!(!dir
            .path()
            .join("MCPad_0.3.0_x64_portable.exe.part")
            .exists());
    }

    #[test]
    fn the_progress_of_a_download_reaches_the_end() {
        let dir = tempfile::tempdir().unwrap();
        let bytes = b"0123456789abcdefghij";
        let asset = asset_of("0.3.0", bytes);
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([])),
            &[(asset.url.as_str(), bytes)],
        );

        let mut progress = Vec::new();
        download(&source, &asset, dir.path(), &mut |written, total| {
            progress.push((written, total))
        })
        .unwrap();

        assert_eq!(progress.first().copied(), Some((8, Some(20))));
        assert_eq!(progress.last().copied(), Some((20, Some(20))));
    }

    #[test]
    fn a_download_with_a_wrong_digest_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let asset = asset_of("0.3.0", b"the right bytes");
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([])),
            &[(asset.url.as_str(), b"the wrong bytes")],
        );

        let error = download(&source, &asset, dir.path(), &mut |_, _| {}).unwrap_err();
        assert!(error.to_string().contains("does not match"), "{error}");
        assert!(fs::read_dir(dir.path()).unwrap().next().is_none());
    }

    #[test]
    fn a_download_of_a_wrong_size_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let asset = asset_of("0.3.0", b"the right bytes");
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([])),
            &[(asset.url.as_str(), b"the right bytes and more")],
        );

        let error = download(&source, &asset, dir.path(), &mut |_, _| {}).unwrap_err();
        assert!(error.to_string().contains("bytes"), "{error}");
        assert!(fs::read_dir(dir.path()).unwrap().next().is_none());
    }

    #[test]
    fn a_failed_download_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let asset = asset_of("0.3.0", b"x");
        let source = FakeSource::new(release_json("0.3.0", serde_json::json!([])), &[]);

        let error = download(&source, &asset, dir.path(), &mut |_, _| {}).unwrap_err();
        assert!(error.to_string().contains("there is no file"), "{error}");
        assert!(fs::read_dir(dir.path()).unwrap().next().is_none());
    }

    #[test]
    fn an_asset_name_with_a_path_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let mut asset = asset_of("0.3.0", b"x");
        asset.name = "../outside.exe".to_string();
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([])),
            &[(asset.url.as_str(), b"x")],
        );

        let error = download(&source, &asset, dir.path(), &mut |_, _| {}).unwrap_err();
        assert!(error.to_string().contains("not a file name"), "{error}");
        assert!(fs::read_dir(dir.path()).unwrap().next().is_none());
    }

    #[test]
    fn an_asset_without_a_digest_is_not_downloaded() {
        let dir = tempfile::tempdir().unwrap();
        let mut asset = asset_of("0.3.0", b"x");
        asset.digest = None;
        let source = FakeSource::new(
            release_json("0.3.0", serde_json::json!([])),
            &[(asset.url.as_str(), b"x")],
        );

        assert!(download(&source, &asset, dir.path(), &mut |_, _| {}).is_err());
    }

    #[test]
    fn the_staged_file_is_the_downloaded_file() {
        let dir = tempfile::tempdir().unwrap();
        let downloaded = dir.path().join("downloaded.exe");
        fs::write(&downloaded, b"new executable").unwrap();
        let target = dir.path().join("mcpad-desktop.exe");
        fs::write(&target, b"old executable").unwrap();

        let staged = stage(&downloaded, &digest_of(b"new executable"), &target).unwrap();

        assert_eq!(staged, dir.path().join("mcpad-desktop.exe.new"));
        assert_eq!(fs::read(&staged).unwrap(), b"new executable");
        assert_eq!(fs::read(&target).unwrap(), b"old executable");
    }

    #[test]
    fn staging_a_file_that_was_swapped_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let downloaded = dir.path().join("downloaded.exe");
        fs::write(&downloaded, b"tampered").unwrap();
        let target = dir.path().join("mcpad-desktop.exe");
        fs::write(&target, b"old executable").unwrap();

        let error = stage(&downloaded, &digest_of(b"new executable"), &target).unwrap_err();
        assert!(error.to_string().contains("does not match"), "{error}");
        assert!(!dir.path().join("mcpad-desktop.exe.new").exists());
    }

    #[test]
    fn the_swap_replaces_the_target_and_leaves_no_backup() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("mcpad-desktop.exe");
        fs::write(&target, b"old executable").unwrap();
        fs::write(staged_path(&target), b"new executable").unwrap();

        swap(&target).unwrap();

        assert_eq!(fs::read(&target).unwrap(), b"new executable");
        assert!(!backup_path(&target).exists());
        assert!(!staged_path(&target).exists());
    }

    #[test]
    fn the_swap_without_a_staged_file_leaves_the_target_alone() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("mcpad-desktop.exe");
        fs::write(&target, b"old executable").unwrap();

        let error = swap(&target).unwrap_err();
        assert!(
            error.to_string().contains("no staged update file"),
            "{error}"
        );
        assert_eq!(fs::read(&target).unwrap(), b"old executable");
    }

    #[test]
    fn the_swap_puts_the_old_file_back_when_the_new_one_cannot_be_moved_in() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("mcpad-desktop.exe");
        fs::write(&target, b"old executable").unwrap();
        // A directory cannot be renamed over a file, which stands for a new
        // file that refuses to move.
        fs::create_dir(staged_path(&target)).unwrap();

        assert!(swap(&target).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"old executable");
    }

    #[test]
    fn the_leftovers_of_an_update_are_removed() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("mcpad-desktop.exe");
        fs::write(&target, b"executable").unwrap();
        fs::write(backup_path(&target), b"old").unwrap();
        fs::write(staged_path(&target), b"new").unwrap();

        cleanup(&target);

        assert!(!backup_path(&target).exists());
        assert!(!staged_path(&target).exists());
        assert!(target.exists());
    }

    #[test]
    fn the_arguments_of_the_helper_survive_a_round_trip() {
        let request = ApplyRequest {
            downloaded: PathBuf::from("C:\\updates\\MCPad_0.3.0_x64_portable.exe"),
            target: PathBuf::from("C:\\appMCPad\\mcpad-desktop.exe"),
            pid: 4242,
            digest: digest_of(b"x"),
        };
        let arguments = apply_arguments(&request);
        assert_eq!(arguments[0], "--update-apply");
        assert_eq!(parse_apply_arguments(&arguments), Some(request));
    }

    #[test]
    fn the_arguments_of_the_helper_must_be_complete() {
        let arguments = vec![
            "--update-apply".to_string(),
            "a".to_string(),
            "b".to_string(),
            "not a pid".to_string(),
            "sha256:0".to_string(),
        ];
        assert_eq!(parse_apply_arguments(&arguments), None);
        assert_eq!(parse_apply_arguments(&arguments[..3]), None);
        assert_eq!(parse_apply_arguments(&["--update-check".to_string()]), None);
    }

    #[test]
    fn the_update_replaces_the_app_image_when_the_runtime_names_one() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join("mcpad-desktop");
        let image = dir.path().join("MCPad_0.3.0_amd64.AppImage");
        fs::write(&image, b"image").unwrap();

        assert_eq!(update_target(&current, Some(&image)), image);
        assert_eq!(update_target(&current, None), current);
        assert_eq!(
            update_target(&current, Some(&dir.path().join("missing"))),
            current
        );
    }

    #[test]
    fn a_check_is_due_once_a_day() {
        assert!(is_check_due(None, 1_000));
        assert!(!is_check_due(Some(1_000), 1_000));
        assert!(!is_check_due(
            Some(1_000),
            1_000 + CHECK_INTERVAL_SECONDS - 1
        ));
        assert!(is_check_due(Some(1_000), 1_000 + CHECK_INTERVAL_SECONDS));
        assert!(is_check_due(Some(2_000), 1_000));
    }

    #[test]
    fn the_api_stays_on_github_unless_a_test_points_at_the_machine() {
        assert_eq!(api_base(None).unwrap(), DEFAULT_API);
        assert_eq!(api_base(Some("  ")).unwrap(), DEFAULT_API);
        assert_eq!(
            api_base(Some("http://127.0.0.1:8731/repos/a/b/")).unwrap(),
            "http://127.0.0.1:8731/repos/a/b"
        );
        assert_eq!(
            api_base(Some("http://localhost:8731")).unwrap(),
            "http://localhost:8731"
        );
        assert!(api_base(Some("https://example.com")).is_err());
        assert!(api_base(Some("http://example.com")).is_err());
        assert!(api_base(Some("http://127.0.0.1.evil.com")).is_err());
    }

    #[test]
    fn the_address_of_the_latest_release_keeps_one_slash() {
        assert_eq!(
            latest_url("https://api.github.com/repos/a/b"),
            "https://api.github.com/repos/a/b/releases/latest"
        );
        assert_eq!(
            latest_url("http://127.0.0.1:1/"),
            "http://127.0.0.1:1/releases/latest"
        );
    }

    #[test]
    fn only_a_protected_or_a_local_address_may_be_downloaded_from() {
        assert!(is_allowed_download(
            "https://github.com/a/b/releases/download/v1/x.exe"
        ));
        assert!(is_allowed_download("http://127.0.0.1:8731/x.exe"));
        assert!(is_allowed_download("http://localhost/x.exe"));
        assert!(!is_allowed_download("http://example.com/x.exe"));
        assert!(!is_allowed_download("ftp://example.com/x.exe"));
        assert!(!is_allowed_download("file:///C:/x.exe"));
    }

    #[test]
    fn a_digest_is_read_as_sha256_and_compared_without_the_letter_case() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.bin");
        fs::write(&file, b"abc").unwrap();
        let digest = sha256_of(&file).unwrap();

        assert_eq!(
            digest,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(verify_digest(&file, &format!("sha256:{}", digest.to_uppercase())).is_ok());
        assert!(verify_digest(&file, &format!("sha256:{digest}")).is_ok());
        assert!(verify_digest(&file, "sha256:00").is_err());
        assert!(verify_digest(&file, "md5:abc").is_err());
        assert!(verify_digest(&file, &format!("sha256:{}", "0".repeat(64))).is_err());
    }
}
