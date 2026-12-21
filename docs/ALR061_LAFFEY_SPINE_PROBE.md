# ALR-061. Проверка SpinePainting Лаффи

Проверка выполнена 21 декабря 2026 на ветке от `origin/main` `71dc268`, куда уже вошёл ALR-060. Целевой skin — Laffey `skinId=131172`, `ship_group=10117`, `painting=lafei_12`.

## Решение по запуску

Браузерный probe не запускался. Владелец подтвердил действующую Spine Editor license для локальной разработки. Официальные Spine readers 4.1.56, 4.2.121 и 4.3.15 не прочитали оба `.skel.bytes` как валидные skeleton. Точная Spine data version осталась неизвестной. По условию issue #105 на этом остановился до создания renderer page.

## Проверенные локальные копии

Временные копии из ALR-060 повторно не извлекались. MD5 пересчитан локально и сравнен с MuMu `hashes.csv` через точечную проверку строк:

| Bundle | Размер | MD5 |
|---|---:|---|
| `spinepainting/lafei_12` | 5,520 bytes | `335d601107e851372f47cd7068285792` |
| `spinepainting/lafei_12_res` | 10,080,305 bytes | `41d8fcf46bf7df6935c9f7b5bac34ce1` |

Копии остались в `%TEMP%\alr060-selected-bundles`. Они находятся вне Git. Исходный MuMu клиент не менялся.

## Spine data version и Unity metadata

UnityPy успешно разобрал оба UnityFS bundle. Prefab bundle ссылается на `Assets/Prefab/SpinePainting/lafei_12.prefab`. Resource bundle содержит `SkeletonDataAsset`, `SpineAtlasAsset` и два binary TextAsset:

- `lafei_12B.skel.bytes`, 80,259 bytes
- `lafei_12T.skel.bytes`, 328,868 bytes

Оба TextAsset содержат binary skeleton data. В `SkeletonDataAsset` есть ссылки на skeleton и atlas, scale, mix settings и controller. Явного поля с Spine version в этих объектах нет. UnityFS заголовок содержит Unity `2022.3.51f1`, что определяет Unity serialization environment и не задаёт версию Spine data.

Spine 4.2 TypeScript reader ожидает length-prefixed version string первым полем skeleton. В обоих `.skel.bytes` при такой интерпретации первый varint равен 28, а следующие 28 байт не дают читаемую semantic version. В `SkeletonDataAsset` также нет явного поля версии. Для дополнительной проверки во временной папке запущены официальные Spine core readers:

- 4.1.56 для `B` вернул нечитаемую version string, ноль bones и ноль slots. Для `T` сообщил `Bone name must not be null`.
- 4.2.121 для `B` сообщил `String in string table must not be null`. Для `T` получил `Offset is outside the bounds of the DataView`.
- 4.3.15 для `B` сообщил `String in string table must not be null`. Для `T` получил `Offset is outside the bounds of the DataView`.

UnityPy 1.25.4 декодирует контейнеры Unity, типы и ссылки, но не Spine skeleton. Ни один reader не вернул валидную структуру skeleton. Точную data version установить нельзя. Собственный parser, байтовые преобразования и попытки обхода не выполнялись.

## Два слоя и циклическая анимация

Prefab содержит два `Spine.Unity.SkeletonGraphic` из assembly `spine-unity`. Оба запускают `normal` с `startingLoop=1` и `timeScale=1.0`.

| Layer | Unity sibling index | Canvas sorting order | RectTransform |
|---|---:|---:|---|
| `lafei_12B` | 1 | -80 | anchor min/max и pivot `(0.5, 0.5)`, anchored position `(0, 0)`, local scale `(1, 1, 1)`, size delta `(100, 100)` |
| `lafei_12T` | 2 | -79 | anchor min/max и pivot `(0.5, 0.5)`, anchored position `(0, 0)`, local scale `(1, 1, 1)`, size delta `(100, 100)` |

Canvas sorting order ставит `T` над `B`. Это подтверждённый serialized порядок рендера. Оба `SkeletonDataAsset` задают scale около `0.01`. Перевод этого масштаба в CSS/WebGL координаты и визуальное совмещение слоёв не проверялись.

Resource bundle связывает `B` и `T` со своими `.skel.bytes`, atlas text assets и PNG pages. Для обоих atlas страниц указано 4096×4096 RGBA8888. Предполагаемый порядок загрузки из metadata — B за T. Фактическое изображение в браузере не подтверждалось.

## Runtime, PIXI и лицензия

