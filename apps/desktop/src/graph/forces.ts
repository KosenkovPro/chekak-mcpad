/**
 * The forces that place the nodes of the graph.
 *
 * The forces are the ones of Obsidian: the nodes are pulled to the middle,
 * pushed away from each other and pulled together by the links that join them.
 * The strength of the sliders is turned into the strength of the forces by the
 * same curve, so that the graph of both programs looks alike.
 */

import { sliderToForce } from "./options.ts";

/** One node of the simulation. */
export interface SimulationNode {
  /** Name of the node. */
  id: string;
  /** The place of the node. */
  x: number;
  y: number;
  /** The speed of the node. */
  vx: number;
  vy: number;
  /** The node was moved by hand and stays where it was put. */
  held?: boolean;
}

/** One link of the simulation. */
export interface SimulationEdge {
  /** Name of the node the link starts at. */
  source: string;
  /** Name of the node the link ends at. */
  target: string;
}

/** The strengths of the forces, as the physics knows them. */
export interface SimulationOptions {
  /** How hard the nodes are pulled to the middle. */
  centerStrength: number;
  /** How hard the nodes push each other away. */
  repelStrength: number;
  /** How hard the linked nodes are pulled together. */
  linkStrength: number;
  /** How far apart linked nodes stay. */
  linkDistance: number;
}

/** The number of steps the simulation runs before it comes to rest. */
export const ALPHA_DECAY = 1 - Math.pow(0.001, 1 / 300);

/** The speed the nodes lose at every step. */
export const VELOCITY_DECAY = 0.6;

/** The distance under which two nodes push each other the hardest. */
const DISTANCE_MIN = 30;

/** How much of the neighbours of a node are looked at as one bunch. */
const THETA = 0.81;

/** The radius two nodes keep from each other. */
const COLLIDE_RADIUS = 60;

/** How hard two nodes keep their distance. */
const COLLIDE_STRENGTH = 0.5;

/**
 * Turns the values of the sliders into the strengths of the forces.
 *
 * The strength of the middle is small and lives on a curve, the strength of
 * the links as well; the strength of the repulsion grows with the cube of the
 * slider, as in Obsidian.
 */
export function physicsOptions(options: {
  centerStrength: number;
  repelStrength: number;
  linkStrength: number;
  linkDistance: number;
}): SimulationOptions {
  return {
    centerStrength: sliderToForce(options.centerStrength),
    repelStrength: options.repelStrength ** 3,
    linkStrength: sliderToForce(options.linkStrength),
    linkDistance: options.linkDistance,
  };
}

/** One bunch of nodes in the tree of the simulation. */
interface Bunch {
  /** The points of the bunch, when the bunch holds one point. */
  points: SimulationNode[];
  /** The children of the bunch. */
  children: Bunch[] | null;
  /** The place of the middle of the bunch. */
  cx: number;
  cy: number;
  /** The width and the height of the bunch. */
  size: number;
  /** The number of charges in the bunch. */
  count: number;
}

/** A bunch of nodes without children and without points. */
function emptyBunch(cx: number, cy: number, size: number): Bunch {
  return { points: [], children: null, cx, cy, size, count: 0 };
}

/**
 * Puts the nodes into a tree of bunches.
 *
 * The tree lets the simulation add up the force of many nodes at once, the way
 * the physics of Obsidian does it.
 */
function buildBunches(nodes: SimulationNode[]): Bunch | null {
  if (nodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    if (node.x < minX) minX = node.x;
    if (node.y < minY) minY = node.y;
    if (node.x > maxX) maxX = node.x;
    if (node.y > maxY) maxY = node.y;
  }

  const root = emptyBunch((minX + maxX) / 2, (minY + maxY) / 2, Math.max(maxX - minX, maxY - minY) || 1);
  fill(root, nodes, 0);
  count(root);
  return root;
}

