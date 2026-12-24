# ALR-082. JP static coverage result

Ветка создана от `main` после merge PR #40. Read-only inventory выполнен до импорта. ALR-078 plan на момент inventory имел revision `7afd42767a7603c567c4901aa6bb70637341e307`. ALR-080 receipt revisions `52da8243...` и `b9e3942b...` не смешивались. ALR-081 receipt содержит только записи revision `7afd4276...` и прошёл ALR-078 receipt validation до нового запуска.

## Inventory

До импорта runner inventory по 217 distinct ALR-078 records сверил plan, текущий static catalog, фактический валидный локальный PNG и Dock metadata. Срез до импорта составил 97 eligible, 69 alreadyPrepared и 51 excluded. После импорта 60 resources итоговый срез составляет 37 eligible, 129 alreadyPrepared и 51 excluded.

- `alreadyPrepared` — 69 до импорта, 129 после
- `eligible` — 97 до импорта, 37 после
- `excluded` — 51 skinId
  - 40 неподтверждённых Dock groups
  - 11 Dynamic/Live2D/animated rows
- `pending` — 0 после ограничения apply batch

Excluded due to animation

`102139, 199048, 201169, 202129, 202208, 202338, 301898, 305138, 307088, 403019, 506018`.

Excluded because Dock group is unconfirmed

`900284, 900285, 900286, 900287, 900295, 900296, 900297, 900298, 900401, 900540, 900541, 900542, 900543, 900544, 900545, 900546, 900547, 900548, 900549, 900550, 900551, 900553, 900554, 900555, 900556, 900557, 900558, 900559, 900560, 900561, 900562, 900563, 900564, 900565, 900566, 900567, 900568, 900569, 900570, 900571`.

Для catalog rows проверены фактические `imagePath`, PNG validity и `imageSha256`, если hash присутствует. Уже подготовленные PNG повторно не скачивались.

## Импорт

Оставшиеся eligible rows импортировались только явным `--apply --max-skins 60`, batches по 20. Первое применение дало 58 downloaded, 1 reused и один transient SSL failure. `705111` был повторён отдельной batch и успешно импортирован. После этого receipt содержит 100 records, включая предыдущие 40 и новые 60.

Импортированные в ALR-082 batches skinId

`317031, 399072, 399081, 401112, 401141, 401150, 401151, 401522, 402074, 402075, 403103, 403113, 403143, 403170, 403171, 405071, 407042, 408043, 408150, 408151, 499013, 499063, 499110, 499111, 502013, 506022, 605082, 608022, 699012, 699022, 702130, 702131, 705100, 705101, 705110, 801060, 801061, 801100, 801101, 801102, 802014, 802023, 802050, 802051, 805033, 805034, 805040, 805041, 806020, 806021, 807023, 818011, 899013, 899051, 901073, 901074, 901150, 901151, 901160, 705111`.

Итог ALR-082 — 59 новых скачанных PNG и 1 reused. Две transient SSL ошибки (307162 до ALR-082 и 705111 в ALR-082) были исправлены retry. ALR-082 specific failure history была 1, итоговые failed records — 0. После завершения этих batches JP source revision изменился на `6f1d9711eb56a9f76810d5cc150baa5f1beca006`. Оставшиеся 37 eligible skinId не импортировались, потому что их plan revision больше не совпадает с текущим JP source. Автоматический refresh плана и `--accept` не выполнялись.

Оставшиеся eligible skinId

901161, 903023, 1101012, 1102012, 1299010, 1299011, 9600032, 9600033, 9600072, 9600122, 9600170, 9600171, 9600181, 9600190, 9600191, 9600200, 9600201, 9600210, 9600211, 9701120, 9701130, 9701140, 9701150, 9702120, 9702130, 9705110, 9706050, 9707090, 9707100, 11700010, 11700011, 11700020, 11700021, 11800010, 11800011, 11800020, 11800021.


## ALR-076 audit после импорта

Повторный `python tools/audit_jp_default_skins.py` проверил 913 Dock groups.

- `fully_prepared` — 887
- `missing_base_skin_record` — 19
- `dynamic_without_static` — 7

Missing base skinId

`1299010, 9600170, 9600190, 9600200, 9600210, 9701120, 9701130, 9701140, 9701150, 9702120, 9702130, 9705110, 9706050, 9707090, 9707100, 11700010, 11700020, 11800010, 11800020`.

Dynamic without static skinId

`101170, 201210, 301050, 301160, 312010, 317020, 401230`.

Покрытие подтверждённых Dock groups по ALR-076 составляет 887/913 fully prepared, 97.15%. 19 missing base rows остаются доступными для проверки только при совместимой свежей JP plan revision. 7 dynamic rows намеренно не переводились в static.

## Integrity and checks

После каждого apply проверялись receipt, catalog, локальные PNG и отсутствие pending journal. Все 100 receipt records валидированы через ALR-078, все 100 PNG проходят alid_image, все 100 catalog imagePath/imageSha256 совпадают с receipt. В конце lock и pending journal отсутствуют. Voices, WAV, Dock portraits, Cubism/Spine/DualForm и существующие ship metadata не изменялись. Новые Dock cards не добавлялись.

- полный Python suite — 115 тестов
- `git diff --check`
- Edge smoke для Static и Dynamic/DualForm — targeted Static и Dual selection прошли без page errors, общий Edge smoke открыл 5/5 сцен

Импорт всех 208 записей не запускался. Оставшиеся 37 записей требуют нового ALR-078 plan после фиксации текущей JP revision.
