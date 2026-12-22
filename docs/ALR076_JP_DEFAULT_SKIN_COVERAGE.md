# ALR-076. Покрытие стандартных JP-скинов

## Результат этапа реализации

В рабочем каталоге до реализации все шесть ship groups отсутствовали в static catalog. Catalog содержал 860 ship groups и 2365 skins. В `dock-catalog-full.json` у шести строк был неверный `skinId` с суффиксом `1`, хотя их `painting` соответствовал JP base row с суффиксом `0`. После адресной реализации в static catalog 866 groups и 2371 skin. Добавлены ровно шесть base rows, каждый exact `skinId` встречается один раз. В full Dock исправлены ровно шесть связей. Повторный targeted rebuild оставляет итоговый JSON побайтно тем же.

| shipId | Base skinId | Painting file | PNG size | Dimensions | SHA-256 |
|---|---:|---|---:|---:|---|
| `960018` | `9600180` | `assets/static-skins/images/tiejiaohao.png` | 35,833,315 | 3392×2640 | `615686e75b541b1a298d148e7fcaa984f36343153eb2475ea898841b738cd32a` |
| `20314` | `203140` | `assets/static-skins/images/sali.png` | 54,321,987 | 3673×3696 | `4a2b2ae58da3b4aa95c3a71318a643d079dbbd1e7ec7f4846f45266fa6a23788` |
| `40114` | `401140` | `assets/static-skins/images/z14.png` | 23,511,480 | 2258×2602 | `5e0950fedd8aae2f2ae290d95bd4d1b4f27aeab33934b93d3e9bfc285c9a2f39` |
| `10720` | `107200` | `assets/static-skins/images/benningdun.png` | 51,815,943 | 4476×2893 | `5c8cbc748a0cf9981c4fd15faafeff92fa423815b108d9ca2f7793ed622fd174` |
| `81801` | `818010` | `assets/static-skins/images/sebao.png` | 48,864,615 | 3554×3436 | `b730f9e7a75599183e80b5af3a0e705459561537838d47a5f4564f38f5b683f0` |
| `40507` | `405070` | `assets/static-skins/images/gezi.png` | 95,334,022 | 5877×4054 | `454bb22404185c6c2fde44ea67d8f1dfdff3a97d637b7701df32a25d2f7dccd3` |

Total painting bytes are **309,681,362**. Files are under ignored `assets/` and are not tracked. Full PNG integrity and decoded dimensions were checked. The source records resolve to `https://github.com/AzurLaneTools/AzurLaneLuaScripts/blob/4092fb2e3c78721da27b52863d8fd257c828d726/JP/sharecfgdata/ship_skin_template.lua`. The pinned AzurLaneData JSON used by the old generator does not contain these IDs. The generator now looks up only explicitly requested missing skinIds in the active JP Lua source and records both source revisions.

The repeatable targeted commands are:

```powershell
python prepare_static_skin_mvp.py --ships 960018 20314 40114 10720 81801 40507 --skin-ids 9600180 203140 401140 107200 818010 405070 --images-only
python prepare_full_dock.py --metadata assets/dock-source/ships-JP.json --ships 960018 20314 40114 10720 81801 40507
```

The first command validates metadata, prepares only the six requested full paintings and merges their rows into the existing static catalog. It does not fetch voice audio or shipyard icons. JP Quote metadata remains available in the rows, and existing local voice availability is retained. The second command uses each generated JP `isDefault` skin mapping for the selected groups and preserves every other full Dock row and all decoration/name catalogs.

Across the 860 groups shared by the static and full Dock catalogs, `dock-catalog-full.json` `templateId` differs from the `group_index=0` JP skinId. Changing that rule globally would exceed this task's scope. The implementation adds a targeted `--ships` path and applies it only to these six. Existing Spine and alternate Dock rows are unchanged.

Viewer now uses a placeholder when a full painting is missing. It never scales a Dock icon into the full-screen painting layer. For `405070`, one exact JP skin row carries both the static painting and its existing Spine mapping. Its Dynamic checkbox switches that same skin to Spine and back, with the saved `spineAnimationEnabled_405070` preference retained. No duplicate skin row was added.

