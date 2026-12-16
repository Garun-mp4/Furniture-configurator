import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { DB, ensure, json, decode, type Company, type Session } from './db'
import { uid, day, minute, hour, token } from './config'
import {
  session,
  member,
  loginSession,
  logout,
  verifyOperator,
  verifyPassword,
  hashPassword,
  passwordSchema,
  emailSchema,
  phoneSchema,
  codeSchema,
  idSchema,
  sendCode,
  checkCode,
  consume,
  operator,
  mask,
} from './identity'
import { release } from './pricing'
import { startingSite, launchSchema, slugSchema, type Draft } from '../src/platform/schema'
import { access, checkIdentity, stopRenewal } from './access'
import { primaryUrl } from './domains'
import { validateSite } from './sites'
import { recipient, integrations } from './jobs'
import { markRemoved } from './erasure'

const credentials = z.object({ email: emailSchema, password: passwordSchema })
const confirmation = z.object({ id: idSchema, code: codeSchema })
export function identityRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/info', async () => ({
    policy: db.terms(),
    local: db.cfg.local,
    origin: db.cfg.url.origin,
  }))
  for (const name of ['register', 'login']) {
    app.post('/api/' + name, async (req, res) => {
      const { email, password } = credentials.parse(req.body)
      db.limit('sign:' + req.ip, 30, minute)
      db.limit('login:' + email, 12, minute)
      const row = db.one<{ id: string; password: string }>(
        'SELECT id,password FROM users WHERE email=?',
        email,
      )
      let id = row?.id
      if (name === 'register') {
        const accepted = z
          .object({ accept: z.literal(true), personal: z.literal(true), policy: z.int() })
          .parse(req.body)
        ensure(accepted.policy === db.terms().id, 'Условия изменились. Обновите страницу.', 409)
        ensure(db.terms().price, 'Регистрация откроется после публикации тарифа', 503)
        ensure(
          db.terms().privacy && db.terms().consent,
          'Регистрация откроется после публикации политики и согласия.',
          503,
        )
        const hash = await hashPassword(password)
        id = uid()
        const user = id
        db.tx(() => {
          ensure(accepted.policy === db.terms().id, 'Условия изменились. Обновите страницу.', 409)
          ensure(
            db.run(
              'INSERT OR IGNORE INTO users(id,email,password,created,changed) VALUES(?,?,?,?,?)',
              user,
              email,
              hash,
              db.now,
              db.now,
            ).changes,
            'Используйте вход или восстановление доступа',
            409,
          )
          db.consent(null, user, 'registration', accepted.policy, true)
          db.consent(null, user, 'personal', accepted.policy, true)
        })
      } else {
        const good = await verifyPassword(password, row?.password)
        ensure(id && good && db.user(id).password === row?.password, 'Проверьте почту и пароль', 401)
      }
      loginSession(db, req, res, id, 'business')
      return { id }
    })
  }
  app.post('/api/reset/request', async (req) => {
    const { email } = z.object({ email: emailSchema }).parse(req.body)
    db.limit('reset:' + req.ip, 20, hour)
    const row = db.one('SELECT id FROM users WHERE email=?', email)
    if (!row) return { id: uid(), wait: 60 }
    const result = sendCode(db, {
      purpose: 'reset',
      subject: row.id,
      tenant: '',
      address: email,
      ip: req.ip,
    })
    return { id: result.id, wait: 60 }
  })
  app.post('/api/reset/finish', async (req) => {
    const { email, password, id, code } = credentials.merge(confirmation).parse(req.body)
    db.limit('reset-finish:' + req.ip, 15, minute)
    const u = db.one('SELECT id,password FROM users WHERE email=?', email)
    ensure(u, 'Проверьте код и почту')
    const { c } = checkCode(db, id, code, 'reset', '', u.id, email)
    const pass = await hashPassword(password)
    db.tx(() => {
      consume(db, c.id)
      ensure(
        db.run(
          'UPDATE users SET password=?,email_ok=1,changed=? WHERE id=? AND email=? AND password=?',
          pass,
          db.now,
          u.id,
          email,
          u.password,
        ).changes,
        'Повторите вход',
        409,
      )
      db.run("DELETE FROM sessions WHERE user_id=? AND realm='business'", u.id)
      db.audit(null, u.id, 'password.reset', u.id, 'Восстановление по email')
      markRemoved(db, 'profile', '', u.id)
    })
    return { ok: true }
  })
  app.post('/api/team/code', async (req) => {
    const s = session(db, req),
      user = db.user(s.user_id)
    const { purpose, address, password } = z
      .object({
        purpose: z.enum(['email', 'phone']),
        address: z.string(),
        password: z.string().max(128).optional(),
      })
      .parse(req.body)
    const contact = purpose === 'email' ? emailSchema.parse(address) : phoneSchema.parse(address)
    if (purpose === 'email')
      ensure(
        !db.one('SELECT 1 FROM users WHERE email=? AND id<>?', contact, user.id),
        'Этот адрес уже используется',
        409,
      )
    if ((purpose === 'email' && user.email_ok) || (purpose === 'phone' && user.phone)) {
      db.limit('change:' + user.id, 8, minute)
      ensure(
        password && (await verifyPassword(password, user.password)),
        'Для смены контакта нужен текущий пароль',
        403,
      )
      session(db, req)
    }
    return sendCode(db, {
      purpose,
      subject: s.user_id,
      tenant: '',
      address: contact,
      ip: req.ip,
      context: { changed: user.changed },
    })
  })
  app.post('/api/team/confirm', async (req) => {
    const s = session(db, req),
      user = db.user(s.user_id)
    const { purpose, id, code, address } = confirmation
      .extend({ purpose: z.enum(['email', 'phone']), address: z.string() })
      .parse(req.body)
    const { actual, c } = checkCode(
      db,
      id,
      code,
      purpose,
      '',
      s.user_id,
      purpose === 'email' ? emailSchema.parse(address) : phoneSchema.parse(address),
    )
    // Bind authorisation to the account credentials used when requesting the code.
    ensure(
      db.open<{ changed: number }>(c.context, 'context:' + id).changed === user.changed,
      'Контакты изменились. Запросите новый код.',
      409,
    )
    db.tx(() => {
      consume(db, id)
      if (purpose === 'email') {
        ensure(
          !db.one('SELECT 1 FROM users WHERE email=? AND id<>?', actual, s.user_id),
          'Адрес занят',
          409,
        )
        db.run('UPDATE users SET email=?,email_ok=1,changed=? WHERE id=?', actual, db.now, s.user_id)
      } else
        db.run(
          'UPDATE users SET phone=?,phone_key=?,changed=? WHERE id=?',
          db.seal(actual, 'user:' + user.id),
          c.address_key,
          db.now,
          s.user_id,
        )
      db.run("DELETE FROM sessions WHERE user_id=? AND realm='business' AND id<>?", s.user_id, s.id)
      for (const row of db.all(
        "SELECT company FROM members WHERE user_id=? AND role='owner'",
        s.user_id,
      )) {
        const co = db.company(row.company)
        if (co.review !== 'new') checkIdentity(db, co)
        if (purpose === 'email' && actual !== user.email) {
          const draft = decode<Draft>(co.draft)
          if (draft.notify === user.email)
            db.run(
              'UPDATE companies SET draft=?,revision=revision+1 WHERE id=?',
              json({ ...draft, notify: actual }),
              co.id,
            )
        }
      }
      db.audit(null, user.id, 'user.confirm', user.id, purpose)
      markRemoved(db, 'profile', '', user.id)
    })
    return { ok: true }
  })
  for (const realm of ['business', 'operator'] as const) {
    const base = realm === 'business' ? '/api/team' : '/api/control'
    app.post(base + '/logout', async (req, res) => {
      const s = session(db, req, realm)
      const { all } = z.object({ all: z.boolean().default(false) }).parse(req.body || {})
      logout(db, res, s, all)
      return { ok: true }
    })
    app.post(base + '/revoke-session', async (req) => {
      const s = session(db, req, realm)
      const { id } = z.object({ id: idSchema }).parse(req.body)
      db.run('DELETE FROM sessions WHERE realm=? AND user_id=? AND id=?', realm, s.user_id, id)
      return { ok: true }
    })
  }
  app.post('/api/control/login', async (req, res) => {
    db.limit('owner:' + req.ip, 10, minute)
    const { email, password, code } = credentials.extend({ code: codeSchema }).parse(req.body)
    await verifyOperator(db, email, password, code)
    loginSession(db, req, res, 'operator', 'operator')
    db.audit(null, 'operator', 'operator.login', 'operator', 'Пароль и TOTP')
    return { ok: true }
  })
  app.post('/api/control/confirm', async (req) => {
    const s = operator(db, req)
    db.limit('owner:' + req.ip, 10, minute)
    const { email, password, code } = credentials.extend({ code: codeSchema }).parse(req.body)
    await verifyOperator(db, email, password, code)
    db.run('UPDATE sessions SET verified=? WHERE id=?', db.now, s.id)
    return { ok: true }
  })
}
export function sessions(db: DB, s: Session) {
  return db
    .all(
      'SELECT id,agent,created,last_seen,expires FROM sessions WHERE user_id=? AND realm=? AND expires>? ORDER BY last_seen DESC',
      s.user_id,
      s.realm,
      db.now,
    )
    .map((row) => ({ ...row, current: s.id === row.id }))
}
export function teamRoutes(app: FastifyInstance, db: DB) {
  app.get('/api/team', async (req) => {
    const s = session(db, req)
    const u = db.user(s.user_id)
    return {
      user: {
        id: u.id,
        email: u.email,
        email_ok: !!u.email_ok,
        phone: u.phone ? db.open(u.phone, 'user:' + u.id) : '',
      },
      sessions: sessions(db, s),
      companies: db.all(
        'SELECT c.id,c.name,c.slug,m.role FROM members m JOIN companies c ON m.company=c.id WHERE m.user_id=? AND c.deleted IS NULL ORDER BY c.created',
        u.id,
      ),
      invites: u.email_ok
        ? db.all(
            'SELECT i.id,c.name,i.role,i.expires FROM invites i JOIN companies c ON c.id=i.company WHERE i.email=? AND i.used IS NULL AND i.revoked IS NULL AND i.expires>? AND c.deleted IS NULL',
            u.email,
            db.now,
          )
        : [],
    }
  })
  app.post('/api/team/create', async (req) => {
    const s = session(db, req),
      u = db.user(s.user_id)
    const { name, slug, policy, launch } = z
      .object({
        name: z.string().trim().min(1).max(90),
        slug: slugSchema,
        launch: launchSchema.optional(),
        policy: z.int(),
        accept: z.literal(true),
      })
      .parse(req.body)
    ensure(slug + '.' + db.cfg.url.hostname !== db.cfg.dnsTarget, 'Служебный адрес занят', 409)
    ensure(policy === db.terms().id && db.terms().price, 'Условия обновились. Обновите страницу.', 409)
    db.limit('company:' + u.id, 6, day)
    const id = uid()
    db.tx(() => {
      ensure(
        !db.one('SELECT 1 FROM retired_slugs WHERE fingerprint=?', db.hash('slug', slug)),
        'Адрес занят',
        409,
      )
      ensure(
        db.run(
          'INSERT OR IGNORE INTO companies(id,slug,name,created,updated,draft,policy,accepted) VALUES(?,?,?,?,?,?,?,?)',
          id,
          slug,
          name,
          db.now,
          db.now,
          json(startingSite(name, u.email, launch)),
          policy,
          db.now,
        ).changes,
        'Адрес занят',
        409,
      )
      db.run("INSERT INTO members VALUES(?,?,'owner',?)", id, u.id, db.now)
      db.consent(id, u.id, 'terms', policy, true)
      db.audit(id, u.id, 'company.create', id, 'Создание черновика', { policy })
    })
    return { id }
  })
  app.post('/api/team/join', async (req) => {
    const s = session(db, req),
      u = db.user(s.user_id)
    const { id } = z.object({ id: idSchema }).parse(req.body)
    ensure(u.email_ok && u.phone_key, 'Подтвердите оба контакта', 403)
    return db.tx(() => {
      const i = db.one<{ company: string; role: string }>(
        'SELECT * FROM invites WHERE id=? AND email=? AND expires>? AND used IS NULL AND revoked IS NULL',
        id,
        u.email,
        db.now,
      )
      ensure(i, 'Приглашение недоступно', 410)
      db.company(i.company)
      ensure(
        db.run('INSERT OR IGNORE INTO members VALUES(?,?,?,?)', i.company, u.id, i.role, db.now).changes,
        'Вы уже состоите в команде',
        409,
      )
      db.run('UPDATE invites SET used=? WHERE id=?', db.now, id)
      db.audit(i.company, u.id, 'team.join', id, 'Одноразовое приглашение', { role: i.role })
      return { id: i.company }
    })
  })
  const base = '/api/team/:company'
  app.post(base + '/policy', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const d = z
      .object({
        version: z.int(),
        accept: z.boolean(),
        confirm: z.literal(true),
        amount: z.int().positive(),
      })
      .parse(req.body)
    return db.tx(() => {
      ensure(c.proposed_policy === d.version, 'Предложение изменилось. Обновите условия.', 409)
      const next = db.terms(d.version)
      ensure(
        next.price && d.amount === Math.round((next.price * (100 - c.discount)) / 100),
        'Сумма изменилась. Проверьте предложение ещё раз.',
        409,
      )
      if (d.accept) {
        ensure(
          !db.one(
            "SELECT 1 FROM payments WHERE company=? AND state IN ('creating','pending','review')",
            c.id,
          ),
          'Сначала завершите сверку текущего счёта.',
          409,
        )
        stopRenewal(db, c, user.id, 'Принята новая версия тарифа')
        db.run(
          'UPDATE companies SET policy=?,accepted=?,proposed_policy=NULL WHERE id=?',
          d.version,
          db.now,
          c.id,
        )
      } else db.run('UPDATE companies SET proposed_policy=NULL WHERE id=?', c.id)
      db.consent(c.id, user.id, 'terms', d.version, d.accept, { amount: d.amount })
      db.audit(
        c.id,
        user.id,
        'policy.decision',
        String(d.version),
        d.accept ? 'Новые условия приняты' : 'Предложение отклонено',
        { before: c.policy, version: d.version, amount: d.amount },
      )
      return { ok: true }
    })
  })
  app.post(base + '/appeal', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const { appeal } = z.object({ appeal: z.string().trim().min(5).max(2000) }).parse(req.body)
    ensure(['pending', 'denied'].includes(c.review), 'Проверка не требуется')
    db.limit('appeal:' + c.id, 3, day)
    db.run("UPDATE companies SET review='pending' WHERE id=?", c.id)
    db.run(
      "INSERT INTO orders(id,company,type,brief,files,status,created,updated) VALUES(?,?,'appeal',?,'[]','new',?,?)",
      uid(),
      c.id,
      appeal,
      db.now,
      db.now,
    )
    db.notice(null, 'Проверка права на тест', c.name, 'companies')
    db.audit(c.id, user.id, 'trial.appeal', c.id, 'Пояснение по совпадению')
    return { ok: true }
  })
  app.post(base + '/invite', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    ensure(
      !c.blocked && user.email_ok && user.phone_key,
      'Подтвердите контакты или проверьте доступ',
      403,
    )
    const { email, role } = z
      .object({ email: emailSchema, role: z.enum(['manager', 'editor']) })
      .parse(req.body)
    db.limit('invite:' + c.id, 30, day)
    const id = uid()
    db.tx(() => {
      db.run(
        'UPDATE invites SET revoked=? WHERE company=? AND email=? AND used IS NULL AND revoked IS NULL',
        db.now,
        c.id,
        email,
      )
      db.run(
        'INSERT INTO invites VALUES(?,?,?,?,?,?,NULL,NULL)',
        id,
        c.id,
        email,
        role,
        db.hash('invite', token()),
        db.now + 7 * day,
      )
      db.enqueue(c.id, 'mail', {
        address: email,
        title: 'Приглашение в команду Forma',
        invite: id,
        body:
          'Компания «' +
          c.name +
          '» приглашает вас в команду. Войдите с этой почтой в течение 7 дней. ' +
          db.cfg.url.origin +
          '/app',
      })
      db.audit(c.id, user.id, 'team.invite', id, 'Приглашение', { role })
    })
    return { id }
  })
  app.post(base + '/members', async (req) => {
    const { c, user } = member(db, req, ['owner'])
    const { id, action, password } = z
      .object({
        id: idSchema,
        action: z.enum(['revoke', 'remove', 'transfer', 'editor', 'manager']),
        password: z.string().max(128).optional(),
      })
      .parse(req.body)
    if (action === 'transfer') {
      db.limit('transfer:' + user.id, 5, minute)
      ensure(
        password && (await verifyPassword(password, user.password)),
        'Требуется текущий пароль',
        403,
      )
      member(db, req, ['owner'])
    }
    db.tx(() => {
      if (action === 'revoke')
        ensure(
          db.run(
            'UPDATE invites SET revoked=? WHERE id=? AND company=? AND used IS NULL',
            db.now,
            id,
            c.id,
          ).changes,
          'Приглашение не найдено',
        )
      else {
        ensure(
          id !== user.id &&
            db.one("SELECT 1 FROM members WHERE company=? AND user_id=? AND role<>'owner'", c.id, id),
          'Нельзя удалить последнего владельца',
        )
        if (action === 'transfer') {
          const u = db.user(id)
          ensure(u.phone_key && u.email_ok, 'Попросите сотрудника подтвердить контакты')
          db.run("UPDATE members SET role='editor' WHERE company=? AND user_id=?", c.id, user.id)
          db.run("UPDATE members SET role='owner' WHERE company=? AND user_id=?", c.id, id)
          stopRenewal(db, c, user.id, 'Передача компании', true)
          checkIdentity(db, c)
        } else if (action === 'remove') {
          db.run('DELETE FROM members WHERE company=? AND user_id=?', c.id, id)
          db.run('UPDATE leads SET manager=NULL WHERE company=? AND manager=?', c.id, id)
        } else db.run('UPDATE members SET role=? WHERE company=? AND user_id=?', action, c.id, id)
      }
      db.audit(c.id, user.id, 'team.' + action, id, 'Управление доступом')
      if (action !== 'revoke') markRemoved(db, 'member', c.id, action === 'transfer' ? user.id : id)
    })
    return { ok: true }
  })
  app.get(base, async (req) => companyDashboard(db, req))
}

