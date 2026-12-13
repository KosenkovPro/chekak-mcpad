import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseLineNumbers, readLineNumbers } from "./lineNumbers.ts";

describe("the numbers of the lines", () => {
  it("shows the numbers when nothing was kept", () => {
    assert.equal(parseLineNumbers(null), true);
  });

  it("hides the numbers only for the value that says so", () => {
    assert.equal(parseLineNumbers("0"), false);
    assert.equal(parseLineNumbers("1"), true);
    assert.equal(parseLineNumbers("broken"), true);
  });

  it("shows the numbers when there is no storage at all", () => {
    // The tests run without a window: a machine that forbids the storage
    // starts with the numbers, the way the editor does.
    assert.equal(readLineNumbers(), true);
  });
});
