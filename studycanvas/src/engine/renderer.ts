import rough from "roughjs";
import getStroke from "perfect-freehand";
import type {
  CanvasElement,
  Point,
  SelectionBox,
  Viewport,
} from "./types";
import { getCommonBounds, getElementBounds, getResizeHandles } from "./geometry";

function getStrokeDash(style: CanvasElement["strokeStyle"]): number[] | undefined {
  if (style === "dashed") return [8, 6];
  if (style === "dotted") return [2, 5];
  return undefined;
}

function getSvgPathFromStroke(stroke: number[][]): string {
  if (!stroke.length) return "";
  const d = stroke.reduce<string[]>(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0.toFixed(2), y0.toFixed(2), ((x0 + x1) / 2).toFixed(2), ((y0 + y1) / 2).toFixed(2));
      return acc;
    },
    ["M", stroke[0][0].toFixed(2), stroke[0][1].toFixed(2), "Q"]
  );
  d.push("Z");
  return d.join(" ");
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  size: number
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = Math.PI / 6;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - size * Math.cos(angle - spread),
    to.y - size * Math.sin(angle - spread)
  );
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - size * Math.cos(angle + spread),
    to.y - size * Math.sin(angle + spread)
  );
  ctx.stroke();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
) {
  const paragraphs = text.split("\n");
  let cursorY = y;
  for (const para of paragraphs) {
    const words = para.split(" ");
    let line = "";
    for (let i = 0; i < words.length; i++) {
      const testLine = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(testLine).width > maxWidth && line) {
        ctx.fillText(line, x, cursorY);
        line = words[i];
        cursorY += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, cursorY);
    cursorY += lineHeight;
  }
}

const imageCache = new Map<string, HTMLImageElement>();

