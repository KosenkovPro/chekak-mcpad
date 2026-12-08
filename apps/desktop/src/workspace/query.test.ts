import assert from "node:assert/strict";
import { test } from "node:test";

import type { SearchHit, VaultFile } from "../bridge/types.ts";
import { escapeRegex, groupHits, holdsLink, linkPattern } from "./query.ts";
import { scanTags } from "./scan.ts";

test("the text of a query is escaped for a regular expression", () => {
  assert.equal(escapeRegex("a.b*c"), "a\\.b\\*c");
  assert.equal(escapeRegex("(x|y)"), "\\(x\\|y\\)");
});

test("the matches are grouped by their file", () => {
  const hits: SearchHit[] = [
    { path: "a.md", line: 1, text: "one" },
    { path: "b.md", line: 2, text: "two" },
    { path: "a.md", line: 5, text: "three" },
  ];
  const grouped = groupHits(hits);

  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].path, "a.md");
  assert.equal(grouped[0].hits.length, 2);
  assert.equal(grouped[1].path, "b.md");
});

test("a link is a name between two brackets", () => {
  assert.equal(holdsLink("see [[Note]] here", "Note"), true);
  assert.equal(holdsLink("see Note here", "Note"), false);
});

test("the pattern of a link finds the note and its heading", () => {
  const pattern = new RegExp(linkPattern("Note"), "u");
  assert.ok(pattern.test("see [[Note]]"));
  assert.ok(pattern.test("see [[Note#Section]]"));
  assert.ok(pattern.test("see [[Note|alias]]"));
  assert.ok(!pattern.test("see [[Other]]"));
});

test("the scan counts the tags of the notes", async () => {
  const files: VaultFile[] = [
    { path: "a.md", name: "a.md", kind: "note", size: 10 },
    { path: "b.md", name: "b.md", kind: "note", size: 10 },
  ];
  const texts: Record<string, string> = {
    "a.md": "# Title\n\none #idea\n",
    "b.md": "two #idea and #work\n",
  };

  const tags = await scanTags(files, async (path) => texts[path]);
  assert.deepEqual(tags, [
    { tag: "idea", count: 2 },
    { tag: "work", count: 1 },
  ]);
});

test("a file that cannot be read does not stop the scan", async () => {
  const files: VaultFile[] = [
    { path: "a.md", name: "a.md", kind: "note", size: 10 },
    { path: "b.md", name: "b.md", kind: "note", size: 10 },
  ];

  const tags = await scanTags(files, async (path) => {
    if (path === "a.md") throw new Error("broken");
    return "#idea\n";
  });

  assert.deepEqual(tags, [{ tag: "idea", count: 1 }]);
});
