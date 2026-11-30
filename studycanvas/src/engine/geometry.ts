import type {
  CanvasElement,
  Point,
  ResizeHandle,
  SelectionBox,
  Viewport,
} from "./types";

export function screenToWorld(
  screenX: number,
  screenY: number,
  viewport: Viewport
): Point {
  return {
    x: screenX / viewport.zoom - viewport.scrollX,
    y: screenY / viewport.zoom - viewport.scrollY,
  };
}

export function worldToScreen(
  worldX: number,
  worldY: number,
  viewport: Viewport
): Point {
  return {
    x: (worldX + viewport.scrollX) * viewport.zoom,
    y: (worldY + viewport.scrollY) * viewport.zoom,
  };
}

export function getElementBounds(el: CanvasElement): SelectionBox {
  if ((el.type === "line" || el.type === "arrow" || el.type === "double-arrow" || el.type === "freedraw") && el.points && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      const px = el.x + p.x;
      const py = el.y + p.y;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    };
  }
  const x = el.width >= 0 ? el.x : el.x + el.width;
  const y = el.height >= 0 ? el.y : el.y + el.height;
  return {
    x,
    y,
    width: Math.abs(el.width),
    height: Math.abs(el.height),
  };
}

export function getCommonBounds(elements: CanvasElement[]): SelectionBox | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hitTestElement(
  el: CanvasElement,
  worldPoint: Point,
  threshold = 8
): boolean {
  if (el.isDeleted) return false;
  const bounds = getElementBounds(el);

  if (el.type === "line" || el.type === "arrow" || el.type === "double-arrow" || el.type === "freedraw") {
    const pts = el.points ?? [
      { x: 0, y: 0 },
      { x: el.width, y: el.height },
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = { x: el.x + pts[i].x, y: el.y + pts[i].y };
      const b = { x: el.x + pts[i + 1].x, y: el.y + pts[i + 1].y };
      if (distToSegment(worldPoint, a, b) <= threshold + el.strokeWidth) {
        return true;
      }
    }
    return false;
  }

  if (el.type === "ellipse") {
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    const rx = Math.max(1, bounds.width / 2);
    const ry = Math.max(1, bounds.height / 2);
    const norm =
      ((worldPoint.x - cx) ** 2) / ((rx + threshold) ** 2) +
      ((worldPoint.y - cy) ** 2) / ((ry + threshold) ** 2);
    if (el.backgroundColor !== "transparent") {
      return norm <= 1;
    }
    const inner =
      ((worldPoint.x - cx) ** 2) / (Math.max(1, rx - threshold) ** 2) +
      ((worldPoint.y - cy) ** 2) / (Math.max(1, ry - threshold) ** 2);
    return norm <= 1 && (rx < threshold * 2 || ry < threshold * 2 || inner >= 1);
  }

  if (el.type === "diamond") {
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    const hw = Math.max(1, bounds.width / 2);
    const hh = Math.max(1, bounds.height / 2);
    const d =
      Math.abs(worldPoint.x - cx) / (hw + threshold) +
      Math.abs(worldPoint.y - cy) / (hh + threshold);
    return d <= 1;
  }

  // rectangle, text, note
  return (
    worldPoint.x >= bounds.x - threshold &&
    worldPoint.x <= bounds.x + bounds.width + threshold &&
    worldPoint.y >= bounds.y - threshold &&
    worldPoint.y <= bounds.y + bounds.height + threshold
  );
}

export function boxesIntersect(a: SelectionBox, b: SelectionBox): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function getResizeHandles(
  box: SelectionBox,
  pad = 6
): Record<ResizeHandle, Point> {
  const x1 = box.x - pad;
  const y1 = box.y - pad;
  const x2 = box.x + box.width + pad;
  const y2 = box.y + box.height + pad;
  const xm = (x1 + x2) / 2;
  const ym = (y1 + y2) / 2;
  return {
    nw: { x: x1, y: y1 },
    n: { x: xm, y: y1 },
    ne: { x: x2, y: y1 },
    e: { x: x2, y: ym },
    se: { x: x2, y: y2 },
    s: { x: xm, y: y2 },
    sw: { x: x1, y: y2 },
    w: { x: x1, y: ym },
  };
}

export function hitTestResizeHandle(
  box: SelectionBox,
  worldPoint: Point,
  zoom: number
): ResizeHandle | null {
  const handles = getResizeHandles(box, 6 / zoom);
  const hitRadius = 8 / zoom;
  for (const [key, pt] of Object.entries(handles) as [ResizeHandle, Point][]) {
    if (
      Math.abs(worldPoint.x - pt.x) <= hitRadius &&
      Math.abs(worldPoint.y - pt.y) <= hitRadius
    ) {
      return key;
    }
  }
  return null;
}

export function resizeElementWithBounds(
  orig: CanvasElement,
  handle: ResizeHandle,
  dx: number,
  dy: number
): CanvasElement {
  const b = getElementBounds(orig);
  let x = b.x;
  let y = b.y;
  let width = b.width;
  let height = b.height;

  if (handle.includes("e")) width = Math.max(12, b.width + dx);
  if (handle.includes("s")) height = Math.max(12, b.height + dy);
  if (handle.includes("w")) {
    const nextW = Math.max(12, b.width - dx);
    x = b.x + (b.width - nextW);
    width = nextW;
  }
  if (handle.includes("n")) {
    const nextH = Math.max(12, b.height - dy);
    y = b.y + (b.height - nextH);
    height = nextH;
  }

  // Preserve aspect ratio on corner handles for images when locked
  const isCorner = handle.length === 2;
  if (orig.type === "image" && orig.lockAspectRatio !== false && isCorner && b.height > 0) {
    const ratio = b.width / b.height;
    if (Math.abs(dx) >= Math.abs(dy)) {
      const nextH = Math.max(12, width / ratio);
      if (handle.includes("n")) {
        y = b.y + (b.height - nextH);
      }
      height = nextH;
    } else {
      const nextW = Math.max(12, height * ratio);
      if (handle.includes("w")) {
        x = b.x + (b.width - nextW);
      }
      width = nextW;
    }
  }

  if (
    (orig.type === "line" || orig.type === "arrow" || orig.type === "double-arrow" || orig.type === "freedraw") &&
    orig.points &&
    orig.points.length > 0
  ) {
    const scaleX = b.width > 0 ? width / b.width : 1;
    const scaleY = b.height > 0 ? height / b.height : 1;
    return {
      ...orig,
      x,
      y,
      width,
      height,
      points: orig.points.map((p) => ({
        x: (orig.x + p.x - b.x) * scaleX,
        y: (orig.y + p.y - b.y) * scaleY,
      })),
      version: orig.version + 1,
    };
  }

  return {
    ...orig,
    x,
    y,
    width,
    height,
    version: orig.version + 1,
  };
}
