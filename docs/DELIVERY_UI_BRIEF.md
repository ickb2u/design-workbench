# Delivery, Security & 4-Skin UI Brief

Empirically validated via blinded 3×3 ablation (`M(B)=97.0` vs `M(C)=94.0–95.0`, `-5` median turns, `100%` open rate). Retains only high-signal architectural intent not reducible to types alone:

- **Shared delivery contracts**: Reuse `src/main/presentation/sharedExportKit.ts` (`normalizeAreaM2`, `sanitizeRasterDataUrl`, `resolveBrandContext`) in main-process exporters and `src/shared/security/rasterDataUrl.ts` (`validateRasterImageDataUrl`) in shared/renderer code. Never re-implement ad-hoc `atob` or SVG blacklists.
- **IPC session strictness**: New `workspace:` IPC handlers in `src/main/index.ts` must require `session: ProjectSession` via `withVerifiedProject(s, true, ...)` (enforced by `repo-lint` `L8`).
- **4-skin modal ergonomics**: Use `ModalShell` + `var(--bg-*)` / `var(--text-*)` / `var(--border-*)` / `var(--accent-brass*)` tokens, verify `-700` light-mode contrast in `ivory-studio`, and clear stale async IPC state on `projectSession.sessionId` or input changes.
