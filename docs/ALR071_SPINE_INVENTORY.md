# ALR-071. Инвентаризация SpinePainting в установленном MuMu

Проверка выполнена 22 декабря 2026 на MuMu Player instance 0 с установленным `com.YoStarJP.AzurLane`. Полный построчный результат сохранён в игнорируемом Git файле `assets/spine-inventory.json`.

## Состав MuMu

Из `hashes.csv` прочитаны все пути `spinepainting/`, а каталог `/files/AssetBundles/spinepainting/` сверён с ними read-only через ADB. Манифест содержит **249 prefab bundles** и **239 `_res` bundles**, всего **488** записей. Все 488 имён присутствуют на диске установленного MuMu.

| Состояние bundles | Количество |
|---|---:|
| Prefab bundle в MuMu manifest и на устройстве | 249 |
| `_res` bundle в MuMu manifest и на устройстве | 239 |
| Prefab с одноимённым `_res` | 234 |
| Prefab без одноимённого `_res` | 15 |
| `_res` без одноимённого prefab | 5 |
| Spine bundles, ранее скопированные в host `raw/` | 0 |

Для пяти ресурсных samples, использованных ниже для проверки существующего runtime, локально скопированы только `_res` bundles в ignored `assets/alr071-samples/`. Массового извлечения prefab или всех игровых bundles не выполнялось.

Пятнадцать prefab без совпадающего `_res` имеют имена `2b_2`, `a2_2`, `aersasi_hx`, `bawu_2_hx`, `buleisite_hx`, `dahuangfengii_2_hx`, `digaiteluyin_2_hx`, `feiteliedadi_hx`, `haichou_2_asmr`, `kuangsan_2_hx`, `weizhang_2_hx`, `yingrui_4`, `yuanchou_2_hx`, `yuekegongjue_5`, `zhaohe_4_hx`. Пять ресурсных bundles без одноимённого prefab называются `kafeiji`, `niantub`, `niantut`, `zhibojianb` и `zhibojiant`. Их нельзя автоматически объединять по предполагаемым суффиксам.

## JP skin mapping и типы

Prefab сопоставлялись с текущим JP `ship_skin_template.lua` по точному совпадению имени bundle с полем `prefab` или `painting`. Источник зафиксирован на commit `da6a8e71f5b03136e380a904bd5166f82c9e65e6` проекта AzurLaneLuaScripts.

| Результат точного сопоставления prefab | Количество prefab | Skin records |
|---|---:|---:|
| Одна запись JP | 202 | 202 |
| Несколько записей JP используют prefab | 15 | 30 записей, 23 уникальных skinId |
| Точная запись в текущем JP template не найдена | 32 | 0 подтверждённых по этому источнику |
| **Всего** | **249** | **225 уникальных skinId с точным mapping** |

Пятнадцать общих prefab связываются с несколькими skin records. Для таких случаев машинный отчёт сохраняет все пары shipId/skinId, а не выбирает одну наугад. Например, `tianjinfeng_2` связан с `30119/301191` и `30119/301192`, оба используют один и тот же bundle.

Категория формата устанавливалась по наличию пути в MuMu `spinepainting/`. По ALR-064 подтверждён один специальный Dual-Form partner bundle `jinluhao_4`. Его локальный manifest связывает Dynamic Golden Hind skin `9600032` с partner skin `9600033`. В текущем JP template `jinluhao_4` также записан как prefab skinId `9600033`. Поэтому bundle учтён один раз среди **249 Spine prefab**, с дополнительной ролью Dual-Form partner. Остальные 248 prefab не имеют подтверждённой Dual-Form роли в рассмотренных данных. Поле `shop_dynamic_hx` само по себе не использовалось как признак Spine или Dual-Form.

32 имени без точного совпадения в JP template: `2b_2`, `a2_2`, `aersasi_hx`, `bawu_2_hx`, `buleisite_hx`, `cg_kongxiang_1`, `dahuangfengii_2`, `dahuangfengii_2_hx`, `digaiteluyin_2_hx`, `feiteliedadi_hx`, `haixiao_3_doa`, `i404`, `i404_2`, `i404_3`, `kuangsan_2_hx`, `lafeiii`, `lafeiii_4`, `liekexingdunii`, `na_2_doa`, `paidi_2_doa`, `qiannai_2_doa`, `suweiaitongmengnew`, `weizhang_2_hx`, `xiangdi_2_doa`, `yilisi_2_doa`, `yuanchou_2_hx`, `yuekechengii`, `yuekechengii_2`, `yuekechengii_4`, `yuekechengii_5`, `zhaohe_4_hx`, `zhuzi_2_doa`. Часть похожа на variant, collab или вспомогательные имена, но без точной JP строки и исследования prefab им не присвоен shipId или skinId.

## Уже подготовленные модели

