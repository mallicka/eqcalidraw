import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";
import { boardStore } from "../store/boardStore";
import {
  collabStore,
  joinCollabRoom,
  leaveCollabRoom,
  setDisplayName,
  shareRoomLink,
  toggleCamera,
  toggleMicrophone,
} from "../store/collabStore";
import {
  recordingStore,
  toggleSessionRecording,
} from "../store/recordingStore";
import { formatDuration } from "../utils/opfsStorage";

interface VideoTileProps {
  peerId: string;
  name: string;
  color: string;
  stream: MediaStream | null;
  cameraOn: boolean;
  micMuted: boolean;
  isLocal?: boolean;
  isHost?: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function VideoTile(props: VideoTileProps) {
  let videoEl: HTMLVideoElement | undefined;
  const [trackVersion, setTrackVersion] = createSignal(0);

  // Guard srcObject assignment strictly so metadata/cursor updates NEVER reset the video decoder
  createEffect(() => {
    const stream = props.stream;
    if (!videoEl) return;
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
      if (stream) {
        videoEl.play().catch(() => {});
      }
    }
  });

  // Reactively listen for track changes on the MediaStream without touching srcObject
  createEffect(() => {
    const stream = props.stream;
    if (!stream) return;
    const bump = () => setTrackVersion((v) => v + 1);
    stream.addEventListener("addtrack", bump);
    stream.addEventListener("removetrack", bump);
    const tracks = stream.getVideoTracks();
    for (const t of tracks) {
      t.addEventListener("ended", bump);
      t.addEventListener("mute", bump);
      t.addEventListener("unmute", bump);
    }
    onCleanup(() => {
      stream.removeEventListener("addtrack", bump);
      stream.removeEventListener("removetrack", bump);
      for (const t of tracks) {
        t.removeEventListener("ended", bump);
        t.removeEventListener("mute", bump);
        t.removeEventListener("unmute", bump);
      }
    });
  });

  const hasLiveVideo = () => {
    trackVersion();
    const s = props.stream;
    if (!s || !props.cameraOn) return false;
    return s.getVideoTracks().some((t) => t.readyState === "live" && t.enabled);
  };

  return (
    <div
      data-testid={props.isLocal ? "local-video-tile" : `remote-video-tile-${props.peerId}`}
      style={{ contain: "layout paint" }}
      class="relative rounded-xl overflow-hidden bg-gray-950 border border-gray-800 aspect-video flex items-center justify-center group shadow-inner"
    >
      <video
        ref={videoEl}
        autoplay
        playsinline
        muted={Boolean(props.isLocal)}
        data-eq-stream-tile="true"
        data-peer-id={props.peerId}
        data-peer-name={props.name}
        data-is-local={props.isLocal ? "true" : "false"}
        style={{
          transform: props.isLocal ? "scaleX(-1) translateZ(0)" : "translateZ(0)",
          "will-change": "transform",
        }}
        class={`w-full h-full object-cover ${
          hasLiveVideo() ? "opacity-100" : "opacity-0 absolute inset-0 pointer-events-none"
        }`}
      />

      <Show when={!hasLiveVideo()}>
        <div class="flex flex-col items-center justify-center gap-1.5">
          <div
            class="w-12 h-12 rounded-full flex items-center justify-center text-base font-bold text-gray-950 shadow-md"
            style={{ "background-color": props.color }}
          >
            {getInitials(props.name)}
          </div>
          <span class="text-[11px] text-gray-400">Camera off</span>
        </div>
      </Show>

      {/* Bottom overlay name + host + mic badges */}
      <div class="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span
            class="w-2 h-2 rounded-full shrink-0"
            style={{ "background-color": props.color }}
          />
          <span class="text-xs font-medium text-white truncate">
            {props.name}
            {props.isLocal ? " (You)" : ""}
          </span>
          <Show when={props.isHost}>
            <span class="px-1.5 py-0.2 rounded bg-indigo-500/80 text-[9px] font-semibold uppercase tracking-wide text-white shrink-0">
              Host
            </span>
          </Show>
        </div>

        <div class="flex items-center gap-1 shrink-0">
          <span
            title={props.micMuted ? "Muted" : "Mic active"}
            class={`w-5 h-5 rounded-md flex items-center justify-center ${
              props.micMuted ? "bg-red-500/80 text-white" : "bg-emerald-500/80 text-white"
            }`}
          >
            <Show
              when={!props.micMuted}
              fallback={
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                </svg>
              }
            >
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              </svg>
            </Show>
          </span>
        </div>
      </div>
    </div>
  );
}

