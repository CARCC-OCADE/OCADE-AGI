import { createServer } from 'node:http'
import worker from '../dist/worker.mjs'

createServer(async (req, res) => {
  const response = await worker.fetch(new Request('http://127.0.0.1:4173' + req.url, { method: req.method }), { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local-test' })
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
}).listen(4173, '127.0.0.1')
