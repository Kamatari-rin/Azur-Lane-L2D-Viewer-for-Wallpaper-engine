# ALR-086 Static / Live2D toggle MVP

Работа начата от `main` после merge PR #44, commit `c632e71`. Изменены только Viewer logic, generator metadata field и tests. Production catalogs, models, voices, emotions и оригинальные игровые ресурсы не изменялись.

## Правило доступности

`unifiedSkinsForShip()` теперь вычисляет два свойства из существующих rows.

- `staticAvailable` — static catalog row имеет `imageAvailable === true` и `imagePath`.
- `dynamicAvailable` — Dock row существует, не является Spine row и имеет `folder`.

При наличии обоих ресурсов создаётся одна unified row с исходным `skinId` и `mode: dual`. Никакой skinId allow-list больше нет. Static voices берутся через существующий `staticQuotes()`. Preference `spineAnimationEnabled_<skinId>` сохраняется и продолжает управлять Dynamic intent.

Spine rows остаются `mode: spine` и не объединяются с Cubism rows. Static-only rows остаются `mode: static`. Existing Golden Hind DualForm branch сохраняется отдельно, поэтому его animation behavior и control label не меняются.

## Coverage

Из текущего JP Dock catalog найдено **249 Cubism rows** с обоими подтверждёнными resources. Все **249** получают Static / Dynamic toggle. До ALR-086 универсального правила не хватало для **242** rows. Шесть ALR-084 fallback rows и Golden Hind уже имели доступный toggle.

Pilot rows:

- `503011` — `chien_wu_dressed_for_just_tonight`, static `jianwu_2`
- `499023` — `friedrich_der_gro_e_boudoir_s_lingering_flame`, static `feiteliedadi_4`
- `101170` — `laffey_default`, static `lafei`
- `301050` — `ayanami_default`, static `lingbo`

## Race safety

The existing `viewerGeneration`, `modeIntentRevision`, `modelLoadSession` and `clearModelForStaticView()` lifecycle is used by the universal branch. A Dynamic promise that completes after a Static selection fails its revision and identity checks. The added Node test resolves a stale Dynamic promise after Static and confirms that it cannot restore Dynamic.

## Regression smoke

Edge smoke covered these selections.

- Static / Dynamic rows `503011`, `499023`, `101170`
- ordinary Cubism row `301050`
- Golden Hind `9600032`
- Spine-only `503012`
- Static-only `100000`

Page errors were **0**. Golden Hind retained its existing `Live2D / Dynamic` control. Spine-only and Static-only rows did not receive a Static / Dynamic toggle. Four existing optional `nina_2` portrait requests returned 404 and were handled by the existing portrait fallback.

## Verification

- Node suite — **68 passed**
- Python suite — **121 passed**
- `git diff --check` — **pass**

The new toggle coverage is catalog driven. A future catalog row receives the toggle automatically when both resource mappings satisfy the rule.
