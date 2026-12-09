# Changelog

All notable changes to **Design Workbench（造境工作台）** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.7.1] - 2026-12-09

### Fixed
- **Packaged Electron Startup Crash (`electron-builder` v25 Missing `call-bind-apply-helpers`)**: Bundled main-process pure-JS libraries (`exceljs`, `pptxgenjs`, `mammoth`) directly into `out/main/index.js` via `externalizeDepsPlugin({ exclude: ['exceljs', 'pptxgenjs', 'mammoth'] })` in `electron.vite.config.ts` and excluded unused `node_modules` from `app.asar` (`electron-builder.yml`), eliminating transitive dependency pruning failures and shrinking `app.asar` by >85%.

### Added
- **Automated Packaged-Bundle & ASAR Smoke Verification (`scripts/verify-packaged-app.mjs`)**: Wired `--bundle-only` zero-external-`require()` check into `npm run build` and full `app.asar` runtime boot + IPC + live Excel/PPTX export smoke verification into `npm run pack:mac` (`npm run verify:pack`).

## [0.7.0] - 2026-12-07

### Changed — 55% Lossless Codebase Compression & Velocity Hardening
- **54.4% Source Compression (`src/`: `60,767 L → 27,729 L`)**: Deleted 32 legacy one-off milestone scripts (`-12,314 L`), 5 unreachable dead `src/` modules, and dead exports; extracted shared presentation, CLI/image, UI helper, and `ModalShell` kits while preserving all **55 / 55 `ipcMain.handle`** channels (`out/main/index.js`: `674.58 kB → 552.46 kB`).
- **Empirically Pruned Agent-Facing Prose (`-93.6%` non-runtime docs)**: Conducted a pre-registered 3×3 isolated blinded ablation (`M(B)=97.0` vs `M(A)=96.0` & `M(C)=94.0–95.0`, `-5` median turns, `0/9` leakage). Deleted stale `docs/STEP2_SYNC_MEETING.md`, `docs/USER_GUIDE.md`, `.agent/rules/auto-open-video-output.md`, and mislocated `skills/apple-design-engineering/SKILL.md`; slimmed `README.md` (`21 KB → 2.6 KB`); retained minimal `AGENTS.md` (`1,248 B`) + validated `docs/DELIVERY_UI_BRIEF.md` (`1,028 B`).

### Added — Formal Invariants (25), Shrinking PBT (55 Suites) & Policy-as-Code (`L1–L9`)
- **25 Formal TLA+ Safety Invariants (`specs/DesignWorkbench_Model.tla`, `SM1`–`SM9`)**: Expanded from 11 to 25 formal safety invariants with exhaustive 8-machine BFS verification (`3,334` states, 0 violations).
- **Zero-Dependency Shrinking Property-Based Testing Engine (`scripts/lib/pbt.mjs`, `scripts/property-tests.mjs`)**: Converted all historical bug families into **41 shrinking property suites (`P01–P41`) + 14 formal invariant suites (`INV-12–25`)** (`7,860+` randomized trials & BFS states per seed).
- **Executable Policy-as-Code Linter (`scripts/repo-lint.mjs`, `npm run lint:repo`)**: Enforces 9 rule families (`L1–L9`) covering runtime skill frontmatter schema, dead Markdown paths & `AGENTS.md <= 1,300 B`, 4-skin CSS discipline, strict `withVerifiedProject(s, true)` IPC session verification (`L8`), and isomorphic `src/shared/security/rasterDataUrl.ts` usage (`L9`).
- **Isomorphic Raster Data URL Guard (`src/shared/security/rasterDataUrl.ts`)**: Shared zero-dependency 16-byte prefix decoder with pre-decode 20 MB cap, strict PNG/JPEG/WebP/GIF MIME allowlist, and magic-byte validation (`P41`).

