import { config } from './config'
import { DB } from './db'
import { cycle } from './cycle'
const db = new DB(config())
try {
  await cycle(db)
} finally {
  db.close()
}
