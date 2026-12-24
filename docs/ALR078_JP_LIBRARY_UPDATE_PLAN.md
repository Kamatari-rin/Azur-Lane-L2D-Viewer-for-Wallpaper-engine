# ALR-078. План обновления JP-библиотеки

Генератор [plan_jp_library_update.py](../tools/plan_jp_library_update.py) сравнивает текущий JP `ship_skin_template` с локальным snapshot и создаёт ignored план `assets/alr078-jp-library-update-plan.json`.

## Запуск

```powershell
python tools/plan_jp_library_update.py
```

Параметры `--previous`, `--baseline` и `--output` позволяют указать snapshot, принятый baseline и файл плана. Новая ревизия никогда не принимается автоматически. После подтверждённого импорта её можно явно продвинуть командой с `--accept`.

Lifecycle проверяется последовательностью A → B → `--accept` B → B → C. До `--accept` B baseline остаётся A, после него повторный B не показывает изменений, а C показывает только новые записи относительно B.

Для полностью офлайн сравнения используйте `--source-file path.json` или `.lua`. Lua разбирается тем же JP `ship_skin_template` форматом, который использовался в ALR-076. Файл JSON может быть обычным JP metadata object или объектом `{ "source": {...}, "records": {...} }`. Смешанные numeric/text ID сортируются детерминированно, числовые ID перед текстовыми.

`--accept` требует `--imported-ids imported.json`, где перечислены skinId, фактически подтверждённые импортёром. Без этого подтверждения baseline не изменяется. При частичном подтверждении остальные pending skins остаются pending при следующем запуске.

Текущие входы:

- `assets/alr071-ship-skin-template.json` как предыдущий snapshot
- AzurLaneLuaScripts JP `sharecfgdata/ship_skin_template.lua` на revision из GitHub API
- `assets/static-skin-catalog.json`
- `assets/jp-library/manifest.json`, если он существует
- `assets/alr078-jp-library-baseline.json`, если baseline уже был явно принят

План фиксирует revision, URL, число записей и SHA-256 полученного metadata JSON. Он содержит новые ship groups, новые skinId, изменения существующих записей с парами `before`/`after` и исчезнувшие skinId. Для новых и изменённых записей указывается, зарегистрирована ли пара shipId/skinId в локальной библиотеке.

При недоступном или некорректном источнике последний успешный JSON-план не перезаписывается. Ошибка сохраняется отдельно в `assets/alr078-jp-library-update-plan.error.json`. Неоднозначные записи metadata останавливают сравнение с диагностикой. План содержит inventory старых JP skin records, отсутствующих в локальной библиотеке, ограниченный ship groups из `assets/dock-catalog-full.json`.

## Проверка текущих данных

На актуальном JP Lua источнике AzurLaneLuaScripts ревизии `52da82435af1235b8b6be0e5debec5dfc75896be` получено 2 924 skin records. Нормализованное сравнение с ALR-071 snapshot обнаружило 95 новых ship groups, 208 новых skinId, 9 изменений существующих scalar metadata и 0 удалённых skinId. Ранее использованный AzurLaneData JSON revision `4cca5c2437007b62d30a6235fcfc0c0203231378` содержит исторический срез и не используется как единственная проверка обновлений. Полные значения, SHA-256 и точные ID находятся в ignored JSON плане.

Inventory ALR-078 показывает старые JP skin records, отсутствующие в локальной библиотеке, в пределах подтверждённого Dock scope. Это inventory обновления каталога. Он не равен проблемам покрытия ALR-076, где отдельно проверялись 47 отсутствующих static base rows и 7 Dynamic-only base rows для Dock group_index=0. ALR-078 сравнивает весь normalized JP skin snapshot, а ALR-076 проверял локальное представление стандартных Dock base skins.