### Fixed — 17 Implicit-Invariant Counterexamples (`CE-01`–`CE-17`)
- Eliminated duplicate `Escape` double-close in `DesignerSopModal` / `Studio3DModal` / `IntegratedWorkflowModal` (`TLA-12`); clamped negative Excel adjusted budgets (`MAX(0, ...)`) and propagated dynamic `Sheet1!B4` formulas across Sheets 1/2/5/6 (`TLA-13/14`); escaped embedded `[/DW_*]` receipt markers, strict `clampPct(null) -> 50`, and raster-only anti-SVG XSS across all 5 HTML builders (`TLA-15/16/17`); enforced session-bound export IPC (`TLA-18`); closed DXF 35–260 mm T-junction dead zone and quantized compiler seam symmetry (`TLA-19/20`); hardened SSRF against DNS rebinding, IPv6 Teredo `2001::/32`, ISATAP `5efe`, multi-dot `localhost..`, and remote SVG (`TLA-21`); locked `useAuthStore` session liveness/monotonic quota and `useWorkbenchStore` stage-freeze & per-project isolation (`TLA-22/23/24/25`).

## [0.6.0] - 2026-12-04

### Added
- **v0.6.0 Studio Toolkit — Daily Signing, White-Label Branding & Delivery Efficiency Suite**:
  - **White-Label Studio Brand Profile (`StudioBrandProfile`)**: Configure studio name, tagline, lead designer, contact phone, WeChat ID, studio logo, WeChat QR code, and default theme (`obsidian` / `ivory`) once in Settings and automatically inject your studio identity into every client deliverable (5-part PPTX, 6-sheet Excel, 720° VR Panorama, A4 SOP Manual, Mobile Questionnaire, and Client Review Pack).
  - **1080P CMF Material Moodboard Studio (`MoodboardModal`)**: Visual layout composer combining color palette swatches, architectural CMF textures, fixture/furniture inspirations, lighting specs, and studio branding into crisp 1920×1080 PNG presentation boards saved directly into workspace assets, with 1-click quick launch from Stage 2 of the SOP Workbench.
  - **Mobile Client Interactive Questionnaire & `[DW_INTAKE_V1]` Lossless Receipt (`clientQuestionnaireBuilder.ts`)**: Generate zero-CDN, XSS-safe, mobile-first HTML questionnaires branded with studio logo & QR code for WeChat sharing; clients tap style/color/redline/equipment pills and copy a `[DW_INTAKE_V1]...[/DW_INTAKE_V1]` receipt that pastes into SOP Stage 1 for 100% lossless parsing into `DesignBriefIR`.
  - **Mobile Client Render Review & Pin-Annotation Loop (`clientReviewPackBuilder.ts`)**: Export zero-CDN, XSS-safe mobile review packs where homeowners approve/request revisions and drop `(xPct, yPct)` pin annotations directly on renders, returning a `[DW_REVIEW_V1]...[/DW_REVIEW_V1]` receipt parsed safely with finite coordinate clamping (`0..100`) back into the workspace.
  - **Stage 1 Site Survey Photo & Beam/Pipe Pinboard (`DesignerSopModal.tsx`)**: Drop numbered site survey pins (`S1`, `S2`, ...) directly onto uploaded or project floorplans with category (`强弱电箱` / `给排水立管` / `梁底/顶面标高` / `承重墙/柱` / `空调/新风孔位` / `门窗洞口尺寸`), net/beam heights (`< 2400mm` low-beam warning badges), compressed field photos (`≤ 480px`), 1-click sync of lowest beam clearance & MEP constraints into `DesignBriefIR`, and Section `1.5` inclusion in the printable A4 SOP Manual — strictly respecting Stage 1 frozen read-only locks.
  - **Stage 2 Interactive Budget Trade-Off Simulator (`DesignerSopModal.tsx`)**: Dynamic 12-item residential cost-saving lever pool (`buildDefaultBudgetTradeoffs`) scaled by area and brief, live telemetry comparing baseline vs adjusted cost against the homeowner's target budget redline, category filtering, custom trade-off/upgrade items, and automatic propagation into **6-Sheet Excel Sheet 1 (with live `SUM` adjustment formulas)** and **5-Part Proposal PPTX trade-off slides** — strictly respecting Stage 2 frozen read-only locks.
  - **Stage 3 Whole-House Brief-Driven Multi-Room Batch Render Matrix (`DesignerSopModal.tsx`)**: Automatically builds an 8–9 room tailored shot matrix (`buildBatchRoomMatrixFromBrief`) locked to homeowner redlines (closed kitchen, no bedroom TV, mirror light strip, etc.) and Style Bible, with editable per-room prompts, single-room dispatch, cancelable monotonic queue control, and 1-click structured batch dispatch to the Code Agent.
