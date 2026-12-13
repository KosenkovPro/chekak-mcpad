//! Renaming an entry of a vault and the links that point at it.
//!
//! A note of a vault is rarely alone: other notes point at it with a
//! `[[wiki link]]` and with an ordinary Markdown link. When an entry is
//! renamed, every link that resolved to it has to follow, otherwise the vault
//! loses its connections.
//!
//! The module knows nothing about the file system. It works on the text of one
//! note and on the list of the files of the vault, so every rule can be tested
//! without a vault.

use std::collections::HashMap;

use serde::Serialize;

/// The answer of a rename.
#[derive(Debug, Clone, Serialize)]
pub struct RenameReport {
    /// The path of the entry after the rename.
    pub path: String,
    /// The notes whose links were rewritten, with the paths they have after the rename.
    pub updated: Vec<String>,
    /// How many links were rewritten.
    pub links: usize,
    /// The notes whose links could not be rewritten.
    pub failed: Vec<String>,
}

/// The files of a vault, the way a link finds the entry it points at.
#[derive(Debug, Clone, Default)]
pub struct LinkIndex {
    /// Every file of the vault, relative to its root, with forward slashes.
    paths: Vec<String>,
    /// The files whose whole path is the key in lower case.
    by_path: HashMap<String, Vec<usize>>,
    /// The files whose name is the key in lower case.
    by_name: HashMap<String, Vec<usize>>,
}

impl LinkIndex {
    /// Builds an index of the files of a vault.
    pub fn new<I, S>(paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let mut index = LinkIndex::default();
        for path in paths {
            let path = path.into();
            let place = index.paths.len();
            index
                .by_path
                .entry(path.to_lowercase())
                .or_default()
                .push(place);
            index
                .by_name
                .entry(file_name(&path).to_lowercase())
                .or_default()
                .push(place);
            index.paths.push(path);
        }
        index
    }

    /// The file a wiki link with a path points at.
    ///
    /// The path is counted from the root of the vault. A note may be named
    /// without its `.md` extension, the way Obsidian writes such a link.
    fn resolve_path(&self, name: &str) -> Option<&str> {
        let path = resolve_relative("", name)?;
        self.find_path(&path).or_else(|| {
            if has_md_extension(&path) {
                None
            } else {
                self.find_path(&format!("{path}.md"))
            }
        })
    }

    /// The file a wiki link with a bare name points at.
    ///
    /// A name alone is looked for in the folder of the note that holds the
    /// link, then in the root of the vault. A name that is left in no other
    /// place belongs to its only file wherever that file is; a name that
    /// several files share and none of them stands near the link is ambiguous
    /// and stays unresolved.
    fn resolve_name(&self, name: &str, dir: &str) -> Option<&str> {
        self.find_name(name, dir).or_else(|| {
            if has_md_extension(name) {
                None
            } else {
                self.find_name(&format!("{name}.md"), dir)
            }
        })
    }

    fn find_path(&self, path: &str) -> Option<&str> {
        let candidates = self.by_path.get(&path.to_lowercase())?;
        choose(&self.paths, candidates, |_| true, |found| found == path)
    }

    fn find_name(&self, file: &str, dir: &str) -> Option<&str> {
        let candidates = self.by_name.get(&file.to_lowercase())?;
        let beside = choose(
            &self.paths,
            candidates,
            |path| is_same(parent_of(path), dir),
            |path| file_name(path) == file && parent_of(path) == dir,
        );
        let root = choose(
            &self.paths,
            candidates,
            |path| parent_of(path).is_empty(),
            |path| file_name(path) == file && parent_of(path).is_empty(),
        );

        beside.or(root).or_else(|| match candidates.as_slice() {
            [only] => Some(self.paths[*only].as_str()),
            _ => None,
        })
    }
}

/// The rename whose links are being rewritten.
#[derive(Debug, Clone, Copy)]
pub struct Rename<'a> {
    /// The path of the entry before the rename.
    pub from: &'a str,
    /// The path of the entry after the rename.
    pub to: &'a str,
    /// Whether the entry is a folder.
    pub folder: bool,
}

