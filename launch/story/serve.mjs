import { createServer } from 'node:http'
import { brotliCompressSync, constants } from 'node:zlib'
import worker from '../dist/worker.mjs'
const PORT = Number(process.env.PORT || 4173)

// Local stand-in for the Cloudflare edge: text answers are Brotli-compressed as they are in production,
// so local Lighthouse runs measure what visitors download.
createServer(async (req, res) => {
  const response = await worker.fetch(new Request(`http://127.0.0.1:${PORT}` + req.url, { method: req.method }), { SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local-test' })
  const headers = Object.fromEntries(response.headers)
  let body = Buffer.from(await response.arrayBuffer())
  if (/^(text\/|application\/(javascript|json|xml|manifest))|image\/svg/.test(headers['content-type'] || '') && /\bbr\b/.test(req.headers['accept-encoding'] || '') && body.length > 1024) {
    body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
    headers['content-encoding'] = 'br'
    delete headers['content-length']
  }
  res.writeHead(response.status, headers)
  res.end(body)
}).listen(PORT, '127.0.0.1')
