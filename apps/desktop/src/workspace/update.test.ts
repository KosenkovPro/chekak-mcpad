import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatSize, progressPercent, shortDigest } from "./update.ts";

describe("размер файла", () => {
  it("показывает байты, килобайты и мегабайты", () => {
    assert.equal(formatSize(512), "512 Б");
    assert.equal(formatSize(1536), "1.5 КБ");
    assert.equal(formatSize(13_107_200), "12.5 МБ");
  });
});

describe("контрольная сумма", () => {
  it("показывает начало и конец длинной суммы", () => {
    const digest = "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    assert.equal(shortDigest(digest), "01234567…89abcdef");
  });

  it("оставляет короткую сумму как есть", () => {
    assert.equal(shortDigest("sha256:abcd"), "abcd");
  });
});

describe("ход загрузки", () => {
  it("считает проценты от размера файла", () => {
    assert.equal(progressPercent(0, 100), 0);
    assert.equal(progressPercent(50, 100), 50);
    assert.equal(progressPercent(100, 100), 100);
  });

  it("не выходит за пределы ста процентов", () => {
    assert.equal(progressPercent(150, 100), 100);
  });

  it("отвечает пустотой, когда размер неизвестен", () => {
    assert.equal(progressPercent(50, null), null);
    assert.equal(progressPercent(50, 0), null);
  });
});
