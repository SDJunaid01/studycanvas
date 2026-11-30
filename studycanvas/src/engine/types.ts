export type ToolType =
  | "hand"
  | "selection"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "triangle"
  | "hexagon"
  | "parallelogram"
  | "cylinder"
  | "star"
  | "arrow"
  | "double-arrow"
  | "line"
  | "freedraw"
  | "text"
  | "note"
  | "image"
  | "eraser";

export type StrokeStyle = "solid" | "dashed" | "dotted";
export type EdgeStyle = "sharp" | "round";
export type SloppinessLevel = 0 | 1 | 2.5;

export interface Point {
  x: number;
  y: number;
}

export interface CanvasElement {
  id: string;
  type: Exclude<ToolType, "hand" | "selection" | "eraser">;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: SloppinessLevel;
  edgeStyle: EdgeStyle;
  opacity: number;
  seed: number;
  version: number;
  versionNonce: number;
  points?: Point[];
  text?: string;
  fontSize?: number;
  imageDataUrl?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  lockAspectRatio?: boolean;
  isDeleted?: boolean;
}

export interface Viewport {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export interface AppState {
  activeTool: ToolType;
  toolLocked: boolean;
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: SloppinessLevel;
  edgeStyle: EdgeStyle;
  opacity: number;
  viewport: Viewport;
  gridEnabled: boolean;
  minimapOpen: boolean;
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface SelectionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StudyTemplate {
  id: string;
  name: string;
  description: string;
  elements: CanvasElement[];
}
