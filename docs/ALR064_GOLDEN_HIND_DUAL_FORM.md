# ALR-064. Golden Hind Live2D и Dynamic в едином Viewer

Дата проверки: 22 декабря 2026. Работа выполнена от актуального `origin/main` после PR #21.

## Результат

Golden Hind `The Pale Phantom's Smile` теперь остаётся одним элементом skin list с `skinId=9600032`, но имеет два режима отображения.

- Режим по умолчанию использует существующий Cubism Live2D package `jinluhao_3`.
- Переключатель `Live2D / Dynamic` запускает partner Spine package `jinluhao_4`.
- Dynamic запускает только подтверждённую циклическую анимацию `normal`.
- `changeBlack`, `change_out` и `touch_*` в Viewer не маршрутизируются.
- Повторное выключение переключателя уничтожает Spine renderer и снова загружает Live2D.
- При отсутствии локальных Spine файлов, runtime или WebGL выполняется возврат к Live2D.

Laffey `131172` продолжает использовать прежний двухслойный SpinePainting adapter без изменения PIXI или Cubism пути.

## Реализованные изменения

### Spine descriptor

`js/spine-painting-adapter.js` теперь принимает descriptor. Descriptor задаёт список слоёв, имя animation, loop, binary scale и камеру.

| Descriptor | Layers | Scale | Animation |
|---|---:|---:|---|
| Laffey | `lafei_12B`, `lafei_12T` | `1` | `normal`, loop |
| Golden Hind | `jinluhao_4` | `0.01` | `normal`, loop |

Golden Hind получает `SkeletonBinary.scale=0.01`, как в Unity `SkeletonDataAsset`. Для одного skeleton камера подбирается по его world bounds. Для Laffey сохраняется ранее проверенная камера и порядок B → T.

### Unified Viewer

`js/main.js` классифицирует установленный skin `9600032` как `dual`, не создавая второй элемент каталога. В skin rail добавлен badge `Live2D / Dynamic`. Текущее предпочтение сохраняется в `spineAnimationEnabled_9600032`, отдельно от Laffey `spineAnimationEnabled_131172`.

При включении Dynamic Viewer:

1. останавливает Cubism ticker и уничтожает текущий model;
2. создаёт один Spine canvas и загружает descriptor Golden Hind;
3. скрывает PIXI canvas, сохраняя общую оболочку Viewer, quotes, японскую озвучку и subtitles;
4. показывает `normal` loop после успешного завершения загрузки.

При выключении Dynamic Viewer:

1. отменяет RAF и освобождает Spine AssetManager и WebGL renderer;
2. удаляет Spine canvas;
3. снова вызывает обычный `loadCharacter('golden_hind_the_pale_phantom_s_smile')`;
4. восстанавливает Cubism model и voice/subtitle state.

После восстановления Cubism форма не скрывает переключатель. Его visibility принадлежит `dual` skin, а не текущему renderer, поэтому формы можно менять повторно без выбора skin заново.

Переходы к другому skin и в Dock проходят через существующий `stopSpinePainting` и `clearModelForStaticView`. Каждая смена skin, формы и Dock увеличивает `viewerGeneration`. Adapter callbacks и завершение загрузки Cubism проверяют этот token вместе с текущей ссылкой на adapter/session, поэтому старый adapter не может активироваться после смены состояния.

Перед каждым переходом формы вызываются `stopCurrentAudio()` и `clearQuotePlayback()`. Это останавливает старый Audio, очищает subtitle и progress state. Старые audio callbacks отбрасываются проверкой `this.currentAudio === audio`, а смена `voiceSession` инвалидирует асинхронные voice/controller callbacks.

## Локальные ресурсы

Ресурсы подготовлены из временной копии ALR-063 в игнорируемый каталог:

```text
assets/spine-probe/jinluhao_4/
```

Состав:

| Файл | Размер |
|---|---:|
| `jinluhao_4.skel.bytes` | 3,148,255 bytes |
| `jinluhao_4.atlas` | 27,728 bytes |
| `jinluhao_4.png` | 4096x4096 RGBA8888 |
| `jinluhao_42.png` | 4096x4096 RGBA8888 |
| `jinluhao_43.png` | 4096x4096 RGBA8888 |
| `manifest.json` | descriptor для локального Viewer |

Исходные bundles MuMu из ALR-063 имели следующие значения:

