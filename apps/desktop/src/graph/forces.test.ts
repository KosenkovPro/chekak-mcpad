import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { physicsOptions, placeNodes, simulate } from "./forces.ts";
import type { SimulationNode } from "./forces.ts";
import { forceToSlider, sliderToForce } from "./options.ts";

const node = (id: string, x: number, y: number): SimulationNode => ({
  id,
  x,
  y,
  vx: 0,
  vy: 0,
});

describe("силы графа", () => {
  it("переводит силу в положение ползунка и обратно", () => {
    assert.ok(Math.abs(forceToSlider(0.1) - 0.518713248970312) < 1e-12);
    assert.ok(Math.abs(sliderToForce(forceToSlider(0.1)) - 0.1) < 1e-12);
    assert.ok(Math.abs(sliderToForce(forceToSlider(1)) - 1) < 1e-12);
  });

  it("переводит силы ползунков в силы физики", () => {
    const options = physicsOptions({
      centerStrength: forceToSlider(0.1),
      repelStrength: 10,
      linkStrength: 1,
      linkDistance: 250,
    });

    assert.ok(Math.abs(options.centerStrength - 0.1) < 1e-12);
    assert.equal(options.repelStrength, 1000);
    assert.ok(Math.abs(options.linkStrength - 1) < 1e-12);
    assert.equal(options.linkDistance, 250);
  });

  it("расталкивает узлы, что не связаны", () => {
    const nodes = [node("a", -10, 0), node("b", 10, 0)];
    const before = Math.abs(nodes[0].x - nodes[1].x);

    simulate(nodes, [], physicsOptions({
      centerStrength: 0,
      repelStrength: 10,
      linkStrength: 0,
      linkDistance: 250,
    }), 60);

    const after = Math.abs(nodes[0].x - nodes[1].x);
    assert.ok(after > before, `узлы должны разойтись: ${before} -> ${after}`);
  });

  it("собирает связанные узлы вместе", () => {
    const nodes = [node("a", -400, 0), node("b", 400, 0)];
    const before = Math.abs(nodes[0].x - nodes[1].x);

    simulate(nodes, [{ source: "a", target: "b" }], physicsOptions({
      centerStrength: 0,
      repelStrength: 0,
      linkStrength: 1,
      linkDistance: 100,
    }), 120);

    const after = Math.abs(nodes[0].x - nodes[1].x);
    assert.ok(after < before, `узлы должны сойтись: ${before} -> ${after}`);
  });

  it("тянет узлы к середине", () => {
    const nodes = [node("a", 500, 300)];
    simulate(nodes, [], physicsOptions({
      centerStrength: 0.5,
      repelStrength: 0,
      linkStrength: 0,
      linkDistance: 250,
    }), 60);

    assert.ok(Math.abs(nodes[0].x) < 500);
    assert.ok(Math.abs(nodes[0].y) < 300);
  });

  it("расставляет новые узлы по кольцу", () => {
    const nodes = [node("a", 0, 0), node("b", 0, 0)];
    placeNodes(nodes, [], () => 0.5);

    const distance = Math.sqrt(nodes[0].x ** 2 + nodes[0].y ** 2);
    assert.ok(distance > 0, "узел должен встать в сторону от середины");
  });

  it("ставит узел рядом с его соседями", () => {
    const nodes = [node("a", 100, 100), node("b", 0, 0)];
    placeNodes(nodes, [{ source: "b", target: "a" }], () => 0.5);

    assert.ok(Math.abs(nodes[1].x - 100) < 60);
    assert.ok(Math.abs(nodes[1].y - 100) < 60);
  });

  it("останавливается, когда энергия ушла", () => {
    const nodes = [node("a", -10, 0), node("b", 10, 0)];
    const alpha = simulate(nodes, [], physicsOptions({
      centerStrength: 0.1,
      repelStrength: 10,
      linkStrength: 1,
      linkDistance: 250,
    }), 400);

    assert.ok(alpha < 0.001);
  });
});