function getOrLoadImage(
  src: string,
  onLoad?: () => void
): HTMLImageElement | null {
  const existing = imageCache.get(src);
  if (existing) {
    if (existing.complete && existing.naturalWidth > 0) return existing;
    return null;
  }
  const img = new Image();
  img.onload = () => {
    onLoad?.();
  };
  img.src = src;
  imageCache.set(src, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  rc: ReturnType<typeof rough.canvas>,
  el: CanvasElement,
  onImageLoad?: () => void
) {
  if (el.isDeleted) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, el.opacity / 100));

  const bounds = getElementBounds(el);
  const options = {
    seed: el.seed,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    roughness: el.roughness,
    fill: el.backgroundColor !== "transparent" ? el.backgroundColor : undefined,
    fillStyle: "hachure" as const,
    hachureGap: Math.max(4, el.strokeWidth * 3),
    strokeLineDash: getStrokeDash(el.strokeStyle),
  };

  if (el.type === "rectangle") {
    if (el.edgeStyle === "round" && el.roughness === 0) {
      drawRoundedRectPath(ctx, bounds.x, bounds.y, bounds.width, bounds.height, 12);
      if (el.backgroundColor !== "transparent") {
        ctx.fillStyle = el.backgroundColor;
        ctx.fill();
      }
      ctx.strokeStyle = el.strokeColor;
      ctx.lineWidth = el.strokeWidth;
      ctx.setLineDash(getStrokeDash(el.strokeStyle) ?? []);
      ctx.stroke();
    } else {
      rc.rectangle(bounds.x, bounds.y, bounds.width, bounds.height, options);
    }
  } else if (el.type === "diamond") {
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    rc.polygon(
      [
        [cx, bounds.y],
        [bounds.x + bounds.width, cy],
        [cx, bounds.y + bounds.height],
        [bounds.x, cy],
      ],
      options
    );
  } else if (el.type === "ellipse") {
    rc.ellipse(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
      bounds.width,
      bounds.height,
      options
    );
  } else if (el.type === "triangle") {
    rc.polygon(
      [
        [bounds.x + bounds.width / 2, bounds.y],
        [bounds.x + bounds.width, bounds.y + bounds.height],
        [bounds.x, bounds.y + bounds.height],
      ],
      options
    );
  } else if (el.type === "hexagon") {
    const qw = bounds.width * 0.25;
    const cy = bounds.y + bounds.height / 2;
    rc.polygon(
      [
        [bounds.x + qw, bounds.y],
        [bounds.x + bounds.width - qw, bounds.y],
        [bounds.x + bounds.width, cy],
        [bounds.x + bounds.width - qw, bounds.y + bounds.height],
        [bounds.x + qw, bounds.y + bounds.height],
        [bounds.x, cy],
      ],
      options
    );
  } else if (el.type === "parallelogram") {
    const skew = bounds.width * 0.2;
    rc.polygon(
      [
        [bounds.x + skew, bounds.y],
        [bounds.x + bounds.width, bounds.y],
        [bounds.x + bounds.width - skew, bounds.y + bounds.height],
        [bounds.x, bounds.y + bounds.height],
      ],
      options
    );
  } else if (el.type === "cylinder") {
    const ry = Math.min(22, bounds.height * 0.16);
    const cx = bounds.x + bounds.width / 2;
    rc.rectangle(bounds.x, bounds.y + ry, bounds.width, Math.max(4, bounds.height - ry * 2), {
      ...options,
      stroke: "none",
    });
    rc.ellipse(cx, bounds.y + ry, bounds.width, ry * 2, options);
    rc.line(bounds.x, bounds.y + ry, bounds.x, bounds.y + bounds.height - ry, options);
    rc.line(
      bounds.x + bounds.width,
      bounds.y + ry,
      bounds.x + bounds.width,
      bounds.y + bounds.height - ry,
      options
    );
    rc.arc(
      cx,
      bounds.y + bounds.height - ry,
      bounds.width,
      ry * 2,
      0,
      Math.PI,
      false,
      { ...options, fill: undefined }
    );
  } else if (el.type === "star") {
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    const rx = bounds.width / 2;
    const ry = bounds.height / 2;
    const starPts: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const rScale = i % 2 === 0 ? 1 : 0.44;
      starPts.push([cx + Math.cos(angle) * rx * rScale, cy + Math.sin(angle) * ry * rScale]);
    }
    rc.polygon(starPts, options);
  } else if (el.type === "line" || el.type === "arrow" || el.type === "double-arrow") {
    const pts = el.points ?? [
      { x: 0, y: 0 },
      { x: el.width, y: el.height },
    ];
    const absPts: [number, number][] = pts.map((p) => [el.x + p.x, el.y + p.y]);
    rc.linearPath(absPts, {
      ...options,
      fill: undefined,
    });
    if ((el.type === "arrow" || el.type === "double-arrow") && absPts.length >= 2) {
      const prev = absPts[absPts.length - 2];
      const tip = absPts[absPts.length - 1];
      ctx.strokeStyle = el.strokeColor;
      ctx.lineWidth = el.strokeWidth;
      ctx.lineCap = "round";
      drawArrowhead(
        ctx,
        { x: prev[0], y: prev[1] },
        { x: tip[0], y: tip[1] },
        12 + el.strokeWidth * 1.5
      );
      if (el.type === "double-arrow") {
        drawArrowhead(
          ctx,
          { x: absPts[1][0], y: absPts[1][1] },
          { x: absPts[0][0], y: absPts[0][1] },
          12 + el.strokeWidth * 1.5
        );
      }
    }
  } else if (el.type === "freedraw") {
    const pts = (el.points ?? []).map((p) => [el.x + p.x, el.y + p.y]);
    if (pts.length > 0) {
      const stroke = getStroke(pts, {
        size: el.strokeWidth * 2.4 + 2,
        thinning: 0.5,
        smoothing: 0.5,
        streamline: 0.5,
      });
      const path = new Path2D(getSvgPathFromStroke(stroke));
      ctx.fillStyle = el.strokeColor;
      ctx.fill(path);
    }
  } else if (el.type === "note") {
    const w = Math.max(120, bounds.width);
    const h = Math.max(80, bounds.height);
    // Warm cotton/sticky card with subtle directional cast
    ctx.shadowColor = "rgba(65, 52, 40, 0.16)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 5;
    drawRoundedRectPath(ctx, bounds.x, bounds.y, w, h, 8);
    ctx.fillStyle =
      el.backgroundColor !== "transparent" ? el.backgroundColor : "#fff4d6";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = el.strokeColor;
    ctx.lineWidth = Math.max(1, el.strokeWidth * 0.6);
    ctx.stroke();

    const fontSize = el.fontSize ?? 16;
    ctx.fillStyle = "#2b2520";
    ctx.font = `500 ${fontSize}px "General Sans", system-ui, sans-serif`;
    ctx.textBaseline = "top";
    drawWrappedText(
      ctx,
      el.text || "Double-click to edit note",
      bounds.x + 14,
      bounds.y + 14,
      w - 28,
      fontSize * 1.4
    );
  } else if (el.type === "text") {
    const fontSize = el.fontSize ?? 20;
    ctx.fillStyle = el.strokeColor;
    ctx.font = `500 ${fontSize}px "General Sans", system-ui, sans-serif`;
    ctx.textBaseline = "top";
    const lines = (el.text || "Text").split("\n");
    lines.forEach((line, idx) => {
      ctx.fillText(line, bounds.x, bounds.y + idx * fontSize * 1.35);
    });
  } else if (el.type === "image" && el.imageDataUrl) {
    const img = getOrLoadImage(el.imageDataUrl, onImageLoad);
    ctx.save();
    if (el.edgeStyle === "round") {
      drawRoundedRectPath(ctx, bounds.x, bounds.y, bounds.width, bounds.height, 8);
      ctx.clip();
    }
    if (img) {
      ctx.drawImage(img, bounds.x, bounds.y, bounds.width, bounds.height);
    } else {
      ctx.fillStyle = "#efeae3";
      ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
      ctx.strokeStyle = "#c9c1b7";
      ctx.lineWidth = 1;
      ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
    }
    ctx.restore();
  }

  ctx.restore();
}

