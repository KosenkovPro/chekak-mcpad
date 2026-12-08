import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseQuery } from "./query.ts";
import type { QueryFile } from "./query.ts";

const file = (over: Partial<QueryFile> = {}): QueryFile => ({
  path: "Заметки/План.md",
  name: "План",
  tags: ["проект", "работа"],
  text: "Черновик плана на неделю",
  ...over,
});

describe("поисковый запрос графа", () => {
  it("пустой запрос не ограничивает ничего", () => {
    assert.equal(parseQuery(""), null);
    assert.equal(parseQuery("   "), null);
  });

  it("ищет по тегу", () => {
    const query = parseQuery("tag:#проект");
    assert.ok(query);
    assert.equal(query.matchFile(file()), true);
    assert.equal(query.matchFile(file({ tags: ["идея"] })), false);
    assert.equal(query.matchTag("проект"), true);
    assert.equal(query.matchTag("идея"), false);
  });

  it("ищет по пути и по имени файла", () => {
    const byPath = parseQuery("path:Заметки");
    assert.ok(byPath);
    assert.equal(byPath.matchFile(file()), true);
    assert.equal(byPath.matchFile(file({ path: "Другое/План.md" })), false);

    const byFile = parseQuery("file:план");
    assert.ok(byFile);
    assert.equal(byFile.matchFile(file()), true);
    assert.equal(byFile.matchFile(file({ name: "Отчёт" })), false);
  });

  it("ищет по тексту", () => {
    const query = parseQuery("неделю");
    assert.ok(query);
    assert.equal(query.needsContent, true);
    assert.equal(query.matchFile(file()), true);
    assert.equal(query.matchFile(file({ text: "Ничего общего" })), false);
  });

  it("обычное слово смотрит только на текст, а не на имя", () => {
    const query = parseQuery("план");
    assert.ok(query);
    // The name of the note is looked at by `file:`, as it is in Obsidian.
    assert.equal(query.matchFile(file({ text: "Черновик" })), false);
    assert.equal(query.matchFile(file({ text: "План на неделю" })), true);
  });

  it("переворачивает запрос знаком минус", () => {
    const query = parseQuery("-tag:#проект");
    assert.ok(query);
    assert.equal(query.matchFile(file()), false);
    assert.equal(query.matchFile(file({ tags: ["идея"] })), true);
  });

  it("минус не ломает имя файла с дефисом", () => {
    const query = parseQuery("path:my-notes");
    assert.ok(query);
    assert.equal(query.matchFile(file({ path: "my-notes/План.md" })), true);
  });

  it("соединяет два запроса через OR", () => {
    const query = parseQuery("tag:#проект OR tag:#идея");
    assert.ok(query);
    assert.equal(query.matchFile(file()), true);
    assert.equal(query.matchFile(file({ tags: ["идея"] })), true);
    assert.equal(query.matchFile(file({ tags: ["чтение"] })), false);
  });

  it("группирует запрос скобками", () => {
    const query = parseQuery("(tag:#проект OR tag:#идея) -tag:#работа");
    assert.ok(query);
    assert.equal(query.matchFile(file()), false);
    assert.equal(query.matchFile(file({ tags: ["проект"] })), true);
  });

  it("отдаёт путь вложения тегу, а не файлу", () => {
    const query = parseQuery("tag:#проект");
    assert.ok(query);
    assert.equal(query.matchFilepath("Заметки/План.md"), false);
  });

  it("слово в кавычках остаётся одним словом", () => {
    const query = parseQuery('"черновик плана"');
    assert.ok(query);
    assert.equal(query.matchFile(file()), true);
    assert.equal(query.matchFile(file({ text: "черновик" })), false);
  });
});
