import { createSignal, type Accessor, type Setter } from "solid-js";
import { createStore } from "solid-js/store";
import { joinRoom, selfId, type Room } from "trystero/mqtt";
import type {
  BoardElement,
  PeerCursor,
  PeerMeta,
  SessionControlMessage,
} from "../types";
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
const localPeerId = selfId;

const [roomId, setRoomId] = createSignal<string | null>(null);
const [connectionStatus, setConnectionStatus] = createSignal<"disconnected" | "connecting" | "connected">("disconnected");
const [sidebarOpen, setSidebarOpen] = createSignal<boolean>(false);

const [displayName, setDisplayNameRaw] = createSignal<string>(getDefaultName());
const [micMuted, setMicMuted] = createSignal<boolean>(true);
const [cameraOn, setCameraOn] = createSignal<boolean>(false);
const [localStream, setLocalStream] = createSignal<MediaStream | null>(null);
const [mediaError, setMediaError] = createSignal<string | null>(null);

// Session host & recording starter tracking
const [hostPeerId, setHostPeerId] = createSignal<string | null>(null);
const [recordingStarterPeerId, setRecordingStarterPeerId] = createSignal<string | null>(null);
const [remoteHostRecording, setRemoteHostRecording] = createSignal<boolean>(false);
let hostCreatedAt = 0;
let joinedAsCreator = false;

// Decoupled peer state to prevent SolidJS <For> remounting <video> elements:
// 1. peerIds: ONLY changes on join/leave (primitive strings -> stable <For> keys)
const [peerIds, setPeerIds] = createSignal<string[]>([]);
// 2. peerMetaById: Fine-grained Solid store for mutable metadata (name, color, micMuted, cameraOn)
const [peerMetaById, setPeerMetaById] = createStore<Record<string, PeerMeta>>({});
// 3. remoteStreamSignals: Per-peer raw signals (NEVER proxied by createStore!) so MediaStream stays native & isolated
const remoteStreamSignals = new Map<string, [Accessor<MediaStream | null>, Setter<MediaStream | null>]>();
const [remoteStreamVersion, setRemoteStreamVersion] = createSignal(0);
// 4. remoteCursors: High-frequency cursor positions completely isolated from peer list & video tiles
const [remoteCursors, setRemoteCursors] = createSignal<Record<string, PeerCursor>>({});

// Track which MediaStream was already sent to each peer to prevent redundant addStream renegotiation
const attachedStreamsByPeer = new Map<string, MediaStream>();

let activeRoom: Room | null = null;
let sendBoardSync: ((payload: { elements: BoardElement[]; ts: number }, targetPeer?: string) => void) | null = null;
let sendMeta: ((meta: PeerMeta, targetPeer?: string) => void) | null = null;
let sendCursor: ((pos: { x: number; y: number }) => void) | null = null;
let sendSessionCtrl: ((msg: SessionControlMessage, targetPeer?: string) => void) | null = null;
let lastBoardBroadcastTs = 0;
let lastCursorSentAt = 0;

// Hooks wired by recordingStore (avoids circular dependency)
let recordingAutoStopHandler: ((reason: "host-left" | "host-stopped") => void) | null = null;
let isRecordingProvider: (() => boolean) | null = null;

export function registerRecordingHooks(hooks: {
  onAutoStop: (reason: "host-left" | "host-stopped") => void;
  isRecording: () => boolean;
}): void {
  recordingAutoStopHandler = hooks.onAutoStop;
  isRecordingProvider = hooks.isRecording;
}

function getOrCreateStreamSignal(peerId: string): [Accessor<MediaStream | null>, Setter<MediaStream | null>] {
  let pair = remoteStreamSignals.get(peerId);
  if (!pair) {
    pair = createSignal<MediaStream | null>(null);
    remoteStreamSignals.set(peerId, pair);
  }
  return pair;
}

export function getRemoteStream(peerId: string): MediaStream | null {
  return getOrCreateStreamSignal(peerId)[0]();
}

export function getAllRemoteStreams(): MediaStream[] {
  remoteStreamVersion();
  const list: MediaStream[] = [];
  for (const id of peerIds()) {
    const s = remoteStreamSignals.get(id)?.[0]();
    if (s) list.push(s);
  }
  return list;
}

function hasSameTrackSet(a: MediaStream | null, b: MediaStream): boolean {
  if (!a) return false;
  if (a === b) return true;
  if (a.id && b.id && a.id === b.id) {
    const aIds = a.getTracks().map((t) => t.id).sort().join(",");
    const bIds = b.getTracks().map((t) => t.id).sort().join(",");
    return aIds === bIds;
  }
  return false;
}

