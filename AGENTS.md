# Project: Villa Pinar — 3D Scrollytelling & WebXR Tour

## Tech Stack
- **3D & WebXR:** Three.js `0.187.0` (ES Modules via jsDelivr importmap in `index.html`), `OrbitControls`, `VRButton`, `RoomEnvironment`, `EffectComposer` (`GTAOPass`, `UnrealBloomPass`, `OutputPass`), custom GLSL shaders (sky dome & pool water).
- **Motion & UI:** GSAP `3.15.1` (`ScrollTrigger`, `ScrollToPlugin`), vanilla HTML5/CSS3 (zero bundler, static-hostable).
- **QA:** Node.js + `playwright-core` (`verify-villa.mjs`).

## Commands
- **Dev server (HTTP):** `npm start` (`python -m http.server 8123`)
- **VR LAN server (HTTPS):** `npx http-server -S -C localhost+1.pem -K localhost+1-key.pem -p 8443 -a 0.0.0.0`
- **Verify (Playwright + screenshots):** `npm test` (`node verify-villa.mjs`)

## Project Map
- `index.html` — Entrypoint, WebXR meta tags, CDN importmap, persistent `#environment-floating-dock` (with `#vr-button-slot`), tour HUD, and 2D minimap canvas.
- `css/styles.css` — Liquid-glass overlays, chapter cards, responsive `<= 900px` mobile/tablet layout, and `.vr-dock-btn` styling.
- `js/worldData.js` — `WORLD_CONFIG` (`1 unit = 1 meter`), 10 `SCROLL_CHAPTERS`, 12 `ROOMS`, 3 `MATERIAL_PALETTES`, and 4 `LIGHTING_PRESETS`.
- `js/materials.js` — Procedural canvas PBR maps (`map`, `normalMap`, `roughnessMap`), palette texture cache, and GLSL shaders (`createSkyDomeMaterial`, `createPoolWaterMaterial`).
- `js/villaBuilder.js` — `buildVillaPinar(scene, materials)` returning `interactiveDoors`, `colliders`, `aoExcludeMeshes`, `practicalLights`, `poolLights`, and `setDollhouseLevel`.
- `js/main.js` — Scene/post-processing setup, piecewise camera splines (`SEGMENT_VIA_POINTS`), ScrollTrigger, 1st-person walk, dollhouse, minimap, and WebXR (`cameraRig`, `handleVRTraversal`, `renderer.setAnimationLoop`).
- `fotos-casa/` — Original reference renders, floor plan, and walkthrough video.

## Code Conventions & Patterns
- **Scale & Coordinates:** `1 unit = 1 meter`, origin `(0, 0, 0)` at Living/Kitchen/Corridor threshold (`-Z` North/Pool, `+Z` South/Garage, `-X` West, `+X` East).
- **Render Loop:** Always use `renderer.setAnimationLoop(animate)`. Render directly (`renderer.render(scene, camera)`) when `renderer.xr.isPresenting`; use `composer.render()` otherwise.
- **VR Locomotion:** Move `cameraRig` (never `camera` directly inside XR) and pass candidates through `checkAndResolveCollisions()`.
- **GTAO Transparency:** Push glass/water/curtain meshes to `aoExcludeMeshes` so `GTAOPass._renderOverride` hides them during AO depth pass.
- **Responsive Cards & HUD:** Keep `.dock-pill-btn` single-line (`white-space: nowrap`) and verify desktop (`1440×900`), tablet (`768×1024`), and mobile (`390×844`) via `npm test`.

## Boundaries
- Never commit `node_modules/`, `*.pem`, `*.key`, or `qa-screenshots/` (enforced in `.gitignore`).
- Keep all libraries/loaders 100% open-source and CDN/static-compatible.
- Read only targeted line ranges (`StartLine`/`EndLine`) of `js/villaBuilder.js` or `js/main.js` instead of loading entire files into context.
- Always run `npm test` after modifying 3D scene, shaders, camera splines, or CSS layout.
