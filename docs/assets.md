# Ресурсы и лицензии

В проекте использованы две локальные карты [Poly Haven](https://polyhaven.com/license) под [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Условия допускают коммерческое использование и переработку.

- [Wood Floor](https://polyhaven.com/a/wood_floor), [исходная карта цвета 1K](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/wood_floor/wood_floor_diff_1k.jpg) хранится в `public/floor.jpg`. Для отделок приложение выделяет фрагмент доски, меняет яркость, повторение и оттенок.
- [Forest Slope](https://polyhaven.com/a/forest_slope) Андреаса Мишока, [исходная панорама 1K](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/forest_slope_1k.hdr) хранится в `public/forest.hdr`. Вид из окна использует фрагмент панорамы.

Геометрия мебели, комнаты и декора создана процедурно в проекте. Миниатюры в `public/models` получены скриптом из этой геометрии. Концепты пользователя использованы как визуальные ориентиры. Загружать их для работы страницы не требуется.

Для главной страницы подготовлены оригинальные [интерьерные иллюстрации и превью](landing-assets.md). ZIP собирается локально библиотекой fflate под лицензией MIT.

Шрифт Inter распространяется по SIL OFL 1.1. Иконки Lucide распространяются по ISC с включённым уведомлением Feather MIT. Тексты лицензий поставляемых библиотек и шрифта собраны в [THIRD_PARTY.txt](../public/THIRD_PARTY.txt) и включены в сборку.
