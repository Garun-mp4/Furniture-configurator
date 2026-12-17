import * as T from 'three'
import { get, selected, begin, finish, change, choose, useStore, note, set } from '../core/store'
import { commerce } from '../core/commerce'
import { occlusion } from './occlusion'
import { PerspectiveCamera } from 'three'
import { registerTour, type Stage } from './presentation'
import { storyboard, frame, tourAspect } from './tour'
import { accents } from './accents'
import { disposeTree } from './room'
import { captureViews, registerCamera } from './snapshots'
import { persist } from '../core/store'
import { extent } from '../core/outline'
import { bounds } from '../core/placement'
import type { Project } from '../core/model'
import { Batch } from './batch'
import { studio } from './studio'
import { Furniture, Library, closed } from './furniture'
import { overlay } from './overlay'
import { mobileFocus } from './mobileFocus'
import { catalogDrag } from './catalogDrag'
import { interaction } from './interaction'
import type { CameraRig } from './camera'

export function mount(canvas: HTMLCanvasElement, labels: HTMLCanvasElement) {
  // Each WebGL resource belongs to one context. Retire the entire renderer
  // while that context is lost, then reconstruct it from the unchanged store.
  let active: ReturnType<typeof start> | undefined = start(canvas, labels)
  let pose: ReturnType<CameraRig['snapshot']> | undefined
  function lost(e: Event) {
    e.preventDefault()
    finish()
    persist()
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
    retryAssets() {
      active?.retryAssets()
    },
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
function openFront(p: Project) {
  if (p.room.w > p.room.d * 1.1) return false
  const center = extent(p.room.vertices)
  return !p.items.some(
    (o) => o.z > center.z && o.y + o.h > p.room.h * 0.5 && Math.abs(o.x - center.x) < bounds(o).x + 160,
  )
}

function start(canvas: HTMLCanvasElement, labels: HTMLCanvasElement) {
  let raf = 0,
    last = 0,
    frames = 0,
    slow = 0,
    adaptive = false,
    stable = 0,
    dirty = true,
    dead = false
  let roomDirty = false
  let refine = 0
  let tour: Stage | undefined
  let saved: ReturnType<CameraRig['snapshot']> | undefined
  let beforePreview: ReturnType<CameraRig['snapshot']> | undefined
  function invalidate() {
    if (!dead && !raf) raf = requestAnimationFrame(draw)
  }
  const app = studio(canvas, invalidate)
  const { gl, rig, scene, sun } = app
  const ao = occlusion(gl, scene)
  let calls = 0,
    triangles = 0
  function renderEditor(preview: string) {
    app.render(preview)
    // Keep diagnostics tied to geometry, not the fullscreen AO compositing triangle.
    calls = gl.info.render.calls
    triangles = gl.info.render.triangles
  }
  const focus = mobileFocus(rig, canvas, invalidate)
  const lib = new Library(commerce?.store, app.lights.fill)
  lib.onload = () => {
    gl.shadowMap.needsUpdate = true
    invalidate()
  }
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
    if (tour || dead || (canvas.clientWidth === rig.width && canvas.clientHeight === rig.height)) return
    // Resizing clears both buffers. Draw before paint so a moving divider
    // never exposes a blank canvas between the resize and the next frame.
    cancelAnimationFrame(raf)
    sizing()
    draw(performance.now())
  })
  observer.observe(canvas)
  let reveal = ''
  let arrival = 0
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  // Keep the focused piece visible if the camera ends up behind another
  // cabinet. Restore occluders automatically as soon as the sightline clears.
  const sight = new T.Ray(),
    box = new T.Box3(),
    hit = new T.Vector3(),
    point = new T.Vector3()
  function obscures(model: Furniture, target: Furniture) {
    const camera = rig.camera.position
    const parent = model.root
    point.copy(target.root.position)
    point.y += target.item.h / 2
    const end = parent.worldToLocal(point)
    parent.worldToLocal(sight.origin.copy(camera))
    sight.direction.subVectors(end, sight.origin).normalize()
    const { w, h, d } = model.item
    box.min.set(-w / 2, 0, -d / 2)
    box.max.set(w / 2, h, d / 2)
    return (
      box.containsPoint(sight.origin) ||
      (!!sight.intersectBox(box, hit) &&
        sight.origin.distanceToSquared(hit) < sight.origin.distanceToSquared(end))
    )
  }
  function sync() {
    const s = get(),
      lvl = quality()
    app.lights.apply(s.p, lvl)
    sun.castShadow = lvl > 0 && app.lights.daylightShadows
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
    const items = s.preview ? [...s.p.items, s.preview] : s.p.items
    const group = s.p.items.length > 10 && !s.edit
    if (!group || s.p.items.some((o) => o.id !== s.id && objects.get(o.id)?.item !== o)) batch.clear()
    for (const [id, m] of objects)
      if (!items.some((o) => o.id === id)) {
        m.dispose()
        objects.delete(id)
      }
    for (const o of items) {
      let model = objects.get(o.id)
      if (!model) {
        model = new Furniture(lib)
        objects.set(o.id, model)
        scene.add(model.root)
      }
      const active = o.id === s.id
      const preview = o === s.preview
      const reflect = active && lvl === 3 && !preview
      model.root.visible = !s.edit || active
      const pose = active ? s.pose : closed
      const changed = pose !== model.pose
      model.pose = pose
      if (
        model.item !== o ||
        model.simple !== (lvl === 0 || (!active && group)) ||
        model.reflect !== reflect ||
        model.preview !== preview
      )
        model.update(o, lvl === 0 || (!active && group), reflect, preview, !!s.before)
      if (!active && group && (model.pull || model.swing)) {
        model.pull = 0
        model.swing = 0
        model.place()
      }
      if (changed) model.place()
    }
    batch.update(group ? [...objects.values()].filter((m) => m.item.id !== s.id && m.root.visible) : [])
    lib.prune(objects.values())
    gl.shadowMap.needsUpdate = true
    dirty = false
  }
  function modelStatus() {
    let next = ''
    for (const obj of objects.values())
      if (obj.model) {
        if (obj.model.state === 'error') return 'error'
        if (obj.model.state === 'loading') next = 'loading'
        else if (!next) next = 'ready'
      }
    return next
  }
  function draw(t: number) {
    raf = 0
    if (dead || tour) return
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
    if (adaptive && s.quality === 'Авто') {
      stable = delta < 24 && delta > 6 ? stable + 1 : 0
      if (stable >= 150) {
        adaptive = false
        stable = slow = 0
        dirty = true
        sizing()
      }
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
    if (!s.guide) focus.tick(t)
    const active = objects.get(s.id)
    if (active && reveal === s.id && !s.edit && !drag.active()) {
      let changed = false
      for (const m of objects.values()) {
        if (m === active) continue
        const visible = rig.view !== '3d' || !obscures(m, active)
        if (m.root.visible !== visible) {
          m.root.visible = visible
          changed = true
        }
      }
      if (changed) {
        gl.shadowMap.needsUpdate = true
        if (s.p.items.length > 10)
          batch.update([...objects.values()].filter((m) => m !== active && m.root.visible))
      }
      if (arrival) {
        const f = T.MathUtils.clamp((t - arrival) / 185, 0, 1)
        active.root.position.y = active.item.y + 26 * (1 - f) ** 3
        active.shade.material.opacity = active.contactOpacity * (0.35 + 0.65 * f)
        if (f === 1) arrival = 0
        else invalidate()
      }
    }
    const ghost = drag.current()
    if (commerce) {
      const next = modelStatus()
      if (canvas.dataset.assets !== next) canvas.dataset.assets = next
    }
    const door = previewDoor(s)
    renderEditor(door?.id ?? '')
    clearTimeout(refine)
    if (rig.view === '3d' && !s.preview && !ghost) {
      if (quality() === 3) ao.render(rig.perspective)
      else if (quality() === 2 && !raf && !s.before && !s.dialog) {
        // Refine once when interaction stops. No continuous render loop.
        refine = window.setTimeout(() => {
          if (dead || tour || raf || get().dialog || rig.view !== '3d' || quality() !== 2) return
          renderEditor(previewDoor(get())?.id ?? '')
          ao.render(rig.perspective)
          frames++
        }, 180)
      }
    }
    overlay(
      labels,
      rig.camera,
      s.p.room,
      ghost?.item ?? selected(),
      !!ghost || ((s.dims || s.guide?.view === 'plan') && !door),
      rig.view === 'plan',
      ghost ? !!ghost.issue : !!s.warning,
      s.pose.inside ? s.pose.section : -1,
      s.grid,
      s.detail === 1 ? s.opening : '',
      !s.p.items.length && !s.preview && !ghost,
      !!ghost,
    )
    frames++
  }
  function exportView() {
    draw(performance.now())
    if (['loading', 'error'].includes(modelStatus()))
      return note('Для снимка дождитесь загрузки всех моделей.')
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
    if (prev.before && !s.before && prev.before.items !== s.p.items) {
      objects.forEach((m) => m.finishContact())
      invalidate()
    }
    const o = selected(s),
      cmd = s.action !== prev.action ? s.action.name : ''
    if (
      !s.id &&
      reveal &&
      !prev.preview &&
      rig.view === '3d' &&
      !prev.edit &&
      [...objects.values()].some((m) => !m.root.visible)
    )
      rig.home(s.p.room)
    if (s.id !== prev.id || cmd === 'settle' || cmd === 'placed') {
      const old = objects.get(prev.id)
      if (old) {
        old.root.position.y = old.item.y
        old.shade.material.opacity = old.contactOpacity
      }
      reveal = s.preview || cmd === 'settle' || cmd === 'placed' ? s.id : ''
      arrival = reveal && !reduce.matches ? performance.now() : 0
    }
    if (s.p.room !== prev.p.room) roomDirty = true
    if (s.p.lighting !== prev.p.lighting && s.p.room === prev.p.room && s.p.items === prev.p.items) {
      app.lights.apply(s.p, quality())
      const shadow = quality() > 0 && app.lights.daylightShadows
      if (!shadow || sun.castShadow !== shadow) gl.shadowMap.needsUpdate = true
      sun.castShadow = shadow
      invalidate()
    }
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
        (cmd === 'demo' || cmd === 'home' || cmd === 'view') && s.view === '3d' && openFront(s.p),
      )
    }
    focus.update(s, prev, cmd)
    if ((cmd === 'placed' || cmd === 'try') && o && s.view !== '3d') rig.home(s.p.room)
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
          rig.home(s.p.room, s.guide.view === '3d' && openFront(s.p))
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
      s.preview !== prev.preview ||
      s.p.items !== prev.p.items ||
      s.p.room !== prev.p.room ||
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
      s.warning !== prev.warning ||
      (!!prev.dialog && !s.dialog)
    )
      invalidate()
  })
  const detachTour = registerTour(() => {
    if (dead || gl.getContext().isContextLost()) return
    if (tour) return tour
    cancelAnimationFrame(raf)
    draw(performance.now())
    const p = get().p
    const models = [...objects.values()]
    const pending = models.filter((m) => !m.preview && m.model && m.model.state !== 'ready')
    if (pending.some((m) => m.model?.state === 'error')) throw Error('Не удалось загрузить модель.')
    if (pending.length || app.lights.views.loading) return
    const shots = storyboard(p),
      camera = new PerspectiveCamera(55, tourAspect, 18, 120000)
    const overlayCanvas = labels.getContext('2d')!
    overlayCanvas.save()
    overlayCanvas.setTransform(1, 0, 0, 1, 0, 0)
    overlayCanvas.globalCompositeOperation = 'destination-over'
    overlayCanvas.drawImage(canvas, 0, 0, labels.width, labels.height)
    overlayCanvas.restore()
    batch.clear()
    // Restore decoration omitted by editor batching, prioritising the subjects of close-ups.
    const subjects = new Set(shots.map((shot) => shot.subject))
    const extras = models
      .filter((m) => !m.preview && m.simple && m.item.decor && !m.item.asset)
      .sort((a, b) => Number(subjects.has(b.item.id)) - Number(subjects.has(a.item.id)))
      .slice(0, 8)
      .map((m) => {
        const decor = accents(m.item, lib.fill)
        m.root.add(decor)
        return decor
      })
    const old = models.map((m) => ({
      m,
      visible: m.root.visible,
      pose: m.pose,
      pull: m.pull,
      swing: m.swing,
      y: m.root.position.y,
    }))
    for (const m of models) {
      m.root.visible = !m.preview
      m.root.position.y = m.item.y
      m.pose = closed
      m.pull = m.swing = 0
      m.place()
    }
    function group() {
      if (models.length > 10) batch.update(models.filter((m) => !m.preview))
    }
    group()
    // Use the full window emitter and shadow mask for the film independently
    // of the current editor (including the top-down plan).
    const filmLevel = quality() >= 2 ? 3 : 1
    app.lights.apply(p, filmLevel)
    sun.castShadow = app.lights.daylightShadows
    gl.shadowMap.needsUpdate = true
    const stage: Stage = {
      camera,
      shots,
      gl,
      scene,
      paint(target, time) {
        if (tour !== stage || dead || gl.getContext().isContextLost())
          throw Error('Графика недоступна. Повторите после восстановления.')
        if (gl.getPixelRatio() !== 1) gl.setPixelRatio(1)
        if (canvas.width !== target.width || canvas.height !== target.height)
          gl.setSize(target.width, target.height, false)
        group()
        camera.aspect = target.width / target.height
        app.prepare('', camera, frame(camera, shots, time))
        gl.render(scene, camera)
        if (filmLevel === 3 || target.width >= 1280) ao.render(camera)
        target.getContext('2d')!.drawImage(canvas, 0, 0)
      },
      release() {
        if (tour !== stage) return
        tour = undefined
        extras.forEach(disposeTree)
        if (dead) return
        batch.clear()
        for (const { m, visible, pose, pull, swing, y } of old) {
          m.root.visible = visible
          m.pose = pose
          m.pull = pull
          m.swing = swing
          m.root.position.y = y
          m.place()
        }
        sizing()
        sync()
        invalidate()
      },
    }
    tour = stage
    return stage
  })
  const detachCapture = registerCamera(() => {
    draw(performance.now())
    batch.clear()
    return captureViews(app, get().p, [...objects.values()], () => {
      if (tour) {
        gl.shadowMap.needsUpdate = true
        return
      }
      sizing()
      sync()
      draw(performance.now())
    })
  })
  const drag = catalogDrag(canvas, rig, scene, lib, invalidate, () => objects)
  const detach = interaction(canvas, rig, {
    tool: () => get().tool,
    meshes: () =>
      [...objects.values()]
        .filter((m) => m.root.visible && (!get().preview || m.item.id === get().id))
        .flatMap(
          (m) =>
            m.model?.meshes ??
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
  rig.home(s.p.room, s.view === '3d' && openFront(s.p))
  if (import.meta.env.DEV || location.search.includes('profile')) {
    Object.assign(canvas, {
      stats: () => ({
        frames,
        ...gl.info.memory,
        models: [...objects.values()].filter((m) => m.model?.state === 'ready').length,
        calls,
        triangles,
        dpr: gl.getPixelRatio(),
        level: quality(),
      }),
    })
  }
  if (s.preview) {
    reveal = s.id
    focus.update(s, s, 'try')
  }
  invalidate()
  return {
    rig,
    retryAssets() {
      for (const m of objects.values())
        if (m.model?.state === 'error') {
          m.key = ''
          m.update(m.item, m.simple, m.reflect, m.preview)
        }
      invalidate()
    },
    dispose() {
      dead = true
      clearTimeout(refine)
      cancelAnimationFrame(raf)
      unsub()
      observer.disconnect()
      focus.dispose()
      drag.dispose()
      detachTour()
      tour?.release()
      detachCapture()
      detach()
      batch.clear()
      objects.forEach((m) => m.dispose())
      lib.dispose()
      ao.dispose()
      app.dispose()
    },
  }
}
