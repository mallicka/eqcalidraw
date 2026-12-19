import type { BoardElement, Bounds, FrameElement } from "../types";
import { getElementBounds, getElementCenter, unrotatePoint, type MathSizeLookup } from "./geometry";
import { recomputeBoundConnectors } from "./anchors";

export const FRAME_HEADER_HEIGHT = 38;
export const FRAME_COLLAPSED_HEIGHT = 64;

/**
 * Returns the set of element IDs hidden because they belong to a collapsed Frame.
 */
export function getHiddenElementIds(elements: BoardElement[]): Set<string> {
  const hidden = new Set<string>();
  const collapsedFrames = elements.filter(
    (el): el is FrameElement => el.type === "frame" && el.collapsed
  );
  if (collapsedFrames.length === 0) return hidden;

  for (const frame of collapsedFrames) {
    const memberSet = new Set<string>(frame.childIds || []);
    for (const el of elements) {
      if (el.id !== frame.id && el.frameId === frame.id) {
        memberSet.add(el.id);
      }
    }
    for (const id of memberSet) {
      hidden.add(id);
    }
    // Also hide internal connectors whose BOTH ends are bound to members of this collapsed frame
    for (const el of elements) {
      if ((el.type === "arrow" || el.type === "line") && el.startBinding && el.endBinding) {
        if (memberSet.has(el.startBinding.elementId) && memberSet.has(el.endBinding.elementId)) {
          hidden.add(el.id);
        }
      }
    }
  }

  return hidden;
}

/**
 * Finds all non-frame elements whose center lies within a frame's expanded bounding box.
 */
export function findChildrenInsideFrame(
  frame: FrameElement,
  elements: BoardElement[],
  mathSizeLookup?: MathSizeLookup
): string[] {
  const fb = getElementBounds(frame);
  const fullHeight = frame.collapsed ? Math.max(frame.expandedHeight || 160, fb.height) : fb.height;
  const expandedBox: Bounds = { x: fb.x, y: fb.y, width: fb.width, height: fullHeight };
  const cx = expandedBox.x + expandedBox.width / 2;
  const cy = expandedBox.y + expandedBox.height / 2;
  const angle = frame.angle || 0;

  const found: string[] = [];
  for (const el of elements) {
    if (el.id === frame.id || el.type === "frame") continue;
    const center = getElementCenter(el, mathSizeLookup);
    const local = angle ? unrotatePoint(center.x, center.y, cx, cy, angle) : center;
    if (
      local.x >= expandedBox.x &&
      local.x <= expandedBox.x + expandedBox.width &&
      local.y >= expandedBox.y &&
      local.y <= expandedBox.y + expandedBox.height
    ) {
      found.push(el.id);
    }
  }
  return found;
}

/**
 * Collects all member IDs of a frame (explicit childIds + frameId references).
 */
export function getFrameMemberIds(frame: FrameElement, elements: BoardElement[]): string[] {
  const set = new Set<string>(frame.childIds || []);
  for (const el of elements) {
    if (el.id !== frame.id && el.frameId === frame.id) {
      set.add(el.id);
    }
  }
  // Keep only IDs that still exist
  const existing = new Set(elements.map((e) => e.id));
  return Array.from(set).filter((id) => existing.has(id) && id !== frame.id);
}

/**
 * Creates a new Frame wrapping the given target element IDs and places it behind them.
 */
export function createFrameAroundElements(
  targetIds: string[],
  elements: BoardElement[],
  newId: string,
  mathSizeLookup?: MathSizeLookup,
  title = "Proof Step"
): { elements: BoardElement[]; frame: FrameElement } | null {
  const targets = elements.filter((el) => targetIds.includes(el.id) && el.type !== "frame");
  if (targets.length === 0) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of targets) {
    const b = getElementBounds(el, mathSizeLookup);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }

  const padX = 28;
  const padTop = FRAME_HEADER_HEIGHT + 20;
  const padBottom = 26;
  const width = Math.max(240, maxX - minX + padX * 2);
  const height = Math.max(140, maxY - minY + padTop + padBottom);
  const childIds = targets.map((t) => t.id);

  const frame: FrameElement = {
    id: newId,
    type: "frame",
    x: minX - padX,
    y: minY - padTop,
    width,
    height,
    expandedHeight: height,
    collapsed: false,
    title,
    summary: `${childIds.length} ${childIds.length === 1 ? "item" : "items"}`,
    childIds,
    strokeColor: "#818cf8",
    fillColor: "transparent",
    fillStyle: "none",
    strokeWidth: 1.8,
    roughness: 0.6,
    seed: Math.floor(Math.random() * 2_000_000_000) + 1,
    updatedAt: Date.now(),
  };

  // Place frame right before the earliest child so it renders behind all children
  const firstChildIdx = elements.findIndex((e) => childIds.includes(e.id));
  const updated = elements.map((el) =>
    childIds.includes(el.id) ? { ...el, frameId: frame.id, updatedAt: Date.now() } : el
  );
  const insertAt = firstChildIdx >= 0 ? firstChildIdx : updated.length;
  updated.splice(insertAt, 0, frame);

  return { elements: recomputeBoundConnectors(updated, mathSizeLookup), frame };
}

