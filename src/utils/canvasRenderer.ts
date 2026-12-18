import rough from "roughjs";
import type { RoughCanvas } from "roughjs/bin/canvas";
import type { Options as RoughOptions } from "roughjs/bin/core";
import { scaleLinear } from "d3-scale";
import type { AppTheme, BoardElement, Bounds, Camera, PlotElement } from "../types";
import { compileMathExpression } from "./mathEval";
import { getElementBounds, getResizeHandlePositions } from "./geometry";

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

  // Axes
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

  // Clip curve to inner plot area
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
        // Downsample for roughjs curve smoothness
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

  // Function label badge
  ctx.fillStyle = isDark ? "rgba(226, 232, 240, 0.85)" : "rgba(15, 23, 42, 0.85)";
  ctx.font = '600 12px "Fira Code", monospace';
  ctx.fillText(`f(x) = ${el.expr}`, originX + 4, originY - 8);

  // Domain range label
  ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.65)" : "rgba(71, 85, 105, 0.7)";
  ctx.font = '10px "Fira Code", monospace';
  ctx.fillText(`[${xMin}, ${xMax}] × [${yMin}, ${yMax}]`, originX + 4, py + ph - 8);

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
  theme: AppTheme
): void {
  if (el.type === "math") return;

  if (el.type === "text") {
    ctx.save();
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
      const cx = normX + normW / 2;
      const cy = normY + normH / 2;
      rc.polygon(
        [
          [cx, normY],
          [normX + normW, cy],
          [cx, normY + normH],
          [normX, cy],
        ],
        roughOpts
      );
    } else if (el.type === "ellipse") {
      rc.ellipse(normX + normW / 2, normY + normH / 2, normW, normH, roughOpts);
    } else if (el.type === "line") {
      rc.line(el.x, el.y, el.x + el.width, el.y + el.height, roughOpts);
    } else if (el.type === "arrow") {
      rc.line(el.x, el.y, el.x + el.width, el.y + el.height, roughOpts);
      const angle = Math.atan2(el.height, el.width);
      const headlen = 16;
      const endX = el.x + el.width;
      const endY = el.y + el.height;
      rc.line(
        endX,
        endY,
        endX - headlen * Math.cos(angle - Math.PI / 6),
        endY - headlen * Math.sin(angle - Math.PI / 6),
        roughOpts
      );
      rc.line(
        endX,
        endY,
        endX - headlen * Math.cos(angle + Math.PI / 6),
        endY - headlen * Math.sin(angle + Math.PI / 6),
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
}

export function renderWorkspaceCanvas(params: {
  canvas: HTMLCanvasElement;
  elements: BoardElement[];
  draftElement: BoardElement | null;
  selectedIds: string[];
  marqueeBox: Bounds | null;
  camera: Camera;
  theme: AppTheme;
  mathSizeLookup?: (id: string) => { width: number; height: number } | null;
}): void {
  const { canvas, elements, draftElement, selectedIds, marqueeBox, camera, theme, mathSizeLookup } = params;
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

  const items = draftElement ? [...elements, draftElement] : elements;
  for (const el of items) {
    renderBoardElement(ctx, rc, el, theme);
  }

  // Selection outlines & resize handles
  if (selectedIds.length > 0) {
    for (const id of selectedIds) {
      const item = elements.find((e) => e.id === id);
      if (item && item.type !== "math") {
        const b = getElementBounds(item, mathSizeLookup);
        ctx.save();
        ctx.strokeStyle = "#818cf8";
        ctx.lineWidth = 1.5 / camera.zoom;
        ctx.setLineDash([5 / camera.zoom, 5 / camera.zoom]);
        ctx.strokeRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8);
        ctx.restore();

        // Corner resize handles for single selected resizable element
        if (selectedIds.length === 1 && item.type !== "pencil" && item.type !== "text") {
          const handles = getResizeHandlePositions(b);
          const sz = 7 / camera.zoom;
          ctx.save();
          ctx.fillStyle = theme === "dark" ? "#0f172a" : "#ffffff";
          ctx.strokeStyle = "#818cf8";
          ctx.lineWidth = 1.8 / camera.zoom;
          for (const h of Object.values(handles)) {
            ctx.fillRect(h.x - sz / 2, h.y - sz / 2, sz, sz);
            ctx.strokeRect(h.x - sz / 2, h.y - sz / 2, sz, sz);
          }
          ctx.restore();
        }
      }
    }

    // Unified group bounding boxes
    const groupsInSelection = new Set<string>();
    for (const el of elements) {
      if (selectedIds.includes(el.id) && el.groupId) {
        groupsInSelection.add(el.groupId);
      }
    }
    for (const grpId of groupsInSelection) {
      const grpElements = elements.filter((el) => el.groupId === grpId);
      if (grpElements.length > 1) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const el of grpElements) {
          const b = getElementBounds(el, mathSizeLookup);
          minX = Math.min(minX, b.x);
          minY = Math.min(minY, b.y);
          maxX = Math.max(maxX, b.x + b.width);
          maxY = Math.max(maxY, b.y + b.height);
        }
        ctx.save();
        ctx.strokeStyle = "#a855f7";
        ctx.lineWidth = 1.8 / camera.zoom;
        ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
        ctx.strokeRect(minX - 8, minY - 8, maxX - minX + 16, maxY - minY + 16);
        ctx.restore();
      }
    }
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
