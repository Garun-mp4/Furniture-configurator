import { z } from 'zod'
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { DB, ensure, equal, decode, json, type Company } from './db'
import { member, idSchema } from './identity'
import { day, hour, uid } from './config'
import { access } from './access'
import { assetUsage } from './assetWorker'
import type { Kind } from './assetTypes'
import { unreferencedMedia } from './retention'
import { activeAssets } from './sites'
import { release, type Snapshot } from './pricing'
import { storefront } from './http'
import { calibrationError, limits, MiB, geometry } from '../src/platform/calibration'
import type { Draft, ModelMeta } from '../src/platform/schema'

type Status = {
  state: string
  id: string
  confirmed: number | null
  meta: string
  archived: number | null
  kind: Kind
  previous: string | null
}
const path = '/api/team/:company'
const turn = z.int().min(0).max(3)
const measured = z.int().min(5).max(12000)
export const assetInput = z.object({
  action: z.enum(['retry', 'cancel', 'discard', 'archive', 'restore', 'confirm', 'delete']),
  calibration: z
    .object({
      rot: z.tuple([turn, turn, turn]),
      scale: z.number().positive(),
      offset: z.int().min(0).max(50),
      height: z.int().min(0).max(6000),
      wall: z.boolean(),
    })
    .optional(),
  expected: z.tuple([measured, measured, measured]).optional(),
  accept: z.boolean().optional(),
})
export function classify(name: string): Kind {
  const ext = name.split('.').at(-1)?.toLowerCase()
  if (ext === 'glb') return 'glb'
  if (ext === 'mp4') return 'video'
  if (ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'image'
  ensure(
    false,
    'Нужен GLB 2.0, MP4, PNG, JPEG или WebP. Из OBJ, FBX или SKP экспортируйте самодостаточный GLB или закажите моделирование.',
    415,
  )
}
function uploadHeaders(req: FastifyRequest) {
  ensure(req.headers['x-rights'] === 'yes', 'Подтвердите право использования файла')
  let name = ''
  try {
    name = decodeURIComponent(String(req.headers['x-file'] || ''))
      .normalize('NFC')
      .trim()
  } catch {}
  ensure(
    name.length > 2 &&
      name.length <= 140 &&
      !/[\\/\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/u.test(name),
    'Проверьте имя файла',
  )
  const kind = classify(name)
  const previous = z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional()
    .parse(req.headers['x-previous'])
  return { name, kind, previous }
}
export const maxUpload = limits.video * MiB
export function queueUpload(
  db: DB,
  c: Company,
  actor: string,
  req: FastifyRequest,
  production: string | null = null,
) {
  const { name, kind, previous } = uploadHeaders(req)
  ensure(access(db, c).upload, 'Загрузка ограничена. Проверьте подписку.', 423)
  const data = req.body
  ensure(
    Buffer.isBuffer(data) && data.length > 0 && data.length <= limits[kind] * MiB,
    'Пустой файл или превышен лимит ' + limits[kind] + ' МиБ',
    413,
  )
  if (previous)
    ensure(
      db.one(
        'SELECT 1 FROM assets WHERE company=? AND id=? AND kind=? AND production IS ?',
        c.id,
        previous,
        kind,
        production,
      ),
      'Предыдущей версии этого типа нет в медиатеке',
      404,
    )
  const policy = db.terms(c.policy)
  ensure(
    assetUsage(db, c.id) + data.length <= policy.storageMb * MiB,
    'Недостаточно места для исходного файла.',
    413,
  )
  ensure(
    db.value("SELECT count(*) FROM assets WHERE company=? AND state IN ('queued','working')", c.id) < 5,
    'Уже пять файлов в обработке. Дождитесь результата.',
    429,
  )
  db.limit('asset-upload:' + c.id, 60, hour)
  if (kind === 'glb') db.limit('glb-upload:' + c.id, policy.modelsPerDay, day)
  const id = uid()
  db.run(
    `INSERT INTO assets(id,company,name,kind,created,state,bytes,previous,source,meta,production,queued)
    VALUES(?,?,?,?,?,'queued',?,?,?,'{}',?,?)`,
    id,
    c.id,
    name,
    kind,
    db.now,
    data.length,
    previous || null,
    data,
    production,
    db.now,
  )
  db.consent(c.id, actor, 'asset.rights', 1, true, { id })
  db.audit(c.id, actor, 'asset.upload', id, 'Файл принят в обработку', {
    kind,
    previous,
    bytes: data.length,
  })
  return { id }
}
export function assetAction(
  db: DB,
  c: Company,
  actor: string,
  id: string,
  d: z.infer<typeof assetInput>,
  production: string | null = null,
) {
  const row = db.one<Status>(
    'SELECT state,id,confirmed,meta,archived,kind,previous FROM assets WHERE company=? AND id=? AND production IS ?',
    c.id,
    id,
    production,
  )
  ensure(row, 'Нет такого файла', 404)
  const { state, kind } = row
  if (!['cancel', 'discard'].includes(d.action))
    ensure(access(db, c).upload, 'Изменения ограничены', 423)
  if (d.action === 'confirm') {
    ensure(
      kind === 'glb' && state === 'ready' && !row.archived && !row.confirmed,
      'Для изменения подтверждённой модели загрузите новую версию.',
      409,
    )
    const { calibration, expected, accept } = d
    ensure(
      calibration && expected && accept,
      'Проверьте и подтвердите все три размера и положение опоры.',
    )
    const meta = decode<ModelMeta>(row.meta)
    const error = calibrationError(meta, calibration)
    ensure(!error, error)
    ensure(
      geometry(meta.bounds, calibration).size.every((n, i) => n === expected[i]),
      'Размеры изменились, проверьте ещё раз.',
      409,
    )
    db.limit('asset-calibration:' + c.id, 60, hour)
    db.run(
      "UPDATE assets SET adjustment=?,state='queued',progress=0,attempts=0,error=NULL,queued=? WHERE company=? AND id=?",
      json(calibration),
      db.now,
      c.id,
      id,
    )
    db.consent(c.id, actor, 'asset.size', 1, true, { id, calibration, expected })
  }
  if (d.action === 'retry') {
    ensure(state === 'failed', 'Повтор доступен после неудачной обработки', 409)
    db.limit('asset-retry:' + c.id, 30, hour)
    ensure(
      db.one('SELECT 1 FROM assets WHERE id=? AND source IS NOT NULL', id),
      'Загрузите файл заново',
      409,
    )
    db.run(
      "UPDATE assets SET state='queued',progress=0,error=NULL,attempts=0,queued=? WHERE id=?",
      db.now,
      id,
    )
  }
  if (d.action === 'cancel') {
    ensure(['working', 'queued'].includes(state), 'Обработка уже закончилась', 409)
    db.run(
      `UPDATE assets SET state=CASE WHEN web IS NOT NULL THEN 'ready' ELSE 'cancelled' END,
      source=CASE WHEN web IS NOT NULL THEN source ELSE NULL END,bytes=CASE WHEN web IS NOT NULL THEN bytes ELSE 0 END,
      progress=0,lease=0,worker=NULL,adjustment=NULL,error=NULL WHERE id=?`,
      id,
    )
  }
  if (d.action === 'discard') {
    ensure(state === 'failed' || state === 'cancelled', 'Готовый файл можно убрать в архив.', 409)
    db.run('DELETE FROM assets WHERE company=? AND id=?', c.id, id)
  }
  if (d.action === 'delete') {
    ensure(
      !production && kind !== 'glb' && state === 'ready',
      'Можно удалить только готовое фото или видео из медиатеки компании.',
      409,
    )
    ensure(
      !db.one('SELECT 1 FROM legal_holds WHERE company=? AND expires>?', c.id, db.now),
      'Удаление временно ограничено для этой компании.',
      423,
    )
    ensure(
      db.one(
        `SELECT 1 FROM assets a JOIN companies c ON c.id=a.company
        WHERE a.company=? AND a.id=? AND ${unreferencedMedia}`,
        c.id,
        id,
      ),
      'Файл нужен черновику, публикации, версии каталога, ссылке или заказу. Замените его в черновике и уберите в архив, чтобы сохранить доступ в старых версиях.',
      409,
    )
    db.run('UPDATE assets SET previous=NULL WHERE company=? AND previous=?', c.id, id)
    db.run('DELETE FROM assets WHERE company=? AND id=?', c.id, id)
  }
  if (d.action === 'archive' || d.action === 'restore') {
    ensure(state === 'ready', 'Дождитесь обработки файла', 409)
    if (d.action === 'archive')
      ensure(
        kind === 'glb' ? !activeAssets(decode<Draft>(c.draft)).has(id) : !c.draft.includes(id),
        'Сначала замените файл в товарах, виджетах или секциях черновика.',
        409,
      )
    db.run(
      'UPDATE assets SET archived=? WHERE company=? AND id=?',
      d.action === 'archive' ? db.now : null,
      c.id,
      id,
    )
  }
  db.audit(c.id, actor, 'asset.' + d.action, id, 'Управление файлами')
  return { ok: true }
}

export const fileParams = z.object({
  id: idSchema,
  part: z.enum(['web', 'thumb', 'poster', 'plan', 'source']),
})
export function sendMedia(
  db: DB,
  c: Company,
  req: FastifyRequest,
  res: FastifyReply,
  site?: Draft,
  original = false,
) {
  const { id, part } = fileParams.parse(req.params)
  ensure(
    (!site || activeAssets(site).has(id)) && (part !== 'source' || original),
    'Файл недоступен',
    404,
  )
  const source =
    " FROM assets WHERE company=? AND id=? AND state IN ('ready','queued','working') AND web IS NOT NULL"
  const range = part === 'web' && req.headers.range
  const size = range && db.value<number>('SELECT length(web)' + source + " AND kind='video'", c.id, id)
  let slice: [number, number] | undefined
  if (size && range) {
    req.accounted = c.id
    res.header('Accept-Ranges', 'bytes')
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range)
    const start = !match ? -1 : match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
    const end = match?.[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
    if (start < 0 || start > end)
      return res
        .code(416)
        .header('Content-Range', 'bytes */' + size)
        .send()
    // SQLite BLOB offsets are one-based. Only transfer the requested bytes into Node.
    slice = [start + 1, end - start + 1]
    res.code(206).header('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  // Only the enum above may be interpolated as an SQLite column.
  const row = db.one<{ kind: Kind; name: string; data: Uint8Array | null }>(
    'SELECT kind,name,' + (slice ? 'substr(web,?,?)' : part) + ' AS data' + source,
    ...(slice ?? []),
    c.id,
    id,
  )
  ensure(row?.data, 'Файл недоступен. Повторите загрузку или обратитесь в компанию.', 404)
  req.accounted = c.id
  const data = Buffer.from(row.data.buffer, row.data.byteOffset, row.data.length)
  if (part === 'source') {
    db.audit(
      c.id,
      member(db, req, ['editor', 'owner']).user.id,
      'asset.original',
      id,
      'Выгрузка исходного файла',
    )
    res
      .header('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(row.name))
      .type('application/octet-stream')
  } else if (part === 'web' && row.kind === 'glb') res.type('model/gltf-binary')
  else if (part === 'web' && row.kind === 'video') {
    res.type('video/mp4').header('Accept-Ranges', 'bytes')
  } else res.type('image/webp')
  return res.send(data)
}
// Narrow read-only derivative grant; the secret that opens a project never appears in an asset URL.
export function mediaGrant(db: DB, id: string) {
  return id + db.hash('render', id)
}
function projectSite(db: DB, c: Company, id: string) {
  const version = db.value('SELECT release FROM projects WHERE company=? AND id=?', c.id, id)
  ensure(version, 'Проект недоступен', 410)
  return release(db, c, version).site
}
export function mediaRoutes(app: FastifyInstance, db: DB) {
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: maxUpload },
    (_req, buf, next) => next(null, buf),
  )
  app.post(
    path + '/assets',
    {
      bodyLimit: maxUpload,
      onRequest: async (req) => {
        const { c } = member(db, req, ['owner', 'editor'])
        const { kind } = uploadHeaders(req)
        ensure(access(db, c).upload, 'Доступ к загрузке ограничен', 423)
        ensure(
          Number(req.headers['content-length'] || 0) <= limits[kind] * MiB,
          'Файл больше ' + limits[kind] + ' МиБ',
          413,
        )
      },
    },
    async (req) => {
      const { c, user } = member(db, req, ['owner', 'editor'])
      return db.tx(() => queueUpload(db, c, user.id, req))
    },
  )
  app.post(path + '/assets/:id', async (req) => {
    const { c, user } = member(db, req, ['owner', 'editor'])
    const { id } = z.object({ id: idSchema }).parse(req.params)
    return db.tx(() => assetAction(db, c, user.id, id, assetInput.parse(req.body)))
  })
  app.get(path + '/media/:id/:part', async (req, res) => {
    const { c, role } = member(db, req)
    const { project } = z.object({ project: idSchema.optional() }).parse(req.query)
    ensure(role !== 'manager' || project, 'Нужен проект заявки', 403)
    const { id } = fileParams.parse(req.params)
    ensure(
      !db.one('SELECT 1 FROM assets WHERE company=? AND id=? AND production IS NOT NULL', c.id, id),
      'Файл недоступен',
      404,
    )
    return sendMedia(
      db,
      c,
      req,
      res,
      project ? projectSite(db, c, project) : undefined,
      !project && role !== 'manager',
    )
  })
  app.get('/api/store/:slug/media/:id/:part', async (req, res) => {
    const c = storefront(db, req)
    return sendMedia(db, c, req, res, release(db, c).site)
  })
  app.get('/api/guest-media/:grant/:id/:part', async (req, res) => {
    const { grant } = z.object({ grant: z.string().regex(/^[a-f0-9]{96}$/) }).parse(req.params)
    const id = grant.slice(0, 32)
    ensure(equal(mediaGrant(db, id), grant), 'Доступ закрыт', 403)
    const row = db.one(
      'SELECT company,target,kind FROM links WHERE id=? AND revoked IS NULL AND expires>?',
      id,
      db.now,
    )
    ensure(row, 'Срок просмотра истёк', 410)
    const c = db.company(row.company)
    ensure(!c.blocked, 'Доступ приостановлен', 403)
    const site =
      row.kind === 'preview' ? decode<Snapshot>(row.target).site : projectSite(db, c, row.target)
    return sendMedia(db, c, req, res, site)
  })
}
