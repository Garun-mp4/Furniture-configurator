# Ресурсы и лицензии

В проекте использованы локальные карты [Poly Haven](https://polyhaven.com/license) под [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Условия допускают коммерческое использование и переработку.

- [Wood Floor](https://polyhaven.com/a/wood_floor), [исходная карта цвета 1K](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/wood_floor/wood_floor_diff_1k.jpg) хранится в `public/floor.jpg`. Для отделок приложение выделяет фрагмент доски, меняет яркость, повторение и оттенок.
- [Forest Slope](https://polyhaven.com/a/forest_slope) Андреаса Мишока, [исходная панорама 1K](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/forest_slope_1k.hdr) хранится в `public/forest.hdr`. Для окон используется версия Tonemapped JPG в формате WebP шириной 2048 пикселей (`forest.webp`).
- [Urban Street 01](https://polyhaven.com/a/urban_street_01) и [Shanghai Bund](https://polyhaven.com/a/shanghai_bund) — дневная и прежняя ночная городские панорамы. Файлы `public/interiors/views/city.webp` и `public/night.webp` получены из Tonemapped JPG, ширина 2048 пикселей.
- [Wood Table 001](https://polyhaven.com/a/wood_table_001) — карты цвета, нормалей OpenGL и шероховатости 1K для мебели. У карты цвета убран исходный оттенок и скорректирована яркость под каталог. Файлы `wood.webp`, `grain-normal.webp` и `grain-rough.webp` размещены в `public/interiors/materials`.

Для экспорта MP4 используется [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) под MPL-2.0. [Исходный код версии](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) входит в публичный пакет. Библиотека загружается при запросе видео.

В `public/interiors/views` находятся текстуры для окон. Изображения фасадов Бруклина, горного озера, ночного города и дерева (`brooklyn.webp`, `lake.webp`, `night.webp`, `tree.webp`) созданы в ImageGen для проекта. Это художественные виды без привязки к конкретному адресу.

Геометрия мебели, комнаты и декора создана процедурно в проекте. Миниатюры в `public/models` получены скриптом из этой геометрии. Концепты пользователя использованы как визуальные ориентиры. Загружать их для работы страницы не требуется.

Для главной страницы подготовлены оригинальные [интерьерные иллюстрации и превью](landing-assets.md). ZIP собирается локально библиотекой fflate под лицензией MIT.

Шрифт Inter распространяется по SIL OFL 1.1. Иконки Lucide распространяются по ISC с включённым уведомлением Feather MIT. Тексты лицензий поставляемых библиотек и шрифта собраны в [THIRD_PARTY.txt](../public/THIRD_PARTY.txt) и включены в сборку.
