# ALR-080. Resumable JP static batch pilot

Ветка создана от `main` после merge PR #38. Импортёр ALR-079 расширен без переписывания базовой загрузки. Теперь он принимает до 20 `skinId`, выполняет dry-run по умолчанию и сохраняет receipt отдельной ревизионной партией в `assets/alr080-static-import-receipt.json`.

Перед обработкой инструмент получает текущий JP Lua revision и targeted rows, сверяет revision с ALR-078 JSON-планом и проверяет поля записи `id`, `ship_group`, `group_index`, `name`, `painting`, `prefab` и `skin_type`. Receipt другой JP revision отклоняется до записи ресурсов. ALR-078 `--accept` не запускается.

Для восстановления между PNG, каталогом и receipt создаётся pending journal. Recovery разрешён только при явном `--apply` или отдельном `--recover`. Перед восстановлением проверяются все target paths, traversal, backup paths и SHA-256 резервных файлов. Dry-run не изменяет journal и файлы, а только сообщает о незавершённой транзакции. При следующем разрешённом recovery журнал восстанавливает прежние файлы и удаляется. После подтверждённой записи receipt валидные локальные PNG переиспользуются. Ошибка отдельного изображения попадает в `failed` текущей партии, а успешные записи продолжают импорт. В `records` receipt попадают только подтверждённые ресурсы.

Статический пилот принимает только rows с `skin_type=-1/0`, без Spine/DualForm/явного Dynamic или Live2D metadata. Targeted Lua rows с `l2d_animations` также отклоняются. Голоса, WAV, Dynamic/Spine/Cubism records и metadata уже существующих кораблей сохраняются через существующий `merge_catalog`. Новая ship-группа получает имя только из подтверждённой Dock metadata. Dock cards инструмент не изменяет.

## JP revision

Сохранённый план ALR-078 имел revision `52da82435af1235b8b6be0e5debec5dfc75896be`. Проверка ALR-080 обнаружила более свежий revision `b9e3942b173b3c503dc0547882060918dcedce26`. План был обновлён обычным запуском `plan_jp_library_update.py`, без `--accept`.

## Реальный пилот

Партия из 20 static skinId была ограничена новыми записями ALR-078 и пятью уже валидными ресурсами ALR-079 для проверки повторного запуска.

| skinId | shipId | результат первой партии |
| --- | --- | --- |
| 101267 | 10126 | reused |
| 101482 | 10148 | reused |
| 101532 | 10153 | reused |
| 101561 | 10156 | reused |
| 101571 | 10157 | reused |
| 101560 | 10156 | imported |
| 101570 | 10157 | imported |
| 101580 | 10158 | imported |
| 101581 | 10158 | imported |
| 102332 | 10233 | failed, timeout, затем успешно повторён отдельной партией |
| 102360 | 10236 | imported |
| 102361 | 10236 | imported |
| 102362 | 10236 | imported |
| 103092 | 10309 | imported |
| 103122 | 10312 | imported |
| 107104 | 10710 | imported |
| 107201 | 10720 | imported |
| 107225 | 10722 | imported |
| 137090 | 10709 | imported |
| 201150 | 20115 | imported |

Итог первой партии составил 14 скачанных, 5 reused и 1 failed. `102332` был успешно завершён повторным запуском. Receipt содержит 20 подтверждённых records, две успешные batches и failed history первой попытки. ALR-078 `validate_import_receipt` подтвердил все 20 записей. Для каждой партии с ошибками отдельный ignored summary записывается в `assets/alr080-static-run-summary.json` и не смешивается с receipt.

## Проверки

- `python -m unittest tests.test_import_jp_static_incremental -v` — тесты batch limit, source revision, network/PNG failures, repeat run и восстановления после PNG/catalog/receipt interruption
- полный Python suite
- `git diff --check`
- `PYTHONPATH=. python assets/alr068-edge-smoke.py` — 5/5 сцен Edge smoke

Импорт всех 208 записей не запускался.
