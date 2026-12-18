# Изображения лендинга Forma

Интерьерные иллюстрации созданы встроенным ImageGen для этой демонстрации. Они не представляют выполненные заказы производителя. Формат для сайта — WebP. Изображения редактора с префиксом preview — снимки локальной версии приложения, условия для его текстур см. в [источниках](assets.md).

В `public/interiors/` также сохранены `preview-room.webp`, `preview-plan.webp` и `preview-inside.webp`. Они подготовлены из `docs/workspace.png`, `docs/plan.png` и `docs/inside.png` соответственно.

Для обновления снимков нужны Chrome и установленные зависимости проекта. Запустите команды из корня репозитория.

```sh
npm run build
node scripts/editor-previews.mjs
npm run build
```

Первая сборка нужна для съёмки. Скрипт открывает демонстрационный проект в чистом профиле Chrome, сохраняет три вида и пример шкафа в нише для документации. Проверьте снимки перед публикацией. Размер 1600 × 900 соответствует рамке на странице «Для бизнеса». Вторая сборка добавляет обновлённые WebP в `dist` для этой страницы и «Обзора конфигуратора».

## Превью ссылок

Лендинг и редактор используют разные карточки Open Graph. После смены домена обновите абсолютные адреса `og:url` и `og:image` в `index.html` и `configurator/index.html`. Для пересборки JPEG в `public/share/` из локальных материалов выполните `node scripts/social.mjs` из корня проекта после `npm ci`. Понадобится Chrome. В обычную сборку входят готовые файлы.

## Первый экран и короткий фильм

В каждой группе итоговый промпт составлен из общей части и абзаца конкретной сцены.

Иллюстрация и четыре варианта для неё сделаны встроенным ImageGen. Ниже записан набор промптов для воспроизведения по итоговым изображениям. Формулировки восстановлены по сценам. Для точной пересборки ролика используйте сохранённые WebP.

### `public/interiors/forma-walnut.webp`

Create a full-bleed photoreal editorial architectural photograph of a premium custom-fitted walnut wardrobe and library wall in a contemporary Italian apartment. Landscape 2:1, one continuous perspective, eye level, vertical lines straight, looking along the wall receding towards the right. The left 42 percent must be just a very dark warm espresso plaster wall in shade, calm and empty for copy. From 42 to 65 percent, four full-height, flush warm American walnut doors, two pairs, beautiful vertical wood grain, long slim dark paired pulls. Continue the cabinetry at right with beautifully lit asymmetric open shelves, low drawers, a few books, handmade ceramics, branches in a vase. At far right a sunlit window, a small tree, an ivory boucle lounge chair, dark sculptural side table with a cup and linen-bound books on a textured cream rug. Low afternoon sun from the right, distinctive dappled leaf shadows on the doors and real oak floor. Rich nuanced lighting. Photo only, no people, no graphics, no text, no logo, no UI, no collage.

### Варианты отделки

В качестве исходного кадра для каждого варианта используется `forma-walnut.webp`. Допишите к общему промпту одну строчку из списка.

Edit only the finish of the fitted cabinetry in this exact photograph, including wardrobe fronts, open shelves and lower drawer fronts. Keep the camera, crop, lines, joints, proportions, handles, window, dark empty wall, furniture, objects, wood floor, rug, daylight, shadows and styling exactly the same. Maintain realistic lighting and the original 2:1 composition. No extra objects, text or graphic elements.

- `public/interiors/forma-ash.webp` — Replace the walnut with light natural blond oak, fine straight grain with a honey undertone.
- `public/interiors/forma-sand.webp` — Replace the walnut with a velvety matte warm light cashmere beige lacquer, smooth and solid.
- `public/interiors/forma-graphite.webp` — Replace the walnut with deep graphite gray matte lacquer. Preserve definition on the dark surfaces.

### `scripts/hero/inside.webp`

Edit the walnut reference photograph in place. Remove only the four closed wardrobe door leaves and their handles. Within the exact same opening reveal two built-in, warm walnut wardrobe bays with subtle integrated LED lighting. Left bay contains a top shelf with a woven box, hanging rail with neatly spaced neutral clothes and low drawer fronts. Right bay contains folded linens, open shelves and low drawers. No hinged panels sticking out. Lock everything outside the wardrobe opening including camera, perspective, light, shelving, props, floor, walls, chair and window. No text or people.

### Сборка ролика

В `scripts/hero/studio.js` текстуры спроецированы на сцену Three.js. Каждая створка и ручка поворачиваются в 3D. У петель разнесены оси, плиты расположены за осью вращения. Ближняя плоскость камеры выбрана с учётом расстояний в сцене. Во время движения дверей пять положений в пределах выдержки объединяются в один кадр. Во время наезда оптический центр остаётся на месте. Масштаб и сдвиг проекции общие для всех глубин сцены, так что кресло, стол и другие предметы сохраняют пропорции при переходе от шкафа к полкам. Маска смены отделки ограничена мебельной стенкой. К концу цикла камера, свет, створки и отделка возвращаются к началу.

