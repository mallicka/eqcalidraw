import { For, Show, createMemo } from "solid-js";
import type { MathCardTheme, MathElement } from "../../types";
import {
  boardStore,
  closeMathModal,
  newElementId,
  selectElement,
  setElements,
  showToast,
  snapshotForUndo,
} from "../../store/boardStore";
import { MATH_SNIPPETS, convertLatexToUnicodeText, renderKatexHtml } from "../../utils/latex";

export function MathModal() {
  let textareaRef: HTMLTextAreaElement | undefined;

  const preview = createMemo(() => renderKatexHtml(boardStore.mathDraftLatex(), true));

  const insertSnippet = (snippet: string) => {
    const el = textareaRef;
    const val = boardStore.mathDraftLatex();
    if (!el) {
      boardStore.setMathDraftLatex(val + snippet);
      return;
    }
    const start = el.selectionStart ?? val.length;
    const end = el.selectionEnd ?? val.length;
    const next = val.slice(0, start) + snippet + val.slice(end);
    boardStore.setMathDraftLatex(next);
    queueMicrotask(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = start + snippet.length;
    });
  };

  const handleUnicodeConvert = () => {
    boardStore.setMathDraftLatex(convertLatexToUnicodeText(boardStore.mathDraftLatex()));
    showToast("Converted to Unicode symbols");
  };

  const handleSave = () => {
    const formula = boardStore.mathDraftLatex().trim();
    if (!formula) {
      closeMathModal();
      return;
    }
    snapshotForUndo();
    const editingId = boardStore.editingMathId();
    if (editingId) {
      setElements((prev) =>
        prev.map((el) =>
          el.id === editingId && el.type === "math"
            ? {
                ...el,
                latex: formula,
                fontSize: boardStore.mathFontSize(),
                theme: boardStore.mathCardTheme(),
                strokeColor: boardStore.strokeColor(),
                updatedAt: Date.now(),
              }
            : el
        )
      );
    } else {
      const pos = boardStore.mathInsertPos();
      const newMath: MathElement = {
        id: newElementId("math"),
        type: "math",
        x: pos.x,
        y: pos.y,
        width: 220,
        height: 64,
        latex: formula,
        fontSize: boardStore.mathFontSize(),
        theme: boardStore.mathCardTheme(),
        strokeColor: boardStore.strokeColor(),
        updatedAt: Date.now(),
      };
      setElements((prev) => [...prev, newMath]);
      selectElement(newMath.id);
    }
    closeMathModal();
    showToast("Math formula placed");
  };

  const themes: { id: MathCardTheme; label: string }[] = [
    { id: "dark", label: "Card" },
    { id: "glass", label: "Glass" },
    { id: "transparent", label: "Minimal" },
  ];

  return (
    <Show when={boardStore.mathModalOpen()}>
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeMathModal();
        }}
        class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      >
        <div class="bg-gray-900 border border-gray-700/80 rounded-2xl shadow-2xl w-full max-w-xl flex flex-col overflow-hidden text-gray-100">
          <div class="flex items-center justify-between px-5 py-3.5 border-b border-gray-800 bg-gray-900/50">
            <div class="flex items-center gap-2">
              <span class="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400 font-serif italic font-bold text-sm">
                ∑∫
              </span>
              <h2 class="text-sm font-semibold">
                {boardStore.editingMathId() ? "Edit Mathematical Formula" : "Insert Mathematical Formula"}
              </h2>
            </div>
            <button onClick={closeMathModal} class="text-gray-400 hover:text-gray-200 p-1 rounded-lg">
              ✕
            </button>
          </div>

          <div class="p-5 flex flex-col gap-4">
            {/* Quick Snippets */}
            <div class="flex flex-wrap gap-1.5">
              <For each={MATH_SNIPPETS}>
                {(item) => (
                  <button
                    onClick={() => insertSnippet(item.snippet)}
                    class="px-2 py-1 rounded-lg text-xs font-mono bg-gray-800 hover:bg-indigo-600/30 border border-gray-700 hover:border-indigo-500/60 text-gray-200 transition-colors"
                  >
                    {item.label}
                  </button>
                )}
              </For>
              <button
                onClick={handleUnicodeConvert}
                class="px-2 py-1 rounded-lg text-xs bg-amber-950/60 hover:bg-amber-600 border border-amber-700/50 text-amber-200 hover:text-white transition-colors ml-auto"
              >
                → Unicode
              </button>
            </div>

            {/* LaTeX Input */}
            <textarea
              ref={textareaRef}
              rows={3}
              value={boardStore.mathDraftLatex()}
              onInput={(e) => boardStore.setMathDraftLatex(e.currentTarget.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleSave();
                }
              }}
              placeholder="Enter LaTeX (e.g. \int_{-\infty}^{\infty} e^{-x^2} dx = \sqrt{\pi})"
              class="w-full rounded-xl bg-gray-950 border border-gray-700 focus:border-indigo-500 outline-none p-3 text-sm font-mono text-gray-100 resize-none"
            />

            {/* Live KaTeX Preview */}
            <div class="rounded-xl bg-gray-950/80 border border-gray-800 p-4 min-h-[84px] flex items-center justify-center overflow-x-auto">
              <Show
                when={boardStore.mathDraftLatex().trim()}
                fallback={<span class="text-gray-500 text-xs italic">Type a LaTeX formula above for live preview...</span>}
              >
                <div
                  class="text-indigo-200 text-xl"
                  innerHTML={preview().html}
                />
              </Show>
            </div>

            <Show when={preview().error}>
              {(err) => <p class="text-xs text-amber-400 font-mono">{err()}</p>}
            </Show>

            {/* Font size & Card theme */}
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-2">
                <span class="text-xs text-gray-400">Size:</span>
                <select
                  value={boardStore.mathFontSize()}
                  onChange={(e) => boardStore.setMathFontSize(parseInt(e.currentTarget.value, 10) || 24)}
                  class="bg-gray-800 border border-gray-700 rounded-lg px-2 py-1 text-xs text-gray-200 outline-none"
                >
                  <option value="16">Small (16px)</option>
                  <option value="20">Medium (20px)</option>
                  <option value="24">Large (24px)</option>
                  <option value="32">XL (32px)</option>
                  <option value="42">Hero (42px)</option>
                </select>
              </div>

              <div class="flex items-center gap-1.5">
                <span class="text-xs text-gray-400">Style:</span>
                <For each={themes}>
                  {(t) => (
                    <button
                      onClick={() => boardStore.setMathCardTheme(t.id)}
                      class={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        boardStore.mathCardTheme() === t.id
                          ? "border-indigo-500 bg-indigo-600/20 text-indigo-300"
                          : "border-gray-700 bg-gray-800 text-gray-400 hover:text-gray-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  )}
                </For>
              </div>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-800 bg-gray-900/50">
            <button
              onClick={closeMathModal}
              class="px-4 py-2 rounded-xl text-xs font-medium text-gray-400 hover:text-gray-200 hover:bg-gray-800 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              class="px-5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition-colors"
            >
              {boardStore.editingMathId() ? "Update Formula" : "Insert Formula"}
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
