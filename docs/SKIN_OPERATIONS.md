# Операции со Skin

Сначала найдите действие здесь. При изменении операции обновите эту запись в том же PR. Команды выполняются из корня Viewer. Локальные данные в `assets/` не входят в Git. Подготовка кода один раз и после изменения Viewer — Node 22.15+, Python 3.14, `npm ci` (может обращаться в сеть), `npm run build` (обновляет dist и сборку Viewer).

| Задача | Статус | С чего начать | Побочные эффекты |
|---|---|---|---|
| Найти Skin в JP и Viewer | Готово | [inspect](#inspect) | Только чтение |
| Проверить голос JP | Готово | [Маршрут](#voice) | inspect читает, пакетный audit пишет отчёты |
| Восстановить звук | Частично | [Точный cue](#recover) | Пакетно, ADB или локальные копии, запись WAV и каталога |
| Получить Dock portrait | Частично | [shipyardicon](#dock) | Кеш, сеть или извлечение из копии |
| Установить переданный аватар | Частично | [Ручная установка](#avatar) | Изменение локального PNG и записи Skin |
| Получить Static Painting | Готово для поддерживаемых строк | [Импорт](#painting) | Сеть, PNG, каталог, receipt |
| Найти эмоции | Частично | [paintingface](#face) | Поиск локальный, установки нет |
| Проверить Spine / Cubism | Готово для локальных индексов | [Модели](#models) | Поиск локальный |
| Обновить каталог и проверить | Частично | [План и аудит](#update) | Пакетно, возможна сеть, запись плана и отчётов |

## Inspect

```powershell
python tools/skin_ops.py inspect --skin-id 404071
python tools/skin_ops.py inspect --skin-id 404071 107200 9704040 --json
npm run audit:voice-routing
python tools/skin_ops.py inspect --audit reports/voice-routing-audit.json --json | Set-Content -Encoding ascii reports/skin-ops.json
```

[CLI](../tools/skin_ops.py) выводит JSON в stdout, без сети, MuMu, установки или перезаписи каталога. Для своего списка используйте `inspect(ids, root)` со строковыми ID и корнем Viewer (Path). Повторяющиеся ID объединяются. Аудит задаёт выборку no-confirmed-voice-source и unverified, проверка читает текущие файлы. Считайте пары shipId + skinId в viewer, не число совпадений источников.

* `sources` показывает загруженные и отсутствующие снимки. `matches` связывает JP ship_group → shipId, id → skinId с manifest ALR-065, шаблонами ALR-071/076, изменениями готового плана ALR-078, квитанциями импорта и каталогами Static, Dock, Spine. Сверяйте версии до исправлений. План содержит только изменения, targeted Lua parser принимает только полные строки. Отсутствие совпадения в одном снимке ничего не доказывает о других.
* `unknown` означает отсутствие совпадений в доступных источниках. `conflict` требует сверить разные shipId или painting. Full Dock хранит портрет корабля, его painting может отличаться. Сохраняйте все пары. Названия и арифметика ID не заменяют точную привязку.
* painting задаёт ключ изображения, prefab — модели, Dock folder — пакет. `resources` показывает точные совпадения ключей в локальных списках ALR-071. Запись в manifest не подтверждает наличие извлечённого файла.

## Voice

Сравните `jpVoice.actions` из `assets/jp-library/voices/<skinId>.json` с `static[].voices` и `viewer[].comparison` по action. Первичные cue фильтрует [voice_records](../prepare_static_skin_mvp.py). Отдельно видны cue2-only, no-cues, invalid, missing и cache-absent. В каталоге различайте absent, empty, records. Совпадение cue не гарантирует доступность файла.

[Проверка](../tools/skin_routes.cjs) строит ShipSkinRepository и вызывает [аудит](../tools/voice-routing-audit.cjs) и [playActionVoice](../src/viewer/audio.ts) без воспроизведения. Для действия смотрите `effective` (обычный режим, явный суффикс _ex включает oath). Валидный cue из `assets/<folder>/voice-index.json` ведёт к sounds/<cue>.ogg даже при потере файла. Без подходящего cue Viewer проверяет доступный Static audioPath текущего Skin, затем default для этого действия. У Spine индекс Cubism неприменим. null означает отсутствие выбора. file=present подтверждает непустой файл, декодирование проверяйте в Viewer по движению времени и отсутствию ошибки. Отдельный локальный режим Napoli не моделируется.

`staticFallback` и classification сохраняют [оценку аудита](ALR096_VOICE_ROUTING_AUDIT.md) по own и cue. Она может считать общий cue наследуемым, когда Viewer выбрал запись самого Skin. Для фактически выбранной строки используйте effective.sourceSkinId. См. [404071](ALR095_40407_VOICE_REGRESSION.md).

## Recover

1. Обновите аудит. Если отсутствует сам файл для известных пропущенных cue, проверьте весь набор [indexed_missing_cues](../tools/recover_local_voice_gaps.py). [ALR-097](ALR097_VOICE_GAP_TRIAGE_AND_RECOVERY.md) обрабатывает набор целиком. Для уже работающего MuMu с доступным ADB команда `python tools/recover_local_voice_gaps.py --adb-path <adb> --serial <serial> --vgmstream <cli>` читает банки, сверяет hashes-cv и точное имя потока, пишет проверенные WAV, Static и локальный manifest. Повторите аудит и inspect.
2. Для подготовленных копий в assets/alr067 см. [recover_voices](../alr067_recover_missing.py) и [ALR-067](ALR067_MUMU_MISSING_MEDIA_RECOVERY.md). Передайте Skin, JP metadata и resolver проверенного банка. Сначала cue, затем явный cue2 того же действия при совпадении текста. Специальный 9704040 допускает 27 записей только с cue2. Функция меняет запись в памяти, публикация отдельная. Не назначайте поток по номеру или сходству имени.
3. При пустых voices без маршрута сначала проверьте кеш. [ALR-065](ALR065_JP_LIBRARY.md) metadata при промахе скачивает JP JSON и пишет кеш. load_source также сетевой. Эти функции не вызываются inspect. Без подтверждённых действий автоматического назначения нет.

## Dock

По painting ищите shipyardicon. [jobs_for и fetch](../alr065_prepare_jp.py) проверяют целевой файл, legacy, Dock с тем же URL, переданный экспорт MuMu, затем сеть Nagami. Результат — assets/static-skins/dock-icons/<painting>.png. Для копии бандла [recover_image](../alr067_recover_missing.py) принимает skin, поле dockPortrait и hashes, сверяет MD5, извлекает UnityPy и обновляет поля в памяти. Проверьте размеры и прозрачность через dock_icon_dimensions. Для Spine сверяйте точную jpSkins mapping по [ALR-073](ALR073_SKIN_GAPS_RECOVERY.md).

## Avatar

Готовой команды установки нет. Для существующей Static строки проверьте пару ID и переданный PNG через [dock_icon_dimensions](../prepare_static_skin_mvp.py) (216×288, прозрачность). Сохраните резервную копию. Выберите свободное уникальное имя в assets/static-skins/dock-icons/, запишите PNG, укажите относительный dockPortraitPath, dockPortraitAvailable=true, актуальные dockPortraitWidth, dockPortraitHeight и dockPortraitSha256 в локальном static-skin-catalog.json. Сохраните происхождение отдельно, не приписывайте файлу URL оригинала. После перезагрузки выберите этот Skin для портрета и проверьте Dock. [Viewer](../src/viewer/catalog.ts) выбирает предпочтение, default или первый Skin, затем его компактный portrait и icon.png пакета. Full Dock fallback применяется без выбранного Skin. Полная painting и текстура атласа аватар не заменяют.

## Painting

По готовому плану выполните `python tools/import_jp_static_incremental.py --skin-ids 101560 --dry-run` с нужными ID. Даже dry-run сверяет ревизию Lua по сети. После проверки замените  `--dry-run` на `--apply`. [Импорт](../tools/import_jp_static_incremental.py) ограничен пятью Static за раз, использует валидный PNG или скачивает его в static-skins/images, пишет каталог и receipt. images_only сохраняет существующие голоса и иконки, новые голоса не создаёт. Сверьте imagePath с receipt и откройте PNG. Для локальной копии [ALR-067](ALR067_MUMU_MISSING_MEDIA_RECOVERY.md) recover_image с полем image проверяет prefab painting и берёт _tex. Не запускайте весь пакет восстановления ради поиска.

## Face

Проверьте resources для `101551` и точный paintingface/kelalunsi_2 в alr071-hashes.csv. Сверьте ключ, размер и MD5 с [ALR-073](ALR073_SKIN_GAPS_RECOVERY.md). Это отдельный слой. Общего извлечения и переключения по репликам здесь нет, см. [ALR-074](https://github.com/Kamatari-rin/AzurLaneResearch/issues/118).

## Models

Сопоставьте prefab и painting со списком Spine и live2d в resources. Для установки ищите регистрацию в dock-catalog.json и точные jpSkins в spine-catalog.json. Проверьте папку модели и запуск соответствующего режима Viewer. Один voice-index не доказывает работоспособность модели. Пакетный [аудит ресурсов](../tools/audit-resource-catalogs.cjs) проверяет локальные ссылки. Извлечение и регистрация отдельны, см. [Cubism](ALR070_CUBISM_DOCK_REGISTRATION.md).

## Update

1. [План](../tools/plan_jp_library_update.py) — `python -m tools.plan_jp_library_update` из корня. Сеть по умолчанию, локальный вариант --source-file с подходящим снимком. Пишет план или диагностику. Проверьте ready и ревизию.
2. Для Static используйте [ALR-079](ALR079_INCREMENTAL_STATIC_PILOT.md). Принятие baseline через --accept с --import-receipt отдельно после проверки. Для целых групп [ALR-065](ALR065_JP_LIBRARY.md) требует dock-catalog-full.json. `python alr065_prepare_jp.py --ships 40407 --dry-run` запрашивает источник по сети. Без --dry-run обновляет библиотеку, медиа и каталог пакетно. До записи сохраните копию и проверьте сохранность ранее восстановленных WAV.
3. `npm run audit:resources` обновляет reports/resource-audit и voice-routing-audit (JSON и Markdown). Сравните с предыдущим снимком, повторите inspect и проверьте нужные действия в Viewer. Для регрессии выполните `npm run test:viewer`, затем `python -m unittest discover -s tests -q`. Не добавляйте локальные ресурсы и отчёты в Git.
