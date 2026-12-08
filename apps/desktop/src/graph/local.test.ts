import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildLocalGraph } from "./local.ts";
import { defaultGraphOptions } from "./options.ts";
import type { GraphData, GraphNode } from "./types.ts";

function graph(): GraphData {
  const nodes: GraphNode[] = [
    { id: "Дом.md", type: "file", label: "Дом", path: "Дом.md", weight: 0, color: null },
    { id: "Проекты.md", type: "file", label: "Проекты", path: "Проекты.md", weight: 0, color: null },
    { id: "Идеи.md", type: "file", label: "Идеи", path: "Идеи.md", weight: 0, color: null },
    { id: "Далёкая.md", type: "file", label: "Далёкая", path: "Далёкая.md", weight: 0, color: null },
    { id: "#тег", type: "tag", label: "#тег", path: null, weight: 0, color: null },
  ];

  const edges = [
    { source: "Дом.md", target: "Проекты.md" },
    { source: "Проекты.md", target: "Идеи.md" },
    { source: "Идеи.md", target: "Далёкая.md" },
    { source: "#тег", target: "Дом.md" },
  ];

  return { nodes, edges };
}

describe("локальный граф", () => {
  it("берёт заметку и её соседей", () => {
    const options = defaultGraphOptions().local;
    const local = buildLocalGraph(graph(), options, "Дом.md");
    const ids = local.nodes.map((node) => node.id).sort();

    assert.deepEqual(ids, ["Дом.md", "Проекты.md"]);
    // The note the user stands on keeps its kind, as it does in Obsidian: it
    // is bigger, but it is not painted in another colour.
    assert.equal(local.nodes.find((node) => node.id === "Дом.md")?.type, "file");
  });

  it("не берёт теги", () => {
    const options = defaultGraphOptions().local;
    const local = buildLocalGraph(graph(), options, "Дом.md");

    assert.equal(local.nodes.some((node) => node.type === "tag"), false);
  });

  it("доходит дальше, когда глубина больше", () => {
    const options = { ...defaultGraphOptions().local, depth: 2 };
    const local = buildLocalGraph(graph(), options, "Дом.md");
    const ids = local.nodes.map((node) => node.id).sort();

    assert.deepEqual(ids, ["Дом.md", "Идеи.md", "Проекты.md"]);
  });

  it("берёт связи, что приходят в заметку", () => {
    const options = { ...defaultGraphOptions().local, forelinks: false, backlinks: true };
    const local = buildLocalGraph(graph(), options, "Проекты.md");
    const ids = local.nodes.map((node) => node.id).sort();

    assert.deepEqual(ids, ["Дом.md", "Проекты.md"]);
  });

  it("показывает связи между соседями, когда их просят", () => {
    const options = { ...defaultGraphOptions().local, interlinks: true, forelinks: true };
    const local = buildLocalGraph(graph(), options, "Проекты.md");
    const ids = local.nodes.map((node) => node.id).sort();

    assert.deepEqual(ids, ["Дом.md", "Идеи.md", "Проекты.md"]);
    assert.ok(
      local.edges.some(
        (edge) => edge.source === "Дом.md" && edge.target === "Проекты.md",
      ),
    );
  });

  it("весит узлы по расстоянию до середины", () => {
    const options = defaultGraphOptions().local;
    const local = buildLocalGraph(graph(), options, "Дом.md");
    const home = local.nodes.find((node) => node.id === "Дом.md");
    const projects = local.nodes.find((node) => node.id === "Проекты.md");

    assert.ok(home && projects);
    assert.equal(home.weight, 30);
    assert.ok(projects.weight < home.weight);
  });

  it("пуст, когда заметки нет", () => {
    const local = buildLocalGraph(graph(), defaultGraphOptions().local, "Нет.md");
    assert.deepEqual(local.nodes, []);
  });
});
