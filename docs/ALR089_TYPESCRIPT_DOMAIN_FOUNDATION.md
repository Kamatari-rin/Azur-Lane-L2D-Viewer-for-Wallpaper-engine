# ALR-089 TypeScript domain foundation

ALR-089 adds an isolated, read-only TypeScript layer. The existing Viewer entry points, catalog producers, renderer paths, preferences, and runtime behavior are unchanged.

## Files and commands

- `src/domain/contracts.ts` defines branded `ShipId`/`SkinId`, composite `SkinRef`, immutable `Ship`, `Skin`, `ResourceVariant`, `SourceSkinIdentity`, and `Provenance` contracts. `CatalogValidationError` exposes path-specific diagnostics.
- `src/domain/legacy-catalogs.ts` exports pure adapters for the existing static skin, Dock, and Spine catalog formats. Static input maps to `Ship[]`, Dock and Spine rows map to `Skin[]` with resource variants. Known fields are mapped, unknown fields are ignored, and the input is not modified.
- `src/domain/index.ts` is the module export surface.
- `tsconfig.domain.json` compiles only these modules to ignored `dist/domain/` CommonJS files. Generated code is development/test output and is not loaded by Viewer runtime.
- `tests/domain-catalogs.test.cjs` exercises identity, immutable results, partial/missing resources, multiple source skin IDs, shared prefabs, malformed inputs, unknown fields, and read-only compatibility against local catalogs.

Run `npm ci`, `npm run build:domain`, and `npm run test:domain` from the repository root. The focused test script builds the TypeScript modules and runs their Node tests. Existing viewer launch commands do not use npm or TypeScript.

## Legacy mapping notes

The static catalog supplies ship and skin IDs plus optional painting, animation prefab, image, Dock portrait, and voice data. Availability remains `unknown` when the old row does not state it. Painting, animation prefab, voice cue/key and audio path remain separate resource source identifiers. The Dock catalog supplies `(shipId, skinId)`, display name, and local folder as an unknown-availability package resource, preserving optional prefab/mode identifiers. The Spine catalog groups packages by model prefab and supplies `jpSkins` mappings. A mapping's source prefab and its containing model prefab are retained independently because existing rows include both matching and differing values. A skin identity can therefore have multiple Spine resource mappings.

`Skin.sourceIdentities` supports multiple source skin IDs for presentation-level mappings such as DualForm. Existing static rows do not contain these IDs, so adapters only populate them when an input row explicitly provides `sourceSkinIds`. This layer does not infer DualForm pairs or change presentation behavior.

The adapters validate structure and required identity fields. They do not verify local asset file existence, media integrity, or renderer readiness. Those checks remain with existing catalog producers/runtime until a separately scoped integration task.

## Next integration boundary

The compiled contracts and adapters are not imported by `js/main.js`. A later task can compare adapter output with current selectors using parity tests before any runtime integration is proposed.
