/**
 * The search that the filters and the groups of the graph use.
 *
 * The syntax is the one of Obsidian: `tag:#work` looks for the tag, `path:notes`
 * for the folder, `file:plan` for the name of the file, a plain word for the
 * text. A minus in front turns a term around, `OR` joins two terms and
 * parentheses group them.
 */

/** A note the search can look at. */
export interface QueryFile {
  /** The path of the note, relative to the vault. */
  path: string;
  /** The name of the note, without the folder and without the extension. */
  name: string;
  /** The tags of the note. */
  tags: string[];
  /** The text of the note. */
  text: string;
}

/** A search that was understood. */
export interface ParsedQuery {
  /** Does the note match the search? */
  matchFile(file: QueryFile): boolean;
  /** Does the tag match the search? */
  matchTag(tag: string): boolean;
  /** Does the path match the search? */
  matchFilepath(path: string): boolean;
  /** Does the search need the text of the notes to answer? */
  needsContent: boolean;
  /** The plain words of the search. */
  words: string[];
}

/** One piece of a search. */
type QueryNode =
  | { kind: "and"; children: QueryNode[] }
  | { kind: "or"; children: QueryNode[] }
  | { kind: "not"; child: QueryNode }
  | { kind: "leaf"; operator: Operator; value: string };

/** The kinds of a term the search understands. */
type Operator = "tag" | "path" | "file" | "text";

/** The operators that are written with a colon. */
const OPERATORS: Record<string, Operator> = {
  tag: "tag",
  path: "path",
  file: "file",
  content: "text",
};

/** One piece of the text of a search. */
interface Token {
  kind: "word" | "lparen" | "rparen" | "or";
  value: string;
  negate: boolean;
}

/**
 * Reads the text of a search into pieces.
 *
 * A minus in front of a piece turns it around, the word `OR` joins two pieces
 * and the parentheses group them. A word in quotes keeps its spaces.
 */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === "(") {
      tokens.push({ kind: "lparen", value: "(", negate: false });
      index += 1;
      continue;
    }

    if (char === ")") {
      tokens.push({ kind: "rparen", value: ")", negate: false });
      index += 1;
      continue;
    }

    // A minus at the start of a term turns the term around. Inside a term the
    // minus belongs to the word, as in `path:my-notes`.
    let negate = false;
    const atStart = index === 0 || /[\s(]/.test(text[index - 1]);
    if (char === "-" && atStart && index + 1 < text.length && !/\s/.test(text[index + 1])) {
      negate = true;
      index += 1;
    }

    let word = "";
    if (text[index] === '"') {
      index += 1;
      while (index < text.length && text[index] !== '"') {
        word += text[index];
        index += 1;
      }
      index += 1;
    } else {
      while (index < text.length && !/[\s()]/.test(text[index])) {
        word += text[index];
        index += 1;
      }
    }

    if (word.length === 0) {
      index += 1;
      continue;
    }

    if (word.toUpperCase() === "OR" && !negate) {
      tokens.push({ kind: "or", value: word, negate: false });
      continue;
    }

    tokens.push({ kind: "word", value: word, negate });
  }

  return tokens;
}

/** Reads the pieces of a search into a tree. */
class QueryReader {
  private readonly tokens: Token[];
  private position = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  /** Reads the whole search. */
  read(): QueryNode | null {
    const node = this.readOr();
    return node;
  }

  private peek(): Token | null {
    return this.tokens[this.position] ?? null;
  }

  private readOr(): QueryNode | null {
    const children: QueryNode[] = [];
    const first = this.readAnd();
    if (first) children.push(first);

    while (this.peek()?.kind === "or") {
      this.position += 1;
      const next = this.readAnd();
      if (next) children.push(next);
    }

    if (children.length === 0) return null;
    if (children.length === 1) return children[0];
    return { kind: "or", children };
  }

