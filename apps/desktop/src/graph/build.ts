/**
 * The graph of the vault.
 *
 * The builder reads the notes of the vault, finds the links between them and
 * puts the nodes and the edges together. The rules follow Obsidian: a link
 * that points at a note that does not exist yet becomes a node of its own, a
 * tag becomes a node when the tags are shown, and a note without links is
 * left out when the lonely objects are hidden.
 */

import type { VaultFile } from "../bridge/types.ts";
import { noteName, parseFrontmatter, parseTags, parseWikiLinks } from "../workspace/markdown.ts";
import { parseQuery } from "./query.ts";
import type { ParsedQuery } from "./query.ts";
import type { GraphNode, GraphNodeType, GraphEdge, GraphData } from "./types.ts";
import type { GraphOptions } from "./options.ts";

/** What is known about one file of the vault. */
export interface NoteFacts {
  /** The path of the file, relative to the vault. */
  path: string;
  /** The name of the file, without the folder and without the extension. */
  name: string;
  /** The text of the file. */
  text: string;
  /** The tags of the file, without the hash. */
  tags: string[];
  /** The notes the file points at, as they are written in the links. */
  links: string[];
  /** Whether the file is something else than a note. */
  attachment: boolean;
}

/** Everything the builder knows about the vault. */
export interface GraphIndex {
  /** All the files of the vault. */
  files: NoteFacts[];
  /** The files, by their path. */
  byPath: Map<string, NoteFacts>;
  /** The files, by their name. */
  byName: Map<string, NoteFacts[]>;
}

/** Whether the file is something else than a note. */
function isAttachment(file: VaultFile): boolean {
  const lower = file.path.toLowerCase();
  return !lower.endsWith(".md") && !lower.endsWith(".canvas");
}

/**
 * The tags of a file.
 *
 * A file can carry its tags in the properties and in the text; both are read,
 * and the hash is left off.
 */
export function tagsOf(text: string): string[] {
  const tags = new Set(parseTags(text));

  const { fields } = parseFrontmatter(text);
  for (const value of fields.tags ?? []) {
    for (const piece of value.split(/[,\s]+/)) {
      const name = piece.replace(/^#/, "").trim();
      if (name.length > 0) tags.add(name);
    }
  }

  return [...tags].sort();
}

/**
 * Reads the files of the vault.
 *
 * The files are read one after another, so that a vault with many notes does
 * not open a hundred connections at once.
 */
export async function buildIndex(
  files: VaultFile[],
  read: (path: string) => Promise<string>,
): Promise<GraphIndex> {
  const facts: NoteFacts[] = [];

  for (const file of files) {
    let text = "";
    try {
      text = await read(file.path);
    } catch {
      // A file that cannot be read simply has no links and no tags.
    }

    facts.push({
      path: file.path,
      name: noteName(file.path),
      text,
      tags: tagsOf(text),
      links: parseWikiLinks(text).map((link) => link.target),
      attachment: isAttachment(file),
    });
  }

  const byPath = new Map(facts.map((fact) => [fact.path, fact]));
  const byName = new Map<string, NoteFacts[]>();
  for (const fact of facts) {
    const key = fact.name.toLowerCase();
    const list = byName.get(key);
    if (list) list.push(fact);
    else byName.set(key, [fact]);
  }

  return { files: facts, byPath, byName };
}

/**
 * Finds the file a link points at.
 *
 * A link can name a note, a path or a file with its extension. When several
 * files carry the same name, the one with the shortest path wins, the way
 * Obsidian picks it.
 */
export function resolveTarget(index: GraphIndex, target: string): NoteFacts | null {
  const wanted = target.trim();
  if (wanted.length === 0) return null;

  const exact = index.byPath.get(wanted);
  if (exact) return exact;

  const withExtension = index.byPath.get(`${wanted}.md`);
  if (withExtension) return withExtension;

  const byName = index.byName.get(wanted.toLowerCase());
  if (byName && byName.length > 0) {
    return [...byName].sort((a, b) => a.path.length - b.path.length)[0];
  }

  const lower = wanted.toLowerCase();
  const candidates = index.files.filter(
    (fact) => fact.path.toLowerCase().endsWith(`/${lower}`),
  );
  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => a.path.length - b.path.length)[0];
}

/** How the graph decides which nodes it shows. */
export interface GraphMatching {
  /** Does the note belong into the graph? */
  allowsFile(path: string): boolean;
  /** Does the tag belong into the graph? */
  allowsTag(tag: string): boolean;
  /** Does the file that is not a note belong into the graph? */
  allowsAttachment(path: string): boolean;
  /** The color of the group of the note. */
  colorOfFile(path: string): string | null;
  /** The color of the group of the tag. */
  colorOfTag(tag: string): string | null;
  /** The color of the group of the file that is not a note. */
  colorOfAttachment(path: string): string | null;
}

/** One group of the grouping, with its search. */
interface Group {
  query: ParsedQuery;
  color: string;
}

/**
 * Builds the rules that decide which nodes the graph shows.
 *
 * The search of the filters hides the nodes that do not match it. The groups
 * do not hide anything, they only give their color to the notes they hold.
 */