Viewer поставляет PixiJS **6.5.10**. В `lib/` нет Spine Web runtime или Spine loader.

Официальные Spine Pixi пакеты, проверенные в `spine-runtimes`, не подходят к текущей версии PIXI напрямую:

| Spine runtime candidate | PIXI requirement |
|---|---|
| `@esotericsoftware/spine-pixi` 4.1.56 | `@pixi/*` `^7.2.4` |
| `@esotericsoftware/spine-pixi-v7` 4.2.121 | `@pixi/*` `^7.2.4` |
| `@esotericsoftware/spine-pixi-v8` 4.2.121 | `pixi.js` `^8.16.0` |

Data version неизвестна, поэтому ни один Spine runtime version не выбран как совместимый со skeleton. Все найденные варианты потребовали бы PIXI 7 или 8. Их интеграция в текущую PIXI 6.5.10 сборку также не проверена.

Официальная Spine Runtimes License от 5 апреля 2025 разрешает интеграцию на условиях Section 2 Spine Editor License Agreement. В противном случае каждый пользователь продукта должен иметь собственную Spine Editor license, а распространяемый продукт должен включать license и copyright notice. Владелец подтвердил действующую лицензию для локальной разработки. Файл и ключ лицензии не запрашивались. Core readers устанавливались только во временную папку. В Git runtime не добавлялся.

## Результаты playback проверки

| Проверка | Результат |
|---|---|
| Bundle identity по MuMu MD5 | Пройдена для обоих bundles |
| Две SkeletonGraphic ссылки | Подтверждены |
| Loop name и loop flag | `normal`, `1` в обоих слоях |
| Layer order | `B=-80`, `T=-79` по Canvas sorting order |
| Spine binary version | Не установлена. Readers не вернули валидный skeleton |
| Spine core readers | 4.1.56, 4.2.121 и 4.3.15 дали ошибки или пустую структуру |
| Runtime совместимость с данными | Не подтверждена, data version неизвестна |
| Совместимость candidate с текущим PIXI | Прямой official package отсутствует для PIXI 6.5.10 |
| License gate | Владелец подтвердил действующую локальную Spine Editor license |
| Браузерный рендер, 10-секундный loop, screenshot | Не запускались |
| Внешние запросы страницы воспроизведения | Страница не создавалась и не запускалась |

## Рекомендации для единого Viewer

В текущем Viewer нельзя подключать Spine package без решения версионной и лицензионной зависимости. После подтверждения этих условий отдельный renderer mode должен загружать prefab-equivalent композицию из двух Spine skeleton, сохранять порядок `B` под `T`, scale `0.01` и loop `normal`. PIXI upgrade с 6.5.10 требует отдельной проверки текущего Cubism plugin и viewer regressions. Renderer boundary должен позволить Live2D/Cubism и Spine использовать совместимые с каждым форматом runtime.

Минимальный follow-up после подтверждения Spine data version и лицензии — isolated local-only page с этими двумя skeleton, их atlas pages и `normal` loop на 10 секунд. До выполнения двух gates создание runtime page не разрешено рамками ALR-061.

## Источники и команды

- JP skin mapping в [AzurLaneData `ship_skin_template.json`](https://github.com/AzurLaneTools/AzurLaneData/blob/4cca5c2437007b62d30a6235fcfc0c0203231378/JP/ShareCfg/ship_skin_template.json).
- Файловые размеры и MD5 повторно сверены с установленным MuMu `hashes.csv` по двум точным путям `spinepainting/lafei_12` и `spinepainting/lafei_12_res`.
- Spine Pixi packages в [официальном spine-runtimes repository](https://github.com/EsotericSoftware/spine-runtimes/tree/4.2/spine-ts).
- Ожидаемое первое поле skeleton binary подтверждено в [Spine 4.2 `SkeletonBinary.ts`](https://github.com/EsotericSoftware/spine-runtimes/blob/4.2/spine-ts/spine-core/src/SkeletonBinary.ts).
- Условия лицензии в [Spine Runtimes License](https://github.com/EsotericSoftware/spine-runtimes/blob/4.2/LICENSE) и [Spine Editor License](https://esotericsoftware.com/spine-editor-license).
- Версия PIXI подтверждена по banner и `PIXI.VERSION` в `lib/pixi.min.js`.

Проверки выполнены read-only. Игровой аккаунт и экран клиента не использовались. Игровые ресурсы, runtime SDK и APK в Git не добавлялись. Merge не выполнялся.
