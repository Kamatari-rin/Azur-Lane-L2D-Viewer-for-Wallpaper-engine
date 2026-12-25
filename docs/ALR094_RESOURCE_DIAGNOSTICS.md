# ALR-094 Skin resource diagnostics

Run `npm run audit:resources` after local asset catalogs are available. The command reads `assets/static-skin-catalog.json`, `assets/dock-catalog.json`, and `assets/spine-catalog.json`, combines them with `ShipSkinRepository`, checks local paths under `assets/`, and writes ignored files `reports/resource-audit.json` and `reports/resource-audit.md`. A missing catalog is listed in scope and makes coverage incomplete. No network request or resource extraction is performed.

Policy version 1 checks each Skin for a compact DockPortrait, static painting, and effective JP voice. Voice rows declared on the Skin take precedence. `sourceSkinIds` are consulted when the Skin has no voice rows, to represent legitimate base/shared voice availability. A path is only proven present after a non-empty local file check. Missing required resources are errors. Unknown metadata is a warning, and invalid paths/mappings are errors. Optional Cubism, Spine, and extra animation absence does not create findings.

Expressions/emotions are optional in policy version 1. The policy explicitly records that expressions become required in a future policy version after expression support and extraction are implemented. Their current absence does not create an error.

Viewer runtime failures are held in a deduplicated in-memory ring of up to 100 events. `Export Diagnostics` downloads a JSON file only after a user click and can run offline. Runtime failure events are separate from catalog/file audit findings. Paths are reduced to relative `assets/` paths, and events cover voice playback/decode, Dock portrait loading, and static painting loading.

Known limitation: installed dynamic model failures do not yet have one shared loader hook that reliably identifies the owning Skin across every Cubism/Spine integration. Unknown voice metadata remains a warning until local verification is possible. The ALR-093 audio regression for Ship 40407 / Skin 404071 remains a known separate issue and is not changed by this task.
