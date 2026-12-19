import type { RecordingMetadata, RecordingStopReason } from "../types";
import { opfsStorage, type OpfsRecordingWriter } from "./opfsStorage";

export interface SessionRecorderOptions {
  roomId: string;
  getTheme: () => "dark" | "light";
  getAudioStreams: () => MediaStream[];
  onError?: (err: Error) => void;
}

export interface ActiveSessionRecorder {
  id: string;
  filename: string;
  startedAt: number;
  stop: (reason: RecordingStopReason) => Promise<RecordingMetadata | null>;
}

const COMPOSITE_WIDTH = 1280;
const COMPOSITE_HEIGHT = 720;
const FPS = 30;

export function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror = false
): void {
  if (srcW <= 0 || srcH <= 0 || dw <= 0 || dh <= 0) return;
  const srcRatio = srcW / srcH;
  const dstRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcRatio > dstRatio) {
    sw = srcH * dstRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / dstRatio;
    sy = (srcH - sh) / 2;
  }
  ctx.save();
  if (mirror) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

function drawContainCanvas(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): { ox: number; oy: number; scale: number } {
  const srcW = source.width || 1;
  const srcH = source.height || 1;
  const scale = Math.min(dw / srcW, dh / srcH);
  const rw = srcW * scale;
  const rh = srcH * scale;
  const ox = dx + (dw - rw) / 2;
  const oy = dy + (dh - rh) / 2;
  ctx.drawImage(source, 0, 0, srcW, srcH, ox, oy, rw, rh);
  return { ox, oy, scale };
}

