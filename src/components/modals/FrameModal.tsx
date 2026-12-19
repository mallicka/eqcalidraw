import { Show, createEffect, createSignal } from "solid-js";
import type { FrameElement } from "../../types";
import { boardStore, closeFrameModal, saveFrameMetadata } from "../../store/boardStore";

export function FrameModal() {
  const [title, setTitle] = createSignal("");
  const [summary, setSummary] = createSignal("");

  createEffect(() => {
    if (!boardStore.frameModalOpen()) return;
    const id = boardStore.editingFrameId();
    const frame = boardStore.elements().find((e): e is FrameElement => e.id === id && e.type === "frame");
    if (frame) {
      setTitle(frame.title || "Proof Step");
      setSummary(frame.summary || "");
    }
  });

  const handleSave = (e: Event) => {
    e.preventDefault();
    const id = boardStore.editingFrameId();
    if (!id) return;
    saveFrameMetadata(id, title(), summary());
  };

  return (
    <Show when={boardStore.frameModalOpen()}>
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeFrameModal();
        }}
        class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      >
        <form
          onSubmit={handleSave}
          class="bg-gray-900 border border-gray-700/80 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-gray-100"
        >
          <div class="flex items-center justify-between px-5 py-3.5 border-b border-gray-800">
            <h2 class="text-sm font-semibold">Edit Proof Step Frame</h2>
            <button
              type="button"
              onClick={closeFrameModal}
              class="text-gray-400 hover:text-gray-200 p-1 rounded-lg"
            >
              ✕
            </button>
          </div>
          <div class="p-5 flex flex-col gap-3.5">
            <div>
              <label class="block text-xs font-medium text-gray-300 mb-1">Step Title</label>
              <input
                autofocus
                type="text"
                value={title()}
                onInput={(e) => setTitle(e.currentTarget.value)}
                placeholder="e.g. Step 1: Integration by Parts"
                class="w-full px-3 py-2 rounded-xl bg-gray-800 border border-gray-700 text-sm text-gray-100 outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-gray-300 mb-1">
                Collapsed Summary <span class="text-gray-500">(shown when collapsed)</span>
              </label>
              <input
                type="text"
                value={summary()}
                onInput={(e) => setSummary(e.currentTarget.value)}
                placeholder="e.g. Derives ∫ u dv = uv - ∫ v du"
                class="w-full px-3 py-2 rounded-xl bg-gray-800 border border-gray-700 text-sm text-gray-100 outline-none focus:border-indigo-500"
              />
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeFrameModal}
                class="px-3.5 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-xs font-medium text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                class="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Save Frame
              </button>
            </div>
          </div>
        </form>
      </div>
    </Show>
  );
}
