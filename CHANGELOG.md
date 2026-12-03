# Changelog

All notable changes to **Design Workbench（造境工作台）** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-12-03

### Added
- **Multi-Zone Color-Coded Local Inpaint & Iterative Revision History Tree**:
  - Introduced 3-zone color-coded inpaint contract (`InpaintZoneId = 'A' | 'B' | 'C'`, `InpaintZoneInstruction`, `InpaintRegionRequest.zoneInstructions`) supporting simultaneous independent directives across **Red Zone A / Blue Zone B / Green Zone C** via exported `buildInpaintEditPrompt` with color-keyed spatial directives, mask/badge stripping, strict unmasked pixel locking, and 100% single-zone backwards compatibility.
  - Added iterative revision history tree (`v0 → v1 → v2`) for side-by-side version comparison and branching local refinement.
- **3D Studio Real PBR Architectural Surface Library & Multi-Floor Manager**:
  - Added 18 procedural high-resolution 512×512 PBR architectural materials plus live **ambientCG** / **Poly Haven** PBR texture application directly onto walls, floors, and furniture, natively integrated with `WebGLPathTracer` GPU Path Tracing.
  - Added **Multi-Floor Manager** (`1F / 2F / 3F / B1 / B2`) with level elevation tracking and one-click floorplan duplication.
- **QA Regression Expansion (9/9 Suites)**:
  - Expanded `scripts/qa-regression.mjs` with Suite 9 covering multi-zone (`A/B/C`) color-coded prompt composition, single-zone backwards compatibility, and empty/whitespace zone filtering.

## [0.2.0] - 2026-12-03

### Added
- **5 Flagship Open-Source Delivery, 3D, Inpaint & Video Engines**:
  - **Editable PowerPoint Proposal Builder (`pptxgenjs`)**: Native `.pptx` export with Obsidian & Ivory themes, automatic portrait/landscape aspect-ratio preservation, CMF style bible boards, and 3-tier budget slides.
  - **Formula-Driven 4-Sheet Excel Quotation & 12-Zone BOM/MEP Exporter (`exceljs`)**: Live `=SUM(...)`, `=IF($B$4>0,...)`, and cross-sheet `'三档造价总览'!$B$4` dynamic formulas across quotation overview, material schedule, 12-zone furniture BOM (with 600mm/400mm millwork depth audits), and MEP point schedules.
  - **Offline Single-File 720° VR Panorama Tour**: Zero-external-link WebGL equirectangular & curved-screen showroom with interactive floorplan radar hotspots, automatic non-WebGL 2D pan/zoom fallback, and mobile touch support.
  - **Zoom/Pan Brush & Magic-Wand Inpaint Studio**: Precision local redraw canvas with scroll-wheel zoom and pan, magic-wand selection, 48 CMF architectural materials, 28 lighting/fixture styles, style bible lock, and before/after split-curtain comparison lightbox.
  - **GPU Path-Tracing 3D Studio & Growth Walkthrough Video Engine**: Real-time `three-gpu-pathtracer` + `three-mesh-bvh` lighting preview, Google Flow (gflow) & Xiaoyunque Seedance first-last-frame homeowner walkthrough rendering, room-growth animations, live PIP minimap, and seamless looped showroom BGM.
- **Live CC0 Open Asset Center & Visual Inspiration Gallery**:
  - Real-time search across **ambientCG** and **Poly Haven** CC0 textures, 3D models, and HDRIs with automatic Chinese-to-English architectural query translation, LRU disk caching, and FFmpeg WebP→PNG fallback transcoding.
  - Built-in RAL architectural color catalog, 18 curated villa showcase cases, and custom team inspiration gallery persistence.
- **1-Click Sample Villa Bootstrap (`workspace:loadSampleVillaProject`)**:
  - Instant one-click import of 6 iconic bundled villa renders into the active project workspace with idempotent duplicate skipping so new users can explore all delivery, inpaint, and walkthrough workflows immediately.
- **Global Non-Blocking Toast Feedback**:
  - Unified non-blocking toast notifications for export completion, sample bootstrap, errors, and clipboard/workspace actions across all 4 skins.
- **Permanent QA Regression Test Suite & GitHub Actions CI**:
  - Added zero-network `scripts/qa-regression.mjs` wired to `npm test`, verifying 8 backend security, delivery, asset translation, BOM classification, and workspace contract suites.
  - Added `.github/workflows/ci.yml` running Node 22 `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci`, `npm run typecheck`, `npm run test`, and `npm run build` on `push` and `pull_request` to `main`.

### Security & Hardening (3-Round Multi-Agent QA Audit)
- Hardened remote image loading (`safeHttpsImageFetch.ts`) against 18+ SSRF vectors including IPv4/IPv6 loopback, RFC1918 private networks, IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`), cloud metadata (`169.254.169.254`), NAT64/6to4, cleartext `http://`, non-443 ports, credentialed URLs, and multi-hop redirects.
- Enforced strict Magic Bytes inspection (`detectImageMimeFromMagic`) across HTML presentation, PPTX, VR panorama, and inspiration gallery pipelines to reject non-image `.txt`/HTML payloads.
- Eliminated `.innerHTML` usage in exported VR panorama HTML and enforced full `<`, `>`, `&`, `\u2028`, `\u2029` escaping plus finite clamping for `NaN`/`Infinity` hotspot coordinates.
- Fixed area normalization (`0`/`NaN`/`Infinity`), zero-`"undefined"` footers in PPTX exports, temp-dir cleanup eliminating leaked `_bom_cache` directories in Excel exports, room-priority `classifyZone` accuracy in BOM/MEP generation, stateless Chinese query translation in `openAssetClient`, and reserved `nl_parametric_prompt` collision guards in `WorkspaceManager`.

## [0.1.0] - 2026-11-29

### Added
- Initial desktop release of **Design Workbench（造境工作台）** built with Electron, `electron-vite`, React 18, TypeScript, Tailwind CSS, and Zustand.
- Dual-engine workspace combining **Code Mode Agent** (skill routing, multi-view consistency QA, concurrent render wall) and **Infinite Node Canvas** (`@xyflow/react`, radial context menu, 7 spatial design nodes).
- 4-skin CSS token design system (`obsidian-brass`, `emerald-gallery`, `graphite-cyan`, `ivory-studio`).
- `FloorplanSceneIR` millimeter single-source-of-truth contract, DXF parser, natural-language 3D floorplan generator, 60 procedural furniture assets, offline **DraftSeal** national-standard CAD export, Blender headless export, Jianying draft export, and pluggable AI gateway.
