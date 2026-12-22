# ALR-075 Manual QA Workflow

QA Mode добавляет последовательный ручной проход по shipId, собранным из полного JP Dock, локальных static skin и установленного Viewer catalog. Включите `QA Mode` в правой панели. Переходы выполняются кнопками `Previous` / `Next` или клавишами ← / →. Навигация циклическая и не требует возвращаться в Dock. Стрелки игнорируются в input, textarea, select и contenteditable.

Для каждого корабля Viewer выбирает сохранённый `★` skin, затем стандартный JP skin, затем первый доступный. Корабли без подготовленного skin открываются через существующий Dock portrait fallback, поэтому они остаются частью прохода и счётчика.

В QA Mode доступная Spine animation включается автоматически. Автоматическое включение передаёт `persist: false` и не меняет `spineAnimationEnabled_<skinId>`. В частности, Golden Hind DualForm использует тот же транзиентный путь. Cubism загружается существующим способом.

## Замечания

`Report a problem` сохраняет в `localStorage.manualQaReports` запись с ISO timestamp, shipId/name, skinId/name, prefab, mode, необязательной category и description. Пользователь вводит только description, category можно оставить пустой. Записи можно просматривать в правой панели, удалять по одной или экспортировать все записи как JSON. Серверных запросов нет.

## Проверка

- Edge загрузил 924 Dock cards, QA Mode показал `Ship 1 / 924` и перешёл стрелкой с `10000` на `10001`.
- На `1130003 / 11300031`, `nina_2`, QA Mode включил Spine checkbox при сохранённом `spineAnimationEnabled_11300031=false`. После перехода ключ остался `false`.
- Edge сохранил запись со shipId, skinId, японским именем, prefab и mode. Экспорт JSON сработал, удаление очистило список. В проверенной сессии page errors не было.
- Node suite: 54 теста. Python unittest: 59 тестов.

Отчёты остаются в browser localStorage до экспорта или удаления. Они принадлежат текущему browser profile и автоматически на другой компьютер не переносятся.
