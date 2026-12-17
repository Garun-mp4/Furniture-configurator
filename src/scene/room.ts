import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { doorSwing } from '../core/door'
import { at, axisRect, depth, edges, extent, next, dot, degrees } from '../core/outline'
import { finishes, wood, type Room, rad } from '../core/model'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { illumination } from './illumination'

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
export function buildRoom(
  r: Room,
  floorMap: T.Texture,
  plan: boolean,
  { indirect, views, fill }: ReturnType<typeof illumination>,
) {
  const root = new T.Group()
  const blockers: T.BufferGeometry[] = []
  const glows: T.MeshBasicMaterial[] = []
  function block(mesh: T.Mesh) {
    mesh.updateWorldMatrix(true, false)
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
    geo.applyMatrix4(mesh.matrixWorld)
    for (const a of Object.keys(geo.attributes)) if (a !== 'position') geo.deleteAttribute(a)
    blockers.push(geo)
  }
  const leaves = new Map<string, { leaf: T.Group; angle: number }>()
  const list = edges(r),
    sides: T.Group[] = []
  const rect = axisRect(r),
    c = extent(r.vertices)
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
    floor.map = floorMap
  }
  const plaster = paint(r.wallColor || finishes[r.wall][1])
  plaster.color.multiplyScalar(0.79)
  if (wood.includes(r.wall)) plaster.map = floorMap
  const ceil = paint('#ffffff')
  ceil.emissive.setHex(0x22222a)
  const trim = paint('#f5eee7')
  const charcoal = paint('#423d39')
  const frame = paint('#f7f4ed')
  const wallDepth = 130
  // Soft falloff at room edges, independent of the shadow map resolution.
  for (const mat of [floor, plaster, ceil, trim]) {
    const isFloor = mat === floor
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.roomCenter = { value: new T.Vector3(c.x, 0, c.z) }
      shader.uniforms.roomSize = { value: new T.Vector3(r.w / 2, r.h, r.d / 2) }
      shader.uniforms.boxCenter = { value: indirect.centers }
      shader.uniforms.boxSize = { value: indirect.sizes }
      shader.uniforms.boxCount = indirect.count
      shader.uniforms.windowLight = { value: indirect.windowLight }
      shader.vertexShader =
        'varying vec3 wp;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n wp=(modelMatrix*vec4(transformed,1.)).xyz;',
        )
      shader.fragmentShader =
        'varying vec3 wp; uniform vec3 roomSize; uniform vec3 roomCenter; uniform vec4 boxCenter[8], boxSize[8], windowLight; uniform int boxCount;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
  vec3 edges=roomSize-abs(wp-roomCenter);
  float nearEdge=${isFloor ? 'min(edges.x,edges.z)' : mat === ceil ? 'min(edges.x,edges.z)' : 'min(max(edges.x,edges.z),min(edges.y,wp.y))'};
  float occ=1.-.24*exp(-max(0.,nearEdge)/240.)-.16*exp(-max(0.,nearEdge)/36.);
  float cover = 0.;
  for(int i=0;i<8;i++){
    if(i>=boxCount) break;
    vec3 local = wp-boxCenter[i].xyz;
    vec2 axis = vec2(boxCenter[i].w,boxSize[i].w);
    local.xz = vec2(dot(local.xz,axis),dot(local.xz,vec2(-axis.y,axis.x)));
    vec3 delta = max(abs(local)-boxSize[i].xyz,vec3(0.));
    float reach = clamp(boxSize[i].z*.9,100.,360.);
    cover = max(cover,1.-smoothstep(0.,reach,length(delta)));
  }
  occ *= 1. - .32 * cover;
  float lightDistance = distance(wp,windowLight.xyz)/2300.;
  outgoingLight *= 1. + windowLight.w * (.52/(1.+lightDistance*lightDistance)-.16);
  outgoingLight*=occ;
  #include <opaque_fragment>`,
        )
    }
    mat.customProgramCacheKey = () => (isFloor ? 'floor' : mat === ceil ? 'ceiling' : 'wall')
    fill.attach(mat)
  }
  function slab(mat: T.Material, y: number, thickness: number) {
    const outline = new T.Shape(r.vertices.map((p) => new T.Vector2(p.x, -p.z)))
    const geo = new T.ExtrudeGeometry(outline, { depth: thickness, bevelEnabled: false })
    geo.rotateX(-Math.PI / 2)
    const { position, uv } = geo.attributes
    for (let i = 0; i < position.count; i++)
      uv.setXY(i, (c.front - position.getZ(i)) / 1900, (c.left - position.getX(i)) / 1900)
    const mesh = new T.Mesh(geo, mat)
    mesh.position.y = y
    mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  slab(floor, -90, 90)
  const ceiling = plan ? undefined : slab(ceil, r.h, 80)
  if (ceiling) block(ceiling)
  if (!plan)
    for (const a of r.obstacles) {
      const metal = a.kind === 'pipe' || a.kind === 'radiator'
      const mat = paint(metal ? '#e4e6ea' : '#e2d9cf', metal ? 0.36 : 0.74)
      const g = new T.Group()
      g.rotation.y = rad(a.angle)
      g.position.set(a.x, a.y + a.h / 2, a.z)
      root.add(g)
      if (a.kind === 'pipe' || a.kind === 'round') {
        const mesh = new T.Mesh(new T.CylinderGeometry(a.w / 2, a.w / 2, a.h, 40), mat)
        mesh.receiveShadow = mesh.castShadow = true
        g.add(mesh)
      } else {
        box(g, mat, 0, 0, 0, a.w, a.h, a.d, 3).castShadow = true
        if (a.kind === 'radiator') {
          const n = Math.max(2, Math.min(48, Math.floor(a.w / 55)))
          for (let i = 0; i < n; i++)
            box(g, frame, a.w * ((i + 0.5) / n - 0.5), 0, a.d / 2, (a.w / n) * 0.83, a.h * 0.94, 12, 4)
        }
      }
    }
  if (r.rug && rect) {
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
    box(root, carpet, c.x - r.w * 0.07, 5, c.z - r.d * 0.048, w, 10, d, 5)
    const shade = shadow(w, d, 0.32)
    shade.position.set(c.x - r.w * 0.07, 1, c.z - r.d * 0.048)
    root.add(shade)
  }
  if (!plan)
    list.forEach((e, i) => {
      const g = (sides[i] = new T.Group())
      const { id: side, length: len } = e,
        mid = at(e, len / 2)
      root.add(g)
      g.rotation.y = -rad(degrees(e.u))
      g.position.set(mid.x, 0, mid.z)
      const inward = Math.abs(e.n.x) * r.w + Math.abs(e.n.z) * r.d
      let left = -len / 2
      function segment(a: number, b: number, low = 0, high = r.h) {
        if (b - a < 0.1 || high - low < 0.1) return
        const panel = box(
          g,
          plaster,
          (a + b) / 2,
          (low + high) / 2,
          -wallDepth / 2,
          b - a,
          high - low,
          wallDepth,
        )
        const pos = panel.geometry.attributes.position
        for (let j = 0; j < pos.count; j++) {
          if (pos.getZ(j) > 0) continue
          const x = pos.getX(j),
            sign = x > 0 ? 1 : -1
          if (sign === 1 ? b < len / 2 - 0.01 : a > -len / 2 + 0.01) continue
          const adj = next(list, i + sign),
            den = dot(adj.n, e.u)
          const shift = Math.abs(den) < 0.001 ? 0 : (wallDepth * (dot(e.n, adj.n) - 1)) / den
          pos.setX(j, x + T.MathUtils.clamp(shift, -(b - a) * 0.45, (b - a) * 0.45))
        }
        panel.geometry.computeVertexNormals()
        block(panel)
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
          const { sign, side, sweep } = doorSwing(o, e)
          const leaf = new T.Group()
          const pivotX = sign === 1 ? a + 6 : b - 6
          leaf.position.set(pivotX, 0, side === 1 ? 10 : -wallDepth)
          g.add(leaf)
          leaves.set(o.id, { leaf, angle: -sweep * 0.72 })
          const faceZ = -side * 20
          const panel = paint('#f2ece6', 0.55)
          // Shallow routed border on the moving leaf. Keep the hardware and
          // trim independent so a door still opens around its own hinge.
          panel.onBeforeCompile = (shader) => {
            shader.uniforms.leafSize = { value: new T.Vector2(o.w / 2 - 8, o.h / 2 - 8) }
            shader.vertexShader =
              'varying vec3 leafPoint;\n' +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\n leafPoint=position;',
              )
            shader.fragmentShader =
              'varying vec3 leafPoint; uniform vec2 leafSize;\n' +
              shader.fragmentShader.replace(
                '#include <opaque_fragment>',
                `
              vec2 gap=leafSize-abs(leafPoint.xy);
              float inset=min(gap.x,gap.y)-min(96.,leafSize.x*.24);
              float bevel=smoothstep(-9.,-1.,inset)-smoothstep(-1.,8.,inset);
              float lip=smoothstep(1.,7.,inset)-smoothstep(7.,13.,inset);
              outgoingLight*=1.-bevel*.21+lip*.12;
              #include <opaque_fragment>`,
              )
          }
          fill.attach(panel)
          box(leaf, panel, mid - pivotX, o.h / 2, faceZ, o.w - 16, o.h - 16, 40, 3).castShadow = true
          for (const x of [a + 3, b - 3]) box(g, frame, x, o.h / 2, -wallDepth / 2, 6, o.h, wallDepth)
          box(g, frame, mid, top - 3, -wallDepth / 2, o.w, 6, wallDepth)
          box(g, frame, mid, top, 12, o.w + 106, 58, 25, 3)
          for (const x of [a - 25, b + 25]) box(g, frame, x, top / 2, 12, 56, top, 25, 3)
          for (const face of [-1, 1]) {
            box(leaf, charcoal, sign * (o.w - 94), 1010, faceZ + face * 40, 56, 56, 40, 20).castShadow =
              true
            box(leaf, charcoal, sign * (o.w - 151), 1010, faceZ + face * 66, 145, 21, 24, 9)
          }
        } else {
          const view = views.material(mid)
          const outside = new T.Mesh(new T.PlaneGeometry(o.w, o.h), view)
          outside.position.set(mid, o.sill + o.h / 2, -124)
          g.add(outside)
          for (const x of [a + 27, b - 27, mid])
            block(box(g, frame, x, o.sill + o.h / 2, -77, 54, o.h, 70, 3))
          for (const y of [o.sill + 24, top - 24]) block(box(g, frame, mid, y, -77, o.w, 48, 70, 2))
          box(g, trim, mid, o.sill - 22, 0, o.w + 100, 44, 280, 4)
          if (len > o.w + 430)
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
              const linen = paint('#d3bda5')
              linen.side = T.DoubleSide
              linen.vertexColors = true
              fill.attach(linen)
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
          if (!rect) continue
          const glow = new T.Mesh(
            new T.PlaneGeometry(o.w * 1.28, Math.min(3000, inward * 0.69)),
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
          glows.push(glow.material)
          glow.rotation.x = -Math.PI / 2
          glow.position.set(mid, 13, inward * 0.38)
          g.add(glow)
          box(g, trim, mid, r.h - 37, 218, Math.min(o.w + 950, len), 74, 232)
        }
      }
      segment(left, len / 2)
    })
  if (blockers.length) {
    const geometry = mergeGeometries(blockers)
    blockers.forEach((g) => g.dispose())
    const mask = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide }),
    )
    mask.castShadow = true
    mask.userData.shadowOnly = true
    root.add(mask)
  }
  return {
    root,
    daylight(strength: number) {
      for (const m of glows) m.opacity = strength * 0.085
    },
    update(p: T.Vector3, plan: boolean, preview: string, interior = false) {
      if (!ceiling) return
      for (const [id, { leaf, angle }] of leaves) leaf.rotation.y = id === preview ? angle : 0
      ceiling.visible = !plan && p.y < r.h - 35
      list.forEach((e, i) => {
        sides[i].visible = !plan && (interior || depth(e, p) >= 0)
      })
    },
  }
}
