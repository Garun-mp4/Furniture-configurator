import { studioName } from '../contact'
import { commerce } from './commerce'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import type { Project } from './model'
import { summary } from './price'
import { parse } from './storage'

export type Snapshots = Record<'3d.png' | '3d-reverse.png' | 'plan.png', Uint8Array>
const limit = 2_000_000
export const archiveName = (project: Project) =>
  (project.name
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .trim()
    .slice(0, 85) || 'Проект') +
  ' — ' +
  (commerce?.store.site.name ?? studioName) +
  '.zip'
export function pack(project: Project, pictures: Snapshots) {
  const text = [
    'Проект мебели · ' + (commerce?.store.site.name ?? studioName),
    'Откройте ZIP целиком или project.json в разделе «Проект → Импорт ZIP или JSON».',
    'Изображения показывают два ракурса комнаты и план сверху. Размеры указаны в миллиметрах.',
    '',
    summary(project),
  ].join('\n')
  const data = zipSync(
    {
      'project.json': strToU8(JSON.stringify(project, null, 2)),
      'specification.txt': strToU8('\uFEFF' + text.replace(/\n/g, '\r\n')),
      ...pictures,
    },
    { level: 0 },
  )
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
// Read only the single, uncompressed project file that the editor writes.
// No extraction to disk and no decompression of arbitrary attachments.
export function unpack(bytes: Uint8Array) {
  let count = 0
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (f.name !== 'project.json') return false
      if (++count > 1 || f.compression !== 0 || f.size > limit || f.originalSize !== f.size)
        throw Error('Повреждённый архив')
      return true
    },
  })
  if (!files['project.json'] || files['project.json'].length > limit) throw Error('Нет файла проекта')
  return parse(strFromU8(files['project.json']))
}
export async function readProject(file: File) {
  if (file.size > 32_000_000) throw Error('Слишком большой файл')
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip')
    return unpack(new Uint8Array(await file.arrayBuffer()))
  if (file.size > limit) throw Error('Слишком большой файл')
  return parse(await file.text())
}
