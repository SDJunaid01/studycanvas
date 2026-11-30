import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  Circle,
  Cylinder,
  Diamond,
  Download,
  Eraser,
  FolderOpen,
  Grid3X3,
  Hand,
  HelpCircle,
  Hexagon,
  ImagePlus,
  Link2,
  Lock,
  Menu,
  Minus,
  MousePointer2,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Slash,
  Square,
  Star,
  StickyNote,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Unlock,
  Unlink2,
} from "lucide-react";
import type {
  AppState,
  CanvasElement,
  EdgeStyle,
  Point,
  ResizeHandle,
  SelectionBox,
  SloppinessLevel,
  StrokeStyle,
  ToolType,
} from "./engine/types";
import {
  boxesIntersect,
  getElementBounds,
  hitTestElement,
  hitTestResizeHandle,
  resizeElementWithBounds,
  screenToWorld,
} from "./engine/geometry";
import {
  exportSceneToPng,
  exportSceneToSvg,
  renderInteractiveCanvas,
  renderStaticCanvas,
} from "./engine/renderer";
import { STUDY_TEMPLATES } from "./engine/templates";

const STORAGE_SCENE_KEY = "studycanvas-scene-v1";
const STORAGE_APP_KEY = "studycanvas-appstate-v1";

const STROKE_COLORS = ["#2b2520", "#c84b31", "#2f7d4d", "#235789", "#b56c12"];
const FILL_COLORS = ["transparent", "#fff4d6", "#ffd8cc", "#dff5e1", "#d9ecff"];

const INITIAL_APP_STATE: AppState = {
  activeTool: "selection",
  toolLocked: false,
  strokeColor: "#2b2520",
  backgroundColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  edgeStyle: "round",
  opacity: 100,
  viewport: { scrollX: 0, scrollY: 0, zoom: 1 },
  gridEnabled: true,
  minimapOpen: false,
};

