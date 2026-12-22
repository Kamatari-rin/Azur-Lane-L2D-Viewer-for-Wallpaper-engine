# ALR-068. Пилот Cubism Live2D и пакетная проверка

PR #25 объединён. Работа начата от актуального main. Пилот охватывает пять точно сопоставленных JP skin records. Все пять пакетов уже были полностью подготовлены существующим JP/Nagami importer в локальном ignored assets/. Повторное получение публичных файлов не потребовалось. MuMu использован для сверки имён и контрольных MD5 bundle.

## Набор

| Корабль | skinId | JP name | Prefab | Пакет | Текстуры | Motion groups/files | MOC bytes |
|---|---:|---|---|---|---:|---:|---:|
| ナポリ | 699021 | ドリーミィナイト | nabulesi_2 | napoli_dreamy_night | 1 | 60/60 | 3,727,104 |
| 樫野 | 319013 | 花咲くラブリーストレイン | jianye_4 | kashino_robust_floral_strings | 2 | 26/26 | 5,033,664 |
| ビスマルク | 405013 | アンパックド・サプライズ | bisimai_4 | bismarck_unpacked_surprise | 2 | 30/30 | 2,776,448 |
| ザラ | 603021 | 水辺の出逢い | zhala_2 | zara_poolside_coincidence | 1 | 15/15 | 1,000,896 |
| ユニコーン | 206033 | 憧れの遊園地？ | dujiaoshou_4 | unicorn_long_awaited_date | 1 | 14/14 | 788,480 |

## Повторяемый импорт и проверка

get_skin.py умеет безопасно загружать JP/Nagami пакеты, пропускать законченные файлы и сохранять изменённые без перезаписи. ALR-068 переиспользует существующие пакеты в assets/ и добавляет узкий проверяющий манифест. Команда не скачивает и не переписывает игровые ресурсы. Она проверяет skinId, shipId, JP origin marker, prefab, оба локальных каталога, текстуры, MOC3, physics v3 и все JSON motion.

Результат сохраняется в игнорируемом assets/cubism-pilot-report.json. В нём фиксируются статус и SHA-256 MOC3 и physics. При уже существующем изменённом отчёте команда останавливается, не перезаписывая его.

```powershell
python prepare_cubism_pilot.py
python prepare_cubism_pilot.py --check
```

Оба запуска дали 5 готовых пакетов и 0 ошибок. Все motion-ссылки разрешаются. dock-catalog.json регистрирует правильные shipId, skinId и folders. static-skin-catalog.json содержит совпадающие JP названия и animationPrefab. Ресурсы не потребовали копирования из MuMu, потому что полные пакеты уже были доступны в Nagami-импорте.

| Prefab | MuMu bundle MD5 |
|---|---|
| nabulesi_2 | d57ba6cfd108b6cc907491d963a32207 |
| jianye_4 | 8806f14331bd2704789bd27736b4106c |
| bisimai_4 | 1f1e40e5bde2e6a67a4b5a05cad40388 |
| zhala_2 | a81a463368729184a42fb2b798a8a364 |
| dujiaoshou_4 | 80a2da73d6158e1521032f6651ac1ea8 |

MD5 каждого bundle совпал с hashes-live2d.csv.

## Edge

В Microsoft Edge через loopback Viewer вызван selectUnifiedSkin для каждого из пяти skinId. Проверены папка модели, Core parameter и drawable counts, список движений, idle, физика и canvas. Для каждой модели JP Quotes содержали 27 кнопок.

| skinId | Параметры | Drawables | Motion manager | Idle | Physics | Quotes |
|---:|---:|---:|---:|---|---|---:|
| 699021 | 476 | 970 | 60 groups | Да | Да | 27 |
| 319013 | 347 | 1146 | 26 groups | Да | Да | 27 |
| 405013 | 383 | 849 | 30 groups | Да | Да | 27 |
| 603021 | 181 | 301 | 15 groups | Да | Да | 27 |
| 206033 | 248 | 366 | 14 groups | Да | Да | 27 |

Обычные JP painting и Quotes остались в каталоге. Импортированные скины уже зарегистрированы в Dock, поэтому действующие избранное и выбор ★ используют тот же skinId и folder.

## Неподдержанные файлы и тесты

Все пять моделей прошли проверку пакета и загрузку в Edge. Существующий Unity AnimationClip decoder ALR-016 при отдельной диагностике raw MuMu bundle отвергал часть клипов из-за неполного покрытия каналов модели. В пилот подключены проверенные Nagami motion JSON, поэтому сырые клипы с неизвестными binding не подменяют воспроизводимые анимации.

python -m unittest tests/test_cubism_pilot.py прошёл 3 теста, включая неверный skinId, отсутствие idle и неподдержанную physics version. python -m unittest discover -s tests прошёл 55 тестов. node --test tests/*.test.cjs прошёл 47 тестов. Повторная проверка набора сохранила те же пять результатов.

Bundles, MOC3, текстуры и SDK остались в ignored assets/. Файлы игры и аккаунт не изменялись.
