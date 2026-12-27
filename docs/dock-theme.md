# Настройка Dock

Откройте [css/dock-theme.css](../css/dock-theme.css), измените значение в нужном правиле, сохраните файл и перезагрузите страницу или обои. Сборка для CSS не нужна. Перед обновлением проекта сохраните копию своей темы.

## Фон экрана Dock

Секция «Фон экрана Dock» подключает локальный PNG из JP-клиента. Поместите PNG в `assets/dock-background/dockyard_bg.png`. По умолчанию изображение заполняет Dock с сохранением пропорций и обрезкой от центра. При отсутствии файла виден тёмный фон. Для постоянного тёмного фона задайте `--dock-screen-image: none;`. [Инструкция по экспорту ALR-107](https://github.com/Kamatari-rin/AzurLaneResearch/blob/18f452c/docs/ALR107_DOCK_BACKGROUND.md).

| Что менять | Правило и параметры |
| --- | --- |
| Промежутки | В `#dockView` задайте `--dock-row-gap` между рядами и `--dock-column-gap` между колонками, например `12px`. |
| Плотность | В нужном `data-density` меняйте `--dock-card-min` и `--dock-grid-max`. Значение `--dock-gutters` равно числу промежутков при полной сетке. |
| Фон | В разделе «Фон» найдите строку `data-frame`. Укажите `--bg-top`, `--bg-bottom`, `--bg-left`, `--bg-right`. По умолчанию правый отступ повторяет левый. |
| Портрет | В `.dock-card-decorated .dock-card-portrait` меняйте четыре отступа `--portrait-*` и способ заполнения `object-fit`. |
| Рамка | В разделе «Геометрия рамок» найдите свой `data-frame` и настройте `--frame-x`, `--frame-y`, `--frame-width`, `--frame-height`. [Замеры и проверка](dock-geometry.md). |
| Верхняя полоса | В `.dock-card-visual::before` задайте `top`, `left`, `right`, `height` и `background`. |
| Класс | В `.dock-layer-class` высота `height: 10%`. Для сдвига вправо на 2 пикселя задайте `left: calc(var(--window-left) + 2px)`. |
| Редкость | В `.dock-layer-rarity` меняйте `top`, `right` и `width`. Автоматическая высота сохраняет пропорции. |
| Имя | В `.dock-card-name` меняйте `bottom`, `left`, `right`, `padding`, `font-size` и `background`. |

Для точечной правки заменяйте значение в правиле конкретного слоя. Общие ориентиры `--window-top` и `--window-left` используются сразу несколькими слоями.

## Пример

Чтобы изменить только фон PR, добавьте в конец темы следующее правило. Остальные рамки, портрет и значки сохранят положение.

```css
.dock-card-visual[data-frame="priority"] {
    --bg-top: 8%;
    --bg-right: 5%;
    --bg-bottom: 6%;
    --bg-left: 6%;
}
```

## Ресурсы

[Код Viewer](../src/viewer/catalog.ts) определяет тип по полному ключу после хеша в имени PNG. Соответствия сверены с локальными `assets/dock-full-decorations.json` и `assets/dock-full-ship-meta.json`.

| Ключ PNG | data-frame | Пример ID |
| --- | --- | --- |
| 1 | normal | 10103 |
| 2 | rare | 10102 |
| 3 | elite | 21304 |
| 4 | super-rare | 40407 |
| 5 | ultra-rare (UR) | 10517 |
| 4_0 | priority (PR) | 19903 |
| 5_0 | decisive (DR) | 69902 |
| 3_1 | meta-elite | 970101 |
| 4_1 | meta-super-rare | 970404 |

После правки проверьте Compact, Medium и Large, включая узкое окно и длинные имена. Механика сетки, порядок слоёв и мобильные правила находятся в [css/dock.css](../css/dock.css).
