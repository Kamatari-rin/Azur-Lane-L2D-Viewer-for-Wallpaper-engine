# ALR-084 Dynamic / Static fallback

Ветка создана от `main` после merge PR #42, commit `5353eff`. Изменения не добавляют PNG и не изменяют оригинальные игровые файлы.

## Mapping и переключение режима

До ALR-084 `unifiedSkinsForShip()` объединял static catalog и `dock-catalog.json` по `(shipId, skinId)`, но для совпавшей строки всегда выбирал `live2d`. Поэтому JP painting и голоса в static catalog были недоступны для Dynamic-only base rows.

Для семи существующих skinId добавлен `staticFallback` в генератор static catalog и тот же точный allow-list в Viewer и ALR-076 audit.

`unifiedSkinsForShip()` сохраняет одну строку на skinId. Если Dynamic folder зарегистрирован, строка получает `mode: dual`, сохраняет Dynamic folder и exposes уже подготовленные `imagePath`, Dock portrait и voice records. Переключатель `Static / Dynamic` использует существующий `spineAnimationEnabled_<skinId>` preference. Значение по умолчанию остаётся Dynamic. Static path останавливает Cubism, очищает pending load и показывает JP painting. Dynamic path снова вызывает существующий Cubism loader. Spine и Golden Hind DualForm ветки проходят прежнюю логику без изменений.

Для `317020` в текущем локальном Dock нет Dynamic folder, поэтому строка остаётся безопасной `static` строкой с тем же skinId и полными static resources. JP metadata по-прежнему отмечает base row как Dynamic kind. Нового или фиктивного Cubism package для этого ID не создавалось.

## JP painting inventory

Все семь локальных файлов имеют PNG signature, полный PNG chunk/CRC validation и совпадающий с catalog SHA-256. HTTP range probe оригинального JP URL вернул PNG для всех семи. Для `301160` первый probe получил transient SSL EOF, повторный адресный probe завершился `206`.

| shipId | skinId | painting | bytes | SHA-256 | JP voices | local WAV/OGG | Dock portrait |
| --- | --- | --- | ---: | --- | ---: | ---: | --- |
| 10117 | 101170 | `lafei` | 3,123,273 | `91033edb95bd8f20603ec897c0a9ab483a2a42c0ace61f54e0eb4b187987a3ed` | 31 | 31 | yes |
| 20121 | 201210 | `biaoqiang` | 4,049,707 | `7351c1a4ffde6b29ba161d8ec63b21dbe549a908113dd11790e244837361d103` | 34 | 34 | yes |
| 30105 | 301050 | `lingbo` | 2,594,718 | `fed50fea89c1c91d666e797d7fd01859bbf968cde0c43b12c9030c513304b36` | 28 | 28 | yes |
| 30116 | 301160 | `xuefeng` | 3,737,893 | `ca398b5b2ef53b793c57a09b7f1f259ce68a2f34991679123191df090c45cf5d` | 33 | 33 | yes |
| 31201 | 312010 | `mingshi` | 3,082,313 | `e92d53bbc240d33b0980a2245691609bdf4528b70ff2c147c599bbca91315499` | 31 | 31 | yes |
| 31702 | 317020 | `I404` | 476,955,188 | `ed05619efe1cef45e0fc8dd9fabe871dbf9bc9084f3f5e34348fc1156d9f3054` | 33 | 33 | yes |
| 40123 | 401230 | `z23` | 2,403,789 | `9772a1c20ac1f39146e2d59466e4ea5c14140bddde7bb6737bec56e579bbadf2` | 30 | 30 | yes |

Existing Dynamic folders are `laffey_default`, `javelin_default`, `ayanami_default`, `yukikaze_default`, `akashi_default` and `z23_default`. Existing Cubism metadata, motions, textures, voices, Dock portraits and metadata were not rewritten.

## ALR-076 audit

The repeated audit checked all 913 Dock groups. The seven allow-listed Dynamic rows now count as `fully_prepared` when their verified local painting is present.

- fully prepared: **913 / 913**
- missing base skin record: **0**
- dynamic without static: **0**
- Dock coverage: **913 / 913, 100%**

## Verification

- seven-ID catalog and duplicate checks plus Static ↔ Dynamic transition tests: **pass**
- Node suite: **66 tests passed**
- Python suite: **115 tests passed**
- `git diff --check`: **pass**
- Edge smoke: **page errors 0**. All seven IDs opened the verified Static path. `101170` switched back to `laffey_default` Dynamic with the Static painting hidden and the `Static / Dynamic` control visible.

The smoke run also observes four existing optional portrait requests for `assets/spine-painting/nina_2/icon.*` returning 404. They are unrelated to the seven fallback rows and are handled by the existing portrait fallback logic.
