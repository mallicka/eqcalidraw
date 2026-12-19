import { onCleanup, onMount } from "solid-js";
import { Header } from "./components/Header";
import { CanvasWorkspace } from "./components/CanvasWorkspace";
import { StylePanel } from "./components/StylePanel";
import { BottomControls } from "./components/BottomControls";
import { PresentationBar } from "./components/PresentationBar";
import { StreamsSidebar } from "./components/StreamsSidebar";
import { Toast } from "./components/Toast";
import { MathModal } from "./components/modals/MathModal";
import { PlotModal } from "./components/modals/PlotModal";
import { PresetsModal } from "./components/modals/PresetsModal";
import { ShortcutsModal } from "./components/modals/ShortcutsModal";
import { RecordingsModal } from "./components/modals/RecordingsModal";
import { recordingStore, refreshRecordings } from "./store/recordingStore";
import {
  boardStore,
  bringToFront,
  deleteSelected,
  duplicateSelected,
  groupSelected,
  openMathModal,
  openPlotModal,
  redo,
  selectAllElements,
  sendToBack,
  setTool,
  toggleLaserPointer,
  togglePresentationMode,
  undo,
  ungroupSelected,
} from "./store/boardStore";
import { initCollabFromUrl } from "./store/collabStore";

export function App() {
  let workspaceApi = {
    getSize: () => ({ width: window.innerWidth, height: window.innerHeight }),
    getViewportCenterWorld: () => ({ x: 200, y: 200 }),
    getMathSizeLookup: () => (_id: string) => null as { width: number; height: number } | null,
  };

  onMount(() => {
    initCollabFromUrl();
    void refreshRecordings();

    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT")) {
        return;
      }

      if (e.key === "Escape") {
        if (boardStore.mathModalOpen()) { boardStore.setPresetsModalOpen(false); return; }
        if (boardStore.shortcutsModalOpen()) { boardStore.setShortcutsModalOpen(false); return; }
        if (boardStore.presetsModalOpen()) { boardStore.setPresetsModalOpen(false); return; }
        if (recordingStore.recordingsModalOpen()) { recordingStore.setRecordingsModalOpen(false); return; }
        if (boardStore.isPresentationMode()) togglePresentationMode();
        return;
      }

      if (e.key === "F5") {
        e.preventDefault();
        togglePresentationMode();
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        boardStore.setShortcutsModalOpen(!boardStore.shortcutsModalOpen());
        return;
      }

      if (e.key === "Enter" || e.key === "F2") {
        if (boardStore.selectedIds().length > 0) {
          const selMath = boardStore.elements().find(
            (el) => boardStore.selectedIds().includes(el.id) && el.type === "math"
          );
          const selPlot = boardStore.elements().find(
            (el) => boardStore.selectedIds().includes(el.id) && el.type === "plot"
          );
          if (selMath) {
            e.preventDefault();
            openMathModal(selMath.id);
            return;
          }
          if (selPlot) {
            e.preventDefault();
            openPlotModal(selPlot.id);
            return;
          }
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAllElements();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }

      if (e.key === "]") { e.preventDefault(); bringToFront(); return; }
      if (e.key === "[") { e.preventDefault(); sendToBack(); return; }
      if (e.key === "Delete" || e.key === "Backspace") { deleteSelected(); return; }

      const lower = e.key.toLowerCase();
      if (lower === "v") setTool("select");
      else if (lower === "h") setTool("pan");
      else if (lower === "r") setTool("rectangle");
      else if (lower === "d") setTool("diamond");
      else if (lower === "o") setTool("ellipse");
      else if (lower === "a") setTool("arrow");
      else if (lower === "l") {
        if (boardStore.isPresentationMode()) toggleLaserPointer();
        else setTool("line");
      } else if (lower === "p") setTool("pencil");
      else if (lower === "t") setTool("text");
      else if (lower === "m") setTool("math");
      else if (lower === "f") openPlotModal(null);
      else if (lower === "e") setTool("eraser");
    };

    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  return (
    <div class="h-screen w-screen flex flex-col overflow-hidden">
      <Header getMathSizeLookup={() => workspaceApi.getMathSizeLookup()} />

      <div class="flex-1 flex min-h-0 overflow-hidden">
        <main class="relative flex-1 flex min-w-0 h-full overflow-hidden">
          <CanvasWorkspace
            onWorkspaceRef={(api) => {
              workspaceApi = api;
            }}
          />
          <StylePanel />
          <BottomControls getWorkspaceSize={() => workspaceApi.getSize()} />
          <PresentationBar />
        </main>

        {/* Right-hand Zoom-style Camera & Streams Sidebar */}
        <StreamsSidebar />
      </div>

      {/* Modals & Toast */}
      <MathModal />
      <PlotModal getViewportCenterWorld={() => workspaceApi.getViewportCenterWorld()} />
      <PresetsModal getViewportCenterWorld={() => workspaceApi.getViewportCenterWorld()} />
      <ShortcutsModal />
      <RecordingsModal />
      <Toast />
    </div>
  );
}
