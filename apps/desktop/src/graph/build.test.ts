import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { VaultFile } from "../bridge/types.ts";
import { buildGraph, buildIndex, buildMatching, resolveTarget, tagsOf } from "./build.ts";
import { defaultGraphOptions } from "./options.ts";

const files: VaultFile[] = [
  { path: "Домашняя страница.md", name: "Домашняя страница.md", kind: "note", size: 10 },
  { path: "Проекты.md", name: "Проекты.md", kind: "note", size: 10 },
  { path: "Идеи.md", name: "Идеи.md", kind: "note", size: 10 },
  { path: "Одинокая.md", name: "Одинокая.md", kind: "note", size: 10 },
  { path: "Картинка.png", name: "Картинка.png", kind: "other", size: 10 },
  { path: "Вложенная/Глубже.md", name: "Глубже.md", kind: "note", size: 10 },
];

const texts: Record<string, string> = {
  "Домашняя страница.md": "---\ntags: [точка входа]\n---\n\n# Домашняя страница\n\nСмотри [[Проекты]], [[Идеи]] и [[Картинка.png]].",
  "Проекты.md": "---\ntags: [проект, работа]\n---\n\n# Проекты\n\nСсылка на [[Домашняя страница]] и [[Нет такой заметки]].",
  "Идеи.md": "# Идеи\n\nТег #идея и ссылка [[Проекты]].",
  "Одинокая.md": "# Одинокая\n\nНикого здесь нет.",
  "Картинка.png": "",
  "Вложенная/Глубже.md": "# Глубже\n\nСсылка на [[Домашняя страница]].",
};

const read = async (path: string): Promise<string> => texts[path] ?? "";

describe("граф хранилища", () => {
  it("читает теги и из свойств, и из текста", () => {
    const tags = tagsOf("---\ntags: [проект, работа]\n---\n\n# Заголовок #идея");
    assert.deepEqual(tags, ["идея", "проект", "работа"]);
  });

  it("находит файл по ссылке", async () => {
    const index = await buildIndex(files, read);
    assert.equal(resolveTarget(index, "Проекты")?.path, "Проекты.md");
    assert.equal(resolveTarget(index, "Глубже")?.path, "Вложенная/Глубже.md");
    assert.equal(resolveTarget(index, "Нет такой заметки"), null);
  });

  it("собирает узлы и связи", async () => {    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    const ids = graph.nodes.map((node) => node.id).sort();
    assert.deepEqual(ids, [
      "Домашняя страница.md",
      "Идеи.md",
      "Нет такой заметки",
      "Одинокая.md",
      "Проекты.md",
      "Вложенная/Глубже.md",
    ].sort());

    assert.ok(graph.edges.some((edge) => edge.source === "Домашняя страница.md" && edge.target === "Проекты.md"));
    assert.ok(graph.edges.some((edge) => edge.source === "Проекты.md" && edge.target === "Нет такой заметки"));
  });

  it("не показывает вложения, пока их не просят", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    assert.equal(graph.nodes.some((node) => node.id === "Картинка.png"), false);
  });

  it("прячет ссылки на несуществующие заметки, когда их не просят", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    options.filter.hideUnresolved = true;
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    assert.equal(graph.nodes.some((node) => node.type === "unresolved"), false);
  });

  it("прячет заметки без связей, когда их не просят", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    options.filter.showOrphans = false;
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    assert.equal(graph.nodes.some((node) => node.id === "Одинокая.md"), false);
    assert.equal(graph.nodes.some((node) => node.id === "Идеи.md"), true);
  });

  it("показывает теги узлами, когда их просят", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    options.filter.showTags = true;
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    const tag = graph.nodes.find((node) => node.type === "tag");
    assert.ok(tag);
    assert.equal(tag.label.startsWith("#"), true);
  });

  it("считает вес узла по числу его связей", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    const home = graph.nodes.find((node) => node.id === "Домашняя страница.md");
    assert.ok(home);
    // исходящие: Проекты, Идеи; входящие: Проекты, Глубже
    assert.equal(home.weight, 4);
  });

  it("красит узлы по группам", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    options.groups = [{ query: "tag:#работа", color: "#ff0000" }];
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    const projects = graph.nodes.find((node) => node.id === "Проекты.md");
    assert.ok(projects);
    assert.equal(projects.color, "#ff0000");
  });

  it("красит открытую заметку в цвет активной", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching, "Проекты.md");

    const projects = graph.nodes.find((node) => node.id === "Проекты.md");
    assert.ok(projects);
    assert.equal(projects.type, "focused");
  });

  it("прячет заметки, что не подошли под поиск", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    options.filter.search = "tag:#работа";
    const matching = buildMatching(options, index, null);
    const graph = buildGraph(index, options, matching);

    const ids = graph.nodes.map((node) => node.id);
    assert.equal(ids.includes("Проекты.md"), true);
    assert.equal(ids.includes("Идеи.md"), false);
  });

  it("оставляет заметку, на которой стоит локальный граф", async () => {
    const index = await buildIndex(files, read);
    const options = defaultGraphOptions();
    options.filter.search = "tag:#работа";
    const matching = buildMatching(options, index, "Идеи.md");
    const graph = buildGraph(index, options, matching);

    assert.equal(graph.nodes.some((node) => node.id === "Идеи.md"), true);
  });
});