/// Rewrites every link of `text` that points at the renamed entry.
///
/// `dir` is the folder of the note whose text it is, counted from the root of
/// the vault. The answer holds the new text and the number of links that were
/// rewritten; a note without such a link comes back exactly as it was.
pub fn rewrite_links(
    text: &str,
    dir: &str,
    index: &LinkIndex,
    rename: &Rename<'_>,
) -> (String, usize) {
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut links = 0;

    let mut wiki = text.find("[[");
    let mut wiki_done = false;
    let mut markdown = text.find("](");

    loop {
        let start = match (wiki, markdown) {
            (Some(first), Some(second)) => first.min(second),
            (Some(first), None) => first,
            (None, Some(second)) => second,
            (None, None) => break,
        };

        let at = if Some(start) == wiki {
            let body = start + 2;
            match text[body..].find("]]") {
                None => {
                    // Nothing closes a wiki link any more, so none can follow.
                    wiki_done = true;
                    body
                }
                Some(offset) => {
                    let end = body + offset;
                    let inner = &text[body..end];
                    let replacement = if inner.contains(['[', ']', '\n']) {
                        None
                    } else {
                        wiki_inner(inner, dir, index, rename)
                    };
                    // A link that comes out the way it went in is no change.
                    if let Some(replacement) = replacement.filter(|next| next != inner) {
                        out.push_str(&text[copied..body]);
                        out.push_str(&replacement);
                        copied = end;
                        links += 1;
                    }
                    end + 2
                }
            }
        } else {
            let body = start + 2;
            let tail = &text[body..];
            let length = tail
                .find(|c: char| c.is_whitespace() || c == ')')
                .unwrap_or(tail.len());
            let destination = &tail[..length];
            if let Some(replacement) =
                markdown_destination(destination, dir, rename).filter(|next| next != destination)
            {
                out.push_str(&text[copied..body]);
                out.push_str(&replacement);
                copied = body + length;
                links += 1;
            }
            body
        };

        if !wiki_done {
            wiki = wiki
                .filter(|&position| position >= at)
                .or_else(|| text[at..].find("[[").map(|offset| at + offset));
        }
        markdown = markdown
            .filter(|&position| position >= at)
            .or_else(|| text[at..].find("](").map(|offset| at + offset));
    }

    if links == 0 {
        return (text.to_string(), 0);
    }
    out.push_str(&text[copied..]);
    (out, links)
}

/// The inside of a wiki link with its target replaced, when it points at the renamed entry.
///
/// The link keeps its form: the alias behind `|`, the heading behind `#` and
/// the spaces around the name are none of the rename's business.
fn wiki_inner(inner: &str, dir: &str, index: &LinkIndex, rename: &Rename<'_>) -> Option<String> {
    let (head, alias) = match inner.find('|') {
        Some(bar) => (&inner[..bar], &inner[bar..]),
        None => (inner, ""),
    };
    let (raw, heading) = match head.find('#') {
        Some(hash) => (&head[..hash], &head[hash..]),
        None => (head, ""),
    };

    let name = raw.trim();
    if name.is_empty() || name.contains("://") {
        return None;
    }

    let target = if rename.folder {
        folder_target(name, rename)?
    } else {
        file_target(name, dir, index, rename)?
    };

    let lead = raw.len() - raw.trim_start().len();
    let trail = raw.len() - raw.trim_end().len();
    Some(format!(
        "{}{target}{}{heading}{alias}",
        &raw[..lead],
        &raw[raw.len() - trail..]
    ))
}

/// The target of a wiki link that points inside the renamed folder.
///
/// Only a link that carries the path of the folder follows it: a bare name
/// names the same file whatever the folder is called.
fn folder_target(name: &str, rename: &Rename<'_>) -> Option<String> {
    let path = resolve_relative("", name)?;
    let rest = strip_prefix_ignore_case(&path, rename.from)?.strip_prefix('/')?;
    if rest.is_empty() {
        return None;
    }
    Some(format!("{}/{rest}", rename.to))
}

