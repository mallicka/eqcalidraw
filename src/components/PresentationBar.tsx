import { Show } from "solid-js";
import {
  boardStore,
  toggleCanvasLock,
  toggleLaserPointer,
  togglePresentationMode,
} from "../store/boardStore";

export function PresentationBar() {
  return (
    <Show when={boardStore.isPresentationMode()}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        class="absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-gray-900/95 border border-gray-700 rounded-2xl px-3 py-2 shadow-2xl z-30 backdrop-blur"
      >
        <button
          onClick={toggleLaserPointer}
          class={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-colors ${
            boardStore.isLaserActive()
              ? "bg-red-950/80 border-red-600 text-red-200"
              : "bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700"
          }`}
        >
          <span class="w-2 h-2 rounded-full bg-red-500" />
          Laser (L)
        </button>

        <button
          onClick={toggleCanvasLock}
          class={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
            boardStore.isCanvasLocked()
              ? "bg-amber-950/80 border-amber-700 text-amber-300"
              : "bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700"
          }`}
        >
          {boardStore.isCanvasLocked() ? "Locked" : "Lock"}
        </button>

        <button
          onClick={togglePresentationMode}
          class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
        >
          Exit (Esc)
        </button>
      </div>
    </Show>
  );
}