/**
 * Collapses or expands a frame, saving/restoring expandedHeight and updating connectors.
 */
export function toggleFrameCollapse(
  frameId: string,
  elements: BoardElement[],
  mathSizeLookup?: MathSizeLookup
): BoardElement[] {
  const frame = elements.find((e): e is FrameElement => e.id === frameId && e.type === "frame");
  if (!frame) return elements;

  let next: BoardElement[];

  if (frame.collapsed) {
    // Expand: restore original height
    const restoredH = Math.max(120, frame.expandedHeight || 220);
    next = elements.map((el) =>
      el.id === frameId && el.type === "frame"
        ? { ...el, collapsed: false, height: restoredH, updatedAt: Date.now() }
        : el
    );
  } else {
    // Collapse: capture current members (explicit + spatially contained) & shrink to summary card
    const explicit = getFrameMemberIds(frame, elements);
    const spatial = findChildrenInsideFrame(frame, elements, mathSizeLookup);
    const allChildIds = Array.from(new Set([...explicit, ...spatial]));
    const expandedH = Math.max(120, Math.abs(frame.height));

    next = elements.map((el) => {
      if (el.id === frameId && el.type === "frame") {
        return {
          ...el,
          collapsed: true,
          expandedHeight: expandedH,
          height: FRAME_COLLAPSED_HEIGHT,
          childIds: allChildIds,
          updatedAt: Date.now(),
        };
      }
      if (allChildIds.includes(el.id)) {
        return { ...el, frameId: frameId };
      }
      return el;
    });
  }

  return recomputeBoundConnectors(next, mathSizeLookup);
}

/**
 * Translates a frame and all of its children (whether expanded or collapsed) by (dx, dy).
 */
export function moveFrameWithChildren(
  frameId: string,
  dx: number,
  dy: number,
  elements: BoardElement[],
  mathSizeLookup?: MathSizeLookup
): BoardElement[] {
  const frame = elements.find((e): e is FrameElement => e.id === frameId && e.type === "frame");
  if (!frame || (dx === 0 && dy === 0)) return elements;

  const memberIds = new Set(getFrameMemberIds(frame, elements));
  const now = Date.now();

  const moved = elements.map((el) => {
    if (el.id === frameId) {
      return { ...el, x: el.x + dx, y: el.y + dy, updatedAt: now };
    }
    if (memberIds.has(el.id)) {
      if (el.type === "pencil") {
        return {
          ...el,
          x: el.x + dx,
          y: el.y + dy,
          points: el.points.map(([px, py]) => [px + dx, py + dy] as [number, number]),
          updatedAt: now,
        };
      }
      return { ...el, x: el.x + dx, y: el.y + dy, updatedAt: now };
    }
    return el;
  });

  return recomputeBoundConnectors(moved, mathSizeLookup);
}

export function getFrameToggleButtonRect(frame: FrameElement): Bounds {
  const b = getElementBounds(frame);
  return {
    x: b.x + b.width - 30,
    y: b.y + 7,
    width: 22,
    height: 22,
  };
}

export function getFrameEditButtonRect(frame: FrameElement): Bounds {
  const b = getElementBounds(frame);
  return {
    x: b.x + b.width - 56,
    y: b.y + 7,
    width: 22,
    height: 22,
  };
}

export function hitTestFrameHeaderButton(
  worldPoint: { x: number; y: number },
  frame: FrameElement
): "toggle" | "edit" | null {
  const b = getElementBounds(frame);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const local = frame.angle ? unrotatePoint(worldPoint.x, worldPoint.y, cx, cy, frame.angle) : worldPoint;

  const toggleRect = getFrameToggleButtonRect(frame);
  if (
    local.x >= toggleRect.x - 3 &&
    local.x <= toggleRect.x + toggleRect.width + 3 &&
    local.y >= toggleRect.y - 3 &&
    local.y <= toggleRect.y + toggleRect.height + 3
  ) {
    return "toggle";
  }

  const editRect = getFrameEditButtonRect(frame);
  if (
    local.x >= editRect.x - 3 &&
    local.x <= editRect.x + editRect.width + 3 &&
    local.y >= editRect.y - 3 &&
    local.y <= editRect.y + editRect.height + 3
  ) {
    return "edit";
  }

  return null;
}
