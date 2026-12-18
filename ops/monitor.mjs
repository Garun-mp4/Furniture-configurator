// Run from the node's private scheduler. Only return a status, never event payloads.
import { spawnSync } from 'node:child_process'
const origin = new URL(process.env.FORMA_URL)
if (
  origin.protocol !== 'https:' ||
  !process.env.FORMA_DATA ||
  !process.env.FORMA_BACKUP_DIR ||
  !process.env.FORMA_KEY ||
  !process.env.FORMA_BACKUP_KEY
)
  throw Error('Missing node configuration')
const response = await fetch(new URL('/api/health', origin), {
  redirect: 'error',
  signal: AbortSignal.timeout(6000),
})
if (!response.ok || !(await response.json()).ok) throw Error('HTTPS health check failed')
const report = spawnSync(process.execPath, ['--import', 'tsx', 'server/cli.ts', 'doctor'], {
  timeout: 30000,
  stdio: 'ignore',
  windowsHide: true,
})
if (report.status !== 0) throw Error('Node diagnostics failed')
console.log('Forma OK')
