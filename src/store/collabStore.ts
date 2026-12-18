import { createSignal } from "solid-js";
import { joinRoom, type Room } from "trystero/mqtt";
import type { BoardElement, PeerCursor, PeerMeta, RemotePeer } from "../types";
import {
  boardStore,
  registerBoardMutationHook,
  setElements,
  showToast,
} from "./boardStore";

const APP_ID = "eqcalidraw-mathdraw-v1";

const PEER_COLORS = [
  "#38bdf8", "#4ade80", "#f472b6", "#facc15",
  "#c084fc", "#fb923c", "#f87171", "#2dd4bf",
];

function randomRoomId(): string {
  const words = ["euler", "gauss", "fourier", "hilbert", "noether", "riemann", "ramanujan", "cauchy"];
  const word = words[Math.floor(Math.random() * words.length)];
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${word}-${suffix}`;
}

function getDefaultName(): string {
  try {
    const saved = localStorage.getItem("eqcalidraw_display_name");
    if (saved) return saved;
  } catch {
    // ignore
  }
  return `Guest ${Math.floor(100 + Math.random() * 900)}`;
}

const myColor = PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)];

const [roomId, setRoomId] = createSignal<string | null>(null);
const [connectionStatus, setConnectionStatus] = createSignal<"disconnected" | "connecting" | "connected">("disconnected");
const [sidebarOpen, setSidebarOpen] = createSignal<boolean>(false);

const [displayName, setDisplayNameRaw] = createSignal<string>(getDefaultName());
const [micMuted, setMicMuted] = createSignal<boolean>(true);
const [cameraOn, setCameraOn] = createSignal<boolean>(false);
const [localStream, setLocalStream] = createSignal<MediaStream | null>(null);
const [mediaError, setMediaError] = createSignal<string | null>(null);

const [peers, setPeers] = createSignal<Record<string, RemotePeer>>({});

let activeRoom: Room | null = null;
let sendBoardSync: ((payload: { elements: BoardElement[]; ts: number }, targetPeer?: string) => void) | null = null;
let sendMeta: ((meta: PeerMeta, targetPeer?: string) => void) | null = null;
let sendCursor: ((pos: { x: number; y: number }) => void) | null = null;
let lastBoardBroadcastTs = 0;
let lastCursorSentAt = 0;

function getMyMeta(): PeerMeta {
  return {
    name: displayName(),
    color: myColor,
    micMuted: micMuted(),
    cameraOn: cameraOn(),
  };
}

export function setDisplayName(name: string): void {
  const cleaned = name.slice(0, 32);
  setDisplayNameRaw(cleaned);
  try {
    localStorage.setItem("eqcalidraw_display_name", cleaned);
  } catch {
    // ignore
  }
  if (sendMeta && activeRoom) {
    sendMeta(getMyMeta());
  }
}

export function getShareUrl(id?: string): string {
  const targetId = id || roomId();
  const url = new URL(window.location.href);
  if (targetId) {
    url.searchParams.set("room", targetId);
  }
  return url.toString();
}

function updateUrlRoomParam(id: string | null): void {
  const url = new URL(window.location.href);
  if (id) {
    url.searchParams.set("room", id);
  } else {
    url.searchParams.delete("room");
  }
  window.history.replaceState({}, "", url.toString());
}

export function joinCollabRoom(requestedRoomId?: string): string {
  const id = (requestedRoomId || randomRoomId()).trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) return "";

  if (activeRoom && roomId() === id) {
    setSidebarOpen(true);
    return id;
  }

  leaveCollabRoom(false);
  setRoomId(id);
  setConnectionStatus("connecting");
  setSidebarOpen(true);
  updateUrlRoomParam(id);

  try {
    const room = joinRoom({ appId: APP_ID }, id);
    activeRoom = room;
    setConnectionStatus("connected");

    type WireMeta = { name: string; color: string; micMuted: boolean; cameraOn: boolean };
    const [txBoard, rxBoard] = room.makeAction<{ json: string; ts: number }>("boardSync");
    const [txMeta, rxMeta] = room.makeAction<WireMeta>("peerMeta");
    const [txCursor, rxCursor] = room.makeAction<{ x: number; y: number }>("cursor");

    sendBoardSync = (payload, targetPeer) => {
      txBoard({ json: JSON.stringify(payload.elements), ts: payload.ts }, targetPeer);
    };
    sendMeta = (meta, targetPeer) => {
      txMeta({ ...meta }, targetPeer);
    };
    sendCursor = (pos) => {
      txCursor(pos);
    };

    room.onPeerJoin((peerId) => {
      setPeers((prev) => ({
        ...prev,
        [peerId]: prev[peerId] ?? {
          id: peerId,
          meta: { name: `Peer ${peerId.slice(0, 4)}`, color: "#38bdf8", micMuted: true, cameraOn: false },
          stream: null,
          cursor: null,
        },
      }));
      // Send our metadata and current board state to the joining peer
      txMeta({ ...getMyMeta() }, peerId);
      txBoard({ json: JSON.stringify(boardStore.elements()), ts: Date.now() }, peerId);
      const stream = localStream();
      if (stream) {
        try {
          room.addStream(stream, peerId);
        } catch {
          // ignore if peer disconnects mid-add
        }
      }
      showToast("A collaborator joined the room");
    });

    room.onPeerLeave((peerId) => {
      setPeers((prev) => {
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      showToast("A collaborator left the room");
    });

    room.onPeerStream((stream, peerId) => {
      setPeers((prev) => {
        const existing = prev[peerId] ?? {
          id: peerId,
          meta: { name: `Peer ${peerId.slice(0, 4)}`, color: "#38bdf8", micMuted: false, cameraOn: true },
          stream: null,
          cursor: null,
        };
        return {
          ...prev,
          [peerId]: { ...existing, stream },
        };
      });
    });

    rxBoard((payload) => {
      if (!payload || typeof payload.json !== "string") return;
      if (payload.ts && payload.ts < lastBoardBroadcastTs) return;
      try {
        const parsed = JSON.parse(payload.json);
        if (!Array.isArray(parsed)) return;
        lastBoardBroadcastTs = payload.ts || Date.now();
        setElements(parsed as BoardElement[], { broadcast: false, persist: false });
      } catch {
        // ignore malformed payload
      }
    });

    rxMeta((meta, peerId) => {
      setPeers((prev) => {
        const existing = prev[peerId] ?? {
          id: peerId,
          meta,
          stream: null,
          cursor: null,
        };
        return {
          ...prev,
          [peerId]: { ...existing, meta },
        };
      });
    });

    rxCursor((pos, peerId) => {
      setPeers((prev) => {
        const existing = prev[peerId];
        if (!existing) return prev;
        const cursor: PeerCursor = {
          x: pos.x,
          y: pos.y,
          name: existing.meta.name,
          color: existing.meta.color,
          lastSeen: Date.now(),
        };
        return {
          ...prev,
          [peerId]: { ...existing, cursor },
        };
      });
    });

    // Attach local stream if already active
    const existingStream = localStream();
    if (existingStream) {
      room.addStream(existingStream);
    }

    showToast(`Connected to room "${id}"`);
  } catch (err) {
    console.error("[Eqcalidraw] WebRTC join error:", err);
    setConnectionStatus("disconnected");
    showToast("Could not connect to signaling relay");
  }

  return id;
}

export function leaveCollabRoom(showNotification = true): void {
  if (activeRoom) {
    try {
      activeRoom.leave();
    } catch {
      // ignore
    }
    activeRoom = null;
  }
  sendBoardSync = null;
  sendMeta = null;
  sendCursor = null;
  setPeers({});
  setRoomId(null);
  setConnectionStatus("disconnected");
  updateUrlRoomParam(null);
  stopLocalMedia();
  if (showNotification) showToast("Left collaboration room");
}

export async function shareRoomLink(): Promise<void> {
  const id = roomId() || joinCollabRoom();
  const url = getShareUrl(id);
  try {
    await navigator.clipboard.writeText(url);
    showToast("Room invite link copied!");
  } catch {
    showToast(`Room ready: ?room=${id}`);
  }
}

export function broadcastCursor(worldX: number, worldY: number): void {
  if (!sendCursor || !activeRoom) return;
  const now = Date.now();
  if (now - lastCursorSentAt < 45) return;
  lastCursorSentAt = now;
  sendCursor({ x: worldX, y: worldY });
}

// Media (Camera & Microphone) controls
function attachStreamToRoom(stream: MediaStream): void {
  if (!activeRoom) return;
  try {
    activeRoom.addStream(stream);
  } catch {
    // ignore
  }
}

export function stopLocalMedia(): void {
  const s = localStream();
  if (s) {
    if (activeRoom) {
      try {
        activeRoom.removeStream(s);
      } catch {
        // ignore
      }
    }
    s.getTracks().forEach((t) => t.stop());
    setLocalStream(null);
  }
  setCameraOn(false);
  setMicMuted(true);
  setMediaError(null);
}

export async function toggleMicrophone(): Promise<void> {
  setMediaError(null);
  const current = localStream();
  const audioTracks = current?.getAudioTracks() ?? [];

  if (audioTracks.length > 0) {
    const nextMuted = !micMuted();
    audioTracks.forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
    if (sendMeta && activeRoom) sendMeta(getMyMeta());
    showToast(nextMuted ? "Microphone muted" : "Microphone unmuted");
    return;
  }

  // Request audio track if not acquired yet
  if (!navigator.mediaDevices?.getUserMedia) {
    setMediaError("Media devices are not supported in this browser.");
    showToast("No microphone available");
    return;
  }

  try {
    const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const nextStream = current ? new MediaStream([...current.getTracks(), ...audioStream.getAudioTracks()]) : audioStream;
    if (current && activeRoom) {
      try { activeRoom.removeStream(current); } catch { /* ignore */ }
    }
    setLocalStream(nextStream);
    setMicMuted(false);
    attachStreamToRoom(nextStream);
    if (sendMeta && activeRoom) sendMeta(getMyMeta());
    showToast("Microphone unmuted");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Microphone permission denied";
    setMediaError(`Mic unavailable: ${msg}`);
    setMicMuted(true);
    showToast("Microphone unavailable");
  }
}

export async function toggleCamera(): Promise<void> {
  setMediaError(null);
  const current = localStream();
  const videoTracks = current?.getVideoTracks() ?? [];

  if (cameraOn() && videoTracks.length > 0) {
    // Turn camera off cleanly by stopping video tracks so camera LED turns off
    if (activeRoom && current) {
      try { activeRoom.removeStream(current); } catch { /* ignore */ }
    }
    videoTracks.forEach((t) => t.stop());
    const remainingAudio = current ? current.getAudioTracks() : [];
    const nextStream = remainingAudio.length > 0 ? new MediaStream(remainingAudio) : null;
    setLocalStream(nextStream);
    setCameraOn(false);
    if (nextStream) attachStreamToRoom(nextStream);
    if (sendMeta && activeRoom) sendMeta(getMyMeta());
    showToast("Camera turned off");
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    setMediaError("Camera is not supported in this browser.");
    showToast("No camera available");
    return;
  }

  try {
    const videoStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: "user" },
      audio: false,
    });
    const nextStream = current
      ? new MediaStream([...current.getAudioTracks(), ...videoStream.getVideoTracks()])
      : videoStream;
    if (current && activeRoom) {
      try { activeRoom.removeStream(current); } catch { /* ignore */ }
    }
    setLocalStream(nextStream);
    setCameraOn(true);
    attachStreamToRoom(nextStream);
    if (sendMeta && activeRoom) sendMeta(getMyMeta());
    showToast("Camera turned on");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Camera permission denied";
    setMediaError(`Camera unavailable: ${msg}`);
    setCameraOn(false);
    showToast("Camera unavailable");
  }
}

// Wire board mutations to WebRTC broadcast
let boardSyncTimer: ReturnType<typeof setTimeout> | undefined;
registerBoardMutationHook((els) => {
  if (!sendBoardSync || !activeRoom) return;
  if (boardSyncTimer) clearTimeout(boardSyncTimer);
  boardSyncTimer = setTimeout(() => {
    const ts = Date.now();
    lastBoardBroadcastTs = ts;
    sendBoardSync?.({ elements: els, ts });
  }, 30);
});

export function initCollabFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("room");
  if (urlRoom) {
    joinCollabRoom(urlRoom);
  }
}

export const collabStore = {
  roomId,
  connectionStatus,
  sidebarOpen,
  setSidebarOpen,
  displayName,
  myColor,
  micMuted,
  cameraOn,
  localStream,
  mediaError,
  peers,
};
