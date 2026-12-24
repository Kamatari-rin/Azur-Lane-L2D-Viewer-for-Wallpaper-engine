# ALR-078. План обновления JP-библиотеки

Генератор [plan_jp_library_update.py](../tools/plan_jp_library_update.py) сравнивает текущий JP `ship_skin_template` с локальным snapshot и создаёт ignored план `assets/alr078-jp-library-update-plan.json`.

## Запуск

```powershell
python tools/plan_jp_library_update.py
```

Параметры `--previous`, `--baseline` и `--output` позволяют указать snapshot, принятый baseline и файл плана. Новая ревизия никогда не принимается автоматически. После подтверждённого импорта её можно явно продвинуть командой с `--accept`.

Lifecycle проверяется последовательностью A → B → `--accept` B → B → C. До `--accept` B baseline остаётся A, после него повторный B не показывает изменений, а C показывает только новые записи относительно B.

Для полностью офлайн сравнения используйте `--source-file path.json`. Файл может быть обычным JP metadata object или объектом `{ "source": {...}, "records": {...} }`. Смешанные numeric/text ID сортируются детерминированно числовые ID перед текстовыми.

Текущие входы:

- `assets/alr071-ship-skin-template.json` как предыдущий snapshot
- AzurLaneData JP `ShareCfg/ship_skin_template.json` на revision из GitHub API
- `assets/static-skin-catalog.json`
- `assets/jp-library/manifest.json`, если он существует
- `assets/alr078-jp-library-baseline.json`, если baseline уже был явно принят

План фиксирует revision, URL, число записей и SHA-256 полученного metadata JSON. Он содержит новые ship groups, новые skinId, изменения существующих записей с парами `before`/`after` и исчезнувшие skinId. Для новых и изменённых записей указывается, зарегистрирована ли пара shipId/skinId в локальной библиотеке.

При недоступном или некорректном источнике последний успешный JSON-план не перезаписывается. Ошибка сохраняется отдельно в `assets/alr078-jp-library-update-plan.error.json`. Неоднозначные записи metadata останавливают сравнение с диагностикой. План содержит inventory старых JP skin records, отсутствующих в локальной библиотеке, ограниченный ship groups из `assets/dock-catalog-full.json`.

## Проверка текущих данных

На текущем JP источнике ревизии `4cca5c2437007b62d30a6235fcfc0c0203231378` получено 2 716 skin records. Сравнение с локальным snapshot ALR-071 обнаружило 0 новых ship groups, 0 новых skinId, 0 изменений и 0 исчезнувших skinId. Полные значения, SHA-256 и точные ID находятся в ignored JSON плане. Генератор не скачивает painting, audio, модели или другие игровые ресурсы.
