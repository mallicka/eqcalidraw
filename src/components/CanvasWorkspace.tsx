import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { BoardElement, Bounds, MathElement, PencilElement, ResizeHandle, TextElement } from "../types";
import {
  boardStore,
  bringToFront,
  copySelectedLatex,
  deleteSelected,
  duplicateSelected,
  expandSelectionToGroups,
  groupSelected,
  newElementId,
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
  ungroupSelected,
} from "../store/boardStore";
import { broadcastCursor, collabStore } from "../store/collabStore";
import {
  doesElementIntersectBox,
  getElementBounds,
  hitTestResizeHandle,
  isPointInElement,
  screenToWorld,
  snapValue,
  worldToScreen,
} from "../utils/geometry";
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
    let background = isDark() ? "#1a1a24" : "#ffffff";
    let border = isDark() ? "1px solid #2e2e42" : "1px solid #cbd5e1";
    if (el.theme === "glass") {
      background = isDark() ? "rgba(23, 23, 30, 0.62)" : "rgba(255, 255, 255, 0.72)";
      border = isDark() ? "1px solid rgba(255, 255, 255, 0.16)" : "1px solid rgba(15, 23, 42, 0.15)";
    } else if (el.theme === "transparent") {
      background = "transparent";
      border = isDark() ? "1px dashed rgba(255, 255, 255, 0.2)" : "1px dashed rgba(15, 23, 42, 0.2)";
    }
    return {
      background,
      border,
      color: el.strokeColor || "#818cf8",
      "font-size": `${(el.fontSize || 24) * cam.zoom}px`,
      transform: `translate(${el.x * cam.zoom + cam.x}px, ${el.y * cam.zoom + cam.y}px)`,
    };
  };

  return (
    <div
      data-id={props.el.id}
      onMouseDown={(e) => props.onMouseDown(e, props.el)}
      onDblClick={(e) => props.onDoubleClick(e, props.el)}
      class={`math-card absolute pointer-events-auto cursor-move p-3 rounded-xl backdrop-blur select-none flex items-center justify-center touch-none ${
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
  let dragOffsets: Record<string, { x: number; y: number }> = {};

  let activeResize: {
    id: string;
    handle: ResizeHandle;
    origBounds: Bounds;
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

    if (boardStore.tool() === "select") {
      e.preventDefault();
      e.stopPropagation();
      setCtxMenu(null);
      const worldPos = getWorldPos(e.clientX, e.clientY);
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

      isDragging = true;
      dragMoved = false;
      preDragSnapshot = structuredClone(boardStore.elements());
      dragOffsets = {};
      for (const id of boardStore.selectedIds()) {
        const item = boardStore.elements().find((i) => i.id === id);
        if (item) dragOffsets[id] = { x: worldPos.x - item.x, y: worldPos.y - item.y };
      }
    } else if (boardStore.tool() === "eraser") {
      e.preventDefault();
      e.stopPropagation();
      snapshotForUndo();
      setElements((prev) => prev.filter((i) => i.id !== el.id));
      boardStore.setSelectedIds((prev) => prev.filter((id) => id !== el.id));
      showToast("Math element erased");
    }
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

    if (tool === "eraser") {
      const lookup = getMathSizeLookup();
      const clicked = [...boardStore.elements()].reverse().find((el) => isPointInElement(worldPos, el, lookup));
      if (clicked) {
        snapshotForUndo();
        setElements((prev) => prev.filter((el) => el.id !== clicked.id));
        boardStore.setSelectedIds((prev) => prev.filter((id) => id !== clicked.id));
        showToast("Element erased");
      }
      return;
    }

    if (tool === "select") {
      // Check resize handle on single selected element first
      if (boardStore.selectedIds().length === 1) {
        const selEl = boardStore.elements().find((el) => el.id === boardStore.selectedIds()[0]);
        if (selEl) {
          const handle = hitTestResizeHandle(worldPos, selEl, boardStore.camera().zoom);
          if (handle) {
            activeResize = {
              id: selEl.id,
              handle,
              origBounds: getElementBounds(selEl),
              preSnapshot: structuredClone(boardStore.elements()),
            };
            return;
          }
        }
      }

      const lookup = getMathSizeLookup();
      const clicked = [...boardStore.elements()].reverse().find((el) => isPointInElement(worldPos, el, lookup));
      if (clicked) {
        if (clicked.type === "plot" && e.detail === 2) {
          openPlotModal(clicked.id);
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

        isDragging = true;
        dragMoved = false;
        preDragSnapshot = structuredClone(boardStore.elements());
        dragOffsets = {};
        for (const id of boardStore.selectedIds()) {
          const item = boardStore.elements().find((i) => i.id === id);
          if (item) dragOffsets[id] = { x: worldPos.x - item.x, y: worldPos.y - item.y };
        }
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

    // Start drawing shape or pencil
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

    if (activeResize) {
      const { id, handle, origBounds } = activeResize;
      const snap = boardStore.snapToGrid();
      const wx = snapValue(worldPos.x, snap);
      const wy = snapValue(worldPos.y, snap);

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
      const nw = Math.max(24, Math.abs(x2 - x1));
      const nh = Math.max(24, Math.abs(y2 - y1));

      setElements(
        (prev) =>
          prev.map((el) =>
            el.id === id ? { ...el, x: nx, y: ny, width: nw, height: nh, updatedAt: Date.now() } : el
          ),
        { persist: false }
      );
      return;
    }

    if (marqueeBox()) {
      const box: Bounds = {
        x: Math.min(marqueeStart.x, worldPos.x),
        y: Math.min(marqueeStart.y, worldPos.y),
        width: Math.abs(worldPos.x - marqueeStart.x),
        height: Math.abs(worldPos.y - marqueeStart.y),
      };
      setMarqueeBox(box);
      const lookup = getMathSizeLookup();
      const matching = boardStore
        .elements()
        .filter((el) => doesElementIntersectBox(el, box, lookup))
        .map((el) => el.id);
      boardStore.setSelectedIds(matching);
      return;
    }

    if (isDragging && boardStore.selectedIds().length > 0) {
      dragMoved = true;
      const snap = boardStore.snapToGrid();
      const sel = boardStore.selectedIds();
      setElements(
        (prev) =>
          prev.map((el) => {
            if (!sel.includes(el.id)) return el;
            const offset = dragOffsets[el.id];
            if (!offset) return el;
            const targetX = snapValue(worldPos.x - offset.x, snap);
            const targetY = snapValue(worldPos.y - offset.y, snap);
            const dx = targetX - el.x;
            const dy = targetY - el.y;
            if (el.type === "pencil") {
              return {
                ...el,
                x: targetX,
                y: targetY,
                points: el.points.map(([px, py]) => [px + dx, py + dy] as [number, number]),
                updatedAt: Date.now(),
              };
            }
            return { ...el, x: targetX, y: targetY, updatedAt: Date.now() };
          }),
        { persist: false }
      );
      return;
    }

    const draft = draftElement();
    if (!draft) return;

    if (draft.type === "pencil") {
      setDraftElement({
        ...draft,
        points: [...draft.points, [worldPos.x, worldPos.y]],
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
    if (activeResize) {
      snapshotForUndo(activeResize.preSnapshot);
      // Persist final resized state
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
      return;
    }
    const draft = draftElement();
    if (draft) {
      const b = getElementBounds(draft);
      if (b.width > 4 || b.height > 4 || (draft.type === "pencil" && draft.points.length > 1)) {
        snapshotForUndo();
        setElements((prev) => [...prev, draft]);
        selectElement(draft.id);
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
      const lookup = getMathSizeLookup();
      clicked = [...boardStore.elements()].reverse().find((el) => isPointInElement(worldPos, el, lookup));
    }
    if (clicked && !boardStore.selectedIds().includes(clicked.id)) {
      selectElement(clicked.id);
    }
    setCtxMenu({
      screenX: Math.min(window.innerWidth - 220, Math.max(12, e.clientX)),
      screenY: Math.min(window.innerHeight - 280, Math.max(12, e.clientY)),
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
    if (boardStore.tool() === "select") return "cursor-default";
    return "cursor-crosshair";
  };

  const mathElements = createMemo(() =>
    boardStore.elements().filter((el): el is MathElement => el.type === "math")
  );

  const remoteCursors = createMemo(() =>
    Object.values(collabStore.peers())
      .map((p) => p.cursor)
      .filter((c): c is NonNullable<typeof c> => Boolean(c) && Date.now() - c!.lastSeen < 15000)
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
      <canvas ref={canvasRef} class="absolute inset-0 w-full h-full block" />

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
              class="fixed z-50 w-52 rounded-xl bg-gray-900 border border-gray-700 shadow-2xl p-1.5 flex flex-col gap-0.5 text-xs text-gray-200"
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
