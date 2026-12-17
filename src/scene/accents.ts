import * as T from 'three'
import { desktop, accessoryShadow } from './desktop'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Item } from '../core/model'
import type { WindowFill } from './surface'

// Small removable styling items for the example room. Bake their transforms once.
export function accents(o: Item, fill?: WindowFill) {
  const meshes: T.BufferGeometry[] = []
  const root = new T.Group()
  const cream = '#f5ebe0',
    iron = '#363439'
  function part(
    g: T.BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    ax = 0,
    ay = 0,
    az = 0,
  ) {
    g.rotateX(ax)
    g.rotateY(ay)
    g.rotateZ(az)
    g.translate(x, y, z)
    const c = new T.Color(color)
    const rgb = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i)
    g.setAttribute('color', new T.BufferAttribute(rgb, 3))
    meshes.push(g.index ? g.toNonIndexed() : g)
  }
  function vase(x: number, z: number, r: number, h: number, color: string) {
    const profile = [
      [0, 0],
      [0.56, 0],
      [0.7, 0.024],
      [0.82, 0.09],
      [0.94, 0.22],
      [1, 0.44],
      [0.97, 0.59],
      [0.86, 0.72],
      [0.62, 0.84],
      [0.41, 0.91],
      [0.39, 0.98],
      [0.38, 1],
      [0.31, 1],
      [0.29, 0.77],
    ]
    part(
      new T.LatheGeometry(
        profile.map(([a, b]) => new T.Vector2(a * r, b * h)),
        40,
      ),
      color,
      x,
      0,
      z,
    )
  }
  function plant(x: number, z: number, h: number, trail = false) {
    const greens = ['#40501b', '#6a822a', '#83943b', '#2c471d']
    for (let i = 0; i < 11; i++) {
      const a = i * 2.39,
        l = 125 + Math.sin(i * 42) * 55,
        up = trail ? 65 + Math.cos(i) * 48 : 220 + Math.sin(i * 2) * 110
      const pts = Array.from({ length: 7 }, (_, j) => {
        const t = j / 6
        return new T.Vector3(
          x + Math.sin(a) * l * t,
          h + up * t - (trail && i % 3 === 0 ? 345 * t ** 4 : 0),
          z + Math.cos(a) * l * t * 0.45 + (trail ? 195 * Math.sin(t * 1.65) : 0),
        )
      })
      part(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 8, 2, 4), greens[0], 0, 0, 0)
      pts.slice(2).forEach(({ x, y, z }, j) => {
        const leaf = new T.PlaneGeometry(1, 1, 4, 7)
        const pos = leaf.attributes.position
        const length = (trail ? 86 : 56) * (0.8 + 0.22 * Math.sin(i + j * 3))
        for (let k = 0; k < pos.count; k++) {
          const t = pos.getY(k) + 0.5
          const across = pos.getX(k) * Math.sin(t * Math.PI) ** 0.62
          pos.setXYZ(
            k,
            across * length * 0.68,
            t * length,
            length * (0.15 * Math.sin(t * Math.PI) - 0.17 * across ** 2),
          )
        }
        leaf.computeVertexNormals()
        part(
          leaf,
          greens[(i + j) % 4],
          x,
          y,
          z,
          0.5 + 0.37 * Math.sin(j),
          a + j * 0.65,
          (j % 2 ? 1 : -1) * (0.9 + 0.52 * Math.cos(i + j)),
        )
      })
    }
  }
  if (o.sku === 'desk' || o.sku === 'office') {
    desktop(root, o.w, o.d)
  } else if (o.sku === 'dresser') {
    vase(-105, 8, 85, 173, cream)
    plant(-105, 8, 166)
    part(new T.CylinderGeometry(55, 52, 96, 40), '#bd9e79', 174, 48, -22)
    part(new T.CylinderGeometry(32, 32, 49, 40), '#a78155', 174, 120, -22)
    part(new T.CylinderGeometry(47, 42, 87, 40), cream, 310, 44, 10)
    part(new T.CylinderGeometry(40, 40, 2, 40), '#dfcdb9', 310, 88, 10)
    accessoryShadow(root, -105, 8, 152, 0.53)
    accessoryShadow(root, 174, -22, 125, 0.52)
    accessoryShadow(root, 310, 10, 110, 0.46)
    root.scale.setScalar(Math.min(1, o.w / 790, o.d / 300))
  } else if (o.sku === 'hanging') {
    const jars: T.BufferGeometry[] = []
    for (const x of [-o.w * 0.33, -o.w * 0.19]) {
      const r = Math.min(53, o.w * 0.055)
      const jar = new T.LatheGeometry(
        [
          [0, 0],
          [r - 4, 0],
          [r, 5],
          [r, 134],
          [r - 4, 144],
          [r - 17, 149],
          [r - 17, 164],
        ].map(([x, y]) => new T.Vector2(x, y)),
        28,
      )
      jars.push(jar.translate(x, 0, 0))
      part(new T.CylinderGeometry(r - 11, r - 11, 23, 32), iron, x, 171, 0)
      part(new T.CylinderGeometry(r - 10, r - 10, 4, 32), '#d0bfa5', x, 170, 0)
    }
    const glass = new T.Mesh(
      mergeGeometries(jars),
      new T.MeshStandardMaterial({
        color: '#a79d87',
        metalness: 0.45,
        roughness: 0.17,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    )
    root.add(glass)
    const n = Math.max(0, Math.min(7, Math.floor((o.h - 2 * o.t - 18) / 13)))
    if (o.w > 740 && o.d > 190)
      for (let j = 0; j < n; j++)
        part(
          new T.CylinderGeometry(87, 71, 11, 32),
          j % 2 ? '#ddd2c0' : cream,
          o.w * 0.124,
          -o.h + o.t + 6 + j * 13,
          0,
        )
    const right = o.w * 0.34
    vase(right, 0, Math.min(85, o.w * 0.12), 130, '#ac9474')
    plant(right, 0, 120, true)
  }
  if (meshes.length) {
    const batch = mergeGeometries(meshes)
    const mesh = new T.Mesh(
      batch,
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.54, side: T.DoubleSide }),
    )
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
  }
  root.position.y = o.h
  if (fill)
    root.traverse((m) => {
      if (m instanceof T.Mesh && m.material instanceof T.MeshStandardMaterial) fill.attach(m.material)
    })
  return root
}
