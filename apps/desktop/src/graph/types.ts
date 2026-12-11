/**
 * The shapes of the graph.
 *
 * The graph shows the notes of the vault and the links between them. The terms
 * follow Obsidian: a node is a note, a tag, an attachment or a link that
 * points nowhere yet, and the size of a node grows with the number of its
 * links.
 */

/** What a node of the graph stands for. */
export type GraphNodeType =
  /** A note of the vault. */
  | "file"
  /** A file of the vault that is not a note, for example a picture. */
  | "attachment"
  /** A link that points at a note that does not exist yet. */
  | "unresolved"
  /** A tag. */
  | "tag"
  /** The note the local graph was opened for. */
  | "focused";

/** One node of the graph. */
export interface GraphNode {
  /** Name of the node: the path of a file, the name of a tag. */
  id: string;
  /** What the node stands for. */
  type: GraphNodeType;
  /** What the user reads under the node. */
  label: string;
  /** The path of the file, when the node stands for one. */
  path: string | null;
  /** The number of links that touch the node. */
  weight: number;
  /** The color of the group the node belongs to. */
  color: string | null;
}

/** One link between two nodes. */
export interface GraphEdge {
  /** Name of the node the link starts at. */
  source: string;
  /** Name of the node the link ends at. */
  target: string;
}

/** The graph itself. */
export interface GraphData {
  /** The nodes, without repetitions. */
  nodes: GraphNode[];
  /** The links between the nodes. */
  edges: GraphEdge[];
}

/**
 * The radius of a node, in pixels.
 *
 * The size grows with the square root of the number of links, so that a note
 * with many links does not hide its neighbours: a note with one link measures
 * eight pixels, a note with five links sixteen and three quarters. Obsidian
 * keeps the radius between eight and thirty pixels.
 */
export function nodeRadius(weight: number, nodeSizeMultiplier: number): number {
  return (
    nodeSizeMultiplier *
    Math.max(8, Math.min(1 + 7 * Math.sqrt(Math.max(weight, 0)), 30))
  );
}

/** The size of the label of a node, in pixels. */
export function labelSize(radius: number): number {
  return 14 + radius / 4;
}

/**
 * How much a node grows when the graph is zoomed in.
 *
 * Obsidian does not let the nodes shrink as fast as the graph does: the size of
 * a node grows with the square root of the zoom, so that the graph stays
 * readable when it is zoomed out. The circle and the name of the node keep the
 * same relation to the zoom, because both are drawn with this factor.
 */
export function nodeScale(zoom: number): number {
  return 1 / Math.sqrt(Math.max(zoom, 0.0001));
}
