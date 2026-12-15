import { config } from './config'
import { DB } from './db'
import { server } from './http'
import { certificateServer } from './domains'
import { startWorkers } from './cycle'
const cfg = config(),
  db = new DB(cfg)
const app = await server(db)
await app.listen({ host: cfg.host, port: cfg.port })
console.log('Forma · ' + cfg.mode + ' · ' + cfg.url.origin + '/business')
const certificates = certificateServer(db)
const stop = startWorkers(db)
async function shutdown() {
  certificates?.close()
  await app.close()
  await stop()
  db.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
