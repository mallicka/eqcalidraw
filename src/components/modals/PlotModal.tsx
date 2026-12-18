import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { scaleLinear } from "d3-scale";
import type { PlotElement } from "../../types";
import {
  boardStore,
  closePlotModal,
  newElementId,
  selectElement,
  setElements,
  showToast,
  snapshotForUndo,
} from "../../store/boardStore";
import { compileMathExpression } from "../../utils/mathEval";

interface PlotModalProps {
  getViewportCenterWorld: () => { x: number; y: number };
}

const PLOT_PRESETS = [
  { label: "sin(x)", expr: "sin(x)" },
  { label: "x² / 4", expr: "x^2 / 4" },
  { label: "Damped wave", expr: "sin(2x) * exp(-0.2 * x^2)" },
  { label: "cos(x) + 0.5sin(3x)", expr: "cos(x) + 0.5*sin(3x)" },
  { label: "1 / x", expr: "1 / x" },
  { label: "ln(|x|)", expr: "ln(abs(x))" },
];

function parseFinite(raw: string, fallback: number): number {
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function PlotModal(props: PlotModalProps) {
  const [expr, setExpr] = createSignal("sin(x)");
  const [xMinStr, setXMinStr] = createSignal("-6");
  const [xMaxStr, setXMaxStr] = createSignal("6");
  const [yMinStr, setYMinStr] = createSignal("-3");
  const [yMaxStr, setYMaxStr] = createSignal("3");
  const [showGrid, setShowGrid] = createSignal(true);

  createEffect(() => {
    if (!boardStore.plotModalOpen()) return;
    const id = boardStore.editingPlotId();
    if (id) {
      const el = boardStore.elements().find((e) => e.id === id);
      if (el && el.type === "plot") {
        setExpr(el.expr || "sin(x)");
        setXMinStr(String(Number.isFinite(el.xMin) ? el.xMin : -6));
        setXMaxStr(String(Number.isFinite(el.xMax) ? el.xMax : 6));
        setYMinStr(String(Number.isFinite(el.yMin) ? el.yMin : -3));
        setYMaxStr(String(Number.isFinite(el.yMax) ? el.yMax : 3));
        setShowGrid(el.showGrid !== false);
        return;
      }
    }
    setExpr("sin(x)");
    setXMinStr("-6");
    setXMaxStr("6");
    setYMinStr("-3");
    setYMaxStr("3");
    setShowGrid(true);
  });

  const previewData = createMemo(() => {
    const xMin = parseFinite(xMinStr(), -6);
    const xMax = Math.max(xMin + 0.1, parseFinite(xMaxStr(), 6));
    const yMin = parseFinite(yMinStr(), -3);
    const yMax = Math.max(yMin + 0.1, parseFinite(yMaxStr(), 3));
    const w = 320;
    const h = 210;
    const pad = 20;
    const xs = scaleLinear().domain([xMin, xMax]).range([pad, w - pad]);
    const ys = scaleLinear().domain([yMin, yMax]).range([h - pad, pad]);

    const fn = compileMathExpression(expr());
    const paths: string[] = [];
    if (fn) {
      let current: string[] = [];
      const samples = 180;
      for (let i = 0; i <= samples; i++) {
        const x = xMin + (i / samples) * (xMax - xMin);
        const y = fn(x);
        if (y === null || !Number.isFinite(y) || Math.abs(y) > Math.max(Math.abs(yMin), Math.abs(yMax)) * 6 + 10) {
          if (current.length > 1) paths.push(current.join(" "));
          current = [];
          continue;
        }
        const px = xs(x).toFixed(1);
        const py = ys(y).toFixed(1);
        current.push(`${current.length === 0 ? "M" : "L"}${px},${py}`);
      }
      if (current.length > 1) paths.push(current.join(" "));
    }

    return {
      w,
      h,
      pad,
      xTicks: xs.ticks(6).map((t) => xs(t)),
      yTicks: ys.ticks(5).map((t) => ys(t)),
      xZero: xMin <= 0 && xMax >= 0 ? xs(0) : null,
      yZero: yMin <= 0 && yMax >= 0 ? ys(0) : null,
      paths,
      valid: fn !== null,
    };
  });

  const handleSave = () => {
    const cleanExpr = expr().trim() || "sin(x)";
    const xMin = parseFinite(xMinStr(), -6);
    const xMax = Math.max(xMin + 0.1, parseFinite(xMaxStr(), 6));
    const yMin = parseFinite(yMinStr(), -3);
    const yMax = Math.max(yMin + 0.1, parseFinite(yMaxStr(), 3));

    snapshotForUndo();
    const editingId = boardStore.editingPlotId();
    if (editingId) {
      setElements((prev) =>
        prev.map((el) =>
          el.id === editingId && el.type === "plot"
            ? {
                ...el,
                expr: cleanExpr,
                xMin,
                xMax,
                yMin,
                yMax,
                showGrid: showGrid(),
                plotStyle: boardStore.plotStyle(),
                strokeColor: boardStore.strokeColor(),
                updatedAt: Date.now(),
              }
            : el
        )
      );
    } else {
      const center = props.getViewportCenterWorld();
      const newPlot: PlotElement = {
        id: newElementId("plot"),
        type: "plot",
        x: center.x - 180,
        y: center.y - 120,
        width: 360,
        height: 240,
        expr: cleanExpr,
        xMin,
        xMax,
        yMin,
        yMax,
        showGrid: showGrid(),
        plotStyle: boardStore.plotStyle(),
        strokeColor: "#34d399",
        strokeWidth: 2,
        roughness: 1.2,
        seed: Math.floor(Math.random() * 2_000_000_000) + 1,
        updatedAt: Date.now(),
      };
      setElements((prev) => [...prev, newPlot]);
      selectElement(newPlot.id);
    }

    closePlotModal();
    showToast("Equation plot placed");
  };

  return (
    <Show when={boardStore.plotModalOpen()}>
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closePlotModal();
        }}
        class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      >
        <div class="bg-gray-900 border border-gray-700/80 rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col overflow-hidden text-gray-100">
          <div class="flex items-center justify-between px-5 py-3.5 border-b border-gray-800">
            <h2 class="text-sm font-semibold">
              {boardStore.editingPlotId() ? "Edit Function Plot" : "Plot Mathematical Function"}
            </h2>
            <button onClick={closePlotModal} class="text-gray-400 hover:text-gray-200 p-1 rounded-lg">
              ✕
            </button>
          </div>

          <div class="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
            <div class="flex flex-col gap-3">
              <div>
                <label class="text-xs text-gray-400 font-medium">f(x) =</label>
                <input
                  type="text"
                  value={expr()}
                  onInput={(e) => setExpr(e.currentTarget.value)}
                  class="w-full mt-1 px-3 py-2 rounded-xl bg-gray-950 border border-gray-700 focus:border-emerald-500 outline-none text-sm font-mono text-emerald-300"
                />
                <Show when={!previewData().valid}>
                  <p class="text-[11px] text-amber-400 mt-1">Expression syntax invalid</p>
                </Show>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <For each={PLOT_PRESETS}>
                  {(p) => (
                    <button
                      onClick={() => setExpr(p.expr)}
                      class="px-2 py-1 text-[11px] font-mono rounded-lg bg-gray-800 hover:bg-emerald-600/30 border border-gray-700 text-gray-300"
                    >
                      {p.label}
                    </button>
                  )}
                </For>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="text-[11px] text-gray-400">x Min</label>
                  <input
                    type="number"
                    step="0.5"
                    value={xMinStr()}
                    onInput={(e) => setXMinStr(e.currentTarget.value)}
                    class="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-gray-950 border border-gray-700 text-xs font-mono"
                  />
                </div>
                <div>
                  <label class="text-[11px] text-gray-400">x Max</label>
                  <input
                    type="number"
                    step="0.5"
                    value={xMaxStr()}
                    onInput={(e) => setXMaxStr(e.currentTarget.value)}
                    class="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-gray-950 border border-gray-700 text-xs font-mono"
                  />
                </div>
                <div>
                  <label class="text-[11px] text-gray-400">y Min</label>
                  <input
                    type="number"
                    step="0.5"
                    value={yMinStr()}
                    onInput={(e) => setYMinStr(e.currentTarget.value)}
                    class="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-gray-950 border border-gray-700 text-xs font-mono"
                  />
                </div>
                <div>
                  <label class="text-[11px] text-gray-400">y Max</label>
                  <input
                    type="number"
                    step="0.5"
                    value={yMaxStr()}
                    onInput={(e) => setYMaxStr(e.currentTarget.value)}
                    class="w-full mt-0.5 px-2.5 py-1.5 rounded-lg bg-gray-950 border border-gray-700 text-xs font-mono"
                  />
                </div>
              </div>

              <div class="flex items-center justify-between pt-1">
                <label class="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showGrid()}
                    onChange={(e) => setShowGrid(e.currentTarget.checked)}
                    class="accent-emerald-500"
                  />
                  Show Grid
                </label>

                <div class="flex gap-1.5">
                  <button
                    onClick={() => boardStore.setPlotStyle("sketch")}
                    class={`px-2.5 py-1 text-xs rounded-lg border ${
                      boardStore.plotStyle() === "sketch"
                        ? "border-emerald-500 bg-emerald-950/50 text-emerald-300"
                        : "border-gray-700 bg-gray-800 text-gray-400"
                    }`}
                  >
                    Sketchy
                  </button>
                  <button
                    onClick={() => boardStore.setPlotStyle("crisp")}
                    class={`px-2.5 py-1 text-xs rounded-lg border ${
                      boardStore.plotStyle() === "crisp"
                        ? "border-emerald-500 bg-emerald-950/50 text-emerald-300"
                        : "border-gray-700 bg-gray-800 text-gray-400"
                    }`}
                  >
                    Crisp
                  </button>
                </div>
              </div>
            </div>

            {/* Live SVG Preview */}
            <div class="rounded-xl bg-gray-950 border border-gray-800 p-2 flex items-center justify-center">
              <svg viewBox={`0 0 ${previewData().w} ${previewData().h}`} class="w-full h-full">
                <Show when={showGrid()}>
                  <For each={previewData().xTicks}>
                    {(x) => (
                      <line
                        x1={x}
                        y1={previewData().pad}
                        x2={x}
                        y2={previewData().h - previewData().pad}
                        stroke="rgba(255,255,255,0.07)"
                      />
                    )}
                  </For>
                  <For each={previewData().yTicks}>
                    {(y) => (
                      <line
                        x1={previewData().pad}
                        y1={y}
                        x2={previewData().w - previewData().pad}
                        y2={y}
                        stroke="rgba(255,255,255,0.07)"
                      />
                    )}
                  </For>
                </Show>

                <Show when={previewData().yZero !== null}>
                  <line
                    x1={previewData().pad}
                    y1={previewData().yZero!}
                    x2={previewData().w - previewData().pad}
                    y2={previewData().yZero!}
                    stroke="rgba(148,163,184,0.5)"
                    stroke-width="1.2"
                  />
                </Show>
                <Show when={previewData().xZero !== null}>
                  <line
                    x1={previewData().xZero!}
                    y1={previewData().pad}
                    x2={previewData().xZero!}
                    y2={previewData().h - previewData().pad}
                    stroke="rgba(148,163,184,0.5)"
                    stroke-width="1.2"
                  />
                </Show>

                <For each={previewData().paths}>
                  {(d) => (
                    <path d={d} fill="none" stroke="#34d399" stroke-width="2.2" stroke-linecap="round" />
                  )}
                </For>
              </svg>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-800 bg-gray-900/50">
            <button
              onClick={closePlotModal}
              class="px-4 py-2 rounded-xl text-xs font-medium text-gray-400 hover:text-gray-200 hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              class="px-5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30"
            >
              {boardStore.editingPlotId() ? "Update Plot" : "Insert Plot to Canvas"}
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
