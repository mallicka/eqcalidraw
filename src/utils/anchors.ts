import type { AnchorSide, BoardElement, ConnectorBinding, FrameElement } from "../types";
import {
  getElementBounds,
  getElementCenter,
  rotatePoint,
  unrotatePoint,
  type MathSizeLookup,
} from "./geometry";

export const CARDINAL_ANCHORS: Exclude<AnchorSide, "auto">[] = ["top", "right", "bottom", "left"];

export interface SnapCandidate {
  elementId: string;
  anchor: AnchorSide;
  x: number;
  y: number;
  distance: number;
}

export function isConnectableElement(el: BoardElement): boolean {
  return (
    el.type === "rectangle" ||
    el.type === "diamond" ||
    el.type === "ellipse" ||
    el.type === "math" ||
    el.type === "plot" ||
    el.type === "frame" ||
    el.type === "text"
  );
}

/**
 * Computes the exact world-space perimeter point on an element for a given anchor side.
 * Supports rectangles, diamonds, ellipses, math cards, plots, frames, and arbitrary rotation.
 */
export function getAnchorPoint(
  el: BoardElement,
  anchor: AnchorSide,
  otherEnd?: { x: number; y: number },
  mathSizeLookup?: MathSizeLookup
): { x: number; y: number } {
  const b = getElementBounds(el, mathSizeLookup);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const rx = Math.max(2, b.width / 2);
  const ry = Math.max(2, b.height / 2);
  const angle = el.angle || 0;

  let lx = cx;
  let ly = cy;

  if (anchor === "top") {
    lx = cx;
    ly = cy - ry;
  } else if (anchor === "right") {
    lx = cx + rx;
    ly = cy;
  } else if (anchor === "bottom") {
    lx = cx;
    ly = cy + ry;
  } else if (anchor === "left") {
    lx = cx - rx;
    ly = cy;
  } else {
    // "auto": exact perimeter intersection facing otherEnd
    const target = otherEnd ? unrotatePoint(otherEnd.x, otherEnd.y, cx, cy, angle) : { x: cx + rx, y: cy };
    const dx = target.x - cx;
    const dy = target.y - cy;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
      lx = cx + rx;
      ly = cy;
    } else if (el.type === "ellipse") {
      const denom = Math.hypot(dx / rx, dy / ry);
      const t = denom > 1e-6 ? 1 / denom : 1;
      lx = cx + dx * t;
      ly = cy + dy * t;
    } else if (el.type === "diamond") {
      const denom = Math.abs(dx) / rx + Math.abs(dy) / ry;
      const t = denom > 1e-6 ? 1 / denom : 1;
      lx = cx + dx * t;
      ly = cy + dy * t;
    } else {
      const denom = Math.max(Math.abs(dx) / rx, Math.abs(dy) / ry);
      const t = denom > 1e-6 ? 1 / denom : 1;
      lx = cx + dx * t;
      ly = cy + dy * t;
    }
  }

  return rotatePoint(lx, ly, cx, cy, angle);
}

export function getCardinalAnchorPoints(
  el: BoardElement,
  mathSizeLookup?: MathSizeLookup
): { anchor: Exclude<AnchorSide, "auto">; x: number; y: number }[] {
  return CARDINAL_ANCHORS.map((anchor) => {
    const pt = getAnchorPoint(el, anchor, undefined, mathSizeLookup);
    return { anchor, x: pt.x, y: pt.y };
  });
}

/**
 * Finds the closest magnetic snap anchor within snapRadius (in world units).
 */
export function findSnapAnchor(
  point: { x: number; y: number },
  elements: BoardElement[],
  excludeIds: Set<string>,
  hiddenIds: Set<string>,
  mathSizeLookup?: MathSizeLookup,
  snapRadius = 24
): SnapCandidate | null {
  let best: SnapCandidate | null = null;

  for (const el of elements) {
    if (excludeIds.has(el.id) || hiddenIds.has(el.id)) continue;
    if (!isConnectableElement(el)) continue;

    // 1. Check 4 cardinal anchor points (slightly preferred when equidistant)
    for (const anchor of CARDINAL_ANCHORS) {
      const pt = getAnchorPoint(el, anchor, undefined, mathSizeLookup);
      const dist = Math.hypot(point.x - pt.x, point.y - pt.y);
      if (dist <= snapRadius && (!best || dist < best.distance - 2)) {
        best = { elementId: el.id, anchor, x: pt.x, y: pt.y, distance: dist };
      }
    }

    // 2. Check exact perimeter "auto" intersection point along ray from center -> point
    const autoPt = getAnchorPoint(el, "auto", point, mathSizeLookup);
    const autoDist = Math.hypot(point.x - autoPt.x, point.y - autoPt.y);
    if (autoDist <= snapRadius * 0.85 && (!best || autoDist + 4 < best.distance)) {
      best = { elementId: el.id, anchor: "auto", x: autoPt.x, y: autoPt.y, distance: autoDist };
    }
  }

  return best;
}