  private readAnd(): QueryNode | null {
    const children: QueryNode[] = [];

    for (;;) {
      const token = this.peek();
      if (!token) break;
      if (token.kind === "or" || token.kind === "rparen") break;

      if (token.kind === "lparen") {
        this.position += 1;
        const inner = this.readOr();
        if (this.peek()?.kind === "rparen") this.position += 1;
        if (inner) children.push(inner);
        continue;
      }

      this.position += 1;
      const leaf = leafOf(token.value);
      if (!leaf) continue;
      children.push(token.negate ? { kind: "not", child: leaf } : leaf);
    }

    if (children.length === 0) return null;
    if (children.length === 1) return children[0];
    return { kind: "and", children };
  }
}

/** The piece of a search that a word stands for. */
function leafOf(word: string): QueryNode | null {
  const colon = word.indexOf(":");
  if (colon > 0) {
    const operator = OPERATORS[word.slice(0, colon).toLowerCase()];
    const value = word.slice(colon + 1);
    if (operator && value.length > 0) {
      return { kind: "leaf", operator, value: value.toLowerCase() };
    }
  }
  if (word.length === 0) return null;
  return { kind: "leaf", operator: "text", value: word.toLowerCase() };
}

/** Does the tag of a note carry the wanted value? */
function hasTag(tags: string[], value: string): boolean {
  const wanted = value.startsWith("#") ? value.slice(1) : value;
  return tags.some((tag) => tag.toLowerCase() === wanted.toLowerCase());
}

/** Does the text of a note carry the wanted value? */
function hasText(file: QueryFile, value: string): boolean {
  // A plain word looks at the text of the note, the way it does in Obsidian:
  // the name of the file is looked at by `file:`, the folder by `path:`.
  return file.text.toLowerCase().includes(value);
}

/** Does the piece of the search hold for the note? */
function matchesFile(node: QueryNode, file: QueryFile): boolean {
  switch (node.kind) {
    case "and":
      return node.children.every((child) => matchesFile(child, file));
    case "or":
      return node.children.some((child) => matchesFile(child, file));
    case "not":
      return !matchesFile(node.child, file);
    case "leaf":
      switch (node.operator) {
        case "tag":
          return hasTag(file.tags, node.value);
        case "path":
          return file.path.toLowerCase().includes(node.value);
        case "file":
          return file.name.toLowerCase().includes(node.value);
        case "text":
          return hasText(file, node.value);
      }
  }
}

/** Does the piece of the search hold for the tag? */
function matchesTag(node: QueryNode, tag: string): boolean {
  switch (node.kind) {
    case "and":
      return node.children.every((child) => matchesTag(child, tag));
    case "or":
      return node.children.some((child) => matchesTag(child, tag));
    case "not":
      return !matchesTag(node.child, tag);
    case "leaf":
      return node.operator === "tag" && hasTag([tag], node.value);
  }
}

/** Does the piece of the search hold for the path? */
function matchesPath(node: QueryNode, path: string): boolean {
  const lower = path.toLowerCase();
  const name = lower.split("/").pop() ?? lower;

  switch (node.kind) {
    case "and":
      return node.children.every((child) => matchesPath(child, path));
    case "or":
      return node.children.some((child) => matchesPath(child, path));
    case "not":
      return !matchesPath(node.child, path);
    case "leaf":
      switch (node.operator) {
        case "path":
          return lower.includes(node.value);
        case "file":
          return name.includes(node.value);
        case "tag":
          return false;
        case "text":
          return false;
      }
  }
}

/**
 * Reads a search.
 *
 * An empty search or a search that holds nothing gives `null`: the graph then
 * shows everything.
 */
export function parseQuery(text: string): ParsedQuery | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return null;

  const tree = new QueryReader(tokens).read();
  if (!tree) return null;

  const words: string[] = [];
  let needsContent = false;
  const walk = (node: QueryNode) => {
    if (node.kind === "leaf") {
      if (node.operator === "text") {
        needsContent = true;
        words.push(node.value);
      }
      return;
    }
    if (node.kind === "not") {
      walk(node.child);
      return;
    }
    node.children.forEach(walk);
  };
  walk(tree);

  return {
    matchFile: (file) => matchesFile(tree, file),
    matchTag: (tag) => matchesTag(tree, tag),
    matchFilepath: (path) => matchesPath(tree, path),
    needsContent,
    words,
  };
}
