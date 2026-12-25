# ALR-091 Viewer rollback baseline and ALR-092 handoff

## Verified baseline

- Viewer PR #48 (ALR-090) is merged to `main` at `71d3e848c23f552ac48cfa4bc9fc0cf75498ba3f`.
- The local pre-task branch was clean at `a0bb4d2`. Its tree matches the merge commit tree. `origin/main` was fetched and verified before creating the tag.
- The annotated tag `pre-alr092-viewer-rewrite` is published. The remote peeled tag resolves to `71d3e848c23f552ac48cfa4bc9fc0cf75498ba3f`.
- No repository `AGENTS.md`, `VISION.md`, `STATUS.md`, `ROADMAP.md`, `ARCHITECTURE.md`, or `WORKFLOW.md` was present at the baseline. Current source and `index.html` script order are the runtime authority.
- ALR-090 and ALR-089 leave `js/main.js` as the classic-script runtime entry. The TypeScript domain build is Node16/CommonJS and is not loaded by the Viewer.

## Runtime map

| Area | Current responsibility in `js/main.js` | Main dependencies and boundary |
| --- | --- | --- |
| Startup and render lifecycle | DOM-ready creates `window.viewerInstance`; initializes PIXI, core/controller, UI, and input handlers | `index.html`, PIXI, Cubism Core/Framework, `lib/nagami-engine/nagami-bundle.js`, `js/local-bridge.js` |
| Dock and skin projection | Builds local Dock cards, decorations, portraits, densities, merged installed Static/Cubism/Spine choices, defaults and skin rail | `js/dock-catalog.js`, generated `js/charData.js`, local generated catalogs and `assets/` |
| Model loading and mode transitions | Opens ship, selects skin, loads Cubism, Static fallback, Spine and confirmed DualForm; guards async transitions with generation/revision checks | Cubism libraries and local model packages, `js/spine-painting-adapter.js`, domain adapters/repository (currently not runtime-connected) |
| Animation and interaction | Motion/state selection, subtitle rendering, pointer focus, hitboxes, drag/resize/background position | Nagami controller, DOM controls, persisted view settings |
| Voices | Builds voice grids and routes Cubism, local JP, Napoli action audio, playback, volume and subtitles | `js/napoli-voice-map.js`, local cue/audio metadata and files, browser audio |
| QA | Dock-order ship/skin navigation, transient Spine activation, reference copying, report CRUD/export | Dock projection, DOM, `localStorage.manualQaReports` |
| Background and legacy selector | `selectBG`, classic character selector, favorites/filtering, reload animation | Generated `js/backgroundData.js`, assets, `localStorage` |

Script load order in `index.html` is PIXI, Cubism Core/Framework, generated character/background data, Dock catalog, local bridge, offline Nagami bundle, Napoli voice map, Spine adapter, then `js/main.js`. `run-local.bat` launches `run_local.py`, a local HTTP viewer/server path with Napoli package validation. Wallpaper Engine also loads `index.html` directly. Preserve both entry paths and classic global compatibility until the HTML is intentionally migrated.

## Preferences and preservation invariants

`localStorage` keys cover selected ship/background, favorites, voice volume, model scale/offset, background scale/position, oath/subtitles, Dock density, default and portrait skins, Spine and DualForm mode, QA enablement/reports, and skin-rail collapse. Browser and Wallpaper Engine storage is profile-local and was not accessible for export in this task. The local backup includes project files and assets, but cannot restore those storage values. Do not introduce key renames or migration loss in ALR-092.

Preserve composite `(shipId, skinId)` identity. Keep separate source skin identities and explicit DualForm presentation aliases. Preserve Static fallback for Dynamic base skins, the six confirmed Cubism/Spine DualForm mappings and Golden Hind behavior, Spine enablement persistence semantics, stale-load cancellation, voice source/routing precedence, QA navigation order and transient activation, asset-relative paths, offline operation and accessibility/keyboard guards. Keep ALR-089/090 domain semantics unchanged unless separately specified.

## ALR-092 module proposal

Use browser ESM TypeScript output built locally with a separate browser configuration. Do not load TS source in the WebView or add a network runtime dependency.

