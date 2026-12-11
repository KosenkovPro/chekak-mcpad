/**
 * The graph of the vault.
 *
 * The graph shows the notes and the links between them. It is drawn the way
 * Obsidian draws it: a circle for every note, a line for every link, the size
 * of a circle grows with the number of its links and the panel in the corner
 * holds the same settings.
 *
 * The graph is shown in its own scale, the way Obsidian shows it: the middle
 * of the canvas holds the middle of the graph and the circles grow with the
 * square root of the zoom, so that the graph stays readable when it is small.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";

import { bridge } from "../bridge/index.ts";
import type { VaultFile } from "../bridge/index.ts";
import { buildGraph, buildIndex, buildMatching } from "../graph/build.ts";
import type { GraphIndex } from "../graph/build.ts";
import { buildLocalGraph } from "../graph/local.ts";
import { defaultGraphOptions, loadGraphOptions, saveGraphOptions } from "../graph/options.ts";
import type { GraphOptions } from "../graph/options.ts";
import { physicsOptions, placeNodes, simulate } from "../graph/forces.ts";
import type { SimulationNode } from "../graph/forces.ts";
import { labelSize, nodeRadius, nodeScale } from "../graph/types.ts";
import type { GraphNode } from "../graph/types.ts";
import { GraphControls } from "./GraphControls.tsx";

export interface GraphViewProps {
  /** The files of the vault. */
  files: VaultFile[];
  /** The vault the graph belongs to. */
  vault: string;
  /** Whether the graph shows the whole vault or one note. */
  scope: "global" | "local";
  /** The note the local graph belongs to. */
  localFile?: string | null;
  /** The note that is open in the editor. */
  focusFile?: string | null;
  /** The user opened a note. */
  onOpen(path: string): void;
  /** The user asked to search for a tag. */
  onTag?(tag: string): void;
}

/** What a node of the graph holds. */
interface GraphNodeData extends Record<string, unknown> {
  /** The radius of the circle. */
  radius: number;
  /** What the user reads under the circle. */
  label: string;
  /** The color of the circle. */
  color: string;
  /** How transparent the circle is. */
  opacity: number;
  /** The size of the text. */
  fontSize: number;
  /** How far the text disappears when the graph is zoomed out. */
  textFadeMultiplier: number;
}

/** The color of a node, as the theme and the groups of the user want it. */
function nodeColor(node: GraphNode): { color: string; opacity: number } {
  // The note that is open right now keeps the colour of the note the user
  // stands on, even when it belongs to a group.
  if (node.type === "focused") {
    return { color: "var(--graph-node-focused)", opacity: 1 };
  }
  if (node.color) return { color: node.color, opacity: 1 };

  switch (node.type) {
    case "tag":
      return { color: "var(--graph-node-tag)", opacity: 1 };
    case "attachment":
      return { color: "var(--graph-node-attachment)", opacity: 1 };
    case "unresolved":
      return { color: "var(--graph-node-unresolved)", opacity: 0.5 };
    default:
      return { color: "var(--graph-node)", opacity: 1 };
  }
}

/**
 * The place of the handles of a node.
 *
 * The handles stand in the middle of the circle and are invisible: the line
 * goes from the middle of one circle to the middle of the other, and the
 * circles cover the ends, as they do in Obsidian.
 */
const HANDLE_STYLE = {
  width: 1,
  height: 1,
  minWidth: 1,
  minHeight: 1,
  border: "none",
  background: "transparent",
  left: "50%",
  top: "50%",
  right: "auto",
  bottom: "auto",
  transform: "translate(-50%, -50%)",
};

/**
 * One node of the graph.
 *
 * The circle stands in the place of the node and the name hangs below it.
 * When the graph is zoomed out, the names fade away and the circles keep their
 * size, as they do in Obsidian.
 */
function GraphNodeView({ data }: NodeProps<Node<GraphNodeData>>) {
  const zoom = useStore((state) => state.transform[2]);
  const scale = nodeScale(zoom);
  const alpha = Math.max(
    0,
    Math.min(1, Math.log2(zoom) + 1 - data.textFadeMultiplier),
  );
  const radius = data.radius * scale;

  return (
    <div
      className="graph-node"
      style={{ width: radius * 2, height: radius * 2 }}
    >
      <Handle
        type="source"
        position={Position.Right}
        id="out"
        isConnectable={false}
        style={HANDLE_STYLE}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        isConnectable={false}
        style={HANDLE_STYLE}
      />
      <div
        className="graph-node-dot"
        style={{ background: data.color, opacity: data.opacity }}
      />
      <div
        className="graph-node-label"
        style={{
          fontSize: data.fontSize * scale,
          // The baseline of the name stands 1.25em under the circle: 20px at
          // 16px, 22.25px at 18px. The margin is a quarter of the size of the
          // letters, so that it follows the zoom with them.
          marginTop: "0.25em",
          opacity: alpha * data.opacity,
        }}
      >
        {data.label}
      </div>
    </div>
  );
}

