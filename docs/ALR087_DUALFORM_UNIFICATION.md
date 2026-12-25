# ALR-087 DualForm unification

Работа начата от `main` после merge PR #45, commit `bc7123f`. Объединены шесть подтверждённых JP Cubism/Spine DualForm pairs. Оригинальные skinId, игровые ресурсы, voices и emotion system не изменялись.

## Identity evidence

Viewer объединяет только явно заданные Issue #131 pairs, для которых ALR-085 подтвердил reciprocal `change_skin`, общую ship identity и оба Dynamic package mappings.

| shipId | Cubism skinId | Spine skinId |
| --- | ---: | ---: |
| 30409 | 304091 | 304092 |
| 50301 | 503011 | 503012 |
| 70502 | 705022 | 705023 |
| 80110 | 801101 | 801102 |
| 90107 | 901073 | 901074 |
| 49902 | 499023 | 499024 |

`399062 ↔ 399063` не объединяется.

## Unified row and modes

`unifiedSkinsForShip()` emits one `dualform` row with the Cubism skinId as canonical `skinId` and `sourceSkinIds: [cubismSkinId, spineSkinId]`. Technical fields retain `cubismSkinId`, `spineSkinId`, `spineFolder`, `spinePrefab` and `modes: ['static', 'live2d', 'spine']`.

The mode selector uses the existing Viewer lifecycle. Static calls `loadStaticShipSkin()`, Live2D calls `loadCharacter()`, and Spine reuses the existing Spine adapter through `setSpineAnimationEnabled()`. A `dualFormMode_<shipId>_<canonicalSkinId>` preference stores the selected mode.

For unified rows the legacy Animation checkbox is hidden in all three modes. The mode selector is the only user-facing control. If Live2D loading rejects or throws, the guarded current revision falls back to Static, updates the selector, stores `dualFormMode=static`, and shows the static painting. A stale rejection after a newer Static selection is ignored.

Old defaults and source preferences remain compatible. `viewerDefaultSkin_<shipId>` accepts either source skinId and resolves to the canonical row. A prior `spineAnimationEnabled_<spineSkinId>` value selects Spine on first resolution. Canonical Dynamic preference remains under the Cubism skinId. QA references and saved reports include both source skinIds for unified rows.

## Race protection and regressions

Mode changes increment `modeIntentRevision` and `viewerGeneration`, then use the existing model session invalidation and identity checks. A stale Live2D promise cannot restore a previous mode after Static or Spine is selected.

Golden Hind keeps its existing DualForm branch and `Live2D / Dynamic` behavior. Spine-only and Static-only rows remain separate modes. No Cubism/Spine pair outside the six confirmed identities is merged.

## Verification

- Node suite — **72 passed**
- Python suite — **121 passed**
- `git diff --check` — **pass**
- Edge smoke — all six unified catalog rows, Static / Live2D / Spine on `50301` and `49902`, and Golden Hind
- Edge page errors — **0**

The smoke observed four existing optional `nina_2` portrait requests returning 404. Existing portrait fallback handled them. No source resources were modified.
