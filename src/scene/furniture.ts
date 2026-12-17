import * as T from 'three'
import { Models, type ModelView } from './webModel'
import type { Store } from '../platform/shopContext'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { finishes, wood, rad, type Item } from '../core/model'
import { generate, type Part } from '../core/parts'
import { finishSurface, type WindowFill } from './surface'
import { paintContact } from './contact'
import { accents } from './accents'
import { disposeTree, shadow } from './room'

const previewOpacity = 0.62
const panel = (p: Part) => p.role === 'door' || p.role === 'drawer'

function geometry(p: Part, lite: boolean) {
  const { w, h, d } = p
  if (p.shape === 'round' || p.shape === 'oval' || p.shape === 'rod') {
    const g = new T.CylinderGeometry(0.5, 0.5, 1, lite ? 16 : 48)
    if (p.shape === 'rod') g.rotateZ(Math.PI / 2)
    return g.scale(w, h, d)
  }
  const radius =
    p.shape === 'soft' ? Math.min(h * 0.45, 22) : p.role === 'handle' ? 4 : panel(p) ? 2.8 : 1.9
  const g = lite ? new T.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, radius)
  const { position, normal, uv } = g.attributes
  const colors = panel(p) ? new T.BufferAttribute(new Float32Array(position.count * 3), 3) : undefined
  for (let j = 0; j < position.count; j++) {
    const cx = position.getX(j),
      cy = position.getY(j),
      cz = position.getZ(j)
    const u = Math.abs(normal.getX(j)) > 0.7 ? cz : cx,
      v = Math.abs(normal.getY(j)) > 0.7 ? cz : cy
    uv.setXY(j, (h > w ? u : v) / 590 + p.x / 3100, (h > w ? v : u) / 1750 + p.y / 1750)
    if (colors) {
      const shade = 0.47 + 0.53 * Math.max(0, normal.getZ(j))
      colors.setXYZ(j, shade, shade, shade)
    }
  }
  if (colors) g.setAttribute('color', colors)
  return g
}
export class Library {
  // Draw only the nearest solid surface in the preview, so shelves behind
  // closed doors don't accumulate opacity or flicker as the camera turns.
  previewDepth = new T.MeshBasicMaterial({ transparent: true, colorWrite: false })
  grain = new T.CanvasTexture(document.createElement('canvas'))
  mats = new Map<string, T.MeshStandardMaterial>()
  maps = new Map<string, T.Texture>()
  private texture(name: string) {
    if (!this.maps.has(name)) {
      const tex = new T.TextureLoader().load('/interiors/materials/' + name + '.webp', () =>
        this.onload(),
      )
      tex.wrapS = tex.wrapT = T.MirroredRepeatWrapping
      if (name === 'wood') tex.colorSpace = T.SRGBColorSpace
      this.maps.set(name, tex)
    }
    return this.maps.get(name)!
  }
  shapes = new Map<string, { g: T.BufferGeometry; users: number }>()
  models: Models
  constructor(
    store?: Store,
    readonly fill?: WindowFill,
  ) {
    this.models = new Models(store, fill)
    this.grain.image.width = 256
    this.grain.image.height = 1024
    this.grain.wrapS = this.grain.wrapT = T.MirroredRepeatWrapping
    this.grain.colorSpace = T.SRGBColorSpace
    const img = new Image()
    img.onload = () => {
      const c = this.grain.image as HTMLCanvasElement
      c.width = 256
      c.height = 1024
      const ctx = c.getContext('2d')!
      ctx.filter = 'grayscale(1) contrast(.43) brightness(2.04)'
      ctx.drawImage(img, 343, 0, 110, 1024, 0, 0, 256, 1024)
      this.grain.needsUpdate = true
      this.onload()
    }
    img.onerror = () => {
      // Preserve the material colour if the grain image fails to load.
      const canvas = this.grain.image as HTMLCanvasElement
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      this.grain.needsUpdate = true
      this.onload()
    }
    img.src = '/floor.jpg'
  }
  onload = () => {}
  material(p: Part, preview: boolean) {
    const k = p.mat,
      grain = wood.includes(k),
      mirror = k === 'mirror',
      glass = k === 'glass',
      metal = k === 'steel' || p.role === 'handle'
    const id = [k, metal, p.role === 'light', panel(p), p.color, preview].join()
    if (!this.mats.has(id)) {
      const m = new T.MeshStandardMaterial({
        color: p.color || finishes[k][1],
        vertexColors: panel(p),
        metalness: mirror ? 1 : metal ? 0.72 : 0,
        roughness: grain ? 0.96 : mirror ? 0.035 : k === 'gloss' || glass ? 0.13 : metal ? 0.3 : 0.72,
        envMapIntensity: mirror ? 2 : metal ? 1 : 0.34,
        transparent: glass || preview,
        opacity: (glass ? 0.36 : 1) * (preview ? previewOpacity : 1),
        depthWrite: !glass && !preview,
        map: grain ? (k === 'walnut' || k === 'wenge' ? this.texture('wood') : this.grain) : null,
        normalMap: grain ? this.texture('grain-normal') : null,
        normalScale: new T.Vector2(0.32, 0.32),
        roughnessMap: grain ? this.texture('grain-rough') : null,
        emissive: p.role === 'light' ? 0xffdf95 : 0,
      })
      if (!mirror && !metal && !glass) finishSurface(m, true)
      this.fill?.attach(m)
      this.mats.set(id, m)
    }
    return this.mats.get(id)!
  }
  release(mesh: T.Mesh) {
    const k = mesh.userData.key,
      rec = this.shapes.get(k)
    if (rec && --rec.users === 0) {
      rec.g.dispose()
      this.shapes.delete(k)
    }
    mesh.removeFromParent()
  }
  mesh(p: Part, lite: boolean, preview: boolean) {
    const key = [p.w, p.h, p.d, p.shape, p.role === 'handle', panel(p), lite].join()
    if (!this.shapes.has(key)) this.shapes.set(key, { g: geometry(p, lite), users: 0 })
    const rec = this.shapes.get(key)!
    rec.users++
    const mesh = new T.Mesh(rec.g, this.material(p, preview))
    mesh.userData.key = key
    mesh.receiveShadow = true
    mesh.castShadow = !preview && p.mat !== 'glass'
    if (preview) {
      mesh.renderOrder = p.mat === 'glass' ? 3 : 2
      if (p.mat !== 'glass') {
        const depth = new T.Mesh(rec.g, this.previewDepth)
        depth.renderOrder = 1
        depth.raycast = () => {}
        mesh.add(depth)
      }
    }
    return mesh
  }
  prune(models: IterableIterator<Furniture>) {
    if (this.mats.size < 28) return
    const used = new Set<T.Material | T.Material[]>()
    for (const m of models) for (const p of m.pieces) used.add(p.mesh.material)
    for (const [key, m] of this.mats)
      if (!used.has(m)) {
        m.dispose()
        this.mats.delete(key)
      }
  }
  dispose() {
    this.previewDepth.dispose()
    this.grain.dispose()
    this.maps.forEach((t) => t.dispose())
    this.mats.forEach((m) => m.dispose())
    this.shapes.forEach((v) => v.g.dispose())
    this.onload = () => {}
  }
}
export type Pose = { doors: boolean; drawers: boolean; inside: boolean; section: number }
export const closed: Pose = { doors: false, drawers: false, inside: false, section: -1 }
export class Furniture {
  root = new T.Group()
  model?: ModelView
  pieces: { mesh: T.Mesh; part: Part; mirror?: Reflector }[] = []
  decor?: T.Group
  shade = shadow(1, 1, 0.62)
  private footprint = ''
  private pendingContact?: () => void
  finishContact() {
    this.pendingContact?.()
    this.pendingContact = undefined
  }
  highlight = new T.Mesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({ color: 0x0071e3, opacity: 0.13, transparent: true, depthWrite: false }),
  )
  simple = false
  reflect = false
  preview = false
  get contactOpacity() {
    return this.preview ? 0.24 : this.item?.asset ? 0.31 : 0.62
  }
  item!: Item
  key = ''
  pose = closed
  swing = 0
  pull = 0
  constructor(public lib: Library) {
    this.root.add(this.shade, this.highlight)
  }
  update(o: Item, lite: boolean, reflect: boolean, preview = false, resizing = false) {
    const { x, y, z, angle, ...config } = o
    this.simple = lite
    this.reflect = reflect
    this.preview = preview
    this.item = o
    this.root.position.set(x, y, z)
    this.root.rotation.y = rad(angle)
    this.shade.visible = y === 0
    const key = JSON.stringify([config, lite, reflect, preview])
    if (this.key === key) return
    this.key = key
    if (this.decor) disposeTree(this.decor)
    this.model?.dispose()
    this.model = o.asset
      ? this.lib.models.show(o, this.root, preview, () => this.lib.onload())
      : undefined
    if (o.decor && !o.asset && !lite) {
      this.decor = accents(o, this.lib.fill)
      if (preview)
        this.decor.traverse((m) => {
          if (m instanceof T.Mesh) {
            m.material.transparent = true
            m.material.opacity *= previewOpacity
            m.castShadow = false
            m.renderOrder = 2
          }
        })
      this.root.add(this.decor)
    }
    const old = this.pieces
    const parts = generate(o)
    this.pieces = parts.map((part) => {
      const mesh = this.lib.mesh(part, lite, preview)
      mesh.userData.id = o.id
      mesh.userData.section = part.section
      this.root.add(mesh)
      let mirror: Reflector | undefined
      if (
        part.mat === 'mirror' &&
        reflect &&
        (part.role === 'door' || part.role === 'glass') &&
        part.w > 65 &&
        part.h > 65
      ) {
        mirror = new Reflector(new T.PlaneGeometry(part.w, part.h), {
          textureWidth: 384,
          textureHeight: 512,
          color: 0xbababa,
          clipBias: 0.001,
          multisample: 0,
        })
        mirror.position.z = part.d / 2 + 0.5
        mesh.add(mirror)
        const render = mirror.onBeforeRender.bind(mirror)
        mirror.onBeforeRender = (...args) => {
          for (const p of this.pieces) if (p.mirror && p.mirror !== mirror) p.mirror.visible = false
          render(...args)
          for (const p of this.pieces) if (p.mirror) p.mirror.visible = true
        }
      }
      return { mesh, part, mirror }
    })
    this.clear(old)
    this.highlight.renderOrder = preview ? 4 : 0
    this.shade.material.opacity = this.contactOpacity
    const footprint = [o.sku, o.asset, o.w, o.d, o.t, o.base, o.legs, o.top, o.pedestal, o.mode].join()
    // Scale the previous mask while dragging. Rasterize the final shape once.
    this.shade.scale.set((o.w + 360) / 1.52, (o.d + 360) / 1.52, 1)
    this.pendingContact =
      footprint === this.footprint
        ? undefined
        : () => {
            paintContact(this.shade.material.map!, o, parts)
            this.footprint = footprint
          }
    if (!resizing || !this.footprint) this.finishContact()
    this.shade.position.y = 12
    this.place()
  }
  clear(parts: typeof this.pieces) {
    parts.forEach(({ mesh, mirror }) => {
      this.lib.release(mesh)
      if (mirror) {
        mirror.geometry.dispose()
        mirror.dispose()
      }
    })
  }
  place() {
    const o = this.item,
      pose = this.pose
    for (const { mesh, part: p } of this.pieces) {
      mesh.visible = !(pose.inside && (p.swing || p.slide))
      const a = (p.swing || 0) * this.swing
      const pivot = p.pivot || 0,
        dx = p.x - pivot,
        dz = p.z - o.d / 2
      mesh.rotation.y = a
      mesh.position.set(
        pivot + dx * Math.cos(a) + dz * Math.sin(a) + (p.slide || 0) * this.swing,
        p.y,
        o.d / 2 + dz * Math.cos(a) - dx * Math.sin(a) + (p.pull || 0) * this.pull,
      )
    }
    const i = pose.section,
      s = o.sections[i]
    this.highlight.visible = !o.asset && !!s && pose.inside
    if (s && pose.inside) {
      this.highlight.scale.set(s.width, o.h - 2 * o.t, 5)
      this.highlight.position.set(
        -o.w / 2 + o.t + s.width / 2 + o.sections.slice(0, i).reduce((a, v) => a + v.width + o.t, 0),
        o.h / 2,
        o.d / 2,
      )
    }
  }
  animate(dt: number) {
    const step = (v: number, on: boolean) => (on ? Math.min(1, v + dt * 2.7) : Math.max(0, v - dt * 2.7))
    const a = step(this.swing, this.pose.doors),
      b = step(this.pull, this.pose.drawers)
    if (a === this.swing && b === this.pull) return false
    this.swing = a
    this.pull = b
    this.place()
    return true
  }
  dispose() {
    if (this.decor) disposeTree(this.decor)
    this.model?.dispose()
    this.root.removeFromParent()
    this.clear(this.pieces)
    this.highlight.geometry.dispose()
    this.highlight.material.dispose()
    this.shade.material.map?.dispose()
    this.shade.material.dispose()
    this.shade.geometry.dispose()
  }
}
