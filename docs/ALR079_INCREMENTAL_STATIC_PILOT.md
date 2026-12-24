# ALR-079. Incremental JP static painting pilot

Ветка `codex/alr-079-incremental-static-pilot` начата от merge PR #37 на актуальном `main`.

Реализован `tools/import_jp_static_incremental.py`. Инструмент читает JSON-план ALR-078, принимает адресные `--skin-ids`, ограничивает пилот пятью записями, работает в dry-run по умолчанию и загружает ресурсы только с `--apply`. Для изображений используются существующие `request_bytes`, `valid_image` и `merge_catalog`. Валидные локальные PNG переиспользуются. Каждый файл записывается атомарно. При ошибке записи PNG, каталога или receipt прежние файлы восстанавливаются, поэтому успешный receipt не остаётся после неуспешного импорта.

Импорт ограничен статическими строками с `skin_type=-1/0` и `spine_use_live2d=0`. Явные признаки Dynamic, Live2D, Spine и DualForm отклоняются. Нормализованный ALR-078 JSON не содержит полного animation inventory, поэтому этот пилот не пытается реконструировать или импортировать такие ресурсы. Голоса, восстановленные WAV, Spine/Cubism metadata и все ранее подготовленные skins сохраняются через `merge_catalog(..., images_only=True)` и восстановление существующей записи перед записью изображения. Ship group должен присутствовать в `assets/dock-source/ships-JP.json`, а новая группа получает имя только из подтверждённой Dock metadata. `--accept` инструмент не выполняет.

## Реальный пилот

Первый запуск с `--apply` скачал 5 PNG. Повторный запуск не скачал их повторно и переиспользовал 5 валидных локальных файлов.

| shipId | skinId | painting |
| --- | --- | --- |
| 10126 | 101267 | `aierdeliqi_9` |
| 10148 | 101482 | `yinggelahan_3` |
| 10153 | 101532 | `mile_3` |
| 10156 | 101561 | `kelaite_2` |
| 10157 | 101571 | `halisen_2` |

Receipt записан в `assets/alr079-static-import-receipt.json`. В нём присутствуют точные `shipId`, `skinId` и `preparedResourcePath`. Последующие партии добавляются в `batches`, а `records` остаётся накопительным списком с заменой повторно импортированного skin по паре shipId/skinId. Receipt успешно прошёл `plan_jp_library_update.validate_import_receipt` с текущим ALR-078 планом и каталогом.

## Проверки

- `python -m unittest tests.test_import_jp_static_incremental -v` — 4 теста
- fault-injection и negative-path tests импортёра — 8 тестов
- Полный Python suite — выполнен без ошибок
- `git diff --check` — без ошибок
- Edge smoke — `PYTHONPATH=. python assets/alr068-edge-smoke.py`, 5/5 сцен открыты в Edge

Пилот не импортировал голоса, Dock portraits, Cubism или Spine и не запускал массовую загрузку остальных записей плана.

\r\n
