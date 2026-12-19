import { createSignal } from "solid-js";
import type { RecordingMetadata, RecordingStopReason } from "../types";
import { boardStore, showToast } from "./boardStore";
import {
  broadcastRecordingStarted,
  broadcastRecordingStopped,
  collabStore,
  registerRecordingHooks,
} from "./collabStore";
import { isOpfsSupported, opfsStorage } from "../utils/opfsStorage";
import {
  startCompositeSessionRecorder,
  type ActiveSessionRecorder,
} from "../utils/recording";

const [isRecording, setIsRecording] = createSignal(false);
const [isFinalizing, setIsFinalizing] = createSignal(false);
const [elapsedMs, setElapsedMs] = createSignal(0);
const [recordings, setRecordings] = createSignal<RecordingMetadata[]>([]);
const [recordingsModalOpen, setRecordingsModalOpen] = createSignal(false);
const [opfsSupported] = createSignal(isOpfsSupported());

let activeRecorder: ActiveSessionRecorder | null = null;
let elapsedTimer: ReturnType<typeof setInterval> | undefined;

function clearElapsedTimer(): void {
  if (elapsedTimer !== undefined) {
    clearInterval(elapsedTimer);
    elapsedTimer = undefined;
  }
}

export async function refreshRecordings(): Promise<RecordingMetadata[]> {
  if (!opfsSupported()) return [];
  try {
    const list = await opfsStorage.listRecordings();
    setRecordings(list);
    return list;
  } catch {
    return [];
  }
}

export async function startSessionRecording(): Promise<boolean> {
  if (isRecording() || isFinalizing()) return false;
  if (!opfsSupported()) {
    showToast("OPFS recording is not supported in this browser");
    return false;
  }

  try {
    const recorder = await startCompositeSessionRecorder({
      roomId: collabStore.roomId() || "local",
      getTheme: () => boardStore.theme(),
      getAudioStreams: () => {
        const streams: MediaStream[] = [];
        const local = collabStore.localStream();
        if (local && !collabStore.micMuted()) {
          streams.push(local);
        }
        streams.push(...collabStore.getAllRemoteStreams());
        return streams;
      },
      onError: (err) => {
        console.error("[Eqcalidraw] Recording error:", err);
      },
    });

    activeRecorder = recorder;
    setIsRecording(true);
    setElapsedMs(0);
    clearElapsedTimer();
    elapsedTimer = setInterval(() => {
      if (activeRecorder) {
        setElapsedMs(Date.now() - activeRecorder.startedAt);
      }
    }, 250);

    broadcastRecordingStarted();
    showToast("Recording started — saving live to OPFS");
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to start recording";
    console.error("[Eqcalidraw] Start recording failed:", err);
    showToast(`Recording failed: ${msg}`);
    setIsRecording(false);
    return false;
  }
}

export async function stopSessionRecording(
  reason: RecordingStopReason = "user-stopped"
): Promise<RecordingMetadata | null> {
  const recorder = activeRecorder;
  if (!recorder) {
    setIsRecording(false);
    clearElapsedTimer();
    return null;
  }

  activeRecorder = null;
  setIsRecording(false);
  setIsFinalizing(true);
  clearElapsedTimer();

  if (reason === "user-stopped") {
    broadcastRecordingStopped("host-stopped");
  }

  try {
    const meta = await recorder.stop(reason);
    await refreshRecordings();

    if (reason === "host-left") {
      showToast("Session host left — recording saved to OPFS");
    } else if (reason === "host-stopped") {
      showToast("Host stopped recording — saved to OPFS");
    } else if (meta) {
      showToast("Recording saved to OPFS");
    }
    return meta;
  } catch (err) {
    console.error("[Eqcalidraw] Stop recording failed:", err);
    showToast("Error finalizing recording");
    return null;
  } finally {
    setIsFinalizing(false);
    setElapsedMs(0);
  }
}

export async function toggleSessionRecording(): Promise<void> {
  if (isRecording()) {
    await stopSessionRecording("user-stopped");
  } else {
    await startSessionRecording();
  }
}

export async function deleteSavedRecording(id: string): Promise<void> {
  try {
    const next = await opfsStorage.deleteRecording(id);
    setRecordings(next);
    showToast("Recording deleted from OPFS");
  } catch (err) {
    console.error("[Eqcalidraw] Delete recording failed:", err);
    showToast("Failed to delete recording");
  }
}

export async function downloadSavedRecording(meta: RecordingMetadata): Promise<void> {
  try {
    const file = await opfsStorage.getRecordingFile(meta.filename);
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = meta.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`Downloading ${meta.filename}`);
  } catch (err) {
    console.error("[Eqcalidraw] Download recording failed:", err);
    showToast("Failed to read recording from OPFS");
  }
}

// Register auto-stop hooks with collabStore so host-quit stops & flushes recording cleanly
registerRecordingHooks({
  onAutoStop: (reason) => {
    if (activeRecorder) {
      void stopSessionRecording(reason);
    }
  },
  isRecording: () => isRecording(),
});

// Flush recording cleanly if the tab is closed / hidden
if (typeof window !== "undefined") {
  const flushOnUnload = () => {
    if (activeRecorder) {
      void stopSessionRecording("page-unload");
    }
  };
  window.addEventListener("pagehide", flushOnUnload);
  window.addEventListener("beforeunload", flushOnUnload);
}

export const recordingStore = {
  isRecording,
  isFinalizing,
  elapsedMs,
  recordings,
  recordingsModalOpen,
  setRecordingsModalOpen,
  opfsSupported,
};
