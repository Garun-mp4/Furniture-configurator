import sharp from 'sharp'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, writeFile, unlink, rmdir, stat } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { limits, MiB } from '../src/platform/calibration'
import { valid, InvalidFile, type Work, type Prepared } from './assetTypes'

export async function preparePicture(source: Buffer): Promise<Prepared> {
  valid(source.length <= limits.image * MiB, 'Максимальный размер изображения 10 МиБ.')
  const read = sharp(source, { failOn: 'warning', limitInputPixels: limits.imagePixels })
  const meta = await read.metadata().catch(() => {
    throw new InvalidFile('Нужно корректное изображение до 20 мегапикселей.')
  })
  valid(
    ['png', 'jpeg', 'webp'].includes(meta.format) &&
      (meta.pages ?? 1) === 1 &&
      Math.max(meta.width, meta.height) <= 8192,
    'Загрузите неподвижное изображение JPEG, PNG или WebP до 8192 пикселей по стороне.',
  )
  const { data: web, info } = await read
    .rotate()
    .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .webp({ quality: 86 })
    .toBuffer({ resolveWithObject: true })
  const resize = (px: number) =>
    sharp(web)
      .resize(px, px, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer()
  return {
    meta: { width: info.width, height: info.height },
    web,
    poster: await resize(1000),
    thumb: await resize(250),
  }
}
const invoke = promisify(execFile)
const restrictions = [
  '-v',
  'error',
  '-max_alloc',
  '67108864',
  '-protocol_whitelist',
  'file',
  '-f',
  'mov',
  '-enable_drefs',
  '0',
  '-use_absolute_path',
  '0',
]
type Stream = {
  codec_type: string
  codec_name: string
  width: number
  height: number
  duration: string
  avg_frame_rate: string
}
async function inspect(ffprobe: string, input: string) {
  const res = await invoke(
    ffprobe,
    [
      ...restrictions,
      '-show_entries',
      'stream=codec_type,codec_name,width,height,duration,avg_frame_rate',
      '-of',
      'json',
      input,
    ],
    { windowsHide: true, maxBuffer: 64000, timeout: 5000, killSignal: 'SIGKILL' },
  )
  const streams: Stream[] = JSON.parse(res.stdout).streams
  const videos = streams.filter((s) => s.codec_type === 'video')
  valid(
    streams.length <= 2 &&
      videos.length === 1 &&
      streams.every(
        (s) => s.codec_type === 'video' || (s.codec_type === 'audio' && s.codec_name === 'aac'),
      ),
    'Оставьте одну видеодорожку H.264. Допускается одна дорожка AAC.',
  )
  const { width, height, duration, codec_name, avg_frame_rate } = videos[0]
  const [n, d] = avg_frame_rate.split('/').map(Number)
  valid(
    codec_name === 'h264' &&
      width > 0 &&
      height > 0 &&
      Math.max(width, height) <= 1920 &&
      Math.min(width, height) <= 1080 &&
      n / d > 0 &&
      n / d <= 60.05,
    'Нужен MP4 с H.264 до Full HD и 60 кадров в секунду.',
  )
  valid(+duration > 0 && +duration <= limits.duration, 'Ограничьте длительность ролика до 60 секунд.')
  return { width, height, duration: +duration }
}
export async function prepareVideo(w: Work, progress: (v: number) => void): Promise<Prepared> {
  const { source } = w
  valid(
    source.length <= limits.video * MiB && source.toString('ascii', 4, 8) === 'ftyp',
    'Нужен видеоролик в формате MP4 до 30 МиБ.',
  )
  const ffprobe = w.ffprobe || (w.local && (await import('@seankit/ffprobe')).path)
  const ffmpeg = w.ffmpeg || (w.local && (await import('@seankit/ffmpeg')).path)
  valid(
    ffmpeg && ffprobe && isAbsolute(ffmpeg) && isAbsolute(ffprobe),
    'Обработка роликов не настроена. Обратитесь к поддержке Forma.',
  )
  const folder = await mkdtemp(join(w.dir, 'video-'))
  const input = join(folder, 'original.mp4'),
    output = join(folder, 'web.mp4')
  try {
    await writeFile(input, source, { mode: 0o600, flag: 'wx' })
    const info = await inspect(ffprobe, input)
    progress(25)
    const args = [
      '-nostdin',
      ...restrictions,
      '-threads',
      '2',
      '-i',
      input,
      '-map',
      '0:v:0',
      '-an',
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-vf',
      "scale='min(iw,1280)':'min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,format=yuv420p",
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-threads',
      '2',
      '-crf',
      '23',
      '-maxrate',
      '2400k',
      '-bufsize',
      '3600k',
      '-g',
      '30',
      '-fpsmax',
      '30',
      '-t',
      '60',
      '-fs',
      String(24 * MiB),
      '-movflags',
      '+faststart',
      output,
    ]
    await invoke(ffmpeg, args, {
      windowsHide: true,
      timeout: 35000,
      maxBuffer: 100000,
      killSignal: 'SIGKILL',
    })
    progress(75)
    valid((await stat(output)).size <= 25 * MiB, 'Уменьшите длительность или разрешение ролика.')
    const meta = await inspect(ffprobe, output)
    valid(
      Math.abs(info.duration - meta.duration) < 0.15,
      'Не удалось сохранить хронометраж, проверьте частоту кадров.',
    )
    const result = await invoke(
      ffmpeg,
      [
        '-nostdin',
        ...restrictions,
        '-threads',
        '2',
        '-i',
        output,
        '-frames:v',
        '1',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        '-protocol_whitelist',
        'pipe',
        'pipe:1',
      ],
      {
        encoding: 'buffer',
        windowsHide: true,
        timeout: 4500,
        maxBuffer: 8 * MiB,
        killSignal: 'SIGKILL',
      },
    )
    const { poster, thumb } = await preparePicture(result.stdout)
    return { web: await readFile(output), meta, poster, thumb }
  } catch (e) {
    if (e instanceof InvalidFile) throw e
    throw new InvalidFile(
      'Не удалось прочитать или подготовить MP4. Проверьте кодек H.264, частоту и длительность файла.',
    )
  } finally {
    await Promise.allSettled([unlink(input), unlink(output)])
    await rmdir(folder).catch(() => {})
  }
}
