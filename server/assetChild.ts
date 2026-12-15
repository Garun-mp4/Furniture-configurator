import sharp from 'sharp'
import { InvalidFile, type Work, type Reply } from './assetTypes'
import { preparePicture, prepareVideo } from './photos'

sharp.cache(false)
sharp.concurrency(1)
const progress = (progress: number) => process.send?.({ progress } satisfies Reply)
function done(data: Reply) {
  process.send?.(data, () => process.disconnect())
}
process.once('message', async (w: Work) => {
  try {
    progress(8)
    const result =
      w.kind === 'glb'
        ? await (await import('./glb')).prepareGlb(w.source, w.calibration, progress)
        : w.kind === 'image'
          ? await preparePicture(w.source)
          : await prepareVideo(w, progress)
    done({ result })
  } catch (e) {
    done({
      error:
        e instanceof InvalidFile
          ? e.message
          : 'Повреждённый или слишком сложный файл. Проверьте экспорт и попробуйте ещё раз.',
    })
  }
})
