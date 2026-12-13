import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { errorMessage } from "./errors.ts";

describe("the text of a failure", () => {
  it("reads an error", () => {
    assert.equal(errorMessage(new Error("нет такого файла")), "нет такого файла");
  });

  it("reads the object of the core", () => {
    assert.equal(errorMessage({ kind: "config", message: "invalid regular expression" }), "invalid regular expression");
  });

  it("reads a plain text", () => {
    assert.equal(errorMessage("сбой"), "сбой");
  });

  it("never answers with nothing", () => {
    assert.equal(errorMessage(undefined), "undefined");
    assert.equal(errorMessage({ kind: "io" }), "[object Object]");
  });
});
