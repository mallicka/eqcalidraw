import rough from "roughjs";
import type { AppTheme, BoardElement } from "../types";
import { getElementBounds, getRotatedBoundingBox, type MathSizeLookup } from "./geometry";
import { convertLatexToUnicodeText } from "./latex";
import { renderBoardElement } from "./canvasRenderer";
import { getHiddenElementIds } from "./frames";

export function exportBoardToPng(
  elements: BoardElement[],
  theme: AppTheme,
  mathSizeLookup?: MathSizeLookup
): boolean {
  const hiddenIds = getHiddenElementIds(elements);
  const visible = elements.filter((el) => !hiddenIds.has(el.id));
  if (visible.length === 0) return false;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of visible) {
    const raw = getElementBounds(el, mathSizeLookup);
    const b = el.type === "line" || el.type === "arrow" ? raw : getRotatedBoundingBox(raw, el.angle || 0);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }

  const padding = 50;
  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;

  const exportWidth = Math.max(400, maxX - minX);
  const exportHeight = Math.max(300, maxY - minY);

  const offCanvas = document.createElement("canvas");
  offCanvas.width = exportWidth * 2;
  offCanvas.height = exportHeight * 2;
  const offCtx = offCanvas.getContext("2d");
  if (!offCtx) return false;
  offCtx.scale(2, 2);

  const isDark = theme === "dark";
  offCtx.fillStyle = isDark ? "#09090f" : "#f8fafc";
  offCtx.fillRect(0, 0, exportWidth, exportHeight);

  offCtx.fillStyle = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.1)";
  for (let x = 0; x < exportWidth; x += 24) {
    for (let y = 0; y < exportHeight; y += 24) {
      offCtx.beginPath();
      offCtx.arc(x, y, 1, 0, Math.PI * 2);
      offCtx.fill();
    }
  }

  offCtx.save();
  offCtx.translate(-minX, -minY);
  const offRc = rough.canvas(offCanvas);

  // Render frames first, then other elements
  const ordered = [
    ...visible.filter((e) => e.type === "frame"),
    ...visible.filter((e) => e.type !== "frame"),
  ];

  for (const el of ordered) {
    if (el.type === "math") {
      offCtx.save();
      const b = getElementBounds(el, mathSizeLookup);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      if (el.angle) {
        offCtx.translate(cx, cy);
        offCtx.rotate(el.angle);
        offCtx.translate(-cx, -cy);
      }
      if (el.theme !== "transparent") {
        offCtx.fillStyle =
          el.theme === "glass"
            ? isDark ? "rgba(23, 23, 30, 0.65)" : "rgba(255, 255, 255, 0.75)"
            : isDark ? "#1a1a24" : "#ffffff";
        offCtx.strokeStyle = isDark ? "#2e2e42" : "#cbd5e1";
        offCtx.lineWidth = 1;
        offCtx.beginPath();
        offCtx.roundRect(b.x, b.y, b.width, b.height, 10);
        offCtx.fill();
        offCtx.stroke();
      }
      const effectiveFontSize = (el.fontSize || 20) * (el.scale ?? 1);
      offCtx.fillStyle = el.strokeColor || "#818cf8";
      offCtx.font = `${effectiveFontSize}px "Fira Code", monospace`;
      offCtx.textBaseline = "middle";
      offCtx.fillText(convertLatexToUnicodeText(el.latex), b.x + 14 * (el.scale ?? 1), b.y + b.height / 2);
      offCtx.restore();
      continue;
    }
    renderBoardElement(offCtx, offRc, el, theme, elements);
  }

  offCtx.restore();

  const dataUrl = offCanvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.download = `eqcalidraw-${Date.now()}.png`;
  a.href = dataUrl;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

export function exportBoardToJson(elements: BoardElement[]): void {
  const payload = JSON.stringify({ version: 2, app: "eqcalidraw", elements }, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.download = `eqcalidraw-${Date.now()}.json`;
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function parseBoardJson(raw: string): BoardElement[] | null {
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.elements;
    if (!Array.isArray(list)) return null;
    return list.filter(
      (item): item is BoardElement =>
        item && typeof item === "object" && typeof item.id === "string" && typeof item.type === "string"
    );
  } catch {
    return null;
  }
}
