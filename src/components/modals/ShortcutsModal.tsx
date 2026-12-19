import { For, Show } from "solid-js";
import { boardStore } from "../../store/boardStore";

const SHORTCUTS = [
  { keys: "V", desc: "Select tool" },
  { keys: "K", desc: "Scale tool (aspect-ratio locked, incl. LaTeX)" },
  { keys: "H / Hold Space", desc: "Pan canvas" },
  { keys: "Drag Top Knob (+Shift)", desc: "Rotate element (Shift snaps 15°)" },
  { keys: "R / D / O", desc: "Rectangle / Diamond / Ellipse" },
  { keys: "A / L / P / T", desc: "Magnetic Arrow / Line / Pen / Text" },
  { keys: "M / F / G / E", desc: "Math / Proof Frame / Plot / Eraser" },
  { keys: "Enter / F2 / DblClick", desc: "Edit selected Math, Plot, or Frame" },
  { keys: "Ctrl+Z / Ctrl+Shift+Z", desc: "Undo / Redo" },
  { keys: "Ctrl+D / Alt+Drag", desc: "Duplicate / Clone selection" },
  { keys: "Ctrl+G / Ctrl+Shift+G", desc: "Group / Ungroup selection" },
  { keys: "[ / ]", desc: "Send to Back / Bring to Front" },
  { keys: "F5 / L / Esc", desc: "Presentation mode / Laser / Exit" },
];

export function ShortcutsModal() {
  return (
    <Show when={boardStore.shortcutsModalOpen()}>
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) boardStore.setShortcutsModalOpen(false);
        }}
        class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      >
        <div class="bg-gray-900 border border-gray-700/80 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-gray-100">
          <div class="flex items-center justify-between px-5 py-3.5 border-b border-gray-800">
            <h2 class="text-sm font-semibold">Keyboard Shortcuts</h2>
            <button
              onClick={() => boardStore.setShortcutsModalOpen(false)}
              class="text-gray-400 hover:text-gray-200 p-1 rounded-lg"
            >
              ✕
            </button>
          </div>
          <div class="p-4 flex flex-col gap-2">
            <For each={SHORTCUTS}>
              {(item) => (
                <div class="flex items-center justify-between text-xs py-1 border-b border-gray-800/60 last:border-0">
                  <span class="text-gray-300">{item.desc}</span>
                  <kbd class="px-2 py-0.5 rounded-md bg-gray-800 border border-gray-700 font-mono text-[11px] text-indigo-300">
                    {item.keys}
                  </kbd>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </Show>
  );
}