| Bundle | Размер | MD5 |
|---|---:|---|
| `spinepainting/jinluhao_4` | 38,126 bytes | `8b463ff8dc41d115faa92529d5ac4b17` |
| `spinepainting/jinluhao_4_res` | 20,562,248 bytes | `b660f3f9bf83e06e496545a63516ada5` |

Исходные bundles и временный каталог не изменялись. `manifest.json` содержит только имена файлов и проверенный descriptor. Все файлы под `assets/` игнорируются Git.

## Проверки браузера

Edge запускался через локальный сервер `127.0.0.1`. Для проверки масштаба использовалась эмуляция 2560x1440 CSS px и DPR 1.5.

| Проверка | Результат |
|---|---|
| Golden Hind Live2D | Cubism model загружен, skin mode `dual` |
| Golden Hind Dynamic | один Spine canvas, `Spine 3.8.99 · normal loop`, adapter активен |
| Dynamic → Live2D | model восстановлен, adapter отсутствует |
| Пять последовательных включений/выключений | после цикла один Cubism model, 0 Spine canvas |
| Быстрое переключение до окончания загрузки | stale adapter не появился повторно |
| Переход в Dock | 0 Spine canvas, 0 активного adapter, 0 model |
| DPR 1.5 | Spine canvas 3840x2160 backing pixels |
| Внешние запросы | 0 |
| Failed network requests | 0 |
| JavaScript exceptions | 0 |
| Laffey `131172` | существующий adapter и `normal` loop сохранились |

Измеренные параметры Golden Hind при `SkeletonBinary.scale=0.01`:

| Параметр | 2560x1440 / DPR 1.5 | 1366x768 / DPR 1 |
|---|---:|---:|
| skeleton bounds | `40.032 x 70.442` | `40.032 x 70.442` |
| bounds center | `(1.175, -15.291)` | `(1.175, -15.291)` |
| camera position | `(1.175, 15.291)` | `(1.175, 15.291)` |
| camera zoom | `0.01479` | `0.04160` |
| canvas backing size | `3840 x 2160` | `1366 x 768` |

Camera Y инвертируется из-за системы координат Spine WebGL. Zoom вычисляется из bounds и viewport, затем умножается на descriptor factor `0.42`. Это измеренное fit решение сохраняет пропорции и выводит сцену в центральную область Viewer.

В отдельном Edge прогоне после пяти циклов состояние было `model=true`, `adapter=false`, `canvases=0`. После перехода в Dock `model=false`, `adapter=false`, `canvases=0`.

Физическая панель LG C3 в среде проверки не подключалась. Результат для Windows 150% подтверждён через DPR 1.5 и backing size, а параметры конкретной панели и overscan не измерялись.

## Автоматические проверки

Пройдены все Node tests:

```text
45 tests passed, 0 failed
```

Добавлены проверки на:

- загрузку одного Golden Hind skeleton;
- путь `jinluhao_4.skel.bytes` и `jinluhao_4.atlas`;
- binary scale `0.01`;
- loop `normal`;
- сохранение одного unified catalog entry и режима `dual`.

Python `unittest discover -s tests -p 'test_*.py'`:

```text
47 tests OK
```

Также выполнены `node --check js/main.js`, `node --check js/spine-painting-adapter.js` и `git diff --check`.

## Ограничения и лицензия

Реализована только базовая форма Dynamic. Игровые переходы `changeBlack`, Spine `change_out`, touch animation и синхронизация их voice callbacks намеренно не подключались. Cubism остаётся источником японской озвучки и subtitles при переключении формы.

Используется ранее проверенный локальный официальный Spine WebGL runtime 3.8.99. Пользователь подтвердил действующую Spine Editor license для локальной разработки. Условия публичного распространения runtime должны быть проверены отдельно. Runtime, license и игровые файлы не отслеживаются Git.

## Изменённые файлы

- `index.html` — подпись переключателя формы.
- `js/main.js` — dual-form classification, переключение и fallback Golden Hind.
- `js/spine-painting-adapter.js` — descriptor и масштаб Golden Hind.
- `tests/spine-painting-adapter.test.cjs` — Golden Hind descriptor regression.
- `tests/spine-viewer-integration.test.cjs` — unified catalog regression.
- `docs/ALR064_GOLDEN_HIND_DUAL_FORM.md` — этот отчёт.

Spine assets находятся только под игнорируемым `assets/` и не входят в commit.
