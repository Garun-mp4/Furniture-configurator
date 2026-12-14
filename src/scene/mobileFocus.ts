import * as T from 'three'
import { rad, type Item } from '../core/model'
import { selected, type get } from '../core/store'
import type { CameraRig } from './camera'

type State = ReturnType<typeof get>
type Pose = Pick<ReturnType<CameraRig['snapshot']>, 't' | 'p'>

// Fit the rotated box inside both axes of the actual canvas. Leave room for
// dimension labels, especially above the object in a shallow landscape view.
export function framing(o: Item, width: number, height: number, fov: number, reserve = 0): Pose {
  const pitch = T.MathUtils.clamp(0.39 - o.h / 6000, 0.085, 0.28)
  const angle = rad(o.angle + 10)
  const halfX = (o.w * Math.cos(rad(10)) + o.d * Math.sin(rad(10))) / 2
  const halfZ = (o.d * Math.cos(rad(10)) + o.w * Math.sin(rad(10))) / 2
  const halfY = (o.h / 2) * Math.cos(pitch) + halfZ * Math.sin(pitch)
  const near = halfZ * Math.cos(pitch) + (o.h / 2) * Math.sin(pitch)
  const focal = height / 2 / Math.tan(rad(fov / 2))
  const visible = height - reserve
  const distance =
    near +
    focal *
      Math.max(
        halfY / Math.max(1, visible / 2 - Math.min(55, visible * 0.2)),
        halfX / Math.max(1, width / 2 - Math.min(46, width * 0.14)),
      )
  const t = new T.Vector3(o.x, o.y + o.h / 2, o.z)
  // Shift both eye and target, keeping verticals and the viewing angle stable.
  const up = new T.Vector3(
    -Math.sin(angle) * Math.sin(pitch),
    Math.cos(pitch),
    -Math.cos(angle) * Math.sin(pitch),
  )
  t.addScaledVector(up, (-reserve * (distance - near)) / (2 * focal))
  const p = new T.Vector3().setFromSphericalCoords(distance, Math.PI / 2 - pitch, angle).add(t)
  return { p, t }
}

export function mobileFocus(rig: CameraRig, canvas: HTMLCanvasElement, invalidate: () => void) {
  let tracking: Item | undefined
  let peek = false
  let reserveBar = false
  let origin: Pose | undefined
  let motion: { from: Pose; to?: Pose; start: number } | undefined
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  function cancel() {
    tracking = undefined
    origin = undefined
    motion = undefined
  }
  function manual(e: PointerEvent) {
    if (e.pointerType === 'touch' || e.buttons) cancel()
  }
  canvas.addEventListener('pointermove', manual, true)
  canvas.addEventListener('wheel', cancel, true)
  function update(s: State, prev: State, cmd: string) {
    // The guide borrows the camera. Resume pending catalog framing on exit.
    if (s.guide) return
    peek = s.mobile && s.level === 'peek' && !s.full
    reserveBar = !s.mobile
    const o = selected(s)
    if (
      (!s.mobile && cmd === 'focus') ||
      s.view !== '3d' ||
      s.edit ||
      cmd === 'home' ||
      cmd === 'view' ||
      cmd === 'demo' ||
      (s.edit !== prev.edit && !s.preview && cmd !== 'placed')
    ) {
      cancel()
      return
    }
    if (cmd === 'compare') {
      // A replacement in the same spot must not reframe the comparison.
      if (motion && tracking)
        motion.to = framing(tracking, rig.width, rig.height, rig.perspective.fov, reserveBar ? 150 : 0)
      tracking = undefined
      if (prev.preview && o && (o.h > prev.preview.h * 1.35 || o.w > prev.preview.w * 1.35)) {
        const to = framing(o, rig.width, rig.height, rig.perspective.fov, reserveBar ? 150 : 0)
        if (to.p.distanceTo(to.t) > rig.camera.position.distanceTo(rig.controls.target) * 1.1) {
          motion = { from: rig.snapshot(), to, start: performance.now() }
          invalidate()
        }
      }
      return
    }
    if (cmd === 'settle') {
      cancel()
      return
    }
    if (prev.preview && !s.preview && cmd !== 'placed') {
      const to = origin
      cancel()
      if (to) {
        motion = { from: rig.snapshot(), to, start: performance.now() }
        invalidate()
      }
      return
    }
    const editing = o && (s.preview || (s.mobile && s.level !== 'peek' && s.tab !== 3))
    if (
      (editing && (prev.level === 'peek' || (!s.preview && prev.tab === 3) || prev.id !== o.id)) ||
      (o && ((s.mobile && cmd === 'focus') || cmd === 'placed' || cmd === 'try'))
    ) {
      origin = editing ? (origin ?? rig.snapshot()) : undefined
      tracking = o
      motion = { from: rig.snapshot(), start: performance.now() }
      invalidate()
    } else if (
      tracking &&
      (!o ||
        tracking.id !== o.id ||
        (s.level === 'peek' && prev.level !== 'peek') ||
        (!s.preview && s.tab === 3 && prev.tab !== 3))
    ) {
      const to = origin
      cancel()
      if (to) {
        motion = { from: rig.snapshot(), to, start: performance.now() }
        invalidate()
      }
    } else if (tracking && o && tracking !== o) {
      if (o.angle !== tracking.angle || s.tool !== 'pick') cancel()
      else tracking = o
    }
  }
  function tick(now: number) {
    if (!motion && !tracking) return
    const reserve = reserveBar
      ? Math.min(150, rig.height * 0.3)
      : peek
        ? Math.min(rig.height * 0.33, rig.width > rig.height ? 88 : 68)
        : 0
    const to =
      motion?.to ?? (tracking && framing(tracking, rig.width, rig.height, rig.perspective.fov, reserve))
    if (!to || rig.view !== '3d') return
    const position = rig.camera.position,
      target = rig.controls.target
    if (motion && !reduce.matches && now - motion.start < 280) {
      const f = 1 - (1 - Math.max(0, now - motion.start) / 280) ** 3
      const a = new T.Spherical().setFromVector3(motion.from.p.clone().sub(motion.from.t))
      const b = new T.Spherical().setFromVector3(to.p.clone().sub(to.t))
      const turn = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta))
      target.lerpVectors(motion.from.t, to.t, f)
      position
        .setFromSphericalCoords(
          a.radius + (b.radius - a.radius) * f,
          a.phi + (b.phi - a.phi) * f,
          a.theta + turn * f,
        )
        .add(target)
      invalidate()
    } else {
      position.copy(to.p)
      target.copy(to.t)
      motion = undefined
    }
    rig.controls.update()
  }
  return {
    update,
    tick,
    dispose() {
      canvas.removeEventListener('pointermove', manual, true)
      canvas.removeEventListener('wheel', cancel, true)
    },
  }
}
