import { For, Show } from "solid-js";
import type { FillStyle } from "../types";
import {
  PALETTE,
  applyFillStyle,
  applyRoughness,
  applyStrokeColor,
  applyStrokeWidth,
  boardStore,
  bringToFront,
  copySelectedLatex,
  deleteSelected,
  duplicateSelected,
  groupSelected,
  openMathModal,
  openPlotModal,
  sendToBack,
  ungroupSelected,
} from "../store/boardStore";

export function StylePanel() {
  const isDark = () => boardStore.theme() === "dark";
  const hasSelection = () => boardStore.selectedIds().length > 0;
  const selectedMath = () =>
    boardStore.elements().find((e) => boardStore.selectedIds().includes(e.id) && e.type === "math");
  const selectedPlot = () =>
    boardStore.elements().find((e) => boardStore.selectedIds().includes(e.id) && e.type === "plot");
  const hasGroup = () =>
    boardStore.elements().some((e) => boardStore.selectedIds().includes(e.id) && Boolean(e.groupId));

  const fillStyles: { id: FillStyle; label: string }[] = [
    { id: "none", label: "None" },
    { id: "hachure", label: "Sketch" },
    { id: "solid", label: "Solid" },
    { id: "cross-hatch", label: "Cross" },
  ];

  return (
    <Show when={!boardStore.isPresentationMode()}>
      <aside
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        class={`absolute left-3 top-3 w-52 rounded-2xl border shadow-2xl p-3.5 z-20 flex flex-col gap-3.5 backdrop-blur ${
          isDark()
            ? "bg-gray-900/90 border-gray-800 text-gray-200"
            : "bg-white/92 border-slate-200 text-slate-800"
        }`}
      >
        {/* Stroke Color */}
        <div>
          <span class="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Stroke</span>
          <div class="grid grid-cols-5 gap-2 mt-1.5">
            <For each={PALETTE}>
              {(color) => (
                <button
                  onClick={() => applyStrokeColor(color)}
                  title={color}
                  class={`w-6 h-6 rounded-full border border-gray-600/60 transition-transform ${
                    boardStore.strokeColor() === color
                      ? "scale-115 ring-2 ring-indigo-400 ring-offset-1 ring-offset-gray-900"
                      : "hover:scale-110"
                  }`}
                  style={{ "background-color": color }}
                />
              )}
            </For>
          </div>
        </div>

        {/* Fill Style */}
        <div>
          <span class="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Fill Style</span>
          <div class="grid grid-cols-2 gap-1.5 mt-1.5">
            <For each={fillStyles}>
              {(fs) => (
                <button
                  onClick={() => applyFillStyle(fs.id)}
                  class={`px-2 py-1 text-[11px] rounded-lg border transition-colors ${
                    boardStore.fillStyle() === fs.id
                      ? "border-indigo-500 bg-indigo-600/20 text-indigo-300 font-medium"
                      : isDark()
                        ? "border-gray-700 bg-gray-800/70 text-gray-400 hover:text-gray-200"
                        : "border-slate-200 bg-slate-100 text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {fs.label}
                </button>
              )}
            </For>
          </div>
        </div>

        {/* Stroke Width */}
        <div>
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Width</span>
            <span class="text-[10px] font-mono text-gray-400">{boardStore.strokeWidth()}px</span>
          </div>
          <input
            type="range"
            min="1"
            max="8"
            step="0.5"
            value={boardStore.strokeWidth()}
            onInput={(e) => applyStrokeWidth(parseFloat(e.currentTarget.value))}
            class="w-full mt-1 accent-indigo-500 cursor-pointer"
          />
        </div>

        {/* Roughness */}
        <div>
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Roughness</span>
            <span class="text-[10px] font-mono text-gray-400">{boardStore.roughness().toFixed(1)}</span>
          </div>
          <input
            type="range"
            min="0"
            max="3.5"
            step="0.1"
            value={boardStore.roughness()}
            onInput={(e) => applyRoughness(parseFloat(e.currentTarget.value))}
            class="w-full mt-1 accent-indigo-500 cursor-pointer"
          />
        </div>

        {/* Snap to grid */}
        <label class="flex items-center justify-between text-xs cursor-pointer pt-1 border-t border-gray-800/60">
          <span class="text-gray-400">Snap to Grid</span>
          <input
            type="checkbox"
            checked={boardStore.snapToGrid()}
            onChange={(e) => boardStore.setSnapToGrid(e.currentTarget.checked)}
            class="accent-indigo-500 rounded cursor-pointer"
          />
        </label>

        {/* Selection Quick Actions */}
        <Show when={hasSelection()}>
          <div class="pt-2 border-t border-gray-800/60 flex flex-col gap-1.5">
            <span class="text-[10px] font-semibold uppercase tracking-wider text-indigo-400">
              Selected ({boardStore.selectedIds().length})
            </span>

            <Show when={selectedMath()}>
              {(m) => (
                <div class="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => openMathModal(m().id)}
                    class="px-2 py-1 text-[11px] rounded-lg bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 hover:bg-indigo-600 hover:text-white transition-colors"
                  >
                    Edit LaTeX
                  </button>
                  <button
                    onClick={copySelectedLatex}
                    class="px-2 py-1 text-[11px] rounded-lg bg-gray-800 border border-gray-700 text-gray-300 hover:bg-gray-700 transition-colors"
                  >
                    Copy TeX
                  </button>
                </div>
              )}
            </Show>

            <Show when={selectedPlot()}>
              {(p) => (
                <button
                  onClick={() => openPlotModal(p().id)}
                  class="px-2 py-1 text-[11px] rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors"
                >
                  Edit Function Plot
                </button>
              )}
            </Show>

            <div class="grid grid-cols-2 gap-1">
              <button
                onClick={() => duplicateSelected()}
                class="px-2 py-1 text-[11px] rounded-lg bg-gray-800/80 border border-gray-700/80 text-gray-300 hover:bg-gray-700 transition-colors"
              >
                Duplicate
              </button>
              <button
                onClick={deleteSelected}
                class="px-2 py-1 text-[11px] rounded-lg bg-red-950/50 border border-red-800/60 text-red-300 hover:bg-red-600 hover:text-white transition-colors"
              >
                Delete
              </button>
              <button
                onClick={bringToFront}
                class="px-2 py-1 text-[11px] rounded-lg bg-gray-800/80 border border-gray-700/80 text-gray-300 hover:bg-gray-700 transition-colors"
              >
                Front
              </button>
              <button
                onClick={sendToBack}
                class="px-2 py-1 text-[11px] rounded-lg bg-gray-800/80 border border-gray-700/80 text-gray-300 hover:bg-gray-700 transition-colors"
              >
                Back
              </button>
            </div>

            <Show when={boardStore.selectedIds().length >= 2 || hasGroup()}>
              <div class="grid grid-cols-2 gap-1">
                <Show when={boardStore.selectedIds().length >= 2}>
                  <button
                    onClick={groupSelected}
                    class="px-2 py-1 text-[11px] rounded-lg bg-purple-950/50 border border-purple-700/60 text-purple-300 hover:bg-purple-600 hover:text-white transition-colors"
                  >
                    Group
                  </button>
                </Show>
                <Show when={hasGroup()}>
                  <button
                    onClick={ungroupSelected}
                    class="px-2 py-1 text-[11px] rounded-lg bg-gray-800/80 border border-gray-700/80 text-gray-300 hover:bg-gray-700 transition-colors"
                  >
                    Ungroup
                  </button>
                </Show>
              </div>
            </Show>
          </div>
        </Show>
      </aside>
    </Show>
  );
}