/**
 * Resolves a binding's target element, redirecting to its collapsed parent Frame
 * when the bound child is currently hidden inside a collapsed frame.
 */
export function resolveEffectiveTarget(
  elementId: string,
  elements: BoardElement[]
): { target: BoardElement; redirectedToFrame: boolean } | null {
  const el = elements.find((e) => e.id === elementId);
  if (!el) return null;

  const collapsedFrame = elements.find(
    (f): f is FrameElement =>
      f.type === "frame" &&
      f.collapsed &&
      (f.childIds.includes(elementId) || el.frameId === f.id)
  );
  if (collapsedFrame) {
    return { target: collapsedFrame, redirectedToFrame: true };
  }

  return { target: el, redirectedToFrame: false };
}

/**
 * Recomputes start/end coordinates of every arrow/line that has startBinding or endBinding
 * so connectors remain flush on borders after dragging, resizing, scaling, rotating, or collapsing frames.
 */
export function recomputeBoundConnectors(
  elements: BoardElement[],
  mathSizeLookup?: MathSizeLookup
): BoardElement[] {
  let changed = false;

  const next = elements.map((el) => {
    if (el.type !== "arrow" && el.type !== "line") return el;
    if (!el.startBinding && !el.endBinding) return el;

    let startBinding: ConnectorBinding | undefined = el.startBinding;
    let endBinding: ConnectorBinding | undefined = el.endBinding;

    const startResolved = startBinding ? resolveEffectiveTarget(startBinding.elementId, elements) : null;
    const endResolved = endBinding ? resolveEffectiveTarget(endBinding.elementId, elements) : null;

    if (startBinding && !startResolved) startBinding = undefined;
    if (endBinding && !endResolved) endBinding = undefined;

    let sx = el.x;
    let sy = el.y;
    let ex = el.x + el.width;
    let ey = el.y + el.height;

    const startAnchor: AnchorSide =
      startResolved?.redirectedToFrame ? "auto" : (startBinding?.anchor ?? "auto");
    const endAnchor: AnchorSide =
      endResolved?.redirectedToFrame ? "auto" : (endBinding?.anchor ?? "auto");

    if (startResolved && endResolved) {
      const endCenter = getElementCenter(endResolved.target, mathSizeLookup);
      const startPt0 = getAnchorPoint(startResolved.target, startAnchor, endCenter, mathSizeLookup);
      const endPt = getAnchorPoint(endResolved.target, endAnchor, startPt0, mathSizeLookup);
      const startPt = getAnchorPoint(startResolved.target, startAnchor, endPt, mathSizeLookup);
      sx = startPt.x;
      sy = startPt.y;
      ex = endPt.x;
      ey = endPt.y;
    } else if (startResolved) {
      const startPt = getAnchorPoint(startResolved.target, startAnchor, { x: ex, y: ey }, mathSizeLookup);
      sx = startPt.x;
      sy = startPt.y;
    } else if (endResolved) {
      const endPt = getAnchorPoint(endResolved.target, endAnchor, { x: sx, y: sy }, mathSizeLookup);
      ex = endPt.x;
      ey = endPt.y;
    }

    const nw = ex - sx;
    const nh = ey - sy;

    if (
      Math.abs(sx - el.x) > 0.01 ||
      Math.abs(sy - el.y) > 0.01 ||
      Math.abs(nw - el.width) > 0.01 ||
      Math.abs(nh - el.height) > 0.01 ||
      startBinding !== el.startBinding ||
      endBinding !== el.endBinding
    ) {
      changed = true;
      return {
        ...el,
        x: sx,
        y: sy,
        width: nw,
        height: nh,
        startBinding,
        endBinding,
      };
    }

    return el;
  });

  return changed ? next : elements;
}
