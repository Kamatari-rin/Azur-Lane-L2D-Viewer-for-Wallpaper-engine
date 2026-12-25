# ALR-093 Dock and audio regression fixes

## Root causes

### Dock responsiveness and selection

The ALR-092 projection rebuilt the whole repository-backed Dock grouping from `unifiedSkinsForShip()` while resolving portraits for individual cards. On a 924-card catalog this repeated a full row projection hundreds of times. This quadratic work is the new main-thread latency regression. The portrait fallback chain across all skins, four `icon.*` extensions, full-size paintings, and Spine painting names already existed before ALR-092. It was still issuing 478 failed requests in the 4K Edge baseline run and amplified the stalls. Those requests are now bounded to the chosen Skin's compact DockPortrait and exact package icon. Card handlers captured Ship IDs in both versions, so the benchmark did not reproduce a wrong ID in seven rapid scroll/click attempts. Overlapping async Dock builds could complete out of order, so a build revision now rejects stale completion and click handlers read the ID from their own card.

Each card now resolves from the repository-backed Ship/Skin rows once per Dock build. The portrait policy uses only the selected skin's compact DockPortrait or that exact installed package's `icon.png`, with a compact full-Dock portrait only for entries without a selected skin. Full-size painting and Spine painting metadata are excluded. A missing selected portrait produces the existing card placeholder and records the exact Ship/Skin in `viewerInstance.getDockPortraitDiagnostics()`. The existing `dockPortrait_<shipId>` preference selects a card portrait independently from `viewerDefaultSkin_<shipId>`. Cards retain reserved portrait dimensions, and a DocumentFragment commits the complete card batch together.

### Silent voice regression

ALR-090 preserves installed-package and Spine variants for one Ship/Skin identity. The ALR-092 UI projection selected the Spine resource before the installed package resource. For identities represented in both sources, this routed Cubism model and `voice-index.json` lookup through the Spine package folder. The voice menu and subtitle data could still be sourced from the Static catalog, while the action-audio index came from the wrong folder and did not resolve the previously available local OGG cue. The projection now prefers the installed package folder and keeps Spine resource variants available for Spine-specific rendering. The existing voice-index cue is joined to the selected package folder and playback errors are surfaced in the existing quote status.

## Edge measurements

Measured in headless Edge on the same local workspace, 3840×2160 viewport, 924 Dock cards, three runs per revision. Baseline injected the pre-ALR-093 `viewer-runtime.js` from merged HEAD `b6e5c3c`. Current used the rebuilt branch bundle.

Reproduce with `node tools/benchmark-dock.cjs baseline` and `node tools/benchmark-dock.cjs current`. The baseline command reads the merged ALR-092 bundle from Git by commit and does not modify the worktree.

| Measurement | ALR-092 baseline median | ALR-093 median |
| --- | ---: | ---: |
| Time until all 924 cards were present | 5,773 ms | 982 ms |
| Startup through a 7-position rapid scroll/click pass | 8,579 ms | 2,773 ms |
| Synchronous click handler duration | 41.3 ms | 4.6 ms |
| Failed compact-portrait requests during the measured run | 478 | 0 |
| Layout shift score during Dock startup | 0 | 0 |
| Wrong Ship IDs across the 7 rapid scroll/click checks | 0 | 0 |

The click identity report did not reproduce the owner's intermittent mis-selection on this machine. Stale-build invalidation and current-card ID lookup are defensive against overlapping rebuilds and delayed clicks. The measured reduction is specific to this local Edge run and is not a Wallpaper Engine host measurement.

These medians are reductions of 83.0% to first-card-grid readiness, 67.7% through the scroll/click pass, and 88.9% in synchronous click-handler time.

The current local snapshot reports 215 Ship/Skin entries without a compact portrait through `viewerInstance.getDockPortraitDiagnostics()`. They render with the existing placeholder. No source game resources were extracted or changed.

## Audio checks

Automated tests assert the selected package folder and local OGG URL, verify rejected play promises produce an error status, and cover Cubism/Spine package projection. Edge smoke loaded a known-good local static quote and observed the audio element advance beyond time zero in both direct `file://` and loopback runs. The smoke reports only optional unrelated image 404s and no page errors.

Wallpaper Engine itself was unavailable. Host-specific playback and visual behavior remain unverified there.