export function renderStaticCanvas(
  canvas: HTMLCanvasElement,
  elements: CanvasElement[],
  viewport: Viewport,
  gridEnabled: boolean,
  onImageLoad?: () => void
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (gridEnabled) {
    const step = 24 * viewport.zoom;
    if (step >= 8) {
      const offsetX = ((viewport.scrollX * viewport.zoom) % step + step) % step;
      const offsetY = ((viewport.scrollY * viewport.zoom) % step + step) % step;
      ctx.fillStyle = "rgba(95, 82, 70, 0.16)";
      for (let gx = offsetX; gx < width; gx += step) {
        for (let gy = offsetY; gy < height; gy += step) {
          ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
        }
      }
    }
  }

  ctx.translate(viewport.scrollX * viewport.zoom, viewport.scrollY * viewport.zoom);
  ctx.scale(viewport.zoom, viewport.zoom);

  const rc = rough.canvas(canvas);
  for (const el of elements) {
    drawElement(ctx, rc, el, onImageLoad);
  }
  ctx.restore();
}

export function renderInteractiveCanvas(
  canvas: HTMLCanvasElement,
  draftElement: CanvasElement | null,
  selectedElements: CanvasElement[],
  marqueeBox: SelectionBox | null,
  viewport: Viewport
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  ctx.translate(viewport.scrollX * viewport.zoom, viewport.scrollY * viewport.zoom);
  ctx.scale(viewport.zoom, viewport.zoom);

  if (draftElement) {
    const rc = rough.canvas(canvas);
    drawElement(ctx, rc, draftElement);
  }

  // Selection bounding box & 8 resize handles
  const commonBounds = getCommonBounds(selectedElements);
  if (commonBounds) {
    const pad = 6 / viewport.zoom;
    ctx.save();
    ctx.strokeStyle = "#c84b31";
    ctx.lineWidth = 1.5 / viewport.zoom;
    ctx.setLineDash([]);
    ctx.strokeRect(
      commonBounds.x - pad,
      commonBounds.y - pad,
      commonBounds.width + pad * 2,
      commonBounds.height + pad * 2
    );

    if (selectedElements.length === 1) {
      const handles = getResizeHandles(commonBounds, pad);
      const size = 8 / viewport.zoom;
      ctx.fillStyle = "#fcfaf7";
      ctx.strokeStyle = "#c84b31";
      ctx.lineWidth = 1.5 / viewport.zoom;
      for (const pt of Object.values(handles)) {
        ctx.fillRect(pt.x - size / 2, pt.y - size / 2, size, size);
        ctx.strokeRect(pt.x - size / 2, pt.y - size / 2, size, size);
      }
    }
    ctx.restore();
  }

  // Marquee selection rectangle
  if (marqueeBox) {
    ctx.save();
    ctx.fillStyle = "rgba(200, 75, 49, 0.08)";
    ctx.strokeStyle = "#c84b31";
    ctx.lineWidth = 1.25 / viewport.zoom;
    ctx.fillRect(marqueeBox.x, marqueeBox.y, marqueeBox.width, marqueeBox.height);
    ctx.strokeRect(marqueeBox.x, marqueeBox.y, marqueeBox.width, marqueeBox.height);
    ctx.restore();
  }

  ctx.restore();
}

export function exportSceneToPng(elements: CanvasElement[]): string | null {
  const active = elements.filter((e) => !e.isDeleted);
  const bounds = getCommonBounds(active);
  if (!bounds) return null;

  const padding = 40;
  const offscreen = document.createElement("canvas");
  offscreen.width = Math.ceil(bounds.width + padding * 2);
  offscreen.height = Math.ceil(bounds.height + padding * 2);
  const ctx = offscreen.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#f7f5f2";
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);
  ctx.translate(-bounds.x + padding, -bounds.y + padding);

  const rc = rough.canvas(offscreen);
  for (const el of active) {
    drawElement(ctx, rc, el);
  }
  return offscreen.toDataURL("image/png");
}