// Fine-grained remote tile wrapper keyed strictly by stable peerId string
function RemoteVideoTile(props: { peerId: string }) {
  const meta = () => collabStore.peerMetaById[props.peerId];
  return (
    <VideoTile
      peerId={props.peerId}
      name={meta()?.name ?? `Peer ${props.peerId.slice(0, 4)}`}
      color={meta()?.color ?? "#38bdf8"}
      stream={collabStore.getRemoteStream(props.peerId)}
      cameraOn={Boolean(meta()?.cameraOn)}
      micMuted={meta()?.micMuted ?? true}
      isHost={collabStore.hostPeerId() === props.peerId}
    />
  );
}

export function StreamsSidebar() {
  const [joinInput, setJoinInput] = createSignal("");
  const isDark = () => boardStore.theme() === "dark";
  const peerIds = () => collabStore.peerIds();

  return (
    <Show when={collabStore.sidebarOpen()}>
      <aside
        onMouseDown={(e) => e.stopPropagation()}
        class={`w-72 sm:w-80 shrink-0 border-l flex flex-col h-full z-20 ${
          isDark()
            ? "bg-gray-900 border-gray-800 text-gray-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        {/* Sidebar Header */}
        <div
          class={`px-4 py-3 border-b flex items-center justify-between ${
            isDark() ? "border-gray-800" : "border-slate-200"
          }`}
        >
          <div class="flex items-center gap-2">
            <span
              class={`w-2.5 h-2.5 rounded-full ${
                collabStore.connectionStatus() === "connected"
                  ? "bg-emerald-400 animate-pulse"
                  : collabStore.connectionStatus() === "connecting"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-gray-500"
              }`}
            />
            <div>
              <h2 class="text-xs font-semibold tracking-wide uppercase">
                Live Streams ({peerIds().length + 1})
              </h2>
              <p class="text-[11px] text-gray-400 font-mono">
                {collabStore.roomId() ? `Room: ${collabStore.roomId()}` : "Not in a room yet"}
              </p>
            </div>
          </div>

          <button
            onClick={() => collabStore.setSidebarOpen(false)}
            title="Close Sidebar"
            class="p-1 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-gray-800 transition-colors"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Display Name & Room Controls */}
        <div
          class={`px-4 py-3 border-b flex flex-col gap-2.5 ${
            isDark() ? "border-gray-800 bg-gray-900/50" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div>
            <label class="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              Your Display Name
            </label>
            <input
              type="text"
              value={collabStore.displayName()}
              onInput={(e) => setDisplayName(e.currentTarget.value)}
              placeholder="Enter your name"
              class={`w-full mt-1 px-2.5 py-1.5 rounded-lg text-xs border outline-none focus:border-indigo-500 ${
                isDark()
                  ? "bg-gray-950 border-gray-700 text-gray-100"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            />
          </div>

          <Show
            when={collabStore.roomId()}
            fallback={
              <div class="flex flex-col gap-2">
                <button
                  onClick={() => shareRoomLink()}
                  class="w-full py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25 transition-colors"
                >
                  Start & Copy Shareable Link
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (joinInput().trim()) {
                      joinCollabRoom(joinInput().trim());
                      setJoinInput("");
                    }
                  }}
                  class="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={joinInput()}
                    onInput={(e) => setJoinInput(e.currentTarget.value)}
                    placeholder="Or enter room ID..."
                    class={`flex-1 px-2.5 py-1.5 rounded-lg text-xs border outline-none focus:border-indigo-500 ${
                      isDark()
                        ? "bg-gray-950 border-gray-700 text-gray-100"
                        : "bg-white border-slate-300 text-slate-900"
                    }`}
                  />
                  <button
                    type="submit"
                    class="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700"
                  >
                    Join
                  </button>
                </form>
              </div>
            }
          >
            <div class="flex gap-1.5">
              <button
                onClick={() => shareRoomLink()}
                class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                Copy Invite Link
              </button>
              <button
                onClick={() => leaveCollabRoom(true)}
                class="py-1.5 px-2.5 rounded-lg text-xs font-medium bg-red-950/60 hover:bg-red-600 text-red-300 hover:text-white border border-red-800/60 transition-colors"
              >
                Leave
              </button>
            </div>
          </Show>

          <Show when={collabStore.mediaError()}>
            {(err) => (
              <p class="text-[11px] text-amber-400 bg-amber-950/40 border border-amber-800/50 rounded-lg px-2.5 py-1.5">
                {err()}
              </p>
            )}
          </Show>
        </div>

        {/* Participant Video Streams List */}
        <div class="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
          {/* Local tile */}
          <VideoTile
            peerId={collabStore.localPeerId}
            name={collabStore.displayName()}
            color={collabStore.myColor}
            stream={collabStore.localStream()}
            cameraOn={collabStore.cameraOn()}
            micMuted={collabStore.micMuted()}
            isLocal
            isHost={Boolean(collabStore.roomId()) && collabStore.isSessionHost()}
          />

          {/* Remote peers keyed strictly by stable peerId string */}
          <For each={peerIds()}>
            {(peerId) => <RemoteVideoTile peerId={peerId} />}
          </For>

          <Show when={collabStore.roomId() && peerIds().length === 0}>
            <div
              class={`rounded-xl border border-dashed p-4 text-center text-xs ${
                isDark() ? "border-gray-800 text-gray-500" : "border-slate-300 text-slate-500"
              }`}
            >
              Waiting for peers to join via your share link. Board changes & video streams sync live over WebRTC.
            </div>
          </Show>
        </div>

        {/* Bottom Zoom-style Media & Recording Dock */}
        <div
          class={`p-3 border-t flex flex-col gap-2 ${
            isDark() ? "border-gray-800 bg-gray-950/70" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div class="flex items-center gap-2">
            <button
              onClick={() => toggleSessionRecording()}
              disabled={recordingStore.isFinalizing()}
              data-testid="sidebar-record-btn"
              class={`flex-1 py-1.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-50 ${
                recordingStore.isRecording()
                  ? "bg-red-600 border-red-500 text-white hover:bg-red-500 shadow-sm shadow-red-600/30"
                  : isDark()
                    ? "bg-gray-800 border-gray-700 text-gray-200 hover:bg-red-600/20 hover:border-red-500/50 hover:text-red-300"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-red-50 hover:border-red-400 hover:text-red-600"
              }`}
            >
              <span
                class={`w-2 h-2 rounded-full ${
                  recordingStore.isRecording() ? "bg-white animate-pulse" : "bg-red-500"
                }`}
              />
              <span>
                {recordingStore.isRecording()
                  ? `Stop ${formatDuration(recordingStore.elapsedMs())}`
                  : recordingStore.isFinalizing()
                    ? "Saving..."
                    : "Record Session"}
              </span>
            </button>

            <button
              onClick={() => recordingStore.setRecordingsModalOpen(true)}
              data-testid="sidebar-recordings-btn"
              title="Saved OPFS Recordings"
              class={`py-1.5 px-2.5 rounded-xl text-xs font-medium border flex items-center gap-1 transition-colors ${
                isDark()
                  ? "bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
              </svg>
              <span>{recordingStore.recordings().length}</span>
            </button>
          </div>

          <div class="flex items-center justify-center gap-2.5">
            <button
              onClick={() => toggleMicrophone()}
              data-testid="toggle-mic-btn"
              class={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                collabStore.micMuted()
                  ? "bg-red-600/20 border-red-500/50 text-red-300 hover:bg-red-600 hover:text-white"
                  : "bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600 hover:text-white"
              }`}
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              </svg>
              <span>{collabStore.micMuted() ? "Unmute" : "Mute"}</span>
            </button>

            <button
              onClick={() => toggleCamera()}
              data-testid="toggle-cam-btn"
              class={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                collabStore.cameraOn()
                  ? "bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                  : "bg-gray-800 border-gray-700 text-gray-300 hover:bg-indigo-600 hover:text-white hover:border-indigo-500"
              }`}
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              <span>{collabStore.cameraOn() ? "Cam Off" : "Cam On"}</span>
            </button>
          </div>
        </div>
      </aside>
    </Show>
  );
}
