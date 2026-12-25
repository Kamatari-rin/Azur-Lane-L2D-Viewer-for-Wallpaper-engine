# ALR-085. JP Dynamic / DualForm audit

Аудит выполнен read-only от `main` после merge PR #43, commit `3201318`. Viewer, production catalogs, модели, озвучка и система эмоций не изменялись. Машинный результат записан в ignored-файл `assets/alr085-dynamic-dualform-audit.json`. JSON содержит UTC timestamp и SHA-256/size для каждого входного файла, включая `js/main.js`.

## Источники и метод

Сверены JP `ship_skin_template.lua`, `dock-catalog-full.json`, `dock-catalog.json`, `static-skin-catalog.json`, `spine-catalog.json` и локальные package folders. Cubism package проверяется по model3 `FileReferences`, MOC, physics, textures и motions. Spine package проверяется по каждому skeleton и atlas из `spine-catalog.json`.

Viewer identity использует `(shipId, skinId)`. Похожие имена не объединяются. DualForm подтверждается только при наличии reciprocal `change_skin.next`, общем `ship_group`, общем voice actor и общем `change_skin.group`. Golden Hind `9600032 ↔ 9600033` используется как эталон.

## Общие количества

- JP metadata rows — **2,915**
- Dock groups — **913**
- audited identity records — **2,924**
- static catalog rows — **2,528**
- Cubism Dock mappings — **249**, локально полных **249/249**
- Spine Dock mappings — **215**
- Spine catalog rows — **221** из **206** моделей
- локально полных Spine package mappings — **215/215**
- Viewer toggle доступен для **222** Dynamic/Spine rows по source mirror
- Static / Dynamic toggle отсутствует у **242** Cubism rows по source based inference
- найденных reciprocal Cubism/Spine candidate pairs — **8**
- identity-confirmed DualForm pairs — **7**, из них Golden Hind уже обработан и **6** остаются split
- duplicate source mappings — **6**

## Проблемы и приоритеты

Точные записи, включая все shipId/skinId, находятся в `issues` машинного JSON.

### P2. Отдельный missing Dynamic resource

- `31702 / 317020` — JP metadata и static painting существуют, но нет Dynamic Dock mapping и локального Cubism/Spine package. Static viewer работает, Dynamic toggle недоступен. Это отдельный follow-up, поскольку resource package отсутствует целиком.

### P2. Missing Static / Dynamic toggle, inferred — 242 записи

У этих rows есть полные Cubism package и static painting, но production Viewer source mirror классифицирует их как `live2d`, а отдельный Static / Dynamic branch для них не заявлен. Это source based inference, а не 242 отдельных runtime assertions. Список полностью сохранён в JSON. Адресные проверки включают `503011` и `499023`.

`503011` имеет полную JP static запись с 28 voice files и полный Cubism package `chien_wu_dressed_for_just_tonight`, но source mirror Viewer mode `live2d`, Static / Dynamic branch отсутствует. Его linked Spine form `503012` — отдельная Spine row. JP `change_skin` связывает их явно.

`499023` имеет полную JP static запись с 28 voice files и полный Cubism package `friedrich_der_gro_e_boudoir_s_lingering_flame`, но source mirror Viewer mode `live2d`, Static / Dynamic branch отсутствует. Его linked Spine form `499024` — отдельная Spine row. JP `change_skin` связывает их явно.

Golden Hind `9600032` уже имеет `dual` mode и `Live2D / Dynamic` toggle. Его Spine counterpart `9600033` остаётся отдельной linked Spine row, поэтому эталон не помечен как новая проблема.

### P1. DualForm split — 6 подтверждённых пар

Все пары имеют explicit reciprocal JP `change_skin` и одну игровую identity. Viewer пока показывает две записи, Cubism и Spine.

| shipId | Cubism skinId | Spine skinId |
| --- | ---: | ---: |
| 30409 | 304091 | 304092 |
| 50301 | 503011 | 503012 |
| 70502 | 705022 | 705023 |
| 80110 | 801101 | 801102 |
| 90107 | 901073 | 901074 |
| 49902 | 499023 | 499024 |

`705022 ↔ 705023` подтверждена общей ship group, non-null voice actor, reciprocal link, `change_skin.group` и общей `change_skin.action`. JP display names различаются, поэтому имя не использовалось как причина объединения.

`399062 ↔ 399063` остаётся unconfirmed candidate. У обеих строк отсутствует non-null `change_skin.action`, поэтому совпадения остальных полей недостаточно для identity confirmation.

### P1. Duplicate Spine source mapping — 6 записей

Один `(shipId, skinId)` встречается в двух Spine model entries. Это не доказательство двух игровых identities.

`10236/102362`, `20238/202382`, `30119/301192`, `30717/307172`, `40207/402075`, `80203/802033`.

### P2. Missing mapping / resource inventory

- **18** Dynamic JP rows не имеют Dynamic catalog mapping и локального package. В список входят `101512, 103168, 201191, 206036, 299038, 301892, 302212, 307052, 317020, 399048, 499018, 501042, 502101, 799022, 900240, 900241, 900242, 900243`.
- **11** Spine-only Dock rows не имеют static catalog row. Это `900001, 900330, 900351, 900392, 900422, 900434, 900436, 900457, 9900011, 9900021, 9900031`. Их Spine packages локально полны, поэтому это catalog mapping gap.
- **18** rows имеют одновременно missing Dynamic mapping и missing Dynamic resources. Остальные mapping gaps разделены в JSON по `detail`.

## Ограниченный Edge smoke

Проверены representative Static, Live2D, Spine и DualForm selections.

- `101170` — Static fallback, painting visible, mode `dual`.
- `503011` — Live2D `chien_wu_dressed_for_just_tonight`, model loaded, control hidden.
- `503012` — Spine `jianwu_3`, static fallback state and Animation control visible.
- `9600032` — Golden Hind DualForm, `Live2D / Dynamic` control visible, saved Dynamic preference respected.

Page errors — **0**. Browser additionally requested four optional legacy portrait variants for `assets/spine-painting/nina_2/icon.*`, which returned 404 and were handled by existing portrait fallback logic. These requests are unrelated to the audited representative rows.

## ALR-086+

1. **ALR-086-A** should implement a reviewed Static / Dynamic toggle for the 242 complete Cubism rows, starting with the six confirmed DualForm Cubism forms and the separately requested `503011` and `499023`.
2. **ALR-086-B** should resolve the six confirmed DualForm splits using explicit JP identity evidence and preserve one user-facing identity per pair.
3. **ALR-086-C** should resolve six duplicate Spine source mappings by choosing one verified package per identity and recording the rejected source.
4. **ALR-086-D** should investigate the 18 missing Dynamic mappings/resources, with `317020` first because its base row currently has no Dynamic package at all.
5. **ALR-086-E** should add the 11 Spine-only static catalog mappings after package and metadata review.

## Test result

- ALR-085 audit logic tests — **6 passed**
- full Python suite — **121 passed**
- full Node suite — **66 passed**
- `git diff --check` — **pass**

Tracked-files clean checkout проверен отдельно. ALR-085 synthetic tests прошли **6/6**, Node suite прошёл **66/66** без ignored assets. Полный legacy Python suite в таком checkout останавливается на существующих тестах, которым нужен ignored `assets/dock-source/ships-JP.json`. ALR-085 tests от этого файла не зависят.
