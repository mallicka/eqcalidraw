import type { BoardElement, Bounds, Camera, ResizeHandle } from "../types";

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

export function getElementBounds(
  el: BoardElement,
  mathSizeLookup?: (id: string) => { width: number; height: number } | null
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
    return {
      x: el.x,
      y: el.y,
      width: measured ? measured.width : Math.max(120, el.width || 200),
      height: measured ? measured.height : Math.max(44, el.height || 60),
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

function distToSegment(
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
  mathSizeLookup?: (id: string) => { width: number; height: number } | null
): boolean {
  const tolerance = 10;
  if (el.type === "line" || el.type === "arrow") {
    return distToSegment(point.x, point.y, el.x, el.y, el.x + el.width, el.y + el.height) <= tolerance;
  }
  if (el.type === "pencil" && el.points && el.points.length > 0) {
    if (el.points.length === 1) {
      return Math.hypot(point.x - el.points[0][0], point.y - el.points[0][1]) <= tolerance;
    }
    for (let i = 1; i < el.points.length; i++) {
      const [x1, y1] = el.points[i - 1];
      const [x2, y2] = el.points[i];
      if (distToSegment(point.x, point.y, x1, y1, x2, y2) <= tolerance) return true;
    }
    return false;
  }
  const b = getElementBounds(el, mathSizeLookup);
  const pad = 8;
  return (
    point.x >= b.x - pad &&
    point.x <= b.x + b.width + pad &&
    point.y >= b.y - pad &&
    point.y <= b.y + b.height + pad
  );
}

export function doesElementIntersectBox(
  el: BoardElement,
  box: Bounds,
  mathSizeLookup?: (id: string) => { width: number; height: number } | null
): boolean {
  const b = getElementBounds(el, mathSizeLookup);
  return !(
    b.x > box.x + box.width ||
    b.x + b.width < box.x ||
    b.y > box.y + box.height ||
    b.y + b.height < box.y
  );
}

export function getResizeHandlePositions(b: Bounds): Record<ResizeHandle, { x: number; y: number }> {
  return {
    nw: { x: b.x - 4, y: b.y - 4 },
    ne: { x: b.x + b.width + 4, y: b.y - 4 },
    sw: { x: b.x - 4, y: b.y + b.height + 4 },
    se: { x: b.x + b.width + 4, y: b.y + b.height + 4 },
  };
}

export function hitTestResizeHandle(
  point: { x: number; y: number },
  el: BoardElement,
  zoom: number
): ResizeHandle | null {
  if (el.type === "math" || el.type === "pencil" || el.type === "text") return null;
  const b = getElementBounds(el);
  const handles = getResizeHandlePositions(b);
  const radius = 8 / zoom;
  for (const key of ["nw", "ne", "sw", "se"] as ResizeHandle[]) {
    const h = handles[key];
    if (Math.abs(point.x - h.x) <= radius && Math.abs(point.y - h.y) <= radius) {
      return key;
    }
  }
  return null;
}

export function snapValue(val: number, enabled: boolean, grid = 24): number {
  return enabled ? Math.round(val / grid) * grid : val;
}