- **QA Regression Expansion (12/12 Suites)**:
  - Added **Suite 12: `Studio Toolkit v0.6.0`** in `scripts/qa-regression.mjs`, deterministically verifying zero-CDN/XSS-escaped/compilable mobile questionnaires, lossless `[DW_INTAKE_V1]` intake roundtrips, client review packs (Magic Bytes `.txt` rejection + `[DW_REVIEW_V1]` coordinate clamping), 12-item budget trade-offs, 9-room brief-driven matrices, and white-label brand + trade-off + site-survey propagation across PPTX, Excel (`ExcelJS` live `SUM` formulas), 720° VR Panorama, and A4 SOP Report.

## [0.5.0] - 2026-12-03

### Added
- **Formal TLA+ Specification (`specs/DesignWorkbench_Model.tla`)**:
  - Authored a formal TLA+ state-machine specification modeling all 5 critical concurrent subsystems (Walkthrough IPC Bus, Local Inpaint Studio, Studio3D / Global Modal Stack, Designer SOP Stage Gates, and Concurrent Code Agent + Workspace Asset Import) with 11 explicit Safety Invariants (`Inv_TLA01_*` .. `Inv_TLA11_*`) and unified `SafetyInvariant`.
- **QA Regression Expansion (11/11 Suites)**:
  - Added **Suite 11: `TLA+ Formal State-Machine Verification & Live Concurrency Proofs`** in `scripts/qa-regression.mjs`, running an exhaustive BFS state-space explorer across all 5 state machines (`5,083` distinct reachable states, **0 violations across all 11 invariants**) alongside live `WorkspaceManager` runtime concurrency & monotonicity proofs for `TLA-01` and `TLA-02`.

### Fixed (11 TLA+-Proven Concurrency & State-Machine Fixes)
- **`TLA-01` — Linearizable Monotonic `WorkspaceManager.saveScene` Upsert (`src/main/workspace.ts`)**: Replaced the rigid throw on existing `sceneId` (which crashed 2nd Studio3D dual-view or Blender exports) with monotonic linearizable upsert semantics inside `withSession()`: identical payloads at latest revision return idempotently with zero duplicate disk write, modified payloads at latest revision auto-bump cleanly to `latest + 1`, higher revisions persist directly, and stale lower revisions (`rev < latest`) are rejected while preserving `saveParametricScene` bitmap collision guards.
- **`TLA-02` — Atomic Sample Villa Bootstrap (`src/main/workspace.ts`, `src/main/index.ts`)**: Added `WorkspaceManager.importFilesIfMissingByName()` running deduplication check, file copy, and index persistence atomically inside one `withSession()` (`enqueue()`) critical section and refactored `workspace:loadSampleVillaProject` to stage into isolated temp folders, eliminating TOCTOU duplicate assets under concurrent clicks.
- **`TLA-03` & `TLA-04` — Walkthrough IPC Correlation & Terminal Monotonicity (`src/shared/video/walkthroughTypes.ts`, `src/main/index.ts`, `WalkthroughStudioModal.tsx`)**: Added `clientRunId` request correlation and main-process IPC enrichment (`projectId`, `sessionId`, `clientRunId`) on every `workspace:walkthroughProgress` event, rejecting cross-project / cross-session / stale-run progress events and preventing late non-terminal events from regressing `'succeeded'` / `'failed'` segments.
- **`TLA-05` — Inpaint Studio Epoch Guard (`InpaintMaskModal.tsx`)**: Enforced monotonic request epochs across modal close/reopen and source image switches so late async inpaint responses from superseded epochs cannot mutate active revisions or clobber busy indicators.
- **`TLA-06` — Studio3D Export / Floor-Switch Mutual Exclusion (`Studio3DModal.tsx`)**: Enforced mutex locking between floor switches/duplications and in-flight 3D/Blender/dual-view exports so exported scene geometry and floor state never diverge.
- **`TLA-07` — Studio3D Cloud-Texture Floor/Epoch Binding (`Studio3DModal.tsx`)**: Bound async ambientCG / Poly Haven PBR texture loads to captured floor ID and floor epoch so late texture fetches never land on a newly switched floor.
- **`TLA-08` — Topmost-Only Escape Modal Dismissal (`App.tsx`, `Studio3DModal.tsx`, modals)**: Guaranteed pressing `Escape` dismisses strictly the single topmost modal/lightbox/drawer in z-index order without leaking dismissal to underlying modals.
- **`TLA-09` & `TLA-10` — Designer SOP Stage-Gate Monotonicity & Frozen Concept Immutability (`DesignerSopModal.tsx`, `useWorkbenchStore.ts`)**: Enforced strict predecessor sign-off gates before advancing SOP stages and locked the Stage 2 frozen A/B/C concept option against silent mutation unless explicitly unlocked.
- **`TLA-11` — Concurrent Code Agent `activeTask` Soundness (`useWorkbenchStore.ts`)**: Guarded `activeTaskId`, running status, and progress display against out-of-order completion/cancellation from superseded background agent tasks.

