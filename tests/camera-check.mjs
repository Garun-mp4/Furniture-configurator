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
export async function sameView(before, after) {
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
  assert(peak <= 3 && changed <= a.info.width * a.info.height * 0.001, 'View changed')
}
