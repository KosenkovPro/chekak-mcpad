/**
 * Icon registry.
 *
 * Icons are addressed by name (`icon.file-plus`) and rendered with
 * `currentColor`, so an icon always follows the semantic colour tokens. A
 * theme may replace any icon with its own SVG file; the path is resolved from
 * the `icons` map of the theme document.
 *
 * The built-in set is hand written geometry on a 24x24 grid, stroke based and
 * free of third party assets.
 */

import type { ThemeDocument } from "./types.ts";

export interface IconDefinition {
  /** Name of the icon set, e.g. `mcpad`. */
  readonly set: string;
  /** Inner markup of the SVG element, without the `<svg>` wrapper. */
  readonly markup: string;
}

export interface ResolvedIcon {
  /** Name of the icon. */
  readonly name: string;
  /** Inner markup of the SVG element. */
  readonly markup: string;
  /** Size, taken from the icon size tokens of the theme. */
  readonly size: string;
  /** Stroke width, taken from the icon stroke width tokens of the theme. */
  readonly strokeWidth: number;
  /** Whether the icon comes from the theme instead of the built-in set. */
  readonly custom: boolean;
}

const ICON_SIZE_DEFAULT = "18px";
const ICON_STROKE_DEFAULT = 1.5;

/** The built-in icon set. */
export const BUILTIN_ICONS: Record<string, IconDefinition> = {
  file: {
    set: "mcpad",
    markup: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  },
  "file-plus": {
    set: "mcpad",
    markup:
      '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M12 11v6M9 14h6"/>',
  },
  folder: {
    set: "mcpad",
    markup: '<path d="M0.75 4.5h6.75l2.25 2.25h13.5v15H0.75z"/>',
  },
  "folder-plus": {
    set: "mcpad",
    markup: '<path d="M3 6h6l2 2h10v11H3z"/><path d="M12 11v5M9.5 13.5h5"/>',
  },
  database: {
    set: "mcpad",
    markup:
      '<path d="M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3z"/><path d="M5 6c0 1.7 3.1 3 7 3s7-1.3 7-3"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  },
  "line-numbers": {
    set: "mcpad",
    markup:
      '<path d="M4 6h2M4 12h2M4 18h2"/><path d="M10 6h10M10 12h10M10 18h10"/>',
  },
  search: {
    set: "mcpad",
    markup: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="M16 16l5 5"/>',
  },
  settings: {
    set: "mcpad",
    markup:
      '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  },
  mic: {
    set: "mcpad",
    markup:
      '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  },
  canvas: {
    set: "mcpad",
    markup:
      '<rect x="4" y="5" width="16" height="14" rx="2"/><rect x="7" y="8" width="5" height="4" rx="1"/><rect x="14" y="13" width="3" height="3" rx="1"/>',
  },
  note: {
    set: "mcpad",
    markup: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  },
  "chevron-right": {
    set: "mcpad",
    markup: '<path d="M8 4.5l9 7.5-9 7.5"/>',
  },
  "chevron-down": {
    set: "mcpad",
    markup: '<path d="M6 9l6 6 6-6"/>',
  },
  check: {
    set: "mcpad",
    markup: '<path d="M5 13l4 4 10-10"/>',
  },
  close: {
    set: "mcpad",
    markup: '<path d="M6 6l12 12M18 6L6 18"/>',
  },
  lock: {
    set: "mcpad",
    markup: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  },
  cloud: {
    set: "mcpad",
    markup: '<path d="M7 18a4 4 0 0 1 .6-7.96A6 6 0 0 1 19.4 11 3.5 3.5 0 0 1 18.5 18z"/>',
  },
  sync: {
    set: "mcpad",
    markup:
      '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 16"/><path d="M20 4v4h-4M4 20v-4h4"/>',
  },
  trash: {
    set: "mcpad",
    markup:
      '<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  },
  edit: {
    set: "mcpad",
    markup: '<path d="M4 20h4L18 10l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  },
  plus: {
    set: "mcpad",
    markup: '<path d="M12 5v14M5 12h14"/>',
  },
  copy: {
    set: "mcpad",
    markup:
      '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  },
  robot: {
    set: "mcpad",
    markup:
      '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V5M9 13h.01M15 13h.01M9 16h6M12 3v2"/>',
  },
  bookmark: {
    set: "mcpad",
    markup: '<path d="M3.75 2.25h16.5v19.5l-8.25-5.25-8.25 5.25z"/>',
  },
  tag: {
    set: "mcpad",
    markup: '<path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8.5" cy="8.5" r="1.2"/>',
  },
  pin: {
    set: "mcpad",
    markup: '<path d="M9 3h6l-1 6 3 3H7l3-3z"/><path d="M12 12v9"/>',
  },
  "pin-outline": {
    set: "mcpad",
    markup: '<path d="M9 3h6l-1 6 3 3H7l3-3z"/><path d="M12 12v9"/>',
  },
  "split-columns": {
    set: "mcpad",
    markup: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16"/>',
  },
  "split-rows": {
    set: "mcpad",
    markup: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 12h18"/>',
  },
  back: {
    set: "mcpad",
    markup:
      '<path d="M19 12H6" stroke-width="2"/><path d="M12.75 5.5L6 12l6.75 6.5" stroke-width="2"/>',
  },
  forward: {
    set: "mcpad",
    markup:
      '<path d="M5 12h13" stroke-width="2"/><path d="M11.25 5.5L18 12l-6.75 6.5" stroke-width="2"/>',
  },
  backlink: {
    set: "mcpad",
    markup: '<path d="M7 7l5 5-5 5"/><path d="M12 12h5"/><path d="M12 12v7"/>',
  },
  outgoing: {
    set: "mcpad",
    markup: '<path d="M17 7l-5 5 5 5"/><path d="M12 12H7"/><path d="M12 12V5"/>',
  },
  outline: {
    set: "mcpad",
    markup: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  },
  "chevron-left": {
    set: "mcpad",
    markup: '<path d="M16 4.5l-9 7.5 9 7.5"/>',
  },
  "panel-left": {
    set: "mcpad",
    // An outline of 15.9 x 14.5px with an outer radius of 3.3px, and a filled
    // bar 3.75 x 9.1px, 1.4px from its edge.
    markup:
      '<rect x="0.975" y="2.1" width="21.9" height="19.8" rx="3.975" stroke-width="1.95"/><rect x="4.05" y="5.175" width="5.625" height="13.65" rx="1.5" fill="currentColor" stroke="none"/>',
  },
  "panel-right": {
    set: "mcpad",
    // The same outline and a partition 1.3px wide, 1.4px from its right edge.
    markup:
      '<rect x="0.975" y="2.1" width="21.9" height="19.8" rx="3.975" stroke-width="1.95"/><rect x="18" y="5.1" width="1.95" height="13.8" fill="currentColor" stroke="none"/>',
  },
  minimize: {
    set: "mcpad",
    markup: '<path d="M5.25 12.75h13.5"/>',
  },
  maximize: {
    set: "mcpad",
    markup: '<rect x="5.25" y="5.25" width="13.5" height="13.5"/>',
  },
  "window-restore": {
    set: "mcpad",
    markup: '<rect x="3.75" y="3.75" width="10.5" height="10.5"/><path d="M9.75 9.75V3.75h10.5v10.5h-6"/>',
  },
  "close-window": {
    set: "mcpad",
    markup: '<path d="M5.25 5.25l13.5 13.5M18.75 5.25L5.25 18.75"/>',
  },
  "sidebar-hide": {
    set: "mcpad",
    markup: '<path d="M7.275 4.275l9.45 7.725-9.45 7.725" stroke-width="2.35"/>',
  },
  "vault-chevron": {
    set: "mcpad",
    markup: '<path d="M16.725 4.275l-9.45 7.725 9.45 7.725" stroke-width="2.35"/>',
  },
  dots: {
    set: "mcpad",
    markup: '<path d="M12 5.25h.01M12 12h.01M12 18.75h.01" stroke-width="4.2"/>',
  },
  book: {
    set: "mcpad",
    markup:
      '<path d="M0.75 2.25h6.75a4.5 4.5 0 0 1 4.5 4.5a4.5 4.5 0 0 1 4.5-4.5h6.75v15h-6.75a4.5 4.5 0 0 0-4.5 4.5a4.5 4.5 0 0 0-4.5-4.5H0.75z"/><path d="M12 6.75v15"/>',
  },
  "new-note": {
    set: "mcpad",
    markup: '<rect x="1.5" y="1.5" width="21" height="21" rx="4"/><path d="M12 7.5v9M7.5 12h9"/>',
  },
  "expand-all": {
    set: "mcpad",
    markup: '<path d="M6 13l6-6 6 6"/><path d="M6 19l6-6 6 6"/>',
  },
  "collapse-all": {
    set: "mcpad",
    markup: '<path d="M6 5l6 6 6-6"/><path d="M6 11l6 6 6-6"/>',
  },
  history: {
    set: "mcpad",
    markup:
      '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 8v5l3 2"/>',
  },
  restore: {
    set: "mcpad",
    markup: '<path d="M20 12a8 8 0 1 0-2.3 5.7"/><path d="M20 4v5h-5"/>',
  },
  "file-search": {
    set: "mcpad",
    markup:
      '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><circle cx="11.5" cy="13.5" r="2.5"/><path d="M13.5 15.5L16 18"/>',
  },
  code: {
    set: "mcpad",
    markup: '<path d="M7 8l-4 4l4 4"/><path d="M17 8l4 4l-4 4"/><path d="M14 4l-4 16"/>',
  },
  "code-wide": {
    set: "mcpad",
    // The same glyph, drawn over a frame of 16 x 14px.
    markup:
      '<path d="M5.75 7.125L0.75 12l5 4.875"/><path d="M18.25 7.125L23.25 12l-5 4.875"/><path d="M14.5 2.25l-5 19.5"/>',
  },
  eye: {
    set: "mcpad",
    markup:
      '<path d="M10 5c5 0 9 4.5 10 7c-1 2.5-5 7-10 7s-9-4.5-10-7c1-2.5 5-7 10-7z"/><circle cx="10" cy="12" r="2.5"/>',
  },
  graph: {
    set: "mcpad",
    markup:
      '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1 -9 9"/>',
  },
};

/**
 * Removes dangerous parts from an SVG fragment.
 *
 * This is a defensive first layer for user supplied icons, not a complete
 * sanitizer. When the frontend gets its dependency tree, this should be
 * replaced by a dedicated sanitizer such as DOMPurify.
 */
export function sanitizeSvg(markup: string): string {
  return markup
    .replace(/<\s*script[\s\S]*?<\s*\/\s*script\s*>/gi, "")
    .replace(/<\s*script[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
}

/** Whether an icon name is provided by the built-in set. */
export function hasBuiltinIcon(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUILTIN_ICONS, name);
}

/**
 * Resolves an icon for a theme.
 *
 * A theme may override an icon with the path of an SVG file. The file is
 * loaded by the caller and passed in through `customMarkup`.
 */
export function resolveIcon(
  theme: ThemeDocument,
  name: string,
  customMarkup?: string,
): ResolvedIcon | undefined {
  const size = theme.tokens.icon.size.md ?? ICON_SIZE_DEFAULT;
  const strokeWidth = theme.tokens.icon.strokeWidth.normal ?? ICON_STROKE_DEFAULT;

  if (customMarkup) {
    return {
      name,
      markup: sanitizeSvg(customMarkup),
      size,
      strokeWidth,
      custom: true,
    };
  }

  const builtin = BUILTIN_ICONS[name];
  if (!builtin) {
    return undefined;
  }

  return {
    name,
    markup: builtin.markup,
    size,
    strokeWidth,
    custom: false,
  };
}

/**
 * The path of a user supplied icon for this theme, if there is one.
 */
export function customIconPath(theme: ThemeDocument, name: string): string | undefined {
  return theme.icons?.[name];
}

/** All names of the built-in icon set. */
export function builtinIconNames(): string[] {
  return Object.keys(BUILTIN_ICONS).sort();
}
