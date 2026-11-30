# How Excalidraw Works (`https://excalidraw.com/`)

> **Investigation Method:** Reverse-engineered using REA (`rea-agents@6.10.1`) via controlled Chromium runtime replays (`capture_browser_scenario`) and static analysis of shipped production assets (`analyze_javascript_application` + targeted bundle inspection).
>
> **REA Evidence IDs:**
> - Initial load & DOM/network/accessibility capture: `ev_729076cb9f0d25f69d9811d2962484014056d4dddd2938dab252c4ebb2e4034b`
> - Interactive tool selection & dual-canvas capture: `ev_185fa7fedc7415f5be799e99b8ad4fae6155e3d876a763354ef4e927d53c7078`
> - Shipped JS/HTML/CSS static bundle analysis: `ev_2323da76508ad100442f1794c909d6f196ecc5ba87b00e039c14d5162f08c495`

---

## 1. High-Level Architecture

Excalidraw is a **client-first, offline-capable Progressive Web App (PWA)** built with **React**, **Vite**, **HTML5 Canvas**, and **Web Crypto API**. Almost all drawing, state management, persistence, and encryption happen locally in the browser, while external servers are used only for:
1. Static asset & font delivery (Vercel + DigitalOcean Spaces CDN)
2. Real-time collaboration relay (Socket.IO WebSocket server)
3. Encrypted scene/room persistence (Firebase Realtime DB, Firebase Storage, JSON v2 API)
4. Optional AI diagramming & community shape libraries

---

## 2. Bootstrapping, Hosting & Asset Delivery (Observed)

From `capture_browser_scenario` (`ev_729076cb9f0d25f69d9811d2962484014056d4dddd2938dab252c4ebb2e4034b`) and `index.html`:

- **Hosting:** Served via **Vercel** (`x-vercel-cache`, `x-vercel-id` response headers).
- **Pre-React Inline Scripts in `index.html`:**
  1. **Theme flash prevention:** Reads `localStorage.getItem("excalidraw-theme")` (supports `"light"`, `"dark"`, or `"system"` via `prefers-color-scheme: dark`) and toggles `html.dark` before first paint.
  2. **Excalidraw+ auto-redirect:** If `pathname === "/"`, no hash/query, and cookie `excplus-autoredirect=true` is present, redirects immediately to `https://app.excalidraw.com`.
  3. **CDN fallback configuration:** Sets `window.EXCALIDRAW_ASSET_PATH = ["https://excalidraw.nyc3.cdn.digitaloceanspaces.com/oss/", "/"]`.
- **Fonts:** Preloads WOFF2 fonts (`Excalifont`, `Nunito`, `Assistant`, `ComicShanns`) from DigitalOcean Spaces CDN (`excalidraw.nyc3.cdn.digitaloceanspaces.com`).
- **Bundles & Code Splitting:**
  - Main entry bundle: `assets/index-CHubrGAp.js` (~1.93 MB) + `assets/index-BjWPCF8m.css` (~214 KB)
  - Helpers / polyfills: `assets/bundler-helpers-DA6W-a70.js`, `assets/roundRect-0PYZxl1G.js`
  - Service Worker registration: `assets/workbox-window.prod.es5-B9K5rw8f.js`
  - Lazy-loaded feature chunks (referenced in main bundle):
    - `assets/minimap-controller.chunk-*.js` (canvas minimap)
    - `assets/codemirror.chunk-*.js` & `assets/CodeMirrorEditor-*.js` (code/Mermaid editor)
    - `assets/pica-*.js` (client-side image downscaling/resizing)
    - `assets/subset-shared.chunk-*.js` & `assets/subset-worker.chunk-*.js` (Web Worker for font subsetting on SVG/PDF export)
- **PWA & OS File Handling (`manifest.webmanifest`):**
  - `display: "standalone"`, `start_url: "/"`
  - Registers `file_handlers` for MIME type `application/vnd.excalidraw+json` (`.excalidraw` files), allowing the OS to open `.excalidraw` files directly in the installed PWA.

---

## 3. Dual-Canvas Rendering Engine (Observed)

During interactive scenario testing (`ev_7d0838a06955b1826ee99a5147680b993ca973b7d0bdf51936b36e2313915c50` & `ev_185fa7fedc7415f5be799e99b8ad4fae6155e3d876a763354ef4e927d53c7078`), Excalidraw was observed to mount **two stacked `<canvas>` elements** inside the canvas wrapper:

1. **`canvas.excalidraw__canvas.static`**
   - Renders committed scene elements (rectangles, diamonds, ellipses, arrows, lines, text, sticky notes, images).
   - Only re-renders when scene elements, zoom, or scroll/viewport pan change—avoiding expensive redraws on every pointer move.
2. **`canvas.excalidraw__canvas.interactive`** (accessible name: `"Drawing canvas"`)
   - Sits directly on top of the static canvas.
   - Renders transient UI overlays: active shape being drawn, selection bounding boxes, resize/rotation handles, multi-select marquee, snapping guides, and remote collaborator cursors.

