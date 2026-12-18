import { describe, expect, it } from "vitest";
import { evaluateMathFunction } from "../mathEval";
import { convertLatexToUnicodeText, renderKatexHtml } from "../latex";
import {
  doesElementIntersectBox,
  getElementBounds,
  hitTestResizeHandle,
  isPointInElement,
  screenToWorld,
  snapValue,
  worldToScreen,
} from "../geometry";
import { parseBoardJson } from "../export";
import type { BoardElement } from "../../types";

describe("mathEval (safe recursive-descent parser)", () => {
  it("evaluates arithmetic, powers, unary ops, and constants", () => {
    expect(evaluateMathFunction("2 + 3 * 4", 0)).toBe(14);
    expect(evaluateMathFunction("2^3^2", 0)).toBe(512);
    expect(evaluateMathFunction("-x^2 + 1", 3)).toBe(-8);
    expect(evaluateMathFunction("pi", 0)).toBeCloseTo(Math.PI, 6);
    expect(evaluateMathFunction("e", 0)).toBeCloseTo(Math.E, 6);
  });

  it("supports implicit multiplication and common functions", () => {
    expect(evaluateMathFunction("2x + 1", 5)).toBe(11);
    expect(evaluateMathFunction("3sin(x)", Math.PI / 2)).toBeCloseTo(3, 6);
    expect(evaluateMathFunction("ln(e)", 0)).toBeCloseTo(1, 6);
    expect(evaluateMathFunction("(x+1)(x-1)", 4)).toBe(15);
  });

  it("safely rejects invalid expressions and non-finite outputs", () => {
    expect(evaluateMathFunction("1 / x", 0)).toBeNull();
    expect(evaluateMathFunction("alert(1)", 0)).toBeNull();
    expect(evaluateMathFunction("2 + * 3", 0)).toBeNull();
    expect(evaluateMathFunction("", 0)).toBeNull();
  });
});

describe("latex utilities", () => {
  it("converts LaTeX commands and scripts to Unicode", () => {
    expect(convertLatexToUnicodeText("\\alpha + \\beta \\to \\infty")).toBe("α + β → ∞");
    expect(convertLatexToUnicodeText("x^2 + y_{1}")).toBe("x² + y₁");
  });

  it("renders valid KaTeX HTML and gracefully falls back on invalid strict LaTeX", () => {
    const ok = renderKatexHtml("e^{i\\pi} + 1 = 0", true);
    expect(ok.error).toBeNull();
    expect(ok.html).toContain("katex");

    const bad = renderKatexHtml("\\unknowncommand{x}", true);
    expect(bad.error).not.toBeNull();
    expect(bad.html).toContain("font-mono");
  });
});

describe("geometry utilities", () => {
  it("converts screen and world coordinates symmetrically", () => {
    const cam = { x: 120, y: -40, zoom: 2 };
    const rect = { left: 10, top: 56 };
    const world = screenToWorld(330, 216, rect, cam);
    expect(world).toEqual({ x: 100, y: 100 });
    const screen = worldToScreen(world.x, world.y, cam);
    expect(screen).toEqual({ x: 320, y: 160 });
  });

  it("hit-tests line segments accurately instead of full bounding box", () => {
    const line: BoardElement = {
      id: "l1",
      type: "line",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      strokeColor: "#fff",
    };
    expect(isPointInElement({ x: 50, y: 50 }, line)).toBe(true);
    expect(isPointInElement({ x: 0, y: 100 }, line)).toBe(false);
  });

  it("computes bounds, marquee intersection, resize handles, and grid snap", () => {
    const rect: BoardElement = {
      id: "r1",
      type: "rectangle",
      x: 200,
      y: 200,
      width: -100,
      height: -50,
      strokeColor: "#fff",
    };
    expect(getElementBounds(rect)).toEqual({ x: 100, y: 150, width: 100, height: 50 });
    expect(doesElementIntersectBox(rect, { x: 90, y: 140, width: 20, height: 20 })).toBe(true);
    expect(doesElementIntersectBox(rect, { x: 0, y: 0, width: 20, height: 20 })).toBe(false);
    expect(hitTestResizeHandle({ x: 204, y: 204 }, rect, 1)).toBe("se");
    expect(snapValue(37, true, 24)).toBe(48);
    expect(snapValue(37, false, 24)).toBe(37);
  });
});

describe("board JSON serialization", () => {
  it("parses valid board JSON and rejects malformed input", () => {
    const valid = JSON.stringify({
      version: 1,
      elements: [{ id: "a", type: "rectangle", x: 0, y: 0, width: 50, height: 50, strokeColor: "#fff" }],
    });
    expect(parseBoardJson(valid)?.length).toBe(1);
    expect(parseBoardJson("not json")).toBeNull();
    expect(parseBoardJson(JSON.stringify({ nope: true }))).toBeNull();
  });
});
