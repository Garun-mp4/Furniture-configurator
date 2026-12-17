import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny'
import { duration, tourAspect } from './tour'
import type { Stage } from './presentation'

const fps = 24,
  total = fps * duration,
  bitrate = 9_000_000
export async function encode(stage: Stage, signal: AbortSignal, progress: (value: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = canvas.width / tourAspect
  const config = { width: canvas.width, height: canvas.height, frameRate: fps, bitrate }
  signal.throwIfAborted()
  if (!(await canEncodeVideo('avc', config).catch(() => false))) {
    canvas.width = 1280
    canvas.height = canvas.width / tourAspect
    if (
      !(await canEncodeVideo('avc', { ...config, width: canvas.width, height: canvas.height }).catch(
        () => false,
      ))
    )
      return record(canvas, stage, signal, progress)
  }
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat(), target })
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 3 })
  output.addVideoTrack(video, { frameRate: fps })
  try {
    await output.start()
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted()
      stage.paint(canvas, i / fps)
      await video.add(i / fps, 1 / fps)
      if (i % 3 === 0) {
        progress(Math.round((i / total) * 100))
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    await output.finalize()
    return new Blob([target.buffer!], { type: 'video/mp4' })
  } catch (error) {
    await output.cancel().catch(() => {})
    if (
      !signal.aborted &&
      error instanceof DOMException &&
      ['EncodingError', 'NotSupportedError'].includes(error.name)
    )
      return record(canvas, stage, signal, progress)
    throw error
  }
}
async function record(
  canvas: HTMLCanvasElement,
  stage: Stage,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const mimeType = ['video/mp4;codecs=avc1.420028', 'video/mp4'].find((t) =>
    globalThis.MediaRecorder?.isTypeSupported(t),
  )
  if (!mimeType || !canvas.captureStream)
    throw Error('Для MP4 нужен браузер с записью H.264. Попробуйте Chrome или Safari.')
  signal.throwIfAborted()
  const stream = canvas.captureStream(fps)
  try {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate })
    const chunks: Blob[] = []
    await new Promise<void>((resolve, reject) => {
      let id = 0
      const cancel = () => {
        cancelAnimationFrame(id)
        if (recorder.state !== 'inactive') recorder.stop()
      }
      signal.addEventListener('abort', cancel, { once: true })
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      recorder.onerror = () => {
        cancel()
        reject(Error('Не удалось записать MP4.'))
      }
      recorder.onstop = () => {
        cancelAnimationFrame(id)
        signal.removeEventListener('abort', cancel)
        resolve()
      }
      stage.paint(canvas, 0)
      recorder.start()
      const start = performance.now()
      const draw = () => {
        const time = (performance.now() - start) / 1000
        try {
          if (document.hidden) throw Error('Для записи оставьте вкладку открытой.')
          if (time >= duration) {
            cancel()
            return
          }
          stage.paint(canvas, time)
          progress(Math.round((time / duration) * 100))
          id = requestAnimationFrame(draw)
        } catch (e) {
          cancel()
          reject(e)
        }
      }
      draw()
    })
    signal.throwIfAborted()
    if (!chunks.length) throw Error('Не удалось записать видео.')
    return new Blob(chunks, { type: 'video/mp4' })
  } finally {
    stream.getTracks().forEach((t) => t.stop())
  }
}
