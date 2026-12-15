import * as T from 'three'
import { extent } from '../core/outline'
import type { Project, Point } from '../core/model'
import type { Snapshots } from '../core/archive'
import { renderPlan } from './plan'
import { closed, type Furniture } from './furniture'
import type { studio } from './studio'

type Capture = () => Promise<Snapshots>
let capture: Capture | undefined
export function registerCamera(fn: Capture) {
  capture = fn
  return () => {
    if (capture === fn) capture = undefined
  }
}
export function snapshotProject() {
  if (!capture)
    throw Error('Для снимков требуется WebGL 2. Можно экспортировать JSON в разделе «Проект».')
  return capture()
}
function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Не удалось создать PNG.'))),
      'image/png',
    ),
  ).then(async (b) => new Uint8Array(await b.arrayBuffer()))
}

export async function captureViews(
  app: ReturnType<typeof studio>,
  p: Project,
  models: Furniture[],
  restore: () => void,
): Promise<Snapshots> {
  const { gl, rig } = app,
    r = p.room
  if (gl.getContext().isContextLost()) throw Error('Графика восстанавливается. Повторите попытку.')
  if (
    models.some((m) => m.model && m.model.state !== 'ready' && p.items.some((o) => o.id === m.item.id))
  )
    throw Error('Для снимков нужны все модели. Повторите загрузку или сохраните JSON.')
  const saved = rig.snapshot(),
    width = 1440,
    height = 1080,
    center = extent(r.vertices)
  const states = models.map((m) => ({
    m,
    visible: m.root.visible,
    pose: m.pose,
    pull: m.pull,
    swing: m.swing,
  }))
  const take = (side: 1 | -1 | 0) => {
    rig.switch(side ? 'ortho' : 'plan')
    const cam = rig.ortho
    if (side) {
      // Fit all wall and floor corners even for tall or concave rooms.
      rig.controls.target.set(center.x, r.h / 2, center.z)
      cam.position.copy(rig.controls.target).add(new T.Vector3(side * 17000, 23500, side * 27500))
      cam.zoom = 1
      cam.updateProjectionMatrix()
      rig.controls.update()
      cam.updateMatrixWorld(true)
      const points = r.vertices.flatMap((v) =>
        [0, r.h].map((y) => new T.Vector3(v.x, y, v.z).project(cam)),
      )
      cam.zoom = 0.89 / Math.max(...points.map((v) => Math.max(Math.abs(v.x), Math.abs(v.y))))
      cam.updateProjectionMatrix()
    } else {
      rig.home(r)
      cam.zoom = Math.min((cam.right * 1.65) / r.w, (cam.top * 1.63) / r.d)
      rig.fitDoorArcs(r)
      cam.updateProjectionMatrix()
    }
    gl.shadowMap.needsUpdate = true
    app.render('')
    const image = document.createElement('canvas')
    image.width = width
    image.height = height
    const c = image.getContext('2d')!
    c.drawImage(gl.domElement, 0, 0)
    if (!side) {
      c.scale(1.6, 1.6)
      const xy = ({ x, z }: Point): [number, number] => {
        const v = new T.Vector3(x, 0, z).project(cam)
        return [((v.x + 1) * width) / 3.2, ((1 - v.y) * height) / 3.2]
      }
      renderPlan(c, width / 1.6, height / 1.6, r, xy, '', true, !p.items.length, true)
    }
    return png(image)
  }
  // Copy all three frames within one animation frame. Encoding can then finish asynchronously.
  let images: Promise<Uint8Array[]>
  try {
    for (const { m } of states) {
      m.root.visible = p.items.some((o) => o.id === m.item.id)
      m.pose = closed
      m.pull = m.swing = 0
      m.place()
    }
    gl.setPixelRatio(1)
    gl.setSize(width, height, false)
    rig.resize(width, height)
    images = Promise.all([take(1), take(-1), take(0)])
  } finally {
    for (const { m, visible, pose, pull, swing } of states) {
      m.root.visible = visible
      m.pose = pose
      m.pull = pull
      m.swing = swing
      m.place()
    }
    rig.restore(saved)
    restore()
  }
  const [front, back, plan] = await images
  return { '3d.png': front, '3d-reverse.png': back, 'plan.png': plan }
}
