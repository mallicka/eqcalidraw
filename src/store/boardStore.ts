import { createSignal } from "solid-js";
import type {
  AppTheme,
  BoardElement,
  Camera,
  FillStyle,
  MathCardTheme,
  PlotStyle,
  ToolType,
} from "../types";
import { getElementBounds } from "../utils/geometry";

export const PALETTE = [
  "#f87171", "#fb923c", "#facc15", "#4ade80",
  "#38bdf8", "#818cf8", "#c084fc", "#f472b6",
  "#e2e8f0", "#94a3b8",
];

const STORAGE_KEY = "eqcalidraw_board_v1";

export function createDemoElements(): BoardElement[] {
  return [
    {
      id: "demo_rect",
      type: "rectangle",
      x: 240,
      y: 100,
      width: 340,
      height: 175,
      strokeColor: "#38bdf8",
      fillColor: "#38bdf8",
      fillStyle: "hachure",
      strokeWidth: 2,
      roughness: 1.3,
      seed: 101,
    },
    {
      id: "demo_math_1",
      type: "math",
      x: 266,
      y: 155,
      width: 280,
      height: 70,
      latex: "f(x) = \\int_{-\\infty}^{\\infty} \\hat{f}(\\xi) e^{2\\pi i x \\xi} d\\xi",
      fontSize: 19,
      theme: "dark",
      strokeColor: "#38bdf8",
    },
    {
      id: "demo_arrow",
      type: "arrow",
      x: 590,
      y: 185,
      width: 90,
      height: 0,
      strokeColor: "#facc15",
      fillColor: "transparent",
      fillStyle: "none",
      strokeWidth: 2.5,
      roughness: 1.2,
      seed: 202,
    },
    {
      id: "demo_ellipse",
      type: "ellipse",
      x: 695,
      y: 110,
      width: 250,
      height: 155,
      strokeColor: "#4ade80",
      fillColor: "#4ade80",
      fillStyle: "cross-hatch",
      strokeWidth: 2,
      roughness: 1.4,
      seed: 303,
    },
    {
      id: "demo_math_2",
      type: "math",
      x: 745,
      y: 160,
      width: 160,
      height: 60,
      latex: "e^{i\\pi} + 1 = 0",
      fontSize: 25,
      theme: "dark",
      strokeColor: "#4ade80",
    },
    {
      id: "demo_plot_1",
      type: "plot",
      x: 340,
      y: 320,
      width: 380,
      height: 220,
      expr: "sin(x) * exp(-0.15 * x^2)",
      xMin: -6,
      xMax: 6,
      yMin: -1.5,
      yMax: 1.5,
      showGrid: true,
      plotStyle: "sketch",
      strokeColor: "#c084fc",
      strokeWidth: 2,
      roughness: 1.1,
      seed: 404,
    },
  ];
}

function loadInitialElements(): BoardElement[] {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("room")) {
      // Room peers will sync board state on join; start with demo until remote state arrives
      return createDemoElements();
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return createDemoElements();
}

export function newElementId(prefix = "el"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// Signals
const [elements, setElementsRaw] = createSignal<BoardElement[]>(loadInitialElements());
const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
const [tool, setToolSignal] = createSignal<ToolType>("select");
const [strokeColor, setStrokeColorSignal] = createSignal<string>("#818cf8");
const [fillStyle, setFillStyleSignal] = createSignal<FillStyle>("none");
const [strokeWidth, setStrokeWidthSignal] = createSignal<number>(2);
const [roughness, setRoughnessSignal] = createSignal<number>(1.5);
const [camera, setCamera] = createSignal<Camera>({ x: 0, y: 0, zoom: 1.0 });
const [theme, setThemeSignal] = createSignal<AppTheme>("dark");
const [snapToGrid, setSnapToGrid] = createSignal<boolean>(false);

const [undoStack, setUndoStack] = createSignal<BoardElement[][]>([]);
const [redoStack, setRedoStack] = createSignal<BoardElement[][]>([]);

// Presentation & laser
const [isPresentationMode, setIsPresentationMode] = createSignal<boolean>(false);
const [isCanvasLocked, setIsCanvasLocked] = createSignal<boolean>(false);
const [isLaserActive, setIsLaserActive] = createSignal<boolean>(false);

// Modals
const [mathModalOpen, setMathModalOpen] = createSignal<boolean>(false);
const [editingMathId, setEditingMathId] = createSignal<string | null>(null);
const [mathInsertPos, setMathInsertPos] = createSignal<{ x: number; y: number }>({ x: 140, y: 140 });
const [mathDraftLatex, setMathDraftLatex] = createSignal<string>("\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}");
const [mathCardTheme, setMathCardTheme] = createSignal<MathCardTheme>("dark");
const [mathFontSize, setMathFontSize] = createSignal<number>(24);

const [plotModalOpen, setPlotModalOpen] = createSignal<boolean>(false);
const [editingPlotId, setEditingPlotId] = createSignal<string | null>(null);
const [plotStyle, setPlotStyle] = createSignal<PlotStyle>("sketch");

const [presetsModalOpen, setPresetsModalOpen] = createSignal<boolean>(false);
const [shortcutsModalOpen, setShortcutsModalOpen] = createSignal<boolean>(false);

// Toast with race-safe timer
const [toastMessage, setToastMessage] = createSignal<string>("");
const [toastVisible, setToastVisible] = createSignal<boolean>(false);
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(msg: string): void {
  setToastMessage(msg);
  setToastVisible(true);
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    setToastVisible(false);
  }, 2200);
}