function defaultPeerMeta(peerId: string): PeerMeta {
  return {
    name: `Peer ${peerId.slice(0, 4)}`,
    color: "#38bdf8",
    micMuted: true,
    cameraOn: false,
  };
}

function applyPeerJoin(peerId: string): void {
  if (!peerMetaById[peerId]) {
    setPeerMetaById(peerId, defaultPeerMeta(peerId));
  }
  getOrCreateStreamSignal(peerId);
  setPeerIds((prev) => (prev.includes(peerId) ? prev : [...prev, peerId]));
}

function applyPeerMeta(peerId: string, meta: PeerMeta): void {
  const existing = peerMetaById[peerId];
  if (!existing) {
    setPeerMetaById(peerId, { ...meta });
    setPeerIds((prev) => (prev.includes(peerId) ? prev : [...prev, peerId]));
  } else {
    if (existing.name !== meta.name) setPeerMetaById(peerId, "name", meta.name);
    if (existing.color !== meta.color) setPeerMetaById(peerId, "color", meta.color);
    if (existing.micMuted !== meta.micMuted) setPeerMetaById(peerId, "micMuted", meta.micMuted);
    if (existing.cameraOn !== meta.cameraOn) setPeerMetaById(peerId, "cameraOn", meta.cameraOn);
  }
}

function applyPeerStream(peerId: string, stream: MediaStream | null): void {
  if (!peerMetaById[peerId]) {
    setPeerMetaById(peerId, {
      ...defaultPeerMeta(peerId),
      micMuted: false,
      cameraOn: Boolean(stream?.getVideoTracks().length),
    });
  }
  setPeerIds((prev) => (prev.includes(peerId) ? prev : [...prev, peerId]));

  const [getStream, setStream] = getOrCreateStreamSignal(peerId);
  const current = getStream();
  if (stream && hasSameTrackSet(current, stream)) {
    return;
  }
  if (current === stream) return;
  setStream(stream);
  setRemoteStreamVersion((v) => v + 1);
}

function applyPeerCursor(peerId: string, pos: { x: number; y: number }): void {
  const meta = peerMetaById[peerId];
  if (!meta) return;
  setRemoteCursors((prev) => ({
    ...prev,
    [peerId]: {
      x: pos.x,
      y: pos.y,
      name: meta.name,
      color: meta.color,
      lastSeen: Date.now(),
    },
  }));
}

function applyPeerLeave(peerId: string): void {
  const wasHost = hostPeerId() === peerId;
  const wasRecordingStarter = recordingStarterPeerId() === peerId;

  attachedStreamsByPeer.delete(peerId);
  remoteStreamSignals.delete(peerId);
  setPeerIds((prev) => prev.filter((id) => id !== peerId));
  setPeerMetaById(peerId, undefined as unknown as PeerMeta);
  setRemoteCursors((prev) => {
    if (!(peerId in prev)) return prev;
    const next = { ...prev };
    delete next[peerId];
    return next;
  });
  setRemoteStreamVersion((v) => v + 1);

  if (wasHost || wasRecordingStarter) {
    setRemoteHostRecording(false);
    if (wasRecordingStarter) setRecordingStarterPeerId(null);
    recordingAutoStopHandler?.("host-left");
  }
}

function applySessionControl(msg: SessionControlMessage, fromPeerId: string): void {
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "host-announce") {
    const currentHost = hostPeerId();
    if (
      !currentHost ||
      (!joinedAsCreator && currentHost === localPeerId) ||
      (msg.createdAt > 0 && msg.createdAt < hostCreatedAt)
    ) {
      setHostPeerId(msg.hostPeerId || fromPeerId);
      hostCreatedAt = msg.createdAt || hostCreatedAt;
    }
    setRemoteHostRecording(Boolean(msg.isRecording));
    if (msg.recordingStarterPeerId) {
      setRecordingStarterPeerId(msg.recordingStarterPeerId);
    }
    return;
  }

  if (msg.type === "recording-started") {
    setRemoteHostRecording(true);
    setRecordingStarterPeerId(msg.starterPeerId || fromPeerId);
    return;
  }

  if (msg.type === "host-ended") {
    setRemoteHostRecording(false);
    setRecordingStarterPeerId(null);
    recordingAutoStopHandler?.(msg.reason === "host-stopped" ? "host-stopped" : "host-left");
    return;
  }

  if (msg.type === "recording-stopped") {
    setRemoteHostRecording(false);
    setRecordingStarterPeerId(null);
    recordingAutoStopHandler?.(msg.reason === "host-left" ? "host-left" : "host-stopped");
  }
}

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

