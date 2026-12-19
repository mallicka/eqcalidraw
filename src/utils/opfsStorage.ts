import type { RecordingMetadata } from "../types";

export const RECORDINGS_DIR_NAME = "eqcalidraw-recordings";
export const RECORDINGS_INDEX_FILE = "recordings-index.json";

export interface OpfsWritableFileStreamLike {
  write(data: Blob | BufferSource | string): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
}

export interface OpfsFileHandleLike {
  getFile(): Promise<File>;
  createWritable(): Promise<OpfsWritableFileStreamLike>;
}

export interface OpfsDirectoryHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export type RootDirectoryProvider = () => Promise<OpfsDirectoryHandleLike>;

const defaultRootProvider: RootDirectoryProvider = async () => {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    throw new Error("Origin Private File System (OPFS) is not supported in this browser.");
  }
  return (await navigator.storage.getDirectory()) as unknown as OpfsDirectoryHandleLike;
};

export function isOpfsSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function";
}

export interface OpfsRecordingWriter {
  filename: string;
  writeChunk(chunk: Blob): Promise<void>;
  close(): Promise<number>;
  abort(): Promise<void>;
}

export function createOpfsStorage(getRoot: RootDirectoryProvider = defaultRootProvider) {
  async function getRecordingsDir(): Promise<OpfsDirectoryHandleLike> {
    const root = await getRoot();
    return root.getDirectoryHandle(RECORDINGS_DIR_NAME, { create: true });
  }

  async function readIndex(): Promise<RecordingMetadata[]> {
    try {
      const dir = await getRecordingsDir();
      const handle = await dir.getFileHandle(RECORDINGS_INDEX_FILE, { create: false });
      const file = await handle.getFile();
      const text = await file.text();
      if (!text.trim()) return [];
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is RecordingMetadata =>
          Boolean(item) && typeof item.id === "string" && typeof item.filename === "string"
      );
    } catch {
      return [];
    }
  }

  async function writeIndex(items: RecordingMetadata[]): Promise<void> {
    const dir = await getRecordingsDir();
    const handle = await dir.getFileHandle(RECORDINGS_INDEX_FILE, { create: true });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(items, null, 2));
    await writable.close();
  }

  async function openRecordingWriter(filename: string): Promise<OpfsRecordingWriter> {
    const dir = await getRecordingsDir();
    const fileHandle = await dir.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();

    let queue: Promise<void> = Promise.resolve();
    let bytesWritten = 0;
    let closed = false;

    const writeChunk = (chunk: Blob): Promise<void> => {
      if (closed || !chunk || chunk.size === 0) return queue;
      queue = queue.then(async () => {
        if (closed) return;
        await writable.write(chunk);
        bytesWritten += chunk.size;
      });
      return queue;
    };

    const close = async (): Promise<number> => {
      if (closed) return bytesWritten;
      await queue;
      closed = true;
      await writable.close();
      try {
        const file = await fileHandle.getFile();
        if (typeof file?.size === "number" && file.size > 0) {
          bytesWritten = file.size;
        }
      } catch {
        // fall back to accumulated bytesWritten
      }
      return bytesWritten;
    };

    const abort = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      try {
        await writable.abort?.();
      } catch {
        try {
          await writable.close();
        } catch {
          // ignore
        }
      }
      try {
        await dir.removeEntry(filename);
      } catch {
        // ignore
      }
    };

    return { filename, writeChunk, close, abort };
  }

  async function saveRecordingMetadata(meta: RecordingMetadata): Promise<RecordingMetadata[]> {
    const current = await readIndex();
    const filtered = current.filter((item) => item.id !== meta.id);
    const next = [meta, ...filtered].sort((a, b) => b.startedAt - a.startedAt);
    await writeIndex(next);
    return next;
  }

  async function listRecordings(): Promise<RecordingMetadata[]> {
    const items = await readIndex();
    return items.sort((a, b) => b.startedAt - a.startedAt);
  }

  async function getRecordingFile(filename: string): Promise<File> {
    const dir = await getRecordingsDir();
    const handle = await dir.getFileHandle(filename, { create: false });
    return handle.getFile();
  }

  async function deleteRecording(id: string): Promise<RecordingMetadata[]> {
    const current = await readIndex();
    const target = current.find((item) => item.id === id);
    const next = current.filter((item) => item.id !== id);
    if (target) {
      try {
        const dir = await getRecordingsDir();
        await dir.removeEntry(target.filename);
      } catch {
        // file may already be gone
      }
    }
    await writeIndex(next);
    return next;
  }

  return {
    openRecordingWriter,
    saveRecordingMetadata,
    listRecordings,
    getRecordingFile,
    deleteRecording,
  };
}

export const opfsStorage = createOpfsStorage();

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  const formatted = value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1);
  return formatted + " " + units[idx];
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? pad(hrs) + ":" + pad(mins) + ":" + pad(secs) : pad(mins) + ":" + pad(secs);
}
