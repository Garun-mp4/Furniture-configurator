import * as T from 'three'
import { fits, lighting, temperature, windows } from '../core/lighting'
import { extent, direction } from '../core/outline'
import { finishes, type Project, type Lamp, type Room } from '../core/model'
import { exterior } from './exterior'
import { WindowFill } from './surface'
import { disposeTree } from './room'

function tint(k: number) {
  const [r, g, b] = temperature(k)
  return new T.Color().setRGB(r, g, b, T.SRGBColorSpace)
}
// Point/spot attenuation uses world distance squared. The scene is in millimetres.
export const candela = (cd: number) => cd * 1000 ** 2
// Approximate one diffuse bounce in linear RGB. Limit saturation and keep
// neutral finishes near the original exposure. Reuse the hemisphere light.
export function bounceTint(room: Room) {
  const floor = new T.Color(room.floorColor ?? finishes[room.floor][1])
  const wall = new T.Color(room.wallColor ?? finishes[room.wall][1])
  return floor
    .lerp(wall, 0.32)
    .multiplyScalar(0.35)
    .add(new T.Color(0.58, 0.49, 0.43))
}
export function illumination(
  scene: T.Scene,
  sun: T.DirectionalLight,
  sky: T.HemisphereLight,
  invalidate: () => void,
) {
  const views = exterior(invalidate)
  const local: T.SpotLight[] = []
  const fill = new WindowFill()
  const fixtures = new T.Group()
  // Oriented bounds for broad, soft occlusion on surfaces behind cabinetry.
  // Fixed limits keep shader cost independent of the catalog size.
  const centers = Array.from({ length: 8 }, () => new T.Vector4())
  const sizes = centers.map(() => new T.Vector4())
  const windowLight = new T.Vector4()
  const indirect = { centers, sizes, windowLight, count: { value: 0 } }
  const body = new T.CylinderGeometry(1, 1, 1, 24)
  const bulb = new T.SphereGeometry(1, 20, 12)
  const shell = new T.MeshStandardMaterial({ color: 0x505054, metalness: 0.45, roughness: 0.43 })
  const indicators: Array<{
    group: T.Group
    housing: T.Mesh
    stem: T.Mesh
    glass: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  }> = []
  scene.add(sun.target, fixtures)
  let day = 1
  function fixture(i: number, l: Lamp, ceiling: number) {
    if (!indicators[i]) {
      const group = new T.Group(),
        stem = new T.Mesh(body, shell),
        housing = new T.Mesh(body, shell),
        glass = new T.Mesh(bulb, new T.MeshBasicMaterial())
      group.add(housing, glass)
      fixtures.add(group, stem)
      indicators.push({ group, housing, glass, stem })
    }
    const { group, housing, glass, stem } = indicators[i]
    const w = l.kind === 'ceiling' ? 135 : l.kind === 'spot' ? 42 : 68
    group.visible = stem.visible = true
    const bottom = l.kind === 'lamp' ? 0 : ceiling
    stem.position.set(l.x, (l.y + bottom) / 2, l.z)
    stem.scale.set(8, Math.abs(bottom - l.y), 8)
    group.position.set(l.x, l.y, l.z)
    const d = direction(l.angle)
    group.quaternion.setFromUnitVectors(
      new T.Vector3(0, -1, 0),
      l.kind === 'spot' ? new T.Vector3(d.x, -1.3, d.z).normalize() : new T.Vector3(0, -1, 0),
    )
    housing.scale.set(w, l.kind === 'spot' ? 85 : 36, w)
    glass.scale.set(w * 0.94, l.kind === 'lamp' ? 66 : 12, w * 0.94)
    glass.position.y = l.kind === 'spot' ? -44 : -20
    glass.material.color
      .copy(tint(l.kelvin))
      .multiplyScalar(l.enabled && l.power > 0 ? 0.5 + (1.6 * l.power) / 100 : 0.14)
  }
  function apply(p: Project, level: number) {
    const r = p.room,
      c = extent(r.vertices),
      light = lighting(p),
      win = windows(r),
      key = win[0]
    day = key ? light.daylight * 0.01 : 0
    // Redistribute fill into directional light. Zero preserves existing projects.
    const contrast = (light.contrast ?? 0) / 100
    views.set(key ? light.outside : undefined, day)
    const span = Math.hypot(r.w, r.d, r.h) * 0.56
    const normal = key?.n ?? { x: 0.55, z: -0.85 }
    const detailed = level === 3
    indirect.count.value = 0
    windowLight.set(
      key?.x ?? 0,
      key?.y ?? 0,
      key?.z ?? 0,
      detailed && key ? day * Math.min(1, key.area / 2800000) : 0,
    )
    if (detailed) {
      const area = (o: Project['items'][number]) => o.w * o.h
      for (const o of [...p.items].sort((a, b) => area(b) - area(a)).slice(0, centers.length)) {
        const i = indirect.count.value++
        const axis = direction(-o.angle)
        const thin = o.sku === 'desk' || o.sku === 'office' || o.sku === 'dining' || o.sku === 'round'
        const half = thin ? o.t / 2 : o.h / 2
        centers[i].set(o.x, o.y + o.h - half, o.z, axis.x)
        sizes[i].set(o.w / 2, half, o.d / 2, axis.z)
      }
    }
    const slant = detailed ? 0.89 * (normal.x < -0.5 ? -1 : 1) : 0.58
    sun.target.position.set(c.x, r.h / 2, c.z)
    sun.position.set(
      c.x - normal.x * span * 1.9 - normal.z * span * slant,
      r.h / 2 + span * (detailed ? 0.87 : 1.24),
      c.z - normal.z * span * 1.9 + normal.x * span * slant,
    )
    Object.assign(sun.shadow.camera, {
      near: 10,
      far: span * 4,
      left: -span,
      right: span,
      top: span,
      bottom: -span,
    })
    sun.shadow.camera.updateProjectionMatrix()
    fill.center.copy(windowLight)
    fill.center.w = detailed ? 1.65 * day * (1 + contrast) : 0
    fill.axis.set(normal.x, 0, normal.z, (key?.area ?? 0) / Math.PI)
    sun.intensity = day * (detailed ? 3.65 : 2.15) * (1 + contrast)
    sun.color.set(detailed ? 0xffe6c6 : 0xfff1dc)
    const lamps = light.lamps.filter((l) => fits(p, l))
    indicators.forEach((v) => (v.group.visible = v.stem.visible = false))
    lamps.forEach((l, i) => fixture(i, { ...l, power: (l.power * light.power) / 100 }, r.h))
    const on = lamps.filter((l) => l.enabled && l.power)
    const limit = [2, 3, 4, 6][level]
    const strength = light.power / 100
    const ambience =
      Math.min(1, on.reduce((s, l) => s + l.power / 100, 0) * strength * 0.75) * (1 - 0.48 * contrast)
    const diffuseDay = day * (1 - 0.085 * contrast)
    scene.environmentIntensity = 0.055 + 0.32 * diffuseDay + 0.24 * ambience
    sky.color.copy(tint(light.kelvin)).lerp(new T.Color(detailed ? 0xfff3e7 : 0xe4eeff), day)
    sky.groundColor.copy(sky.color).multiply(bounceTint(r))
    sky.intensity = 0.22 + 1.04 * diffuseDay + 0.85 * ambience
    // Three.js bakes the light and shadow counts into every material program.
    // Reserve room for all three auto lights (two on low). Retain any extra
    // slots that were needed for a manual setup until quality drops.
    // Excess lamps share nearby slots, unused slots emit no light.
    const clusters = on.slice(0, limit).map((l) => ({ ...l, color: tint(l.kelvin) }))
    for (const lamp of on.slice(limit)) {
      const cost = (a: Lamp) => Math.hypot(a.x - lamp.x, a.z - lamp.z, a.y - lamp.y)
      const a = clusters.reduce((x, y) => (cost(x) < cost(y) ? x : y))
      const f = lamp.power / (lamp.power + a.power)
      a.x += (lamp.x - a.x) * f
      a.y += (lamp.y - a.y) * f
      a.z += (lamp.z - a.z) * f
      a.color.lerp(tint(lamp.kelvin), f)
      a.power += lamp.power
    }
    clusters.sort((a, b) => b.power - a.power)
    const capacity = Math.min(limit, Math.max(3, clusters.length, local.length))
    while (local.length > capacity) {
      const l = local.pop()!
      scene.remove(l, l.target)
      l.dispose()
    }
    while (local.length < capacity) {
      const l = new T.SpotLight()
      scene.add(l, l.target)
      local.push(l)
    }
    for (let i = clusters.length; i < local.length; i++) {
      local[i].intensity = 0
      local[i].distance = 1
    }
    clusters.forEach((lamp, i) => {
      const l = local[i],
        d = direction(lamp.angle),
        spot = lamp.kind === 'spot'
      l.position.set(lamp.x, lamp.y - 36, lamp.z)
      l.target.position.set(
        lamp.x + (spot ? d.x * 770 : 0),
        lamp.y - 1036,
        lamp.z + (spot ? d.z * 770 : 0),
      )
      l.color.copy(lamp.color)
      l.intensity = candela(
        ((spot ? 6 : lamp.kind === 'lamp' ? 1.1 : 4.7) * strength * lamp.power * (1 + 3 * contrast)) /
          100,
      )
      l.angle = spot ? 0.59 : 1.4
      l.penumbra = spot ? 0.64 : 0.42
      l.distance = lamp.kind === 'lamp' ? 3400 : 8700
    })
    // Initialise both depth textures once. Only the active one tracks edits.
    const keyLamp = local[0]
    keyLamp.shadow.mapSize.setScalar(1024)
    keyLamp.shadow.camera.near = 55
    keyLamp.shadow.normalBias = 3
    keyLamp.shadow.bias = -0.00015
    keyLamp.shadow.radius = 4
    sun.castShadow = keyLamp.castShadow = level > 0
    sun.shadow.autoUpdate = day >= 0.15
    keyLamp.shadow.autoUpdate = day < 0.15 && keyLamp.intensity > 0
    for (const { shadow } of [sun, keyLamp]) {
      shadow.intensity = shadow.autoUpdate ? 1 : 0
      shadow.needsUpdate = !shadow.map
    }
  }
  return {
    apply,
    fill,
    indirect,
    views,
    fixtures,
    get daylight() {
      return day
    },
    dispose() {
      views.dispose()
      disposeTree(fixtures)
      body.dispose()
      bulb.dispose()
      shell.dispose()
      local.forEach((l) => {
        scene.remove(l, l.target)
        l.dispose()
      })
    },
  }
}