/// The target of a wiki link that points at the renamed file.
///
/// A link with a path stays a link with a path, a link with a bare name stays
/// one, and the extension stays as the link wrote it.
fn file_target(name: &str, dir: &str, index: &LinkIndex, rename: &Rename<'_>) -> Option<String> {
    let with_path = name.contains('/');
    let extension = has_md_extension(name);

    let resolved = if with_path {
        index.resolve_path(name)?
    } else {
        index.resolve_name(name, dir)?
    };
    if resolved != rename.from {
        return None;
    }

    if with_path {
        Some(if extension {
            rename.to.to_string()
        } else {
            without_md(rename.to).to_string()
        })
    } else {
        let file = file_name(rename.to);
        Some(if extension {
            file.to_string()
        } else {
            without_md(file).to_string()
        })
    }
}

/// The destination of a Markdown link with its path replaced, when it points at the renamed entry.
///
/// Only a link to a file of the vault is rewritten. An address of the web, an
/// anchor alone, an encoded path and a link that leaves the vault stay as they
/// are. The new destination is written the way the old one was: from the root
/// behind a slash, or relative to the folder of the note.
fn markdown_destination(destination: &str, dir: &str, rename: &Rename<'_>) -> Option<String> {
    if destination.is_empty()
        || destination.starts_with('#')
        || destination.starts_with('<')
        || destination.contains(['%', '?', '\\'])
        || has_scheme(destination)
    {
        return None;
    }

    let (raw, anchor) = match destination.find('#') {
        Some(hash) => (&destination[..hash], &destination[hash..]),
        None => (destination, ""),
    };
    if raw.is_empty() {
        return None;
    }

    let from_root = raw.starts_with('/');
    let path = if from_root {
        resolve_relative("", &raw[1..])?
    } else {
        resolve_relative(dir, raw)?
    };

    let moved = if rename.folder {
        let rest = strip_prefix_ignore_case(&path, rename.from)?;
        if rest.is_empty() {
            rename.to.to_string()
        } else {
            let rest = rest.strip_prefix('/')?;
            format!("{}/{rest}", rename.to)
        }
    } else {
        if !is_same(&path, rename.from) {
            return None;
        }
        rename.to.to_string()
    };

    let written = if from_root {
        format!("/{moved}")
    } else {
        // A note that lies inside the renamed folder moves with it, so its
        // relative links are written for the folder it will stand in.
        let base = if rename.folder {
            moved_path(dir, rename.from, rename.to)
        } else {
            dir.to_string()
        };
        relative_to(&base, &moved, raw.starts_with("./"))
    };
    Some(format!("{written}{anchor}"))
}

/// Picks the file a link means.
///
/// `wanted` tells whether a candidate stands where the link looks, whatever
/// the letter case is; `exact` tells whether it is written the way the link
/// writes it. A candidate that is written exactly wins over one that only
/// matches.
fn choose<'a>(
    paths: &'a [String],
    candidates: &[usize],
    wanted: impl Fn(&str) -> bool,
    exact: impl Fn(&str) -> bool,
) -> Option<&'a str> {
    let mut fallback = None;
    for &place in candidates {
        let path = paths[place].as_str();
        if exact(path) {
            return Some(path);
        }
        if fallback.is_none() && wanted(path) {
            fallback = Some(path);
        }
    }
    fallback
}

/// The path an entry has after the rename, when it is the entry or lies inside it.
pub(crate) fn moved_path(path: &str, from: &str, to: &str) -> String {
    if path == from {
        return to.to_string();
    }
    match path
        .strip_prefix(from)
        .and_then(|rest| rest.strip_prefix('/'))
    {
        Some(rest) => format!("{to}/{rest}"),
        None => path.to_string(),
    }
}

/// The name of a file without the folder it lies in.
fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// The folder a path lies in; the root of the vault is an empty string.
pub(crate) fn parent_of(path: &str) -> &str {
    match path.rfind('/') {
        Some(slash) => &path[..slash],
        None => "",
    }
}