function attachStreamToPeerOnce(room: Room, stream: MediaStream, peerId: string): void {
  if (attachedStreamsByPeer.get(peerId) === stream) return;
  try {
    room.addStream(stream, peerId);
    attachedStreamsByPeer.set(peerId, stream);
  } catch {
    // ignore if peer disconnects mid-add
  }
}

function attachStreamToAllPeers(stream: MediaStream): void {
  if (!activeRoom) return;
  const currentPeers = peerIds();
  if (currentPeers.length === 0) {
    try {
      activeRoom.addStream(stream);
    } catch {
      // ignore
    }
    return;
  }
  for (const pid of currentPeers) {
    attachStreamToPeerOnce(activeRoom, stream, pid);
  }
}

function removeStreamFromAllPeers(stream: MediaStream): void {
  if (!activeRoom) return;
  try {
    activeRoom.removeStream(stream);
  } catch {
    // ignore
  }
  for (const [pid, attached] of attachedStreamsByPeer.entries()) {
    if (attached === stream) {
      attachedStreamsByPeer.delete(pid);
    }
  }
}

export function broadcastRecordingStarted(): void {
  setRecordingStarterPeerId(localPeerId);
  if (sendSessionCtrl && activeRoom) {
    sendSessionCtrl({ type: "recording-started", starterPeerId: localPeerId });
  }
}

export function broadcastRecordingStopped(reason: "host-stopped" | "host-left" = "host-stopped"): void {
  const wasStarter = recordingStarterPeerId() === localPeerId;
  const amHost = hostPeerId() === localPeerId;
  if (wasStarter) {
    setRecordingStarterPeerId(null);
  }
  if (sendSessionCtrl && activeRoom && (wasStarter || amHost)) {
    sendSessionCtrl({
      type: "recording-stopped",
      stoppedBy: localPeerId,
      reason,
    });
  }
}

export function isSessionHost(): boolean {
  const currentRoom = roomId();
  if (!currentRoom) return true;
  return hostPeerId() === localPeerId;
}

export function joinCollabRoom(requestedRoomId?: string): string {
  const isCreator = !requestedRoomId;
  const id = (requestedRoomId || randomRoomId()).trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id) return "";

  if (activeRoom && roomId() === id) {
    setSidebarOpen(true);
    return id;
  }

  leaveCollabRoom(false);
  joinedAsCreator = isCreator;
  hostCreatedAt = Date.now();
  setHostPeerId(localPeerId);
  setRecordingStarterPeerId(null);
  setRemoteHostRecording(false);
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
    const [txSessionCtrl, rxSessionCtrl] = room.makeAction<SessionControlMessage>("sessionCtrl");

    sendBoardSync = (payload, targetPeer) => {
      txBoard({ json: JSON.stringify(payload.elements), ts: payload.ts }, targetPeer);
    };
    sendMeta = (meta, targetPeer) => {
      txMeta({ ...meta }, targetPeer);
    };
    sendCursor = (pos) => {
      txCursor(pos);
    };
    sendSessionCtrl = (msg, targetPeer) => {
      txSessionCtrl(msg, targetPeer);
    };

    room.onPeerJoin((peerId) => {
      applyPeerJoin(peerId);
      txMeta({ ...getMyMeta() }, peerId);
      txSessionCtrl(
        {
          type: "host-announce",
          hostPeerId: hostPeerId() || localPeerId,
          createdAt: hostCreatedAt,
          isRecording: Boolean(isRecordingProvider?.()),
          recordingStarterPeerId: recordingStarterPeerId(),
        },
        peerId
      );
      txBoard({ json: JSON.stringify(boardStore.elements()), ts: Date.now() }, peerId);

      const stream = localStream();
      if (stream) {
        attachStreamToPeerOnce(room, stream, peerId);
      }
      showToast("A collaborator joined the room");
    });

    room.onPeerLeave((peerId) => {
      applyPeerLeave(peerId);
      showToast("A collaborator left the room");
    });

    room.onPeerStream((stream, peerId) => {
      applyPeerStream(peerId, stream);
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
      applyPeerMeta(peerId, meta);
    });

    rxCursor((pos, peerId) => {
      applyPeerCursor(peerId, pos);
    });

    rxSessionCtrl((msg, peerId) => {
      applySessionControl(msg, peerId);
    });

    showToast(`Connected to room "${id}"`);
  } catch (err) {
    console.error("[Eqcalidraw] WebRTC join error:", err);
    setConnectionStatus("disconnected");
    showToast("Could not connect to signaling relay");
  }

  return id;
}

