# Implementation Plan: Excalidraw-Inspired Collaborative Whiteboard

This plan outlines how to build an open, client-first, hand-drawn collaborative whiteboard web application inspired by Excalidraw's observed architecture in [working.md](file:///c:/Users/mohammad%20junaid%20rain/OneDrive/Desktop/_medXBusiness_setup/exclidraw-REA/working.md).

---

## 1. Tech Stack & Project Structure

- **Frontend Framework:** React 18+ with TypeScript and Vite
- **State Management:** Zustand or Jotai (atomic UI state + centralized scene store with undo/redo history)
- **Rendering:**
  - Dual HTML5 `<canvas>` layers (`static` + `interactive`)
  - `roughjs` for hand-drawn/sketchy geometric shapes (`rectangle`, `diamond`, `ellipse`, `line`, `arrow`)
  - `perfect-freehand` (`getStroke`) for smooth pressure/velocity-sensitive freehand drawing
- **Storage & Offline:**
  - `localStorage` for `appState` (theme, tool, zoom, scroll) and lightweight scene autosave
  - `IndexedDB` (via `idb-keyval` or native wrapper) for embedded binary image assets
  - Vite PWA (`vite-plugin-pwa` / Workbox) for offline support & `.json`/`.sketch` file handling
- **Collaboration & E2EE (Phase 4):**
  - WebSocket relay (Node.js + `ws` or `socket.io`)
  - Client-side `window.crypto.subtle` (`AES-GCM`, 128-bit/256-bit JWK in URL `#room=<id>,<key>`) + `pako` (deflate compression)

### Proposed Directory Layout
```text
src/
├── app/                  # App shell, keyboard shortcuts, theme bootstrap
├── engine/
│   ├── canvas/           # Dual-canvas renderer (static + interactive), viewport math
│   ├── elements/         # Element schema, hit-testing, bounding boxes, roughjs cache
│   ├── tools/            # Tool state machine (select, rect, diamond, ellipse, arrow, freehand, text, eraser, hand)
│   └── history/          # Immutable snapshot / command-based Undo & Redo stack
├── state/                # Store (elements, appState, selectedIds, activeTool)
├── storage/              # localStorage autosave + IndexedDB binary file store
├── export/               # PNG, SVG, and JSON (.excalidraw-style) import/export
├── collab/               # E2EE crypto (AES-GCM + pako) & WebSocket sync client
└── ui/                   # Toolbar, contextual properties panel, zoom/undo controls, minimap
server/                   # Lightweight Socket.IO / WebSocket room relay (Phase 4)
```

---

## 2. Phased Implementation Roadmap

### Phase 1: Core Infinite Canvas & Dual-Canvas Engine
1. **Viewport & Coordinate System:**
   - Implement world-to-screen and screen-to-world coordinate transforms (`scrollX`, `scrollY`, `zoom`).
   - Support panning (Hand tool, `Space + drag`, middle-mouse / wheel) and cursor-centered zooming (`Ctrl + wheel`, zoom buttons).
   - Handle `devicePixelRatio` scaling cleanly on both canvases.
2. **Dual-Canvas Layering:**
   - `static` canvas: re-renders only when `elements` or viewport (`zoom`/`scroll`) changes.
   - `interactive` canvas: re-renders at 60fps during pointer drag for active shape preview, selection bounding box, 8-point resize handles, rotation handle, and marquee box.
3. **Element Data Model:**
   - Base element: `{ id, type, x, y, width, height, angle, strokeColor, backgroundColor, strokeWidth, strokeStyle, roughness, opacity, seed, version, versionNonce, isDeleted }`.
   - Deterministic `seed` per element so `roughjs` shapes don't jitter on re-render.

### Phase 2: Drawing Tools, Selection & Contextual Properties
1. **Shape & Drawing Tools:**
   - `Selection (V)`, `Hand (H)`, `Rectangle (R)`, `Diamond (D)`, `Ellipse (O)`, `Line (L)`, `Arrow (A)`, `Draw / Freehand (P)`, `Text (T)`, `Eraser (E)`.
   - Keyboard shortcuts + "Keep selected tool active after drawing" lock toggle.
2. **Hit-Testing & Manipulation:**
   - Point-in-shape / distance-to-segment hit testing for selection and eraser.
   - Multi-select (Shift+click or marquee drag), move, resize (with aspect-ratio lock via `Shift`), and rotate.
   - Z-order layering (`Send to back`, `Send backward`, `Bring forward`, `Bring to front`).
3. **Contextual Properties Panel:**
   - Mount dynamically when a drawing tool is active or element(s) are selected.
   - Controls: Stroke color, Background fill, Stroke width, Stroke style (solid/dashed/dotted), Sloppiness (`roughness`: 0, 1, 2.5), Edges (sharp/round), Opacity (`0–100`).
4. **Undo / Redo History:**
   - Push scene deltas/snapshots on pointer-up or property commit; wire `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`).

### Phase 3: Persistence, Import/Export & PWA
1. **Local Autosave:**
   - Debounced save of `elements` + `appState` to `localStorage` and embedded images to `IndexedDB`.
   - Pre-React theme script in `index.html` to prevent light/dark mode flash.
2. **Export & Import:**
   - **JSON:** Save/load `.sketch.json` scene files (with schema version).
   - **PNG:** Offscreen canvas render of bounding box with optional background & padding -> `canvas.toBlob()`.
   - **SVG:** Use `roughjs.svg()` to serialize vector paths + embedded `<style>` font definitions.
3. **Offline PWA:**
   - Add `manifest.webmanifest` (with `file_handlers`) and Workbox service worker via `vite-plugin-pwa`.

### Phase 4: End-to-End Encrypted Real-Time Collaboration
1. **Client-Side E2EE (`src/collab/crypto.ts`):**
   - Generate `AES-GCM` key via `window.crypto.subtle.generateKey` and export `.k` as JWK into the URL hash (`#room=<roomId>,<key>`).
   - Compress scene diffs with `pako.deflate` and encrypt with random 12-byte IV (`{ encryptedBuffer, iv }`).
2. **WebSocket Relay (`server/`):**
   - Stateless room relay forwarding opaque encrypted blobs (`init-room`, `client-broadcast`, `server-broadcast`, `server-volatile-broadcast` for cursors, `room-user-change`).
3. **Conflict Resolution:**
   - Per-element `version` + `versionNonce` reconciliation (higher `version` wins; tie-break deterministically on `versionNonce`) so concurrent edits converge without a central CRDT server.

### Phase 5: Polish & Optional Extensions
- **Minimap:** Secondary scaled-down canvas showing viewport rectangle.
- **Mermaid / Text-to-Diagram:** Lazy-loaded `mermaid` parser converting flowcharts/sequence diagrams into native whiteboard elements.
- **Shape Libraries:** JSON-based reusable element groups stored in `IndexedDB`.

---

## 3. Verification & Testing Strategy

- **Unit Tests (Vitest):** Viewport coordinate transforms, hit-testing math, `version`/`versionNonce` reconciliation, and AES-GCM encrypt/decrypt round-trips.
- **E2E Tests (Playwright):** Tool selection, drawing on `canvas.interactive`, undo/redo state, `localStorage` persistence across reload, and two-tab collaboration sync.
