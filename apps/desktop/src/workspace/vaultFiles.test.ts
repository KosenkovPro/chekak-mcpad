import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isHiddenPath, visibleFiles } from "./vaultFiles.ts";

describe("видимые файлы хранилища", () => {
  it("прячет папку с точкой в начале", () => {
    assert.equal(isHiddenPath(".obsidian/graph.json"), true);
    assert.equal(isHiddenPath("Вложенная папка/.скрыто/заметка.md"), true);
  });

  it("показывает обычные файлы", () => {
    assert.equal(isHiddenPath("Домашняя страница.md"), false);
    assert.equal(isHiddenPath("Вложенная папка/Глубже.md"), false);
  });

  it("прячет и файл, у которого имя начинается с точки", () => {
    assert.equal(isHiddenPath(".md"), true);
  });

  it("убирает скрытые файлы из списка", () => {
    const files = [{ path: "Домашняя страница.md" }, { path: ".obsidian/app.json" }];
    assert.deepEqual(
      visibleFiles(files).map((file) => file.path),
      ["Домашняя страница.md"],
    );
  });
});
