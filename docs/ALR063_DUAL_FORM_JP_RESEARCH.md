# ALR-063. Исследование Dual-Form скинов Azur Lane JP

Дата проверки: 22 декабря 2026. Исследование выполнено от `origin/main` после merge PR #20. Проверены актуальная JP-карта скинов, установленный в MuMu клиент `com.YoStarJP.AzurLane` и две выбранные UnityFS bundles Golden Hind. Файлы клиента читались через ADB только для чтения. Игровые файлы, runtime и SDK в репозиторий не добавлялись.

## Краткий результат

Golden Hind `The Pale Phantom's Smile` использует пару форм. Live2D-форма имеет `skinId=9600032`, `painting/prefab=jinluhao_3`. Её partner имеет `skinId=9600033` и `viewer=spine` в `changeSkin`. В установленном клиенте partner не назван числовым ID. Его фактические bundles находятся под prefab `spinepainting/jinluhao_4` и `spinepainting/jinluhao_4_res`.

Partner является обычным SpinePainting-пакетом Unity. В `_res` находятся один бинарный skeleton, один atlas и три страницы текстур. Skeleton успешно читается официальным Spine WebGL runtime 3.8.99. Формат и версия совпадают с Laffey из ALR-061/062, поэтому отдельный runtime для Golden Hind не требуется.

Обратный переход из Spine в Live2D не записан как отдельный partner metadata record в опубликованной карте. Подтверждён только входной контракт, принадлежащий Live2D-форме. Поэтому реализация должна считать переход частью общего state machine игры и завершать partner при выборе исходного Live2D skin, возврате в Dock или смене корабля. Сам Spine-файл не доказывает, что он самостоятельно выбирает Live2D-форму.

## Источники и ограничения