// Broadcast hook wired by collabStore to avoid circular imports
let onBoardMutatedHook: ((els: BoardElement[]) => void) | null = null;
export function registerBoardMutationHook(fn: (els: BoardElement[]) => void): void {
  onBoardMutatedHook = fn;
}

function persistLocal(els: BoardElement[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(els));
  } catch {
    // ignore quota errors
  }
}

export function setElements(
  next: BoardElement[] | ((prev: BoardElement[]) => BoardElement[]),
  options?: { broadcast?: boolean; persist?: boolean }
): void {
  const resolved = typeof next === "function" ? next(elements()) : next;
  setElementsRaw(resolved);
  if (options?.persist !== false) persistLocal(resolved);
  if (options?.broadcast !== false && onBoardMutatedHook) {
    onBoardMutatedHook(resolved);
  }
}

export function snapshotForUndo(snapshot?: BoardElement[]): void {
  const snap = structuredClone(snapshot ?? elements());
  setUndoStack((prev) => {
    const next = [...prev, snap];
    return next.length > 60 ? next.slice(next.length - 60) : next;
  });
  setRedoStack([]);
}

export function undo(): void {
  const stack = undoStack();
  if (stack.length === 0) return;
  const current = structuredClone(elements());
  const prev = stack[stack.length - 1];
  setUndoStack(stack.slice(0, -1));
  setRedoStack((r) => [...r, current]);
  setElements(prev);
  setSelectedIds([]);
  showToast("Undid last action");
}

export function redo(): void {
  const stack = redoStack();
  if (stack.length === 0) return;
  const current = structuredClone(elements());
  const next = stack[stack.length - 1];
  setRedoStack(stack.slice(0, -1));
  setUndoStack((u) => [...u, current]);
  setElements(next);
  setSelectedIds([]);
  showToast("Redid action");
}

export function expandSelectionToGroups(ids: string[]): string[] {
  const els = elements();
  const groupIds = new Set<string>();
  for (const id of ids) {
    const el = els.find((e) => e.id === id);
    if (el?.groupId) groupIds.add(el.groupId);
  }
  const expanded = new Set<string>(ids);
  for (const el of els) {
    if (el.groupId && groupIds.has(el.groupId)) expanded.add(el.id);
  }
  return Array.from(expanded);
}

export function selectElement(id: string | null): void {
  if (!id) {
    setSelectedIds([]);
    return;
  }
  setSelectedIds(expandSelectionToGroups([id]));
}

export function setTool(next: ToolType): void {
  setToolSignal(next);
  if (next !== "select") {
    setSelectedIds([]);
  }
}

export function toggleTheme(): void {
  const next: AppTheme = theme() === "dark" ? "light" : "dark";
  setThemeSignal(next);
  document.documentElement.classList.toggle("dark", next === "dark");
}

export function applyStrokeColor(color: string): void {
  setStrokeColorSignal(color);
  const sel = selectedIds();
  if (sel.length > 0) {
    snapshotForUndo();
    setElements((prev) =>
      prev.map((el) => {
        if (!sel.includes(el.id)) return el;
        return {
          ...el,
          strokeColor: color,
          fillColor: el.fillStyle && el.fillStyle !== "none" ? color : el.fillColor,
          updatedAt: Date.now(),
        };
      })
    );
  }
}

