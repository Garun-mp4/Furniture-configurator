import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { URI } from 'otpauth'

// Run with the runtime dependency set too. No factory, keys or provider settings are taken from the host.
const listener = createServer()
listener.listen(0, '127.0.0.1')
await once(listener, 'listening')
const { port } = listener.address()
await new Promise((resolve) => listener.close(resolve))
const url = 'http://127.0.0.1:' + port
mkdirSync('artifacts', { recursive: true })
const parent = realpathSync('artifacts')
const root = mkdtempSync(join(parent, 'launch-'))
const dir = join(root, 'origin')
const copy = join(root, 'copy')
const random = () => randomBytes(32).toString('base64url')
const env = {
  ...process.env,
  NODE_ENV: 'test',
  FORMA_ENV: 'test',
  FORMA_DATA: dir,
  FORMA_URL: url,
  PORT: String(port),
  FORMA_CERT_PORT: '',
  FORMA_KEY: random(),
  FORMA_BACKUP_DIR: '',
  FORMA_BACKUP_KEY: random(),
  FORMA_BACKUP_HOURS: '6',
  FORMA_BACKUP_DAYS: '14',
  FORMA_RECORD_YEARS: '6',
  FORMA_CNAME: '',
  SMS_DAILY_CAP: '500',
  YOOKASSA_MODE: 'local',
  FORMA_OWNER_EMAIL: 'test-admin@example.test',
  FORMA_OWNER_PASSWORD: random(),
  BANK_DETAILS: '',
}
const args = ['--import', 'tsx']
function cli(cmd, status = 0, extra = {}) {
  const res = spawnSync(process.execPath, [...args, 'server/cli.ts', ...cmd], {
    env: { ...env, ...extra },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  })
  const action = cmd[0]
  assert.equal(res.status, status, action + ' / ' + (res.error?.message || 'unexpected exit'))
  if (action !== 'owner' && action !== 'recover') {
    for (const secret of [env.FORMA_OWNER_PASSWORD, env.FORMA_KEY, env.FORMA_BACKUP_KEY, 'otpauth://'])
      assert(!res.stdout.includes(secret) && !res.stderr.includes(secret), 'private setting in output')
  }
  return res.stdout
}
async function live(auth) {
  const child = spawn(process.execPath, [...args, 'server/start.ts'], {
    env,
    stdio: 'ignore',
    windowsHide: true,
  })
  const done = once(child, 'exit')
  try {
    let ready = false
    for (let i = 0; i < 120 && !ready; i++) {
      assert.equal(child.exitCode, null, 'server start')
      await delay(125)
      ready = await fetch(url + '/api/health', { signal: AbortSignal.timeout(1000) })
        .then((r) => r.json())
        .then((r) => r.ok)
        .catch(() => false)
    }
    assert(ready, 'health check')
    for (const path of [
      '/',
      '/business',
      '/app',
      '/control',
      '/configurator/?model=desk',
      '/data',
      '/widget.js',
      '/artist.txt',
      '/forma-table.glb',
    ]) {
      const response = await fetch(url + path)
      assert.equal(response.status, 200, path)
      assert((await response.arrayBuffer()).byteLength > 20)
    }
    for (const path of ['/.env', '/server/start.ts', '/forma.sqlite', '/api/control']) {
      const response = await fetch(url + path)
      assert([401, 403, 404].includes(response.status), path)
    }
    const login = await fetch(url + '/api/control/login', {
      method: 'POST',
      headers: { 'x-forma': '1', 'content-type': 'application/json', origin: url },
      body: JSON.stringify({
        email: env.FORMA_OWNER_EMAIL,
        password: env.FORMA_OWNER_PASSWORD,
        code: auth.generate(),
      }),
    })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie').split(';')[0]
    assert.equal((await fetch(url + '/api/control', { headers: { cookie } })).status, 200)
    assert.equal((await fetch(url + '/api/team', { headers: { cookie } })).status, 401)
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM')
    await done
  }
}
try {
  cli(['migrate'])
  cli(['migrate'])
  cli(['doctor'], 2)
  const owner = cli(['owner'])
  const auth = URI.parse(owner.match(/otpauth:\/\/[^\s]+/)[0])
  cli(['owner'], 1)
  cli(['doctor'])
  await live(auth)
  console.log('PASS migration, doctor, protected owner, real HTTP start, TOTP and session isolation')
  const recovered = cli(['recover'], 0, { FORMA_RECOVERY: owner.trim().split(/\s+/).at(-1) })
  await live(URI.parse(recovered.match(/otpauth:\/\/[^\s]+/)[0]))
  cli(['backup'])
  cli(['redactions'])
  const vault = join(dir, 'backups')
  const file = join(
    vault,
    readdirSync(vault).find((file) => file.endsWith('.forma-vault')),
  )
  cli(['restore', file, dir], 1)
  cli(['restore', file, copy])
  const restored = { FORMA_DATA: copy }
  cli(['migrate'], 1, restored)
  const summary = cli(['inspect-copy'], 0, restored)
  const marker = summary.match(/marker:\s*'([a-f0-9]+)'/)[1]
  cli(['activate-copy', marker], 0, { ...restored, FORMA_RECOVERY_REVIEWED: 'yes' })
  cli(['doctor'], 2, restored)
  cli(['owner'], 0, restored)
  cli(['doctor'], 0, restored)
  cli(['doctor'])
  console.log(
    'PASS restart, access recovery, encrypted backup, isolated restore and explicit activation',
  )
} finally {
  if (dirname(realpathSync(root)) === parent && root === realpathSync(root))
    rmSync(root, { recursive: true, maxRetries: 10, retryDelay: 200 })
}