- `app/bootstrap.ts` wires dependencies and explicitly exposes needed legacy globals.
- `app/viewer-controller.ts` owns startup, current selection and generation-safe orchestration.
- `domain/` reuses the existing contracts, adapters and immutable repository.
- `catalog/` projects repository snapshots to Dock and per-ship display choices.
- `render/cubism.ts`, `render/static.ts`, `render/spine.ts`, and `render/dual-form.ts` own renderer adapters and transitions.
- `ui/dock.ts`, `ui/skin-rail.ts`, `ui/legacy-selector.ts`, and `ui/qa.ts` own DOM views and input.
- `audio/voice-routing.ts` and `audio/playback.ts` own cue resolution and playback.
- `preferences/storage.ts` centralizes current keys and backward-compatible reads/writes.
- `interaction/pointer-focus.ts`, `interaction/hitboxes.ts`, and `backgrounds/selection.ts` isolate remaining interaction behavior.

Keep module boundaries narrow and inject browser/runtime dependencies where pure tests can cover decisions. Convert incremental slices behind a browser build while the current script stays runnable until integration parity is established.

## Test and smoke matrix for ALR-092

| Layer | Existing coverage | Rewrite gate |
| --- | --- | --- |
| Domain contracts/adapters/repository | `tests/domain-catalogs.test.cjs`, optional local catalog compatibility test; `npm run test:domain` and clean-checkout command | Keep deterministic snapshots, diagnostics, alias and source-identity tests passing |
| Catalog and voice mappings | Dock catalog, Spine adapter/integration, JP action voice and Napoli voice map tests | Test multi-source projection, voice precedence and unavailable media fallbacks |
| Viewer runtime transitions | Existing automated checks are mostly targeted regression tests, not a full DOM/renderer parity suite | Add controlled fakes for Cubism/Spine/Static lifecycle, cancellation races, persistence and legacy global entrypoints |
| Browser/WebView | Prior ALR reports record manual Edge/Wallpaper Engine observations; baseline has no automated visual parity suite | Smoke direct `index.html` and `run-local.py`, then Wallpaper Engine; inspect Dock, Static/Cubism/Spine/DualForm, audio, preferences, QA and offline reload |
| Python launch/import pipeline | `tests/test_run_local.py` and Python import/setup suites | Run unchanged launcher tests and confirm the build output is available on both launch paths |

Visual parity and Wallpaper Engine host behavior remain unverified by automated tests. ALR-092 should record fresh manual smoke evidence rather than treating unit tests as proof of renderer parity.

## Rollback and local backup

For source rollback, fetch tags and check out `pre-alr092-viewer-rewrite`, or create a new branch from it. Never reset or clean a working tree with user changes. Restore local `assets/` and generated ignored catalogs only from the separately stored local backup. The backup destination and any asset inventory are private and intentionally excluded from this PR. Browser/Wallpaper Engine `localStorage` was not backed up.

| Category | Saved status | Restore scope and limits |
| --- | --- | --- |
| Tracked source and project configuration | Saved from the verified baseline in a local archive and extracted copy | Restores tracked files at the tagged commit. Does not restore later local edits or Git refs unless fetched from the remote. |
| Local `assets/` | Saved locally in full | 74,274 files and 85,161,989,588 bytes were present in both source and backup. Representative checksums matched and a representative file was restored into an isolated scratch location and rechecked. Local resources remain private. |
| Generated ignored catalogs | Saved locally | The generated character and background catalogs were copied separately and their SHA-256 values matched. They can be regenerated by the existing project tools if needed. |
| Project dependency configuration and pointers | Saved in tracked source/configuration | Package manifests, lockfile, launch scripts, and tracked local library/engine files are included. |
| Installed local dependencies and compiled output | Not saved | `node_modules/` and `dist/` are omitted. Reinstall dependencies from the lockfile and rebuild generated output before using workflows that need them. |
| Browser and Wallpaper Engine preferences | Not saved | Profile-local `localStorage` was not accessible for export. These values cannot be restored from this backup. |

The backup check confirms the copied asset count and byte total, matching generated-catalog checksums, matching representative asset checksums, and a successful isolated sample restore. It does not establish recovery of browser settings, installed dependencies, or uncommitted work. The backup destination and detailed local inventory remain private and are not recorded here. No local resources, credentials, or private inventories belong in this PR.
