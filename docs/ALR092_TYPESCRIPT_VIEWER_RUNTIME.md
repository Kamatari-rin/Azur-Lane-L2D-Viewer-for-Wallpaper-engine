# ALR-092 modular TypeScript Viewer runtime

## Runtime entry and build

`index.html` keeps the existing classic vendor/catalog script order and loads `js/viewer-runtime.js`. That file is a locally bundled browser IIFE built from TypeScript with `npm run build:viewer`. The bundle uses no runtime module fetches or hosted dependencies, so direct `file://` loading and the loopback launcher use the same entrypoint. `npm run build` also compiles the existing domain Node build.

The previous `js/main.js` was removed only after the new bundle passed the migrated full Node regression suite and direct/loopback browser startup checks. Browser globals used by existing HTML integrations remain available through `window.viewerInstance`, `window.app`, `window.selectBG`, `window.reloadAnimation`, and `window.Viewer`.

## Module boundaries

- `src/viewer/bootstrap.ts` owns runtime startup and compatibility globals.
- `viewer.ts` owns shared Viewer state, PIXI initialization, settings UI wiring, and composes focused method modules.
- `domain-repository.ts` adapts local Static, Dock, and Spine JSON through ALR-089 adapters, builds the ALR-090 immutable repository, records explicit confirmed DualForm aliases, and projects resource variants to the existing UI shape.
- `catalog.ts` owns Dock catalog ingestion, Dock cards, portrait resolution, skin rail, and the legacy display projection backed by repository lookups.
- `modes.ts` owns Static, Cubism, Spine and DualForm selection and async mode transitions.
- `animation.ts` owns model loading, motions, state rules, subtitles, and character/background interaction flow.
- `audio.ts` owns playback and voice source routing. `selector.ts` owns the legacy selector and voice/animation grids.
- `qa.ts` owns QA navigation, keyboard guards, references, reports, and exports.
- `interaction.ts` owns hitbox and canvas pointer interaction.
- `foundation.ts` contains shared render compatibility and math helpers.

The repository is authoritative for composite Ship/Skin identity, merged resource variants, source IDs, and presentation alias resolution. Existing local JSON remains the ingestion source. Display-only fields that the current schema does not represent, such as voice transcript text, continue to be carried from their source rows at the projection boundary. Installed package availability remains a runtime/local-filesystem concern because ALR-090 deliberately preserves adapter-reported availability.

## Verification

- `npm run build` — domain and browser bundle build.
- `npm run test:viewer` — full Node regression suite against the built browser bundle.
- `npm run test:domain:clean` — no-assets domain test.
- `npm run test:domain:local` — adapters/repository against the local ignored catalogs.
- `py -m unittest discover -s tests` — launcher and import pipeline regression suite.
- `npm run smoke:viewer` — Edge direct-file startup, local repository, Dock, compatibility globals, DualForm source identity, Static mode, and QA navigation. Pass an HTTP URL as the script argument for loopback checking.

The regression suite now has 97 Node tests. The added repository cases cover static-only and dynamic-only skins, Dock ordering from repository identities, composite IDs, DualForm source aliases, retained conflicting resources, and diagnostics. Browser smoke also checks legacy preference persistence, voice volume state, selected-character storage, and two consecutive model loads to exercise generation-based stale-load cancellation. Existing migrated tests cover Cubism/Spine/DualForm transitions, Static fallback, Golden Hind, voice routing, QA hotkeys, and localStorage compatibility.

The viewer configuration now runs `strict` semantic checking with `noCheck` disabled. The finite legacy exception list is limited to the DOM/renderer adapter files `animation.ts`, `audio.ts`, `catalog.ts`, `foundation.ts`, `interaction.ts`, `modes.ts`, `qa.ts`, `selector.ts`, and `viewer.ts`, each marked with a local `@ts-nocheck` while their boundary contracts are migrated. `runtime-types.ts` and `domain-repository.ts` are checked strictly and type the repository state, Skin projection, Dock rows, voice lines, and resource contracts. The compiler gate is `npx tsc --noEmit -p tsconfig.viewer.json`. The local catalog snapshot currently yields non-blocking repository diagnostics for metadata/resource conflicts, which are preserved by ALR-090 and do not discard source claims.

Wallpaper Engine's host was unavailable for this task. Direct `file://` Edge startup is the local-file smoke check, not a Wallpaper Engine host verification. Loopback and direct-file smoke reported only expected optional missing-media 404s and no page errors. Live Cubism/Spine model rendering, voice playback, and visual parity require a manual host smoke with the local packages.
