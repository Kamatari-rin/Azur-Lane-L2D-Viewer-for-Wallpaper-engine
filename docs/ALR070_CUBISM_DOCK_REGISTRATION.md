# ALR-070. Регистрация Cubism-пакетов в Dock

Работа начата от актуального `main` после merge PR #27. Причина пропуска локальных моделей находилась в `get_skin.py`. Генерация списка считала пакет готовым только при наличии `.jp-origin.json`, хотя полный локальный пакет с подтверждёнными JP metadata оставался без marker и потому исключался из `charData.js` и Dock.

## Исправление

При повторной генерации `get_skin.py --rebuild-catalog` теперь сверяет локальные пакеты с JP static catalog из `assets/static-skin-catalog.json`. Для кандидата требуется совпадение shipId, skinId и prefab из `meta.json`, валидный `.model3.json` с соответствующим именем модели, совпадающее имя MOC3 и наличие всех файлов, перечисленных в FileReferences. Проверка использует существующую `skin_missing_resources()` с проверкой безопасных путей.

Только после успешной проверки генератор создаёт локальный `.jp-origin.json` со статусом `ready`. Пакеты с уже существующим marker не мигрируются. Ресурсы модели, JP озвучка и данные избранного не изменяются. Rebuild использует локальный static catalog и не запускает загрузки.

## Результат

В Dock теперь зарегистрированы все семь пакетов, отсутствовавших в нём по результатам ALR-069.

| shipId | skinId | prefab | Dock folder |
|---:|---:|---|---|
| 20607 | 206072 | `aerbien_3` | `albion_scent_of_spring_in_the_red_pavilion` |
| 21304 | 213042 | `abeikelongbi_3` | `abercrombie_mischief_on_the_rocks` |
| 30701 | 307014 | `chicheng_5` | `akagi_dawn_phoenix_s_summons` |
| 31201 | 312010 | `mingshi` | `akashi_default` |
| 40305 | 403054 | `sipeibojue_5` | `admiral_graf_spee_world_s_cutest` |
| 40407 | 404071 | `zengkehaijunshangjiang_2` | `admiral_zenker_fun_with_interrogations` |
| 79902 | 799021 | `naximofu_2` | `admiral_nakhimov_first_time_in_the_limelight` |

После rebuild проверено соответствие всех **246 из 246** текущих JP mapping записей. У каждой совпадают Dock shipId/skinId, существующая папка и JP marker со статусом ready. Все 246 пакетов проходят повторную проверку completeness. В текущем локальном Dock содержится 249 записей, включая уже существовавшие записи вне mapping.

Каталожные данные сохранились при повторной генерации. Два последовательных rebuild дали одинаковый Dock. Существующие 24 специальные записи не изменялись. В частности, записи Napoli `699022/nabulesi_3` и Golden Hind `9600032/jinluhao_3` остались на прежних папках.

Девять расхождений регистра prefab также сверены. В каждом случае сохранена существующая локальная папка, `.model3.json` и ресурсная раскладка. Имена директорий не переименовывались. Unified Viewer загружает модель через зарегистрированную Dock folder, а не через текстовое имя animationPrefab.

## Проверка в Edge

Все семь исправленных моделей открыты через `selectUnifiedSkin()` в Microsoft Edge на локальном Viewer. У каждой подтвердились загруженный Cubism core, определение idle, physics и наличие motion controls.

| skinId | Результат |
|---:|---|
| 206072 | Live2D, idle и physics загружены |
| 213042 | Live2D, idle и physics загружены |
| 307014 | Live2D, idle и physics загружены |
| 312010 | Live2D, idle и physics загружены |
| 403054 | Live2D, idle и physics загружены |
| 404071 | Live2D, idle и physics загружены |
| 799021 | Live2D, idle и physics загружены |

Короткая регрессия также переключила Napoli `699021` и `699022`, Laffey `101173`, Golden Hind `9600031` и Dual-Form `9600032`. Все выборы были приняты Viewer, модели загружены, idle и physics доступны для Cubism-пакетов. Dual-Form Golden Hind продолжил использовать специальный режим Viewer.

## Регрессии и изменения файлов

`python -m unittest tests.test_dock_catalog tests.test_jp_skin_import` прошёл 13 тестов. Полный `python -m unittest discover -s tests` прошёл 56 тестов. `git diff --check` прошёл.

Изменены `get_skin.py`, тест генерации Dock и этот отчёт. Локальные ignored assets получили семь готовых origin markers и обновлённые `dock-catalog.json` и `charData.js`. Игровые пакеты не скачивались. Статическая библиотека, японская озвучка, избранное, Runtime и SDK не изменялись и в Git не добавлялись.
