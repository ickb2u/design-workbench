# Design Workbench — Agent Guide

## Commands
- `npm run test:all` — `typecheck` + `lint:repo` + QA (`scripts/qa-regression.mjs`) + PBT (`scripts/property-tests.mjs`)
- `npm run lint:repo` — policy linter (`scripts/repo-lint.mjs`; `--strict-docs` checks legacy docs)
- `npm run build` — Electron-Vite production build

## Engineering Guardrails
1. **Session-bound async writes**: After any `await`, re-check `projectSession.projectId`/`sessionId` before mutating store state; guard main-process file/export IPC with `withVerifiedProject` (`src/main/index.ts`).
2. **Single Escape stack**: Add modal Escape closes only in `src/renderer/src/App.tsx` by visual `z-index`; only internal sub-states use `capture: true` + `stopImmediatePropagation()`.
3. **4-skin & XSS parity**: Use tokens from `src/renderer/src/index.css` (verify `ivory-studio` contrast); build HTML via escaped text/DOM APIs, never `.innerHTML`.
4. **Honest Mock vs Live**: Mark simulated runs clearly; never embed/log API keys (`0600` env files only).
5. **Geometry lock**: Preserve mm scale, closed walls, typology gate (`flat`/`duplex`/`villa`), and `scene@revision`.
6. **Rules as code**: Put enforceable checks in `scripts/repo-lint.mjs` or tests; keep `skills/` strictly for runtime domain skills.