/// Puts a relative destination behind the folder of the note that holds it.
///
/// Repeated and trailing separators go, `.` goes, `..` climbs one folder up.
/// A path that climbs out of the vault is refused, so a link to another
/// directory of the disk is never mistaken for a link of the vault.
fn resolve_relative(dir: &str, raw: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in dir.split('/').chain(raw.split('/')) {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

/// The path of an entry as a link of a note in `dir` writes it.
fn relative_to(dir: &str, path: &str, dotted: bool) -> String {
    let from: Vec<&str> = dir.split('/').filter(|part| !part.is_empty()).collect();
    let to: Vec<&str> = path.split('/').collect();
    let common = from
        .iter()
        .zip(&to)
        .take_while(|(left, right)| left == right)
        .count();

    let mut parts: Vec<&str> = vec![".."; from.len() - common];
    parts.extend(to[common..].iter().copied());
    let relative = parts.join("/");

    if dotted && !relative.starts_with("..") {
        format!("./{relative}")
    } else {
        relative
    }
}

/// The rest of `path` behind `prefix`, whatever the letter case is.
fn strip_prefix_ignore_case<'a>(path: &'a str, prefix: &str) -> Option<&'a str> {
    let mut rest = path;
    for wanted in prefix.chars() {
        let mut chars = rest.chars();
        let found = chars.next()?;
        if !found.to_lowercase().eq(wanted.to_lowercase()) {
            return None;
        }
        rest = chars.as_str();
    }
    Some(rest)
}

/// Whether two paths name the same entry, whatever the letter case is.
fn is_same(path: &str, other: &str) -> bool {
    matches!(strip_prefix_ignore_case(path, other), Some(""))
}

/// Whether a path ends with the extension of a note.
fn has_md_extension(path: &str) -> bool {
    path.len() >= 3 && path[path.len() - 3..].eq_ignore_ascii_case(".md")
}

/// The path without the extension of a note.
fn without_md(path: &str) -> &str {
    if has_md_extension(path) {
        &path[..path.len() - 3]
    } else {
        path
    }
}

