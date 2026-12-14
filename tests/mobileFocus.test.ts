import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { make } from '../src/core/catalog'
import { rad } from '../src/core/model'
import { framing } from '../src/scene/mobileFocus'

test('При кадрировании все углы мебели помещаются над мобильной панелью', () => {
  const wardrobe = make('swing')
  for (const [w, h, reserve] of [
    [308, 245, 0],
    [378, 521, 0],
    [378, 257, 0],
    [378, 696, 68],
    [556, 269, 88],
    [832, 339, 88],
    [440, 965, 0],
  ]) {
    const camera = new PerspectiveCamera(
      (2 * Math.atan(0.466 / Math.min(1, Math.max(0.61, w / h))) * 180) / Math.PI,
      w / h,
      16,
      120000,
    )
    for (const angle of [0, 45, 138, 270]) {
      for (const o of [
        { ...wardrobe, w: 4200, h: 1400, d: 950, angle },
        { ...wardrobe, w: 600, h: 3000, d: 350, angle },
        { ...make('desk'), angle },
      ]) {
        const { p, t } = framing(o, w, h, camera.fov, reserve)
        camera.position.copy(p)
        camera.lookAt(t)
        camera.updateMatrixWorld()
        for (const x of [-o.w / 2, o.w / 2])
          for (const z of [-o.d / 2, o.d / 2])
            for (const y of [0, o.h]) {
              const v = new Vector3(x, y, z)
                .applyAxisAngle(new Vector3(0, 1, 0), rad(angle))
                .add(new Vector3(o.x, o.y, o.z))
                .project(camera)
              assert(Math.abs(v.x) < 1 && Math.abs(v.y) < 1)
              assert(((1 - v.y) * h) / 2 < h - reserve)
            }
      }
    }
  }
})
