import * as T from 'three'
import { walls, span, finishes, wood, type Room, type Wall } from '../core/model'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export function disposeTree(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.geometry.dispose()
      for (const m of [o.material].flat()) {
        if (m.map?.userData.own) m.map.dispose()
        m.dispose()
      }
    }
  })
  root.removeFromParent()
}
export function texture(draw: (ctx: CanvasRenderingContext2D, s: number) => void, s = 256) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = s
  draw(canvas.getContext('2d')!, s)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.userData.own = true
  return map
}
export function shadow(w: number, d: number, alpha: number) {
  const mat = new T.MeshBasicMaterial({
    transparent: true,
    opacity: alpha,
    depthWrite: false,
    color: 0x321d12,
    map: texture((c, s) => {
      c.filter = 'blur(8px)'
      c.fillRect(22, 22, s - 44, s - 44)
    }, 128),
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(w * 1.52, d * 1.52), mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 2
  return mesh
}
export function buildRoom(r: Room, floorMap: T.Texture, forest: T.Texture) {
  const root = new T.Group()
  const sides = {} as Record<Wall, T.Group>
  const paint = (color: string, roughness = 0.85) => new T.MeshStandardMaterial({ color, roughness })
  function box(
    g: T.Group,
    mat: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    b = 0,
  ) {
    const m = new T.Mesh(b ? new RoundedBoxGeometry(w, h, d, 2, b) : new T.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.receiveShadow = true
    g.add(m)
    return m
  }
  const floor = paint(r.floorColor || finishes[r.floor][1], 0.58)
  if (wood.includes(r.floor) && floorMap.image) {
    const map = floorMap.clone()
    map.userData.own = true
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.repeat.set(r.d / 1900, r.w / 1900)
    map.rotation = Math.PI / 2
    map.anisotropy = 4
    map.needsUpdate = true
    floor.map = map
  }
  const plaster = paint(r.wallColor || finishes[r.wall][1])
  plaster.color.multiplyScalar(0.79)
  if (wood.includes(r.wall)) plaster.map = floorMap
  const ceil = paint('#ffffff')
  ceil.emissive.setHex(0x5a5a62)
  const trim = paint('#f5eee7')
  const charcoal = paint('#423d39')
  const frame = paint('#f7f4ed')
  const wallDepth = 130
  // Soft falloff at room edges, independent of the shadow map resolution.
  for (const mat of [floor, plaster, ceil, trim]) {
    const isFloor = mat === floor
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.roomSize = { value: new T.Vector3(r.w / 2, r.h, r.d / 2) }
      shader.vertexShader =
        'varying vec3 wp;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n wp=(modelMatrix*vec4(transformed,1.)).xyz;',
        )
      shader.fragmentShader =
        'varying vec3 wp; uniform vec3 roomSize;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
  vec3 edges=roomSize-abs(wp);
  float nearEdge=${isFloor ? 'min(edges.x,edges.z)' : mat === ceil ? 'min(edges.x,edges.z)' : 'min(max(edges.x,edges.z),min(edges.y,wp.y))'};
  float occ=1.-.24*exp(-max(0.,nearEdge)/240.)-.16*exp(-max(0.,nearEdge)/36.);
  outgoingLight*=occ*(1.-.15*wp.x/roomSize.x);
  #include <opaque_fragment>`,
        )
    }
    mat.customProgramCacheKey = () => (isFloor ? 'floor' : mat === ceil ? 'ceiling' : 'wall')
  }
  box(root, floor, 0, -45, 0, r.w, 90, r.d)
  const ceiling = box(root, ceil, 0, r.h + 40, 0, r.w, 80, r.d)
  if (r.rug) {
    const carpet = paint('#e3d6c6')
    carpet.map = texture((c, s) => {
      const pixels = c.createImageData(s, s)
      let seed = 5
      for (let i = 0; i < pixels.data.length; i += 4) {
        seed = (seed * 16807) % 2147483647
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 168 + (seed % 87)
        pixels.data[i + 3] = 255
      }
      c.putImageData(pixels, 0, 0)
    })
    carpet.map.wrapS = carpet.map.wrapT = T.RepeatWrapping
    carpet.map.repeat.set(10, 8)
    const w = r.w * 0.62,
      d = r.d * 0.46
    box(root, carpet, -r.w * 0.07, 5, -r.d * 0.048, w, 10, d, 5)
    const shade = shadow(w, d, 0.32)
    shade.position.set(-r.w * 0.07, 1, -r.d * 0.048)
    root.add(shade)
  }
  walls.forEach((side, i) => {
    const g = (sides[side] = new T.Group())
    root.add(g)
    g.rotation.y = (-i * Math.PI) / 2
    g.translateZ(-(i % 2 ? r.w : r.d) / 2)
    const len = span(r, side)
    let left = -len / 2
    function segment(a: number, b: number, low = 0, high = r.h) {
      if (b - a < 0.1 || high - low < 0.1) return
      box(g, plaster, (a + b) / 2, (low + high) / 2, -wallDepth / 2, b - a, high - low, wallDepth)
      if (!low) box(g, trim, (a + b) / 2, 42, 7, b - a, 84, 14, 2)
    }
    for (const o of r.openings.filter((o) => o.wall === side).sort((a, b) => a.offset - b.offset)) {
      const a = o.offset - len / 2,
        b = a + o.w,
        mid = (a + b) / 2,
        top = o.sill + o.h
      segment(left, a)
      segment(a, b, 0, o.sill)
      segment(a, b, top)
      left = b
      const door = o.type === 'door'
      if (door) {
        box(g, charcoal, mid, o.h / 2, -35, o.w, o.h, 40)
        box(g, trim, mid, o.h / 2, -7, o.w - 16, o.h - 16, 32, 3)
        box(g, frame, mid, top, 12, o.w + 106, 58, 25, 3)
        for (const x of [a - 25, b + 25]) box(g, frame, x, top / 2, 12, 56, top, 25, 3)
        const knob = box(g, charcoal, a + 88, 1010, 31, 56, 56, 40, 20)
        knob.castShadow = true
        box(g, charcoal, a + 145, 1010, 58, 145, 21, 24, 9)
      } else {
        const view = new T.MeshBasicMaterial({ map: forest, color: new T.Color(3.2, 3.2, 3.1) })
        const outside = new T.Mesh(new T.PlaneGeometry(o.w, o.h), view)
        const uv = outside.geometry.attributes.uv
        for (let n = 0; n < uv.count; n++) uv.setXY(n, 0.3 + uv.getX(n) * 0.21, 0.38 + uv.getY(n) * 0.31)
        outside.position.set(mid, o.sill + o.h / 2, -124)
        g.add(outside)
        for (const x of [a + 27, b - 27, mid]) box(g, charcoal, x, o.sill + o.h / 2, -77, 54, o.h, 70, 3)
        for (const y of [o.sill + 24, top - 24]) box(g, charcoal, mid, y, -77, o.w, 48, 70, 2)
        box(g, trim, mid, o.sill - 22, 0, o.w + 100, 44, 280, 4)
        for (const sign of [-1, 1]) {
          const geo = new T.PlaneGeometry(480, r.h - 52, 96, 10)
          const pos = geo.attributes.position
          for (let j = 0; j < pos.count; j++) {
            const x = pos.getX(j),
              k = 0.5 - pos.getY(j) / r.h
            pos.setXYZ(
              j,
              x * (0.92 + 0.19 * k),
              pos.getY(j),
              Math.cos(x * 0.066) * 47 + Math.sin(x * 0.021 + k) * 18,
            )
          }
          geo.computeVertexNormals()
          const linen = paint('#ddd2c8')
          linen.side = T.DoubleSide
          linen.vertexColors = true
          const colors = []
          for (let j = 0; j < pos.count; j++) {
            const v = 0.49 + 0.47 * ((pos.getZ(j) + 65) / 130)
            colors.push(v, v, v)
          }
          geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
          const curtain = new T.Mesh(geo, linen)
          curtain.position.set(
            T.MathUtils.clamp(mid + sign * (o.w / 2 + 142), -len / 2 + 274, len / 2 - 274),
            r.h / 2,
            225,
          )
          g.add(curtain)
        }
        const glow = new T.Mesh(
          new T.PlaneGeometry(o.w * 1.28, Math.min(3000, (i % 2 ? r.w : r.d) * 0.69)),
          new T.MeshBasicMaterial({
            map: texture((c) => {
              c.filter = 'blur(9px)'
              c.fillStyle = '#ffdfb6'
              c.fillRect(26, 21, 96, 198)
              c.fillRect(133, 21, 96, 198)
            }),
            transparent: true,
            blending: T.AdditiveBlending,
            opacity: 0.145,
            depthWrite: false,
          }),
        )
        glow.rotation.x = -Math.PI / 2
        glow.position.set(mid, 13, (i % 2 ? r.w : r.d) * 0.38)
        g.add(glow)
        box(g, trim, mid, r.h - 37, 218, Math.min(o.w + 950, len), 74, 232)
      }
    }
    segment(left, len / 2)
  })
  return {
    root,
    update(p: T.Vector3, plan: boolean) {
      ceiling.visible = !plan && p.y < r.h - 35
      sides.back.visible = !plan && p.z >= -r.d / 2
      sides.front.visible = !plan && p.z <= r.d / 2
      sides.left.visible = !plan && p.x >= -r.w / 2
      sides.right.visible = !plan && p.x <= r.w / 2
    },
  }
}