export function leaveCollabRoom(showNotification = true): void {
  const amHost = Boolean(roomId()) && hostPeerId() === localPeerId;
  const amRecordingStarter = recordingStarterPeerId() === localPeerId;

  if (activeRoom && sendSessionCtrl) {
    try {
      if (amHost) {
        sendSessionCtrl({ type: "host-ended", hostPeerId: localPeerId, reason: "host-left" });
      } else if (amRecordingStarter) {
        sendSessionCtrl({ type: "recording-stopped", stoppedBy: localPeerId, reason: "host-left" });
      }
    } catch {
      // ignore
    }
  }

  if ((amHost || amRecordingStarter) && isRecordingProvider?.()) {
    recordingAutoStopHandler?.("host-left");
  }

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
  sendSessionCtrl = null;
  attachedStreamsByPeer.clear();
  remoteStreamSignals.clear();
  setPeerIds([]);
  for (const key of Object.keys(peerMetaById)) {
    setPeerMetaById(key, undefined as unknown as PeerMeta);
  }
  setRemoteCursors({});
  setRemoteStreamVersion((v) => v + 1);
  setHostPeerId(null);
  setRecordingStarterPeerId(null);
  setRemoteHostRecording(false);
  joinedAsCreator = false;
  hostCreatedAt = 0;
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

export function stopLocalMedia(): void {
  const s = localStream();
  if (s) {
    removeStreamFromAllPeers(s);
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

  if (!navigator.mediaDevices?.getUserMedia) {
    setMediaError("Media devices are not supported in this browser.");
    showToast("No microphone available");
    return;
  }

  try {
    const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const nextStream = current ? new MediaStream([...current.getTracks(), ...audioStream.getAudioTracks()]) : audioStream;
    if (current) removeStreamFromAllPeers(current);
    setLocalStream(nextStream);
    setMicMuted(false);
    attachStreamToAllPeers(nextStream);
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
    if (current) removeStreamFromAllPeers(current);
    videoTracks.forEach((t) => t.stop());
    const remainingAudio = current ? current.getAudioTracks() : [];
    const nextStream = remainingAudio.length > 0 ? new MediaStream(remainingAudio) : null;
    setLocalStream(nextStream);
    setCameraOn(false);
    if (nextStream) attachStreamToAllPeers(nextStream);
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
    if (current) removeStreamFromAllPeers(current);
    setLocalStream(nextStream);
    setCameraOn(true);
    attachStreamToAllPeers(nextStream);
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

// Notify peers on tab close / unload
function handlePageUnload(): void {
  if (activeRoom && sendSessionCtrl && hostPeerId() === localPeerId) {
    try {
      sendSessionCtrl({ type: "host-ended", hostPeerId: localPeerId, reason: "host-left" });
    } catch {
      // ignore
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", handlePageUnload);
  window.addEventListener("beforeunload", handlePageUnload);
}

export function initCollabFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("room");
  if (urlRoom) {
    joinCollabRoom(urlRoom);
  }
}

export const collabStore = {
  localPeerId,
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
  hostPeerId,
  isSessionHost,
  recordingStarterPeerId,
  remoteHostRecording,
  peerIds,
  peerMetaById,
  getRemoteStream,
  getAllRemoteStreams,
  remoteCursors,
};

export const _collabInternals = {
  applyPeerJoin,
  applyPeerMeta,
  applyPeerStream,
  applyPeerCursor,
  applyPeerLeave,
  applySessionControl,
  setHostPeerIdForTest: (id: string | null) => setHostPeerId(id),
  setRoomIdForTest: (id: string | null) => setRoomId(id),
  setSidebarOpenForTest: (open: boolean) => setSidebarOpen(open),
  resetForTest: () => {
    attachedStreamsByPeer.clear();
    remoteStreamSignals.clear();
    setPeerIds([]);
    for (const key of Object.keys(peerMetaById)) {
      setPeerMetaById(key, undefined as unknown as PeerMeta);
    }
    setRemoteCursors({});
    setRemoteStreamVersion((v) => v + 1);
    setHostPeerId(null);
    setRecordingStarterPeerId(null);
    setRemoteHostRecording(false);
    setRoomId(null);
    joinedAsCreator = false;
    hostCreatedAt = 0;
  },
};

if (typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__eqcalidrawCollab = _collabInternals;
}
