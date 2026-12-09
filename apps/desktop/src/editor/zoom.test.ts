import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MAX_ZOOM, MIN_ZOOM, clampZoom, nextZoom, zoomTheme } from "./zoom.ts";

describe("the zoom of the editor", () => {
  it("holds the zoom inside the borders", () => {
    assert.equal(clampZoom(0.1), MIN_ZOOM);
    assert.equal(clampZoom(9), MAX_ZOOM);
    assert.equal(clampZoom(1.25), 1.25);
  });

  it("keeps the usual size of a broken value", () => {
    assert.equal(clampZoom(Number.NaN), 1);
    assert.equal(clampZoom(Number.POSITIVE_INFINITY), MAX_ZOOM);
  });

  it("makes the letters bigger and smaller", () => {
    assert.equal(nextZoom(1, true), 1.1);
    assert.equal(nextZoom(1, false), 0.9);
  });

  it("stops at the borders", () => {
    assert.equal(nextZoom(MAX_ZOOM, true), MAX_ZOOM);
    assert.equal(nextZoom(MIN_ZOOM, false), MIN_ZOOM);
  });

  it("makes a new theme for every call", () => {
    // CodeMirror measures the lines again when the theme changes, therefore
    // the numbers of the gutter follow the height of their lines.
    assert.notEqual(zoomTheme(1), zoomTheme(1.1));
    assert.notEqual(zoomTheme(1.1), zoomTheme(1.1));
  });
});
