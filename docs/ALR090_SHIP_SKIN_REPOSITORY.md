# ALR-090 Ship/Skin repository

ALR-090 adds an isolated in-memory repository over ALR-089 adapter output. It accepts parsed records and has no filesystem, network, browser, or Viewer runtime dependency. `js/main.js`, UI, renderers, preferences, catalog contents, importers, and local assets are unchanged.

## API

```ts
const repository = createShipSkinRepository({
  staticShips,
  dockSkins,
  spineMappings,
  aliases: [{
    id: "presentation-example",
    canonical: { shipId, skinId },
    sourceRefs: [{ shipId, skinId: secondSourceSkinId }],
  }],
});

repository.getShip(shipId);
repository.getSkin({ shipId, skinId });
repository.listSkins(shipId);
repository.getResources({ shipId, skinId }, { type: "spine", capability: "animated" });
repository.resolvePresentation({ shipId, skinId });
repository.diagnostics;
```

All identity lookups use the composite `(shipId, skinId)`. Missing catalog inputs are valid empty inputs. `getShip` includes static ship rows and ship identities represented only in Dock/Spine rows. Unknown resource types remain queryable. Resource filters can select type, role, availability, capability, or one namespaced source identifier.

## Merge and ordering rules

1. Static, Dock, and Spine Skin rows with the same composite identity form one immutable Skin snapshot. The same `skinId` under different `shipId` values remains separate.
2. Metadata name precedence is Static, then Dock, then Spine. Empty and whitespace-only names count as absent and do not override a non-empty name. Conflicting non-empty names produce `metadata-conflict` and the preferred value is retained. If every available name is empty, the merged Skin omits its name.
3. Every resource variant is retained. Painting, animation prefab, Dock folder, voice cue, and Spine/model prefab remain namespaced source IDs. Provenance arrays from source rows are retained.
4. Resource results sort by a canonical serialization of every ResourceVariant field, including capabilities and full provenance. Provenance and capabilities are normalized into deterministic order. Identical resource mappings are retained and produce `duplicate-resource-mapping` diagnostics.
5. Conflicting IDs in the same resource type/role/source namespace produce `resource-claim-conflict`; no claim is discarded.
6. Ships and skins sort lexically by their string IDs. Diagnostics sort by path, code, and message. Input records are cloned before snapshot freezing, so ordinary mutable caller-owned records and nested arrays/objects remain unchanged and unfrozen. Reordering equivalent catalog, resource, alias-reference, or provenance entries yields the same serialized snapshot and diagnostics.

The repository does not resolve whether a resource is present on disk or renderable. It preserves availability reported by adapters and keeps `unknown` when legacy data cannot establish availability.

## Explicit presentation aliases

Alias mappings are a separate optional input. Each mapping requires an ID, an existing canonical SkinRef, and at least one existing source SkinRef. Canonical and source refs resolve to the same immutable `PresentationResolution`, while `getSkin` continues to return each underlying Skin record independently. The repository never infers aliases from names, prefab, or ID proximity.

An unresolved reference, malformed mapping, repeated presentation ID, or source identity claimed by multiple presentation IDs produces a diagnostic. Ambiguous aliases are omitted from resolution. Invalid alias records do not invalidate otherwise usable catalog data.

## Diagnostics and failure policy

Catalog shape validation remains the responsibility of ALR-089 adapters and throws `CatalogValidationError` for malformed catalog records. The repository accepts adapter records and reports merge/alias conditions as immutable diagnostics. Valid partial catalogs still produce usable snapshots. Conflicting metadata and duplicate resources are warnings represented in `diagnostics`, and source records/resources remain available.

## Verification and integration boundary

Run `npm ci`, `npm run test:domain`, `npm run test:domain:clean`, `npm run test:domain:local`, `node --test tests/*.test.cjs`, and `py -m unittest discover -s tests`. The clean command copies the repository module into a temporary no-assets checkout and installs dependencies there from the lockfile.

When local ignored catalogs are present, the optional compatibility check adapts 913 Static ship groups, 464 Dock rows, and 206 Spine model records from this workspace snapshot. These counts describe catalog input rows/models, not unique repository resources or a completeness claim.

The compiled output remains Node16/CommonJS for tests and is not browser-connected. A later integration task can compare repository selectors with the current Viewer projection using parity tests. No alias data is installed as a runtime authority in this task.
