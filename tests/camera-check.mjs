import sharp from 'sharp'
import assert from 'node:assert/strict'
export const capture = async (p) =>
  p.evaluate(() =>
    JSON.parse(
      JSON.stringify(document.querySelector('canvas').cameraSnapshot(), (_, v) =>
        typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v,
      ),
    ),
  )
export async function sameView(before, after, manual = false) {
  const [a, b] = await Promise.all(
    [before, after].map((img) => sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true })),
  )
  assert.deepEqual(a.info, b.info)
  let changed = 0,
    peak = 0
  for (let i = 0; i < a.data.length; i += 3) {
    const d = Math.max(...[0, 1, 2].map((j) => Math.abs(a.data[i + j] - b.data[i + j])))
    if (d) changed++
    peak = Math.max(peak, d)
  }
  console.log('Pixel differences', changed, peak)
  // A touch rotation may leave a handful of resampled edge pixels at DPR 1.
  // Allow the higher edge delta only for very sparse changes and an identical camera.
  const pixels = a.info.width * a.info.height
  assert(
    (peak <= 3 && changed <= pixels * 0.001) || (manual && peak <= 32 && changed <= pixels * 0.0001),
    'View changed',
  )
}
