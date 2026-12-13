import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { aboutSection } from "./about.ts";

/** The lines of the section as the user reads them. */
function lines(locale: string, version: string): string[] {
  return aboutSection(locale, version).lines.map((line) => `${line.label} ${line.value}`);
}

describe("раздел о программе", () => {
  it("пишет строки на русском", () => {
    assert.equal(aboutSection("ru", "0.3.0").title, "О программе");
    assert.deepEqual(lines("ru", "0.3.0"), [
      "Разработчик: Косенков Иван",
      "Написать разработчику: support@chekak.store",
      "Версия программы: 0.3.0",
    ]);
  });

  it("пишет строки на английском", () => {
    assert.equal(aboutSection("en", "0.3.0").title, "About");
    assert.deepEqual(lines("en", "0.3.0"), [
      "Developer: Kosenkov Ivan",
      "Support: support@chekak.store",
      "Version: 0.3.0",
    ]);
  });

  it("остаётся на русском, когда язык не английский", () => {
    assert.equal(aboutSection("de", "1.0.0").title, "О программе");
    assert.deepEqual(lines("de", "1.0.0"), [
      "Разработчик: Косенков Иван",
      "Написать разработчику: support@chekak.store",
      "Версия программы: 1.0.0",
    ]);
  });

  it("делает адрес поддержки ссылкой", () => {
    const [developer, support, version] = aboutSection("ru", "0.3.0").lines;
    assert.equal(developer.link, undefined);
    assert.equal(support.link, "mailto:support@chekak.store");
    assert.equal(version.link, undefined);
  });
});
