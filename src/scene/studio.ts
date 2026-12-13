import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { CameraRig } from './camera'
import { buildRoom, disposeTree } from './room'
import type { Room } from '../core/model'
export function studio(canvas: HTMLCanvasElement, invalidate: () => void) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: false })
  gl.shadowMap.type = T.PCFShadowMap
  gl.shadowMap.enabled = true
  const scene = new T.Scene()
  scene.background = new T.Color('#ececf0')
  const rig = new CameraRig(canvas, invalidate)
  function makeEnvironment() {
    const pmrem = new T.PMREMGenerator(gl)
    const env = new RoomEnvironment()
    const environment = pmrem.fromScene(env, 0.04)
    pmrem.dispose()
    env.dispose()
    return environment
  }
  const environment = makeEnvironment()
  scene.environment = environment.texture
  scene.environmentIntensity = 0.28
  const sky = new T.HemisphereLight('#f8f6ff', '#ebd4c2', 1.42)
  const sun = new T.DirectionalLight('#fffbf6', 1.29)
  sun.position.set(-4100, 6300, 4400)
  sun.castShadow = true
  sun.shadow.mapSize.set(1536, 1536)
  sun.shadow.radius = 5
  sun.shadow.bias = -0.0002
  sun.shadow.normalBias = 3
  Object.assign(sun.shadow.camera, {
    near: 100,
    far: 24000,
    left: -4200,
    right: 4200,
    top: 4200,
    bottom: -4200,
  })
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sky, sun)
  let room: ReturnType<typeof buildRoom> | undefined,
    current: Room | undefined,
    disposed = false
  const refresh = () => {
    if (current && !disposed) setRoom(current)
  }
  const floor = new T.TextureLoader().load('/floor.jpg', (tex) => {
    const c = document.createElement('canvas')
    c.width = c.height = 1024
    const ctx = c.getContext('2d')!
    ctx.filter = 'grayscale(1) contrast(.48) brightness(1.86)'
    ctx.drawImage(tex.image, 0, 0)
    ;(tex as T.Texture).image = c
    tex.needsUpdate = true
    refresh()
  })
  floor.colorSpace = T.SRGBColorSpace
  floor.anisotropy = 4
  floor.wrapS = floor.wrapT = T.RepeatWrapping
  const forest = new HDRLoader().load('/forest.hdr', refresh)
  let planOnly = false
  function setRoom(r: Room) {
    if (room) disposeTree(room.root)
    current = r
    planOnly = rig.view === 'plan'
    room = buildRoom(r, floor, forest, planOnly)
    scene.add(room.root)
    invalidate()
  }
  function render(preview: string) {
    // The plan uses its own interactive overlay. Build the wall meshes only in 3D.
    if (planOnly !== (rig.view === 'plan') && current) setRoom(current)
    room?.update(rig.camera.position, rig.view === 'plan', preview)
    gl.render(scene, rig.camera)
  }
  return {
    gl,
    rig,
    scene,
    setRoom,
    render,
    sun,
    floor,

    dispose() {
      disposed = true
      rig.controls.dispose()
      if (room) disposeTree(room.root)
      floor.dispose()
      forest.dispose()
      environment.dispose()
      sun.shadow.dispose()
      gl.dispose()
    },
  }
}
