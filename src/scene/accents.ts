import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Item } from '../core/model'

// Small removable styling items for the example room. Bake their transforms once.
export function accents(o: Item) {
  const meshes: T.BufferGeometry[] = []
  const root = new T.Group()
  const cream = '#ede4d6',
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
      [0.7, 0],
      [0.97, 0.08],
      [1, 0.55],
      [0.95, 0.7],
      [0.43, 0.93],
      [0.44, 1],
      [0.3, 1],
      [0.27, 0.77],
    ]
    part(
      new T.LatheGeometry(
        profile.map(([a, b]) => new T.Vector2(a * r, b * h)),
        24,
      ),
      color,
      x,
      0,
      z,
    )
  }
  function plant(x: number, z: number, h: number, trail = false) {
    const greens = ['#535b2d', '#75864b', '#859650', '#404e29']
    for (let i = 0; i < 11; i++) {
      const a = i * 2.39,
        l = 120 + Math.sin(i * 42) * 60,
        up = trail ? 65 + Math.cos(i) * 48 : 220 + Math.sin(i * 2) * 110
      const pts = Array.from({ length: 7 }, (_, j) => {
        const t = j / 6
        return new T.Vector3(
          x + Math.sin(a) * l * t,
          h + up * t - (trail && i % 3 === 0 ? 385 * t * t : 0),
          z + Math.cos(a) * l * t + (trail ? 170 * t : 0),
        )
      })
      part(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 8, 2, 4), greens[0], 0, 0, 0)
      pts
        .slice(2)
        .forEach(({ x, y, z }, j) =>
          part(
            new T.SphereGeometry(1, 7, 5).scale(trail ? 24 : 12, trail ? 39 : 28, 6),
            greens[(i + j) % 4],
            x,
            y,
            z,
            j * 0.7,
            a,
            a + j * 0.4,
          ),
        )
    }
  }
  if (o.sku === 'desk') {
    const x = o.w * 0.31
    part(new T.CylinderGeometry(82, 90, 13, 28), '#bfaa89', x, 7, 0)
    part(new T.CylinderGeometry(8, 8, 325, 12), '#af8762', x, 171, 0)
    part(new T.SphereGeometry(133, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), cream, x, 327, 0)
    part(new RoundedBoxGeometry(355, 15, 230, 2, 6), '#b5b3ac', -55, 9, 38)
    part(new RoundedBoxGeometry(350, 222, 10, 2, 4), iron, -55, 119, -105, -0.24)
    part(new T.BoxGeometry(321, 188, 2), '#51545a', -55, 120, -100, -0.24)
    part(new T.BoxGeometry(298, 2, 105), iron, -55, 17, -6)
  } else if (o.sku === 'dresser') {
    vase(-65, 8, 82, 185, cream)
    plant(-65, 8, 158)
    vase(213, -32, 45, 144, '#c7af91')
    part(new T.CylinderGeometry(48, 48, 103, 24), cream, 310, 52, 10)
  } else if (o.sku === 'hanging') {
    let left = -o.w * 0.42
    for (let i = 0; i < 9; i++) {
      const w = 23 + ((i * 31) % 32),
        h = 185 + ((i * 67) % 124)
      part(
        new RoundedBoxGeometry(w, h, 158, 1, 2),
        ['#b19b7c', cream, '#d7cbbb', '#968373'][i % 4],
        left + w / 2,
        h / 2,
        0,
        0,
        0,
        i === 8 ? -0.2 : 0,
      )
      part(new T.BoxGeometry(w * 0.65, 7, 2), '#54483a', left + w / 2, h * 0.75, 80)
      left += w + 3
    }
    vase(295, 0, 85, 130, '#bfac8d')
    plant(295, 0, 120, true)
  }
  if (meshes.length) {
    const batch = mergeGeometries(meshes)
    const mesh = new T.Mesh(batch, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }))
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
  }
  root.position.y = o.h
  return root
}
