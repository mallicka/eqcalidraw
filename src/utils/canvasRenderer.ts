import rough from "roughjs";
import type { RoughCanvas } from "roughjs/bin/canvas";
import type { Options as RoughOptions } from "roughjs/bin/core";
import { scaleLinear } from "d3-scale";
import type { AppTheme, BoardElement, Bounds, Camera, FrameElement, PlotElement, ToolType } from "../types";
import { compileMathExpression } from "./mathEval";
import {
  formatAngleDegrees,
  getElementBounds,
  getResizeHandlePositions,
  getRotationHandlePosition,
  getSelectionBounds,
  type MathSizeLookup,
} from "./geometry";
import { getCardinalAnchorPoints, type SnapCandidate } from "./anchors";
import {
  FRAME_HEADER_HEIGHT,
  getFrameEditButtonRect,
  getFrameMemberIds,
  getFrameToggleButtonRect,
  getHiddenElementIds,
} from "./frames";

export function renderPlotElement(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  el: PlotElement,
  px: number,
  py: number,
  pw: number,
  ph: number,
  roughOpts: RoughOptions,
  theme: AppTheme
): void {
  ctx.save();
  const pad = 26;
  const plotInnerW = Math.max(40, pw - pad * 2);
  const plotInnerH = Math.max(40, ph - pad * 2);
  const originX = px + pad;
  const originY = py + pad;

  const isDark = theme === "dark";
  ctx.fillStyle = isDark ? "rgba(15, 15, 23, 0.9)" : "rgba(255, 255, 255, 0.94)";
  ctx.strokeStyle = isDark ? "#2d2d42" : "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 12);
  ctx.fill();
  ctx.stroke();

  const xMin = Number.isFinite(el.xMin) ? el.xMin : -6;
  const xMax = Number.isFinite(el.xMax) && el.xMax > xMin ? el.xMax : xMin + 12;
  const yMin = Number.isFinite(el.yMin) ? el.yMin : -3;
  const yMax = Number.isFinite(el.yMax) && el.yMax > yMin ? el.yMax : yMin + 6;

  const xScale = scaleLinear().domain([xMin, xMax]).range([originX, originX + plotInnerW]);
  const yScale = scaleLinear().domain([yMin, yMax]).range([originY + plotInnerH, originY]);

  if (el.showGrid !== false) {
    ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(15, 23, 42, 0.08)";
    ctx.lineWidth = 1;
    for (const tx of xScale.ticks(6)) {
      const gx = xScale(tx);
      ctx.beginPath();
      ctx.moveTo(gx, originY);
      ctx.lineTo(gx, originY + plotInnerH);
      ctx.stroke();
    }
    for (const ty of yScale.ticks(5)) {
      const gy = yScale(ty);
      ctx.beginPath();
      ctx.moveTo(originX, gy);
      ctx.lineTo(originX + plotInnerW, gy);
      ctx.stroke();
    }
  }

  const axisColor = isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(51, 65, 85, 0.5)";
  ctx.strokeStyle = axisColor;
  ctx.lineWidth = 1.4;
  if (yMin <= 0 && yMax >= 0) {
    const y0 = yScale(0);
    ctx.beginPath();
    ctx.moveTo(originX, y0);
    ctx.lineTo(originX + plotInnerW, y0);
    ctx.stroke();
  }
  if (xMin <= 0 && xMax >= 0) {
    const x0 = xScale(0);
    ctx.beginPath();
    ctx.moveTo(x0, originY);
    ctx.lineTo(x0, originY + plotInnerH);
    ctx.stroke();
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(originX, originY, plotInnerW, plotInnerH);
  ctx.clip();

  const fn = compileMathExpression(el.expr || "sin(x)");
  if (fn) {
    const samples = Math.max(80, Math.min(260, Math.round(plotInnerW)));
    const segments: [number, number][][] = [];
    let current: [number, number][] = [];
    const ySpan = yMax - yMin;

    for (let i = 0; i <= samples; i++) {
      const x = xMin + (i / samples) * (xMax - xMin);
      const y = fn(x);
      if (y === null || !Number.isFinite(y) || Math.abs(y) > Math.max(Math.abs(yMin), Math.abs(yMax)) + ySpan * 4) {
        if (current.length > 1) segments.push(current);
        current = [];
        continue;
      }
      const sx = xScale(x);
      const sy = yScale(y);
      if (current.length > 0) {
        const prev = current[current.length - 1];
        if (Math.abs(sy - prev[1]) > plotInnerH * 1.5) {
          if (current.length > 1) segments.push(current);
          current = [[sx, sy]];
          continue;
        }
      }
      current.push([sx, sy]);
    }
    if (current.length > 1) segments.push(current);

    if (el.plotStyle === "sketch") {
      for (const seg of segments) {
        const step = Math.max(1, Math.floor(seg.length / 45));
        const pts: [number, number][] = [];
        for (let i = 0; i < seg.length; i += step) pts.push(seg[i]);
        if (pts[pts.length - 1] !== seg[seg.length - 1]) pts.push(seg[seg.length - 1]);
        if (pts.length >= 2) {
          rc.linearPath(pts, {
            ...roughOpts,
            stroke: el.strokeColor || "#34d399",
            strokeWidth: el.strokeWidth || 2,
            roughness: Math.min(1.3, roughOpts.roughness ?? 1.1),
          });
        }
      }
    } else {
      ctx.strokeStyle = el.strokeColor || "#34d399";
      ctx.lineWidth = (el.strokeWidth || 2) + 0.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const seg of segments) {
        ctx.beginPath();
        ctx.moveTo(seg[0][0], seg[0][1]);
        for (let i = 1; i < seg.length; i++) {
          ctx.lineTo(seg[i][0], seg[i][1]);
        }
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  ctx.fillStyle = isDark ? "rgba(226, 232, 240, 0.85)" : "rgba(15, 23, 42, 0.85)";
  ctx.font = '600 12px "Fira Code", monospace';
  ctx.fillText(`f(x) = ${el.expr}`, originX + 4, originY - 8);

  ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.65)" : "rgba(71, 85, 105, 0.7)";
  ctx.font = '10px "Fira Code", monospace';
  ctx.fillText(`[${xMin}, ${xMax}] × [${yMin}, ${yMax}]`, originX + 4, py + ph - 8);

  ctx.restore();
}

export function renderFrameElement(
  ctx: CanvasRenderingContext2D,
  el: FrameElement,
  allElements: BoardElement[],
  theme: AppTheme
): void {
  const b = getElementBounds(el);
  const isDark = theme === "dark";
  const accent = el.strokeColor || "#818cf8";
  const memberCount = getFrameMemberIds(el, allElements).length;

  ctx.save();

  // Frame body
  ctx.fillStyle = el.collapsed
    ? isDark ? "rgba(30, 27, 56, 0.92)" : "rgba(238, 242, 255, 0.96)"
    : isDark ? "rgba(17, 20, 34, 0.55)" : "rgba(241, 245, 249, 0.65)";
  ctx.strokeStyle = accent;
  ctx.lineWidth = el.collapsed ? 2 : 1.6;
  if (!el.collapsed) {
    ctx.setLineDash([7, 5]);
  }
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.width, b.height, 14);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  // Header bar background
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.width, Math.min(FRAME_HEADER_HEIGHT, b.height), [14, 14, el.collapsed ? 14 : 0, el.collapsed ? 14 : 0]);
  ctx.fillStyle = isDark ? "rgba(99, 102, 241, 0.16)" : "rgba(99, 102, 241, 0.12)";
  ctx.fill();
  ctx.restore();

  if (!el.collapsed) {
    ctx.beginPath();
    ctx.moveTo(b.x, b.y + FRAME_HEADER_HEIGHT);
    ctx.lineTo(b.x + b.width, b.y + FRAME_HEADER_HEIGHT);
    ctx.strokeStyle = isDark ? "rgba(129, 140, 248, 0.28)" : "rgba(99, 102, 241, 0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Step badge dot
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(b.x + 16, b.y + 19, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Title text
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x + 26, b.y + 4, Math.max(40, b.width - 90), 30);
  ctx.clip();
  ctx.fillStyle = isDark ? "#e2e8f0" : "#1e293b";
  ctx.font = '600 13px Inter, system-ui, sans-serif';
  ctx.textBaseline = "middle";
  ctx.fillText(el.title || "Proof Step", b.x + 28, b.y + 19);
  ctx.restore();

  // Collapsed summary row + item count pill
  if (el.collapsed) {
    const countLabel = `${memberCount} ${memberCount === 1 ? "item" : "items"}`;
    const summaryText = el.summary && el.summary !== countLabel
      ? `${el.summary} · ${countLabel}`
      : `Collapsed derivation · ${countLabel}`;
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x + 14, b.y + 34, Math.max(40, b.width - 28), 26);
    ctx.clip();
    ctx.fillStyle = isDark ? "#a5b4fc" : "#4338ca";
    ctx.font = '500 11.5px "Fira Code", monospace';
    ctx.textBaseline = "middle";
    ctx.fillText(summaryText, b.x + 16, b.y + 48);
    ctx.restore();
  } else if (memberCount > 0) {
    // Subtle item count badge in header when expanded
    const badge = `${memberCount}`;
    ctx.font = '600 10px "Fira Code", monospace';
    const bw = Math.max(20, ctx.measureText(badge).width + 10);
    const bx = b.x + b.width - 62 - bw;
    if (bx > b.x + 100) {
      ctx.fillStyle = isDark ? "rgba(99, 102, 241, 0.25)" : "rgba(99, 102, 241, 0.16)";
      ctx.beginPath();
      ctx.roundRect(bx, b.y + 10, bw, 17, 8);
      ctx.fill();
      ctx.fillStyle = isDark ? "#c7d2fe" : "#3730a3";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, bx + bw / 2, b.y + 19);
      ctx.textAlign = "left";
    }
  }

  // Edit button (✎)
  const editRect = getFrameEditButtonRect(el);
  ctx.fillStyle = isDark ? "rgba(15, 23, 42, 0.65)" : "rgba(255, 255, 255, 0.85)";
  ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.35)" : "rgba(100, 116, 139, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(editRect.x, editRect.y, editRect.width, editRect.height, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isDark ? "#cbd5e1" : "#475569";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("✎", editRect.x + editRect.width / 2, editRect.y + editRect.height / 2 + 0.5);

  // Collapse / Expand chevron button (▾ / ▸)
  const toggleRect = getFrameToggleButtonRect(el);
  ctx.fillStyle = isDark ? "rgba(99, 102, 241, 0.28)" : "rgba(99, 102, 241, 0.18)";
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(toggleRect.x, toggleRect.y, toggleRect.width, toggleRect.height, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isDark ? "#e0e7ff" : "#312e81";
  ctx.font = "bold 12px sans-serif";
  ctx.fillText(
    el.collapsed ? "▸" : "▾",
    toggleRect.x + toggleRect.width / 2,
    toggleRect.y + toggleRect.height / 2 + 0.5
  );
  ctx.textAlign = "left";

  ctx.restore();
}

function renderFallbackShape(ctx: CanvasRenderingContext2D, el: BoardElement): void {
  ctx.save();
  ctx.strokeStyle = el.strokeColor || "#818cf8";
  ctx.lineWidth = el.strokeWidth || 2;
  const normX = el.width < 0 ? el.x + el.width : el.x;
  const normY = el.height < 0 ? el.y + el.height : el.y;
  const normW = Math.max(2, Math.abs(el.width || 0));
  const normH = Math.max(2, Math.abs(el.height || 0));

  if (el.type === "rectangle") {
    ctx.strokeRect(normX, normY, normW, normH);
  } else if (el.type === "diamond") {
    ctx.beginPath();
    ctx.moveTo(normX + normW / 2, normY);
    ctx.lineTo(normX + normW, normY + normH / 2);
    ctx.lineTo(normX + normW / 2, normY + normH);
    ctx.lineTo(normX, normY + normH / 2);
    ctx.closePath();
    ctx.stroke();
  } else if (el.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(normX + normW / 2, normY + normH / 2, normW / 2, normH / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (el.type === "line" || el.type === "arrow") {
    ctx.beginPath();
    ctx.moveTo(el.x, el.y);
    ctx.lineTo(el.x + el.width, el.y + el.height);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderBoardElement(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  el: BoardElement,
  theme: AppTheme,
  allElements: BoardElement[] = []
): void {
  if (el.type === "math") return;

  const angle = el.type === "line" || el.type === "arrow" ? 0 : (el.angle || 0);
  const b = getElementBounds(el);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;

  ctx.save();
  if (angle) {
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }

  if (el.type === "frame") {
    renderFrameElement(ctx, el, allElements, theme);
    ctx.restore();
    return;
  }

  if (el.type === "text") {
    const fontSize = el.fontSize || 26;
    ctx.fillStyle = el.strokeColor || (theme === "dark" ? "#e2e8f0" : "#0f172a");
    ctx.font = `600 ${fontSize}px "Caveat", cursive`;
    ctx.textBaseline = "top";
    const lines = (el.text || "").split("\n");
    lines.forEach((line, idx) => {
      ctx.fillText(line, el.x, el.y + idx * fontSize * 1.25);
    });
    ctx.restore();
    return;
  }

  const roughOpts: RoughOptions = {
    stroke: el.strokeColor || "#818cf8",
    strokeWidth: el.strokeWidth ?? 2,
    roughness: el.roughness ?? 1.5,
    bowing: 1.0,
    seed: el.seed || 42,
  };

  if (el.fillColor && el.fillColor !== "transparent" && el.fillStyle && el.fillStyle !== "none") {
    roughOpts.fill = el.fillColor;
    roughOpts.fillStyle = el.fillStyle;
  }

  if (el.type === "plot") {
    const normX = el.width < 0 ? el.x + el.width : el.x;
    const normY = el.height < 0 ? el.y + el.height : el.y;
    const normW = Math.max(120, Math.abs(el.width || 340));
    const normH = Math.max(90, Math.abs(el.height || 240));
    renderPlotElement(ctx, rc, el, normX, normY, normW, normH, roughOpts, theme);
    ctx.restore();
    return;
  }

  try {
    const normX = el.width < 0 ? el.x + el.width : el.x;
    const normY = el.height < 0 ? el.y + el.height : el.y;
    const normW = Math.max(2, Math.abs(el.width || 0));
    const normH = Math.max(2, Math.abs(el.height || 0));

    if (el.type === "rectangle") {
      rc.rectangle(normX, normY, normW, normH, roughOpts);
    } else if (el.type === "diamond") {
      const dcx = normX + normW / 2;
      const dcy = normY + normH / 2;
      rc.polygon(
        [
          [dcx, normY],
          [normX + normW, dcy],
          [dcx, normY + normH],
          [normX, dcy],
        ],
        roughOpts
      );
    } else if (el.type === "ellipse") {
      rc.ellipse(normX + normW / 2, normY + normH / 2, normW, normH, roughOpts);
    } else if (el.type === "line") {
      rc.line(el.x, el.y, el.x + el.width, el.y + el.height, roughOpts);
    } else if (el.type === "arrow") {
      rc.line(el.x, el.y, el.x + el.width, el.y + el.height, roughOpts);
      const arrowAngle = Math.atan2(el.height, el.width);
      const headlen = 16;
      const endX = el.x + el.width;
      const endY = el.y + el.height;
      rc.line(
        endX,
        endY,
        endX - headlen * Math.cos(arrowAngle - Math.PI / 6),
        endY - headlen * Math.sin(arrowAngle - Math.PI / 6),
        roughOpts
      );
      rc.line(
        endX,
        endY,
        endX - headlen * Math.cos(arrowAngle + Math.PI / 6),
        endY - headlen * Math.sin(arrowAngle + Math.PI / 6),
        roughOpts
      );
    } else if (el.type === "pencil" && el.points && el.points.length > 0) {
      if (el.points.length === 1) {
        rc.circle(el.points[0][0], el.points[0][1], el.strokeWidth || 2, roughOpts);
      } else if (el.points.length === 2) {
        rc.line(el.points[0][0], el.points[0][1], el.points[1][0], el.points[1][1], roughOpts);
      } else {
        rc.curve(el.points, roughOpts);
      }
    }
  } catch {
    renderFallbackShape(ctx, el);
  }

  ctx.restore();
}

export function renderWorkspaceCanvas(params: {
  canvas: HTMLCanvasElement;
  elements: BoardElement[];
  draftElement: BoardElement | null;
  selectedIds: string[];
  marqueeBox: Bounds | null;
  camera: Camera;
  theme: AppTheme;
  tool?: ToolType;
  activeSnap?: SnapCandidate | null;
  rotatingAngle?: { angle: number; x: number; y: number } | null;
  mathSizeLookup?: MathSizeLookup;
}): void {
  const {
    canvas,
    elements,
    draftElement,
    selectedIds,
    marqueeBox,
    camera,
    theme,
    tool = "select",
    activeSnap = null,
    rotatingAngle = null,
    mathSizeLookup,
  } = params;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const rc = rough.canvas(canvas);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  ctx.save();
  const dpr = window.devicePixelRatio || 1;
  ctx.scale(dpr, dpr);
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  const hiddenIds = getHiddenElementIds(elements);
  const items = draftElement ? [...elements, draftElement] : elements;

  // Render frames first (background layer), then all other visible elements
  for (const el of items) {
    if (hiddenIds.has(el.id)) continue;
    if (el.type === "frame") {
      renderBoardElement(ctx, rc, el, theme, elements);
    }
  }
  for (const el of items) {
    if (hiddenIds.has(el.id)) continue;
    if (el.type !== "frame") {
      renderBoardElement(ctx, rc, el, theme, elements);
    }
  }

  // Magnetic snap anchor dots when drawing or dragging a connector
  if (activeSnap) {
    const snapEl = elements.find((e) => e.id === activeSnap.elementId);
    if (snapEl && !hiddenIds.has(snapEl.id)) {
      const cardinals = getCardinalAnchorPoints(snapEl, mathSizeLookup);
      ctx.save();
      for (const pt of cardinals) {
        const isHot = activeSnap.anchor === pt.anchor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (isHot ? 6 : 4) / camera.zoom, 0, Math.PI * 2);
        ctx.fillStyle = isHot ? "#38bdf8" : "rgba(56, 189, 248, 0.35)";
        ctx.strokeStyle = "#e0f2fe";
        ctx.lineWidth = 1.6 / camera.zoom;
        ctx.fill();
        ctx.stroke();
      }
      // Highlight exact snapped point (including "auto" perimeter point)
      ctx.beginPath();
      ctx.arc(activeSnap.x, activeSnap.y, 7.5 / camera.zoom, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(56, 189, 248, 0.3)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(activeSnap.x, activeSnap.y, 4.5 / camera.zoom, 0, Math.PI * 2);
      ctx.fillStyle = "#38bdf8";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8 / camera.zoom;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  const isScaleMode = tool === "scale";
  const accentStroke = isScaleMode ? "#10b981" : "#818cf8";
  const visibleSelected = elements.filter((e) => selectedIds.includes(e.id) && !hiddenIds.has(e.id));

  // Selection outlines, resize/scale handles, rotation handle, and connector endpoint handles
  if (visibleSelected.length > 0) {
    for (const item of visibleSelected) {
      const b = getElementBounds(item, mathSizeLookup);
      const angle = item.type === "line" || item.type === "arrow" ? 0 : (item.angle || 0);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;

      // Selection dashed box (drawn in rotated frame)
      if (item.type !== "math" || isScaleMode || visibleSelected.length === 1) {
        ctx.save();
        if (angle) {
          ctx.translate(cx, cy);
          ctx.rotate(angle);
          ctx.translate(-cx, -cy);
        }
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 1.5 / camera.zoom;
        ctx.setLineDash([5 / camera.zoom, 5 / camera.zoom]);
        ctx.strokeRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8);
        ctx.restore();
      }

      if (visibleSelected.length === 1) {
        // Connector start/end endpoint handles for line/arrow
        if (item.type === "line" || item.type === "arrow") {
          const r = 5.5 / camera.zoom;
          const pts = [
            { x: item.x, y: item.y, bound: Boolean(item.startBinding) },
            { x: item.x + item.width, y: item.y + item.height, bound: Boolean(item.endBinding) },
          ];
          ctx.save();
          for (const pt of pts) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
            ctx.fillStyle = pt.bound ? "#38bdf8" : (theme === "dark" ? "#0f172a" : "#ffffff");
            ctx.strokeStyle = pt.bound ? "#e0f2fe" : accentStroke;
            ctx.lineWidth = 1.8 / camera.zoom;
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        } else {
          // Corner resize / scale handles
          const canShowCorners =
            isScaleMode ||
            (item.type !== "pencil" && !(item.type === "frame" && item.collapsed));

          if (canShowCorners) {
            const handles = getResizeHandlePositions(b, angle);
            const sz = (isScaleMode ? 8.5 : 7) / camera.zoom;
            ctx.save();
            ctx.fillStyle = isScaleMode ? "#10b981" : (theme === "dark" ? "#0f172a" : "#ffffff");
            ctx.strokeStyle = isScaleMode ? "#ecfdf5" : accentStroke;
            ctx.lineWidth = 1.8 / camera.zoom;
            for (const h of Object.values(handles)) {
              ctx.save();
              ctx.translate(h.x, h.y);
              if (angle) ctx.rotate(angle);
              ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
              ctx.strokeRect(-sz / 2, -sz / 2, sz, sz);
              ctx.restore();
            }
            ctx.restore();
          }
        }

        // Rotation handle above top-center (for every single selected element!)
        const rot = getRotationHandlePosition(b, angle, camera.zoom);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(rot.stemX, rot.stemY);
        ctx.lineTo(rot.x, rot.y);
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 1.4 / camera.zoom;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(rot.x, rot.y, 5.5 / camera.zoom, 0, Math.PI * 2);
        ctx.fillStyle = theme === "dark" ? "#0f172a" : "#ffffff";
        ctx.strokeStyle = accentStroke;
        ctx.lineWidth = 1.8 / camera.zoom;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Multi-selection unified proportional Scale box when K (Scale mode) is active
    if (isScaleMode && visibleSelected.length > 1) {
      const groupBounds = getSelectionBounds(visibleSelected, mathSizeLookup);
      if (groupBounds) {
        ctx.save();
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 1.8 / camera.zoom;
        ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
        ctx.strokeRect(
          groupBounds.x - 4,
          groupBounds.y - 4,
          groupBounds.width + 8,
          groupBounds.height + 8
        );
        ctx.setLineDash([]);
        const handles = getResizeHandlePositions(groupBounds, 0);
        const sz = 9 / camera.zoom;
        ctx.fillStyle = "#10b981";
        ctx.strokeStyle = "#ecfdf5";
        for (const h of Object.values(handles)) {
          ctx.fillRect(h.x - sz / 2, h.y - sz / 2, sz, sz);
          ctx.strokeRect(h.x - sz / 2, h.y - sz / 2, sz, sz);
        }
        ctx.restore();
      }
    }

    // Unified group bounding boxes
    const groupsInSelection = new Set<string>();
    for (const el of visibleSelected) {
      if (el.groupId) groupsInSelection.add(el.groupId);
    }
    for (const grpId of groupsInSelection) {
      const grpElements = elements.filter((el) => el.groupId === grpId && !hiddenIds.has(el.id));
      if (grpElements.length > 1) {
        const gb = getSelectionBounds(grpElements, mathSizeLookup);
        if (gb) {
          ctx.save();
          ctx.strokeStyle = "#a855f7";
          ctx.lineWidth = 1.8 / camera.zoom;
          ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
          ctx.strokeRect(gb.x - 8, gb.y - 8, gb.width + 16, gb.height + 16);
          ctx.restore();
        }
      }
    }
  }

  // Live rotation angle pill
  if (rotatingAngle) {
    const label = formatAngleDegrees(rotatingAngle.angle);
    ctx.save();
    ctx.font = `600 ${11 / camera.zoom}px "Fira Code", monospace`;
    const tw = ctx.measureText(label).width;
    const padX = 7 / camera.zoom;
    const pillH = 20 / camera.zoom;
    const pillW = tw + padX * 2;
    const px = rotatingAngle.x - pillW / 2;
    const py = rotatingAngle.y - pillH - 12 / camera.zoom;
    ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
    ctx.strokeStyle = "#818cf8";
    ctx.lineWidth = 1.2 / camera.zoom;
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, 6 / camera.zoom);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#e0e7ff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, rotatingAngle.x, py + pillH / 2);
    ctx.restore();
  }

  // Marquee box
  if (marqueeBox) {
    ctx.save();
    ctx.fillStyle = "rgba(99, 102, 241, 0.12)";
    ctx.strokeStyle = "#6366f1";
    ctx.lineWidth = 1.5 / camera.zoom;
    ctx.setLineDash([4 / camera.zoom, 4 / camera.zoom]);
    ctx.fillRect(marqueeBox.x, marqueeBox.y, marqueeBox.width, marqueeBox.height);
    ctx.strokeRect(marqueeBox.x, marqueeBox.y, marqueeBox.width, marqueeBox.height);
    ctx.restore();
  }

  ctx.restore();
}
