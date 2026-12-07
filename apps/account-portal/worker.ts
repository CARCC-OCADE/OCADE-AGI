import { accountShell } from './shell'

const ORIGIN = 'https://ocade.in'
const PROJECT = 'https://sazhgaisyhkdbrooycdv.supabase.co'

/** Public assets and publishable configuration only; credentials go directly to Supabase. */
interface Assets { script: string; style: string; scriptPath: string; stylePath: string }
interface Environment { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string }

export function createAccountWorker(assets: Assets) {
  return {
    fetch(request: Request, env: Environment) {
      const url = new URL(request.url)

      if (url.origin !== ORIGIN) {return new Response('Not found', { status: 404 })}

      if (!['GET', 'HEAD'].includes(request.method)) {return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })}

      const headers: Record<string, string> = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
        'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ${PROJECT} wss://sazhgaisyhkdbrooycdv.supabase.co; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
        'Cache-Control': 'no-store' }

      let body

      if (url.pathname === '/account/usage') {
        headers['Content-Type'] = 'text/html; charset=utf-8'
        body = accountShell(assets.scriptPath, assets.stylePath)
      } else if (url.pathname === '/account/config') {
        if (env.SUPABASE_URL !== PROJECT || !env.SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')) {return new Response('Configuration unavailable', { status: 503 })}
        headers['Content-Type'] = 'application/json; charset=utf-8'
        body = JSON.stringify({ url: PROJECT, publishableKey: env.SUPABASE_PUBLISHABLE_KEY })
      } else if (url.pathname === assets.scriptPath || url.pathname === assets.stylePath) {
        const script = url.pathname === assets.scriptPath
        body = script ? assets.script : assets.style
        headers['Content-Type'] = script ? 'application/javascript; charset=utf-8' : 'text/css; charset=utf-8'
        headers['Cache-Control'] = 'public, max-age=31536000, immutable'
      } else {return new Response('Not found', { status: 404 })}

      return new Response(request.method === 'HEAD' ? null : body, { headers })
    }
  }
}
