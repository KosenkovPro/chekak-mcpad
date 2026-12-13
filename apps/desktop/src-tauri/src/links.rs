//! The links the application opens outside of its window.
//!
//! The interface never opens an address on its own: every link it shows goes
//! through here, and only the addresses the application itself offers are
//! opened. They are the site of the product, the address of the support and
//! the pages of the releases on GitHub.

use mcpad_core::{Error, Result};

/// The site of the product.
const SITE: &str = "https://chekak.store";

/// The address of the support as a link.
const SUPPORT: &str = "mailto:support@chekak.store";

/// Opens a link of the application in the browser or the mail client of the
/// system.
pub fn open(url: &str) -> Result<()> {
    if !is_allowed(url) {
        return Err(Error::message(
            "only a link of the application can be opened",
        ));
    }
    open_url(url)
}

/// Whether the address is one of the links the application offers.
///
/// The site is matched with the slash that starts a path: an address that
/// only begins with its name, like `https://chekak.store.example.com`, is
/// somebody else's.
fn is_allowed(url: &str) -> bool {
    url == SITE
        || url.starts_with("https://chekak.store/")
        || url == SUPPORT
        || url.starts_with("https://github.com/")
}

/// Hands a link to the program of the system that opens it.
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
    // A value of 32 or less is an error code, not a handle.
    if result.0 as usize <= 32 {
        return Err(Error::message("the system could not open the link"));
    }
    Ok(())
}

/// Hands a link to the program of the system that opens it.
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

/// A text as a wide string with the terminator Windows expects.
#[cfg(windows)]
pub fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_links_of_the_application_are_recognised() {
        assert!(is_allowed(SITE));
        assert!(is_allowed("https://chekak.store/"));
        assert!(is_allowed("https://chekak.store/download"));
        assert!(is_allowed(SUPPORT));
        assert!(is_allowed(
            "https://github.com/KosenkovPro/chekak-mcpad/releases/tag/v0.3.0"
        ));
    }

    #[test]
    fn every_other_address_is_refused() {
        for url in [
            "",
            "http://chekak.store",
            "https://chekak.store.example.com/",
            "https://chekak.store@evil.example/",
            "https://chekak.storex/",
            "https://www.chekak.store/",
            "mailto:someone@example.com",
            "file:///C:/Windows/System32/cmd.exe",
            "javascript:alert(1)",
            "https://github.com.example.com/",
            "https://example.invalid/",
        ] {
            assert!(!is_allowed(url), "{url}");
            assert!(open(url).is_err(), "{url}");
        }
    }
}
