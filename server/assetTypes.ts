import type { Calibration } from '../src/platform/calibration'
import type { ModelMeta } from '../src/platform/schema'
export type Kind = 'image' | 'glb' | 'video'
export type VideoMeta = { width: number; height: number; duration: number }
export type ImageMeta = { width: number; height: number }
export type Prepared = {
  web: Buffer
  poster: Buffer
  thumb: Buffer
  plan?: Buffer
  meta: ModelMeta | VideoMeta | ImageMeta
}
export type Work = {
  kind: Kind
  source: Buffer
  calibration?: Calibration
  dir: string
  ffmpeg?: string
  ffprobe?: string
  local: boolean
}
export type Reply = { error: string } | { result: Prepared } | { progress: number }
export class InvalidFile extends Error {}
export function valid(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new InvalidFile(reason)
}
