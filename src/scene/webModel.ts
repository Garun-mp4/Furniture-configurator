import * as T from 'three'
import { finishSurface, type WindowFill } from './surface'
import { finishes, type Finish, type Item } from '../core/model'
import { geometry, limits, MiB } from '../platform/calibration'
import type { ModelMeta } from '../platform/schema'
type Source = { site: { models: Record<string, ModelMeta> }; media: (id: string) => string }
type PartView = Pick<Item, 'asset' | 'id' | 'slots' | 'w' | 'h' | 'd'>

const failure =
  'Модель не загрузилась. Проверьте сеть и повторите. Если версия недоступна, запросите восстановление у компании.'
function disposeSource(root: T.Group) {
  const textures = new Set<T.Texture>(),
    materials = new Set<T.Material>(),
    shapes = new Set<T.BufferGeometry>()
  root.traverse((m) => {
    if (!(m instanceof T.Mesh)) return
    shapes.add(m.geometry)
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) materials.add(mat)
  })
  for (const mat of materials) {
    for (const v of Object.values(mat)) if (v instanceof T.Texture) textures.add(v)
    mat.dispose()
  }
  for (const t of textures) {
    t.dispose()
    if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close()
  }
  for (const g of shapes) g.dispose()
}
async function load(url: string, controller: AbortController) {
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)])
  const [r, { GLTFLoader }] = await Promise.all([
    fetch(url, { credentials: 'same-origin', signal, cache: 'no-store' }),
    import('three/addons/loaders/GLTFLoader.js'),
  ])
  if (
    !r.ok ||
    r.headers.get('content-type') !== 'model/gltf-binary' ||
    Number(r.headers.get('content-length')) > limits.glb * MiB
  )
    throw Error(failure)
  const data = await r.arrayBuffer()
  if (data.byteLength > limits.glb * MiB) throw Error(failure)
  const manager = new T.LoadingManager()
  manager.setURLModifier((value) => {
    if (!value.startsWith('blob:')) throw Error('Внешняя текстура недоступна')
    return value
  })
  const { scene } = await new GLTFLoader(manager).parseAsync(data, '')
  if (signal.aborted) {
    disposeSource(scene)
    throw Error(failure)
  }
  return scene
}

type Entry = { count: number; source?: T.Group; promise: Promise<T.Group>; controller: AbortController }
export class Models {
  private loaded = new Map<string, Entry>()
  constructor(
    private store?: Source,
    private fill?: WindowFill,
  ) {}
  show(item: PartView, parent: T.Group, preview: boolean, redraw: () => void) {
    const id = item.asset!,
      meta = this.store?.site.models[id]
    if (!this.store || !meta) throw Error(failure)
    const url = this.store.media(id)
    let e = this.loaded.get(url)
    if (!e) {
      const controller = new AbortController()
      const current: Entry = { count: 0, controller, promise: load(url, controller) }
      current.promise.then(
        (group) => {
          current.source = group
        },
        () => {
          if (this.loaded.get(url) === current) this.loaded.delete(url)
        },
      )
      this.loaded.set(url, current)
      e = current
    }
    const entry = e
    entry.count++
    return new ModelView(
      item,
      meta,
      parent,
      preview,
      redraw,
      entry,
      () => {
        if (--entry.count) return
        queueMicrotask(() => {
          if (entry.count) return
          entry.controller.abort()
          if (entry.source) disposeSource(entry.source)
          if (this.loaded.get(url) === entry) this.loaded.delete(url)
        })
      },
      this.fill,
    )
  }
}
export function orient(root: T.Group, meta: ModelMeta) {
  const { translation, factor } = geometry(meta.bounds, meta)
  root.rotation.set(...(meta.rot.map((n) => (n * Math.PI) / 2) as [number, number, number]), 'ZYX')
  root.scale.setScalar(factor)
  root.position.set(...translation)
}
export function slotIndex(m: T.Material) {
  return Number(/^FormaPart(\d+)/.exec(m.name)?.[1] ?? -1)
}
export function recolor(material: T.MeshStandardMaterial, choice?: Finish, preview = false) {
  const m = material.clone()
  if (choice) {
    m.color.set(finishes[choice][1])
    m.vertexColors = false
    m.map = null
    m.metalnessMap = null
    m.roughnessMap = null
    m.metalness = choice === 'steel' ? 0.72 : choice === 'mirror' ? 1 : 0
    m.roughness = choice === 'gloss' || choice === 'mirror' ? 0.11 : choice === 'steel' ? 0.34 : 0.68
    m.emissive.set(0)
    m.opacity = choice === 'glass' ? 0.35 : 1
    m.transparent = choice === 'glass'
    m.depthWrite = !m.transparent
    m.alphaTest = 0
  }
  if (m.isMeshStandardMaterial && !m.transparent && m.metalness < 0.5) finishSurface(m)
  if (preview) {
    m.transparent = true
    m.opacity *= 0.76
  }
  return m
}

export class ModelView {
  group = new T.Group()
  meshes: T.Mesh[] = []
  private materials: T.Material[] = []
  private dead = false
  state: 'loading' | 'ready' | 'error' = 'loading'
  private guide: T.LineSegments<T.EdgesGeometry, T.LineBasicMaterial>
  constructor(
    item: PartView,
    meta: ModelMeta,
    parent: T.Group,
    preview: boolean,
    redraw: () => void,
    entry: Entry,
    private release: () => void,
    fill?: WindowFill,
  ) {
    const guideShape = new T.BoxGeometry(item.w, item.h, item.d)
    this.guide = new T.LineSegments(
      new T.EdgesGeometry(guideShape),
      new T.LineBasicMaterial({ color: 0x5076aa }),
    )
    guideShape.dispose()
    this.guide.position.y = item.h / 2
    parent.add(this.guide, this.group)
    orient(this.group, meta)
    const attach = (scene: T.Group) => {
      if (this.dead) return
      const clone = scene.clone(true)
      const mapping = new Map<T.Material, T.Material>()
      clone.traverse((m) => {
        if (!(m instanceof T.Mesh)) return
        const base = m.material as T.MeshStandardMaterial
        const index = slotIndex(base)
        if (!mapping.has(base)) {
          const mat = recolor(base, item.slots?.[index], preview)
          if (mat.isMeshStandardMaterial) fill?.attach(mat)
          mapping.set(base, mat)
          this.materials.push(mat)
        }
        m.material = mapping.get(base)!
        m.userData.id = item.id
        m.userData.slot = index
        m.receiveShadow = true
        m.castShadow = !preview && m.material.opacity > 0.4
        m.renderOrder = preview ? 2 : 0
        this.meshes.push(m)
      })
      if (!this.meshes.length) throw Error(failure)
      this.guide.visible = false
      this.group.add(clone)
      this.state = 'ready'
      redraw()
    }
    if (entry.source) attach(entry.source)
    else
      entry.promise.then(attach).catch(() => {
        if (!this.dead) {
          this.state = 'error'
          this.guide.material.color.set(0xc75138)
          redraw()
        }
      })
  }
  dispose() {
    this.dead = true
    this.group.removeFromParent()
    this.guide.removeFromParent()
    this.guide.geometry.dispose()
    this.guide.material.dispose()
    this.materials.forEach((m) => m.dispose())
    this.meshes = []
    this.release()
  }
}
