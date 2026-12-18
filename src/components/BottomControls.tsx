import { Show } from "solid-js";
import { boardStore, fitToContent, resetZoom, zoomIn, zoomOut } from "../store/boardStore";

interface BottomControlsProps {
  getWorkspaceSize: () => { width: number; height: number };
}

export function BottomControls(props: BottomControlsProps) {
  const isDark = () => boardStore.theme() === "dark";

  return (
    <Show when={!boardStore.isPresentationMode()}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        class={`absolute bottom-3 left-3 flex items-center gap-1 rounded-xl border px-1.5 py-1 shadow-xl z-20 backdrop-blur ${
          isDark()
            ? "bg-gray-900/90 border-gray-800 text-gray-200"
            : "bg-white/92 border-slate-200 text-slate-800"
        }`}
      >
        <button
          onClick={zoomOut}
          title="Zoom Out"
          class="px-2 py-1 text-xs rounded-lg hover:bg-indigo-600/20 transition-colors font-mono"
        >
          −
        </button>
        <button
          onClick={resetZoom}
          title="Reset Zoom to 100%"
          class="px-2 py-1 text-xs rounded-lg hover:bg-indigo-600/20 transition-colors font-mono min-w-[52px] text-center"
        >
          {Math.round(boardStore.camera().zoom * 100)}%
        </button>
        <button
          onClick={zoomIn}
          title="Zoom In"
          class="px-2 py-1 text-xs rounded-lg hover:bg-indigo-600/20 transition-colors font-mono"
        >
          +
        </button>
        <div class={`w-px h-4 mx-0.5 ${isDark() ? "bg-gray-700" : "bg-slate-200"}`} />
        <button
          onClick={() => {
            const { width, height } = props.getWorkspaceSize();
            fitToContent(width, height);
          }}
          title="Fit Board to View"
          class="px-2 py-1 text-xs rounded-lg hover:bg-indigo-600/20 transition-colors"
        >
          Fit
        </button>
        <button
          onClick={() => boardStore.setShortcutsModalOpen(true)}
          title="Keyboard Shortcuts (?)"
          class="px-2 py-1 text-xs rounded-lg hover:bg-indigo-600/20 transition-colors font-mono"
        >
          ?
        </button>
      </div>
    </Show>
  );
}
