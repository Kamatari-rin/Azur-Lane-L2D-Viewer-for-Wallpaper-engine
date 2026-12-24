# ALR-081. JP static batch runner

Ветка создана от `main` после merge PR #39. Добавлен `tools/run_jp_static_batches.py`, который использует существующий ALR-080 importer для discovery, revision validation, recovery, receipt merge и PNG reuse.

Runner автоматически сравнивает ALR-078 plan с текущим catalog и валидными локальными PNG, исключает Dynamic/Live2D/Spine/DualForm и неподтверждённые Dock groups, строит последовательные batches по 20 skinId и ограничивает apply значением `--max-skins` до 60. `--max-skins` сам по себе не включает запись. Только явный `--apply --max-skins N` изменяет файлы, остальные режимы read-only. Общий PID lock координируется с прямым ALR-080 importer и устанавливается до чтения catalog. Отдельный ignored report записывается после каждой завершённой партии в `assets/alr081-static-batch-report.json`.

ALR-080 receipt другой JP revision не используется. Для этого runner выбран отдельный `assets/alr081-static-import-receipt.json`. `--accept` не выполняется, Dock cards не изменяются.

## Реальный пилот

План был обновлён без `--accept`, когда revision изменился с `b9e3942b173b3c503dc0547882060918dcedce26` на `7afd42767a7603c567c4901aa6bb70637341e307`.

Проведён ограниченный пилот из 40 новых static skinId в двух batches по 20. Один SSL failure был повторён отдельной партией. Валидные PNG из первой партии повторно не скачивались. Inventory report разделяет `eligible`, `alreadyPrepared`, `excluded` и `pending`, включая imagePath и hash когда они есть в catalog.

| skinId | shipId |
| --- | --- |
| 201151 | 20115 |
| 201190 | 20119 |
| 201191 | 20119 |
| 201355 | 20135 |
| 201400 | 20140 |
| 201401 | 20140 |
| 202042 | 20204 |
| 202352 | 20235 |
| 202370 | 20237 |
| 202371 | 20237 |
| 202380 | 20238 |
| 202381 | 20238 |
| 202382 | 20238 |
| 203141 | 20314 |
| 204035 | 20403 |
| 205075 | 20507 |
| 205162 | 20516 |
| 206074 | 20607 |
| 207122 | 20712 |
| 231211 | 20121 |
| 237031 | 20703 |
| 299035 | 29903 |
| 299052 | 29905 |
| 299061 | 29906 |
| 299062 | 29906 |
| 301043 | 30104 |
| 301190 | 30119 |
| 301191 | 30119 |
| 301192 | 30119 |
| 301296 | 30129 |
| 303210 | 30321 |
| 304090 | 30409 |
| 304091 | 30409 |
| 304092 | 30409 |
| 305103 | 30510 |
| 305170 | 30517 |
| 307053 | 30705 |
| 307152 | 30715 |
| 307162 | 30716 |
| 317030 | 31703 |

Итог подтверждённых ресурсов составил 40 imported, 0 reused и 1 initial failed attempt. `307162` успешно завершён retry-партией. Receipt содержит 40 records, а report сохраняет историю ошибки и retry.

## Проверки

- runner tests покрывают dry-run, выбор skinId, lock conflict, batch split, valid PNG reuse и partial errors
- полный Python suite
- `git diff --check`
- Edge smoke через `PYTHONPATH=. python assets/alr068-edge-smoke.py`

Импорт всех 208 записей не запускался.