export function applyFillStyle(style: FillStyle): void {
  setFillStyleSignal(style);
  const sel = selectedIds();
  if (sel.length > 0) {
    snapshotForUndo();
    setElements((prev) =>
      prev.map((el) => {
        if (!sel.includes(el.id)) return el;
        return {
          ...el,
          fillStyle: style,
          fillColor: style === "none" ? "transparent" : el.strokeColor || strokeColor(),
          updatedAt: Date.now(),
        };
      })
    );
  }
}

export function applyStrokeWidth(val: number): void {
  setStrokeWidthSignal(val);
  const sel = selectedIds();
  if (sel.length > 0) {
    snapshotForUndo();
    setElements((prev) =>
      prev.map((el) => (sel.includes(el.id) ? { ...el, strokeWidth: val, updatedAt: Date.now() } : el))
    );
  }
}

export function applyRoughness(val: number): void {
  setRoughnessSignal(val);
  const sel = selectedIds();
  if (sel.length > 0) {
    snapshotForUndo();
    setElements((prev) =>
      prev.map((el) => (sel.includes(el.id) ? { ...el, roughness: val, updatedAt: Date.now() } : el))
    );
  }
}

export function groupSelected(): void {
  const sel = selectedIds();
  if (sel.length < 2) return;
  snapshotForUndo();
  const groupId = newElementId("grp");
  setElements((prev) =>
    prev.map((el) => (sel.includes(el.id) ? { ...el, groupId, updatedAt: Date.now() } : el))
  );
  showToast(`Grouped ${sel.length} elements`);
}

export function ungroupSelected(): void {
  const sel = selectedIds();
  if (sel.length === 0) return;
  const hasGroup = elements().some((el) => sel.includes(el.id) && el.groupId);
  if (!hasGroup) return;
  snapshotForUndo();
  setElements((prev) =>
    prev.map((el) => {
      if (!sel.includes(el.id)) return el;
      const copy = { ...el, updatedAt: Date.now() };
      delete copy.groupId;
      return copy;
    })
  );
  showToast("Elements ungrouped");
}

export function bringToFront(): void {
  const sel = selectedIds();
  if (sel.length === 0) return;
  snapshotForUndo();
  setElements((prev) => {
    const rest = prev.filter((el) => !sel.includes(el.id));
    const moved = prev.filter((el) => sel.includes(el.id));
    return [...rest, ...moved];
  });
}

export function sendToBack(): void {
  const sel = selectedIds();
  if (sel.length === 0) return;
  snapshotForUndo();
  setElements((prev) => {
    const rest = prev.filter((el) => !sel.includes(el.id));
    const moved = prev.filter((el) => sel.includes(el.id));
    return [...moved, ...rest];
  });
}

export function deleteSelected(): void {
  const sel = selectedIds();
  if (sel.length === 0) return;
  snapshotForUndo();
  setElements((prev) => prev.filter((el) => !sel.includes(el.id)));
  setSelectedIds([]);
  showToast("Selection deleted");
}

export function duplicateSelected(offset = 24): void {
  const sel = selectedIds();
  if (sel.length === 0) return;
  snapshotForUndo();
  const groupMap = new Map<string, string>();
  const clones: BoardElement[] = [];
  for (const el of elements()) {
    if (!sel.includes(el.id)) continue;
    const clone = structuredClone(el);
    clone.id = newElementId("el");
    clone.x += offset;
    clone.y += offset;
    clone.updatedAt = Date.now();
    if (clone.type === "pencil" && clone.points) {
      clone.points = clone.points.map(([px, py]) => [px + offset, py + offset]);
    }
    if (clone.seed) {
      clone.seed = Math.floor(Math.random() * 2_000_000_000) + 1;
    }
    if (clone.groupId) {
      if (!groupMap.has(clone.groupId)) {
        groupMap.set(clone.groupId, newElementId("grp"));
      }
      clone.groupId = groupMap.get(clone.groupId);
    }
    clones.push(clone);
  }
  setElements((prev) => [...prev, ...clones]);
  setSelectedIds(clones.map((c) => c.id));
  if (offset !== 0) showToast("Duplicated selection");
}

export function selectAllElements(): void {
  setSelectedIds(elements().map((e) => e.id));
}

