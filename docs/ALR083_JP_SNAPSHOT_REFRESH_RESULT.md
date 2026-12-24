# ALR-083. JP snapshot refresh result

Ветка создана от актуального `main` после merge PR #41. Исходный ALR-078 JSON plan имел JP revision `7afd42767a7603c567c4901aa6bb70637341e307`. Предыдущий ignored plan сохранён в `assets/alr078-jp-library-update-plan.previous-20261225.json`. Обычный запуск `tools/plan_jp_library_update.py` без `--accept` создал новый план revision `6f1d9711eb56a9f76810d5cc150baa5f1beca006`. Baseline не создан и не изменён.

Старые receipts остались без изменений. ALR-079 revision `52da82435af1235b8b6be0e5debec5dfc75896be`, ALR-080 revision `b9e3942b173b3c503dc0547882060918dcedce26` и ALR-081 revision `7afd42767a7603c567c4901aa6bb70637341e307` подтверждения в ALR-083 receipt не переносились.

## Сверка оставшихся 37 skinId

Сопоставлены старый план и свежий JP plan по `ship_group`, `id`, `painting` и `skin_type`. Все 37 записей unchanged, удалённых и изменённых записей нет. Все 37 по свежему plan остались Dock-confirmed static records. Динамические и неподтверждённые записи не попали в импорт.

- unchanged — 37
- changed — 0
- removed — 0
- excluded — 0 из этих 37

Сверенные skinId

`901161, 903023, 1101012, 1102012, 1299010, 1299011, 9600032, 9600033, 9600072, 9600122, 9600170, 9600171, 9600181, 9600190, 9600191, 9600200, 9600201, 9600210, 9600211, 9701120, 9701130, 9701140, 9701150, 9702120, 9702130, 9705110, 9706050, 9707090, 9707100, 11700010, 11700011, 11700020, 11700021, 11800010, 11800011, 11800020, 11800021`.

## Импорт

Сначала выполнен dry-run. Затем runner вызван с явным `--apply --max-skins 60`, отдельными `assets/alr083-static-import-receipt.json` и `assets/alr083-static-batch-report.json`. Использованы batches по 20. Первые 36 PNG импортированы. `9600170` получил transient SSL EOF, затем успешно импортирован повторным apply только этого skinId. JP revision перед retry оставалась `6f1d9711...`.

- imported — 37
- reused — 0
- unresolved failed — 0
- failed attempts, recovered by retry — 1 (`9600170`)

ALR-083 receipt содержит 37 подтверждённых записей и revision `6f1d9711eb56a9f76810d5cc150baa5f1beca006`. ALR-078 validator подтвердил все 37. Для всех записей проверены PNG validity, SHA-256, catalog `imagePath` и `imageSha256`. Pending journal и общий lock отсутствуют.

## Покрытие после импорта

Повторный ALR-076 default skin audit проверил 913 Dock groups.

- fully prepared — 906
- missing base skin record — 0
- dynamic without static — 7
- Dock coverage — 906/913, 99.23%

Оставшиеся 7 групп намеренно остаются Dynamic without static. Static painting не подменяет Dynamic/DualForm модель. Свежий ALR-078 inventory показывает 166 alreadyPrepared, 0 eligible и 51 excluded. Изменённые голоса, WAV, Dock portraits, Cubism/Spine/DualForm или Dock cards отсутствуют.

## Проверки

- полный Python suite — 115 тестов
- `git diff --check`
- Edge Static и Dynamic/Dual selection smoke прошли без page errors
- общий Edge smoke — 5/5 сцен

ALR-078 `--accept` не запускался.