In Edge 159, all six base skinIds opened their exact local painting at the dimensions above with no placeholder. Existing alternatives were switched for `960018` (`9600181` Spine), `10720` (`107201` Cubism), `81801` (`818011` Cubism) and `40507` (`405071` Cubism). For `20314` and `40114`, Dock currently has no alternate skin row, so only their restored base row is available to switch to. `405070` was toggled from Static to Spine and back. Its Dynamic preference remained `true` after switching to `405071` and reopening the base.

Node tests passed: 64. Python unittest passed: 63. `node --check js/main.js`, Python bytecode compilation for both changed generators and `git diff --check` passed. The Edge smoke produced no page exceptions. The six PNG files and generated JSON remain ignored. No voice audio was downloaded. Special IDs `990001–990003` and other ship groups were not changed.

## Исследовательские данные до реализации

В этом исходном исследовательском срезе были проверены шесть записей ручного QA и отдельно три специальные записи. Viewer и локальные файлы тогда не менялись. Состояние каталогов в таблицах ниже описывает состояние до реализации, зафиксированное в PR #34.

JP metadata взяты из `assets/alr071-current-ship-skin-template.lua`. Ревизия AzurLaneLuaScripts зафиксирована в отчёте ALR-071 как `da6a8e71f5b03136e380a904bd5166f82c9e65e6`. Для записей сверены `id`, `ship_group`, `group_index`, `painting`, `prefab` и `skin_type`. Viewer каталоги: `assets/static-skin-catalog.json`, `assets/dock-catalog.json`, `assets/dock-catalog-full.json`. MuMu источники: `assets/alr071-hashes-painting.csv` и `assets/alr071-hashes.csv`.

Доступность JP painting и shipyard icon проверена адресными HTTP Range запросами к `https://azlassets.nagami.moe/JP/painting/<painting>.png` и `https://azlassets.nagami.moe/JP/shipyardicon/<painting>.png`. Для painting проверены PNG signature и IHDR dimensions, для иконок — PNG signature и 216×288 dimensions. Полные файлы не загружались. Проверка подтверждает, что source endpoint отдаёт полноценные PNG по точным именам painting.

## Результаты обычных кораблей

В JP `group_index=0` определяет базовый skinId. Эти идентификаторы оканчиваются на `0`, хотя отдельные старые Dock записи используют skinId с `1`.