Локально готовы к воспроизведению **2 Spine Viewer model packages**, всего с **3 skeleton layers**. Это Laffey `10117/131172/lafei_12` с двумя слоями и Golden Hind Dynamic partner `960003/9600032/jinluhao_4` с одним слоем. Runtime Spine WebGL `3.8.99` уже находится в локальном ignored `assets/spine-probe/runtime/`. Остальные записи manifest не являются подготовленными Viewer packages, даже если их bundles лежат на MuMu.

Для ALR-071 классификация наличия разделяет сведения. В MuMu manifest находятся 249 prefab и 239 resource bundles. На диске MuMu доступны те же 488 файлов. В host `raw/` оригинальные Spine bundles отсутствуют. В готовых локальных Viewer packages есть два уже проверенных модели, Laffey и Golden Hind.

## Проверка существующего runtime

Выборочные `_res` bundles прочитаны UnityPy по одному. Skeleton data проверены локальным существующим Spine WebGL 3.8 runtime через его `SkeletonBinary` parser. Бинарный parser успешно прочитал все восемь skeleton и определил версию 3.8.99.

| Prefab | JP shipId / skinId | Skeleton | Bones / slots | Проверка |
|---|---|---:|---|---|
| `geliqiya_3` | 60306 / 603062 | 1 | 290 / 103 | Spine 3.8.99 parsed; `normal` 11.17 s, `touch` 4.73 s |
| `kewei_5` | 20705 / 207054 | 2 | 302 / 172 и 5 / 4 | Оба Spine 3.8.99 parsed; `normal` 24.07 s |
| `tianjinfeng_2` | 30119 / 301191 и 301192 | 5 | 130/44, 472/390, 131/12, 453/162, 330/209 | Все Spine 3.8.99 parsed; `normal` 33.33 s |

Это проверка формата и совместимости данных с parser существующего runtime. Рендеринг этих трёх пакетов в Viewer не заявляется, поскольку они не импортировались в Viewer. Tianjin bundle важен как пример более чем двух слоёв. Его five-layer композицию следует проверить при пилотном импорте, включая порядок слоёв из prefab и раздельное назначение atlas pages. В других sampled случаях количество skeleton соответствует числу skeleton TextAssets, но это не заменяет проверку всех prefab Canvas/SkeletonGraphic bindings.

## Рекомендации для ALR-072

Предлагаются три пилотные модели. Они имеют точное JP соответствие, доступную в MuMu prefab/resource пару и прошли binary parse проверку runtime 3.8.99.

| Приоритет | Корабль | shipId / skinId | Prefab | Слои | Основание |
|---:|---|---|---|---:|---|
| 1 | Gorizia | 60306 / 603062 | `geliqiya_3` | 1 | Простой baseline, небольшая структура, один skeleton |
| 2 | Kewei | 20705 / 207054 | `kewei_5` | 2 | Проверка наложения двух слоёв и порядка отрисовки |
| 3 | Tianjin Wind | 30119 / 301191 | `tianjinfeng_2` | 5 | Проверка многослойной композиции; тот же prefab также относится к skinId `301192` |

## Данные и ограничения

Манифест bundles прочитан из MuMu `/sdcard/Android/data/com.YoStarJP.AzurLane/files/hashes.csv`. Device directory listing сверена для `AssetBundles/spinepainting/`. JP metadata взята из AzurLaneLuaScripts commit `da6a8e71f5b03136e380a904bd5166f82c9e65e6`, файл `JP/sharecfgdata/ship_skin_template.lua`. Ранее проверенные Laffey и Golden Hind использованы как локальные baseline и повторно не исследовались.

Содержимое 249 prefab bundles и 234 парных `_res` bundles массово не извлекалось. Без чтения каждого prefab неизвестны точный SkeletonGraphic count, sorting order и resource binding для большинства записей. Наличие имени в manifest подтверждает предусмотренный файл, а запись в device directory подтверждает его локальное наличие на MuMu. Эти факты не подтверждают, что каждая пара самодостаточна для Viewer.

Runtime `3.8.99` подтвердил парсинг выбранных skeleton. Следующий этап должен проверить visual composition и attachment atlas binding для пилотных пакетов. Большие TextAsset могут сильно раздуваться при UnityPy представлении как строка. Например, `yunlong_2.skel` декодируется примерно в 84.5 млн символов, поэтому binary recovery потребует отдельного контроля памяти. В machine report этот prefab оставлен в общем инвентаре, но он не выбран в пилот.

`assets/spine-inventory.json` содержит по каждой из 249 prefab записей: manifest bytes и MD5 обоих bundle, наличие на MuMu, наличие точной JP metadata связи, список всех skinId при общих prefab и пометку Dual-Form partner. Machine report и исходные manifest copies остаются локальными в ignored `assets/`.
