import { describe, expect, it } from "vitest";
import type { BoardElement, FrameElement, MathElement, ShapeElement } from "../../types";
import {
  applyProportionalScaleToElement,
  computeProportionalScale,
  formatAngleDegrees,
  getElementBounds,
  getRotationHandlePosition,
  isPointInElement,
  rotatePoint,
  snapAngle,
  unrotatePoint,
} from "../geometry";
import {
  findSnapAnchor,
  getAnchorPoint,
  recomputeBoundConnectors,
} from "../anchors";
import {
  FRAME_COLLAPSED_HEIGHT,
  createFrameAroundElements,
  getHiddenElementIds,
  moveFrameWithChildren,
  toggleFrameCollapse,
} from "../frames";
import { createDemoElements } from "../../store/boardStore";

describe("K Proportional Scaling (including LaTeX Math)", () => {
  it("preserves exact aspect ratio when scaling a rectangle from SE corner", () => {
    const rect: ShapeElement = {
      id: "r1",
      type: "rectangle",
      x: 100,
      y: 50,
      width: 200,
      height: 100,
      strokeColor: "#38bdf8",
      strokeWidth: 2,
    };
    const origBounds = getElementBounds(rect);
    const { factor, anchor } = computeProportionalScale(origBounds, "se", { x: 400, y: 120 });
    expect(factor).toBeCloseTo(1.5, 5);

    const scaled = applyProportionalScaleToElement(rect, origBounds, factor, anchor, true);
    expect(scaled.x).toBeCloseTo(100, 5);
    expect(scaled.y).toBeCloseTo(50, 5);
    expect(scaled.width).toBeCloseTo(300, 5);
    expect(scaled.height).toBeCloseTo(150, 5);
    expect(scaled.width / scaled.height).toBeCloseTo(rect.width / rect.height, 5);
  });

  it("scales LaTeX math equations proportionally via persisted scale factor", () => {
    const mathEl: MathElement = {
      id: "m1",
      type: "math",
      x: 200,
      y: 120,
      width: 240,
      height: 60,
      latex: "E = mc^2",
      fontSize: 24,
      scale: 1,
      theme: "dark",
      strokeColor: "#818cf8",
    };
    const origBounds = getElementBounds(mathEl);
    const { factor, anchor } = computeProportionalScale(origBounds, "se", { x: 680, y: 240 });
    expect(factor).toBeCloseTo(2, 5);

    const scaled = applyProportionalScaleToElement(mathEl, origBounds, factor, anchor, true) as MathElement;
    expect(scaled.scale).toBeCloseTo(2, 3);
    expect(scaled.width).toBeCloseTo(480, 5);
    expect(scaled.height).toBeCloseTo(120, 5);
    expect(scaled.width / scaled.height).toBeCloseTo(4, 5);
    // Font size stays base 24 while scale becomes 2 so KaTeX renders crisply at 48px
    expect(scaled.fontSize).toBe(24);
  });

  it("keeps opposite corner stationary in world space when scaling a rotated element", () => {
    const rect: ShapeElement = {
      id: "r_rot",
      type: "rectangle",
      x: 100,
      y: 100,
      width: 100,
      height: 60,
      angle: Math.PI / 4,
      strokeColor: "#facc15",
    };
    const origBounds = getElementBounds(rect);
    const oldCx = origBounds.x + origBounds.width / 2;
    const oldCy = origBounds.y + origBounds.height / 2;
    const nwBefore = rotatePoint(origBounds.x, origBounds.y, oldCx, oldCy, rect.angle!);

    const { factor, anchor } = computeProportionalScale(origBounds, "se", { x: 300, y: 220 });
    const scaled = applyProportionalScaleToElement(rect, origBounds, factor, anchor, true);
    const newB = getElementBounds(scaled);
    const newCx = newB.x + newB.width / 2;
    const newCy = newB.y + newB.height / 2;
    const nwAfter = rotatePoint(newB.x, newB.y, newCx, newCy, scaled.angle!);

    expect(nwAfter.x).toBeCloseTo(nwBefore.x, 4);
    expect(nwAfter.y).toBeCloseTo(nwBefore.y, 4);
  });
});