| shipId / JP имя | JP standard skinId → painting / prefab | Другой skinId → painting | Viewer catalog и Dock | Локальный ресурс и JP source | Причина дефекта и статус |
|---|---|---|---|---|---|
| `960018` ヤーンバアデン | `9600180` → `tiejiaohao` / `tiejiaohao`, `group_index=0`, `skin_type=-1` | `9600181` → `tiejiaohao_2` / `tiejiaohao_2`, `group_index=1`, `skin_type=0` | Static catalog не содержит корабль. Dock содержит только Spine `9600181`, prefab `tiejiaohao_2`. Full Dock связывает portrait row `skinId=9600181` с базовой `painting=tiejiaohao`. | Painting локально нет. Portrait есть: `assets/dock-full/portraits/960018.png`, это shipyard icon. MuMu: `painting/tiejiaohao,7498,6f264a4b9ed7e4b6982161d8b542d938`. JP painting доступна, 3392×2640. | Viewer видит только Spine alternate skin. Static fallback может показать увеличенный Dock portrait вместо полной painting. JP painting можно восстановить без изменения клиента. Полноценный корабль Dock. |
| `20314` サリー | `203140` → `sali` / `sali`, `group_index=0`, `skin_type=-1` | `203141` → `sali_2` / `sali_2`, `group_index=1`, `skin_type=0` | Static catalog и Dock catalog не содержат shipId. Full Dock row использует `203141`, но указывает базовую painting `sali`. | Painting локально нет. Portrait есть: `assets/dock-full/portraits/20314.png`. MuMu: `painting/sali,7309,17703bd60f0bbd50a0535e0fd6cac026`. JP painting доступна, 3673×3696. | В Viewer отсутствуют skins этой группы, поэтому нет стандартного skin для открытия. Возможен portrait fallback. Полная painting доступна. Полноценный корабль Dock. |
| `40114` Z14 | `401140` → `z14` / `z14`, `group_index=0`, `skin_type=-1` | `401141` → `z14_2` / `z14_2`, `group_index=1`, `skin_type=0` | Static catalog и Dock catalog не содержат shipId. Full Dock row использует `401141`, но указывает базовую painting `z14`. | Painting локально нет. Portrait есть: `assets/dock-full/portraits/40114.png`. MuMu: `painting/z14,7335,cc17425573119d16d00f8432dee8c9d7`. JP painting доступна, 2258×2602. | Base skin отсутствует среди Unified Viewer skins, поэтому доступна только карточка и portrait fallback. Полная painting доступна. Полноценный корабль Dock. |
| `10720` ベニントン | `107200` → `benningdun` / `benningdun`, `group_index=0`, `skin_type=-1` | `107201` → `benningdun_2` / `benningdun_2`, `group_index=1`, `skin_type=0` | Static catalog не содержит shipId. Dock содержит только `107201` Sunshine Chaser. Full Dock row `107201` показывает базовое имя и `painting=benningdun`. | Painting локально нет. Локального portrait файла нет в `assets/dock-full/portraits/`. MuMu: `painting/benningdun,7537,2d29c4f1108c6c7d63a79dd03461dc1a`. JP painting доступна, 4476×2893. | В Dock зарегистрирован только alternate skin, базовая строка Viewer отсутствует. Поэтому Viewer не может показать базовую illustration. Полная painting доступна. Полноценный корабль Dock. |
| `81801` シェルブール | `818010` → `sebao` / `sebao`, `group_index=0`, `skin_type=-1` | `818011` → `sebao_2` / `sebao_2`, `group_index=1`, `skin_type=0` | Static catalog не содержит shipId. Dock содержит только `818011`. Full Dock row использует `818011`, но указывает `painting=sebao`. | Painting локально нет. Локального portrait файла нет. MuMu: `painting/sebao,7342,6cecf901c4591a37db88397790d4fe59`. JP painting доступна, 3554×3436. | Alternate skin зарегистрирован, но его базовая строка отсутствует. Это объясняет пустой или avatar-like базовый Viewer. Полная painting доступна. Полноценный корабль Dock. |
| `40507` ゲッツ・フォン・ベルリヒンゲン | `405070` → `gezi` / `gezi`, `group_index=0`, `skin_type=-1` | `405071` → `gezi_2` / `gezi_2`, `group_index=1`, `skin_type=0` | Static catalog не содержит shipId. Dock содержит Spine `405070`, prefab `gezi`, и отдельную запись `405071`. Full Dock row `405071` указывает базовую `painting=gezi`. Spine package `assets/spine-painting/gezi` доступен. | Painting локально нет. Локального portrait файла нет. MuMu: `painting/gezi,7814,1bc817976912e21d5c135dd56248ebd2`. JP painting доступна, 5877×4054. | Base skin зарегистрирован как Spine mode, поэтому Viewer открывает модель вместо static painting. JP source при этом доступен. Полноценный корабль Dock. |

Также проверены alternate painting URL: `tiejiaohao_2` (4228×2461), `sali_2` (4192×2374), `z14_2` (6598×3710), `benningdun_2` (3196×1904), `sebao_2` (2338×1338), `gezi_2` (4254×2546). Локальных PNG нет.

## Специальные записи

