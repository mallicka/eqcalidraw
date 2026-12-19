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
import { FrameModal } from "./components/modals/FrameModal";
import { PresetsModal } from "./components/modals/PresetsModal";
import { ShortcutsModal } from "./components/modals/ShortcutsModal";
import { RecordingsModal } from "./components/modals/RecordingsModal";
import { recordingStore, refreshRecordings } from "./store/recordingStore";
import {
  boardStore,
  bringToFront,
  closeFrameModal,
  closeMathModal,
  closePlotModal,
  deleteSelected,
  duplicateSelected,
  groupSelected,
  openFrameModal,
  openMathModal,
  openPlotModal,
  redo,
  selectAllElements,
  sendToBack,
  setTool,
  toggleLaserPointer,
  togglePresentationMode,
  toggleScaleTool,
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
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        if (boardStore.mathModalOpen()) { closeMathModal(); return; }
        if (boardStore.plotModalOpen()) { closePlotModal(); return; }
        if (boardStore.frameModalOpen()) { closeFrameModal(); return; }
        if (boardStore.shortcutsModalOpen()) { boardStore.setShortcutsModalOpen(false); return; }
        if (boardStore.presetsModalOpen()) { boardStore.setPresetsModalOpen(false); return; }
        if (recordingStore.recordingsModalOpen()) { recordingStore.setRecordingsModalOpen(false); return; }
        if (boardStore.tool() === "scale") { setTool("select"); return; }
        if (boardStore.isPresentationMode()) togglePresentationMode();
        return;
      }

      // Ignore other shortcuts while a modal is open
      if (
        boardStore.mathModalOpen() ||
        boardStore.plotModalOpen() ||
        boardStore.frameModalOpen() ||
        boardStore.presetsModalOpen() ||
        recordingStore.recordingsModalOpen()
      ) {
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
          const selFrame = boardStore.elements().find(
            (el) => boardStore.selectedIds().includes(el.id) && el.type === "frame"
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
          if (selFrame) {
            e.preventDefault();
            openFrameModal(selFrame.id);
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

      // Do not intercept browser shortcuts (Cmd/Ctrl+R, Cmd/Ctrl+T, Cmd/Ctrl+F, etc.)
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "]") { e.preventDefault(); bringToFront(); return; }
      if (e.key === "[") { e.preventDefault(); sendToBack(); return; }
      if (e.key === "Delete" || e.key === "Backspace") { deleteSelected(); return; }

      const lower = e.key.toLowerCase();
      if (lower === "v") setTool("select");
      else if (lower === "k") toggleScaleTool();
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
      else if (lower === "f") setTool("frame");
      else if (lower === "g") openPlotModal(null);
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
          <StylePanel getMathSizeLookup={() => workspaceApi.getMathSizeLookup()} />
          <BottomControls getWorkspaceSize={() => workspaceApi.getSize()} />
          <PresentationBar />
        </main>

        {/* Right-hand Zoom-style Camera & Streams Sidebar */}
        <StreamsSidebar />
      </div>

      {/* Modals & Toast */}
      <MathModal />
      <PlotModal getViewportCenterWorld={() => workspaceApi.getViewportCenterWorld()} />
      <FrameModal />
      <PresetsModal getViewportCenterWorld={() => workspaceApi.getViewportCenterWorld()} />
      <ShortcutsModal />
      <RecordingsModal />
      <Toast />
    </div>
  );
}