/** Puts the points into the bunches of the tree. */
function fill(bunch: Bunch, nodes: SimulationNode[], depth: number): void {
  if (depth > 24 || nodes.length === 1) {
    bunch.points = nodes;
    return;
  }

  const half = bunch.size / 2;
  const groups: SimulationNode[][] = [[], [], [], []];
  for (const node of nodes) {
    const right = node.x >= bunch.cx ? 1 : 0;
    const down = node.y >= bunch.cy ? 1 : 0;
    groups[down * 2 + right].push(node);
  }

  const children: Bunch[] = [];
  const corners = [
    [bunch.cx - half, bunch.cy - half],
    [bunch.cx, bunch.cy - half],
    [bunch.cx - half, bunch.cy],
    [bunch.cx, bunch.cy],
  ];

  for (let i = 0; i < 4; i += 1) {
    if (groups[i].length === 0) continue;
    const child = emptyBunch(corners[i][0], corners[i][1], half);
    fill(child, groups[i], depth + 1);
    children.push(child);
  }

  if (children.length === 0) {
    bunch.points = nodes;
    return;
  }

  if (children.length === 1 && children[0].points.length === nodes.length) {
    // Every point lies in the same quarter, the tree would not get smaller.
    bunch.points = nodes;
    return;
  }

  bunch.children = children;
}

/** Adds up the charges of the bunches. */
function count(bunch: Bunch): number {
  if (!bunch.children) {
    let cx = 0;
    let cy = 0;
    for (const point of bunch.points) {
      cx += point.x;
      cy += point.y;
    }
    if (bunch.points.length > 0) {
      bunch.cx = cx / bunch.points.length;
      bunch.cy = cy / bunch.points.length;
    }
    bunch.count = bunch.points.length;
    return bunch.count;
  }

  let sum = 0;
  let cx = 0;
  let cy = 0;
  for (const child of bunch.children) {
    const n = count(child);
    sum += n;
    cx += child.cx * n;
    cy += child.cy * n;
  }
  bunch.count = sum;
  if (sum > 0) {
    bunch.cx = cx / sum;
    bunch.cy = cy / sum;
  }
  return sum;
}

/**
 * Pushes the nodes away from each other.
 *
 * The strength of the push grows with the number of the nodes of the bunch,
 * and the bunches that lie far away are treated as one point.
 */
function applyRepulsion(
  bunch: Bunch,
  node: SimulationNode,
  strength: number,
  alpha: number,
): void {
  if (!bunch.children) {
    for (const other of bunch.points) {
      if (other === node) continue;
      let dx = node.x - other.x;
      let dy = node.y - other.y;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d < DISTANCE_MIN) d = DISTANCE_MIN;
      const w = (strength * alpha) / (d * d);
      node.vx += dx * w;
      node.vy += dy * w;
    }
    return;
  }

  const dx = node.x - bunch.cx;
  const dy = node.y - bunch.cy;
  const l = dx * dx + dy * dy;
  const w = bunch.size;

  if ((w * w) / (THETA * THETA) < l) {
    const distance = Math.sqrt(l) || 1;
    const force = (strength * bunch.count * alpha) / (distance * distance);
    node.vx += dx * force;
    node.vy += dy * force;
    return;
  }

  for (const child of bunch.children) applyRepulsion(child, node, strength, alpha);
}

/** Keeps the nodes at their distance from each other. */
function applyCollision(nodes: SimulationNode[], alpha: number): void {
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      let dx = b.x + b.vx - (a.x + a.vx);
      let dy = b.y + b.vy - (a.y + a.vy);
      const l = Math.sqrt(dx * dx + dy * dy);
      if (l >= COLLIDE_RADIUS) continue;

      if (l === 0) {
        dx = 1e-6 * (Math.random() - 0.5);
        dy = 1e-6 * (Math.random() - 0.5);
      }
      const l2 = Math.max(l, 1e-6);
      const r = Math.min(1, ((COLLIDE_RADIUS - l2) / l2) * COLLIDE_STRENGTH) * alpha;

      if (!a.held) {
        a.vx -= dx * r;
        a.vy -= dy * r;
      }
      if (!b.held) {
        b.vx += dx * r;
        b.vy += dy * r;
      }
    }
  }
}

/**
 * Runs the simulation.
 *
 * The steps are counted from the given alpha on; the alpha fades away, so the
 * graph comes to rest.
 */
