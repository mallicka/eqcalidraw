import { For, Show } from "solid-js";
import { boardStore, openMathModal } from "../../store/boardStore";
import { MATH_PRESETS, renderKatexHtml } from "../../utils/latex";

interface PresetsModalProps {
  getViewportCenterWorld: () => { x: number; y: number };
}

export function PresetsModal(props: PresetsModalProps) {
  return (
    <Show when={boardStore.presetsModalOpen()}>
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) boardStore.setPresetsModalOpen(false);
        }}
        class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      >
        <div class="bg-gray-900 border border-gray-700/80 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[82vh] flex flex-col overflow-hidden text-gray-100">
          <div class="flex items-center justify-between px-5 py-3.5 border-b border-gray-800">
            <h2 class="text-sm font-semibold">Mathematical Formula Presets</h2>
            <button
              onClick={() => boardStore.setPresetsModalOpen(false)}
              class="text-gray-400 hover:text-gray-200 p-1 rounded-lg"
            >
              ✕
            </button>
          </div>

          <div class="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
            <For each={MATH_PRESETS}>
              {(item) => {
                const rendered = renderKatexHtml(item.latex).html;
                return (
                  <div
                    onClick={() => {
                      boardStore.setPresetsModalOpen(false);
                      openMathModal(null, props.getViewportCenterWorld(), item.latex);
                    }}
                    class="p-3.5 rounded-xl bg-gray-950/80 border border-gray-800 hover:border-indigo-500/60 hover:bg-gray-800/50 cursor-pointer transition-all flex flex-col justify-between gap-2 group"
                  >
                    <div>
                      <span class="text-xs font-semibold text-gray-200 group-hover:text-indigo-300">
                        {item.title}
                      </span>
                      <p class="text-[11px] text-gray-500">{item.desc}</p>
                    </div>
                    <div class="py-2 text-indigo-200 overflow-x-auto no-scrollbar" innerHTML={rendered} />
                    <span class="w-full py-1 text-center text-xs font-medium text-indigo-400 bg-indigo-950/50 group-hover:bg-indigo-600 group-hover:text-white rounded-lg transition-colors">
                      Use Formula
                    </span>
                  </div>
                );
              }}
            </For>
          </div>
        </div>
      </div>
    </Show>
  );
}
