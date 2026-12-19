import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type {
  BoardElement,
  Bounds,
  EndpointHandle,
  FrameElement,
  MathElement,
  PencilElement,
  ResizeHandle,
  TextElement,
} from "../types";
import {
  boardStore,
  bringToFront,
  copySelectedLatex,
  deleteSelected,
  duplicateSelected,
  expandSelectionToGroups,
  groupSelected,
  newElementId,
  openFrameModal,
  openMathModal,
  openPlotModal,
  resetZoom,
  selectAllElements,
  selectElement,
  sendToBack,
  setElements,
  setTool,
  showToast,
  snapshotForUndo,
  toggleFrameCollapsedById,
  ungroupSelected,
  wrapSelectedInFrame,
} from "../store/boardStore";
import { broadcastCursor, collabStore } from "../store/collabStore";
import {
  applyProportionalScaleToElement,
  computeProportionalScale,
  doesElementIntersectBox,
  getElementBounds,
  getElementCenter,
  getSelectionBounds,
  hitTestConnectorEndpoint,
  hitTestGroupScaleHandle,
  hitTestResizeHandle,
  hitTestRotationHandle,
  isPointInElement,
  rotatePoint,
  screenToWorld,
  snapAngle,
  snapValue,
  unrotatePoint,
  worldToScreen,
} from "../utils/geometry";
import { findSnapAnchor, recomputeBoundConnectors, type SnapCandidate } from "../utils/anchors";
import {
  FRAME_HEADER_HEIGHT,
  findChildrenInsideFrame,
  getFrameMemberIds,
  getHiddenElementIds,
  hitTestFrameHeaderButton,
} from "../utils/frames";
import { renderKatexHtml } from "../utils/latex";
import { renderWorkspaceCanvas } from "../utils/canvasRenderer";

interface CanvasWorkspaceProps {
  onWorkspaceRef: (api: {
    getSize: () => { width: number; height: number };
    getViewportCenterWorld: () => { x: number; y: number };
    getMathSizeLookup: () => (id: string) => { width: number; height: number } | null;
  }) => void;
}

interface MathCardProps {
  el: MathElement;
  onMouseDown: (e: MouseEvent, el: MathElement) => void;
  onDoubleClick: (e: MouseEvent, el: MathElement) => void;
}

function MathCard(props: MathCardProps) {
  // Memoized KaTeX rendering — only recomputes when latex changes, not on pan/zoom/drag!
  const katexHtml = createMemo(() => renderKatexHtml(props.el.latex, false).html);

  const isSelected = () => boardStore.selectedIds().includes(props.el.id);
  const isDark = () => boardStore.theme() === "dark";

  const cardStyle = () => {
    const cam = boardStore.camera();
    const el = props.el;
    const scale = el.scale ?? 1;
    const angle = el.angle || 0;
    let background = isDark() ? "#1a1a24" : "#ffffff";
    let border = isDark() ? "1px solid #2e2e42" : "1px solid #cbd5e1";
    if (el.theme === "glass") {
      background = isDark() ? "rgba(23, 23, 30, 0.62)" : "rgba(255, 255, 255, 0.72)";
      border = isDark() ? "1px solid rgba(255, 255, 255, 0.16)" : "1px solid rgba(15, 23, 42, 0.15)";
    } else if (el.theme === "transparent") {
      background = "transparent";
      border = isDark() ? "1px dashed rgba(255, 255, 255, 0.2)" : "1px dashed rgba(15, 23, 42, 0.2)";
    }
    const padPx = Math.max(4, Math.round(12 * scale * cam.zoom));
    return {
      background,
      border,
      color: el.strokeColor || "#818cf8",
      padding: `${padPx}px`,
      "font-size": `${(el.fontSize || 24) * scale * cam.zoom}px`,
      "transform-origin": "center center",
      transform: `translate(${el.x * cam.zoom + cam.x}px, ${el.y * cam.zoom + cam.y}px)${
        angle ? ` rotate(${angle}rad)` : ""
      }`,
    };
  };

  return (
    <div
      data-id={props.el.id}
      onMouseDown={(e) => props.onMouseDown(e, props.el)}
      onDblClick={(e) => props.onDoubleClick(e, props.el)}
      class={`math-card absolute pointer-events-auto cursor-move rounded-xl backdrop-blur select-none flex items-center justify-center touch-none ${
        isSelected() ? "selected" : ""
      }`}
      style={cardStyle()}
      innerHTML={katexHtml()}
    />
  );
}