export function copySelectedLatex(): void {
  const sel = selectedIds();
  const mathEl = elements().find((e) => sel.includes(e.id) && e.type === "math");
  if (mathEl && mathEl.type === "math") {
    navigator.clipboard?.writeText(mathEl.latex).then(
      () => showToast("LaTeX copied to clipboard!"),
      () => showToast("Could not access clipboard")
    );
  }
}

export function clearBoard(): void {
  if (elements().length === 0) return;
  snapshotForUndo();
  setElements([]);
  setSelectedIds([]);
  showToast("Canvas cleared");
}

export function zoomIn(): void {
  setCamera((c) => ({ ...c, zoom: Math.min(4.0, c.zoom * 1.2) }));
}

export function zoomOut(): void {
  setCamera((c) => ({ ...c, zoom: Math.max(0.2, c.zoom / 1.2) }));
}

export function resetZoom(): void {
  setCamera({ x: 0, y: 0, zoom: 1.0 });
  showToast("View reset");
}

export function fitToContent(viewportWidth: number, viewportHeight: number): void {
  const els = elements();
  if (els.length === 0) {
    resetZoom();
    return;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of els) {
    const b = getElementBounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const contentW = Math.max(100, maxX - minX);
  const contentH = Math.max(100, maxY - minY);
  const pad = 80;
  const zoom = Math.max(0.2, Math.min(2.0, Math.min((viewportWidth - pad * 2) / contentW, (viewportHeight - pad * 2) / contentH)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  setCamera({
    x: viewportWidth / 2 - cx * zoom,
    y: viewportHeight / 2 - cy * zoom,
    zoom,
  });
  showToast("Fit to content");
}

export function openMathModal(elementId: string | null, pos?: { x: number; y: number }, presetLatex?: string): void {
  setEditingMathId(elementId);
  if (pos) setMathInsertPos(pos);
  if (elementId) {
    const el = elements().find((e) => e.id === elementId);
    if (el && el.type === "math") {
      setMathDraftLatex(el.latex);
      setMathFontSize(el.fontSize || 24);
      setMathCardTheme(el.theme || "dark");
    }
  } else {
    setMathDraftLatex(presetLatex ?? "\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}");
  }
  setMathModalOpen(true);
}

export function closeMathModal(): void {
  setMathModalOpen(false);
  setEditingMathId(null);
  setTool("select");
}

export function openPlotModal(plotId: string | null): void {
  setEditingPlotId(plotId);
  if (plotId) {
    const el = elements().find((e) => e.id === plotId);
    if (el && el.type === "plot") {
      setPlotStyle(el.plotStyle || "sketch");
    }
  }
  setPlotModalOpen(true);
}

export function closePlotModal(): void {
  setPlotModalOpen(false);
  setEditingPlotId(null);
  setTool("select");
}

export function togglePresentationMode(): void {
  const next = !isPresentationMode();
  setIsPresentationMode(next);
  if (next) {
    setTool("select");
    showToast("Presentation Mode (Esc to exit)");
  } else {
    if (isLaserActive()) setIsLaserActive(false);
    showToast("Exited Presentation Mode");
  }
}

export function toggleCanvasLock(): void {
  const next = !isCanvasLocked();
  setIsCanvasLocked(next);
  showToast(next ? "Whiteboard Locked" : "Whiteboard Unlocked");
}

export function toggleLaserPointer(): void {
  const next = !isLaserActive();
  setIsLaserActive(next);
  showToast(next ? "Laser Pointer Active" : "Laser Pointer Off");
}

export const boardStore = {
  elements,
  selectedIds,
  setSelectedIds,
  tool,
  strokeColor,
  fillStyle,
  strokeWidth,
  roughness,
  camera,
  setCamera,
  theme,
  snapToGrid,
  setSnapToGrid,
  undoStack,
  redoStack,
  isPresentationMode,
  isCanvasLocked,
  isLaserActive,
  mathModalOpen,
  editingMathId,
  mathInsertPos,
  mathDraftLatex,
  setMathDraftLatex,
  mathCardTheme,
  setMathCardTheme,
  mathFontSize,
  setMathFontSize,
  plotModalOpen,
  editingPlotId,
  plotStyle,
  setPlotStyle,
  presetsModalOpen,
  setPresetsModalOpen,
  shortcutsModalOpen,
  setShortcutsModalOpen,
  toastMessage,
  toastVisible,
};