function createId(): string {
  return `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSavedScene(): CanvasElement[] {
  try {
    const raw = localStorage.getItem(STORAGE_SCENE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_APP_KEY);
    if (!raw) return INITIAL_APP_STATE;
    return { ...INITIAL_APP_STATE, ...JSON.parse(raw) };
  } catch {
    return INITIAL_APP_STATE;
  }
}

const TOOLS: {
  id: ToolType;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
}[] = [
  { id: "hand", label: "Hand (pan)", icon: Hand },
  { id: "selection", label: "Selection", icon: MousePointer2 },
  { id: "rectangle", label: "Rectangle", icon: Square },
  { id: "diamond", label: "Diamond", icon: Diamond },
  { id: "ellipse", label: "Ellipse", icon: Circle },
  { id: "arrow", label: "Arrow", icon: ArrowUpRight },
  { id: "line", label: "Line", icon: Minus },
  { id: "freedraw", label: "Draw", icon: Pencil },
  { id: "text", label: "Text", icon: Type },
  { id: "note", label: "Study note", icon: StickyNote },
  { id: "eraser", label: "Eraser", icon: Eraser },
];

const EXTRA_SHAPES: {
  id: ToolType;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
}[] = [
  { id: "triangle", label: "Triangle", icon: Triangle },
  { id: "hexagon", label: "Hexagon", icon: Hexagon },
  { id: "parallelogram", label: "Parallelogram", icon: Slash },
  { id: "cylinder", label: "Cylinder", icon: Cylinder },
  { id: "star", label: "Star", icon: Star },
  { id: "double-arrow", label: "Double arrow", icon: ArrowLeftRight },
];

export function App() {
  const [elements, setElements] = useState<CanvasElement[]>(() => loadSavedScene());
  const [appState, setAppState] = useState<AppState>(() => loadSavedAppState());
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [history, setHistory] = useState<CanvasElement[][]>([]);
  const [redoStack, setRedoStack] = useState<CanvasElement[][]>([]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  // Study Focus Timer (Pomodoro: 25m focus / 5m break)
  const [timerMode, setTimerMode] = useState<"focus" | "break">("focus");
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const interactiveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Interaction refs for 60fps interactive canvas
  const interactionRef = useRef<{
    mode: "idle" | "pan" | "draw" | "move" | "resize" | "marquee" | "erase";
    startScreen: Point;
    startWorld: Point;
    startViewport: AppState["viewport"];
    draft: CanvasElement | null;
    marquee: SelectionBox | null;
    resizeHandle: ResizeHandle | null;
    origElementsMap: Map<string, CanvasElement>;
    spacePressed: boolean;
  }>({
    mode: "idle",
    startScreen: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
    startViewport: INITIAL_APP_STATE.viewport,
    draft: null,
    marquee: null,
    resizeHandle: null,
    origElementsMap: new Map(),
    spacePressed: false,
  });

  const [draftElement, setDraftElement] = useState<CanvasElement | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<SelectionBox | null>(null);

  const visibleElements = useMemo(
    () => elements.filter((e) => !e.isDeleted),
    [elements]
  );

  const selectedElements = useMemo(
    () => visibleElements.filter((e) => selectedIds.includes(e.id)),
    [visibleElements, selectedIds]
  );

  const pushHistory = useCallback((prevElements: CanvasElement[]) => {
    setHistory((h) => [...h.slice(-49), prevElements]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setRedoStack((r) => [...r, elements]);
      setElements(previous);
      setSelectedIds([]);
      return h.slice(0, -1);
    });
  }, [elements]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setHistory((h) => [...h, elements]);
      setElements(next);
      setSelectedIds([]);
      return r.slice(0, -1);
    });
  }, [elements]);

  // Debounced autosave
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_SCENE_KEY, JSON.stringify(elements));
        localStorage.setItem(STORAGE_APP_KEY, JSON.stringify(appState));
      } catch {
        // Ignore storage quota errors
      }
    }, 200);
    return () => window.clearTimeout(t);
  }, [elements, appState]);

  // Pomodoro timer tick
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          const nextMode = timerMode === "focus" ? "break" : "focus";
          setTimerMode(nextMode);
          setTimerRunning(false);
          return nextMode === "focus" ? 25 * 60 : 5 * 60;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerMode]);

  const redrawStatic = useCallback(() => {
    if (staticCanvasRef.current) {
      renderStaticCanvas(
        staticCanvasRef.current,
        visibleElements,
        appState.viewport,
        appState.gridEnabled,
        redrawStatic
      );
    }
  }, [visibleElements, appState.viewport, appState.gridEnabled]);

  // Canvas resize observer for crisp HiDPI rendering
  useEffect(() => {
    const syncSize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (const canvas of [staticCanvasRef.current, interactiveCanvasRef.current]) {
        if (!canvas) continue;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      redrawStatic();
      if (interactiveCanvasRef.current) {
        renderInteractiveCanvas(
          interactiveCanvasRef.current,
          draftElement,
          selectedElements,
          marqueeBox,
          appState.viewport
        );
      }
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [redrawStatic, appState.viewport, draftElement, selectedElements, marqueeBox]);

  // Render static canvas when committed elements or viewport change
  useEffect(() => {
    redrawStatic();
  }, [redrawStatic]);

  // Render interactive canvas when draft, selection, or marquee changes
  useEffect(() => {
    if (interactiveCanvasRef.current) {
      renderInteractiveCanvas(
        interactiveCanvasRef.current,
        draftElement,
        selectedElements,
        marqueeBox,
        appState.viewport
      );
    }
  }, [draftElement, selectedElements, marqueeBox, appState.viewport]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingId) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }

      if (e.code === "Space") {
        interactionRef.current.spacePressed = true;
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(visibleElements.map((el) => el.id));
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length > 0) {
        e.preventDefault();
        pushHistory(elements);
        setElements((prev) => prev.filter((el) => !selectedIds.includes(el.id)));
        setSelectedIds([]);
        return;
      }
      if (e.key === "Escape") {
        setSelectedIds([]);
        setMenuOpen(false);
        setShapesOpen(false);
        setHelpOpen(false);
        return;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        interactionRef.current.spacePressed = false;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [editingId, elements, handleRedo, handleUndo, pushHistory, selectedIds, visibleElements]);

  // Focus inline text/note editor reliably after mount
  useEffect(() => {
    if (!editingId) return;
    const raf = window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editingId]);

  const commitInlineText = useCallback(() => {
    if (!editingId) return;
    const trimmed = editingText.trimEnd();
    setElements((prev) =>
      prev.map((el) => {
        if (el.id !== editingId) return el;
        if (el.type === "text" && !trimmed) {
          return { ...el, isDeleted: true };
        }
        return {
          ...el,
          text: trimmed || (el.type === "note" ? "Study note" : "Text"),
          version: el.version + 1,
        };
      })
    );
    setEditingId(null);
    setEditingText("");
  }, [editingId, editingText]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (menuOpen) setMenuOpen(false);
    if (shapesOpen) setShapesOpen(false);
    if (editingId) {
      commitInlineText();
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = screenToWorld(sx, sy, appState.viewport);
    const inter = interactionRef.current;

    // Text or Note immediate creation + inline editor (do NOT capture pointer so textarea keeps focus)
    if (appState.activeTool === "text" || appState.activeTool === "note") {
      e.preventDefault();
      const isNote = appState.activeTool === "note";
      const newEl: CanvasElement = {
        id: createId(),
        type: isNote ? "note" : "text",
        x: worldPt.x,
        y: worldPt.y,
        width: isNote ? 220 : 200,
        height: isNote ? 140 : 40,
        strokeColor: appState.strokeColor,
        backgroundColor: isNote
          ? appState.backgroundColor !== "transparent"
            ? appState.backgroundColor
            : "#fff4d6"
          : "transparent",
        strokeWidth: appState.strokeWidth,
        strokeStyle: appState.strokeStyle,
        roughness: appState.roughness,
        edgeStyle: appState.edgeStyle,
        opacity: appState.opacity,
        seed: Math.floor(Math.random() * 100000) + 1,
        version: 1,
        versionNonce: 1,
        text: "",
        fontSize: isNote ? 15 : 20,
      };
      pushHistory(elements);
      setElements((prev) => [...prev, newEl]);
      setSelectedIds([newEl.id]);
      setEditingId(newEl.id);
      setEditingText("");
      if (!appState.toolLocked) {
        setAppState((s) => ({ ...s, activeTool: "selection" }));
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    // Panning via Hand tool, Space, or middle-mouse button
    if (
      appState.activeTool === "hand" ||
      inter.spacePressed ||
      e.button === 1
    ) {
      inter.mode = "pan";
      inter.startScreen = { x: sx, y: sy };
      inter.startViewport = appState.viewport;
      return;
    }

    if (appState.activeTool === "eraser") {
      inter.mode = "erase";
      const hit = [...visibleElements]
        .reverse()
        .find((el) => hitTestElement(el, worldPt));
      if (hit) {
        pushHistory(elements);
        setElements((prev) => prev.filter((el) => el.id !== hit.id));
        setSelectedIds((ids) => ids.filter((id) => id !== hit.id));
      }
      return;
    }

    if (appState.activeTool === "selection") {
      // Check resize handle on single selected element
      if (selectedElements.length === 1) {
        const bounds = getElementBounds(selectedElements[0]);
        const handle = hitTestResizeHandle(bounds, worldPt, appState.viewport.zoom);
        if (handle) {
          inter.mode = "resize";
          inter.startWorld = worldPt;
          inter.resizeHandle = handle;
          inter.origElementsMap = new Map([[selectedElements[0].id, selectedElements[0]]]);
          pushHistory(elements);
          return;
        }
      }

      // Hit test elements top-to-bottom
      const hit = [...visibleElements]
        .reverse()
        .find((el) => hitTestElement(el, worldPt));

      if (hit) {
        const nextIds = e.shiftKey
          ? selectedIds.includes(hit.id)
            ? selectedIds.filter((id) => id !== hit.id)
            : [...selectedIds, hit.id]
          : selectedIds.includes(hit.id)
            ? selectedIds
            : [hit.id];
        setSelectedIds(nextIds);

        inter.mode = "move";
        inter.startWorld = worldPt;
        inter.origElementsMap = new Map(
          visibleElements
            .filter((el) => nextIds.includes(el.id))
            .map((el) => [el.id, el])
        );
        pushHistory(elements);
      } else {
        setSelectedIds([]);
        inter.mode = "marquee";
        inter.startWorld = worldPt;
        const box = { x: worldPt.x, y: worldPt.y, width: 0, height: 0 };
        inter.marquee = box;
        setMarqueeBox(box);
      }
      return;
    }

    // Geometric / Freedraw creation
    inter.mode = "draw";
    inter.startWorld = worldPt;
    const isLinear =
      appState.activeTool === "line" ||
      appState.activeTool === "arrow" ||
      appState.activeTool === "double-arrow" ||
      appState.activeTool === "freedraw";

    const draft: CanvasElement = {
      id: createId(),
      type: appState.activeTool,
      x: worldPt.x,
      y: worldPt.y,
      width: 0,
      height: 0,
      strokeColor: appState.strokeColor,
      backgroundColor: appState.backgroundColor,
      strokeWidth: appState.strokeWidth,
      strokeStyle: appState.strokeStyle,
      roughness: appState.roughness,
      edgeStyle: appState.edgeStyle,
      opacity: appState.opacity,
      seed: Math.floor(Math.random() * 100000) + 1,
      version: 1,
      versionNonce: 1,
      points: isLinear ? [{ x: 0, y: 0 }] : undefined,
    };
    inter.draft = draft;
    setDraftElement(draft);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inter = interactionRef.current;
    if (inter.mode === "idle") return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = screenToWorld(sx, sy, appState.viewport);

    if (inter.mode === "pan") {
      const dx = (sx - inter.startScreen.x) / inter.startViewport.zoom;
      const dy = (sy - inter.startScreen.y) / inter.startViewport.zoom;
      setAppState((s) => ({
        ...s,
        viewport: {
          ...inter.startViewport,
          scrollX: inter.startViewport.scrollX + dx,
          scrollY: inter.startViewport.scrollY + dy,
        },
      }));
      return;
    }

    if (inter.mode === "erase") {
      const hit = [...visibleElements]
        .reverse()
        .find((el) => hitTestElement(el, worldPt));
      if (hit) {
        setElements((prev) => prev.filter((el) => el.id !== hit.id));
      }
      return;
    }

    if (inter.mode === "move") {
      const dx = worldPt.x - inter.startWorld.x;
      const dy = worldPt.y - inter.startWorld.y;
      setElements((prev) =>
        prev.map((el) => {
          const orig = inter.origElementsMap.get(el.id);
          if (!orig) return el;
          return {
            ...orig,
            x: orig.x + dx,
            y: orig.y + dy,
            version: orig.version + 1,
          };
        })
      );
      return;
    }

    if (inter.mode === "resize" && inter.resizeHandle) {
      const dx = worldPt.x - inter.startWorld.x;
      const dy = worldPt.y - inter.startWorld.y;
      setElements((prev) =>
        prev.map((el) => {
          const orig = inter.origElementsMap.get(el.id);
          if (!orig) return el;
          return resizeElementWithBounds(orig, inter.resizeHandle!, dx, dy);
        })
      );
      return;
    }

    if (inter.mode === "marquee") {
      const x = Math.min(inter.startWorld.x, worldPt.x);
      const y = Math.min(inter.startWorld.y, worldPt.y);
      const width = Math.abs(worldPt.x - inter.startWorld.x);
      const height = Math.abs(worldPt.y - inter.startWorld.y);
      const box = { x, y, width, height };
      inter.marquee = box;
      setMarqueeBox(box);
      const hits = visibleElements
        .filter((el) => boxesIntersect(box, getElementBounds(el)))
        .map((el) => el.id);
      setSelectedIds(hits);
      return;
    }

    if (inter.mode === "draw" && inter.draft) {
      const dx = worldPt.x - inter.startWorld.x;
      const dy = worldPt.y - inter.startWorld.y;
      let nextDraft: CanvasElement;

      if (inter.draft.type === "freedraw") {
        nextDraft = {
          ...inter.draft,
          points: [...(inter.draft.points ?? []), { x: dx, y: dy }],
        };
      } else if (
        inter.draft.type === "line" ||
        inter.draft.type === "arrow" ||
        inter.draft.type === "double-arrow"
      ) {
        nextDraft = {
          ...inter.draft,
          width: dx,
          height: dy,
          points: [
            { x: 0, y: 0 },
            { x: dx, y: dy },
          ],
        };
      } else {
        const size = e.shiftKey ? Math.max(Math.abs(dx), Math.abs(dy)) : null;
        nextDraft = {
          ...inter.draft,
          width: size !== null ? Math.sign(dx || 1) * size : dx,
          height: size !== null ? Math.sign(dy || 1) * size : dy,
        };
      }
      inter.draft = nextDraft;
      setDraftElement(nextDraft);
    }
  };

  const handlePointerUp = () => {
    const inter = interactionRef.current;
    if (inter.mode === "draw" && inter.draft) {
      const b = getElementBounds(inter.draft);
      const hasArea =
        inter.draft.type === "freedraw"
          ? (inter.draft.points?.length ?? 0) > 2
          : b.width > 4 || b.height > 4;

      if (hasArea) {
        const normalized: CanvasElement =
          inter.draft.type === "line" ||
          inter.draft.type === "arrow" ||
          inter.draft.type === "double-arrow" ||
          inter.draft.type === "freedraw"
            ? inter.draft
            : {
                ...inter.draft,
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height,
              };
        pushHistory(elements);
        setElements((prev) => [...prev, normalized]);
        setSelectedIds([normalized.id]);
      }

      if (!appState.toolLocked) {
        setAppState((s) => ({ ...s, activeTool: "selection" }));
      }
    }

    inter.mode = "idle";
    inter.draft = null;
    inter.marquee = null;
    inter.resizeHandle = null;
    setDraftElement(null);
    setMarqueeBox(null);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const worldPt = screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      appState.viewport
    );
    const hit = [...visibleElements]
      .reverse()
      .find(
        (el) =>
          (el.type === "text" || el.type === "note") &&
          hitTestElement(el, worldPt)
      );
    if (hit) {
      setEditingId(hit.id);
      setEditingText(hit.text ?? "");
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setAppState((s) => {
        const nextZoom = Math.min(4, Math.max(0.2, s.viewport.zoom * factor));
        const worldX = sx / s.viewport.zoom - s.viewport.scrollX;
        const worldY = sy / s.viewport.zoom - s.viewport.scrollY;
        return {
          ...s,
          viewport: {
            zoom: nextZoom,
            scrollX: sx / nextZoom - worldX,
            scrollY: sy / nextZoom - worldY,
          },
        };
      });
    } else {
      setAppState((s) => ({
        ...s,
        viewport: {
          ...s.viewport,
          scrollX: s.viewport.scrollX - e.deltaX / s.viewport.zoom,
          scrollY: s.viewport.scrollY - e.deltaY / s.viewport.zoom,
        },
      }));
    }
  };

  const updateSelectedProp = <K extends keyof CanvasElement>(
    key: K,
    value: CanvasElement[K]
  ) => {
    setAppState((s) => ({ ...s, [key]: value }));
    if (selectedIds.length === 0) return;
    pushHistory(elements);
    setElements((prev) =>
      prev.map((el) =>
        selectedIds.includes(el.id)
          ? { ...el, [key]: value, version: el.version + 1 }
          : el
      )
    );
  };

  const adjustLayer = (dir: "back" | "backward" | "forward" | "front") => {
    if (selectedIds.length === 0) return;
    pushHistory(elements);
    setElements((prev) => {
      const selected = prev.filter((e) => selectedIds.includes(e.id));
      const others = prev.filter((e) => !selectedIds.includes(e.id));
      if (dir === "back") return [...selected, ...others];
      if (dir === "front") return [...others, ...selected];
      const next = [...prev];
      if (dir === "backward") {
        for (let i = 1; i < next.length; i++) {
          if (selectedIds.includes(next[i].id) && !selectedIds.includes(next[i - 1].id)) {
            [next[i - 1], next[i]] = [next[i], next[i - 1]];
          }
        }
      } else {
        for (let i = next.length - 2; i >= 0; i--) {
          if (selectedIds.includes(next[i].id) && !selectedIds.includes(next[i + 1].id)) {
            [next[i + 1], next[i]] = [next[i], next[i + 1]];
          }
        }
      }
      return next;
    });
  };

  const downloadDataUrl = (url: string, filename: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  };

  const handleExportPng = () => {
    const url = exportSceneToPng(visibleElements);
    if (url) downloadDataUrl(url, "studycanvas.png");
    setMenuOpen(false);
  };

  const handleExportSvg = () => {
    const svgText = exportSceneToSvg(visibleElements);
    if (!svgText) return;
    const blob = new Blob([svgText], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    downloadDataUrl(url, "studycanvas.svg");
    URL.revokeObjectURL(url);
    setMenuOpen(false);
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(
      { type: "studycanvas", version: 1, elements: visibleElements },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    downloadDataUrl(url, "studycanvas.json");
    URL.revokeObjectURL(url);
    setMenuOpen(false);
  };

  const insertImageFile = useCallback(
    (file: File, screenPos?: Point) => {
      if (!file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result);
        const img = new Image();
        img.onload = () => {
          const maxInitWidth = 480;
          const scale =
            img.naturalWidth > maxInitWidth ? maxInitWidth / img.naturalWidth : 1;
          const width = Math.max(48, Math.round(img.naturalWidth * scale));
          const height = Math.max(48, Math.round(img.naturalHeight * scale));
          const centerScreen = screenPos ?? {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          };
          const worldCenter = screenToWorld(
            centerScreen.x,
            centerScreen.y,
            appState.viewport
          );
          const newEl: CanvasElement = {
            id: createId(),
            type: "image",
            x: Math.round(worldCenter.x - width / 2),
            y: Math.round(worldCenter.y - height / 2),
            width,
            height,
            strokeColor: appState.strokeColor,
            backgroundColor: "transparent",
            strokeWidth: appState.strokeWidth,
            strokeStyle: appState.strokeStyle,
            roughness: 0,
            edgeStyle: appState.edgeStyle,
            opacity: 100,
            seed: 1,
            version: 1,
            versionNonce: 1,
            imageDataUrl: dataUrl,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            lockAspectRatio: true,
          };
          pushHistory(elements);
          setElements((prev) => [...prev, newEl]);
          setSelectedIds([newEl.id]);
          setAppState((s) => ({ ...s, activeTool: "selection" }));
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [appState.edgeStyle, appState.strokeColor, appState.strokeStyle, appState.strokeWidth, appState.viewport, elements, pushHistory]
  );

  // Paste image from clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editingId) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            insertImageFile(file);
          }
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [editingId, insertImageFile]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) insertImageFile(file);
    e.target.value = "";
  };

  const updateSelectedImageSize = (dim: "width" | "height", rawValue: number) => {
    if (!Number.isFinite(rawValue) || rawValue < 12) return;
    const target = selectedElements[0];
    if (!target || target.type !== "image") return;
    const val = Math.round(rawValue);
    const locked = target.lockAspectRatio !== false;
    const ratio = target.height > 0 ? target.width / target.height : 1;
    const nextWidth =
      dim === "width" ? val : locked ? Math.max(12, Math.round(val * ratio)) : target.width;
    const nextHeight =
      dim === "height" ? val : locked ? Math.max(12, Math.round(val / ratio)) : target.height;

    pushHistory(elements);
    setElements((prev) =>
      prev.map((el) =>
        el.id === target.id
          ? { ...el, width: nextWidth, height: nextHeight, version: el.version + 1 }
          : el
      )
    );
  };

  const scaleSelectedImage = (factor: number) => {
    const target = selectedElements[0];
    if (!target || target.type !== "image") return;
    const baseW = target.naturalWidth ?? target.width;
    const baseH = target.naturalHeight ?? target.height;
    pushHistory(elements);
    setElements((prev) =>
      prev.map((el) =>
        el.id === target.id
          ? {
              ...el,
              width: Math.max(12, Math.round(baseW * factor)),
              height: Math.max(12, Math.round(baseH * factor)),
              version: el.version + 1,
            }
          : el
      )
    );
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed.elements)) {
          pushHistory(elements);
          setElements(parsed.elements);
          setSelectedIds([]);
        }
      } catch {
        // Ignore malformed files
      }
    };
    reader.readAsText(file);
    e.target.value = "";
    setMenuOpen(false);
  };

  const applyTemplate = (templateId: string) => {
    const tpl = STUDY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    pushHistory(elements);
    setElements(tpl.elements);
    setSelectedIds([]);
    setAppState((s) => ({ ...s, viewport: { scrollX: 0, scrollY: 0, zoom: 1 } }));
    setMenuOpen(false);
  };

  const showPropsPanel =
    selectedElements.length > 0 ||
    (appState.activeTool !== "selection" &&
      appState.activeTool !== "hand" &&
      appState.activeTool !== "eraser");

  const activeStroke = selectedElements[0]?.strokeColor ?? appState.strokeColor;
  const activeFill = selectedElements[0]?.backgroundColor ?? appState.backgroundColor;
  const activeWidth = selectedElements[0]?.strokeWidth ?? appState.strokeWidth;
  const activeStyle = selectedElements[0]?.strokeStyle ?? appState.strokeStyle;
  const activeRoughness = selectedElements[0]?.roughness ?? appState.roughness;
  const activeEdge = selectedElements[0]?.edgeStyle ?? appState.edgeStyle;
  const activeOpacity = selectedElements[0]?.opacity ?? appState.opacity;

  const editingElement = editingId
    ? visibleElements.find((el) => el.id === editingId) ?? null
    : null;

  const cursorMode =
    appState.activeTool === "hand" || interactionRef.current.spacePressed
      ? interactionRef.current.mode === "pan"
        ? "grabbing"
        : "grab"
      : appState.activeTool === "selection"
        ? "default"
        : appState.activeTool === "text" || appState.activeTool === "note"
          ? "text"
          : "crosshair";

  const formattedTimer = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(
    secondsLeft % 60
  ).padStart(2, "0")}`;

  return (
    <div
      className="sc-shell"
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes("Files")) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file && file.type.startsWith("image/")) {
          e.preventDefault();
          insertImageFile(file, { x: e.clientX, y: e.clientY });
        }
      }}
    >
      {/* Dual-canvas stage */}
      <div className="sc-canvas-stage">
        <canvas
          ref={staticCanvasRef}
          className="studycanvas__canvas static"
          aria-hidden="true"
        />
        <canvas
          ref={interactiveCanvasRef}
          className="studycanvas__canvas interactive"
          data-cursor={cursorMode}
          aria-label="StudyCanvas drawing surface"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onWheel={handleWheel}
        />
      </div>

      {/* Empty state guidance */}
      {visibleElements.length === 0 && !draftElement && (
        <div className="sc-empty-hint sc-stock">
          <h2>StudyCanvas</h2>
          <p>
            Pick a shape, study note, or freehand pen above to sketch concepts.
            Open the menu for Cornell notes, concept maps, and flashcard boards.
          </p>
        </div>
      )}

      {/* Top floating bar */}
      <header className="sc-topbar">
        <div className="sc-brand-group sc-stock">
          <button
            type="button"
            className={`sc-btn ${menuOpen ? "is-active" : ""}`}
            aria-label="Open board menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Menu size={18} />
          </button>
          <h1 className="sc-wordmark">StudyCanvas</h1>
        </div>

        <nav className="sc-toolbar sc-stock" aria-label="Drawing tools">
          <button
            type="button"
            className={`sc-btn ${appState.toolLocked ? "is-active" : ""}`}
            aria-label="Keep selected tool active after drawing"
            aria-pressed={appState.toolLocked}
            title="Keep selected tool active"
            onClick={() =>
              setAppState((s) => ({ ...s, toolLocked: !s.toolLocked }))
            }
          >
            {appState.toolLocked ? <Lock size={16} /> : <Unlock size={16} />}
          </button>
          <div className="sc-tool-sep" aria-hidden="true" />
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const active = appState.activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                className={`sc-btn ${active ? "is-active" : ""}`}
                aria-label={tool.label}
                aria-pressed={active}
                title={tool.label}
                onClick={() => {
                  setShapesOpen(false);
                  setAppState((s) => ({ ...s, activeTool: tool.id }));
                }}
              >
                <Icon size={17} />
              </button>
            );
          })}
          <button
            type="button"
            className="sc-btn"
            aria-label="Insert image"
            title="Insert image"
            onClick={() => {
              setShapesOpen(false);
              imageInputRef.current?.click();
            }}
          >
            <ImagePlus size={17} />
          </button>
          <div className="sc-tool-sep" aria-hidden="true" />
          <button
            type="button"
            className={`sc-btn ${
              shapesOpen || EXTRA_SHAPES.some((s) => s.id === appState.activeTool)
                ? "is-active"
                : ""
            }`}
            aria-label="More shapes"
            aria-expanded={shapesOpen}
            title="More shapes"
            onClick={() => setShapesOpen((o) => !o)}
          >
            <ChevronDown size={16} />
          </button>
        </nav>

        <div className="sc-timer-group sc-stock" aria-label="Study focus timer">
          <span className="sc-timer-mode">
            {timerMode === "focus" ? "Focus" : "Break"}
          </span>
          <span className="sc-timer-readout" role="timer" aria-live="off">
            {formattedTimer}
          </span>
          <button
            type="button"
            className={`sc-btn ${timerRunning ? "is-active" : ""}`}
            aria-label={timerRunning ? "Pause timer" : "Start timer"}
            onClick={() => setTimerRunning((r) => !r)}
          >
            {timerRunning ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            type="button"
            className="sc-btn"
            aria-label="Reset timer"
            onClick={() => {
              setTimerRunning(false);
              setSecondsLeft(timerMode === "focus" ? 25 * 60 : 5 * 60);
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </header>

      {/* More shapes popover */}
      {shapesOpen && (
        <div className="sc-shapes-popover sc-stock" role="menu" aria-label="More shapes">
          {EXTRA_SHAPES.map((shape) => {
            const Icon = shape.icon;
            const active = appState.activeTool === shape.id;
            return (
              <button
                key={shape.id}
                type="button"
                className={`sc-shape-option ${active ? "is-active" : ""}`}
                role="menuitem"
                onClick={() => {
                  setAppState((s) => ({ ...s, activeTool: shape.id }));
                  setShapesOpen(false);
                }}
              >
                <Icon size={15} />
                <span>{shape.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Menu popover */}
      {menuOpen && (
        <div className="sc-menu-popover sc-stock" role="menu">
          <p className="sc-menu-section-title">Study templates</p>
          {STUDY_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="sc-menu-item"
              role="menuitem"
              onClick={() => applyTemplate(tpl.id)}
            >
              <span>{tpl.name}</span>
            </button>
          ))}
          <div className="sc-menu-divider" />
          <p className="sc-menu-section-title">File & export</p>
          <button
            type="button"
            className="sc-menu-item"
            role="menuitem"
            onClick={() => fileInputRef.current?.click()}
          >
            <span>Open JSON file</span>
            <FolderOpen size={15} />
          </button>
          <button
            type="button"
            className="sc-menu-item"
            role="menuitem"
            onClick={handleExportPng}
          >
            <span>Export PNG</span>
            <Download size={15} />
          </button>
          <button
            type="button"
            className="sc-menu-item"
            role="menuitem"
            onClick={handleExportSvg}
          >
            <span>Export SVG</span>
            <Download size={15} />
          </button>
          <button
            type="button"
            className="sc-menu-item"
            role="menuitem"
            onClick={handleExportJson}
          >
            <span>Save JSON</span>
            <Download size={15} />
          </button>
          <div className="sc-menu-divider" />
          <button
            type="button"
            className="sc-menu-item"
            role="menuitem"
            onClick={() => {
              setAppState((s) => ({ ...s, gridEnabled: !s.gridEnabled }));
              setMenuOpen(false);
            }}
          >
            <span>{appState.gridEnabled ? "Hide dot grid" : "Show dot grid"}</span>
            <Grid3X3 size={15} />
          </button>
          <button
            type="button"
            className="sc-menu-item"
            role="menuitem"
            onClick={() => {
              pushHistory(elements);
              setElements([]);
              setSelectedIds([]);
              setMenuOpen(false);
            }}
          >
            <span>Clear canvas</span>
            <Trash2 size={15} />
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={handleImportJson}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleImageUpload}
      />

      {/* Contextual shape properties panel */}
      {showPropsPanel && (
        <aside className="sc-props-panel sc-stock" aria-label="Selected shape actions">
          {selectedElements.length === 1 && selectedElements[0].type === "image" && (
            <>
              <div className="sc-prop-group">
                <p className="sc-prop-label">Image size</p>
                <div className="sc-size-row">
                  <label className="sc-size-field">
                    <span className="sc-size-prefix">W</span>
                    <input
                      type="number"
                      min={12}
                      max={4000}
                      aria-label="Image width"
                      className="sc-size-input"
                      value={Math.round(selectedElements[0].width)}
                      onChange={(e) =>
                        updateSelectedImageSize("width", Number(e.target.value))
                      }
                    />
                  </label>
                  <label className="sc-size-field">
                    <span className="sc-size-prefix">H</span>
                    <input
                      type="number"
                      min={12}
                      max={4000}
                      aria-label="Image height"
                      className="sc-size-input"
                      value={Math.round(selectedElements[0].height)}
                      onChange={(e) =>
                        updateSelectedImageSize("height", Number(e.target.value))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className={`sc-btn ${
                      selectedElements[0].lockAspectRatio !== false ? "is-active" : ""
                    }`}
                    aria-label="Lock aspect ratio"
                    aria-pressed={selectedElements[0].lockAspectRatio !== false}
                    title="Lock aspect ratio"
                    onClick={() =>
                      updateSelectedProp(
                        "lockAspectRatio",
                        selectedElements[0].lockAspectRatio === false
                      )
                    }
                  >
                    {selectedElements[0].lockAspectRatio !== false ? (
                      <Link2 size={15} />
                    ) : (
                      <Unlink2 size={15} />
                    )}
                  </button>
                </div>
              </div>
              <div className="sc-prop-group">
                <p className="sc-prop-label">Scale</p>
                <div className="sc-groove">
                  {[0.5, 1, 1.5].map((factor) => (
                    <button
                      key={factor}
                      type="button"
                      className="sc-groove-btn"
                      onClick={() => scaleSelectedImage(factor)}
                    >
                      {Math.round(factor * 100)}%
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <div className="sc-prop-group">
            <p className="sc-prop-label">Stroke</p>
            <div className="sc-swatch-row">
              {STROKE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`sc-swatch ${activeStroke === c ? "is-selected" : ""}`}
                  style={{ backgroundColor: c }}
                  aria-label={`Stroke ${c}`}
                  onClick={() => updateSelectedProp("strokeColor", c)}
                />
              ))}
            </div>
          </div>

          <div className="sc-prop-group">
            <p className="sc-prop-label">Background</p>
            <div className="sc-swatch-row">
              {FILL_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`sc-swatch ${activeFill === c ? "is-selected" : ""}`}
                  style={{
                    backgroundColor: c === "transparent" ? "var(--color-paper-2)" : c,
                  }}
                  aria-label={`Background ${c}`}
                  onClick={() => updateSelectedProp("backgroundColor", c)}
                />
              ))}
            </div>
          </div>

          <div className="sc-prop-group">
            <p className="sc-prop-label">Stroke width</p>
            <div className="sc-groove">
              {[1, 2, 4].map((w, idx) => (
                <button
                  key={w}
                  type="button"
                  className={`sc-groove-btn ${activeWidth === w ? "is-active" : ""}`}
                  onClick={() => updateSelectedProp("strokeWidth", w)}
                >
                  {idx === 0 ? "Thin" : idx === 1 ? "Mid" : "Bold"}
                </button>
              ))}
            </div>
          </div>

          <div className="sc-prop-group">
            <p className="sc-prop-label">Stroke style</p>
            <div className="sc-groove">
              {(["solid", "dashed", "dotted"] as StrokeStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`sc-groove-btn ${activeStyle === st ? "is-active" : ""}`}
                  onClick={() => updateSelectedProp("strokeStyle", st)}
                >
                  {st[0].toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="sc-prop-group">
            <p className="sc-prop-label">Sloppiness</p>
            <div className="sc-groove">
              {([0, 1, 2.5] as SloppinessLevel[]).map((r, idx) => (
                <button
                  key={r}
                  type="button"
                  className={`sc-groove-btn ${activeRoughness === r ? "is-active" : ""}`}
                  onClick={() => updateSelectedProp("roughness", r)}
                >
                  {idx === 0 ? "Neat" : idx === 1 ? "Sketch" : "Loose"}
                </button>
              ))}
            </div>
          </div>

          <div className="sc-prop-group">
            <p className="sc-prop-label">Edges</p>
            <div className="sc-groove">
              {(["sharp", "round"] as EdgeStyle[]).map((edge) => (
                <button
                  key={edge}
                  type="button"
                  className={`sc-groove-btn ${activeEdge === edge ? "is-active" : ""}`}
                  onClick={() => updateSelectedProp("edgeStyle", edge)}
                >
                  {edge[0].toUpperCase() + edge.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="sc-prop-group">
            <label className="sc-prop-label" htmlFor="sc-opacity-slider">
              Opacity <span className="sc-fig">{activeOpacity}%</span>
            </label>
            <input
              id="sc-opacity-slider"
              type="range"
              min={10}
              max={100}
              step={5}
              value={activeOpacity}
              className="sc-slider"
              onChange={(e) => updateSelectedProp("opacity", Number(e.target.value))}
            />
          </div>

          {selectedElements.length > 0 && (
            <div className="sc-prop-group">
              <p className="sc-prop-label">Layers</p>
              <div className="sc-groove">
                <button
                  type="button"
                  className="sc-groove-btn"
                  onClick={() => adjustLayer("back")}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="sc-groove-btn"
                  onClick={() => adjustLayer("backward")}
                >
                  Down
                </button>
                <button
                  type="button"
                  className="sc-groove-btn"
                  onClick={() => adjustLayer("forward")}
                >
                  Up
                </button>
                <button
                  type="button"
                  className="sc-groove-btn"
                  onClick={() => adjustLayer("front")}
                >
                  Front
                </button>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Inline text / note editor */}
      {editingElement && (
        <textarea
          ref={textareaRef}
          autoFocus
          className="sc-inline-editor"
          value={editingText}
          placeholder={
            editingElement.type === "note"
              ? "Write a study note..."
              : "Type text..."
          }
          style={{
            left: `${(editingElement.x + appState.viewport.scrollX) * appState.viewport.zoom}px`,
            top: `${(editingElement.y + appState.viewport.scrollY) * appState.viewport.zoom}px`,
            width: `${Math.max(180, editingElement.width * appState.viewport.zoom)}px`,
            height: `${Math.max(80, editingElement.height * appState.viewport.zoom)}px`,
            fontSize: `${(editingElement.fontSize ?? 16) * appState.viewport.zoom}px`,
          }}
          onChange={(e) => setEditingText(e.target.value)}
          onBlur={commitInlineText}
          onKeyDown={(e) => {
            if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
              e.preventDefault();
              commitInlineText();
            }
          }}
        />
      )}

      {/* Bottom-left zoom & history */}
      <div className="sc-bottom-left">
        <div className="sc-zoom-group sc-stock">
          <button
            type="button"
            className="sc-btn"
            aria-label="Zoom out"
            onClick={() =>
              setAppState((s) => ({
                ...s,
                viewport: {
                  ...s.viewport,
                  zoom: Math.max(0.2, s.viewport.zoom - 0.1),
                },
              }))
            }
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="sc-btn sc-zoom-readout"
            aria-label="Reset zoom to 100%"
            onClick={() =>
              setAppState((s) => ({
                ...s,
                viewport: { ...s.viewport, zoom: 1 },
              }))
            }
          >
            {Math.round(appState.viewport.zoom * 100)}%
          </button>
          <button
            type="button"
            className="sc-btn"
            aria-label="Zoom in"
            onClick={() =>
              setAppState((s) => ({
                ...s,
                viewport: {
                  ...s.viewport,
                  zoom: Math.min(4, s.viewport.zoom + 0.1),
                },
              }))
            }
          >
            <Plus size={15} />
          </button>
        </div>

        <div className="sc-history-group sc-stock">
          <button
            type="button"
            className="sc-btn"
            aria-label="Undo"
            disabled={history.length === 0}
            onClick={handleUndo}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="sc-btn"
            aria-label="Redo"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
          >
            <Redo2 size={15} />
          </button>
        </div>
      </div>

      {/* Bottom-right status & help */}
      <div className="sc-bottom-right">
        <div className="sc-count-chip sc-stock">
          <span className="sc-fig">{visibleElements.length}</span>
          <span>items</span>
        </div>
        <button
          type="button"
          className="sc-btn sc-stock"
          aria-label="Keyboard shortcuts"
          onClick={() => setHelpOpen((o) => !o)}
        >
          <HelpCircle size={17} />
        </button>
      </div>

      {/* Keyboard shortcuts modal */}
      {helpOpen && (
        <div
          className="sc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          onClick={() => setHelpOpen(false)}
        >
          <div className="sc-modal sc-stock" onClick={(e) => e.stopPropagation()}>
            <div className="sc-modal-header">
              <h2>Keyboard shortcuts</h2>
              <button
                type="button"
                className="sc-btn"
                aria-label="Close shortcuts"
                onClick={() => setHelpOpen(false)}
              >
                Close
              </button>
            </div>
            <dl className="sc-shortcut-list">
              <dt>Pan canvas</dt>
              <dd className="sc-shortcut-key">Space + Drag or Hand tool</dd>
              <dt>Zoom canvas</dt>
              <dd className="sc-shortcut-key">Ctrl + Wheel</dd>
              <dt>Select tools</dt>
              <dd className="sc-shortcut-key">Click any tool in top bar</dd>
              <dt>Commit text / note</dt>
              <dd className="sc-shortcut-key">Click outside or Ctrl+Enter</dd>
              <dt>Undo / Redo</dt>
              <dd className="sc-shortcut-key">Ctrl+Z / Ctrl+Y</dd>
              <dt>Select all / Delete</dt>
              <dd className="sc-shortcut-key">Ctrl+A / Delete</dd>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
