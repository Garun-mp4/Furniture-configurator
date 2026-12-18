import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, realpathSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { DB } from '../server/db'
import { config, token } from '../server/config'
import { server } from '../server/http'
import { provision } from '../server/identity'
import { makeBackup, exportJournal } from '../server/archive'

// Isolated TLS termination, only for this process and its monitor subprocess.
const parent = realpathSync(tmpdir())
const root = mkdtempSync(join(parent, 'forma-monitor-'))
try {
  const openssl =
    process.env.OPENSSL ||
    (process.platform === 'win32' && existsSync('C:/Program Files/Git/usr/bin/openssl.exe')
      ? 'C:/Program Files/Git/usr/bin/openssl.exe'
      : 'openssl')
  const key = join(root, 'local.pem'),
    cert = join(root, 'test.crt')
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { windowsHide: true, stdio: 'ignore' },
  )
  const tls = createServer({ key: readFileSync(key), cert: readFileSync(cert) })
  tls.listen(0, '127.0.0.1')
  await once(tls, 'listening')
  const address = tls.address()
  assert(address && typeof address !== 'string')
  const env: NodeJS.ProcessEnv = {
    SystemRoot: process.env.SystemRoot,
    Path: process.env.Path,
    TEMP: root,
    TMP: root,
    HOME: root,
    NODE_EXTRA_CA_CERTS: cert,
    NODE_ENV: 'test',
    FORMA_ENV: 'test',
    FORMA_DATA: join(root, 'data'),
    FORMA_BACKUP_DIR: join(root, 'backup'),
    FORMA_KEY: token(),
    FORMA_BACKUP_KEY: token(),
    FORMA_URL: 'https://127.0.0.1:' + address.port,
    YOOKASSA_MODE: 'disabled',
    FORMA_CERT_PORT: '',
    FORMA_CNAME: '',
    BANK_DETAILS: '',
  }
  const db = new DB(config(env))
  const app = await server(db)
  let health = true
  tls.on('request', async (req, res) => {
    assert.equal(req.url, '/api/health')
    const result = await app.inject({ url: req.url, headers: { host: req.headers.host } })
    res
      .writeHead(health ? result.statusCode : 503, { 'content-type': 'application/json' })
      .end(result.body)
  })
  const monitor = async () => {
    const processUnderTest = spawn(process.execPath, ['ops/monitor.mjs'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    })
    let log = ''
    for (const stream of [processUnderTest.stdout, processUnderTest.stderr])
      stream.on('data', (chunk) => {
        log += chunk
      })
    const [code] = await once(processUnderTest, 'exit')
    for (const secret of [env.FORMA_KEY, env.FORMA_BACKUP_KEY]) assert(!log.includes(secret!))
    return { code, log }
  }
  try {
    assert.match((await monitor()).log, /Node diagnostics failed/)
    await provision(db, 'stand@example.test', token())
    await makeBackup(db)
    await exportJournal(db)
    const success = await monitor()
    assert.equal(success.code, 0, success.log)
    assert.match(success.log, /Forma OK/)
    health = false
    const down = await monitor()
    assert.notEqual(down.code, 0)
    assert.match(down.log, /HTTPS health check failed/)
    console.log('PASS isolated HTTPS, doctor refusal, fresh encrypted backup and 503 alert')
  } finally {
    tls.closeAllConnections()
    tls.close()
    await app.close()
    db.close()
  }
} finally {
  assert.equal(dirname(realpathSync(root)), parent)
  rmSync(root, { recursive: true, maxRetries: 5, retryDelay: 120 })
}
