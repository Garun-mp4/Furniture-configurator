import {
  NodeIO,
  PropertyType,
  Logger,
  Verbosity,
  getBounds,
  type GLTF,
  type Material,
} from '@gltf-transform/core'
import { dedup, prune } from '@gltf-transform/functions'
import { validateBytes } from 'gltf-validator'
import sharp from 'sharp'
import {
  MiB,
  limits,
  identity,
  geometry,
  calibrated,
  calibrationError,
  type Calibration,
  type Vec3,
} from '../src/platform/calibration'
import type { ModelMeta } from '../src/platform/schema'
import { valid, InvalidFile, type Prepared } from './assetTypes'
import { renderModel } from './renderModel'

function safeTree(v: unknown, level = 0) {
  if (v === null || typeof v !== 'object') return
  valid(level < 32, 'Слишком глубокая вложенность данных')
  for (const [key, value] of Object.entries(v)) {
    valid(!['__proto__', 'constructor', 'prototype'].includes(key), 'Недопустимый ключ данных')
    valid(key !== 'uri', 'GLB должен быть самодостаточным. Встройте буферы и текстуры без URI.')
    valid(
      key !== 'extensions' || !value || !Object.keys(value).length,
      'Экспортируйте базовый glTF 2.0 без расширений, Draco и Meshopt.',
    )
    safeTree(value, level + 1)
  }
}
function header(data: Buffer) {
  valid(data.length <= limits.glb * MiB, 'GLB больше 16 МиБ. Сократите геометрию и текстуры.')
  valid(
    data.length >= 32 &&
      data.toString('ascii', 0, 4) === 'glTF' &&
      data.readUInt32LE(4) === 2 &&
      data.readUInt32LE(8) === data.length,
    'Нужен целый файл GLB 2.0. Проверьте экспорт и размер.',
  )
  const len = data.readUInt32LE(12),
    pos = 20 + len
  valid(
    data.readUInt32LE(16) === 0x4e4f534a && len <= 2 * MiB && len % 4 === 0 && pos + 8 < data.length,
    'Не найдено описание GLB или оно больше 2 МиБ.',
  )
  valid(
    data.readUInt32LE(pos + 4) === 0x004e4942 && data.readUInt32LE(pos) + pos + 8 === data.length,
    'Ожидается один двоичный блок без вложений.',
  )
  let g: GLTF.IGLTF
  try {
    g = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(20, pos)))
  } catch {
    throw new InvalidFile('Описание модели повреждено. Повторите экспорт GLB.')
  }
  safeTree(g)
  valid(
    g?.asset?.version === '2.0' &&
      g.buffers?.length === 1 &&
      g.buffers[0].byteLength <= data.length - pos - 8,
    'Проверьте версию и встроенный буфер.',
  )
  valid(
    !g.extensionsUsed?.length && !g.extensionsRequired?.length,
    'Расширения не поддерживаются. Экспортируйте базовый glTF 2.0 без сжатия геометрии.',
  )
  valid(
    !g.skins?.length && !g.animations?.length && !g.cameras?.length,
    'Удалите камеры, анимацию и скелет. Для каталога нужна статическая геометрия.',
  )
  valid(
    g.scenes?.length === 1 &&
      g.nodes?.length &&
      g.nodes.length <= 256 &&
      g.meshes?.length &&
      g.meshes.length <= limits.parts,
    'Оставьте одну сцену, до 256 узлов и 160 сеток.',
  )
  valid(
    (g.materials?.length || 0) <= limits.slots && (g.images?.length || 0) <= 32,
    'Допускается до 32 материалов и 32 встроенных изображений.',
  )
  valid(
    g.accessors?.length &&
      g.accessors.length <= 1600 &&
      g.bufferViews?.length &&
      g.bufferViews.length <= 1700,
    'Слишком сложная структура буферов GLB.',
  )
  let scalarCount = 0
  for (const accessor of g.accessors) {
    valid(
      !accessor.sparse &&
        accessor.bufferView !== undefined &&
        Number.isSafeInteger(accessor.count) &&
        accessor.count > 0,
      'Нужны обычные непрерывные массивы вершин.',
    )
    scalarCount +=
      accessor.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type as string] ?? 16)
  }
  valid(scalarCount <= 5_000_000, 'Слишком много атрибутов вершин. Сократите геометрию.')
  for (const image of g.images || []) {
    valid(
      image.bufferView !== undefined && ['image/png', 'image/jpeg'].includes(image.mimeType || ''),
      'Текстуры должны быть встроенными PNG или JPEG.',
    )
  }
  let parts = 0
  for (const mesh of g.meshes)
    for (const prim of mesh.primitives) {
      valid(
        ++parts <= limits.parts &&
          !prim.targets?.length &&
          (prim.mode === undefined || prim.mode === 4) &&
          prim.attributes.POSITION !== undefined,
        'Нужно до 160 статических частей из треугольников без морфинга.',
      )
      valid(
        Object.keys(prim.attributes).every((k) =>
          /^(?:POSITION|NORMAL|TANGENT|TEXCOORD_[01]|COLOR_0)$/.test(k),
        ),
        'Оставьте координаты, нормали, тангенты, до двух UV и один цвет вершин.',
      )
    }
}
const cleanName = (name: string) =>
  name
    .replace(/[^\p{L}\p{M}\p{N}\s._·-]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 80)
