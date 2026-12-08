import { test } from "node:test";
import assert from "node:assert/strict";

import { labelSize, nodeRadius, nodeScale } from "./types.ts";

test("the radius of a node grows with the square root of its links", () => {
  assert.equal(nodeRadius(0, 1), 8);
  assert.equal(nodeRadius(3, 1), 8);
  assert.equal(nodeRadius(8, 1), 9);
  assert.equal(nodeRadius(99, 1), 30);
  assert.equal(nodeRadius(4000, 1), 30);
});

test("the slider of the node size multiplies the radius", () => {
  assert.equal(nodeRadius(8, 2), 18);
  assert.equal(nodeRadius(8, 0.5), 4.5);
});

test("the name of a node grows with the circle", () => {
  assert.equal(labelSize(8), 16);
  assert.equal(labelSize(30), 21.5);
});

test("the nodes shrink slower than the graph when it is zoomed out", () => {
  assert.equal(nodeScale(1), 1);
  assert.equal(nodeScale(4), 0.5);
  assert.equal(nodeScale(0.25), 2);
  assert.ok(nodeScale(0) > 0);
});
