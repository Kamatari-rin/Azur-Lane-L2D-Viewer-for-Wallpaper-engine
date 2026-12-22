# ALR-073 JP skin gaps recovery

Проверка выполнена на локальных каталогах после объединения PR #30. Источники идентификаторов — `assets/alr071-current-ship-skin-template.lua`, `assets/spine-catalog.json`, `assets/dock-catalog.json`, полный JP Dock и локальный MuMu hash manifest. Повторный массовый импорт Spine и загрузка всей статической библиотеки не выполнялись.

## Исправления

| Корабль | shipId / skinId | painting / prefab | Причина | Результат |
|---|---|---|---|---|
| Orage | `89905 / 899050` | `baofengyu / baofengyu` | В static catalog отсутствовала базовая запись, Viewer мог использовать Dock crop | Точная painting `baofengyu.png` восстановлена локально, базовая запись добавлена в ignored static catalog |
| Duncan | `29906 / 299060` | `dengken / dengken` | Та же неполная базовая запись | Точная painting `dengken.png` восстановлена локально и зарегистрирована |
| 高梁 | `39908 / 399080` | `gaoliang / gaoliang` | Та же неполная базовая запись | Точная painting `gaoliang.png` восстановлена локально и зарегистрирована |
| Gloucester | `900457 / 900457` | `geluosite_3 / geluosite_3` | У Spine row не было полного Dock portrait | Viewer теперь выводит exact JP icon `geluosite_3.png` по mapping prefab → painting |
| Tashkent | `900436 / 900436` | `tashigan_4 / tashigan_4` | Не было portrait в full Dock | Exact icon `tashigan_4.png` добавлен в fallback candidates |
| New Jersey | `900351 / 900351` | `xinzexi / xinzexi` | Не было portrait в full Dock | Exact icon `xinzexi.png` добавлен |
| Vanguard | `900422 / 900422` | `qianwei / qianwei` | Не было portrait в full Dock | Exact icon `qianwei.png` добавлен |
| Kronshtadt | `900392 / 900392` | `kalangshitade / kalangshitade` | Не было portrait в full Dock | Exact icon `kalangshitade.png` добавлен |
| Tosa | `900434 / 900434` | `tuzuo_3 / tuzuo_3` | Не было portrait в full Dock | Exact icon `tuzuo_3.png` добавлен |

Механизм в `js/main.js` читает painting только из точного `jpSkins` mapping соответствующего prefab. Spine atlas textures не используются как Dock portrait. Для `900001` mapping подтверждает `kenisibao-ui`, для `9900011`, `9900021`, `9900031` и `900330` точных локальных static icon/painting файлов нет, поэтому эти пять случаев оставлены без выдуманного fallback.

## Dynamic и спорные скины

- Joffre `90701 / 907012`, 極楽のエリュシオン, `xiafei_3 / xiafei_3`. JP metadata содержит `skin_type=0`, `spine_use_live2d=0`. Static painting и icon доступны. Spine package отклонён runtime 3.8.99 из-за версии skeleton. Dynamic переключатель не добавлялся.
- Emden `40207 / 402073`, 星導のツヴィゲザング, `aimudeng_4 / aimudeng_4` имеет те же static flags и ту же несовместимость Spine. Dynamic переключатель не добавлялся.
- Emden `40207 / 402074`, 水辺のカンツォーナ, `aimudeng_5 / aimudeng_5`, и `402075`, 水畔的夕暮私语, `aimudeng_5_asmr / aimudeng_5`. Это разные JP painting и skinId, но общий prefab `aimudeng_5`. В каталоге Viewer они остаются двумя отдельными Spine skins. Их PNG atlas не является статической иллюстрацией.
- Clarence K. Bronson `10155 / 101551`, `kelalunsi_2 / kelalunsi_2`. Полная painting уже доступна. MuMu manifest отдельно содержит `paintingface/kelalunsi_2` размером 2,003,756 байт, MD5 `f4055e28a40392d36bf784dea30bb5f6`. Это отдельный face layer. Переключение выражений оставлено для ALR-074.

## Edge и тесты

В Edge на локальном сервере загружен Dock из 913 карточек. Проверены exact portrait candidates для Gloucester `900457`, Tashkent `900436`, New Jersey `900351`, Vanguard `900422`, Kronshtadt `900392`, Tosa `900434`, а также отсутствие выдуманного portrait для event mapping `990001`. Страница открылась без page errors. Existing Napoli, Laffey и Golden Hind resources не изменялись.

`node --test tests/*.test.cjs` — 50 тестов успешно. `python -m unittest discover -s tests -q` — 59 тестов успешно. `pytest` недоступен в окружении, поэтому этот runner не использовался. Добавлен target test exact JP painting mapping для Spine portraits.

Три восстановленные painting занимают 311,779,954 байта в ignored `assets/static-skins/images/`. Игровые ресурсы, SDK и Runtime в Git не добавлялись.

## Дополнение PR #31

В старом локальном static catalog для этих трёх строк имена были сохранены как `?????`, `????` и `??`, хотя JP metadata содержит `オラージュ`, `ダンカン` и `高梁`. Генератор теперь при обнаружении `?` использует имена из полного JP Dock manifest. Unified Viewer применяет тот же fallback для уже существующего каталога, поэтому повторная генерация или открытие старого кеша не возвращает повреждённые подписи. Добавлен целевой Node тест для всех трёх shipId.