### Drawing & Geometry Pipeline (Static Bundle Evidence)
- **Hand-drawn / Sketch Aesthetic:** Uses procedural rough-path generation (sloppiness levels: Architect / Artist / Cartoonist) and `getStroke` (`perfect-freehand`) for pressure/velocity-sensitive freehand drawing (`Draw` tool).
- **Dynamic Contextual UI:** Selecting a tool (e.g., `Rectangle` via button or `R` key) dynamically mounts the `"Selected shape actions"` panel with:
  - Stroke color (`#1e1e1e`, `#e03131`, `#2f9e44`, `#1971c2`, `#f08c00`, custom)
  - Background fill (`transparent`, `#ffc9c9`, `#b2f2bb`, `#a5d8ff`, `#ffec99`, custom)
  - Stroke width (3 tiers), Stroke style (solid / dashed / dotted), Sloppiness (3 tiers), Edges (sharp / round), Opacity (`0–100` slider), and Layering (`Send to back`, `Send backward`, `Bring forward`, `Bring to front`).

---

## 4. State Management & Local Persistence (Observed in Bundle)

- **UI & App State:** Uses **Jotai** (atomic state) and **Zustand** (store state) inside the bundle.
- **LocalStorage Keys:**
  - `excalidraw` / `excalidraw-state` — serialized scene elements and `appState` (zoom, scroll, theme, tool)
  - `excalidraw-theme` — `"light" | "dark" | "system"`
  - `excalidraw-collab` — collaboration username/settings
  - `version-dataState`, `version-files` — local versioning timestamps for cross-tab/persistence sync
- **IndexedDB (`files-store`):**
  - Binary image/media assets embedded in a drawing are stored in IndexedDB (`files-store`) rather than `localStorage` to avoid the 5 MB `localStorage` quota.

---

## 5. End-to-End Encrypted (E2EE) Real-Time Collaboration

Static analysis of `assets/index-CHubrGAp.js` recovered the exact E2EE and Socket.IO collaboration design:

- **Zero-Knowledge Key Exchange:**
  - Encryption keys are generated client-side using Web Crypto API:
    `window.crypto.subtle.generateKey({ name: "AES-GCM", length: ... }, ...)` and exported as a JWK (`kty: "oct"`, `alg: "A128GCM"`).
  - The key `.k` is placed in the **URL fragment** (`#room=<roomId>,<key>`). Because URL fragments are never sent in HTTP requests, the server cannot read the encryption key.
- **Compression + Encryption Envelope:**
  - Payloads are compressed with **Pako** (`zlib`/`deflate`) and encrypted with **AES-GCM** using a random IV:
    - Metadata observed: `{ version: 2, compression: "pako@1", encryption: "AES-GCM" }`
    - Output: `{ encryptedBuffer, iv }`
- **WebSocket Relay (`https://oss-collab.excalidraw.com`):**
  - Socket.IO events observed in bundle:
    - `"init-room"`, `"first-in-room"`, `"new-user"`, `"room-user-change"`
    - `"client-broadcast"` (outbound encrypted scene/cursor updates)
    - `"server-broadcast"` (reliable scene element sync)
    - `"server-volatile-broadcast"` (ephemeral cursor/pointer updates that can be dropped under load)
- **Scene & Room Persistence:**
  - Encrypted room snapshots & shared links are persisted via:
    - `https://excalidraw-room-persistence.firebaseio.com` (Firebase RTDB)
    - `https://firebasestorage.googleapis.com/v0/b/` (encrypted binary files)
    - `https://json.excalidraw.com/api/v2/post/` (shareable read-only/forkable links)

---

## 6. Integrations, AI & Telemetry

- **Community Libraries:** `https://libraries.excalidraw.com` and Cloud Function `https://us-central1-excalidraw-room-persistence.cloudfunctions.net/libraries`
- **AI Features (`oss-ai.excalidraw.com`):**
  - Text-to-diagram streaming: `https://oss-ai.excalidraw.com/v1/ai/text-to-diagram/chat-streaming`
  - Diagram-to-code streaming: `https://oss-ai.excalidraw.com/v1/ai/diagram-to-code/generate-streaming`
  - Mermaid diagram parsing (`mermaid` + `CodeMirrorEditor`)
- **Telemetry:**
  - **Simple Analytics** (`scripts.simpleanalyticscdn.com/latest.js` -> `queue.simpleanalyticscdn.com/simple.gif`) for privacy-preserving pageview counts.
  - **Sentry** (`sentry.io/api/5179260/envelope/`) for client-side crash/error reporting.

---

## 7. Limitations & Unknowns (REA Evidence Boundaries)

- **Static-only observations for collaboration/AI:** We did not join an active collaboration room or invoke AI generation during the Chromium replay; therefore, live WebSocket frame timing, conflict-resolution (CRDT/version-nonce) edge cases, and AI response schemas are inferred from static bundle strings rather than runtime network payloads.
- **Minified bundle:** `assets/index-CHubrGAp.js` (1.93 MB) hit the REA member-mutation alias-state cap (`524288` states), so deep intra-procedural data-flow across the entire bundle is partial.
