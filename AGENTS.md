# Design Workbench — Agent Guide

## Commands
- `npm run test:all` — typecheck + `lint:repo` + QA (`scripts/qa-regression.mjs`) + PBT (`scripts/property-tests.mjs`)
- `npm run lint:repo` — policy linter (`scripts/repo-lint.mjs`)
- `npm run build` — Electron-Vite build

## Guardrails
1. **Session-bound async**: After any `await`, re-check `projectSession.projectId`/`sessionId` before mutating state; new `workspace:` IPC handlers in `src/main/index.ts` require `withVerifiedProject(s, true, ...)`.
2. **Single Escape stack**: Register modal Escape closes only in `src/renderer/src/App.tsx` by visual `z-index`; only internal sub-states use `capture: true` + `stopImmediatePropagation()`.
3. **4-skin & XSS**: Use tokens from `src/renderer/src/index.css` (verify `ivory-studio` contrast); never use `.innerHTML`; validate Data URLs via `src/shared/security/rasterDataUrl.ts`.
4. **Honest Mock vs Live**: Mark simulated runs clearly; never embed/log API keys (`0600` env files only).
5. **Geometry lock**: Preserve mm scale, closed walls, typology gate (`flat`/`duplex`/`villa`), and `scene@revision`.
6. **Rules as code**: Put enforceable checks in `scripts/repo-lint.mjs` or tests; see `docs/DELIVERY_UI_BRIEF.md` for delivery/UI intent.
