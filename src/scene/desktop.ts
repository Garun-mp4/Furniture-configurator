import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { shadow } from './room'

export function accessoryShadow(
  parent: T.Group,
  x: number,
  z: number,
  diameter: number,
  opacity: number,
) {
  const mask = shadow(diameter, diameter, opacity)
  const c = (mask.material.map!.image as HTMLCanvasElement).getContext('2d')!
  c.clearRect(0, 0, 128, 128)
  const shade = c.createRadialGradient(64, 64, 28, 64, 64, 64)
  shade.addColorStop(0, 'black')
  shade.addColorStop(1, 'transparent')
  c.filter = 'none'
  c.fillStyle = shade
  c.fillRect(0, 0, 128, 128)
  mask.position.set(x, 0.85, z)
  parent.add(mask)
}

// All measurements are millimetres. Batch details that share a finish.
export function desktop(root: T.Group, w: number, d: number) {
  function batch(
    parent: T.Group,
    pieces: T.BufferGeometry[],
    options: T.MeshStandardMaterialParameters,
  ) {
    const mesh = new T.Mesh(
      mergeGeometries(pieces.map((g) => (g.index ? g.toNonIndexed() : g))),
      new T.MeshStandardMaterial(options),
    )
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  const laptop = new T.Group()
  laptop.position.set(-Math.min(w * 0.16, 175), 0, Math.min(d * 0.16, 122))
  laptop.rotation.y = -0.09
  root.add(laptop)
  const slab = (width: number, height: number, depth: number, y: number, r: number) => {
    // Rounded plan corners and a much smaller bevel in the thickness direction.
    const a = width / 2 - r,
      b = depth / 2 - r
    const outline = new T.Shape()
    outline.moveTo(-a, -b - r)
    outline.lineTo(a, -b - r)
    outline.absarc(a, -b, r, -Math.PI / 2, 0, false)
    outline.lineTo(a + r, b)
    outline.absarc(a, b, r, 0, Math.PI / 2, false)
    outline.lineTo(-a, b + r)
    outline.absarc(-a, b, r, Math.PI / 2, Math.PI, false)
    outline.lineTo(-a - r, -b)
    outline.absarc(-a, -b, r, Math.PI, Math.PI * 1.5, false)
    const bevel = Math.min(1.35, height * 0.3)
    const g = new T.ExtrudeGeometry(outline, {
      depth: height - 2 * bevel,
      bevelSegments: 3,
      bevelThickness: bevel,
      bevelSize: bevel,
      curveSegments: 5,
    })
    g.deleteAttribute('uv')
    return g.rotateX(-Math.PI / 2).translate(0, y + bevel - height / 2, 0)
  }
  const silver = { color: 0xbfc0c1, metalness: 0.54, roughness: 0.43 }
  batch(laptop, [slab(332, 11, 220, 7.2, 12), slab(332, 4.1, 220, 15.3, 12)], silver)
  const seams: T.BufferGeometry[] = [slab(331, 1.35, 219, 12.95, 12)]
  function slot(x: number, z: number, length: number) {
    const g = new RoundedBoxGeometry(1.4, 3.8, length, 2, 0.65)
    g.deleteAttribute('uv')
    seams.push(g.translate(x, 7.7, z))
  }
  for (const x of [-167, 167]) {
    slot(x, -78, 11)
    slot(x, -57, 11)
    slot(x, -33, x < 0 ? 5 : 21)
  }
  const notch = new RoundedBoxGeometry(54, 2.4, 2.1, 2, 1).translate(0, 11.9, 111)
  notch.deleteAttribute('uv')
  seams.push(notch)
  batch(laptop, seams, { color: 0x292a30, roughness: 0.6 })
  batch(laptop, [new T.CylinderGeometry(11, 11, 0.25, 32).translate(0, 17.42, 0)], {
    color: 0xe1e3e6,
    metalness: 0.42,
    roughness: 0.25,
  })
  const shadeUnderLaptop = shadow(345, 229, 0.42)
  shadeUnderLaptop.position.y = 0.85
  laptop.add(shadeUnderLaptop)

  const lamp = new T.Group()
  lamp.position.set(Math.min(w * 0.31, 445), 0, -Math.min(d * 0.09, 80))
  root.add(lamp)
  const turn = (points: number[][]) =>
    new T.LatheGeometry(
      points.map(([r, y]) => new T.Vector2(r, y)),
      48,
    )
  const brass = batch(
    lamp,
    [
      turn([
        [0, 1],
        [72, 1],
        [77, 3],
        [77, 10],
        [75, 13],
        [68, 15],
        [16, 16],
        [11, 19],
        [10, 25],
        [7, 28],
        [7, 333],
        [0, 333],
      ]),
      turn([
        [0, 391],
        [12, 391],
        [12, 396],
        [9, 400],
        [0, 401],
      ]),
      turn([
        [123, 292],
        [124, 292],
        [124, 295],
        [123, 295],
      ]),
    ],
    { color: 0xc19453, metalness: 0.84, roughness: 0.26, envMapIntensity: 1.55 },
  )
  brass.material.side = T.DoubleSide
  const shade = turn([
    [122, 293],
    [123, 295],
    [121, 311],
    [115, 332],
    [104, 351],
    [89, 368],
    [71, 380],
    [49, 389],
    [24, 394],
    [0, 395],
  ])
  shade.computeVertexNormals()
  const tint = []
  for (let i = 0; i < shade.attributes.position.count; i++) {
    const t = (shade.attributes.position.getY(i) - 293) / 102
    const f = 0.91 + 0.09 * Math.sin(t * Math.PI) - 0.2 * t * t
    tint.push(f, f * 0.91, f * 0.74)
  }
  shade.setAttribute('color', new T.Float32BufferAttribute(tint, 3))
  const dome = batch(lamp, [shade], {
    vertexColors: true,
    roughness: 0.36,
    emissive: 0xffdda8,
    emissiveIntensity: 0.23,
    side: T.DoubleSide,
  })
  dome.castShadow = false
  batch(lamp, [new T.CylinderGeometry(121, 121, 2, 48).translate(0, 294, 0)], {
    color: 0xffe6bf,
    emissive: 0xffdfac,
    emissiveIntensity: 1,
  })
  accessoryShadow(lamp, 0, 0, 167, 0.5)
}