- JP mapping: [`data.nagami.moe/live2d/JP/l2d_mapping.json`](https://data.nagami.moe/live2d/JP/l2d_mapping.json), запрошен 22 декабря 2026.
- Установленный MuMu instance `0`, ADB serial `192.168.1.149:5555`, пакет `com.YoStarJP.AzurLane`.
- Манифест `/sdcard/Android/data/com.YoStarJP.AzurLane/files/hashes.csv`.
- Unity bundles извлечены только для двух Golden Hind путей во временный каталог `%TEMP%\alr063-golden-hind\`. Каталог находится вне Git.
- Полная коллекция и APK не копировались. Root, `su`, изменение клиента и обход защиты не использовались.

## Актуальные метаданные Golden Hind

| Поле | Значение |
|---|---|
| ship group | `960003` |
| Live2D skinId | `9600032` |
| Live2D prefab | `jinluhao_3` |
| Название | `The Pale Phantom's Smile` / `微笑む怪談の金鹿様` |
| tags | `change`, `live2d`, `bg` |
| partner skinId | `9600033` |
| partner viewer | `spine` |
| transition | `changeBlack` |
| state | `4` |
| finishDelay | `0.5` s |
| delayIn | `null` |
| hideShop | `true` |

Актуальная запись содержит:

```json
"changeSkin": {
  "kind": "change",
  "group": "960003",
  "index": 2,
  "next": "9600033",
  "state": 4,
  "transition": "changeBlack",
  "finishDelay": 0.5,
  "partner": { "viewer": "spine", "key": "9600033" }
}
```

`9600033` не является отдельной записью в `l2d_mapping.json`. Сопоставление partner ID с `jinluhao_4` подтверждается совместно тремя признаками. Это следующий skin ID той же группы, имя prefab присутствует в текущем `hashes.csv`, а bundle содержит SpinePainting-компоненты и данные Golden Hind. Числовой ID не используется как имя файла.

## Найденные bundles и структура

| Bundle | Размер | MD5 из `hashes.csv` | Назначение |
|---|---:|---|---|
| `spinepainting/jinluhao_4` | 38,126 bytes | `8b463ff8dc41d115faa92529d5ac4b17` | prefab |
| `spinepainting/jinluhao_4_res` | 20,562,248 bytes | `b660f3f9bf83e06e496545a63516ada5` | skeleton, atlas, textures, materials |

Оба файла имеют заголовок UnityFS и Unity version `2022.3.51f1`.

### Prefab bundle

В prefab найден корневой GameObject `jinluhao_4`, несколько Canvas/Renderer и компоненты Spine Unity. Ключевой компонент имеет script `Spine.Unity.SkeletonGraphic` и следующие значения:

| Поле | Значение |
|---|---|
| `skeletonDataAsset` | ссылка на `jinluhao_4_SkeletonData` |
| `initialSkinName` | пусто, используется `default` |
| `startingAnimation` | `normal` |
| `startingLoop` | `1` |
| `timeScale` | `1.0` |
| `freeze` | `0` |
| `updateWhenInvisible` | `3` |

В prefab также присутствуют `ParticleSystem`, `NoDrawingGraphic`, hit area и объекты интерактивных областей `touch_body`, `touch_head`, `touch_special`, `touch_special_2`, `touch_special_normal`. Это Unity-сцена и маршрутизация событий, а не дополнительные Spine skeleton. Обнаружен один `SkeletonGraphic` с одной ссылкой на `SkeletonDataAsset`.

### Resource bundle

В `_res` найдены:

- `SkeletonDataAsset: jinluhao_4_SkeletonData`.
- `SpineAtlasAsset: jinluhao_4_Atlas`.
- TextAsset `jinluhao_4.atlas` размером 27,728 bytes.
- TextAsset `jinluhao_4.skel` размером 3,148,255 bytes.
- Три `Texture2D`, каждая 4096x4096, RGBA8888.
- Три страницы, на которые ссылается atlas: `jinluhao_4.png`, `jinluhao_42.png`, `jinluhao_43.png`.

`SkeletonDataAsset` имеет `scale=0.01`, одну atlas-ссылку, пустые массивы `fromAnimation`/`toAnimation`/`duration` и `defaultMix=0`. Это не подтверждает автоматический crossfade между Live2D и Spine.

Временные SHA-256 для проверки повторного исследования:

| Файл | SHA-256 |
|---|---|
| `jinluhao_4.atlas` | `28fc74cbca4f2d26ea1057d06c9a627cc46fd35cf17bbeb517d401bef7d3bc68` |
| `jinluhao_4.skel` | `e291d8708789f517e7fe15e140d936a6f0f0e72faee354725c4afbf9a985979` |
| `jinluhao_4.png` | `c387283a8d4746db51ffa31070dad74dd08dcbb5dfd53cf45ed92cecc89c4a3a` |
| `jinluhao_42.png` | `9bc4774c80f4c1b92ef0ddfa10a5d8c46d222f995aa42dd289a23e4b7a0e7f82` |
| `jinluhao_43.png` | `17643be1c47c1bd06ebddd7afbd191da6fbdd4da7e6256501f8af9e2232cfc0e` |

## Spine format and playback data

Первые байты `.skel` содержат строку версии `3.8.99`. Файл прочитан через тот же официальный Spine WebGL runtime 3.8, который использовался в ALR-061 и ALR-062. Полученные данные:

| Показатель | Значение |
|---|---:|
| Spine data version | **3.8.99** |
| bones | **829** |
| slots | **334** |
| skins | `default` |
| IK constraints | 7 |
| transform constraints | 23 |
| path constraints | 11 |

Список анимаций:

| Анимация | Длительность | Цикл из prefab |
|---|---:|---|
| `normal` | 13.333333 s | да, `startingLoop=1` |
| `login` | 6.666667 s | не задано |
| `change_out` | 6.666667 s | не задано |
| `touch_body` | 7.000000 s | не задано |
| `touch_head` | 10.333333 s | не задано |
| `touch_special` | 16.666667 s | не задано |
| `touch_special_2` | 6.666667 s | не задано |
| `touch_special_normal` | 13.333333 s | не задано |
| `1` ... `9` | 0 s | не задано |

`normal` можно зациклить в браузере тем же вызовом `AnimationState.setAnimationWith(0, normal, true)`, что уже работает для Laffey. `change_out` присутствует в Spine-сцене, однако его роль в возврате к Live2D не подтверждена. Название указывает на возможную выходную фазу, но не заменяет игровую state machine.

### Совместимость runtime

Golden Hind и Laffey используют Spine data `3.8.99`. Поэтому локальный Spine WebGL runtime 3.8.99 совместим с обоими пакетами. Runtime 4.x, проверенный в ALR-061, не является подходящей заменой для этих данных. Основной Viewer использует PIXI 6.5.10, а ALR-062 применяет Spine WebGL напрямую через отдельный canvas. Для Golden Hind можно переиспользовать этот renderer boundary без обновления PIXI.

Локальное использование runtime опирается на ранее подтверждённую пользователем Spine Editor license и локальный файл официальной Spine Runtimes License. Runtime и license находятся в игнорируемом каталоге `assets/spine-probe/runtime/` и не входят в этот коммит. Публичное распространение Viewer требует отдельной проверки условий лицензии для каждого способа поставки runtime.

## Другие подтверждённые Dual-Form записи

В таблице приведены пары из текущей JP mapping. Наличие bundle проверялось строками `hashes.csv`, без копирования ресурсов.

| Live2D skin | prefab | partner skin | partner prefab в клиенте | transition | delayIn | bundles в manifest |
|---:|---|---:|---|---|---:|---|
| `107102` | `yuekechengii_3` | `107103` | `yuekechengii_4` | `yuekechengII4` | `null` | да, prefab + `_res` |
| `304091` | `antu_2` | `304092` | `antu_3` | `changeBlack` | `null` | да, prefab + `_res` |
| `399062` | `siwanshi_3` | `399063` | `siwanshi_4` | `null` | `null` | да, prefab + `_res` |
| `499023` | `feiteliedadi_4` | `499024` | `feiteliedadi_5` | `changeBlack` | `null` | да, prefab + `_res` |
| `503011` | `jianwu_2` | `503012` | `jianwu_3` | `jianwu3c` | `null` | да, prefab + `_res` |
| `705022` | `suweiaitongmeng_3` | `705023` | `suweiaitongmeng_4` | `changeBlack` | `9` | да, prefab + `_res` |
| `901073` | `mojiaduoer_4` | `901074` | `mojiaduoer_5` | `changeBlack` | `null` | да, prefab + `_res` |
| `9600032` | `jinluhao_3` | `9600033` | `jinluhao_4` | `changeBlack` | `null` | да, prefab + `_res` |

У всех этих записей общая форма metadata. Различаются переходы, `state`, задержка входа и наличие дополнительных ресурсов. Это подтверждает общий механизм выбора partner, но не доказывает единый layout, количество skeleton или одинаковый набор интерактивных animation names для всех скинов. Каждый partner нужно валидировать по своему prefab и `.skel`.

## Как устроен переход и возврат

1. В Live2D skin mapping `changeSkin.next` указывает partner skin ID.
2. `partner.viewer="spine"` выбирает отдельный renderer.
3. `transition` и `state` описывают переход в игровом слое. Для Golden Hind это `changeBlack`, state `4`, с задержкой завершения 0.5 s.
4. Partner запускается с собственным `SkeletonGraphic` prefab и его `startingAnimation=normal`.
5. В partner присутствует `change_out`, но открытые metadata не содержат записи `9600033`, которая бы явно указывала `next=9600032`.
6. Следовательно, безопасный общий viewer-контракт должен хранить исходный Live2D skin в состоянии handoff, отменять Spine при выборе исходной формы или другой навигации, затем заново загружать исходный Live2D package. `change_out` можно проиграть как локальную фазу перед teardown только после подтверждения его поведения на конкретном скине.

Такой контракт позволяет поддержать разные transition names и delay values, не считая их форматами ресурсов. Он также не требует угадывать, что числовой partner ID совпадает с именем prefab.

## Вывод для единого Viewer

Общий технический механизм реалистичен на уровне:

- metadata adapter, который получает `source skin`, `partner skin`, `viewer`, `transition` и `finishDelay`;
- registry prefab-to-bundle, полученный из локального manifest;
- Spine loader для одного или нескольких `SkeletonGraphic` слоёв;
- lifecycle guard, который не допускает позднюю активацию после смены skin/Dock;
- возврат в сохранённый Live2D source skin после остановки Spine.

Нельзя предполагать одинаковое число skeleton, atlas pages, camera scale или интерактивные animation names. Golden Hind отличается от Laffey одним skeleton и тремя страницами текстур, тогда как Laffey использует два слоя. `SkeletonDataAsset.scale=0.01` должен применяться как свойство пакета, а не как глобальная настройка.

## Небольшая следующая задача

**ALR-063 implementation spike.** Добавить в существующий Spine adapter read-only descriptor только для Golden Hind `9600032` → `9600033`:

1. Зарегистрировать `jinluhao_4` как один Spine layer с локальным `scale=0.01` и исходной камерой, вычисленной из bounds skeleton.
2. Загружать `normal` loop после завершения текущего Live2D transition и показывать partner только при `viewer=spine`.
3. Сохранить исходный `9600032` и при остановке Spine восстановить его Live2D canvas.
4. На первом этапе поддержать только `normal`, `change_out` не связывать автоматически с возвратом.
5. Добавить тесты на вход, выход, смену скина и отмену pending load.

Это небольшое задание не требует новых ресурсов в Git. Для локального запуска нужны временные bundles из `%TEMP%\alr063-golden-hind\` и уже установленный runtime из `assets/spine-probe/runtime/`.

## Защита Git от ресурсов

Проверки перед коммитом должны включать:

```powershell
git check-ignore -v assets/spine-probe/runtime/spine-webgl-3.8.js
git ls-files assets
git diff --check
```

В этот отчёт не включены `.skel`, atlas, PNG, AssetBundles, APK, runtime или license file. Единственный отслеживаемый файл ALR-063 — этот документ.
