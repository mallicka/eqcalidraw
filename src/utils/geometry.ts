import type { BoardElement, Bounds, Camera, EndpointHandle, ResizeHandle } from "../types";

export type MathSizeLookup = (id: string) => { width: number; height: number } | null;

export function screenToWorld(
  sx: number,
  sy: number,
  rect: Pick<DOMRect, "left" | "top">,
  camera: Camera
): { x: number; y: number } {
  const clientX = sx - rect.left;
  const clientY = sy - rect.top;
  return {
    x: (clientX - camera.x) / camera.zoom,
    y: (clientY - camera.y) / camera.zoom,
  };
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: Camera
): { x: number; y: number } {
  return {
    x: wx * camera.zoom + camera.x,
    y: wy * camera.zoom + camera.y,
  };
}

export function rotatePoint(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number
): { x: number; y: number } {
  if (!angle) return { x: px, y: py };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

export function unrotatePoint(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number
): { x: number; y: number } {
  return rotatePoint(px, py, cx, cy, -angle);
}

export function snapAngle(angle: number, snap15Deg: boolean): number {
  if (!snap15Deg) return angle;
  const step = Math.PI / 12; // 15 degrees
  return Math.round(angle / step) * step;
}

export function formatAngleDegrees(angle: number): string {
  let deg = Math.round(((angle || 0) * 180) / Math.PI) % 360;
  if (deg > 180) deg -= 360;
  if (deg <= -180) deg += 360;
  if (Object.is(deg, -0)) deg = 0;
  return `${deg}°`;
}

export function getElementBounds(
  el: BoardElement,
  mathSizeLookup?: MathSizeLookup
): Bounds {
  if (el.type === "pencil" && el.points && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [px, py] of el.points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return {
      x: minX - 4,
      y: minY - 4,
      width: Math.max(8, maxX - minX + 8),
      height: Math.max(8, maxY - minY + 8),
    };
  }
  if (el.type === "math") {
    const measured = mathSizeLookup?.(el.id);
    const scale = el.scale ?? 1;
    const fallbackW = Math.max(48, (el.width || 200));
    const fallbackH = Math.max(28, (el.height || 60));
    return {
      x: el.x,
      y: el.y,
      width: measured ? measured.width : fallbackW * (el.width ? 1 : scale),
      height: measured ? measured.height : fallbackH * (el.height ? 1 : scale),
    };
  }
  if (el.type === "text") {
    const lines = (el.text || "Text").split("\n");
    const fontSize = el.fontSize || 24;
    const longest = Math.max(...lines.map((l) => l.length), 1);
    const estW = Math.max(40, longest * fontSize * 0.55);
    const estH = Math.max(fontSize * 1.3, lines.length * fontSize * 1.3);
    return {
      x: el.x,
      y: el.y,
      width: el.width > 10 ? el.width : estW,
      height: el.height > 10 ? el.height : estH,
    };
  }
  const x = el.width < 0 ? el.x + el.width : el.x;
  const y = el.height < 0 ? el.y + el.height : el.y;
  const width = Math.max(4, Math.abs(el.width || 0));
  const height = Math.max(4, Math.abs(el.height || 0));
  return { x, y, width, height };
}

export function getElementCenter(
  el: BoardElement,
  mathSizeLookup?: MathSizeLookup
): { x: number; y: number } {
  if (el.type === "line" || el.type === "arrow") {
    return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
  }
  const b = getElementBounds(el, mathSizeLookup);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export function getRotatedBoundingBox(b: Bounds, angle = 0): Bounds {
  if (!angle) return b;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const corners = [
    rotatePoint(b.x, b.y, cx, cy, angle),
    rotatePoint(b.x + b.width, b.y, cx, cy, angle),
    rotatePoint(b.x + b.width, b.y + b.height, cx, cy, angle),
    rotatePoint(b.x, b.y + b.height, cx, cy, angle),
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function getSelectionBounds(
  elements: BoardElement[],
  mathSizeLookup?: MathSizeLookup
): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) {
    const raw = getElementBounds(el, mathSizeLookup);
    const b = el.type === "line" || el.type === "arrow" ? raw : getRotatedBoundingBox(raw, el.angle || 0);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: Math.max(4, maxX - minX), height: Math.max(4, maxY - minY) };
}

export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function isPointInElement(
  point: { x: number; y: number },
  el: BoardElement,
  mathSizeLookup?: MathSizeLookup
): boolean {
  const tolerance = 10;
  if (el.type === "line" || el.type === "arrow") {
    return distToSegment(point.x, point.y, el.x, el.y, el.x + el.width, el.y + el.height) <= tolerance;
  }
  if (el.type === "pencil" && el.points && el.points.length > 0) {
    const b = getElementBounds(el);
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const local = el.angle ? unrotatePoint(point.x, point.y, cx, cy, el.angle) : point;
    if (el.points.length === 1) {
      return Math.hypot(local.x - el.points[0][0], local.y - el.points[0][1]) <= tolerance;
    }
    for (let i = 1; i < el.points.length; i++) {
      const [x1, y1] = el.points[i - 1];
      const [x2, y2] = el.points[i];
      if (distToSegment(local.x, local.y, x1, y1, x2, y2) <= tolerance) return true;
    }
    return false;
  }

  const b = getElementBounds(el, mathSizeLookup);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const local = el.angle ? unrotatePoint(point.x, point.y, cx, cy, el.angle) : point;
  const pad = 8;

  if (el.type === "ellipse") {
    const rx = Math.max(4, b.width / 2) + pad;
    const ry = Math.max(4, b.height / 2) + pad;
    const nx = (local.x - cx) / rx;
    const ny = (local.y - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }

  if (el.type === "diamond") {
    const rx = Math.max(4, b.width / 2) + pad;
    const ry = Math.max(4, b.height / 2) + pad;
    return Math.abs(local.x - cx) / rx + Math.abs(local.y - cy) / ry <= 1;
  }

  return (
    local.x >= b.x - pad &&
    local.x <= b.x + b.width + pad &&
    local.y >= b.y - pad &&
    local.y <= b.y + b.height + pad
  );
}

export function doesElementIntersectBox(
  el: BoardElement,
  box: Bounds,
  mathSizeLookup?: MathSizeLookup
): boolean {
  const raw = getElementBounds(el, mathSizeLookup);
  const b = el.type === "line" || el.type === "arrow" ? raw : getRotatedBoundingBox(raw, el.angle || 0);
  return !(
    b.x > box.x + box.width ||
    b.x + b.width < box.x ||
    b.y > box.y + box.height ||
    b.y + b.height < box.y
  );
}

export function getResizeHandlePositions(
  b: Bounds,
  angle = 0
): Record<ResizeHandle, { x: number; y: number }> {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return {
    nw: rotatePoint(b.x - 4, b.y - 4, cx, cy, angle),
    ne: rotatePoint(b.x + b.width + 4, b.y - 4, cx, cy, angle),
    sw: rotatePoint(b.x - 4, b.y + b.height + 4, cx, cy, angle),
    se: rotatePoint(b.x + b.width + 4, b.y + b.height + 4, cx, cy, angle),
  };
}

export function getRotationHandlePosition(
  b: Bounds,
  angle = 0,
  zoom = 1
): { x: number; y: number; stemX: number; stemY: number } {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const stemLocal = { x: cx, y: b.y - 4 };
  const knobLocal = { x: cx, y: b.y - 4 - 26 / zoom };
  const stem = rotatePoint(stemLocal.x, stemLocal.y, cx, cy, angle);
  const knob = rotatePoint(knobLocal.x, knobLocal.y, cx, cy, angle);
  return { x: knob.x, y: knob.y, stemX: stem.x, stemY: stem.y };
}

export function hitTestRotationHandle(
  point: { x: number; y: number },
  el: BoardElement,
  zoom: number,
  mathSizeLookup?: MathSizeLookup
): boolean {
  const b = getElementBounds(el, mathSizeLookup);
  const angle = el.type === "line" || el.type === "arrow" ? 0 : (el.angle || 0);
  const handle = getRotationHandlePosition(b, angle, zoom);
  const radius = 11 / zoom;
  return Math.hypot(point.x - handle.x, point.y - handle.y) <= radius;
}

export function hitTestResizeHandle(
  point: { x: number; y: number },
  el: BoardElement,
  zoom: number,
  mathSizeLookup?: MathSizeLookup,
  mode: "select" | "scale" = "select"
): ResizeHandle | null {
  if (mode === "select") {
    if (el.type === "pencil" || el.type === "line" || el.type === "arrow") return null;
    if (el.type === "frame" && el.collapsed) return null;
  }
  const b = getElementBounds(el, mathSizeLookup);
  const angle = el.type === "line" || el.type === "arrow" ? 0 : (el.angle || 0);
  const handles = getResizeHandlePositions(b, angle);
  const radius = 9 / zoom;
  for (const key of ["nw", "ne", "sw", "se"] as ResizeHandle[]) {
    const h = handles[key];
    if (Math.hypot(point.x - h.x, point.y - h.y) <= radius) {
      return key;
    }
  }
  return null;
}

export function hitTestGroupScaleHandle(
  point: { x: number; y: number },
  bounds: Bounds,
  zoom: number
): ResizeHandle | null {
  const handles = getResizeHandlePositions(bounds, 0);
  const radius = 10 / zoom;
  for (const key of ["nw", "ne", "sw", "se"] as ResizeHandle[]) {
    const h = handles[key];
    if (Math.hypot(point.x - h.x, point.y - h.y) <= radius) {
      return key;
    }
  }
  return null;
}

export function hitTestConnectorEndpoint(
  point: { x: number; y: number },
  el: BoardElement,
  zoom: number
): EndpointHandle | null {
  if (el.type !== "line" && el.type !== "arrow") return null;
  const radius = 10 / zoom;
  const startDist = Math.hypot(point.x - el.x, point.y - el.y);
  const endDist = Math.hypot(point.x - (el.x + el.width), point.y - (el.y + el.height));
  if (startDist <= radius && startDist <= endDist) return "start";
  if (endDist <= radius) return "end";
  return null;
}

/**
 * Computes a uniform aspect-ratio-preserving scale factor and new bounds
 * anchored at the opposite corner of the dragged handle.
 */
export function computeProportionalScale(
  origBounds: Bounds,
  handle: ResizeHandle,
  localPointer: { x: number; y: number },
  minScale = 0.2,
  maxScale = 6
): { factor: number; bounds: Bounds; anchor: { x: number; y: number } } {
  const w = Math.max(8, origBounds.width);
  const h = Math.max(8, origBounds.height);

  const anchorX = handle === "nw" || handle === "sw" ? origBounds.x + w : origBounds.x;
  const anchorY = handle === "nw" || handle === "ne" ? origBounds.y + h : origBounds.y;

  const signX = handle === "nw" || handle === "sw" ? -1 : 1;
  const signY = handle === "nw" || handle === "ne" ? -1 : 1;

  const dx = (localPointer.x - anchorX) * signX;
  const dy = (localPointer.y - anchorY) * signY;

  const fx = dx / w;
  const fy = dy / h;
  // Project onto diagonal direction for smooth intuitive proportional scaling
  const rawFactor = Math.max(fx, fy);
  const factor = Math.max(minScale, Math.min(maxScale, rawFactor));

  const nw = w * factor;
  const nh = h * factor;
  const nx = signX < 0 ? anchorX - nw : anchorX;
  const ny = signY < 0 ? anchorY - nh : anchorY;

  return {
    factor,
    bounds: { x: nx, y: ny, width: nw, height: nh },
    anchor: { x: anchorX, y: anchorY },
  };
}

/**
 * Applies a uniform proportional scale to a single element relative to an anchor point.
 * Strictly preserves aspect ratio for all element types including LaTeX math cards.
 */
export function applyProportionalScaleToElement(
  origEl: BoardElement,
  origBounds: Bounds,
  factor: number,
  anchor: { x: number; y: number },
  isSingleRotated = false
): BoardElement {
  const now = Date.now();

  if (origEl.type === "line" || origEl.type === "arrow") {
    const sx = anchor.x + (origEl.x - anchor.x) * factor;
    const sy = anchor.y + (origEl.y - anchor.y) * factor;
    const ex = anchor.x + (origEl.x + origEl.width - anchor.x) * factor;
    const ey = anchor.y + (origEl.y + origEl.height - anchor.y) * factor;
    return {
      ...origEl,
      x: sx,
      y: sy,
      width: ex - sx,
      height: ey - sy,
      strokeWidth: Math.max(1, Math.min(12, Number(((origEl.strokeWidth ?? 2) * factor).toFixed(2)))),
      updatedAt: now,
    };
  }

  // Compute new top-left & dimensions
  let nx: number;
  let ny: number;
  const nw = origBounds.width * factor;
  const nh = origBounds.height * factor;

  if (isSingleRotated && origEl.angle) {
    // Keep the rotated anchor corner stationary in world space!
    const oldCx = origBounds.x + origBounds.width / 2;
    const oldCy = origBounds.y + origBounds.height / 2;
    const worldAnchor = rotatePoint(anchor.x, anchor.y, oldCx, oldCy, origEl.angle);

    // Local offset from anchor to new center
    const localNewCenterX = anchor.x + (oldCx - anchor.x) * factor;
    const localNewCenterY = anchor.y + (oldCy - anchor.y) * factor;
    const vecX = localNewCenterX - anchor.x;
    const vecY = localNewCenterY - anchor.y;
    const cos = Math.cos(origEl.angle);
    const sin = Math.sin(origEl.angle);
    const newCx = worldAnchor.x + vecX * cos - vecY * sin;
    const newCy = worldAnchor.y + vecX * sin + vecY * cos;
    nx = newCx - nw / 2;
    ny = newCy - nh / 2;
  } else {
    nx = anchor.x + (origBounds.x - anchor.x) * factor;
    ny = anchor.y + (origBounds.y - anchor.y) * factor;
  }

  if (origEl.type === "math") {
    const baseScale = origEl.scale ?? 1;
    const nextScale = Math.max(0.25, Math.min(6, Number((baseScale * factor).toFixed(3))));
    return {
      ...origEl,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      scale: nextScale,
      updatedAt: now,
    };
  }

  if (origEl.type === "text") {
    const nextFont = Math.max(8, Math.min(180, Math.round((origEl.fontSize || 24) * factor)));
    return {
      ...origEl,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      fontSize: nextFont,
      updatedAt: now,
    };
  }

  if (origEl.type === "pencil") {
    const pts = origEl.points.map(
      ([px, py]) => [anchor.x + (px - anchor.x) * factor, anchor.y + (py - anchor.y) * factor] as [number, number]
    );
    return {
      ...origEl,
      x: nx,
      y: ny,
      width: nw,
      height: nh,
      points: pts,
      strokeWidth: Math.max(1, Math.min(12, Number(((origEl.strokeWidth ?? 2) * factor).toFixed(2)))),
      updatedAt: now,
    };
  }

  if (origEl.type === "frame") {
    return {
      ...origEl,
      x: nx,
      y: ny,
      width: Math.max(140, nw),
      height: Math.max(56, nh),
      expandedHeight: origEl.collapsed
        ? Math.max(100, (origEl.expandedHeight || 220) * factor)
        : Math.max(100, nh),
      updatedAt: now,
    };
  }

  return {
    ...origEl,
    x: nx,
    y: ny,
    width: nw,
    height: nh,
    strokeWidth: Math.max(1, Math.min(12, Number(((origEl.strokeWidth ?? 2) * factor).toFixed(2)))),
    updatedAt: now,
  };
}

export function snapValue(val: number, enabled: boolean, grid = 24): number {
  return enabled ? Math.round(val / grid) * grid : val;
}