describe("Object Rotation & Rotated Hit-Testing", () => {
  it("snaps angles to 15-degree increments when Shift is held", () => {
    const raw = (22 * Math.PI) / 180;
    const snapped = snapAngle(raw, true);
    expect((snapped * 180) / Math.PI).toBeCloseTo(15, 5);

    const raw2 = (38 * Math.PI) / 180;
    expect((snapAngle(raw2, true) * 180) / Math.PI).toBeCloseTo(45, 5);
    expect(formatAngleDegrees(Math.PI / 4)).toBe("45°");
    expect(formatAngleDegrees(-Math.PI / 6)).toBe("-30°");
  });

  it("inverse-rotates points accurately for rotated hit-testing", () => {
    const p = rotatePoint(200, 100, 100, 100, Math.PI / 2);
    expect(p.x).toBeCloseTo(100, 5);
    expect(p.y).toBeCloseTo(200, 5);
    const back = unrotatePoint(p.x, p.y, 100, 100, Math.PI / 2);
    expect(back.x).toBeCloseTo(200, 5);
    expect(back.y).toBeCloseTo(100, 5);

    // Wide rectangle (200x40) rotated 90 degrees becomes tall (40x200)
    const rect: ShapeElement = {
      id: "rot_hit",
      type: "rectangle",
      x: 0,
      y: 80,
      width: 200,
      height: 40,
      angle: Math.PI / 2,
      strokeColor: "#fff",
    };
    // Center is (100, 100); after 90 deg rotation, (100, 180) is inside, (180, 100) is outside!
    expect(isPointInElement({ x: 100, y: 180 }, rect)).toBe(true);
    expect(isPointInElement({ x: 180, y: 100 }, rect)).toBe(false);
  });

  it("rotates the rotation handle position around the element center", () => {
    const b = { x: 100, y: 100, width: 100, height: 100 };
    const h0 = getRotationHandlePosition(b, 0, 1);
    expect(h0.x).toBeCloseTo(150, 5);
    expect(h0.y).toBeCloseTo(70, 5);

    const h90 = getRotationHandlePosition(b, Math.PI / 2, 1);
    expect(h90.x).toBeCloseTo(230, 5);
    expect(h90.y).toBeCloseTo(150, 5);
  });
});

describe("Smart Anchor Points & Magnetic Connectors", () => {
  it("computes exact perimeter points for rectangle, ellipse, diamond, and rotated shapes", () => {
    const ellipse: ShapeElement = {
      id: "e1",
      type: "ellipse",
      x: 100,
      y: 100,
      width: 200,
      height: 100,
      strokeColor: "#4ade80",
    };
    // Auto point at 45 degrees from center (200, 150) must satisfy (dx/100)^2 + (dy/50)^2 = 1
    const ep = getAnchorPoint(ellipse, "auto", { x: 300, y: 250 });
    const norm = Math.pow((ep.x - 200) / 100, 2) + Math.pow((ep.y - 150) / 50, 2);
    expect(norm).toBeCloseTo(1, 5);

    const diamond: ShapeElement = {
      id: "d1",
      type: "diamond",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      strokeColor: "#facc15",
    };
    const dp = getAnchorPoint(diamond, "auto", { x: 100, y: 100 });
    // Center (50,50), rx=50, ry=50 -> |dx|/50 + |dy|/50 = 1 -> (75, 75)
    expect(dp.x).toBeCloseTo(75, 5);
    expect(dp.y).toBeCloseTo(75, 5);

    // Rotated rectangle (90 deg): its local "right" anchor rotates to bottom!
    const rotRect: ShapeElement = {
      id: "rr",
      type: "rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      angle: Math.PI / 2,
      strokeColor: "#38bdf8",
    };
    const rp = getAnchorPoint(rotRect, "right");
    expect(rp.x).toBeCloseTo(50, 5);
    expect(rp.y).toBeCloseTo(80, 5);
  });

  it("snaps magnetically within radius and updates bound arrows when targets move", () => {
    const rect: ShapeElement = {
      id: "boxA",
      type: "rectangle",
      x: 100,
      y: 100,
      width: 120,
      height: 80,
      strokeColor: "#38bdf8",
    };
    const ell: ShapeElement = {
      id: "boxB",
      type: "ellipse",
      x: 340,
      y: 100,
      width: 100,
      height: 80,
      strokeColor: "#4ade80",
    };
    const snap = findSnapAnchor({ x: 226, y: 142 }, [rect, ell], new Set(), new Set(), undefined, 24);
    expect(snap).not.toBeNull();
    expect(snap!.elementId).toBe("boxA");
    expect(snap!.anchor).toBe("right");
    expect(snap!.x).toBeCloseTo(220, 5);

    const arrow: ShapeElement = {
      id: "arr1",
      type: "arrow",
      x: 220,
      y: 140,
      width: 120,
      height: 0,
      startBinding: { elementId: "boxA", anchor: "right" },
      endBinding: { elementId: "boxB", anchor: "left" },
      strokeColor: "#facc15",
    };

    // Move boxB down and right
    const movedEll = { ...ell, x: 420, y: 200 };
    const updated = recomputeBoundConnectors([rect, movedEll, arrow]);
    const updatedArrow = updated.find((e) => e.id === "arr1") as ShapeElement;
    expect(updatedArrow.x).toBeCloseTo(220, 5);
    expect(updatedArrow.y).toBeCloseTo(140, 5);
    expect(updatedArrow.x + updatedArrow.width).toBeCloseTo(420, 5);
    expect(updatedArrow.y + updatedArrow.height).toBeCloseTo(240, 5);
  });

  it("attaches the default demo board Fourier->Euler arrow flush to both borders", () => {
    const demo = createDemoElements();
    const rect = demo.find((e) => e.id === "demo_rect") as ShapeElement;
    const ell = demo.find((e) => e.id === "demo_ellipse") as ShapeElement;
    const arr = demo.find((e) => e.id === "demo_arrow") as ShapeElement;

    expect(arr.startBinding).toEqual({ elementId: "demo_rect", anchor: "right" });
    expect(arr.endBinding).toEqual({ elementId: "demo_ellipse", anchor: "left" });
    // Flush to demo_rect right edge (240 + 340 = 580) and demo_ellipse left edge (695)
    expect(arr.x).toBeCloseTo(rect.x + rect.width, 5);
    expect(arr.y).toBeCloseTo(rect.y + rect.height / 2, 5);
    expect(arr.x + arr.width).toBeCloseTo(ell.x, 5);
    expect(arr.y + arr.height).toBeCloseTo(ell.y + ell.height / 2, 5);
  });
});

