/**
 * The settings of the graph.
 *
 * The names, the ranges and the defaults follow Obsidian, so that a user who
 * moves from one program to the other finds the same knobs in the same places.
 * The values are kept per vault, next to the layout of the working space.
 */

/** What the graph filters show. */
export interface GraphFilterOptions {
  /** The search that hides the notes that do not match it. */
  search: string;
  /** Show the tags of the vault as nodes. */
  showTags: boolean;
  /** Show the files that are not notes as nodes. */
  showAttachments: boolean;
  /** Hide the links that point at notes that do not exist yet. */
  hideUnresolved: boolean;
  /** Show the notes that have no links at all. */
  showOrphans: boolean;
}

/** What the local graph shows. */
export interface GraphLocalOptions {
  /** How many steps away from the note the graph reaches. */
  depth: number;
  /** Show the links that go out of the note. */
  forelinks: boolean;
  /** Show the links that come into the note. */
  backlinks: boolean;
  /** Show the links between the neighbours of the note. */
  interlinks: boolean;
}

/** How the graph is drawn. */
export interface GraphDisplayOptions {
  /** Show the direction of the links. */
  showArrow: boolean;
  /** How far the text disappears when the graph is zoomed out. */
  textFadeMultiplier: number;
  /** How large the nodes are. */
  nodeSizeMultiplier: number;
  /** How thick the lines are. */
  lineSizeMultiplier: number;
}

/** How the nodes are placed. */
export interface GraphForceOptions {
  /** How hard the nodes are pulled to the middle. */
  centerStrength: number;
  /** How hard the nodes push each other away. */
  repelStrength: number;
  /** How hard the linked nodes are pulled together. */
  linkStrength: number;
  /** How far apart linked nodes stay. */
  linkDistance: number;
}

/** One group of the grouping: a search and a color. */
export interface GraphGroup {
  /** The search that picks the notes of the group. */
  query: string;
  /** The color of the nodes of the group. */
  color: string;
}

/** All the settings of the graph. */
export interface GraphOptions {
  /** What the filters show. */
  filter: GraphFilterOptions;
  /** What the local graph shows. */
  local: GraphLocalOptions;
  /** How the graph is drawn. */
  display: GraphDisplayOptions;
  /** How the nodes are placed. */
  forces: GraphForceOptions;
  /** The groups of the grouping. */
  groups: GraphGroup[];
}

/**
 * The curve that turns a slider into a force.
 *
 * Obsidian spreads the weak forces over the whole slider, so that the first
 * steps are felt. The curve is the same there and here.
 */
export function sliderToForce(value: number, base = 0.01): number {
  return (Math.pow(base, 1 - value) - base) / (1 - base);
}

/** The curve that turns a force back into a slider. */
export function forceToSlider(force: number, base = 0.01): number {
  return 1 - Math.log(force * (1 - base) + base) / Math.log(base);
}

/** The strength the slider of the middle shows when the graph is opened. */
export const DEFAULT_CENTER_STRENGTH = forceToSlider(0.1);

/** The settings Obsidian starts with. */
export const DEFAULT_GRAPH_OPTIONS: GraphOptions = {
  filter: {
    search: "",
    showTags: false,
    showAttachments: false,
    hideUnresolved: false,
    showOrphans: true,
  },
  local: {
    depth: 1,
    forelinks: true,
    backlinks: true,
    interlinks: false,
  },
  display: {
    showArrow: false,
    textFadeMultiplier: 0,
    nodeSizeMultiplier: 1,
    lineSizeMultiplier: 1,
  },
  forces: {
    centerStrength: DEFAULT_CENTER_STRENGTH,
    repelStrength: 10,
    linkStrength: 1,
    linkDistance: 250,
  },
  groups: [],
};

/** A deep copy of the default settings. */
export function defaultGraphOptions(): GraphOptions {
  return {
    filter: { ...DEFAULT_GRAPH_OPTIONS.filter },
    local: { ...DEFAULT_GRAPH_OPTIONS.local },
    display: { ...DEFAULT_GRAPH_OPTIONS.display },
    forces: { ...DEFAULT_GRAPH_OPTIONS.forces },
    groups: [],
  };
}

/** The key the settings of a vault are kept under. */
export function graphOptionsKey(vault: string): string {
  return `mcpad.graph:${vault}`;
}

/**
 * Reads the settings of a vault.
 *
 * A vault that was never opened has the default settings; settings that were
 * written by an older version keep the parts they know and take the rest from
 * the defaults.
 */
export function loadGraphOptions(vault: string): GraphOptions {
  const fallback = defaultGraphOptions();
  if (!vault) return fallback;

  try {
    const raw = window.localStorage.getItem(graphOptionsKey(vault));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<GraphOptions>;
    return {
      filter: { ...fallback.filter, ...(parsed.filter ?? {}) },
      local: { ...fallback.local, ...(parsed.local ?? {}) },
      display: { ...fallback.display, ...(parsed.display ?? {}) },
      forces: { ...fallback.forces, ...(parsed.forces ?? {}) },
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
    };
  } catch {
    return fallback;
  }
}

/** Keeps the settings of a vault for the next run. */
export function saveGraphOptions(vault: string, options: GraphOptions): void {
  if (!vault) return;
  try {
    window.localStorage.setItem(graphOptionsKey(vault), JSON.stringify(options));
  } catch {
    // A machine that forbids the storage still works, it just forgets the settings.
  }
}
