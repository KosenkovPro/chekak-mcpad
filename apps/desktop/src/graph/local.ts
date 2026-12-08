/**
 * The local graph.
 *
 * The local graph shows the note the user stands on and the notes around it.
 * How far it reaches, which links it follows and whether the neighbours are
 * joined to each other are the settings of the user.
 */

import type { GraphLocalOptions } from "./options.ts";
import type { GraphData, GraphEdge, GraphNode } from "./types.ts";

/** One note of the local graph, with the links that stay inside it. */
interface Member {
  /** The note itself. */
  node: GraphNode;
  /** The links that go to other notes of the local graph. */
  links: Set<string>;
  /** How far the note lies from the middle of the local graph. */
  weight: number;
}

/**
 * Cuts the graph down to the note the user stands on.
 *
 * The steps of the depth are walked one after another: first the note itself,
 * then its neighbours, then the neighbours of the neighbours.
 */
export function buildLocalGraph(
  data: GraphData,
  options: GraphLocalOptions,
  localFile: string,
): GraphData {
  const all = new Map(data.nodes.map((node) => [node.id, node]));
  const start = all.get(localFile);
  if (!start) return { nodes: [], edges: [] };

  const outgoing = new Map<string, string[]>();
  for (const edge of data.edges) {
    const list = outgoing.get(edge.source);
    if (list) list.push(edge.target);
    else outgoing.set(edge.source, [edge.target]);
  }

  const members = new Map<string, Member>();
  // The note the user stands on keeps the kind it has in the vault, the way
  // Obsidian keeps it: it is bigger, but it is not painted in another colour.
  members.set(localFile, { node: { ...start }, links: new Set(), weight: 30 });

  const depth = Math.max(1, Math.floor(options.depth));
  const step = 30 / depth;

  for (let round = 0; round < depth; round += 1) {
    const expanded = new Map<string, Member>();

    for (const [sourceId, source] of all) {
      if (source.type === "tag") continue;
      const targets = outgoing.get(sourceId) ?? [];

      for (const targetId of targets) {
        const member = members.get(sourceId);

        // A link that goes out of a note of the graph brings that note in.
        if (
          options.forelinks &&
          member &&
          !members.has(targetId) &&
          member.node.type !== "tag"
        ) {
          const target = all.get(targetId);
          if (!target) continue;
          if (!expanded.has(targetId)) {
            expanded.set(targetId, { node: target, links: new Set(), weight: 0 });
          }
          member.links.add(targetId);
          continue;
        }

        // A link that comes into a note of the graph brings its source in.
        const target = members.get(targetId);
        if (
          options.backlinks &&
          target &&
          !members.has(sourceId) &&
          target.node.type !== "tag"
        ) {
          if (!expanded.has(sourceId)) {
            expanded.set(sourceId, { node: source, links: new Set(), weight: 0 });
          }
          expanded.get(sourceId)!.links.add(targetId);
        }
      }
    }

    for (const [id, member] of expanded) {
      member.weight = 30 - step * (round + 1);
      members.set(id, member);
    }
  }

  // The links between the neighbours are shown when the user asks for them.
  if (options.interlinks) {
    for (const [id, member] of members) {
      const original = all.get(id);
      if (!original) continue;
      const links = new Set<string>();
      for (const target of outgoing.get(id) ?? []) {
        if (members.has(target)) links.add(target);
      }
      member.links = links;
    }
  }

  const edges: GraphEdge[] = [];
  const nodes: GraphNode[] = [];

  for (const [id, member] of members) {
    nodes.push({ ...member.node, weight: member.weight });
    for (const target of member.links) {
      if (!members.has(target)) continue;
      edges.push({ source: id, target });
    }
  }

  return { nodes, edges };
}
