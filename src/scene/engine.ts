import * as T from 'three'
import { get, selected, begin, finish, change, choose, useStore, note, set } from '../core/store'
import { captureViews, registerCamera } from './snapshots'
import { Batch } from './batch'
import { studio } from './studio'
import { Furniture, Library, closed } from './furniture'
import { overlay } from './overlay'
import { mobileFocus } from './mobileFocus'
import { interaction } from './interaction'
import type { CameraRig } from './camera'

export function mount(canvas: HTMLCanvasElement, labels: HTMLCanvasElement) {
  // Each WebGL resource belongs to one context. Retire the entire renderer
  // while that context is lost, then reconstruct it from the unchanged store.
  let active: ReturnType<typeof start> | undefined = start(canvas, labels)
  let pose: ReturnType<CameraRig['snapshot']> | undefined
  function lost(e: Event) {
    e.preventDefault()
    if (get().guide) set({ guide: undefined })
    pose = active?.rig.snapshot()
    active?.dispose()
    active = undefined
    canvas.dataset.lost = 'true'
    note('Графика недоступна. Восстанавливаем контекст…')
  }
  function restored() {
    active = start(canvas, labels)
    if (pose && pose.view === get().view) active.rig.restore(pose)
    delete canvas.dataset.lost
    note('Графика восстановлена')
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)
  return {
    previewCamera(surface: HTMLElement) {
      // Only orbit controls listen on the practice surface. Picking and
      // dragging furniture stay on the inert editor canvas.
      const current = active
      if (!current) return
      current.rig.controls.connect(surface)
      return () => {
        if (current === active) current.rig.controls.connect(canvas)
      }
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      active?.dispose()
      active = undefined
    },
  }
}
function previewDoor(s: ReturnType<typeof get>) {
  if (
    s.view !== '3d' ||
    s.panel !== 'Комната' ||
    s.detail !== 1 ||
    s.id ||
    s.compact ||
    (s.mobile && !s.sheet)
  )
    return
  return s.p.room.openings.find((o) => o.id === s.opening && o.type === 'door')
}
function start(canvas: HTMLCanvasElement, labels: HTMLCanvasElement) {
  let raf = 0,
    last = 0,
    frames = 0,
    slow = 0,
    adaptive = false,
    dirty = true,
    dead = false
  let roomDirty = false
  let saved: ReturnType<CameraRig['snapshot']> | undefined
  let beforePreview: ReturnType<CameraRig['snapshot']> | undefined
  function invalidate() {
    if (!dead && !raf) raf = requestAnimationFrame(draw)
  }
  const app = studio(canvas, invalidate)
  const { gl, rig, scene, sun } = app
  const focus = mobileFocus(rig, canvas, invalidate)
  const lib = new Library()
  lib.onload = invalidate
  const batch = new Batch(scene)
  const objects = new Map<string, Furniture>()
  const small = navigator.hardwareConcurrency <= 4 || matchMedia('(pointer:coarse)').matches
  function quality() {
    const q = get().quality
    return q === 'Авто' ? (adaptive ? 0 : small ? 1 : 2) : q === 'Высокое' ? 3 : q === 'Среднее' ? 1 : 0
  }
  function sizing() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight)
    const dpr =
      Math.min(devicePixelRatio, [1, 1.25, 1.55, 2][quality()]) *
      (adaptive && get().quality === 'Авто' ? 0.78 : 1)
    if (gl.getPixelRatio() !== dpr) gl.setPixelRatio(dpr)
    gl.setSize(w, h, false)
    rig.resize(w, h)
    labels.width = w * Math.min(devicePixelRatio, 2)
    labels.height = h * Math.min(devicePixelRatio, 2)
  }
  const observer = new ResizeObserver(() => {
    if (dead || (canvas.clientWidth === rig.width && canvas.clientHeight === rig.height)) return
    // Resizing clears both buffers. Draw before paint so a moving divider
    // never exposes a blank canvas between the resize and the next frame.
    cancelAnimationFrame(raf)
    sizing()
    draw(performance.now())
  })
  observer.observe(canvas)
  function sync() {
    const s = get(),
      lvl = quality()
    sun.castShadow = lvl > 0
    gl.shadowMap.autoUpdate = false
    if (sun.shadow.mapSize.x !== [512, 1024, 1536, 2048][lvl]) {
      sun.shadow.mapSize.setScalar([512, 1024, 1536, 2048][lvl])
      sun.shadow.map?.dispose()
      sun.shadow.map = null
      scene.traverse((o) => {
        if (o instanceof T.Mesh) o.material.needsUpdate = true
      })
      lib.mats.forEach((m) => (m.needsUpdate = true))
    }
    const group = s.p.items.length > 10 && !s.edit
    if (!group || s.p.items.some((o) => o.id !== s.id && objects.get(o.id)?.item !== o)) batch.clear()
    for (const [id, m] of objects)
      if (!s.p.items.some((o) => o.id === id)) {
        m.dispose()
        objects.delete(id)
      }
    for (const o of s.p.items) {
      let model = objects.get(o.id)
      if (!model) {
        model = new Furniture(lib)
        objects.set(o.id, model)
        scene.add(model.root)
      }
      const active = o.id === s.id
      model.root.visible = !s.edit || active
      const pose = active ? s.pose : closed
      const changed = pose !== model.pose
      model.pose = pose
      if (
        model.item !== o ||
        model.simple !== (lvl === 0 || (!active && group)) ||
        model.reflect !== (active && lvl === 3)
      )
        model.update(o, lvl === 0 || (!active && group), active && lvl === 3)
      if (!active && group && (model.pull || model.swing)) {
        model.pull = 0
        model.swing = 0
        model.place()
      }
      if (changed) model.place()
    }
    batch.update(group ? [...objects.values()].filter((m) => m.item.id !== s.id) : [])
    lib.prune(objects.values())
    gl.shadowMap.needsUpdate = true
    dirty = false
  }
  function draw(t: number) {
    raf = 0
    if (dead) return
    const delta = t - last
    last = t
    const s = get()
    if (delta < 190 && delta > 34) slow++
    else if (delta < 32 || delta > 200) slow = Math.max(0, slow - 1)
    if (slow >= 10 && !adaptive && s.quality === 'Авто') {
      adaptive = true
      dirty = true
      sizing()
    }
    if (roomDirty) {
      roomDirty = false
      app.setRoom(s.p.room)
    }
    if (dirty) sync()
    for (const m of objects.values())
      if (m.animate(Math.min(0.045, delta * 0.001))) {
        invalidate()
        gl.shadowMap.needsUpdate = true
      }
    focus.tick(t)
    const door = previewDoor(s)
    app.render(door?.id ?? '')
    overlay(
      labels,
      rig.camera,
      s.p.room,
      selected(),
      (s.dims || s.guide?.view === 'plan') && !door,
      rig.view === 'plan',
      !!s.warning,
      s.pose.inside ? s.pose.section : -1,
      s.grid,
      s.detail === 1 ? s.opening : '',
      !s.p.items.length,
    )
    frames++
  }
  function exportView() {
    draw(performance.now())
    const output = document.createElement('canvas')
    output.width = canvas.width
    output.height = canvas.height
    const c = output.getContext('2d')!
    c.drawImage(canvas, 0, 0)
    c.drawImage(labels, 0, 0, canvas.width, canvas.height)
    const a = document.createElement('a')
    a.download = get().p.name + '.png'
    a.href = output.toDataURL()
    a.click()
  }
  const unsub = useStore.subscribe((s, prev) => {
    const o = selected(s),
      cmd = s.action !== prev.action ? s.action.name : ''
    if (s.p.room !== prev.p.room) roomDirty = true
    if (s.edit !== prev.edit) {
      if (s.edit && o) {
        saved = rig.snapshot()
        rig.switch('3d')
        rig.focus(o)
      } else if (saved) {
        rig.restore(saved)
        saved = undefined
      }
    }
    if (
      s.view === 'plan' &&
      !s.before &&
      roomDirty &&
      (s.p.room.w !== prev.p.room.w || s.p.room.d !== prev.p.room.d)
    )
      rig.home(s.p.room)
    if (cmd === 'demo' || cmd === 'view' || cmd === 'home' || s.view !== prev.view) {
      rig.switch(s.view)
      rig.home(
        s.p.room,
        (cmd === 'demo' || cmd === 'home' || cmd === 'view') &&
          s.view === '3d' &&
          s.p.room.w <= s.p.room.d * 1.1,
      )
    }
    focus.update(s, prev, cmd)
    if (cmd === 'focus' && o && (!s.mobile || s.view !== '3d' || s.edit)) rig.focus(o)
    const door = previewDoor(s),
      lastDoor = previewDoor(prev)
    if (door && (door.id !== lastDoor?.id || door.wall !== lastDoor.wall || cmd === 'view'))
      rig.focusDoor(s.p.room, door)
    if (door !== lastDoor) gl.shadowMap.needsUpdate = true
    if (s.view === 'plan' && !s.before && s.p.room.openings !== (prev.before ?? prev.p).room.openings)
      rig.fitDoorArcs(s.p.room)
    if (cmd === '+' || cmd === '-') {
      const k = cmd === '+' ? 0.83 : 1.2
      if (rig.view === '3d')
        rig.camera.position.sub(rig.controls.target).multiplyScalar(k).add(rig.controls.target)
      else {
        rig.camera.zoom = T.MathUtils.clamp(rig.camera.zoom / k, 0.12, 30)
        rig.camera.updateProjectionMatrix()
      }
      rig.controls.update()
    }
    if (s.sketch && (cmd === 'home' || s.sketch.points !== prev.sketch?.points))
      rig.frameSketch(s.sketch.points, cmd === 'home')
    if (!s.sketch && prev.sketch) rig.home(s.p.room)
    // The guide borrows the camera without switching the editor's actual mode.
    if (s.guide?.view !== prev.guide?.view) {
      if (s.guide?.view) {
        beforePreview ??= rig.snapshot()
        if (rig.view !== s.guide.view) {
          rig.switch(s.guide.view)
          rig.home(s.p.room, s.guide.view === '3d' && s.p.room.w <= s.p.room.d * 1.1)
        }
      } else if (beforePreview) {
        rig.restore(beforePreview)
        beforePreview = undefined
      }
      invalidate()
    }
    if (cmd === 'png') exportView()
    rig.tool(s.guide ? 'pick' : s.tool)
    if (s.quality !== prev.quality) {
      batch.clear()
      adaptive = false
      slow = 0
      sizing()
    }
    if (
      s.p !== prev.p ||
      s.pose !== prev.pose ||
      s.id !== prev.id ||
      s.quality !== prev.quality ||
      s.edit !== prev.edit
    )
      dirty = true
    if (
      dirty ||
      door !== lastDoor ||
      s.panel !== prev.panel ||
      s.target !== prev.target ||
      s.sketch !== prev.sketch ||
      s.opening !== prev.opening ||
      s.detail !== prev.detail ||
      s.grid !== prev.grid ||
      s.dims !== prev.dims ||
      cmd ||
      s.warning !== prev.warning
    )
      invalidate()
  })
  const detachCapture = registerCamera(() => {
    draw(performance.now())
    batch.clear()
    return captureViews(app, get().p, [...objects.values()], () => {
      sizing()
      sync()
      draw(performance.now())
    })
  })
  const detach = interaction(canvas, rig, {
    tool: () => get().tool,
    meshes: () =>
      [...objects.values()]
        .filter((m) => m.root.visible)
        .flatMap((m) =>
          m.pieces.filter((p) => p.mesh.visible || p.mesh.userData.batched).map((p) => p.mesh),
        ),
    item: (id) => objects.get(id)?.item,
    select: choose,
    start: begin,
    end: finish,
    drag: (o, snap) => change(o, snap),
  })
  const s = get()
  sizing()
  app.setRoom(s.p.room)
  rig.switch(s.view)
  rig.tool(s.tool)
  rig.home(s.p.room, s.view === '3d' && s.p.room.w <= s.p.room.d * 1.1)
  if (import.meta.env.DEV || location.search.includes('profile')) {
    Object.assign(canvas, {
      stats: () => ({
        frames,
        ...gl.info.memory,
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        dpr: gl.getPixelRatio(),
        level: quality(),
      }),
    })
  }
  invalidate()
  return {
    rig,
    dispose() {
      dead = true
      cancelAnimationFrame(raf)
      unsub()
      observer.disconnect()
      focus.dispose()
      detachCapture()
      detach()
      batch.clear()
      objects.forEach((m) => m.dispose())
      lib.dispose()
      app.dispose()
    },
  }
}