| shipId / skinId | JP name; painting / prefab | Viewer и локальные данные | JP source | Классификация |
|---|---|---|---|---|
| `990001 / 9900011` | 小悪魔inバスタブ; `lingyangzhe3_2 / lingyangzhe3_2`; `group_index=0`, `skin_type=6` | Нет full Dock и static catalog строки. Dock содержит Spine. Package: `assets/spine-painting/lingyangzhe3_2`. Icon: `assets/static-skins/dock-icons/lingyangzhe3_2.png`. Полной painting локально нет. | MuMu: `painting/lingyangzhe3_2,5958,cbbe281f0bebb005869900d1541c2527`. JP painting доступна, 3850×2362. | Специальный персонаж, не обычный Dock ship. Отсутствие обычной Dock карточки не означает отсутствие JP painting. |
| `990002 / 9900021` | データセット：無数の自己; `linghangyuan3_2 / linghangyuan3_2`; `group_index=1`, `skin_type=6` | Нет full Dock и static catalog строки. Dock содержит Spine. Package: `assets/spine-painting/linghangyuan3_2`. Icon: `assets/static-skins/dock-icons/linghangyuan3_2.png`. Полной painting локально нет. | MuMu: `painting/linghangyuan3_2,6231,736903b87d13d3c99d47fbf0d5e97a12`. JP painting доступна, 4296×2546. | Специальный event character, не обычный корабль Dock. `group_index=1`, поэтому это не базовая запись группы. |
| `990003 / 9900031` | 休日、睦まじいひととき; `tansuozhe_2 / tansuozhe_2`; `group_index=0`, `skin_type=6` | Нет full Dock и static catalog строки. Dock содержит Spine. Package: `assets/spine-painting/tansuozhe_2`. Icon: `assets/static-skins/dock-icons/tansuozhe_2.png`. Полной painting локально нет. | MuMu: `painting/tansuozhe_2,6235,42e8adf825ed4c734b4e5eee1b9a5c51`. JP painting доступна, 4664×2779. | Специальный event character, не обычный корабль Dock. |

Icons в `assets/static-skins/dock-icons/` — отдельные 216×288 shipyard images, не paintings. Spine atlas и слои также не использовались как статичные иллюстрации.

## Общая причина

Для всех шести обычных кораблей отсутствует ship row в `assets/static-skin-catalog.json`, хотя JP base rows и точные painting/prefab существуют. Dock в пяти случаях пропускает base skin или связывает базовую painting с alternate skinId. Яньбаарден представлен только Spine alternate `9600181`. У Гётца базовый `405070` зарегистрирован как Spine, хотя JP metadata задаёт `group_index=0`, `skin_type=-1` и `painting=gezi`.

`dock-catalog-full.json` содержит shipyard portraits Яньбаардена, Салли и Z14. Это не полноразмерные paintings. У Bennington, Cherbourg и Гётца локальных portrait файлов нет. В `js/main.js::loadStaticShipSkin()` при ошибке полной painting используется portrait fallback. `openDockShip()` строит skin list из static и Dock каталогов. Full Dock metadata не добавляет отсутствующие skin rows в Unified Viewer, а при пустом списке запускается `loadDockPortraitFallback()`.

Общая причина — неполная регистрация JP base skin в static catalog и ошибочные/неполные связи skinId в Dock. Portrait fallback маскирует отсутствие полной painting, но не заменяет её.

## План реализации из исследовательского PR

1. Добавить точные `group_index=0` записи шести обычных кораблей в static catalog с реальными skinId, painting, именами и image source.
2. Исправить Dock mappings `960018`, `20314`, `40114`, `10720` и `81801`, сохранив существующие Spine и alternate rows.
3. Для `405070` сохранить Spine модель и предоставить static painting как подтверждённый режим того же skin. До реализации решить, нужен ли явный Static/Dynamic выбор.
4. Сохранить Dock portraits только для Dock карточек, без подстановки в полноразмерный Viewer.
5. Для `990001–990003` оставить специальную классификацию. При необходимости статичного режима подключать painting по exact metadata отдельно от обычных ship groups.
6. Загружать только перечисленные painting/icons, проверять PNG и provenance. Игровые изображения должны остаться в ignored `assets/`.

## Вывод исследования до реализации

Все девять точных JP painting доступны на source endpoint. Их PNG signature проверена byte-range запросом; полных файлов локально нет. Для шести обычных base skins MuMu painting manifest содержит оригинальные ресурсы. Локальные full Dock portraits имеются только для Яньбаардена, Салли и Z14. Локальные точные icons трёх специальных записей не являются paintings. Ресурсы не скачивались, Viewer и игровые файлы не изменялись.