describe("Collapsible Proof Step Frame Containers", () => {
  it("wraps elements, collapses/expands, moves children while collapsed, and re-anchors external arrows", () => {
    const box1: ShapeElement = {
      id: "step_a",
      type: "rectangle",
      x: 100,
      y: 120,
      width: 140,
      height: 70,
      strokeColor: "#38bdf8",
    };
    const box2: ShapeElement = {
      id: "step_b",
      type: "rectangle",
      x: 100,
      y: 230,
      width: 140,
      height: 70,
      strokeColor: "#818cf8",
    };
    const internalArrow: ShapeElement = {
      id: "arr_internal",
      type: "arrow",
      x: 170,
      y: 190,
      width: 0,
      height: 40,
      startBinding: { elementId: "step_a", anchor: "bottom" },
      endBinding: { elementId: "step_b", anchor: "top" },
      strokeColor: "#facc15",
    };
    const externalBox: ShapeElement = {
      id: "conclusion",
      type: "ellipse",
      x: 420,
      y: 200,
      width: 140,
      height: 80,
      strokeColor: "#4ade80",
    };
    const externalArrow: ShapeElement = {
      id: "arr_external",
      type: "arrow",
      x: 240,
      y: 265,
      width: 180,
      height: -25,
      startBinding: { elementId: "step_b", anchor: "right" },
      endBinding: { elementId: "conclusion", anchor: "left" },
      strokeColor: "#facc15",
    };

    const base: BoardElement[] = [box1, box2, internalArrow, externalBox, externalArrow];
    const wrapped = createFrameAroundElements(["step_a", "step_b"], base, "frm_1", undefined, "Step 1: Lemma");
    expect(wrapped).not.toBeNull();
    const origExpandedH = wrapped!.frame.height;

    // Collapse the frame
    const collapsedEls = toggleFrameCollapse("frm_1", wrapped!.elements);
    const collapsedFrame = collapsedEls.find((e) => e.id === "frm_1") as FrameElement;
    expect(collapsedFrame.collapsed).toBe(true);
    expect(collapsedFrame.height).toBe(FRAME_COLLAPSED_HEIGHT);
    expect(collapsedFrame.expandedHeight).toBeCloseTo(origExpandedH, 5);

    // Children AND internal arrow are hidden; external arrow stays visible!
    const hidden = getHiddenElementIds(collapsedEls);
    expect(hidden.has("step_a")).toBe(true);
    expect(hidden.has("step_b")).toBe(true);
    expect(hidden.has("arr_internal")).toBe(true);
    expect(hidden.has("arr_external")).toBe(false);

    // External arrow re-anchors cleanly onto the collapsed frame's border
    const extArrCollapsed = collapsedEls.find((e) => e.id === "arr_external") as ShapeElement;
    expect(extArrCollapsed.x).toBeGreaterThanOrEqual(collapsedFrame.x - 0.1);
    expect(extArrCollapsed.x).toBeLessThanOrEqual(collapsedFrame.x + collapsedFrame.width + 0.1);
    expect(extArrCollapsed.y).toBeGreaterThanOrEqual(collapsedFrame.y - 0.1);
    expect(extArrCollapsed.y).toBeLessThanOrEqual(collapsedFrame.y + collapsedFrame.height + 0.1);

    // Move the collapsed frame by (+50, +30) -> hidden children move with it!
    const movedEls = moveFrameWithChildren("frm_1", 50, 30, collapsedEls);
    const expandedEls = toggleFrameCollapse("frm_1", movedEls);
    const expandedFrame = expandedEls.find((e) => e.id === "frm_1") as FrameElement;
    const movedBox1 = expandedEls.find((e) => e.id === "step_a") as ShapeElement;
    expect(expandedFrame.collapsed).toBe(false);
    expect(expandedFrame.height).toBeCloseTo(origExpandedH, 5);
    expect(movedBox1.x).toBeCloseTo(150, 5);
    expect(movedBox1.y).toBeCloseTo(150, 5);
    expect(getHiddenElementIds(expandedEls).size).toBe(0);
  });
});