Для пересборки нужны зависимости проекта, Chrome и FFmpeg с libx264 в PATH. Команда с отдельными моментами времени выводит пробные кадры. Команда без параметров формирует мастер в `artifacts/film/`. Последние две команды заменяют файлы сайта. Повторять генерацию для обычного запуска и сборки сайта не нужно.

```sh
node scripts/hero/render.mjs 0 1.2 2.7 6 8.6 10.77 12.98
node scripts/hero/render.mjs
ffmpeg -v error -y -i artifacts/film/showroom.mp4 -an -vcodec libx264 -preset slow -crf 20 -g 120 -pix_fmt yuv420p -movflags +faststart public/interiors/showroom.mp4
ffmpeg -v error -y -i artifacts/film/showroom.mp4 -vf "crop=1060:888:716:0,scale=900:754" -an -vcodec libx264 -preset slow -crf 21 -g 120 -pix_fmt yuv420p -movflags +faststart public/interiors/showroom-mobile.mp4
```

Оба MP4 без звука, длительность 13 секунд, 60 кадров/с. В `src/landing/Hero.tsx` отметки `sampleTime` и `finishAt` связывают кадры и отделку в ссылке. При изменении монтажа согласуйте их со временем переходов в шейдере. На первом экране загружается одна версия видео под ширину окна. При включённом сокращении движения или флаге экономии трафика браузера загрузку начинает сам посетитель кнопкой воспроизведения.

## Идеи для дома

Use case: ads-marketing. Asset type: full-bleed photographic background for custom cabinetry brand, only a photograph. Ultra-wide landscape 2.2:1, 2304 x 1024. Truly photorealistic architectural interior editorial photography, contemporary Italian and Scandinavian styling, high-end tactile materials, soft directional morning light and carefully controlled shadows, premium quiet design magazine sensibility. Straight-on, straight verticals, no wide-angle distortion. Composition essential: reserve LEFT 43 percent of frame as an empty continuous warm very pale ivory plaster wall, bright and quiet, subtle soft sun and shadows, empty all the way to the floor at the bottom, no objects, no decor there. The bespoke furniture dominates the RIGHT 57 percent and fills that half, continuing to the right edge. Everything is a single continuous cohesive room, shared plane of wall and floor, absolutely no split screen, no white fade, no graphic overlays. Show the top 7 percent ceiling line and bottom 15 percent warm floor, beautiful real daylight. Photography ONLY. No text, no writing, no logos, no people, no graphics, no typography or interface, no collage.

### `public/interiors/living.webp`

Hero photograph. A stunning built-in wall unit, from just right of center to the right edge, full height warm medium natural European oak with beautiful quarter-sawn wood grain. A tall bank of sleek flush doors, recessed finger pulls, next to a wide composition of artfully styled asymmetric open oak shelving with a few stacks of muted design books, black and off-white ceramic sculptures, and one long run of handleless drawers at knee height. The cabinetry is front-facing, beautifully proportioned. A sculptural, contemporary low ivory boucle lounge chair in three-quarter view and small dark round walnut side table on an ivory rug at the lower right, graceful tall airy olive branches in a ceramic vase on one side beside the cabinetry. Bright delicate dappled sun from the right, soft leafy shadows, slim curtain at far right edge. Pale oak plank flooring. Warm nuanced neutral styling with deep warm rich brown shadow in shelves. Left 43% is a luminous plain wall.

### `public/interiors/sleep.webp`

Elegant minimalist master bedroom. On the right a gorgeous full height built-in tailored warm bone-colored wardrobe with slim vertical long dark bronze handles, and one vertical bay of softly illuminated bronze-tinted glass doors revealing a few hanging neutral knit garments and walnut drawers. A glimpse of the foot and side of a perfectly styled, soft bed in oatmeal and white linen and a walnut bedside table at the very far right foreground. Sunlight from right on herringbone oak flooring. The wardrobe and bed are on the RIGHT. The left 43% of frame is completely empty pale warm plaster wall.

### `public/interiors/work.webp`

Refined sunlit home library and study. Right side shows a beautifully crafted modern floating dark walnut desk above a suspended drawer unit, integrated in full-height walnut bookshelves with horizontal asymmetric compartments holding groups of elegant cream spine books and simple ceramic objects. A dark designer swivel desk chair, slender black angled desk light and a large window with warm white linen curtain and foliage outside at the far right. Crisp sun pattern across the light wood floor. Luxurious architectural stillness. Everything on right. The left 43% of frame is completely empty pale warm plaster wall.

## Мебель и детали