export function buildMatching(
  options: GraphOptions,
  index: GraphIndex,
  localFile: string | null,
): GraphMatching {
  const filter = parseQuery(options.filter.search);
  const groups: Group[] = [];

  for (const group of options.groups) {
    const query = parseQuery(group.query);
    if (query) groups.push({ query, color: group.color });
  }

  const factOf = (path: string): NoteFacts | null => index.byPath.get(path) ?? null;

  const fileMatches = (path: string): boolean => {
    const fact = factOf(path);
    if (!fact) return false;
    if (!filter) return true;
    return filter.matchFile({
      path: fact.path,
      name: fact.name,
      tags: fact.tags,
      text: fact.text,
    });
  };

  const colorOf = (match: (query: ParsedQuery) => boolean): string | null => {
    for (const group of groups) {
      if (match(group.query)) return group.color;
    }
    return null;
  };

  return {
    allowsFile: (path) => {
      if (localFile && path === localFile) return true;
      return fileMatches(path);
    },
    allowsTag: (tag) => (filter ? filter.matchTag(tag) : true),
    allowsAttachment: (path) => (filter ? filter.matchFilepath(path) : true),
    colorOfFile: (path) =>
      colorOf((query) => {
        const fact = factOf(path);
        if (!fact) return false;
        return query.matchFile({
          path: fact.path,
          name: fact.name,
          tags: fact.tags,
          text: fact.text,
        });
      }),
    colorOfTag: (tag) => colorOf((query) => query.matchTag(tag)),
    colorOfAttachment: (path) => colorOf((query) => query.matchFilepath(path)),
  };
}

/**
 * Puts the nodes and the edges of the graph together.
 *
 * The links of every file are read, the links that point nowhere become nodes
 * of their own and the tags become nodes when they are shown.
 */
export function buildGraph(
  index: GraphIndex,
  options: GraphOptions,
  matching: GraphMatching,
  focusFile: string | null = null,
): GraphData {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const outgoing = new Map<string, Set<string>>();
  const incoming = new Map<string, Set<string>>();

  const nodeOf = (id: string, type: GraphNodeType, label: string): GraphNode => {
    const existing = nodes.get(id);
    if (existing) return existing;
    const node: GraphNode = { id, type, label, path: null, weight: 0, color: null };
    nodes.set(id, node);
    return node;
  };

  const link = (source: string, target: string) => {
    const key = `${source}\u0000${target}`;
    if (!edges.has(key)) {
      edges.set(key, { source, target });
    }
    let from = outgoing.get(source);
    if (!from) {
      from = new Set();
      outgoing.set(source, from);
    }
    from.add(target);
    let to = incoming.get(target);
    if (!to) {
      to = new Set();
      incoming.set(target, to);
    }
    to.add(source);
  };

  for (const fact of index.files) {
    const type: GraphNodeType = fact.attachment ? "attachment" : "file";

    if (fact.attachment) {
      if (!options.filter.showAttachments) continue;
      if (!matching.allowsAttachment(fact.path)) continue;
    } else if (!matching.allowsFile(fact.path)) {
      continue;
    }

    const node = nodeOf(fact.path, type, fact.name);
    node.path = fact.path;
    node.color = fact.attachment
      ? matching.colorOfAttachment(fact.path)
      : matching.colorOfFile(fact.path);

    for (const target of fact.links) {
      const resolved = resolveTarget(index, target);

      if (resolved) {
        const targetType: GraphNodeType = resolved.attachment ? "attachment" : "file";
        if (resolved.attachment) {
          if (!options.filter.showAttachments) continue;
          if (!matching.allowsAttachment(resolved.path)) continue;
        } else if (!matching.allowsFile(resolved.path)) {
          continue;
        }
        const targetNode = nodeOf(resolved.path, targetType, resolved.name);
        targetNode.path = resolved.path;
        if (!targetNode.color) {
          targetNode.color = resolved.attachment
            ? matching.colorOfAttachment(resolved.path)
            : matching.colorOfFile(resolved.path);
        }
        link(fact.path, resolved.path);
        continue;
      }

      if (options.filter.hideUnresolved) continue;
      // A link that points nowhere is never hidden by the search, only by the
      // switch that leaves the links to notes that do not exist out.
      nodeOf(target, "unresolved", target);
      link(fact.path, target);
    }

    if (options.filter.showTags) {
      for (const tag of fact.tags) {
        if (!matching.allowsTag(tag)) continue;
        const tagNode = nodeOf(tag, "tag", `#${tag}`);
        tagNode.color = matching.colorOfTag(tag) ?? tagNode.color;
        link(fact.path, tag);
      }
    }
  }

  // The lonely objects are left out when the user asked for it.
  if (!options.filter.showOrphans) {
    for (const id of [...nodes.keys()]) {
      const to = outgoing.get(id);
      const from = incoming.get(id);
      const hasLink =
        (to ? [...to].some((other) => other !== id && nodes.has(other)) : false) ||
        (from ? [...from].some((other) => other !== id && nodes.has(other)) : false);
      if (!hasLink) {
        nodes.delete(id);
        outgoing.delete(id);
        incoming.delete(id);
      }
    }
    for (const [key, edge] of [...edges]) {
      if (!nodes.has(edge.source) || !nodes.has(edge.target)) edges.delete(key);
    }
  }

  for (const id of nodes.keys()) {
    const to = outgoing.get(id);
    const from = incoming.get(id);
    const node = nodes.get(id);
    if (!node) continue;
    node.weight = (to?.size ?? 0) + (from?.size ?? 0);
  }

  // The note that is open right now is painted in the colour of the note the
  // user stands on, as it is in Obsidian.
  if (focusFile) {
    const focused = nodes.get(focusFile);
    if (focused) focused.type = "focused";
  }

  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
