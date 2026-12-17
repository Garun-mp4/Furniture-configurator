import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import type { Shot } from './tour'
export type Stage = {
  gl: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  shots: Shot[]
  paint: (target: HTMLCanvasElement, time: number) => void
  release: () => void
}
type Factory = () => Stage | undefined
let start: Factory | undefined
export function registerTour(factory: Factory) {
  start = factory
  return () => {
    if (start === factory) start = undefined
  }
}
export const openTour = () => start?.()
