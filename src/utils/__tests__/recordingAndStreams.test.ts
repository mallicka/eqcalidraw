import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  createOpfsStorage,
  formatBytes,
  formatDuration,
  type OpfsDirectoryHandleLike,
  type OpfsFileHandleLike,
} from "../opfsStorage";
import {
  collabStore,
  registerRecordingHooks,
  _collabInternals,
} from "../../store/collabStore";
import type { RecordingMetadata } from "../../types";

function createMockOpfsRoot() {
  const dirs = new Map<string, Map<string, Blob>>();

  function makeDirHandle(dirName: string): OpfsDirectoryHandleLike {
    if (!dirs.has(dirName)) dirs.set(dirName, new Map());
    const files = dirs.get(dirName)!;

    return {
      async getDirectoryHandle(name: string) {
        return makeDirHandle(`${dirName}/${name}`);
      },
      async getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike> {
        if (!files.has(name)) {
          if (options?.create) {
            files.set(name, new Blob([]));
          } else {
            throw new Error(`File not found: ${name}`);
          }
        }
        return {
          async getFile(): Promise<File> {
            const blob = files.get(name);
            if (!blob) throw new Error(`File not found: ${name}`);
            return new File([blob], name, { type: blob.type || "application/octet-stream" });
          },
          async createWritable() {
            const parts: BlobPart[] = [];
            return {
              async write(data: Blob | BufferSource | string) {
                parts.push(data as BlobPart);
              },
              async close() {
                files.set(name, new Blob(parts));
              },
              async abort() {
                parts.length = 0;
              },
            };
          },
        };
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
    };
  }

  return {
    root: makeDirHandle("root"),
    dirs,
  };
}

describe("OPFS recording storage wrapper", () => {
  it("streams chunks sequentially, saves metadata, lists, reads, and deletes recordings", async () => {
    const { root } = createMockOpfsRoot();
    const storage = createOpfsStorage(async () => root);

    const writer = await storage.openRecordingWriter("session-1.webm");
    await Promise.all([
      writer.writeChunk(new Blob(["chunk-1-"], { type: "video/webm" })),
      writer.writeChunk(new Blob(["chunk-2-"], { type: "video/webm" })),
      writer.writeChunk(new Blob(["chunk-3"], { type: "video/webm" })),
    ]);
    const totalBytes = await writer.close();
    expect(totalBytes).toBe("chunk-1-chunk-2-chunk-3".length);

    const meta1: RecordingMetadata = {
      id: "rec-1",
      filename: "session-1.webm",
      roomId: "euler-1234",
      startedAt: 1000,
      endedAt: 6000,
      durationMs: 5000,
      sizeBytes: totalBytes,
      mimeType: "video/webm",
      stoppedReason: "user-stopped",
    };
    const meta2: RecordingMetadata = {
      id: "rec-2",
      filename: "session-2.webm",
      roomId: "gauss-5678",
      startedAt: 2000,
      endedAt: 9000,
      durationMs: 7000,
      sizeBytes: 42,
      mimeType: "video/webm",
      stoppedReason: "host-left",
    };

    await storage.saveRecordingMetadata(meta1);
    await storage.saveRecordingMetadata(meta2);

    const listed = await storage.listRecordings();
    expect(listed.map((r) => r.id)).toEqual(["rec-2", "rec-1"]);

    const file = await storage.getRecordingFile("session-1.webm");
    expect(await file.text()).toBe("chunk-1-chunk-2-chunk-3");

    const afterDelete = await storage.deleteRecording("rec-1");
    expect(afterDelete.map((r) => r.id)).toEqual(["rec-2"]);
    await expect(storage.getRecordingFile("session-1.webm")).rejects.toThrow();
  });

  it("formats bytes and durations cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MB");
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(65_000)).toBe("01:05");
    expect(formatDuration(3661_000)).toBe("01:01:01");
  });
});

describe("collabStore stream stability & cursor isolation", () => {
  beforeEach(() => {
    _collabInternals.resetForTest();
  });

  it("keeps peerIds and remote stream reference strictly stable across rapid cursor and metadata updates", () => {
    _collabInternals.applyPeerJoin("peer-alice");
    const fakeStream = {
      id: "stream-alice-1",
      getTracks: () => [{ id: "track-v1" }, { id: "track-a1" }],
      getVideoTracks: () => [{ id: "track-v1", readyState: "live", enabled: true }],
    } as unknown as MediaStream;

    _collabInternals.applyPeerStream("peer-alice", fakeStream);

    const initialPeerIdsRef = collabStore.peerIds();
    const initialStreamRef = collabStore.getRemoteStream("peer-alice");
    expect(initialPeerIdsRef).toEqual(["peer-alice"]);
    expect(initialStreamRef).toBe(fakeStream);

    // Simulate 60 rapid cursor movements + metadata toggles + duplicate onPeerStream callbacks
    for (let i = 0; i < 60; i++) {
      _collabInternals.applyPeerCursor("peer-alice", { x: i * 10, y: i * 5 });
      _collabInternals.applyPeerMeta("peer-alice", {
        name: "Alice",
        color: "#38bdf8",
        micMuted: i % 2 === 0,
        cameraOn: true,
      });
      // Duplicate stream callback with same track set (e.g. trystero firing onPeerStream per track)
      _collabInternals.applyPeerStream("peer-alice", fakeStream);
    }

    // peerIds array reference MUST be untouched (zero <For> remounts!)
    expect(collabStore.peerIds()).toBe(initialPeerIdsRef);
    // Stream reference MUST be untouched (zero srcObject re-assignments!)
    expect(collabStore.getRemoteStream("peer-alice")).toBe(fakeStream);
    // Cursor updated independently in remoteCursors
    expect(collabStore.remoteCursors()["peer-alice"]?.x).toBe(590);
    // Metadata updated in fine-grained store
    expect(collabStore.peerMetaById["peer-alice"]?.name).toBe("Alice");
  });

  it("auto-stops recording when session host leaves or broadcasts host-ended, but not when a non-host peer leaves", () => {
    const onAutoStop = vi.fn();
    registerRecordingHooks({
      onAutoStop,
      isRecording: () => true,
    });

    _collabInternals.setRoomIdForTest("room-test");
    _collabInternals.applyPeerJoin("host-peer");
    _collabInternals.applyPeerJoin("guest-peer");

    // Adopt remote host
    _collabInternals.applySessionControl(
      {
        type: "host-announce",
        hostPeerId: "host-peer",
        createdAt: 100,
        isRecording: true,
        recordingStarterPeerId: "host-peer",
      },
      "host-peer"
    );
    expect(collabStore.hostPeerId()).toBe("host-peer");
    expect(collabStore.isSessionHost()).toBe(false);

    // Non-host peer leaving should NOT stop recording
    _collabInternals.applyPeerLeave("guest-peer");
    expect(onAutoStop).not.toHaveBeenCalled();

    // Host leaving MUST trigger auto-stop with "host-left"
    _collabInternals.applyPeerLeave("host-peer");
    expect(onAutoStop).toHaveBeenCalledTimes(1);
    expect(onAutoStop).toHaveBeenCalledWith("host-left");

    // Explicit host-stopped signal MUST also trigger auto-stop
    _collabInternals.applySessionControl(
      {
        type: "recording-stopped",
        stoppedBy: "host-peer",
        reason: "host-stopped",
      },
      "host-peer"
    );
    expect(onAutoStop).toHaveBeenCalledTimes(2);
    expect(onAutoStop).toHaveBeenLastCalledWith("host-stopped");
  });
});
