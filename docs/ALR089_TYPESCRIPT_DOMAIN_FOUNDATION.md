# ALR-089 TypeScript domain foundation

ALR-089 adds an isolated, read-only TypeScript layer. The existing Viewer entry points, catalog producers, renderer paths, preferences, and runtime behavior are unchanged.

## Files and commands

- `src/domain/contracts.ts` defines branded `ShipId`/`SkinId`, composite `SkinRef`, immutable `Ship`, `Skin`, `ResourceVariant`, `SourceSkinIdentity`, and `Provenance` contracts. `CatalogValidationError` exposes path-specific diagnostics.
- `src/domain/legacy-catalogs.ts` exports pure adapters for the existing static skin, Dock, and Spine catalog formats. Static input maps to `Ship[]`, Dock and Spine rows map to `Skin[]` with resource variants. Known fields are mapped, unknown fields are ignored, and the input is not modified.
- `src/domain/index.ts` is the module export surface.
- `tsconfig.domain.json` compiles only these modules to ignored `dist/domain/` CommonJS files. Generated code is development/test output and is not loaded by Viewer runtime.
- `tests/domain-catalogs.test.cjs` contains required synthetic tests for identity, immutable results, partial/missing resources, multiple source skin IDs, shared prefabs, malformed inputs, and unknown fields.
- `tests/domain-catalogs.local.test.cjs` is an optional compatibility check for ignored local catalogs. It skips clearly when those files are unavailable and verifies that the files remain unchanged.
- `tools/test-domain-clean-checkout.cjs` copies only tracked domain inputs and synthetic tests to a temporary directory without `assets/`, then runs the default domain command there.

Run `npm ci`, `npm run build:domain`, and `npm run test:domain` from the repository root. The required test command builds the TypeScript modules and runs only self-contained synthetic tests. Run `npm run test:domain:clean` to copy `package.json`, `package-lock.json`, source, and synthetic tests into a temporary directory, install dependencies there with `npm ci`, confirm that `assets/` is absent and the temporary local TypeScript compiler exists, then run `npm run test:domain` there. It removes the temporary directory on success or failure and returns a failing exit code if install/build/tests fail. Run `npm run test:domain:local` separately when the ignored local catalogs are available. Existing Viewer launch commands do not use npm or TypeScript.

## Legacy mapping notes

The static catalog supplies ship and skin IDs plus optional painting, animation prefab, image, Dock portrait, and voice data. Availability remains `unknown` when the old row does not state it. Painting, animation prefab, voice cue/key and audio path remain separate resource source identifiers. The Dock catalog supplies `(shipId, skinId)`, display name, and local folder as an unknown-availability package resource, preserving optional prefab/mode identifiers. The Spine catalog groups packages by model prefab and supplies `jpSkins` mappings. A mapping's source prefab and its containing model prefab are retained independently because existing rows include both matching and differing values. A skin identity can therefore have multiple Spine resource mappings.

`Skin.sourceIdentities` supports multiple source skin IDs for presentation-level mappings such as DualForm. Existing static rows do not contain these IDs, so adapters only populate them when an input row explicitly provides `sourceSkinIds`. This layer does not infer DualForm pairs or change presentation behavior.

The adapters validate structure and required identity fields. They do not verify local asset file existence, media integrity, or renderer readiness. Those checks remain with existing catalog producers/runtime until a separately scoped integration task.

## Next integration boundary

The current `tsconfig.domain.json` emits Node16/CommonJS modules for isolated Node tests. It is not a browser bundle and is not imported by `js/main.js`.

For a future browser integration, add a separate TypeScript configuration with `target: ES2022`, `module: ES2022`, `moduleResolution: Bundler`, and an output directory for browser ESM. Keep the domain package dependency-free, build it before packaging, and have a deliberate integration PR connect its generated ESM entry through the existing local launcher/static-file path. The integration should first add selector parity tests, then wire a small consumer. Do not load TypeScript source in the browser, add a network dependency, or change the existing entry point as part of this foundation.

`immutable()` is scoped to acyclic JSON-compatible trees made from primitives, arrays, and plain objects. It recursively freezes such values. Callers must not pass cyclic graphs or class instances, Maps, Sets, Dates, or other mutable built-ins.
