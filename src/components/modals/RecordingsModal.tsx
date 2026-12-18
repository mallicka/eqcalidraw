import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";
import type { RecordingMetadata, RecordingStopReason } from "../../types";
import { boardStore, showToast } from "../../store/boardStore";
import {
  deleteSavedRecording,
  downloadSavedRecording,
  recordingStore,
  refreshRecordings,
} from "../../store/recordingStore";
import { formatBytes, formatDuration, opfsStorage } from "../../utils/opfsStorage";

function formatReasonLabel(reason: RecordingStopReason): string {
  switch (reason) {
    case "host-left":
      return "Host left";
    case "host-stopped":
      return "Host stopped";
    case "page-unload":
      return "Tab closed";
    case "error":
      return "Ended on error";
    default:
      return "Stopped";
  }
}

export function RecordingsModal() {
  const [previewRec, setPreviewRec] = createSignal<RecordingMetadata | null>(null);
  const [previewUrl, setPreviewUrl] = createSignal<string | null>(null);
  const [loadingId, setLoadingId] = createSignal<string | null>(null);

  const isDark = () => boardStore.theme() === "dark";

  const clearPreview = () => {
    const url = previewUrl();
    if (url) {
      URL.revokeObjectURL(url);
      setPreviewUrl(null);
    }
    setPreviewRec(null);
  };

  createEffect(() => {
    if (recordingStore.recordingsModalOpen()) {
      void refreshRecordings();
    } else {
      clearPreview();
    }
  });

  onCleanup(() => {
    clearPreview();
  });

  const handlePlay = async (rec: RecordingMetadata) => {
    if (previewRec()?.id === rec.id) {
      clearPreview();
      return;
    }
    setLoadingId(rec.id);
    try {
      const file = await opfsStorage.getRecordingFile(rec.filename);
      const nextUrl = URL.createObjectURL(file);
      clearPreview();
      setPreviewRec(rec);
      setPreviewUrl(nextUrl);
    } catch (err) {
      console.error("[Eqcalidraw] Preview recording failed:", err);
      showToast("Could not open recording from OPFS");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDelete = async (rec: RecordingMetadata) => {
    if (previewRec()?.id === rec.id) {
      clearPreview();
    }
    await deleteSavedRecording(rec.id);
  };

  return (
    <Show when={recordingStore.recordingsModalOpen()}>
      <div
        onClick={() => recordingStore.setRecordingsModalOpen(false)}
        data-testid="recordings-modal"
        class="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          class={`w-full max-w-2xl max-h-[85vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
            isDark()
              ? "bg-gray-900 border-gray-700 text-gray-100"
              : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          {/* Header */}
          <div
            class={`px-5 py-4 border-b flex items-center justify-between ${
              isDark() ? "border-gray-800" : "border-slate-200"
            }`}
          >
            <div>
              <h2 class="text-base font-bold flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-red-500" />
                Session Recordings (OPFS)
              </h2>
              <p class="text-xs text-gray-400 mt-0.5">
                Stored privately on your device in the browser Origin Private File System.
              </p>
            </div>
            <button
              onClick={() => recordingStore.setRecordingsModalOpen(false)}
              title="Close"
              class="p-1.5 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-gray-800 transition-colors"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Inline Video Player */}
          <Show when={previewUrl() && previewRec()}>
            <div
              class={`p-4 border-b flex flex-col gap-2 ${
                isDark() ? "border-gray-800 bg-gray-950/70" : "border-slate-200 bg-slate-50"
              }`}
            >
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold truncate">
                  Playing: {previewRec()!.filename}
                </span>
                <button
                  onClick={clearPreview}
                  class="text-xs text-gray-400 hover:text-gray-200 px-2 py-0.5 rounded bg-gray-800"
                >
                  Close Player
                </button>
              </div>
              <video
                src={previewUrl()!}
                controls
                autoplay
                playsinline
                data-testid="recording-preview-player"
                class="w-full max-h-72 rounded-xl bg-black border border-gray-800"
              />
            </div>
          </Show>

          {/* Recordings List */}
          <div class="flex-1 overflow-y-auto p-4 flex flex-col gap-2.5">
            <Show
              when={recordingStore.recordings().length > 0}
              fallback={
                <div
                  class={`rounded-xl border border-dashed p-8 text-center text-sm ${
                    isDark() ? "border-gray-800 text-gray-400" : "border-slate-300 text-slate-500"
                  }`}
                >
                  No recordings saved yet. Click <span class="font-semibold text-red-400">Record</span> in the top bar or Live Streams sidebar to record your session.
                </div>
              }
            >
              <For each={recordingStore.recordings()}>
                {(rec) => (
                  <div
                    data-testid={`recording-item-${rec.id}`}
                    class={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isDark()
                        ? "bg-gray-950/60 border-gray-800"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div class="min-w-0">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-xs font-semibold font-mono truncate">
                          Room: {rec.roomId}
                        </span>
                        <span
                          class={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                            rec.stoppedReason === "host-left"
                              ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                              : "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                          }`}
                        >
                          {formatReasonLabel(rec.stoppedReason)}
                        </span>
                      </div>
                      <div class="text-[11px] text-gray-400 mt-1 flex items-center gap-2.5 flex-wrap">
                        <span>{new Date(rec.startedAt).toLocaleString()}</span>
                        <span>•</span>
                        <span class="font-mono">{formatDuration(rec.durationMs)}</span>
                        <span>•</span>
                        <span class="font-mono">{formatBytes(rec.sizeBytes)}</span>
                      </div>
                    </div>

                    <div class="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handlePlay(rec)}
                        disabled={loadingId() === rec.id}
                        data-testid="play-recording-btn"
                        class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
                      >
                        {previewRec()?.id === rec.id ? "Hide" : "Play"}
                      </button>
                      <button
                        onClick={() => downloadSavedRecording(rec)}
                        data-testid="download-recording-btn"
                        class={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          isDark()
                            ? "bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200"
                            : "bg-white hover:bg-slate-100 border-slate-300 text-slate-700"
                        }`}
                      >
                        Download
                      </button>
                      <button
                        onClick={() => handleDelete(rec)}
                        data-testid="delete-recording-btn"
                        class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-950/60 hover:bg-red-600 text-red-300 hover:text-white border border-red-800/60 transition-colors"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </div>
        </div>
      </div>
    </Show>
  );
}
