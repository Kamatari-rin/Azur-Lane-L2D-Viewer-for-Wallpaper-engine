# Операции со Skin

Сначала найдите действие здесь. При изменении операции обновите эту запись в том же PR. Команды выполняются из корня Viewer. Локальные данные в `assets/` не входят в Git. Подготовка кода один раз и после изменения Viewer — Node 22.15+, Python 3.14, `npm ci` (может обращаться в сеть), `npm run build` (обновляет dist и сборку Viewer).

| Задача | Статус | С чего начать | Побочные эффекты |
|---|---|---|---|
| Найти Skin в JP и Viewer | Готово | [inspect](#inspect) | Только чтение |
| Проверить голос JP | Готово | [Маршрут](#voice) | inspect читает, пакетный audit пишет отчёты |
| Получить JP voice metadata | Готово | [По skinId или аудиту](#metadata) | Кеш, при промахе сеть и атомарная запись JSON |
| Восстановить звук | Готово для проверенных cue | [voice recover](#recover) | План локальный. Apply пишет аудио, резервную копию и каталог |
| Получить Dock portrait | Готово для точного shipyardicon | [portrait extract](#dock) | План локальный, apply регистрирует PNG. Сеть и ADB по флагам |
| Установить переданный аватар | Готово для проверенного PNG | [portrait install](#avatar) | Новое имя файла, резервная копия и запись Skin |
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

Проверка effective подаёт действие непосредственно в обработчик с тестовым контекстом. Она не воспроизводит загрузку конкретного режима, выбор объединённого Skin, события анимации, состояние интерфейса и декодирование. Фактический вызов действия в нужном режиме проверяйте отдельно.

## Metadata

При пустых voices сначала проверьте точные действия JP. Для списка ID достаточно Python. Для аудита нужна сборка из начала справочника.

```powershell
python tools/skin_ops.py voice metadata --skin-id 404071
python tools/skin_ops.py voice metadata --skin-id 404071 9704040 --json
npm run audit:voice-routing
python tools/skin_ops.py voice metadata --audit reports/voice-routing-audit.json --json | Set-Content -Encoding ascii reports/skin-ops-alr099.json
python tools/skin_ops.py inspect --audit reports/voice-routing-audit.json --json | Set-Content -Encoding ascii reports/skin-ops-inspect.json
```

```python
import json
from pathlib import Path
from tools.skin_ops import voice_metadata, metadata_batch

one = voice_metadata("404071")
batch = metadata_batch(["404071", "9704040"])
audit = json.loads(Path("reports/voice-routing-audit.json").read_bytes())
gaps = metadata_batch(audit=audit)
```

[API](../tools/skin_ops.py) принимает десятичные ID, необязательный root (Path корня Viewer) и refresh=True (CLI `--refresh`). Одиночный вызов возвращает исходный объект data при наличии ответа, включая text, own и служебные поля. В пакетном JSON смотрите summary, items и для аудита candidates. Кеш считается по уникальным skinId, статусы и действия аудита — по уникальным парам shipId/skinId. У прямого запроса shipId пуст. Один lookup на skinId за запуск, до четырёх параллельно.

[ALR-065](../alr065_prepare_jp.py) сначала проверяет `assets/jp-library/voices/<skinId>.json`. При отсутствии, неверной структуре или refresh запрашивает только `https://data.nagami.moe/voices/JP/<skinId>.json` (2 МиБ, таймаут сокета 30 с, до трёх попыток, пауза до 30 с). Валидный JSON сохраняется атомарно. Ошибки и пустой refresh сохраняют прежний валидный кеш. Пустой валидный ответ при первом запросе кешируется. Для повторной проверки используйте refresh. HTTP 404 не кешируется. Каталоги и аудио не изменяются.

* status отражает результат обращения — cached, fetched, not-found (HTTP 404 только у этого источника), http-error, network-error, malformed или io-error. Проверяйте статусы отдельных строк даже при успешном завершении пакетной команды. При ошибке refresh смотрите cacheAfter и повторите offline inspect.
* jpVoice.status описывает полученный ответ (cue, cue2-only, no-cues). effectiveCache показывает валидные данные на диске после операции. Пустой refresh может сохранить старые cue. Ошибка записи нового ответа без кеша даёт ноль доступных действий. В actions остаются только явные безопасные cue и cue2 с own при его наличии. primary и alternate считаются по effectiveCache отдельно, одно действие может иметь оба поля. Отсутствие own не устанавливает наследование.
* candidates группирует ссылки на действия по точному cue. auditFiles содержит только отмеченные present в снимке Static пути с совпадающими cue и именем файла. Проверьте их повторно перед использованием. Пустой список не исключает других локальных копий. needsStaticRegistration выделяет группу Spine-only из аудита. Этот отчёт нельзя напрямую передавать восстановлению ALR-097, которому нужны записи каталога.

### Срез ALR-099 после PR #56

Из 98 пар кеш вырос с 0 до 88 ID. Повторный запуск дал 88 попаданий и те же 10 HTTP 404. Offline inspect увидел все 88. Всего 2 636 действий с первичным cue, 1 992 уникальных cue, явных cue2 нет.

| Группа | Результат | Следующая проверка |
|---|---|---|
| 84 импорта изображений и 3 восстановления ALR-073 | Все 87 получили 2 606 действий, 1 962 уникальных cue без совпадений auditFiles | Сверить точные имена с доступными банками и проверить own перед подготовкой записей |
| 11 Spine-only | У одного Skin все 30 cue совпали с файлами аудита, у десяти источник вернул 404 | Проверить регистрацию и повторное использование для первого. Для остальных нужен подтверждённый источник действий |

Маршруты не устанавливались. Подробные пары, действия и пути остаются в локальных reports.

## Recover

Для нового Skin сперва выполните [Metadata](#metadata). [Операция восстановления](../tools/voice_recovery.py) читает проверенный кеш, не обновляет его и не принимает реплики из отчёта. Нужна сборка Viewer. Без --apply команда только читает локальные данные. Для просмотра всех действий, текста, own, старых записей, наследования, кандидатов и ошибок добавьте --json.

```powershell
python tools/skin_ops.py voice recover --skin-id 101560 105170 --plan --json
python tools/skin_ops.py voice recover --ship-id 10156 --skin-id 101560 --apply
npm run audit:voice-routing
Copy-Item reports/voice-routing-audit.json reports/skin-ops-input.json
python tools/skin_ops.py voice recover --audit reports/skin-ops-input.json --json | Set-Content -Encoding ascii reports/skin-ops-plan.json
$hash = (Get-Content -Raw reports/skin-ops-plan.json | ConvertFrom-Json).summary.before
python tools/skin_ops.py voice recover --audit reports/skin-ops-input.json --apply --expected-hash $hash --adb-path $adb --serial $serial --vgmstream $cli
npm run audit:resources
python tools/skin_ops.py inspect --audit reports/skin-ops-input.json --json | Set-Content -Encoding ascii reports/skin-ops-inspect.json
```

Для MuMu задайте $adb и $cli путями к adb.exe и vgmstream-cli.exe, $serial — идентификатором уже запущенного экземпляра JP. Без --adb-path нет обращения к устройству. --serial можно опустить при единственном подключении. Без --vgmstream используется vgmstream-cli из PATH. Не передавайте --online, если нужно исключить HTTP. В Python можно применить ту же операцию к списку или передать audit вместо ids.

```python
from tools.skin_ops import voice_recover

ids = ["101560", "105170"]
plan = voice_recover(ids)
result = voice_recover(ids, apply=True, expected_hash=plan["summary"]["before"])
```

API также принимает root (Path), ship_id, adb, serial, cli и online. --audit выбирает пары из снимка по правилу inspect. Сохраните входной снимок до обновления аудита. После появления первого маршрута частично восстановленные Skin могут выпасть из свежей выборки. Для них используйте исходный снимок или явные ID. Неоднозначный ID требует --ship-id. Повторный запуск перепроверяет файлы, SHA-256 и каталог.

1. Сначала проверяются точные локальные OGG/WAV, включая static-skins/audio, jp-library/media/voice и alr067/decoded. Проверки включают границы и CRC OGG, непустой PCM16, доступные хеши и сохранённые доказательства извлечения. Только --online разрешает попытку точного JP OGG Nagami для отсутствующего файла.
2. Далее используются банки из alr067, alr097-voice-recovery или alr100-voice-recovery по hashes-cv.csv. При заданном ADB читается установленный манифест и копируются лишь недостающие банки, максимум четыре одновременно. Размер, MD5, уникальное имя потока и PCM проверяются средствами [ALR-097](../tools/recover_local_voice_gaps.py). Только явный cue2 допустим как альтернатива того же действия. Проверенный локальный вариант имеет приоритет перед извлечением.
3. Apply блокирует импорт, сохраняет каталог в `assets/alr100-voice-recovery/static-<SHA256>.json`, проверяет дрейф и публикует каталог и receipt через журнал импортера. При прерывании повторите apply с тем же каталогом. Проверенные файлы могут остаться без регистрации до повтора. Отличающиеся файлы не перезаписываются. Для ручного отката отдельно сохраните текущее состояние, проверьте хеш резервной копии и отсутствие активных операций или незавершённых журналов. Восстановление каталога не удаляет аудио.
4. Последний apply записывает `reports/skin-ops-recovery.json`. Сохраните его под другим именем перед повтором. verified — проверенная запись, reused — подключён локальный файл, recovered — новый файл, failed — смотрите action.error и sources по cue. Успех процесса допускает частичные результаты. [Результаты ALR-100 и перенос](ALR100_VOICE_RECOVERY.md).

В `sources` статус `cache-only` с `available=false` означает, что исходный файл проверен, а по пути Viewer его ещё нет. Apply копирует выбранный файл без перезаписи и сверяет SHA-256 назначения до регистрации. При `copy-failed` явный cue2 проходит ту же проверку. Если оба варианта недоступны, действие остаётся без новой записи. Неиспользованные кандидаты остаются в кеше. При публикации повторно проверяются файлы зарегистрированных и подтверждённых действий выборки.

При `invalid-local` смотрите `rejected` и `resolution=blocked-manual-review`. Если локальные кандидаты отклонены и ни один не прошёл проверку, инструмент намеренно пропускает загрузку OGG и поиск банка для этого cue, чтобы сохранить конфликтующие файлы. Наличие банка в этом случае неизвестно. Явный альтернативный cue проверяется отдельно. `preserved-conflicting-entry` требует сверки существующей записи, `metadata-missing` — проверки кеша. При `missing-or-ambiguous-stream` смотрите exactMatches.

### Ранее подготовленные наборы

1. Обновите аудит. Если отсутствует сам файл для известных пропущенных cue, проверьте весь набор [indexed_missing_cues](../tools/recover_local_voice_gaps.py). [ALR-097](ALR097_VOICE_GAP_TRIAGE_AND_RECOVERY.md) обрабатывает набор целиком. Для уже работающего MuMu с доступным ADB команда `python tools/recover_local_voice_gaps.py --adb-path <adb> --serial <serial> --vgmstream <cli>` читает банки, сверяет hashes-cv и точное имя потока, пишет проверенные WAV, Static и локальный manifest. Повторите аудит и inspect.
2. Для подготовленных копий в assets/alr067 см. [recover_voices](../alr067_recover_missing.py) и [ALR-067](ALR067_MUMU_MISSING_MEDIA_RECOVERY.md). Передайте Skin, JP metadata и resolver проверенного банка. Сначала cue, затем явный cue2 того же действия при совпадении текста. Специальный 9704040 допускает 27 записей только с cue2. Функция меняет запись в памяти, публикация отдельная. Не назначайте поток по номеру или сходству имени.
3. При пустых voices без маршрута используйте [Metadata](#metadata). Пакетная подготовка [ALR-065](ALR065_JP_LIBRARY.md) дополнительно вызывает сетевой load_source. Inspect работает локально. Без подтверждённых действий автоматического назначения нет.

## Dock

[Фильтры, сортировка и проверка локальных моделей](dock-filters.md)

### Поиск корабля и Skin

Введите часть японского или английского имени, например `ナポリ` или `new jer`. Поиск применяет Unicode NFKC, игнорирует пробелы и регистр. Числовой запрос сравнивается целиком. `10517` находит корабль New Jersey, `105174` — тот же корабль по Skin ID. При открытии действует обычное предпочтение владельца. Поле и прокрутка сохраняются при возврате в Dock до перезагрузки страницы. Для сброса нажмите ×.

Индекс строится при создании сетки из реально показанных карточек, их японских подписей, всех исходных Skin в репозитории и подтверждённых `legacyJP.skinId`. Две стороны DualForm сохраняют свои ключи. Для полного Dock нельзя считать поле `skinId` доказательством существования Skin. В проверенной установке 218 таких значений — только `templateId` корабля. Скрытые 900001 и 900330 не участвуют.

[Офлайн-словарь](../src/viewer/dock-search-data.json) добавляет имена из [Nagami EN ships](https://data.nagami.moe/ships/EN/ships.json?v=1797429909) по точному совпадению `groupId` с JP и пары из локального шаблона ALR-076. Он входит в runtime, сетевой доступ при поиске не нужен. При обновлении источников выполните из корня проекта с локальными JP-экспортами:

```powershell
curl.exe -fsSL "https://data.nagami.moe/ships/EN/ships.json?v=1797429909" -o "$env:TEMP/ships-EN.json"
python -m tools.build_dock_search --en "$env:TEMP/ships-EN.json"
npm run build
node tools/smoke-dock-search.cjs
```

Контроль ALR-105 на установленной библиотеке — 913 JP-имён и три специальные JP-подписи, 907 EN-имён. Для 1030001–1030006 и 990001–990003 нет EN-записи. В словаре 2530 JP Skin ID. Репозиторий даёт 2531 ID, из которых 12 отсутствуют в словаре. Объединение содержит 2542 уникальных ID и отдельно шесть старых ключей. Проверка фиксирует эти числа для данной библиотеки. После обновления сверяйте изменения с источниками. Для проверки локального HTTP передайте URL вторым аргументом команды Node после имени скрипта. Снимки сохраняются в `reports/alr105/`.

### Портреты


Сначала соберите Viewer. Для бандлов используйте Python с UnityPy 1.25.4. Без --apply обе операции читают локальные файлы и печатают план. --json раскрывает пары, пути, выбранную по умолчанию форму, результат выбора каждого Skin для портрета, источник и причины отказа. Запись вывода в файл выполняет оболочка.

```powershell
npm run audit:resources
python tools/skin_ops.py portrait extract --skin-id 101560 101561 --plan
python tools/skin_ops.py portrait extract --audit reports/resource-audit.json --json
python tools/skin_ops.py portrait extract --all --json | Set-Content -Encoding ascii reports/skin-ops-portrait-plan.json
$hash = (Get-Content -Raw reports/skin-ops-portrait-plan.json | ConvertFrom-Json).summary.before
python tools/skin_ops.py portrait extract --all --apply --expected-hash $hash --adb-path $adb --serial $serial
npm run audit:resources
python tools/skin_ops.py portrait extract --all
```

Для MuMu задайте $adb путём к adb.exe и $serial идентификатором уже запущенного экземпляра JP. Уберите оба флага для автономного запуска. --audit берёт только пары с замечанием dock-portrait из ресурсного аудита. --all проверяет и пропуски регистрации вне аудита. При неоднозначном skinId укажите --ship-id. [CLI и API](../tools/skin_ops.py) сверяют выбор с каталогами на диске.

```python
from tools.skin_ops import portrait_extract, portrait_install

plan = portrait_extract(["101560", "101561"])
result = portrait_extract(["101560", "101561"], apply=True, expected_hash=plan["summary"]["before"])
inventory = portrait_extract(all_skins=True)
```

Можно передать audit как объект JSON вместо IDs. Параметры root (Path корня Viewer), ship_id, apply и expected_hash общие. Для extract также доступны adb, serial и online.

1. [Поиск](../tools/skin_portraits.py) сверяет Ship/Skin и painting. Для Spine требуется точное совпадение папки пакета с jpSkins и ключом prefab или painting. См. [ALR-073](ALR073_SKIN_GAPS_RECOVERY.md). При конфликте ключей автоматического выбора нет.
2. Приоритет имеют действующая регистрация, точный PNG в static-skins/dock-icons, legacy-кеш и компактный Full Dock с тем же URL shipyardicon. Используются [источники ALR-065](../alr065_prepare_jp.py). Только --online вместе с --apply разрешает запрос точного JP PNG Nagami. Затем проверяются локальные копии ALR-067/101 по hashes.csv. С --adb-path и --apply читаются манифест и нужные AssetBundles/shipyardicon. [ALR-067](../alr067_recover_missing.py) проверяет Texture2D и прозрачность после сверки размера и MD5 бандла.
3. state описывает состояние до применения. ready — корректная регистрация, unregistered — есть PNG, отсутствует флаг, missing — нет пути или файла, invalid — нарушение формата, пути или хеша, unknown — нечитаемый или неподдерживаемый формат. Статусы проверок пакета доступны в runtime. paths — пути Viewer, selected — первый прошедший строгую проверку PNG. projectedId показывает общую форму при объединении. [Проверка проекции](../tools/portrait_routes.cjs) моделирует чистый профиль и каждое предпочтение без чтения пользовательского хранилища.
4. Apply пишет последний отчёт в reports/skin-ops-portraits.json. Сохраните его перед повтором. Смотрите result (registered, unchanged, blocked), reason и errors. При блокировке других строк проверенные записи могут быть опубликованы. Резервная копия static-<SHA256>.json и журнал находятся под assets/alr101-portraits. Обе операции используют блокировку Static, проверяют дрейф, сохраняют файлы без перезаписи и атомарно публикуют каталог с receipt. При прерывании повторите apply. [Результаты и ограничения ALR-101](ALR101_DOCK_PORTRAIT_RECOVERY.md).

## Avatar

Укажите один файл на каждый ID в том же порядке и подпишите происхождение. Передача PNG означает явный выбор владельца для этой пары. Проверяются размер файла, CRC, полное декодирование и прозрачность через [dock_icon_dimensions](../prepare_static_skin_mvp.py) (216×288 RGBA). Масштабирования нет.

```powershell
python tools/skin_ops.py portrait install --ship-id 10156 --skin-id 101561 --file .\portrait.png --provenance "owner" --plan
python tools/skin_ops.py portrait install --skin-id 101560 101561 --file .\first.png .\second.png --provenance "owner" --apply
```

API — `portrait_install(["101561"], ["portrait.png"], provenance="owner", apply=True)`. Установка переключает ссылку Skin на файл с Ship, Skin и SHA-256 в имени. Прежний файл сохраняется. Обновите страницу и проверьте Dock. Допустим компактный портрет выбранной формы и её пакетный icon.png. Full Dock fallback применяется без выбранного Skin. Полная painting и текстура атласа исключены.

## Предпочитаемый Skin и Dock (ALR-102)

В боковом списке нажмите ☆ у нужного Skin. [Viewer](../src/viewer/catalog.ts) сразу обновит одну карточку Dock и сохранит канонический Skin в `viewerDefaultSkin_<shipId>` и `dockPortrait_<shipId>`. Текущая сцена остаётся открытой до выбора строки или повторного входа. ★ снимает выбор. Без предпочтения открывается исходный default или первый доступный Skin. При отсутствии компактного портрета выбранного Skin видна заглушка. Возврат в Dock сохраняет сетку и прокрутку. После внешних изменений каталогов перезагрузите страницу.

Настройки действуют в пределах профиля и origin. При чтении старых ключей приоритет имеет допустимый viewerDefaultSkin, затем dockPortrait. Оба проверяются в пределах корабля с учётом sourceSkinIds DualForm. Старые расходящиеся значения синхронизируются при следующем нажатии. Избранные папки favoriteSkins и избранный корабль сохраняются отдельно. Для подтверждённых альтернативных ID Viewer один раз переносит выбор и состояние Spine при отсутствии настроек у цели, оставляет исходные ключи и ставит migratedShip_<oldId>, чтобы сброс не отменился при перезапуске.

## Диагностика и миграция Spine (ALR-102)

JP ship_skin_template содержит отдельные событийные группы с Ship ID = Skin ID. При совпадении prefab или painting импорт Spine включал их в jpSkins одного пакета. Генераторы создавали карточку на каждую пару. Теперь [общие правила](../tools/spine_identities.py) применяются в prepare_spine_bulk и get_skin до публикации Dock. Исходная строка остаётся в legacyJP, старый ID в legacyShipId, данные Static в legacyStatic. Для операций записи используйте целевую пару.

1. Сохраните исходные отчёты обоих аудитов. Запустите команды из корня Viewer с установленными локальными каталогами. Без флага apply операция показывает план.

```powershell
python tools/skin_ops.py inspect --skin-id 900351 105170 900001 101100 900330 305100 --json
python -m tools.spine_identities
```

2. Сравните crossShipJP по отдельным полям с группировкой моделей shared и списком outsideFullDock. crossShipJP включает исторические ID. Для добавления правила проверьте группу и конкретный Skin по ALR-071 и актуальному шаблону ALR-076, сверяйте один пакет, оба поля, исходную и целевую пару и Full Dock. ALR-073 подтверждал связь для оформления. Одного имени, совпадения prefab или оформления недостаточно. При новом расхождении оставьте обе записи до проверки.

| Исходный ID | Ship / Skin | prefab и painting |
|---|---|---|
| 900392 | 71801 / 718010 | kalangshitade |
| 900422 | 20513 / 205130 | qianwei |
| 900436 | 70104 / 701043 | tashigan_4 |
| 900351 | 10517 / 105170 | xinzexi |
| 900457 | 20210 / 202102 | geluosite_3 |
| 900434 | 30508 / 305082 | tuzuo_3 |

У 900001 и 101100 различаются имя и painting (kenisibao-ui и bote). У 900330 и 305100 различаются painting (wuzang_s и wuzang). Обе пары остаются раздельными. Вне Full Dock также остаются специальные корабли 990001–990003. Общие модели нескольких Skin одного корабля сохраняются.

3. Закройте Viewer и остановите другие генераторы. Примените план и повторите. Команда проверяет ALR-071 и при наличии локального Lua также ALR-076. Она блокирует импорт Static и прекращает перенос при отличиях портретов, уникальной озвучке или дополнительном Skin. В assets/alr102-* сохраняются три исходных каталога, plan.json и после успеха receipt.json с SHA-256. Файлы заменяются атомарно по одному с откатом при исключении. При аварийном завершении между заменами проверьте хеши по plan.json и восстановите все три исходных JSON из одной копии перед повтором. Игровые файлы не затрагиваются.

```powershell
python -m tools.spine_identities --apply
python -m tools.spine_identities --apply
npm.cmd run audit:resources
npm.cmd run audit:voice-routing
```

4. Ожидается пустой changed при повторе. Сравните все оставшиеся пары по reports/voice-routing-audit.json и наборы ошибок по Ship, Skin и code. Для старых ID проверьте folder, пути и хеши голосов и портретов у целей. На локальной базе ALR-101 все 30 реплик 900351 уже есть у 105170. Все 206 пакетов сохранены. У 2533 оставшихся пар отчёт маршрутизации совпал целиком.

| Показатель | До | После |
|---|---:|---:|
| Корабли | 924 | 918 |
| Пары Ship/Skin | 2539 | 2533 |
| Подтверждённые лишние карточки | 6 | 0 |
| Неоднозначные пары | 2 | 2 |
| Нет компактного портрета | 26 | 26 |
| Нет Static painting | 11 | 5 |
| Предупреждения jp-voice-unknown | 83 | 78 |
| Подтверждённый маршрут голоса | 2529 | 2528 |
| Нет проверенного маршрута | 10 | 5 |

5. Для этой базы после build задайте ALR101_SMOKE=1 и ALR100_SMOKE=1 и запустите `node tools/smoke-viewer-browser.cjs` для file, затем с URL локального HTTP-сервера. Проверка рассчитана на 918 кораблей и 916 видимых карточек. Она нажимает звёзды и кнопки возврата, проверяет повторный вход, перезагрузку, сброс и отдельный старый профиль.

### Исключения Dock и оформление

По решению владельца `HIDDEN_DOCK_ALTERNATIVES` в [catalog.ts](../src/viewer/catalog.ts) исключает 900001 и 900330 из обоих путей создания карточек. Обе исходные пары остаются в доменном каталоге, диагностике и аудите. Это правило видимости не устанавливает соответствие Skin. Для отмены достаточно изменить набор и пересобрать Viewer.

При сбросе до первого открытия Viewer завершает однократный перенос старой настройки, затем удаляет оба ключа выбора. Повторное чтение должно вернуть исходный Skin (например, 202100 для 20210), сохранив настройку анимации 202102 из 900457. Регрессия проверяется тестом `reset before first alias read`.

### Локальный шрифт имён

В JP-клиенте поле `ui/dockyardui → ShipCardTpl/content/info/name_mask/name` использует Unity Text с размером 28 и стилем Normal. Ссылка m_FontData.m_Font (FileID 5, PathID 8396623446292707879) указывает на CAB-14f69fe4ffe52503d29a03be5738ed3a, объект ZhunYuan из font/zhunyuan. Игровое семейство — OT-PFolk ProN, полное имя OT-PFolk ProN M или OT-Pフォーク ProN M. PostScript — OT-PFolkProN-Medium. В OpenType nameID 17 указано M, usWeightClass 505. При выборе начертания ориентируйтесь на M, несмотря на старое поле nameID 2 со значением Bold.

1. Проверьте [условия Morisawa](https://policies.morisawafonts.com/eula/fonts/desktop/) для своего устройства и сценария. Для локального использования войдите в Desktop Manager с действующей лицензией и активируйте [Folk ProN](https://morisawafonts.com/fonts/165/) в начертании M. Меню [каталога Morisawa](https://www.morisawa.co.jp/topic/specimenbook/mf2025-2026.pdf#page=125) — A P-OTF Folk ProN или A P-OTF フォーク ProN. В разных выпусках внутренние имена могут отличаться. Лицензия игрового издания выдана Yostar. Используйте собственную лицензированную установку. Desktop-подписка сама по себе не даёт разрешения на распространение web-шрифта.
2. Перезапустите Viewer. Только подписи Dock проверяют локальные имена. При отсутствии шрифта используется [Noto Sans JP](https://github.com/google/fonts/tree/main/ofl/notosansjp), далее Yu Gothic, Meiryo и sans-serif. Файлы шрифтов в Viewer не входят, обращений к серверу шрифтов нет.
3. В Edge откройте Elements → Computed → Rendered Fonts для `.dock-card-name`. Проверяйте фактические глифы, одного списка CSS недостаточно. Для Compact и Large при 2560×1440 CSS px и DPR 1.5 проверьте длинные имена 40199 и 970207, края рамки, переносы, отсутствие обрезки и запросов Font в Network. Повторите при отключённой гарнитуре.

Проверочные корабли для рамок — 10102, 10517, 69902 и 970404. Поля прозрачности отличаются у вариантов JP shipframe. При смене набора рамок проверьте суффиксы файлов в configureDockFrame и отступы в index.html. Значок фракции исключён только из рендера. Данные фракции доступны через decorationForShip.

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