export function simulate(
  nodes: SimulationNode[],
  edges: SimulationEdge[],
  options: SimulationOptions,
  steps: number,
  alpha = 1,
): number {
  if (nodes.length === 0) return alpha;

  const byId = new Map(nodes.map((node) => [node.id, node]));

  // The number of links of every node, as the force of the links needs it.
  const degree = new Map<string, number>();
  const links: { source: SimulationNode; target: SimulationNode }[] = [];
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) continue;
    links.push({ source, target });
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  for (let step = 0; step < steps; step += 1) {
    // The nodes are pulled to the middle.
    for (const node of nodes) {
      if (node.held) continue;
      node.vx += -node.x * options.centerStrength * alpha;
      node.vy += -node.y * options.centerStrength * alpha;
    }

    // The linked nodes are pulled together.
    for (const { source, target } of links) {
      const sourceDegree = degree.get(source.id) ?? 1;
      const targetDegree = degree.get(target.id) ?? 1;
      const strength =
        options.linkStrength / Math.min(sourceDegree, targetDegree);

      let dx = target.x + target.vx - (source.x + source.vx);
      let dy = target.y + target.vy - (source.y + source.vy);
      let l = Math.sqrt(dx * dx + dy * dy);
      if (l === 0) {
        dx = 1e-6 * (Math.random() - 0.5);
        dy = 1e-6 * (Math.random() - 0.5);
        l = Math.sqrt(dx * dx + dy * dy);
      }

      const bias = sourceDegree / (sourceDegree + targetDegree);
      const shift = ((l - options.linkDistance) / l) * alpha * strength;

      if (!target.held) {
        target.vx -= dx * shift * bias;
        target.vy -= dy * shift * bias;
      }
      if (!source.held) {
        source.vx += dx * shift * (1 - bias);
        source.vy += dy * shift * (1 - bias);
      }
    }

    // The nodes push each other away.
    const bunches = buildBunches(nodes);
    if (bunches) {
      for (const node of nodes) {
        if (node.held) continue;
        applyRepulsion(bunches, node, options.repelStrength, alpha);
      }
    }

    // The nodes keep their distance from each other.
    applyCollision(nodes, alpha);

    // The nodes move and lose a part of their speed.
    for (const node of nodes) {
      if (node.held) {
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.x += (node.vx *= VELOCITY_DECAY);
      node.y += (node.vy *= VELOCITY_DECAY);
    }

    alpha += (0 - alpha) * ALPHA_DECAY;
    if (alpha < 0.001) break;
  }

  return alpha;
}

/**
 * Puts the nodes that are new on their place.
 *
 * A node that has neighbours sits near them, a node without neighbours sits
 * on a ring around the middle.
 */
export function placeNodes(
  nodes: SimulationNode[],
  edges: SimulationEdge[],
  random: () => number = Math.random,
): void {
  const count = nodes.length;
  if (count === 0) return;

  const area = 60 * count * 60;
  const margin = COLLIDE_RADIUS;
  const ring = Math.sqrt(area / Math.PI + margin * margin) - margin;
  const spread = Math.sqrt(area);

  const neighbours = new Map<string, string[]>();
  for (const edge of edges) {
    const from = neighbours.get(edge.source);
    if (from) from.push(edge.target);
    else neighbours.set(edge.source, [edge.target]);
    const to = neighbours.get(edge.target);
    if (to) to.push(edge.source);
    else neighbours.set(edge.target, [edge.source]);
  }

  // The places the nodes had before the move are the ones the neighbours are
  // looked up in; otherwise the nodes would chase each other.
  const before = new Map(nodes.map((node) => [node.id, { x: node.x, y: node.y }]));

  for (const node of nodes) {
    const around = neighbours.get(node.id) ?? [];
    let sumX = 0;
    let sumY = 0;
    let seen = 0;
    for (const id of around) {
      const other = before.get(id);
      if (!other) continue;
      sumX += other.x;
      sumY += other.y;
      seen += 1;
    }

    if (seen > 0) {
      node.x = sumX / seen + (random() - 0.5) * spread;
      node.y = sumY / seen + (random() - 0.5) * spread;
      continue;
    }

    const angle = 2 * Math.PI * random();
    const radius = margin + Math.sqrt(random()) * ring;
    node.x = radius * Math.cos(angle);
    node.y = radius * Math.sin(angle);
  }
}