export function exportSceneToSvg(elements: CanvasElement[]): string | null {
  const active = elements.filter((e) => !e.isDeleted);
  const bounds = getCommonBounds(active);
  if (!bounds) return null;

  const padding = 40;
  const w = Math.ceil(bounds.width + padding * 2);
  const h = Math.ceil(bounds.height + padding * 2);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("viewBox", `${bounds.x - padding} ${bounds.y - padding} ${w} ${h}`);

  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("x", String(bounds.x - padding));
  bg.setAttribute("y", String(bounds.y - padding));
  bg.setAttribute("width", String(w));
  bg.setAttribute("height", String(h));
  bg.setAttribute("fill", "#f7f5f2");
  svg.appendChild(bg);

  const rs = rough.svg(svg);
  for (const el of active) {
    const b = getElementBounds(el);
    const opts = {
      seed: el.seed,
      stroke: el.strokeColor,
      strokeWidth: el.strokeWidth,
      roughness: el.roughness,
      fill: el.backgroundColor !== "transparent" ? el.backgroundColor : undefined,
      strokeLineDash: getStrokeDash(el.strokeStyle),
    };
    if (el.type === "rectangle" || el.type === "note") {
      svg.appendChild(rs.rectangle(b.x, b.y, b.width, b.height, opts));
    } else if (el.type === "ellipse") {
      svg.appendChild(
        rs.ellipse(b.x + b.width / 2, b.y + b.height / 2, b.width, b.height, opts)
      );
    } else if (el.type === "diamond") {
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      svg.appendChild(
        rs.polygon(
          [
            [cx, b.y],
            [b.x + b.width, cy],
            [cx, b.y + b.height],
            [b.x, cy],
          ],
          opts
        )
      );
    } else if (el.type === "triangle") {
      svg.appendChild(
        rs.polygon(
          [
            [b.x + b.width / 2, b.y],
            [b.x + b.width, b.y + b.height],
            [b.x, b.y + b.height],
          ],
          opts
        )
      );
    } else if (el.type === "hexagon") {
      const qw = b.width * 0.25;
      const cy = b.y + b.height / 2;
      svg.appendChild(
        rs.polygon(
          [
            [b.x + qw, b.y],
            [b.x + b.width - qw, b.y],
            [b.x + b.width, cy],
            [b.x + b.width - qw, b.y + b.height],
            [b.x + qw, b.y + b.height],
            [b.x, cy],
          ],
          opts
        )
      );
    } else if (el.type === "parallelogram") {
      const skew = b.width * 0.2;
      svg.appendChild(
        rs.polygon(
          [
            [b.x + skew, b.y],
            [b.x + b.width, b.y],
            [b.x + b.width - skew, b.y + b.height],
            [b.x, b.y + b.height],
          ],
          opts
        )
      );
    } else if (el.type === "line" || el.type === "arrow" || el.type === "double-arrow") {
      const pts = el.points ?? [
        { x: 0, y: 0 },
        { x: el.width, y: el.height },
      ];
      svg.appendChild(
        rs.linearPath(
          pts.map((p) => [el.x + p.x, el.y + p.y] as [number, number]),
          { ...opts, fill: undefined }
        )
      );
    } else if (el.type === "image" && el.imageDataUrl) {
      const imgEl = document.createElementNS("http://www.w3.org/2000/svg", "image");
      imgEl.setAttribute("href", el.imageDataUrl);
      imgEl.setAttribute("x", String(b.x));
      imgEl.setAttribute("y", String(b.y));
      imgEl.setAttribute("width", String(b.width));
      imgEl.setAttribute("height", String(b.height));
      imgEl.setAttribute("preserveAspectRatio", "none");
      svg.appendChild(imgEl);
    }
    if ((el.type === "text" || el.type === "note") && el.text) {
      const textEl = document.createElementNS("http://www.w3.org/2000/svg", "text");
      textEl.setAttribute("x", String(b.x + (el.type === "note" ? 14 : 0)));
      textEl.setAttribute("y", String(b.y + (el.type === "note" ? 28 : 20)));
      textEl.setAttribute("fill", el.strokeColor);
      textEl.setAttribute("font-family", "General Sans, system-ui, sans-serif");
      textEl.setAttribute("font-size", String(el.fontSize ?? 16));
      textEl.textContent = el.text;
      svg.appendChild(textEl);
    }
  }

  return new XMLSerializer().serializeToString(svg);
}