Use case: ads-marketing. Asset type: square 1:1 product photo for a designer furniture catalogue, editorial. One photograph, perfectly photorealistic. Beautiful sunlit contemporary Italian apartment, quietly luxurious earthy design. Focus only on the custom-made furniture. Fill frame with the subject. Look like premium stills from the same contemporary furniture house, soft late morning sunlight from side, sunbeams on wall, tactile materials, long soft shadows, muted natural tones. Highly realistic joinery, authentic textures, refined styling. Very subtle perspective, straight verticals. No people, no text, no writing or signage, no watermarks, no graphics or UI.

### `public/interiors/wardrobe.webp`

A close 3/4 view of a tall elegant pale taupe satin lacquer 4 door wardrobe filling a bedroom wall. Two pairs of long slim dark bronze vertical bar handles. Clean architectural lines. On the right, a narrow full-height open oak niche with shelves and neutral folded blankets, leather box and an ivory bowl. Tiny hint of cream bed in foreground and cream curtains to far left. Modern, clean minimalist.

### `public/interiors/drawer.webp`

A beautiful wide, low walnut wood dresser on a recessed plinth with 3 rows of soft-close handleless drawers and a sculptural rounded vertical fluted side, photographed from front with slight side view, grain perfectly visible. On top sits a gorgeous sculptural white mushroom table lamp, a few books, and large ceramic vase with airy green branch. Cropped abstract line art on cream wall above. Walnut wood herringbone floor. Frame the whole dresser, very stylish, natural light.

### `public/interiors/desk.webp`

Minimal chic home work corner. A contemporary cantilever-style thick light oak writing desk with slim handleless drawer and side storage pedestal, a black curved chair tucked under it and modern black cone task lamp. Pale warm plaster wall, sheer white curtain at window to the left, single light floating shelf above desk with a few elegant magazines, calm modern. Main focus desk and chair.

### `public/interiors/rack.webp`

Beautiful architectural close view of an open sculptural dark walnut modular bookcase in living room. Large asymmetrical rectangular divisions made of rich dark wood, light greige back accent wall visible in some cubbies, elegantly styled with curated art books stacked horizontally and vertically and neutral abstract ceramics. Slightly off-center view. Very stylish high-end interior editorial, deep contrasts.

### `public/interiors/detail.webp`

An extreme macro interior design detail. Angled diagonal tactile close-up of an ajar handleless oak drawer revealing its beautifully jointed wooden corner, fine vertical grain, premium fitted smoked dark felt lining. The side profile of the open drawer is sharply in focus in this intimate shot of the dresser, direct light from window, deep moody shadows, large negative space of out of focus deep walnut grain in background. Luxurious craftsmanship.

## Как проходит заказ

### `public/interiors/order.webp`

Четыре сюжета сгенерированы встроенным ImageGen одним изображением. На странице каждый шаг показывает свой квадрант этого файла. Итоговый промпт приведён без изменений.

Create a single square 2048x2048 photographic sprite sheet intended for a furniture studio's interactive ordering guide. Precise 2 by 2 grid. Four equal SQUARE photographic cells, with an EXACT single hard vertical division at 50% x and horizontal division at 50% y, NO gutters NO dividers NO borders, zero text, no graphics. Each cell is an independent full bleed square photograph. Cohesive high end interior editorial campaign in all cells. Sunlit day, soft shadows, tactile materials, beautiful relaxed domesticity, warm rich dark walnut, pale limestone, flax neutrals, modern Italian custom millwork. Very photoreal, straight verticals, deliberate refined compositions. Keep the primary detail in the central area of each cell.
TOP LEFT: an evocative close-up high oblique view over an interior architect's warm oak desk, beautiful minimal pencil line drawings of a fitted wardrobe elevation on ivory drafting paper, an elegant small dark metal retractable tape measure, its narrow brushed steel tape extended diagonally over the drawings, a dark pencil. Soft angled window light, no readable lettering or numbers.
TOP RIGHT: tactile overhead shot of a curated material selection on a light stone surface, a few offset rectangular wood veneer boards in oak and deep walnut with realistic grain, taupe and eggshell matte lacquer chips, dark slender bronze handle sample and linen fabric, striking diagonal sunlight.
BOTTOM LEFT: authentic close photo of a craftsman in the workshop, only a cropped section of navy apron and forearms, the hand resting naturally on the smooth edge of a detailed custom walnut cabinet drawer, meticulously finished dovetail joinery, in the background other in-progress wood drawers in soft focus, intimate and beautiful, no tools.
BOTTOM RIGHT: a wider view of an exquisite finished contemporary entry hall with floor to ceiling pale taupe flat-panel fitted wardrobes with slim black bar pulls, a recessed walnut alcove with a softly illuminated bench, a small ceramic vase with leaves, pale oak parquet floor, a glimpse into the sunlit home beyond. Quiet, luxurious apartment.
No faces, no typography or annotation overlays, no logos or watermark, no frame or margins. Absolutely equal 4 cell grid.
