import { Show, createSignal } from "solid-js";
import type { ToolType } from "../types";
import {
  boardStore,
  clearBoard,
  openPlotModal,
  redo,
  setElements,
  setTool,
  showToast,
  snapshotForUndo,
  togglePresentationMode,
  toggleTheme,
  undo,
} from "../store/boardStore";
import { collabStore, shareRoomLink } from "../store/collabStore";
import { recordingStore, toggleSessionRecording } from "../store/recordingStore";
import { formatDuration } from "../utils/opfsStorage";
import { exportBoardToJson, exportBoardToPng, parseBoardJson } from "../utils/export";

interface HeaderProps {
  getMathSizeLookup: () => (id: string) => { width: number; height: number } | null;
}

export function Header(props: HeaderProps) {
  const [exportOpen, setExportOpen] = createSignal(false);
  let fileInputRef: HTMLInputElement | undefined;

  const isDark = () => boardStore.theme() === "dark";
  const peerCount = () => collabStore.peerIds().length;

  const toolBtnClass = (t: ToolType) =>
    `p-1.5 rounded-lg transition-colors ${
      boardStore.tool() === t
        ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/40"
        : isDark()
          ? "text-gray-300 hover:bg-gray-700"
          : "text-slate-600 hover:bg-slate-200"
    }`;

  const handleImportJson = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseBoardJson(String(reader.result || ""));
      if (!parsed) {
        showToast("Invalid JSON board file");
        return;
      }
      snapshotForUndo();
      setElements(parsed);
      showToast(`Imported ${parsed.length} elements`);
    };
    reader.readAsText(file);
    input.value = "";
    setExportOpen(false);
  };

  return (
    <Show when={!boardStore.isPresentationMode()}>
      <header
        class={`h-14 border-b px-3 sm:px-4 flex items-center justify-between z-20 shrink-0 gap-2 ${
          isDark()
            ? "border-gray-800 bg-gray-900/90 backdrop-blur text-gray-100"
            : "border-slate-200 bg-white/90 backdrop-blur text-slate-900"
        }`}
      >
        {/* Brand */}
        <div class="flex items-center gap-2.5 shrink-0">
          <div class="flex items-center gap-2">
            <span class="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-sketch text-xl font-bold shadow-md shadow-indigo-500/20 text-white">
              ∑
            </span>
            <h1 class="font-bold text-base sm:text-lg tracking-tight flex items-center gap-1">
              Eqcali<span class="text-indigo-400 font-sketch text-2xl font-normal">draw</span>
            </h1>
          </div>
          <span
            class={`text-[11px] px-2 py-0.5 rounded-full font-mono hidden 2xl:inline-block border ${
              isDark()
                ? "bg-indigo-950/80 border-indigo-500/30 text-indigo-300"
                : "bg-indigo-50 border-indigo-200 text-indigo-700"
            }`}
          >
            LaTeX + Sketch
          </span>
        </div>

        {/* Center Tool Bar */}
        <div
          class={`flex items-center rounded-xl p-1 shadow-lg gap-0.5 overflow-x-auto no-scrollbar border ${
            isDark() ? "bg-gray-800/90 border-gray-700/80" : "bg-slate-100 border-slate-200"
          }`}
        >
          <button onClick={() => setTool("select")} title="Selection (V)" class={toolBtnClass("select")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5" />
            </svg>
          </button>

          <button
            onClick={() => setTool(boardStore.tool() === "scale" ? "select" : "scale")}
            title="Scale Proportionally (K) — maintains aspect ratio including LaTeX"
            data-testid="scale-tool-btn"
            class={`p-1.5 rounded-lg transition-colors ${
              boardStore.tool() === "scale"
                ? "bg-emerald-600 text-white shadow-sm shadow-emerald-500/40"
                : isDark()
                  ? "text-gray-300 hover:bg-gray-700"
                  : "text-slate-600 hover:bg-slate-200"
            }`}
          >
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4h4M20 16v4h-4M4 4l6 6m10 10l-6-6" />
            </svg>
          </button>

          <button onClick={() => setTool("pan")} title="Hand / Pan (H or hold Space)" class={toolBtnClass("pan")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11" />
            </svg>
          </button>

          <div class={`w-px h-5 mx-0.5 ${isDark() ? "bg-gray-700" : "bg-slate-300"}`} />

          <button onClick={() => setTool("rectangle")} title="Rectangle (R)" class={toolBtnClass("rectangle")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="2" />
            </svg>
          </button>

          <button onClick={() => setTool("diamond")} title="Diamond (D)" class={toolBtnClass("diamond")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <polygon points="12,2 22,12 12,22 2,12" stroke-width="2" />
            </svg>
          </button>

          <button onClick={() => setTool("ellipse")} title="Ellipse (O)" class={toolBtnClass("ellipse")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9" stroke-width="2" />
            </svg>
          </button>

          <button onClick={() => setTool("arrow")} title="Arrow (A)" class={toolBtnClass("arrow")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 8l4 4m0 0l-4 4m4-4H3" />
            </svg>
          </button>

          <button onClick={() => setTool("line")} title="Line (L)" class={toolBtnClass("line")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <line x1="4" y1="20" x2="20" y2="4" stroke-width="2" stroke-linecap="round" />
            </svg>
          </button>

          <button onClick={() => setTool("pencil")} title="Freehand Pen (P)" class={toolBtnClass("pencil")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </button>

          <button onClick={() => setTool("text")} title="Text Note (T)" class={toolBtnClass("text")}>
            <span class="w-4 h-4 sm:w-5 sm:h-5 flex items-center justify-center font-serif font-bold text-sm leading-none">
              T
            </span>
          </button>

          <div class={`w-px h-5 mx-0.5 ${isDark() ? "bg-gray-700" : "bg-slate-300"}`} />

          <button
            onClick={() => setTool("math")}
            title="Insert LaTeX Equation (M)"
            class={`px-2 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
              boardStore.tool() === "math"
                ? "bg-indigo-600 text-white"
                : isDark()
                  ? "text-indigo-300 hover:bg-indigo-950/60"
                  : "text-indigo-700 hover:bg-indigo-100"
            }`}
          >
            <span class="font-serif italic text-sm">∑∫</span>
            <span class="hidden 2xl:inline">Math</span>
          </button>

          <button
            onClick={() => setTool("frame")}
            title="Proof Step Frame Container (F)"
            data-testid="frame-tool-btn"
            class={`px-2 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
              boardStore.tool() === "frame"
                ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/40"
                : isDark()
                  ? "text-amber-300 hover:bg-amber-950/60"
                  : "text-amber-700 hover:bg-amber-100"
            }`}
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <rect x="3" y="4" width="18" height="16" rx="2.5" stroke-width="2" stroke-dasharray="4 2" />
              <line x1="3" y1="9" x2="21" y2="9" stroke-width="2" />
            </svg>
            <span class="hidden 2xl:inline">Frame</span>
          </button>

          <button
            onClick={() => openPlotModal(null)}
            title="Plot Function (G)"
            class={`px-2 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
              isDark()
                ? "text-emerald-300 hover:bg-emerald-950/60"
                : "text-emerald-700 hover:bg-emerald-100"
            }`}
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 17l4-8 4 6 4-10 6 12" />
            </svg>
            <span class="hidden 2xl:inline">Plot</span>
          </button>

          <button onClick={() => setTool("eraser")} title="Eraser (E)" class={toolBtnClass("eraser")}>
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>

        {/* Right Controls */}
        <div class="flex items-center gap-1.5 shrink-0">
          {/* Undo / Redo */}
          <div class="hidden lg:flex items-center gap-0.5 mr-1">
            <button
              onClick={undo}
              disabled={boardStore.undoStack().length === 0}
              title="Undo (Ctrl+Z)"
              class={`p-1.5 rounded-lg disabled:opacity-30 transition-colors ${
                isDark() ? "hover:bg-gray-800 text-gray-300" : "hover:bg-slate-200 text-slate-700"
              }`}
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h10a5 5 0 015 5v2M3 10l5-5M3 10l5 5" />
              </svg>
            </button>
            <button
              onClick={redo}
              disabled={boardStore.redoStack().length === 0}
              title="Redo (Ctrl+Shift+Z)"
              class={`p-1.5 rounded-lg disabled:opacity-30 transition-colors ${
                isDark() ? "hover:bg-gray-800 text-gray-300" : "hover:bg-slate-200 text-slate-700"
              }`}
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 10H11a5 5 0 00-5 5v2m15-7l-5-5m5 5l-5 5" />
              </svg>
            </button>
          </div>

          {/* Presets */}
          <button
            onClick={() => boardStore.setPresetsModalOpen(true)}
            title="Math Presets"
            class={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors hidden md:flex items-center gap-1 ${
              isDark()
                ? "bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200"
                : "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700"
            }`}
          >
            <span>Presets</span>
          </button>

          {/* Session Recording (OPFS) */}
          <button
            onClick={() => toggleSessionRecording()}
            disabled={recordingStore.isFinalizing()}
            data-testid="record-btn"
            title={recordingStore.isRecording() ? "Stop recording and save to OPFS" : "Record session to OPFS"}
            class={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-all disabled:opacity-50 ${
              recordingStore.isRecording()
                ? "bg-red-600 hover:bg-red-500 border-red-500 text-white shadow-md shadow-red-600/30"
                : isDark()
                  ? "bg-gray-800 hover:bg-red-950/60 border-gray-700 hover:border-red-500/50 text-gray-200 hover:text-red-300"
                  : "bg-slate-100 hover:bg-red-50 border-slate-200 hover:border-red-300 text-slate-700 hover:text-red-600"
            }`}
          >
            <span
              class={`w-2 h-2 rounded-full ${
                recordingStore.isRecording() ? "bg-white animate-pulse" : "bg-red-500"
              }`}
            />
            <span class={recordingStore.isRecording() ? "font-mono" : "hidden sm:inline"}>
              {recordingStore.isRecording()
                ? `REC ${formatDuration(recordingStore.elapsedMs())}`
                : recordingStore.isFinalizing()
                  ? "Saving..."
                  : "Record"}
            </span>
          </button>

          {/* Saved OPFS Recordings */}
          <button
            onClick={() => recordingStore.setRecordingsModalOpen(true)}
            data-testid="recordings-btn"
            title="View saved OPFS recordings"
            class={`px-2 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 transition-colors ${
              isDark()
                ? "bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200"
                : "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700"
            }`}
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
            </svg>
            <Show when={recordingStore.recordings().length > 0}>
              <span class="px-1.5 py-0.2 rounded-full bg-red-500/25 text-red-300 text-[10px] font-mono">
                {recordingStore.recordings().length}
              </span>
            </Show>
          </button>

          {/* Share Board via WebRTC */}
          <button
            onClick={() => shareRoomLink()}
            title="Share board via WebRTC link"
            class={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              collabStore.roomId()
                ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/25"
                : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25"
            }`}
          >
            <span
              class={`w-2 h-2 rounded-full ${
                collabStore.roomId() ? "bg-emerald-200 animate-pulse" : "bg-indigo-200"
              }`}
            />
            <span>{collabStore.roomId() ? "Copy Link" : "Share"}</span>
          </button>

          {/* Camera / Streams Sidebar Toggle */}
          <button
            onClick={() => collabStore.setSidebarOpen(!collabStore.sidebarOpen())}
            title="Toggle Video Streams Sidebar"
            class={`px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors ${
              collabStore.sidebarOpen()
                ? "bg-indigo-600/20 border-indigo-500 text-indigo-300"
                : isDark()
                  ? "bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200"
                  : "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700"
            }`}
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
            <span class="hidden sm:inline">Streams</span>
            <Show when={collabStore.roomId()}>
              <span class="px-1.5 py-0.2 rounded-full bg-indigo-500/30 text-[10px] font-mono">
                {peerCount() + 1}
              </span>
            </Show>
          </button>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            title={isDark() ? "Switch to Light Mode" : "Switch to Dark Mode"}
            class={`p-1.5 rounded-lg border transition-colors ${
              isDark()
                ? "bg-gray-800 hover:bg-gray-700 border-gray-700 text-amber-300"
                : "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700"
            }`}
          >
            <Show
              when={isDark()}
              fallback={
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              }
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            </Show>
          </button>

          {/* Export dropdown */}
          <div class="relative">
            <button
              onClick={() => setExportOpen(!exportOpen())}
              title="Export / Import"
              class={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1 ${
                isDark()
                  ? "bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200"
                  : "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700"
              }`}
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span class="hidden xl:inline">Export</span>
            </button>
            <Show when={exportOpen()}>
              <div
                class={`absolute right-0 mt-1.5 w-44 rounded-xl border shadow-xl p-1 z-40 flex flex-col gap-0.5 ${
                  isDark() ? "bg-gray-900 border-gray-700 text-gray-200" : "bg-white border-slate-200 text-slate-800"
                }`}
              >
                <button
                  onClick={() => {
                    const ok = exportBoardToPng(boardStore.elements(), boardStore.theme(), props.getMathSizeLookup());
                    showToast(ok ? "PNG exported!" : "Nothing to export yet!");
                    setExportOpen(false);
                  }}
                  class="text-left px-3 py-1.5 text-xs rounded-lg hover:bg-indigo-600 hover:text-white transition-colors"
                >
                  Export PNG Snapshot
                </button>
                <button
                  onClick={() => {
                    exportBoardToJson(boardStore.elements());
                    showToast("JSON board saved!");
                    setExportOpen(false);
                  }}
                  class="text-left px-3 py-1.5 text-xs rounded-lg hover:bg-indigo-600 hover:text-white transition-colors"
                >
                  Export JSON File
                </button>
                <button
                  onClick={() => fileInputRef?.click()}
                  class="text-left px-3 py-1.5 text-xs rounded-lg hover:bg-indigo-600 hover:text-white transition-colors"
                >
                  Import JSON File...
                </button>
                <div class={`h-px my-0.5 ${isDark() ? "bg-gray-800" : "bg-slate-200"}`} />
                <button
                  onClick={() => {
                    togglePresentationMode();
                    setExportOpen(false);
                  }}
                  class="text-left px-3 py-1.5 text-xs rounded-lg hover:bg-indigo-600 hover:text-white transition-colors"
                >
                  Presentation Mode (F5)
                </button>
                <button
                  onClick={() => {
                    clearBoard();
                    setExportOpen(false);
                  }}
                  class="text-left px-3 py-1.5 text-xs rounded-lg text-red-400 hover:bg-red-600 hover:text-white transition-colors"
                >
                  Clear Canvas
                </button>
              </div>
            </Show>
            <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleImportJson} class="hidden" />
          </div>
        </div>
      </header>
    </Show>
  );
}