export async function prepareGlb(
  source: Buffer,
  calibration?: Calibration,
  progress = (n: number) => {},
): Promise<Prepared> {
  header(source)
  progress(15)
  const { issues } = await validateBytes(source, { format: 'glb', maxIssues: 200 })
  const first = issues.messages.find((m) => m.severity === 0)
  valid(
    !issues.numErrors && !issues.truncated,
    'Проверка Khronos не пройдена. Исправьте GLB в редакторе' + (first ? ' · ' + first.code : ''),
  )
  progress(27)
  const io = new NodeIO().setAllowNetwork(false).setLogger(new Logger(Verbosity.SILENT))
  // IPC buffers may start at arbitrary byte offsets. glTF uses 32-bit aligned views.
  const doc = await io.readBinary(Uint8Array.from(source))
  doc.setLogger(new Logger(Verbosity.SILENT))
  const root = doc.getRoot(),
    scene = root.listScenes()[0]
  root.setDefaultScene(scene)
  let triangles = 0,
    vertices = 0,
    parts = 0
  scene.traverse((node) => {
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      const points = primitive.getAttribute('POSITION')!.getCount()
      vertices += points
      triangles += (primitive.getIndices()?.getCount() ?? points) / 3
      parts++
    }
  })
  valid(
    parts <= limits.parts &&
      vertices <= limits.vertices &&
      triangles > 0 &&
      triangles <= limits.triangles,
    'Модель превышает лимит в 120 000 треугольников, 240 000 вершин или 160 частей с учётом повторов.',
  )
  let fallback: Material | undefined
  for (const mesh of root.listMeshes())
    for (const p of mesh.listPrimitives()) {
      if (!p.getMaterial()) {
        fallback ??= doc.createMaterial('Основной').setMetallicFactor(0)
        p.setMaterial(fallback)
      }
    }
  await doc.transform(
    prune({ keepSolidTextures: true }),
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
  )
  const materials = root.listMaterials()
  valid(
    materials.length > 0 && materials.length <= limits.slots,
    'Для частей, включая стандартный материал, нужно до 32 материалов.',
  )
  const slots = materials.map((mat, index) => cleanName(mat.getName()) || 'Материал ' + (index + 1))
  const { min, max } = getBounds(scene)
  const bounds: ModelMeta['bounds'] = [...min, ...max]
  valid(
    bounds.every((v) => Number.isFinite(v) && Math.abs(v) < 1e6) &&
      min.every((v, i) => max[i] - v >= 0.000001),
    'У изделия должны быть три ненулевых размера и корректные координаты.',
  )
  const size = geometry(bounds, identity).size
  let meta: ModelMeta = { ...identity, originalSize: size, size, slots, triangles, bounds }
  if (calibration) {
    const reason = calibrationError(meta, calibration)
    valid(!reason, reason)
    meta = calibrated(meta, calibration)
  }
  progress(40)
  let pixels = 0,
    webPixels = 0
  const colors = new Map<Material, Vec3>()
  for (const texture of root.listTextures()) {
    const data = texture.getImage()
    valid(data, 'Отсутствует встроенная текстура')
    const pic = sharp(data, { limitInputPixels: limits.texture ** 2, failOn: 'warning' })
    const info = await pic.metadata().catch(() => {
      throw new InvalidFile('Проверьте текстуру. Допустимы PNG или JPEG до 2048 × 2048.')
    })
    valid(
      info.width <= limits.texture &&
        info.height <= limits.texture &&
        (info.pages || 1) === 1 &&
        'image/' + info.format === texture.getMimeType(),
      'Размер или содержимое текстуры не соответствует PNG/JPEG до 2048 × 2048.',
    )
    pixels += info.width * info.height
    valid(
      pixels <= limits.pixels,
      'Превышено 8 388 608 пикселей исходных текстур. Уменьшите разрешение или число карт.',
    )
    // Proportional reduction keeps the total GPU allocation bounded even for many small textures.
    const edge = Math.max(
      1,
      Math.floor(Math.min(limits.webTexture, Math.max(info.width, info.height) / Math.SQRT2)),
    )
    const reduced = pic.resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    const converted = await (
      info.hasAlpha
        ? reduced.png({ compressionLevel: 8 })
        : reduced.jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    ).toBuffer({ resolveWithObject: true })
    webPixels += converted.info.width * converted.info.height
    texture.setImage(converted.data).setMimeType('image/' + converted.info.format)
  }
  valid(webPixels <= limits.webPixels + 8192, 'Суммарное разрешение текстур превышает веб-бюджет.')
  for (const [i, mat] of materials.entries()) {
    const base = mat.getBaseColorFactor()
    const image = mat.getBaseColorTexture()?.getImage()
    const rgb = image
      ? await sharp(image)
          .resize(1, 1, { fit: 'fill' })
          .toColourspace('srgb')
          .removeAlpha()
          .raw()
          .toBuffer()
      : [255, 255, 255]
    colors.set(mat, base.slice(0, 3).map((v, n) => Math.pow(v, 1 / 2.2) * rgb[n]) as Vec3)
    mat.setName('FormaPart' + i)
  }
  // Remove source names, paths and custom metadata before publishing any geometry.
  for (const property of doc
    .getGraph()
    .listEdges()
    .map((e) => e.getChild())) {
    if (property.propertyType !== PropertyType.MATERIAL) property.setName('')
    property.setExtras({})
  }
  root.setExtras({})
  const asset = root.getAsset()
  delete asset.copyright
  asset.generator = 'Forma'
  progress(62)
  const web = Buffer.from(await io.writeBinary(doc))
  valid(
    web.length <= limits.glb * MiB,
    'Подготовленная модель больше 16 МиБ. Упростите геометрию и текстуры.',
  )
  meta.memory = Math.ceil(
    (webPixels * 16) / 3 + root.listAccessors().reduce((s, a) => s + (a.getArray()?.byteLength || 0), 0),
  )
  meta.parts = parts
  const checked = await validateBytes(web, { format: 'glb', maxIssues: 200 })
  valid(
    !checked.issues.numErrors && !checked.issues.truncated,
    'Экспорт веб-версии не прошёл контроль. Проверьте атрибуты вершин и материалы.',
  )
  progress(76)
  const poster = await renderModel(scene, meta, colors)
  const thumb = await sharp(poster).resize(250).webp().toBuffer()
  progress(90)
  const plan = await renderModel(scene, meta, colors, true)
  return { meta, web, poster, thumb, plan }
}