/// Whether a destination carries a scheme, like `https:` or `mailto:`.
fn has_scheme(destination: &str) -> bool {
    match destination.find(':') {
        Some(colon) => !destination[..colon].contains('/'),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn index(paths: &[&str]) -> LinkIndex {
        LinkIndex::new(paths.iter().map(|path| path.to_string()))
    }

    fn rename<'a>(from: &'a str, to: &'a str) -> Rename<'a> {
        Rename {
            from,
            to,
            folder: false,
        }
    }

    fn folder_rename<'a>(from: &'a str, to: &'a str) -> Rename<'a> {
        Rename {
            from,
            to,
            folder: true,
        }
    }

    #[test]
    fn a_bare_name_of_the_same_folder_follows() {
        let files = index(&["notes/a.md", "notes/b.md"]);
        let (text, links) = rewrite_links(
            "Смотри [[a]].",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "Смотри [[c]].");
        assert_eq!(links, 1);
    }

    #[test]
    fn an_alias_a_heading_and_an_embed_stay() {
        let files = index(&["notes/a.md"]);
        let (text, links) = rewrite_links(
            "[[a|первая]], [[a#раздел]] и ![[a]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[c|первая]], [[c#раздел]] и ![[c]]");
        assert_eq!(links, 3);
    }

    #[test]
    fn a_link_with_a_path_keeps_its_form() {
        let files = index(&["notes/a.md", "notes/b.md"]);
        let (text, _) = rewrite_links(
            "[[notes/a]] и [[notes/a.md]]",
            "",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[notes/c]] и [[notes/c.md]]");
    }

    #[test]
    fn the_spaces_around_a_name_stay() {
        let files = index(&["notes/a.md"]);
        let (text, _) = rewrite_links(
            "[[  a  ]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[  c  ]]");
    }

    #[test]
    fn a_name_beside_the_link_wins_over_a_name_of_the_root() {
        let files = index(&["a.md", "notes/a.md"]);
        let (text, _) = rewrite_links(
            "[[a]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[c]]");
    }

    #[test]
    fn a_name_of_the_root_wins_over_a_name_of_another_folder() {
        let files = index(&["a.md", "notes/a.md", "other/x.md"]);
        let (text, _) = rewrite_links("[[a]]", "other", &files, &rename("a.md", "c.md"));
        assert_eq!(text, "[[c]]");
    }

    #[test]
    fn a_name_that_only_one_file_carries_follows_from_anywhere() {
        let files = index(&["notes/a.md", "other/x.md"]);
        let (text, _) = rewrite_links(
            "[[a]]",
            "other",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[c]]");
    }

    #[test]
    fn a_name_that_several_files_carry_is_left_alone() {
        let files = index(&["notes/a.md", "other/a.md", "third/x.md"]);
        let (text, links) = rewrite_links(
            "[[a]]",
            "third",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[a]]");
        assert_eq!(links, 0);
    }

    #[test]
    fn a_name_that_stands_beside_the_link_wins() {
        let files = index(&["notes/a.md", "other/a.md"]);
        let (text, _) = rewrite_links(
            "[[a]]",
            "other",
            &files,
            &rename("other/a.md", "other/c.md"),
        );
        assert_eq!(text, "[[c]]");
    }

    #[test]
    fn the_letter_case_of_a_link_does_not_matter() {
        let files = index(&["notes/a.md"]);
        let (text, _) = rewrite_links(
            "[[A]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[c]]");
    }

    #[test]
    fn a_rename_of_the_letter_case_alone_follows() {
        let files = index(&["notes/a.md"]);
        let (text, _) = rewrite_links(
            "[[a]] и [[notes/a.md]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/A.md"),
        );
        assert_eq!(text, "[[A]] и [[notes/A.md]]");
    }

    #[test]
    fn a_link_to_another_file_is_left_alone() {
        let files = index(&["notes/a.md", "notes/b.md", "notes/ghost.md"]);
        let (text, links) = rewrite_links(
            "[[b]], [[ghost]] и [[notes/b]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[b]], [[ghost]] и [[notes/b]]");
        assert_eq!(links, 0);
    }

    #[test]
    fn a_link_without_a_name_is_left_alone() {
        let files = index(&["notes/a.md"]);
        let (text, links) = rewrite_links(
            "[[]], [[#раздел]] и [[|алиас]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[]], [[#раздел]] и [[|алиас]]");
        assert_eq!(links, 0);
    }

    #[test]
    fn a_bracket_that_never_closes_is_no_link() {
        let files = index(&["notes/a.md"]);
        let (text, links) = rewrite_links(
            "[[a и [[a]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[a и [[a]]");
        assert_eq!(links, 0);
    }

    #[test]
    fn a_rename_of_a_folder_moves_the_links_with_a_path() {
        let files = index(&["notes/old/a.md", "notes/old/sub/b.md", "notes/older/c.md"]);
        let (text, links) = rewrite_links(
            "[[notes/old/a]], [[notes/old/sub/b.md]] и [[a]]",
            "",
            &files,
            &folder_rename("notes/old", "notes/new"),
        );
        assert_eq!(text, "[[notes/new/a]], [[notes/new/sub/b.md]] и [[a]]");
        assert_eq!(links, 2);
    }

    #[test]
    fn a_folder_whose_name_only_starts_the_same_is_left_alone() {
        let files = index(&["notes/older/c.md"]);
        let (text, links) = rewrite_links(
            "[[notes/older/c]]",
            "",
            &files,
            &folder_rename("notes/old", "notes/new"),
        );
        assert_eq!(text, "[[notes/older/c]]");
        assert_eq!(links, 0);
    }

    #[test]
    fn a_markdown_link_follows_in_the_style_it_was_written() {
        let files = index(&["notes/a.md"]);
        let (text, links) = rewrite_links(
            "[x](a.md), [x](./a.md), [x](/notes/a.md) и [x](a.md#раздел \"Заголовок\")",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(
            text,
            "[x](c.md), [x](./c.md), [x](/notes/c.md) и [x](c.md#раздел \"Заголовок\")"
        );
        assert_eq!(links, 4);
    }

    #[test]
    fn a_markdown_link_of_another_folder_follows() {
        let files = index(&["notes/a.md", "other/x.md"]);
        let (text, _) = rewrite_links(
            "[x](../notes/a.md)",
            "other",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[x](../notes/c.md)");
    }

    #[test]
    fn a_markdown_link_inside_a_renamed_folder_stays_relative() {
        let files = index(&["notes/old/a.md", "notes/old/b.md"]);
        let (text, links) = rewrite_links(
            "[x](b.md) и [y](../top.md)",
            "notes/old",
            &files,
            &folder_rename("notes/old", "notes/new"),
        );
        assert_eq!(text, "[x](b.md) и [y](../top.md)");
        assert_eq!(links, 0);
    }

    #[test]
    fn a_markdown_link_of_a_renamed_folder_follows_from_outside() {
        let files = index(&["notes/old/a.md"]);
        let (text, _) = rewrite_links(
            "[x](old/a.md)",
            "notes",
            &files,
            &folder_rename("notes/old", "notes/new"),
        );
        assert_eq!(text, "[x](new/a.md)");
    }

    #[test]
    fn an_address_that_is_no_path_of_the_vault_is_left_alone() {
        let files = index(&["notes/a.md"]);
        let (text, links) = rewrite_links(
            "[x](https://example.com/notes/a.md), [x](mailto:notes/a.md), [x](#a.md), [x](a%20b.md), [x](<notes/a.md>) и [x](../../notes/a.md)",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(
            text,
            "[x](https://example.com/notes/a.md), [x](mailto:notes/a.md), [x](#a.md), [x](a%20b.md), [x](<notes/a.md>) и [x](../../notes/a.md)"
        );
        assert_eq!(links, 0);
    }

    #[test]
    fn a_text_without_a_link_comes_back_as_it_was() {
        let files = index(&["notes/a.md"]);
        let text = "# Заголовок\n\nОбычный текст без ссылок.\n";
        let (rewritten, links) =
            rewrite_links(text, "notes", &files, &rename("notes/a.md", "notes/c.md"));
        assert_eq!(rewritten, text);
        assert_eq!(links, 0);
    }

    #[test]
    fn every_link_of_a_note_is_counted() {
        let files = index(&["notes/a.md", "notes/b.md"]);
        let (text, links) = rewrite_links(
            "[[a]] [a](a.md) [[b]] [[a|алиас]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "[[c]] [a](c.md) [[b]] [[c|алиас]]");
        assert_eq!(links, 3);
    }

    #[test]
    fn a_link_that_looks_like_a_wiki_link_inside_a_destination_is_read_once() {
        let files = index(&["notes/a.md"]);
        let (text, links) = rewrite_links(
            "]([[a]])",
            "notes",
            &files,
            &rename("notes/a.md", "notes/c.md"),
        );
        assert_eq!(text, "]([[c]])");
        assert_eq!(links, 1);
    }

    #[test]
    fn a_file_without_an_extension_keeps_its_name_alone() {
        let files = index(&["board/picture.png", "board/plan.canvas"]);
        let (text, _) = rewrite_links(
            "![[picture.png]] и [[plan.canvas]]",
            "board",
            &files,
            &rename("board/picture.png", "board/photo.png"),
        );
        assert_eq!(text, "![[photo.png]] и [[plan.canvas]]");
    }

    #[test]
    fn a_note_renamed_into_another_kind_keeps_the_link_whole() {
        let files = index(&["notes/a.md"]);
        let (text, _) = rewrite_links(
            "[[a]]",
            "notes",
            &files,
            &rename("notes/a.md", "notes/a.txt"),
        );
        assert_eq!(text, "[[a.txt]]");
    }
}
