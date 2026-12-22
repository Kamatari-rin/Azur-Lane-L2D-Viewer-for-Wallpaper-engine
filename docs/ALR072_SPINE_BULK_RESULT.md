# ALR-072. Массовая подготовка JP SpinePainting

## Результат

Обработаны все **249 prefab** из локального инвентаря ALR-071. Успешно извлечены и проверены **206 пакетов**. Они связывают **215 уникальных JP skinId** и добавлены в Dock и Unified Viewer. Успешные пакеты содержат 178 моделей с одним skeleton layer, 18 с двумя, 7 с тремя, 2 с пятью и одну с семью слоями.

Новые локальные ресурсы занимают **3,070,729,335 байт**, примерно **2.86 GiB**. Они находятся в игнорируемом `assets/spine-painting/`. В Git не добавлены игровые ресурсы, Spine Runtime, SDK или отчёт JSON.

| Статус | Prefab | Причина |
|---|---:|---|
| Готовы | 206 | Skeleton, atlas и texture pages извлечены, skeleton принят существующим Spine 3.8.99 |
| Пропущены без точного JP соответствия | 32 | В ALR-071 нет подтверждённой пары prefab и skinId |
| Пропущены без `_res` bundle | 3 | `haichou_2_asmr`, `yingrui_4`, `yuekegongjue_5` |
| Ошибка проверки совместимости | 8 | Перечень ниже |

Machine report с каждой записью, статусом, причиной, JP mappings, числом слоёв, исходными hash и размером сохранён локально в игнорируемом `assets/spine-bulk-report.json`.

## Совместимость и исключения

Восемь пакетов не зарегистрированы как готовые, поскольку один или несколько skeleton не прошли parser существующего Spine 3.8.99.

| Prefab | Наблюдение |
|---|---|
| `aimudeng_4` | Обнаружена версия skeleton, несовместимая с локальным runtime 3.8.99 |
| `beierfasite_g` | Runtime отверг структуру slot из-за отсутствующего bone reference |
| `dashan_2` | Обнаружена версия skeleton, несовместимая с локальным runtime 3.8.99 |
| `fengyun_2` | Binary parser дошёл до конца DataView при чтении skeleton |
| `kewei_5` | Из двух слоёв `kewei_5` проходит парсинг, `kewei_5T` повреждён или имеет несовместимый binary layout |
| `mabuerheide_5` | Обнаружена версия skeleton, несовместимая с локальным runtime 3.8.99 |
| `xiafei_3` | Обнаружена версия skeleton, несовместимая с локальным runtime 3.8.99 |
| `yixian_2` | Runtime отверг структуру skin из-за отсутствующего имени |

Для `aimudeng_4` автоматический валидатор также обнаружил, что prefab animation `normal` отсутствует. Пакет отклонён по версии skeleton до регистрации. Проприетарный Runtime не менялся. Повторный запуск сохраняет проверенные пакеты, повторно обрабатывает незавершённые и позволяет продолжить после исправления источника или валидатора.

## Viewer и слои

`prepare_spine_bulk.py` использует hash из ALR-071, проверяет размер и MD5 каждого bundle после MuMu pull, повторно использует корректный кэш и не заменяет готовый пакет. UnityPy разрешает `SkeletonGraphic`, `SkeletonDataAsset`, atlas TextAsset и texture page из пары prefab / `_res`. Порядок слоёв берётся из Canvas sorting order и root order. Каждый skeleton проверяется локальным Spine WebGL 3.8.99 до публикации пакета.

Viewer загружает `spine-catalog.json`, находит пакет через Dock `prefab`, и отображает произвольное число layers. Atlas lookup поддерживает несколько atlas на layer. Учитываются scale и timeScale слоя, animation и loop. Bounds камеры объединяют bounds всех layers. Существующая таблица skin сохраняет связь prefab с несколькими skinId. Для Spine skin остаются доступны статические JP Quotes.

Обычный rebuild через `get_skin.py --rebuild-catalog` теперь сохраняет валидные Spine entries из `spine-catalog.json`. Проверяется наличие каталога, package folder, skeleton и atlas файлов. Существующие special entries Golden Hind и Laffey сохраняются. Повторная генерация идемпотентна.

Установленные карточки Dock используют тот же набор оформления, что и полный JP Dock. Для portrait сначала используется выбранный локальный skin icon, затем portrait из полного Dock, локальные static skin images и Dock icon модели. Spine atlas не используется как Dock portrait. Рамка, фон, редкость, class и faction layers добавляются в едином порядке для всех карточек.

`assets/spine-bulk-report.json` различает `extractedSkinIds`, `registeredSkinIds`, `registeredPackageMappings`, `skippedRegistrationCollisions` и `prefabAssociationWarnings`. В локальном каталоге зарегистрированы все 215 уникальных skinId. Шесть доступных skinId принадлежат другому импортированному prefab, чем в альтернативной записи JP mapping. Viewer использует фактическую Dock-связь и соответствующий зарегистрированный пакет.

В Edge загружено 924 Dock-карточки. 913 карточек имеют локально доступные decoration assets, 912 имеют загружаемый portrait. Одиннадцать shipId не имеют подготовленного портрета в локальном полном Dock или static skin cache. У Spine больше не используются atlas textures как Dock portraits.

Laffey и Golden Hind сохраняют прежние отдельные пути загрузки. Napoli не затронут, статический каталог, озвучка и Cubism не менялись. Обычные модели без проверенного spine пакета сохраняют свой прежний Viewer mode.

## Проверка в Edge

В Edge на локальном Viewer через WebGL подтверждены включение анимации и загрузка ресурсов.

| Модель | Слои | Результат |
|---|---:|---|
| Gorizia `60306 / 603062`, `geliqiya_3` | 1 | Spine 3.8.99, `normal` loop |
| Atago `30312 / 303125`, `aidang_6` | 1 | Spine 3.8.99, `normal` loop |
| Tianjin Wind `30119 / 301191`, `tianjinfeng_2` | 5 | Все пять skeleton загружены и анимируются |
| Tianjin Wind `30119 / 301192`, общий prefab | 5 | Skin переключается на тот же корректный пакет |
| `10709 / 107095`, `aisaikesi_7` | 2 | Оба слоя анимируются |
| Laffey `10117 / 131172` | 2 | Регрессии не обнаружено |
| Golden Hind `960003 / 9600032` | 1 | Существующий Dynamic режим работает |
| Napoli `69902 / 699021` | Статический skin | Статическая иллюстрация загрузилась, Spine режим не включился |

Kewei проверена в Edge как запись с доступным static fallback. Анимация выключена корректно, так как весь двухслойный пакет не прошёл runtime parse.

## Проверки кода

Успешно выполнены `node --check` для изменённых JS файлов, `python -m py_compile` для Python модулей, **49 Node tests** и **59 Python tests**. Включены проверки пяти слоёв, per-layer atlas и scale, регистрации Spine skin в Unified Viewer, сохранения Quotes, fallback portrait и decoration, фактических skinId и двух порядков rebuild Dock.

Подробную визуальную приёмку остальных моделей следует выполнять по мере просмотра в Viewer. Автоматический отчёт подтверждает извлечение и совместимость с parser, но не заменяет ручную оценку композиции, clipping, текстур и всех анимаций.
