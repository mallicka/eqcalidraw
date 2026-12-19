export type ToolType =
  | "select"
  | "pan"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "pencil"
  | "text"
  | "math"
  | "plot"
  | "eraser";

export type FillStyle = "none" | "hachure" | "solid" | "cross-hatch";
export type MathCardTheme = "dark" | "glass" | "transparent";
export type PlotStyle = "sketch" | "crisp";
export type AppTheme = "dark" | "light";

export interface BaseElement {
  id: string;
  type: "rectangle" | "diamond" | "ellipse" | "arrow" | "line" | "pencil" | "text" | "math" | "plot";
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  fillColor?: string;
  fillStyle?: FillStyle;
  strokeWidth?: number;
  roughness?: number;
  seed?: number;
  groupId?: string;
  updatedAt?: number;
}

export interface ShapeElement extends BaseElement {
  type: "rectangle" | "diamond" | "ellipse" | "arrow" | "line";
}

export interface PencilElement extends BaseElement {
  type: "pencil";
  points: [number, number][];
}

export interface TextElement extends BaseElement {
  type: "text";
  text: string;
  fontSize: number;
}

export interface MathElement extends BaseElement {
  type: "math";
  latex: string;
  fontSize: number;
  theme: MathCardTheme;
}

export interface PlotElement extends BaseElement {
  type: "plot";
  expr: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showGrid: boolean;
  plotStyle: PlotStyle;
}

export type BoardElement =
  | ShapeElement
  | PencilElement
  | TextElement
  | MathElement
  | PlotElement;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ResizeHandle = "nw" | "ne" | "sw" | "se";

export interface PeerMeta {
  name: string;
  color: string;
  micMuted: boolean;
  cameraOn: boolean;
}

export interface PeerCursor {
  x: number;
  y: number;
  name: string;
  color: string;
  lastSeen: number;
}

export interface RemotePeer {
  id: string;
  meta: PeerMeta;
  stream: MediaStream | null;
  cursor: PeerCursor | null;
}

export type RecordingStopReason =
  | "user-stopped"
  | "host-left"
  | "host-stopped"
  | "page-unload"
  | "error";

export interface RecordingMetadata {
  id: string;
  filename: string;
  roomId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
  stoppedReason: RecordingStopReason;
}

export type SessionControlMessage =
  | {
      type: "host-announce";
      hostPeerId: string;
      createdAt: number;
      isRecording: boolean;
      recordingStarterPeerId: string | null;
    }
  | {
      type: "host-ended";
      hostPeerId: string;
      reason: "host-left" | "host-stopped";
    }
  | {
      type: "recording-started";
      starterPeerId: string;
    }
  | {
      type: "recording-stopped";
      stoppedBy: string;
      reason: "host-stopped" | "host-left";
    };