export async function startCompositeSessionRecorder(
  options: SessionRecorderOptions
): Promise<ActiveSessionRecorder> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("MediaRecorder is not supported in this browser.");
  }

  const startedAt = Date.now();
  const safeRoom = (options.roomId || "local").replace(/[^a-zA-Z0-9_-]/g, "");
  const id = `rec-${startedAt}-${Math.random().toString(36).slice(2, 6)}`;
  const filename = `eqcalidraw-${safeRoom}-${startedAt}.webm`;

  const writer: OpfsRecordingWriter = await opfsStorage.openRecordingWriter(filename);

  const compositeCanvas = document.createElement("canvas");
  compositeCanvas.width = COMPOSITE_WIDTH;
  compositeCanvas.height = COMPOSITE_HEIGHT;
  const ctx = compositeCanvas.getContext("2d");
  if (!ctx) {
    await writer.abort();
    throw new Error("Unable to initialize composite 2D canvas context.");
  }

  // Paint initial frame immediately so captureStream has content right away
  const drawFrame = () => {
    const isDark = options.getTheme() === "dark";
    ctx.fillStyle = isDark ? "#0b0f19" : "#f8fafc";
    ctx.fillRect(0, 0, COMPOSITE_WIDTH, COMPOSITE_HEIGHT);

    const videoEls = Array.from(
      document.querySelectorAll<HTMLVideoElement>('video[data-eq-stream-tile="true"]')
    ).filter((v) => v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && !v.paused);

    const hasSidebar = videoEls.length > 0;
    const sidebarW = hasSidebar ? 300 : 0;
    const boardW = COMPOSITE_WIDTH - sidebarW;
    const boardH = COMPOSITE_HEIGHT;

    // 1. Main board canvas
    const boardCanvas = document.querySelector<HTMLCanvasElement>('canvas[data-eq-board-canvas="true"]');
    const laserCanvas = document.querySelector<HTMLCanvasElement>("canvas#laserCanvas");

    if (boardCanvas && boardCanvas.width > 0 && boardCanvas.height > 0) {
      drawContainCanvas(ctx, boardCanvas, 0, 0, boardW, boardH);
    }
    if (laserCanvas && laserCanvas.width > 0 && laserCanvas.height > 0) {
      drawContainCanvas(ctx, laserCanvas, 0, 0, boardW, boardH);
    }

    // 2. Right-hand active camera tiles
    if (hasSidebar) {
      ctx.fillStyle = isDark ? "#111827" : "#f1f5f9";
      ctx.fillRect(boardW, 0, sidebarW, COMPOSITE_HEIGHT);
      ctx.strokeStyle = isDark ? "#1f2937" : "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(boardW + 0.5, 0);
      ctx.lineTo(boardW + 0.5, COMPOSITE_HEIGHT);
      ctx.stroke();

      const pad = 12;
      const maxTiles = Math.min(videoEls.length, 4);
      const tileW = sidebarW - pad * 2;
      const tileH = Math.min(Math.floor((tileW * 9) / 16), Math.floor((COMPOSITE_HEIGHT - pad * (maxTiles + 1)) / maxTiles));

      for (let i = 0; i < maxTiles; i++) {
        const v = videoEls[i];
        const tx = boardW + pad;
        const ty = pad + i * (tileH + pad);
        const mirror = v.dataset.isLocal === "true";
        const label = v.dataset.peerName || "Participant";

        ctx.save();
        drawRoundedRect(ctx, tx, ty, tileW, tileH, 10);
        ctx.clip();
        ctx.fillStyle = "#030712";
        ctx.fillRect(tx, ty, tileW, tileH);
        drawCoverImage(ctx, v, v.videoWidth, v.videoHeight, tx, ty, tileW, tileH, mirror);

        // Name pill
        ctx.fillStyle = "rgba(0,0,0,0.65)";
        ctx.fillRect(tx, ty + tileH - 24, tileW, 24);
        ctx.fillStyle = "#f9fafb";
        ctx.font = "600 12px Inter, system-ui, sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText(label.slice(0, 26), tx + 10, ty + tileH - 12);
        ctx.restore();

        ctx.strokeStyle = isDark ? "#374151" : "#94a3b8";
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, tx, ty, tileW, tileH, 10);
        ctx.stroke();
      }
    }

    // 3. Subtle REC timestamp watermark
    const elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
    const ss = String(elapsedSec % 60).padStart(2, "0");
    const pillText = `Eqcalidraw • ${safeRoom} • ${mm}:${ss}`;
    ctx.save();
    ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
    const tw = ctx.measureText(pillText).width + 26;
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    drawRoundedRect(ctx, 14, COMPOSITE_HEIGHT - 36, tw, 24, 6);
    ctx.fill();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(26, COMPOSITE_HEIGHT - 24, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e2e8f0";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, 36, COMPOSITE_HEIGHT - 24);
    ctx.restore();
  };

  drawFrame();
  const frameTimer = window.setInterval(drawFrame, Math.round(1000 / FPS));

  const videoStream = compositeCanvas.captureStream(FPS);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  // Mix local + remote audio streams via Web Audio API
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const connectedAudioTrackIds = new Set<string>();

  const syncAudioSources = () => {
    const streams = options.getAudioStreams();
    const liveAudioStreams = streams.filter((s) =>
      s.getAudioTracks().some((t) => t.readyState === "live" && t.enabled)
    );
    if (liveAudioStreams.length === 0) return;

    if (!audioCtx && typeof AudioContext !== "undefined") {
      try {
        audioCtx = new AudioContext();
        audioDest = audioCtx.createMediaStreamDestination();
        if (audioCtx.state === "suspended") {
          audioCtx.resume().catch(() => {});
        }
      } catch {
        audioCtx = null;
        audioDest = null;
        return;
      }
    }

    if (!audioCtx || !audioDest) return;
    for (const s of liveAudioStreams) {
      for (const track of s.getAudioTracks()) {
        if (track.readyState !== "live" || connectedAudioTrackIds.has(track.id)) continue;
        try {
          const singleTrackStream = new MediaStream([track]);
          const source = audioCtx.createMediaStreamSource(singleTrackStream);
          source.connect(audioDest);
          connectedAudioTrackIds.add(track.id);
        } catch {
          // ignore unconnectable track
        }
      }
    }
  };

  syncAudioSources();
  const destNode = audioDest as MediaStreamAudioDestinationNode | null;
  if (destNode) {
    combinedTracks.push(...destNode.stream.getAudioTracks());
  }
  const audioSyncTimer = window.setInterval(syncAudioSources, 1000);

  const combinedStream = new MediaStream(combinedTracks);
  const mimeType = pickSupportedMimeType();

  let recorder: MediaRecorder;
  try {
    recorder = mimeType
      ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 2_000_000 })
      : new MediaRecorder(combinedStream);
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  let writeError: Error | null = null;
  recorder.ondataavailable = (ev: BlobEvent) => {
    if (ev.data && ev.data.size > 0) {
      writer.writeChunk(ev.data).catch((err) => {
        writeError = err instanceof Error ? err : new Error(String(err));
        options.onError?.(writeError);
      });
    }
  };

  recorder.onerror = () => {
    options.onError?.(new Error("MediaRecorder encountered an error during recording."));
  };

  recorder.start(1000);

  let stopPromise: Promise<RecordingMetadata | null> | null = null;

  const stop = (reason: RecordingStopReason): Promise<RecordingMetadata | null> => {
    if (stopPromise) return stopPromise;
    stopPromise = (async () => {
      window.clearInterval(frameTimer);
      window.clearInterval(audioSyncTimer);

      await new Promise<void>((resolve) => {
        if (recorder.state === "inactive") {
          resolve();
          return;
        }
        const finish = () => resolve();
        recorder.addEventListener("stop", finish, { once: true });
        try {
          if (recorder.state === "recording") {
            recorder.requestData();
          }
          recorder.stop();
        } catch {
          resolve();
        }
      });

      videoStream.getTracks().forEach((t) => t.stop());
      if (audioCtx) {
        try {
          await audioCtx.close();
        } catch {
          // ignore
        }
        audioCtx = null;
      }

      const endedAt = Date.now();
      const sizeBytes = await writer.close();

      if (writeError && sizeBytes === 0) {
        await writer.abort();
        return null;
      }

      const meta: RecordingMetadata = {
        id,
        filename,
        roomId: options.roomId || "local",
        startedAt,
        endedAt,
        durationMs: Math.max(0, endedAt - startedAt),
        sizeBytes,
        mimeType: recorder.mimeType || mimeType || "video/webm",
        stoppedReason: reason,
      };

      await opfsStorage.saveRecordingMetadata(meta);
      return meta;
    })();
    return stopPromise;
  };

  return {
    id,
    filename,
    startedAt,
    stop,
  };
}
