# ALR-078. План обновления JP-библиотеки

Генератор [plan_jp_library_update.py](../tools/plan_jp_library_update.py) сравнивает текущий JP `ship_skin_template` с локальным snapshot и создаёт ignored план `assets/alr078-jp-library-update-plan.json`.

## Запуск

```powershell
python tools/plan_jp_library_update.py
```

Параметры `--previous` и `--output` позволяют указать другой snapshot или файл плана. Повторный запуск с теми же входами детерминированен и не изменяет Viewer catalogs, `assets/jp-library` или игровые ресурсы.

Текущие входы:

- `assets/alr071-ship-skin-template.json` как предыдущий snapshot
- AzurLaneData JP `ShareCfg/ship_skin_template.json` на revision из GitHub API
- `assets/static-skin-catalog.json`
- `assets/jp-library/manifest.json`, если он существует

План фиксирует revision, URL, число записей и SHA-256 полученного metadata JSON. Он содержит новые ship groups, новые skinId, изменения существующих записей с парами `before`/`after` и исчезнувшие skinId. Для новых и изменённых записей указывается, зарегистрирована ли пара shipId/skinId в локальной библиотеке.

При недоступном или некорректном источнике генератор создаёт план со статусом `source_unavailable`, причиной ошибки и пустым списком изменений. Он не выдаёт такой результат за успешное сравнение. Неоднозначные записи metadata сохраняются как изменения исходных JSON без угадывания соответствия.

## Проверка текущих данных

На текущем JP источнике ревизии `4cca5c2437007b62d30a6235fcfc0c0203231378` получено 2 716 skin records. Сравнение с локальным snapshot ALR-071 обнаружило 0 новых ship groups, 0 новых skinId, 0 изменений и 0 исчезнувших skinId. Полные значения, SHA-256 и точные ID находятся в ignored JSON плане. Генератор не скачивает painting, audio, модели или другие игровые ресурсы.