## [0.4.0] - 2026-12-03

### Added
- **Full-Cycle Interior Designer SOP Workbench (4 Stages + Gate Confirmations)**:
  - Added per-project persisted `ProjectSopState` (`wb-sop-state-${projectId}`) with 4 gated stages (`需求定向` → `概念提案` → `方案深化` → `工程落地`), Sidebar quick-launch status card, and `<DesignerSopModal />` integrated into the global `Escape` z-index chain.
  - Added deterministic homeowner questionnaire parser (`intakeParser.ts`) with offline `.docx` text extraction (`mammoth`, BSD-2-Clause), automatically compiling 9-dimension Design Brief IR, style/color/lighting specs, mandatory redlines, must-haves, dedicated MEP equipment lists, missing-risk follow-up scripts, 3 differentiated concept options (`A/B/C`), and entry-sequence homeowner dialogue scripts.
  - Added **Global Redline Injection** (`buildGlobalBriefPromptGuard`): when enabled, automatically enforces homeowner redlines in both **Code Mode Agent** prompts and **Multi-Zone / Single-Zone Local Inpaint** (`InpaintMaskModal`) with a live redline-lock badge.
  - Added **CAD Drawing AI Colorization** (`colorizeCadDrawing`) supporting colored floorplan, colored MEP, and colored elevation workflows with adjustable line preservation.
- **Commercial 5-Part Proposal PPTX, 6-Sheet Cross-Audited Excel & A4 SOP Manual**:
  - Upgraded `pptxDeckBuilder.ts` & `DeliveryExportModal` with **Five-Part Commercial Concept Proposal** mode (`five-part-proposal`) alongside the classic `gallery` mode, rendering client brief/redlines, A/B/C comparison matrices, CMF & renders, and budget milestones.
  - Upgraded `excelQuoteBuilder.ts` from 4 to **6 cross-audited formula worksheets** (`三档造价总览`, `核心主材估算明细`, `12区家具BOM清单`, `全屋水电点位表`, `主材采购与交期表`, `五金单列防替换表`) with loss-factor formulas (`ROUND`), dedicated homeowner MEP rows from `DesignBriefIR`, and bottom cross-sheet audit checks (`Sheet 1 / Sheet 5 / Sheet 6`).
  - Added standalone zero-CDN, XSS-escaped **A4 Print-Ready SOP Delivery Manual** (`sopReportBuilder.ts`) combining the 9-dimension Design Brief, A/B/C sign-off, 9-item 3-level drawing review checklist, change-order ledger (`CO-01+`, with automatic retrospective alert at `≥ 3` orders), 4-party kickoff points, 6 concealed acceptance standards, and 6-item pre-delivery checklist.
- **Walkthrough Situational Dialogue & Digital Human Authorization Gate**:
  - Added a collapsible SOP compliance bar in `WalkthroughStudioModal` enforcing mandatory written homeowner portrait/voice authorization before digital human entry, plus 1-click generation and clipboard copy of the entry-sequence dialogue script.
- **QA Regression Expansion (10/10 Suites)**:
  - Updated Suite 3 for 6-sheet Excel verification (including Sheet 5/6 & cross-sheet audit formulas) and added **Suite 10** validating `intakeParser`, 3-option concept generation, 5-part commercial PPTX XML content, 6-sheet brief-enriched Excel, and A4 SOP report XSS escaping & `≥ 3` change-order retrospective alerts.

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
