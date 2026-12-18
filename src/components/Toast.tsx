import { boardStore } from "../store/boardStore";

export function Toast() {
  return (
    <div
      class={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-gray-900/95 border border-indigo-500/40 text-gray-100 text-xs font-medium shadow-2xl pointer-events-none transition-opacity duration-200 ${
        boardStore.toastVisible() ? "opacity-100" : "opacity-0"
      }`}
    >
      {boardStore.toastMessage()}
    </div>
  );
}