function companyDashboard(db: DB, req: FastifyRequest) {
  const { c, role } = member(db, req)
  const draft = decode<Draft>(c.draft),
    edit = role !== 'manager',
    owner = role === 'owner',
    sales = role !== 'editor'
  const { errors, warnings } = edit ? validateSite(db, c) : { errors: [], warnings: [] }
  const a = access(db, c)
  const usage = {
    ...db.one(
      'SELECT count(*) AS files,coalesce(sum(bytes),0) AS bytes FROM assets WHERE company=?',
      c.id,
    ),
    models: db.usage('glb-upload:' + c.id),
    sms: db.usage('sms:' + c.id),
  }
  const proposed = owner && c.proposed_policy ? db.terms(c.proposed_policy) : null
  const channels = owner ? integrations(db, c.id) : undefined
  const connections = owner
    ? {
        mail: recipient(db, c.id) || '',
        smtp: db.cfg.local || !!(db.cfg.smtp && db.cfg.from),
        sms: db.cfg.local || !!db.cfg.sms,
        webhook: !!channels?.webhook,
        telegram: !!channels?.chat && (db.cfg.local || !!db.cfg.telegram),
        failed: db.value(
          "SELECT count(*) FROM jobs WHERE company=? AND state='failed' AND created>=?",
          c.id,
          db.now - day,
        ),
        domains: db.value(
          'SELECT count(*) FROM domain_requests r LEFT JOIN domains d ON d.host=r.host AND d.company=r.company WHERE r.company=? AND (d.verified IS NULL OR d.verified<=? OR d.tls IS NULL OR d.tls<=?)',
          c.id,
          db.now - day,
          db.now,
        ),
      }
    : undefined
  return {
    connections,
    company: {
      id: c.id,
      site: primaryUrl(db, c),
      slug: c.slug,
      name: c.name,
      revision: c.revision,
      review: c.review,
      published: c.published,
      blockLayouts: true,
      showcaseBlocks: true,
      inlineEditing: true,
      pageLive: !!c.published && release(db, c).site.publishPage !== false,
      timezone: draft.timezone,
      theme: c.theme,
      paidUntil: c.paid_until,
      graceUntil: c.grace_until,
      auto: !!c.auto,
      accepted: c.accepted,
      paused: !!c.paused,
    },
    access: a,
    role,
    policy: db.terms(c.policy),
    proposed: proposed?.price
      ? { ...proposed, price: Math.round((proposed.price * (100 - c.discount)) / 100) }
      : null,
    errors,
    warnings,
    usage,
    draft: edit ? draft : undefined,
    members: db.all(
      'SELECT u.id,u.email,u.email_ok,m.role,m.joined FROM members m JOIN users u ON m.user_id=u.id WHERE m.company=?',
      c.id,
    ),
    invites: owner
      ? db.all(
          'SELECT id,email,role,expires FROM invites WHERE company=? AND used IS NULL AND revoked IS NULL AND expires>?',
          c.id,
          db.now,
        )
      : [],
    history: edit
      ? db.all('SELECT id,created,source FROM releases WHERE company=? ORDER BY id DESC', c.id)
      : [],
    prices: edit
      ? db.all(
          "SELECT created,changes FROM audit WHERE company=? AND action='catalog.edit' ORDER BY id DESC LIMIT 100",
          c.id,
        )
      : [],
    notices: db.all(
      'SELECT * FROM notices WHERE company=? AND owner_only<=? ORDER BY created DESC LIMIT 100',
      c.id,
      +owner,
    ),
    links: db.all(
      "SELECT id,kind,created,expires FROM links WHERE company=? AND revoked IS NULL AND expires>? AND (kind='preview' AND ? OR kind='project' AND ?)",
      c.id,
      db.now,
      +edit,
      +sales,
    ),
    quota: owner
      ? db.all('SELECT lead,delta,reason,created FROM quota WHERE company=? ORDER BY created DESC', c.id)
      : [],
    stages: sales
      ? db.all(
          'SELECT stage,count(*) AS total FROM leads WHERE company=? AND deleted IS NULL GROUP BY stage',
          c.id,
        )
      : undefined,
    counts: sales
      ? db.one(
          "SELECT count(*) AS total,count(*) FILTER(WHERE stage='new') AS fresh,count(*) FILTER(WHERE next_at<? AND stage NOT IN ('paid','declined')) AS late FROM leads WHERE company=? AND deleted IS NULL",
          db.now,
          c.id,
        )
      : undefined,
  }
}