/**
 * Watches the zoom of the canvas.
 *
 * The width of the lines and the transparency of the arrows depend on the
 * zoom, as they do in Obsidian. They are written into the styles of the
 * canvas, so that the graph does not have to be drawn again for every step
 * of the zoom.
 */
function GraphZoom({ onZoom }: { onZoom(zoom: number): void }) {
  const zoom = useStore((state) => state.transform[2]);

  useEffect(() => {
    onZoom(zoom);
  }, [zoom, onZoom]);

  return null;
}

const nodeTypes = { "graph-node": GraphNodeView };

/** The graph of the vault. */
export function GraphView({
  files,
  vault,
  scope,
  localFile = null,
  focusFile = null,
  onOpen,
  onTag,
}: GraphViewProps) {
  const [options, setOptions] = useState<GraphOptions>(() => loadGraphOptions(vault));
  const [index, setIndex] = useState<GraphIndex | null>(null);
  const [busy, setBusy] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [simNodes, setSimNodes] = useState<SimulationNode[]>([]);

  // The note that is open is painted in the colour of the note the user stands
  // on. Obsidian remembers it only when the note is opened while the graph is
  // on the screen, and so does MCPad.
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (focusFile) setFocus(focusFile);
  }, [focusFile]);
  const positions = useRef(new Map<string, SimulationNode>());
  const instance = useRef<ReactFlowInstance<Node<GraphNodeData>, Edge> | null>(null);
  const canvas = useRef<HTMLDivElement | null>(null);
  const shown = useRef<string | null>(null);

  // The vault is read in the background; the graph waits for it.
  useEffect(() => {
    let alive = true;
    setBusy(true);

    void (async () => {
      const built = await buildIndex(files, async (path) => {
        const document = await bridge.readFile(path);
        return document.text;
      });
      if (!alive) return;
      setIndex(built);
      setBusy(false);
    })();

    return () => {
      alive = false;
    };
  }, [files]);

  // The nodes and the links of the graph.
  const data = useMemo(() => {
    if (!index) return { nodes: [] as GraphNode[], edges: [] };

    const matching = buildMatching(
      options,
      index,
      scope === "local" ? localFile : null,
    );
    const whole = buildGraph(index, options, matching, focus);

    if (scope === "local" && localFile) {
      return buildLocalGraph(whole, options.local, localFile);
    }
    return whole;
  }, [index, options, scope, localFile, focus]);

  // The nodes find their places; the old places are kept, the graph only
  // moves a little when a setting changes.
  useEffect(() => {
    if (data.nodes.length === 0) {
      setSimNodes([]);
      return;
    }

    const known = positions.current;
    const simulation: SimulationNode[] = data.nodes.map((node) => {
      const old = known.get(node.id);
      return old
        ? { ...old }
        : { id: node.id, x: 0, y: 0, vx: 0, vy: 0 };
    });

    const fresh = simulation.filter((node) => !known.has(node.id));
    if (fresh.length > 0) placeNodes(fresh, data.edges);
    positions.current = new Map(simulation.map((node) => [node.id, node]));

    const forces = physicsOptions(options.forces);
    let alpha = 1;
    let frame = 0;

    const step = () => {
      alpha = simulate(simulation, data.edges, forces, 2, alpha);
      setSimNodes(simulation.map((node) => ({ ...node })));
      if (alpha > 0.001) {
        frame = window.requestAnimationFrame(step);
      }
    };

    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [data, options.forces]);

  // The graph is shown in the middle of the canvas, in its own scale, the way
  // Obsidian shows it: nothing is made smaller to make it fit.
  const centerGraph = useCallback(() => {
    const flow = instance.current;
    const element = canvas.current;
    if (!flow || !element) return;

    flow.setViewport({
      x: element.clientWidth / 2,
      y: element.clientHeight / 2,
      zoom: 1,
    });
  }, []);

  useEffect(() => {
    if (data.nodes.length === 0) return;

    const key = `${vault}|${scope}|${localFile ?? ""}`;
    if (shown.current === key) return;
    if (!instance.current || !canvas.current) return;

    shown.current = key;
    centerGraph();
  }, [data.nodes, vault, scope, localFile, centerGraph]);

  // When the canvas grows or shrinks, the middle of the graph stays in the
  // middle of the canvas, as it does in Obsidian.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;

    let width = element.clientWidth;
    let height = element.clientHeight;

    const observer = new ResizeObserver(() => {
      const nextWidth = element.clientWidth;
      const nextHeight = element.clientHeight;
      const dx = (nextWidth - width) / 2;
      const dy = (nextHeight - height) / 2;
      width = nextWidth;
      height = nextHeight;

      if (dx === 0 && dy === 0) return;

      const flow = instance.current;
      if (!flow) return;

      const viewport = flow.getViewport();
      flow.setViewport({
        x: viewport.x + dx,
        y: viewport.y + dy,
        zoom: viewport.zoom,
      });
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The nodes of the canvas.
  const flowNodes = useMemo<Node<GraphNodeData>[]>(() => {
    const places = new Map(simNodes.map((node) => [node.id, node]));

    return data.nodes.map((node) => {
      const place = places.get(node.id);
      const radius = nodeRadius(node.weight, options.display.nodeSizeMultiplier);
      const { color, opacity } = nodeColor(node);

      return {
        id: node.id,
        type: "graph-node",
        position: { x: place?.x ?? 0, y: place?.y ?? 0 },
        data: {
          radius,
          label: node.label,
          color,
          opacity,
          fontSize: labelSize(radius),
          textFadeMultiplier: options.display.textFadeMultiplier,
        },
      };
    });
  }, [data, simNodes, options.display]);

  // The links of the canvas.
  const flowEdges = useMemo<Edge[]>(() => {
    const pairs = new Set(
      data.edges.map((edge) => `${edge.source}\u0000${edge.target}`),
    );

    return data.edges.map((edge) => {
      // A link that goes both ways shows its direction only once, as in
      // Obsidian: the arrow belongs to the link that starts later.
      const reverse = pairs.has(`${edge.target}\u0000${edge.source}`);
      const arrow = options.display.showArrow && !(reverse && edge.source < edge.target);

      return {
        id: JSON.stringify([edge.source, edge.target]),
        source: edge.source,
        target: edge.target,
        sourceHandle: "out",
        targetHandle: "in",
        type: "straight",
        markerEnd: arrow
          ? {
              type: MarkerType.ArrowClosed,
              width: 6,
              height: 6,
              color: "var(--graph-arrow)",
            }
          : undefined,
      };
    });
  }, [data, options.display]);

  // The width of the lines and the transparency of the arrows follow the zoom,
  // the way they do in Obsidian.
  const handleZoom = useCallback(
    (zoom: number) => {
      const element = canvas.current;
      if (!element) return;

      element.style.setProperty(
        "--graph-line-width",
        `${options.display.lineSizeMultiplier / zoom}px`,
      );

      const alpha = Math.max(0, Math.min(1, 2 * (zoom - 0.3)));
      const raw = getComputedStyle(element).getPropertyValue("--mcpad-fg").trim();
      const match = /^#([0-9a-f]{6})$/i.exec(raw);

      if (match) {
        const value = parseInt(match[1], 16);
        const r = (value >> 16) & 255;
        const g = (value >> 8) & 255;
        const b = value & 255;
        element.style.setProperty("--graph-arrow", `rgba(${r}, ${g}, ${b}, ${alpha})`);
      } else {
        element.style.setProperty("--graph-arrow", "var(--mcpad-fg)");
      }
    },
    [options.display.lineSizeMultiplier],
  );

  const handleNodeClick = useCallback(
    (_event: unknown, node: Node<GraphNodeData>) => {
      const graphNode = data.nodes.find((item) => item.id === node.id);
      if (!graphNode) return;

      if (graphNode.type === "tag") {
        onTag?.(graphNode.id);
        return;
      }
      if (graphNode.type === "unresolved") return;
      onOpen(graphNode.id);
    },
    [data.nodes, onOpen, onTag],
  );

  // A node that is dragged stays where it was put, until the graph is built
  // anew.
  const handleNodeDrag = useCallback(
    (_event: unknown, node: Node<GraphNodeData>) => {
      const place = positions.current.get(node.id);
      if (!place) return;

      place.x = node.position.x;
      place.y = node.position.y;
      place.vx = 0;
      place.vy = 0;
      place.held = true;
      setSimNodes(Array.from(positions.current.values(), (item) => ({ ...item })));
    },
    [],
  );

  const applyOptions = useCallback(
    (next: GraphOptions) => {
      setOptions(next);
      saveGraphOptions(vault, next);
    },
    [vault],
  );

  return (
    <div className="graph-view" ref={canvas}>
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        onInit={(flow) => {
          instance.current = flow;
          centerGraph();
        }}
        onNodeClick={handleNodeClick}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDrag}
        minZoom={0.02}
        maxZoom={8}
        nodesDraggable
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
      >
        <GraphZoom onZoom={handleZoom} />
      </ReactFlow>

      <GraphControls
        options={options}
        scope={scope}
        open={panelOpen}
        onToggle={() => setPanelOpen((current) => !current)}
        onChange={applyOptions}
        onReset={() => applyOptions(defaultGraphOptions())}
      />

      {busy && <div className="graph-busy">Граф читается…</div>}
    </div>
  );
}