export function CanvasWorkspace(props: CanvasWorkspaceProps) {
  let workspaceRef: HTMLDivElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let laserCanvasRef: HTMLCanvasElement | undefined;
  let mathContainerRef: HTMLDivElement | undefined;

  const [draftElement, setDraftElement] = createSignal<BoardElement | null>(null);
  const [marqueeBox, setMarqueeBox] = createSignal<Bounds | null>(null);
  const [spacePressed, setSpacePressed] = createSignal<boolean>(false);
  const [isPanning, setIsPanning] = createSignal<boolean>(false);
  const [activeSnap, setActiveSnap] = createSignal<SnapCandidate | null>(null);
  const [rotatingAngle, setRotatingAngle] = createSignal<{ angle: number; x: number; y: number } | null>(null);

  // Inline text creation/editing
  const [inlineTextPos, setInlineTextPos] = createSignal<{ x: number; y: number } | null>(null);
  const [inlineTextValue, setInlineTextValue] = createSignal<string>("");

  // Context menu state
  const [ctxMenu, setCtxMenu] = createSignal<{
    screenX: number;
    screenY: number;
    worldX: number;
    worldY: number;
  } | null>(null);

  // Interaction mutable refs
  let panStart = { x: 0, y: 0 };
  let isDragging = false;
  let dragMoved = false;
  let preDragSnapshot: BoardElement[] | null = null;
  let dragStartWorld = { x: 0, y: 0 };
  let dragMoveIds: Set<string> = new Set();
  let dragInitialPositions: Record<string, { x: number; y: number; points?: [number, number][] }> = {};

  let activeResize: {
    id: string;
    handle: ResizeHandle;
    origEl: BoardElement;
    origBounds: Bounds;
    proportional: boolean;
    preSnapshot: BoardElement[];
  } | null = null;

  let activeGroupScale: {
    ids: string[];
    handle: ResizeHandle;
    origGroupBounds: Bounds;
    origElements: Record<string, { el: BoardElement; bounds: Bounds }>;
    preSnapshot: BoardElement[];
  } | null = null;

  let activeRotation: {
    id: string;
    origEl: BoardElement;
    center: { x: number; y: number };
    startPointerAngle: number;
    origAngle: number;
    preSnapshot: BoardElement[];
  } | null = null;

  let activeEndpointDrag: {
    id: string;
    endpoint: EndpointHandle;
    preSnapshot: BoardElement[];
  } | null = null;

  let marqueeStart = { x: 0, y: 0 };

  // Laser pointer with single RAF loop and workspace-relative coordinates
  let laserTrail: { x: number; y: number; ts: number }[] = [];
  let laserRafId: number | null = null;

  const runLaserFrame = () => {
    const lCanvas = laserCanvasRef;
    if (!lCanvas) {
      laserRafId = null;
      return;
    }
    const lCtx = lCanvas.getContext("2d");
    if (!lCtx) {
      laserRafId = null;
      return;
    }
    const now = Date.now();
    const maxAge = 600;
    laserTrail = laserTrail.filter((pt) => now - pt.ts < maxAge);
    lCtx.clearRect(0, 0, lCanvas.width, lCanvas.height);

    if (laserTrail.length === 0) {
      laserRafId = null;
      return;
    }

    lCtx.save();
    for (let i = 1; i < laserTrail.length; i++) {
      const p1 = laserTrail[i - 1];
      const p2 = laserTrail[i];
      const ageRatio = 1 - (now - p2.ts) / maxAge;
      lCtx.beginPath();
      lCtx.moveTo(p1.x, p1.y);
      lCtx.lineTo(p2.x, p2.y);
      lCtx.strokeStyle = `rgba(239, 68, 68, ${ageRatio * 0.9})`;
      lCtx.lineWidth = ageRatio * 6;
      lCtx.lineCap = "round";
      lCtx.shadowColor = "#ef4444";
      lCtx.shadowBlur = 10;
      lCtx.stroke();
    }
    const tip = laserTrail[laserTrail.length - 1];
    lCtx.beginPath();
    lCtx.arc(tip.x, tip.y, 4, 0, Math.PI * 2);
    lCtx.fillStyle = "#ffffff";
    lCtx.shadowColor = "#f87171";
    lCtx.shadowBlur = 14;
    lCtx.fill();
    lCtx.restore();

    laserRafId = requestAnimationFrame(runLaserFrame);
  };

  const addLaserPoint = (clientX: number, clientY: number) => {
    if (!workspaceRef) return;
    const rect = workspaceRef.getBoundingClientRect();
    laserTrail.push({ x: clientX - rect.left, y: clientY - rect.top, ts: Date.now() });
    if (laserRafId === null) {
      laserRafId = requestAnimationFrame(runLaserFrame);
    }
  };

  const getMathSizeLookup = () => (id: string) => {
    const dom = mathContainerRef?.querySelector(`[data-id="${id}"]`) as HTMLElement | null;
    if (!dom) return null;
    const z = boardStore.camera().zoom;
    return { width: dom.offsetWidth / z, height: dom.offsetHeight / z };
  };

  const getWorldPos = (clientX: number, clientY: number) => {
    if (!workspaceRef) return { x: clientX, y: clientY };
    return screenToWorld(clientX, clientY, workspaceRef.getBoundingClientRect(), boardStore.camera());
  };

  const resizeCanvas = () => {
    if (!workspaceRef || !canvasRef) return;
    const rect = workspaceRef.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvasRef.width = Math.max(1, Math.floor(rect.width * dpr));
    canvasRef.height = Math.max(1, Math.floor(rect.height * dpr));
    canvasRef.style.width = `${rect.width}px`;
    canvasRef.style.height = `${rect.height}px`;

    if (laserCanvasRef) {
      laserCanvasRef.width = Math.max(1, Math.floor(rect.width));
      laserCanvasRef.height = Math.max(1, Math.floor(rect.height));
      laserCanvasRef.style.width = `${rect.width}px`;
      laserCanvasRef.style.height = `${rect.height}px`;
    }

    renderWorkspaceCanvas({
      canvas: canvasRef,
      elements: boardStore.elements(),
      draftElement: draftElement(),
      selectedIds: boardStore.selectedIds(),
      marqueeBox: marqueeBox(),
      camera: boardStore.camera(),
      theme: boardStore.theme(),
      tool: boardStore.tool(),
      activeSnap: activeSnap(),
      rotatingAngle: rotatingAngle(),
      mathSizeLookup: getMathSizeLookup(),
    });
  };

  // Reactive canvas redraw
  createEffect(() => {
    if (!canvasRef) return;
    renderWorkspaceCanvas({
      canvas: canvasRef,
      elements: boardStore.elements(),
      draftElement: draftElement(),
      selectedIds: boardStore.selectedIds(),
      marqueeBox: marqueeBox(),
      camera: boardStore.camera(),
      theme: boardStore.theme(),
      tool: boardStore.tool(),
      activeSnap: activeSnap(),
      rotatingAngle: rotatingAngle(),
      mathSizeLookup: getMathSizeLookup(),
    });
  });

  // Clear laser when turned off
  createEffect(() => {
    if (!boardStore.isLaserActive()) {
      laserTrail = [];
      if (laserRafId !== null) {
        cancelAnimationFrame(laserRafId);
        laserRafId = null;
      }
      if (laserCanvasRef) {
        const lCtx = laserCanvasRef.getContext("2d");
        lCtx?.clearRect(0, 0, laserCanvasRef.width, laserCanvasRef.height);
      }
    }
  });

  const startDragSelection = (worldPos: { x: number; y: number }) => {
    const els = boardStore.elements();
    const sel = boardStore.selectedIds();
    isDragging = true;
    dragMoved = false;
    dragStartWorld = { ...worldPos };
    preDragSnapshot = structuredClone(els);

    // Include children of any selected frames so frames drag all their children in lockstep (even when collapsed!)
    const moveIds = new Set<string>(sel);
    for (const id of sel) {
      const item = els.find((e) => e.id === id);
      if (item && item.type === "frame") {
        for (const childId of getFrameMemberIds(item, els)) {
          moveIds.add(childId);
        }
      }
    }
    dragMoveIds = moveIds;
    dragInitialPositions = {};
    for (const id of moveIds) {
      const item = els.find((e) => e.id === id);
      if (item) {
        dragInitialPositions[id] = {
          x: item.x,
          y: item.y,
          points: item.type === "pencil" ? item.points.map((p) => [...p] as [number, number]) : undefined,
        };
      }
    }
  };

  const tryStartHandleInteraction = (worldPos: { x: number; y: number }): boolean => {
    const tool = boardStore.tool();
    if (tool !== "select" && tool !== "scale") return false;
    const els = boardStore.elements();
    const hidden = getHiddenElementIds(els);
    const lookup = getMathSizeLookup();
    const zoom = boardStore.camera().zoom;
    const visibleSel = els.filter((e) => boardStore.selectedIds().includes(e.id) && !hidden.has(e.id));

    if (visibleSel.length === 1) {
      const selEl = visibleSel[0];

      // 1. Rotation handle (available on every single selected element in select & scale mode)
      if (hitTestRotationHandle(worldPos, selEl, zoom, lookup)) {
        const center = getElementCenter(selEl, lookup);
        activeRotation = {
          id: selEl.id,
          origEl: structuredClone(selEl),
          center,
          startPointerAngle: Math.atan2(worldPos.y - center.y, worldPos.x - center.x),
          origAngle: selEl.angle || 0,
          preSnapshot: structuredClone(els),
        };
        setRotatingAngle({ angle: selEl.angle || 0, x: worldPos.x, y: worldPos.y });
        return true;
      }

      // 2. Connector endpoint handles (for line / arrow)
      if (selEl.type === "line" || selEl.type === "arrow") {
        const ep = hitTestConnectorEndpoint(worldPos, selEl, zoom);
        if (ep) {
          activeEndpointDrag = {
            id: selEl.id,
            endpoint: ep,
            preSnapshot: structuredClone(els),
          };
          return true;
        }
      }

      // 3. Corner resize / proportional scale handle
      const handle = hitTestResizeHandle(worldPos, selEl, zoom, lookup, tool);
      if (handle) {
        const proportional = tool === "scale" || selEl.type === "math" || selEl.type === "text";
        activeResize = {
          id: selEl.id,
          handle,
          origEl: structuredClone(selEl),
          origBounds: getElementBounds(selEl, lookup),
          proportional,
          preSnapshot: structuredClone(els),
        };
        return true;
      }
    } else if (tool === "scale" && visibleSel.length > 1) {
      const groupBounds = getSelectionBounds(visibleSel, lookup);
      if (groupBounds) {
        const handle = hitTestGroupScaleHandle(worldPos, groupBounds, zoom);
        if (handle) {
          const origMap: Record<string, { el: BoardElement; bounds: Bounds }> = {};
          for (const el of visibleSel) {
            origMap[el.id] = { el: structuredClone(el), bounds: getElementBounds(el, lookup) };
          }
          activeGroupScale = {
            ids: visibleSel.map((e) => e.id),
            handle,
            origGroupBounds: groupBounds,
            origElements: origMap,
            preSnapshot: structuredClone(els),
          };
          return true;
        }
      }
    }

    return false;
  };

  const commitInlineText = () => {
    const pos = inlineTextPos();
    const val = inlineTextValue().trim();
    setInlineTextPos(null);
    setInlineTextValue("");
    if (!pos || !val) return;
    snapshotForUndo();
    const newText: TextElement = {
      id: newElementId("txt"),
      type: "text",
      x: pos.x,
      y: pos.y,
      width: 0,
      height: 0,
      text: val,
      fontSize: 28,
      strokeColor: boardStore.strokeColor(),
      updatedAt: Date.now(),
    };
    setElements((prev) => [...prev, newText]);
    selectElement(newText.id);
    setTool("select");
  };

  const handleMathCardMouseDown = (e: MouseEvent, el: MathElement) => {
    if (e.button !== 0) return;
    if (boardStore.tool() === "pan" || spacePressed()) return;
    if (boardStore.isCanvasLocked()) return;

    const tool = boardStore.tool();
    if (tool === "arrow" || tool === "line") {
      // Allow starting a magnetic connector right from a math card border!
      return;
    }

    if (tool === "select" || tool === "scale") {
      e.preventDefault();
      e.stopPropagation();
      setCtxMenu(null);
      const worldPos = getWorldPos(e.clientX, e.clientY);

      // Check if clicking a rotation or corner scale handle on this already-selected math card
      if (tryStartHandleInteraction(worldPos)) {
        return;
      }

      const targets = el.groupId ? expandSelectionToGroups([el.id]) : [el.id];

      if (e.shiftKey) {
        const allSelected = targets.every((id) => boardStore.selectedIds().includes(id));
        if (allSelected) {
          boardStore.setSelectedIds((prev) => prev.filter((id) => !targets.includes(id)));
        } else {
          boardStore.setSelectedIds((prev) => Array.from(new Set([...prev, ...targets])));
        }
      } else if (!targets.some((id) => boardStore.selectedIds().includes(id))) {
        boardStore.setSelectedIds(targets);
      }

      if (e.altKey) duplicateSelected(0);

      startDragSelection(worldPos);
    } else if (tool === "eraser") {
      e.preventDefault();
      e.stopPropagation();
      snapshotForUndo();
      setElements((prev) => recomputeBoundConnectors(prev.filter((i) => i.id !== el.id)));
      boardStore.setSelectedIds((prev) => prev.filter((id) => id !== el.id));
      showToast("Math element erased");
    }
  };

  const findTopClickedElement = (worldPos: { x: number; y: number }): BoardElement | undefined => {
    const els = boardStore.elements();
    const hidden = getHiddenElementIds(els);
    const lookup = getMathSizeLookup();

    // Check non-frame elements first (foreground), then frames (background)
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      if (hidden.has(el.id) || el.type === "frame") continue;
      if (isPointInElement(worldPos, el, lookup)) return el;
    }
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      if (hidden.has(el.id) || el.type !== "frame") continue;
      if (isPointInElement(worldPos, el, lookup)) return el;
    }
    return undefined;
  };

  const handlePointerDown = (e: MouseEvent) => {
    setCtxMenu(null);
    if (inlineTextPos()) commitInlineText();

    if (
      boardStore.isCanvasLocked() &&
      boardStore.tool() !== "pan" &&
      !boardStore.isLaserActive() &&
      e.button !== 1 &&
      !spacePressed()
    ) {
      return;
    }

    if (e.button === 1 || boardStore.tool() === "pan" || spacePressed()) {
      setIsPanning(true);
      const cam = boardStore.camera();
      panStart = { x: e.clientX - cam.x, y: e.clientY - cam.y };
      return;
    }

    if (e.button === 2) return;

    if (boardStore.isLaserActive()) {
      addLaserPoint(e.clientX, e.clientY);
      return;
    }

    const worldPos = getWorldPos(e.clientX, e.clientY);
    const snap = boardStore.snapToGrid();
    const snappedPos = { x: snapValue(worldPos.x, snap), y: snapValue(worldPos.y, snap) };
    const tool = boardStore.tool();
    const lookup = getMathSizeLookup();
    const els = boardStore.elements();
    const hidden = getHiddenElementIds(els);

    if (tool === "eraser") {
      const clicked = findTopClickedElement(worldPos);
      if (clicked) {
        snapshotForUndo();
        setElements((prev) => recomputeBoundConnectors(prev.filter((el) => el.id !== clicked.id), lookup));
        boardStore.setSelectedIds((prev) => prev.filter((id) => id !== clicked.id));
        showToast("Element erased");
      }
      return;
    }

    if (tool === "select" || tool === "scale") {
      // 1. Check active selection handles (rotation, connector endpoints, resize/scale)
      if (tryStartHandleInteraction(worldPos)) {
        return;
      }

      // 2. Check Frame header buttons (collapse/expand chevron or edit title)
      for (let i = els.length - 1; i >= 0; i--) {
        const el = els[i];
        if (el.type === "frame" && !hidden.has(el.id)) {
          const btn = hitTestFrameHeaderButton(worldPos, el);
          if (btn === "toggle") {
            toggleFrameCollapsedById(el.id, lookup);
            return;
          }
          if (btn === "edit") {
            openFrameModal(el.id);
            return;
          }
        }
      }

      // 3. Hit-test visible elements
      const clicked = findTopClickedElement(worldPos);
      if (clicked) {
        if (clicked.type === "plot" && e.detail === 2) {
          openPlotModal(clicked.id);
          return;
        }
        if (clicked.type === "frame" && e.detail === 2) {
          openFrameModal(clicked.id);
          return;
        }

        const targets = clicked.groupId ? expandSelectionToGroups([clicked.id]) : [clicked.id];
        if (e.shiftKey) {
          const allSelected = targets.every((tid) => boardStore.selectedIds().includes(tid));
          if (allSelected) {
            boardStore.setSelectedIds((prev) => prev.filter((id) => !targets.includes(id)));
          } else {
            boardStore.setSelectedIds((prev) => Array.from(new Set([...prev, ...targets])));
          }
        } else if (!targets.some((tid) => boardStore.selectedIds().includes(tid))) {
          boardStore.setSelectedIds(targets);
        }

        if (e.altKey) duplicateSelected(0);

        startDragSelection(worldPos);
      } else {
        if (!e.shiftKey) boardStore.setSelectedIds([]);
        marqueeStart = worldPos;
        setMarqueeBox({ x: worldPos.x, y: worldPos.y, width: 0, height: 0 });
      }
      return;
    }

    if (tool === "math") {
      openMathModal(null, snappedPos);
      return;
    }

    if (tool === "text") {
      setInlineTextPos(snappedPos);
      setInlineTextValue("");
      return;
    }

    if (tool === "plot") {
      openPlotModal(null);
      return;
    }

    // Start drawing shape, frame, connector, or pencil
    if (tool === "frame") {
      const existingFrames = els.filter((el) => el.type === "frame").length;
      const frameDraft: FrameElement = {
        id: newElementId("frm"),
        type: "frame",
        x: snappedPos.x,
        y: snappedPos.y,
        width: 1,
        height: 1,
        expandedHeight: 160,
        collapsed: false,
        title: `Step ${existingFrames + 1}: Proof Derivation`,
        summary: "",
        childIds: [],
        strokeColor: boardStore.strokeColor(),
        fillColor: "transparent",
        fillStyle: "none",
        strokeWidth: 1.8,
        roughness: 0.6,
        seed: Math.floor(Math.random() * 2_000_000_000) + 1,
        updatedAt: Date.now(),
      };
      setDraftElement(frameDraft);
      return;
    }

    const base = {
      id: newElementId("el"),
      x: snappedPos.x,
      y: snappedPos.y,
      width: 1,
      height: 1,
      strokeColor: boardStore.strokeColor(),
      fillColor: boardStore.fillStyle() === "none" ? "transparent" : boardStore.strokeColor(),
      fillStyle: boardStore.fillStyle(),
      strokeWidth: boardStore.strokeWidth(),
      roughness: boardStore.roughness(),
      seed: Math.floor(Math.random() * 2_000_000_000) + 1,
      updatedAt: Date.now(),
    };

    if (tool === "arrow" || tool === "line") {
      const snapRadius = 24 / boardStore.camera().zoom;
      const startSnap = findSnapAnchor(worldPos, els, new Set(), hidden, lookup, snapRadius);
      setActiveSnap(startSnap);
      setDraftElement({
        ...base,
        type: tool,
        x: startSnap ? startSnap.x : snappedPos.x,
        y: startSnap ? startSnap.y : snappedPos.y,
        width: 0,
        height: 0,
        startBinding: startSnap ? { elementId: startSnap.elementId, anchor: startSnap.anchor } : undefined,
      });
      return;
    }

    if (tool === "pencil") {
      const pencilEl: PencilElement = {
        ...base,
        type: "pencil",
        points: [[worldPos.x, worldPos.y]],
      };
      setDraftElement(pencilEl);
    } else {
      setDraftElement({
        ...base,
        type: tool,
      } as BoardElement);
    }
  };

  const handlePointerMove = (e: MouseEvent) => {
    if (boardStore.isLaserActive()) {
      addLaserPoint(e.clientX, e.clientY);
    }

    if (isPanning()) {
      boardStore.setCamera((c) => ({
        ...c,
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      }));
      return;
    }

    const worldPos = getWorldPos(e.clientX, e.clientY);
    broadcastCursor(worldPos.x, worldPos.y);
    const lookup = getMathSizeLookup();

    // 1. Active rotation
    if (activeRotation) {
      const { id, origEl, center, startPointerAngle, origAngle } = activeRotation;
      const curPointerAngle = Math.atan2(worldPos.y - center.y, worldPos.x - center.x);
      const rawAngle = origAngle + (curPointerAngle - startPointerAngle);
      const nextAngle = snapAngle(rawAngle, e.shiftKey);
      setRotatingAngle({ angle: nextAngle, x: worldPos.x, y: worldPos.y });

      setElements(
        (prev) => {
          const updated = prev.map((el) => {
            if (el.id !== id) return el;
            if (origEl.type === "line" || origEl.type === "arrow") {
              const delta = nextAngle - origAngle;
              const p1 = rotatePoint(origEl.x, origEl.y, center.x, center.y, delta);
              const p2 = rotatePoint(origEl.x + origEl.width, origEl.y + origEl.height, center.x, center.y, delta);
              return {
                ...el,
                x: p1.x,
                y: p1.y,
                width: p2.x - p1.x,
                height: p2.y - p1.y,
                startBinding: undefined,
                endBinding: undefined,
                updatedAt: Date.now(),
              };
            }
            return { ...el, angle: nextAngle, updatedAt: Date.now() };
          });
          return recomputeBoundConnectors(updated, lookup);
        },
        { persist: false }
      );
      return;
    }

    // 2. Active connector endpoint drag with magnetic snapping
    if (activeEndpointDrag) {
      const { id, endpoint } = activeEndpointDrag;
      const els = boardStore.elements();
      const hidden = getHiddenElementIds(els);
      const snapRadius = 24 / boardStore.camera().zoom;
      const snapCandidate = findSnapAnchor(worldPos, els, new Set([id]), hidden, lookup, snapRadius);
      setActiveSnap(snapCandidate);

      const snapGrid = boardStore.snapToGrid();
      const tx = snapCandidate ? snapCandidate.x : snapValue(worldPos.x, snapGrid);
      const ty = snapCandidate ? snapCandidate.y : snapValue(worldPos.y, snapGrid);

      setElements(
        (prev) => {
          const updated = prev.map((el) => {
            if (el.id !== id || (el.type !== "arrow" && el.type !== "line")) return el;
            const sx = el.x;
            const sy = el.y;
            const ex = el.x + el.width;
            const ey = el.y + el.height;
            if (endpoint === "start") {
              return {
                ...el,
                x: tx,
                y: ty,
                width: ex - tx,
                height: ey - ty,
                startBinding: snapCandidate
                  ? { elementId: snapCandidate.elementId, anchor: snapCandidate.anchor }
                  : undefined,
                updatedAt: Date.now(),
              };
            }
            return {
              ...el,
              width: tx - sx,
              height: ty - sy,
              endBinding: snapCandidate
                ? { elementId: snapCandidate.elementId, anchor: snapCandidate.anchor }
                : undefined,
              updatedAt: Date.now(),
            };
          });
          return recomputeBoundConnectors(updated, lookup);
        },
        { persist: false }
      );
      return;
    }

    // 3. Active multi-selection proportional Scale (K mode)
    if (activeGroupScale) {
      const { ids, handle, origGroupBounds, origElements } = activeGroupScale;
      const { factor, anchor } = computeProportionalScale(origGroupBounds, handle, worldPos);
      setElements(
        (prev) => {
          const updated = prev.map((el) => {
            if (!ids.includes(el.id)) return el;
            const entry = origElements[el.id];
            if (!entry) return el;
            return applyProportionalScaleToElement(entry.el, entry.bounds, factor, anchor, false);
          });
          return recomputeBoundConnectors(updated, lookup);
        },
        { persist: false }
      );
      return;
    }

    // 4. Active single-element resize or proportional Scale
    if (activeResize) {
      const { id, handle, origEl, origBounds, proportional } = activeResize;
      const snap = boardStore.snapToGrid();
      const angle = origEl.type === "line" || origEl.type === "arrow" ? 0 : (origEl.angle || 0);
      const cx = origBounds.x + origBounds.width / 2;
      const cy = origBounds.y + origBounds.height / 2;
      const localPtr = angle ? unrotatePoint(worldPos.x, worldPos.y, cx, cy, angle) : worldPos;

      if (proportional || e.shiftKey) {
        const { factor, anchor } = computeProportionalScale(origBounds, handle, localPtr);
        setElements(
          (prev) => {
            const updated = prev.map((el) =>
              el.id === id ? applyProportionalScaleToElement(origEl, origBounds, factor, anchor, true) : el
            );
            return recomputeBoundConnectors(updated, lookup);
          },
          { persist: false }
        );
        return;
      }

      const wx = snapValue(localPtr.x, snap);
      const wy = snapValue(localPtr.y, snap);

      let x1 = origBounds.x;
      let y1 = origBounds.y;
      let x2 = origBounds.x + origBounds.width;
      let y2 = origBounds.y + origBounds.height;

      if (handle === "nw" || handle === "sw") x1 = wx;
      if (handle === "ne" || handle === "se") x2 = wx;
      if (handle === "nw" || handle === "ne") y1 = wy;
      if (handle === "sw" || handle === "se") y2 = wy;

      const nx = Math.min(x1, x2);
      const ny = Math.min(y1, y2);
      const nw = Math.max(origEl.type === "frame" ? 160 : 24, Math.abs(x2 - x1));
      const nh = Math.max(origEl.type === "frame" ? 100 : 24, Math.abs(y2 - y1));

      // Keep rotated opposite corner stable in world space
      let finalX = nx;
      let finalY = ny;
      if (angle) {
        const anchorLocalX = handle === "nw" || handle === "sw" ? origBounds.x + origBounds.width : origBounds.x;
        const anchorLocalY = handle === "nw" || handle === "ne" ? origBounds.y + origBounds.height : origBounds.y;
        const worldAnchor = rotatePoint(anchorLocalX, anchorLocalY, cx, cy, angle);
        const newLocalCx = nx + nw / 2;
        const newLocalCy = ny + nh / 2;
        const vx = newLocalCx - anchorLocalX;
        const vy = newLocalCy - anchorLocalY;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const worldNewCx = worldAnchor.x + vx * cos - vy * sin;
        const worldNewCy = worldAnchor.y + vx * sin + vy * cos;
        finalX = worldNewCx - nw / 2;
        finalY = worldNewCy - nh / 2;
      }

      setElements(
        (prev) => {
          const updated = prev.map((el) => {
            if (el.id !== id) return el;
            if (el.type === "frame") {
              return {
                ...el,
                x: finalX,
                y: finalY,
                width: nw,
                height: nh,
                expandedHeight: el.collapsed ? el.expandedHeight : nh,
                updatedAt: Date.now(),
              };
            }
            return { ...el, x: finalX, y: finalY, width: nw, height: nh, updatedAt: Date.now() };
          });
          return recomputeBoundConnectors(updated, lookup);
        },
        { persist: false }
      );
      return;
    }

    // 5. Marquee selection
    if (marqueeBox()) {
      const box: Bounds = {
        x: Math.min(marqueeStart.x, worldPos.x),
        y: Math.min(marqueeStart.y, worldPos.y),
        width: Math.abs(worldPos.x - marqueeStart.x),
        height: Math.abs(worldPos.y - marqueeStart.y),
      };
      setMarqueeBox(box);
      const hidden = getHiddenElementIds(boardStore.elements());
      const matching = boardStore
        .elements()
        .filter((el) => !hidden.has(el.id) && doesElementIntersectBox(el, box, lookup))
        .map((el) => el.id);
      boardStore.setSelectedIds(matching);
      return;
    }

    // 6. Dragging selected element(s) (+ children of any dragged frame!)
    if (isDragging && dragMoveIds.size > 0) {
      dragMoved = true;
      const snap = boardStore.snapToGrid();
      const rawDx = worldPos.x - dragStartWorld.x;
      const rawDy = worldPos.y - dragStartWorld.y;
      const dx = snap ? snapValue(rawDx, true) : rawDx;
      const dy = snap ? snapValue(rawDy, true) : rawDy;

      setElements(
        (prev) => {
          const updated = prev.map((el) => {
            if (!dragMoveIds.has(el.id)) return el;
            const init = dragInitialPositions[el.id];
            if (!init) return el;
            if (el.type === "pencil" && init.points) {
              return {
                ...el,
                x: init.x + dx,
                y: init.y + dy,
                points: init.points.map(([px, py]) => [px + dx, py + dy] as [number, number]),
                updatedAt: Date.now(),
              };
            }
            return { ...el, x: init.x + dx, y: init.y + dy, updatedAt: Date.now() };
          });
          return recomputeBoundConnectors(updated, lookup);
        },
        { persist: false }
      );
      return;
    }

    // 7. Drawing a draft element
    const draft = draftElement();
    if (!draft) return;

    if (draft.type === "pencil") {
      setDraftElement({
        ...draft,
        points: [...draft.points, [worldPos.x, worldPos.y]],
      });
    } else if (draft.type === "arrow" || draft.type === "line") {
      const els = boardStore.elements();
      const hidden = getHiddenElementIds(els);
      const snapRadius = 24 / boardStore.camera().zoom;
      const exclude = new Set<string>([draft.id]);
      if (draft.startBinding) exclude.add(draft.startBinding.elementId);
      const endSnap = findSnapAnchor(worldPos, els, exclude, hidden, lookup, snapRadius);
      setActiveSnap(endSnap);

      const snapGrid = boardStore.snapToGrid();
      const tx = endSnap ? endSnap.x : snapValue(worldPos.x, snapGrid);
      const ty = endSnap ? endSnap.y : snapValue(worldPos.y, snapGrid);
      setDraftElement({
        ...draft,
        width: tx - draft.x,
        height: ty - draft.y,
        endBinding: endSnap ? { elementId: endSnap.elementId, anchor: endSnap.anchor } : undefined,
      });
    } else {
      const snap = boardStore.snapToGrid();
      const tx = snapValue(worldPos.x, snap);
      const ty = snapValue(worldPos.y, snap);
      setDraftElement({
        ...draft,
        width: tx - draft.x,
        height: ty - draft.y,
      });
    }
  };

  const handlePointerUp = () => {
    if (isPanning()) {
      setIsPanning(false);
      return;
    }
    if (activeRotation) {
      snapshotForUndo(activeRotation.preSnapshot);
      setElements((prev) => [...prev]);
      activeRotation = null;
      setRotatingAngle(null);
      return;
    }
    if (activeEndpointDrag) {
      snapshotForUndo(activeEndpointDrag.preSnapshot);
      setElements((prev) => recomputeBoundConnectors([...prev], getMathSizeLookup()));
      activeEndpointDrag = null;
      setActiveSnap(null);
      return;
    }
    if (activeGroupScale) {
      snapshotForUndo(activeGroupScale.preSnapshot);
      setElements((prev) => [...prev]);
      activeGroupScale = null;
      return;
    }
    if (activeResize) {
      snapshotForUndo(activeResize.preSnapshot);
      setElements((prev) => [...prev]);
      activeResize = null;
      return;
    }
    if (marqueeBox()) {
      setMarqueeBox(null);
      return;
    }
    if (isDragging) {
      isDragging = false;
      if (dragMoved && preDragSnapshot) {
        snapshotForUndo(preDragSnapshot);
        setElements((prev) => [...prev]);
      }
      preDragSnapshot = null;
      dragMoved = false;
      dragMoveIds = new Set();
      dragInitialPositions = {};
      return;
    }
    const draft = draftElement();
    if (draft) {
      setActiveSnap(null);
      const lookup = getMathSizeLookup();
      const b = getElementBounds(draft);
      if (b.width > 4 || b.height > 4 || (draft.type === "pencil" && draft.points.length > 1)) {
        snapshotForUndo();
        if (draft.type === "frame") {
          const normalizedFrame: FrameElement = {
            ...draft,
            x: b.x,
            y: b.y,
            width: Math.max(200, b.width),
            height: Math.max(120, b.height),
            expandedHeight: Math.max(120, b.height),
          };
          setElements((prev) => {
            const contained = findChildrenInsideFrame(normalizedFrame, prev, lookup);
            const finalFrame: FrameElement = {
              ...normalizedFrame,
              childIds: contained,
              summary: contained.length > 0 ? `${contained.length} ${contained.length === 1 ? "item" : "items"}` : "",
            };
            const updated = prev.map((el) =>
              contained.includes(el.id) ? { ...el, frameId: finalFrame.id } : el
            );
            return [finalFrame, ...updated];
          });
          selectElement(draft.id);
          setTool("select");
        } else {
          setElements((prev) => recomputeBoundConnectors([...prev, draft], lookup));
          selectElement(draft.id);
        }
      }
      setDraftElement(null);
    }
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!workspaceRef) return;
    const rect = workspaceRef.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const cam = boardStore.camera();
    const worldX = (mouseX - cam.x) / cam.zoom;
    const worldY = (mouseY - cam.y) / cam.zoom;

    let delta = -e.deltaY;
    if (e.deltaMode === 1) delta *= 24;
    if (e.deltaMode === 2) delta *= 240;

    const zoomFactor = Math.pow(1.0018, delta);
    const nextZoom = Math.min(5.0, Math.max(0.15, cam.zoom * zoomFactor));
    boardStore.setCamera({
      x: mouseX - worldX * nextZoom,
      y: mouseY - worldY * nextZoom,
      zoom: nextZoom,
    });
  };

  const handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    const worldPos = getWorldPos(e.clientX, e.clientY);
    const target = e.target as HTMLElement | null;
    const mathCard = target?.closest?.(".math-card") as HTMLElement | null;
    let clicked: BoardElement | undefined;
    if (mathCard?.dataset.id) {
      clicked = boardStore.elements().find((el) => el.id === mathCard.dataset.id);
    }
    if (!clicked) {
      clicked = findTopClickedElement(worldPos);
    }
    if (clicked && !boardStore.selectedIds().includes(clicked.id)) {
      selectElement(clicked.id);
    }
    setCtxMenu({
      screenX: Math.min(window.innerWidth - 220, Math.max(12, e.clientX)),
      screenY: Math.min(window.innerHeight - 320, Math.max(12, e.clientY)),
      worldX: worldPos.x,
      worldY: worldPos.y,
    });
  };

  onMount(() => {
    props.onWorkspaceRef({
      getSize: () => {
        const r = workspaceRef?.getBoundingClientRect();
        return { width: r?.width ?? window.innerWidth, height: r?.height ?? window.innerHeight };
      },
      getViewportCenterWorld: () => {
        const r = workspaceRef?.getBoundingClientRect();
        if (!r) return { x: 200, y: 200 };
        return getWorldPos(r.left + r.width / 2, r.top + r.height / 2);
      },
      getMathSizeLookup,
    });

    const ro = new ResizeObserver(() => resizeCanvas());
    if (workspaceRef) ro.observe(workspaceRef);
    resizeCanvas();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          setSpacePressed(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePressed(false);
    };

    window.addEventListener("mousemove", handlePointerMove);
    window.addEventListener("mouseup", handlePointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    onCleanup(() => {
      ro.disconnect();
      if (laserRafId !== null) cancelAnimationFrame(laserRafId);
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("mouseup", handlePointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    });
  });

  const cursorClass = () => {
    if (boardStore.isLaserActive()) return "cursor-none";
    if (isPanning()) return "cursor-grabbing";
    if (boardStore.tool() === "pan" || spacePressed()) return "cursor-grab";
    if (boardStore.tool() === "scale") return "cursor-nwse-resize";
    if (boardStore.tool() === "select") return "cursor-default";
    return "cursor-crosshair";
  };

  const hiddenIds = createMemo(() => getHiddenElementIds(boardStore.elements()));

  const mathElements = createMemo(() => {
    const hidden = hiddenIds();
    return boardStore
      .elements()
      .filter((el): el is MathElement => el.type === "math" && !hidden.has(el.id));
  });

  const remoteCursors = createMemo(() =>
    Object.values(collabStore.remoteCursors()).filter((c) => Date.now() - c.lastSeen < 15000)
  );

  return (
    <div
      ref={workspaceRef}
      onMouseDown={handlePointerDown}
      onWheel={handleWheel}
      onContextMenu={handleContextMenu}
      class={`relative flex-1 h-full overflow-hidden ${
        boardStore.theme() === "dark" ? "bg-dots-dark" : "bg-dots-light"
      } ${cursorClass()}`}
    >
      {/* Rough.js Canvas */}
      <canvas ref={canvasRef} data-eq-board-canvas="true" class="absolute inset-0 w-full h-full block" />

      {/* Laser Pointer Overlay */}
      <canvas ref={laserCanvasRef} id="laserCanvas" class="absolute inset-0 w-full h-full block z-30" />

      {/* Math Rendered KaTeX Overlay */}
      <div ref={mathContainerRef} class="absolute inset-0 pointer-events-none overflow-hidden z-10">
        <For each={mathElements()}>
          {(el) => (
            <MathCard
              el={el}
              onMouseDown={handleMathCardMouseDown}
              onDoubleClick={(e, item) => {
                e.stopPropagation();
                openMathModal(item.id);
              }}
            />
          )}
        </For>
      </div>

      {/* Active Scale Mode Indicator Pill */}
      <Show when={boardStore.tool() === "scale" && !boardStore.isPresentationMode()}>
        <div class="absolute top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none px-3 py-1 rounded-full bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-xs font-medium shadow-lg flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          Scale Mode (K) — Aspect Ratio Locked · Press V to exit
        </div>
      </Show>

      {/* Inline Text Editor */}
      <Show when={inlineTextPos()}>
        {(pos) => {
          const screen = () => worldToScreen(pos().x, pos().y, boardStore.camera());
          return (
            <textarea
              autofocus
              rows={2}
              value={inlineTextValue()}
              onInput={(e) => setInlineTextValue(e.currentTarget.value)}
              onBlur={commitInlineText}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitInlineText();
                } else if (e.key === "Escape") {
                  setInlineTextPos(null);
                  setInlineTextValue("");
                }
              }}
              placeholder="Type note... (Enter to place)"
              style={{
                left: `${screen().x}px`,
                top: `${screen().y}px`,
                color: boardStore.strokeColor(),
              }}
              class="absolute z-30 bg-gray-900/90 border border-indigo-500 rounded-lg px-2.5 py-1.5 font-sketch text-2xl outline-none shadow-xl min-w-[180px]"
            />
          );
        }}
      </Show>

      {/* Remote Collaborator Cursors */}
      <div class="absolute inset-0 pointer-events-none overflow-hidden z-20">
        <For each={remoteCursors()}>
          {(cur) => {
            const screen = () => worldToScreen(cur.x, cur.y, boardStore.camera());
            return (
              <div
                style={{
                  transform: `translate(${screen().x}px, ${screen().y}px)`,
                }}
                class="absolute top-0 left-0 flex items-start gap-1 transition-transform duration-75"
              >
                <svg class="w-4 h-4 drop-shadow" viewBox="0 0 16 16" fill={cur.color}>
                  <path d="M1 1l5 13 2-5 5-2L1 1z" />
                </svg>
                <span
                  style={{ "background-color": cur.color }}
                  class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold text-gray-950 shadow whitespace-nowrap"
                >
                  {cur.name}
                </span>
              </div>
            );
          }}
        </For>
      </div>

      {/* Custom Context Menu */}
      <Show when={ctxMenu()}>
        {(menu) => {
          const hasSel = () => boardStore.selectedIds().length > 0;
          const selMath = () =>
            boardStore.elements().find((e) => boardStore.selectedIds().includes(e.id) && e.type === "math");
          const selPlot = () =>
            boardStore.elements().find((e) => boardStore.selectedIds().includes(e.id) && e.type === "plot");
          const selFrame = () =>
            boardStore
              .elements()
              .find((e): e is FrameElement => boardStore.selectedIds().includes(e.id) && e.type === "frame");
          const hasNonFrameSel = () =>
            boardStore.elements().some((e) => boardStore.selectedIds().includes(e.id) && e.type !== "frame");
          const isGrouped = () =>
            boardStore.elements().some((e) => boardStore.selectedIds().includes(e.id) && Boolean(e.groupId));

          const run = (fn: () => void) => {
            setCtxMenu(null);
            fn();
          };

          return (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              style={{ left: `${menu().screenX}px`, top: `${menu().screenY}px` }}
              class="fixed z-50 w-56 rounded-xl bg-gray-900 border border-gray-700 shadow-2xl p-1.5 flex flex-col gap-0.5 text-xs text-gray-200"
            >
              <Show
                when={hasSel()}
                fallback={
                  <>
                    <button
                      onClick={() => run(() => openMathModal(null, { x: menu().worldX, y: menu().worldY }))}
                      class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                    >
                      Insert Math Formula...
                    </button>
                    <button
                      onClick={() => run(() => openPlotModal(null))}
                      class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                    >
                      Insert Function Plot...
                    </button>
                    <button
                      onClick={() => run(selectAllElements)}
                      class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                    >
                      Select All (Ctrl+A)
                    </button>
                    <button
                      onClick={() => run(resetZoom)}
                      class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                    >
                      Reset View
                    </button>
                  </>
                }
              >
                <Show when={selMath()}>
                  {(m) => (
                    <>
                      <button
                        onClick={() => run(() => openMathModal(m().id))}
                        class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                      >
                        Edit Math Formula...
                      </button>
                      <button
                        onClick={() => run(copySelectedLatex)}
                        class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                      >
                        Copy LaTeX Source
                      </button>
                    </>
                  )}
                </Show>
                <Show when={selPlot()}>
                  {(p) => (
                    <button
                      onClick={() => run(() => openPlotModal(p().id))}
                      class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                    >
                      Edit Function Plot...
                    </button>
                  )}
                </Show>
                <Show when={selFrame()}>
                  {(f) => (
                    <>
                      <button
                        onClick={() => run(() => toggleFrameCollapsedById(f().id, getMathSizeLookup()))}
                        class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                      >
                        {f().collapsed ? "Expand Proof Step Frame" : "Collapse Proof Step Frame"}
                      </button>
                      <button
                        onClick={() => run(() => openFrameModal(f().id))}
                        class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                      >
                        Edit Frame Title & Summary...
                      </button>
                    </>
                  )}
                </Show>
                <Show when={hasNonFrameSel()}>
                  <button
                    onClick={() => run(() => wrapSelectedInFrame(getMathSizeLookup()))}
                    class="text-left px-3 py-1.5 rounded-lg text-indigo-300 hover:bg-indigo-600 hover:text-white"
                  >
                    Wrap in Proof Step Frame
                  </button>
                </Show>
                <button
                  onClick={() => run(() => setTool("scale"))}
                  class="text-left px-3 py-1.5 rounded-lg text-emerald-300 hover:bg-emerald-600 hover:text-white"
                >
                  Scale Proportionally (K)
                </button>
                <button
                  onClick={() => run(() => duplicateSelected())}
                  class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                >
                  Duplicate (Ctrl+D)
                </button>
                <Show when={boardStore.selectedIds().length >= 2}>
                  <button
                    onClick={() => run(groupSelected)}
                    class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                  >
                    Group (Ctrl+G)
                  </button>
                </Show>
                <Show when={isGrouped()}>
                  <button
                    onClick={() => run(ungroupSelected)}
                    class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                  >
                    Ungroup (Ctrl+Shift+G)
                  </button>
                </Show>
                <button
                  onClick={() => run(bringToFront)}
                  class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                >
                  Bring to Front (])
                </button>
                <button
                  onClick={() => run(sendToBack)}
                  class="text-left px-3 py-1.5 rounded-lg hover:bg-indigo-600 hover:text-white"
                >
                  Send to Back ([)
                </button>
                <div class="h-px bg-gray-800 my-0.5" />
                <button
                  onClick={() => run(deleteSelected)}
                  class="text-left px-3 py-1.5 rounded-lg text-red-400 hover:bg-red-600 hover:text-white"
                >
                  Delete
                </button>
              </Show>
            </div>
          );
        }}
      </Show>
    </div>
  );
}
