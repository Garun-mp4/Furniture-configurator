import { preset } from './lighting'
import type { Project } from './model'

self.onmessage = ({ data }: MessageEvent<Project>) => {
  self.postMessage(preset(data, 'auto'))
}
