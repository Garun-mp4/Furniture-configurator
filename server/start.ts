import { createServer } from 'node:http'
import { manager } from './telegram'
const send = manager(process.env)
const server = createServer((req, res) => {
  if (req.url === '/api/project') void send(req, res)
  else {
    res.writeHead(404)
    res.end()
  }
})
server.requestTimeout = 60000
server.listen(Number(process.env.PORT || 8787), '127.0.0.1')
