import metadata from '../../website/static/oauth/client-metadata.json' with { type: 'json' }

const endpoint = new URL(metadata.client_id)
const document = JSON.stringify(metadata)

export default {
  fetch(request) {
    const url = new URL(request.url)
    if (url.origin !== endpoint.origin || url.pathname !== endpoint.pathname) {
      return new Response('Not found', { status: 404 })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
    }
    return new Response(request.method === 'HEAD' ? null : document, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  }
}
