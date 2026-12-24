// OCADE Toolkit: OCADE's own MCP server at /mcp (streamable HTTP, no sign-in). The web app uses it as a plugin, and any
// other MCP client may too. Everything is computed here: it stores nothing and calls nothing.
const UNITS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254, nmi: 1852 },
  mass: { kg: 1, g: 0.001, mg: 1e-6, t: 1000, lb: 0.45359237, oz: 0.028349523125, tola: 0.0116638038, quintal: 100 },
  volume: { l: 1, ml: 0.001, m3: 1000, gal: 3.785411784, qt: 0.946352946, pt: 0.473176473, cup: 0.2365882365, floz: 0.0295735295625 },
  area: { m2: 1, km2: 1e6, ha: 10000, acre: 4046.8564224, ft2: 0.09290304, sqyd: 0.83612736, gunta: 101.17141056 },
  speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 1852 / 3600 },
  data: { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 },
  time: { s: 1, ms: 0.001, min: 60, h: 3600, day: 86400, week: 604800 }
}
const tidy = n => String(Number(n.toPrecision(12)))

// A small expression reader: never eval, so a prompt cannot run code here.
function calculate(source) {
  const text = source.replace(/[,_₹$\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\*\*/g, '^')
  if (text.length > 500) throw new Error('The expression is too long.')
  const functions = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, ln: Math.log, log: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan }
  let at = 0
  const eat = c => text[at] === c && ++at
  const bad = () => new Error(at < text.length ? `Unexpected "${text[at]}".` : 'The expression is incomplete.')
  function atom() {
    if (eat('(')) {
      const v = sum()
      if (!eat(')')) throw bad()
      return v
    }
    const number = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(text.slice(at))
    if (number) {
      at += number[0].length
      return Number(number[0])
    }
    const word = /^[a-z]+/i.exec(text.slice(at))?.[0].toLowerCase()
    if (word === 'pi' || word === 'e') {
      at += word.length
      return word === 'pi' ? Math.PI : Math.E
    }
    if (word && Object.hasOwn(functions, word) && text[at + word.length] === '(') {
      at += word.length + 1
      const v = sum()
      if (!eat(')')) throw bad()
      return functions[word](v)
    }
    throw bad()
  }
  function percent() {
    let v = atom()
    while (eat('%')) v /= 100
    return v
  }
  function power() {
    const v = percent()
    return eat('^') ? v ** unary() : v
  }
  function unary() {
    return eat('-') ? -unary() : eat('+') ? unary() : power()
  }
  function product() {
    let v = unary()
    for (;;)
      if (eat('*')) v *= unary()
      else if (eat('/')) v /= unary()
      else return v
  }
  function sum() {
    let v = product()
    for (;;)
      if (eat('+')) v += product()
      else if (eat('-')) v -= product()
      else return v
  }
  const value = sum()
  if (at < text.length) throw bad()
  if (!Number.isFinite(value)) throw new Error('That has no finite result.')
  return value
}
function convert(value, from, to) {
  const clean = u => u.trim().toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/°/g, '')
  const a = clean(from), b = clean(to)
  const kelvin = { c: v => v + 273.15, f: v => (v - 32) / 1.8 + 273.15, k: v => v }
  if (kelvin[a] && kelvin[b]) {
    const k = kelvin[a](value)
    return { c: k - 273.15, f: (k - 273.15) * 1.8 + 32, k }[b]
  }
  for (const table of Object.values(UNITS)) if (Object.hasOwn(table, a) && Object.hasOwn(table, b)) return (value * table[a]) / table[b]
  throw new Error(`Cannot convert ${from} to ${to}. Units: ${Object.values(UNITS).flatMap(Object.keys).join(', ')}, c, f, k.`)
}
const day = text => {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text)
  const t = m && Date.UTC(+m[1], +m[2] - 1, +m[3])
  if (!m || new Date(t).toISOString().slice(0, 10) !== text) throw new Error('Write dates as YYYY-MM-DD.')
  return t
}

const read = { readOnlyHint: true, openWorldHint: false }
const text = description => ({ type: 'string', description })
const TOOLKIT = {
  calculate: { title: 'Calculate', description: 'Exact arithmetic: + - * / ^ %, brackets, sqrt, abs, round, floor, ceil, ln, log, sin, cos, tan, pi, e. "18%" means 0.18.',
    props: { expression: text('For example 24999*18%') }, run: a => tidy(calculate(String(a.expression))) },
  convert: { title: 'Convert units', description: 'Converts length, mass, volume, area, speed, data, time and temperature units, Indian ones included (tola, quintal, gunta).',
    props: { value: { type: 'number' }, from: text('Unit, for example km'), to: text('Unit, for example mi') }, run: a => `${tidy(convert(Number(a.value), String(a.from), String(a.to)))} ${a.to}` },
  world_time: { title: 'World time', description: 'The time now in an IANA time zone.', props: { zone: text('For example Asia/Tokyo') },
    run: a => {
      try {
        return new Intl.DateTimeFormat('en-GB', { timeZone: String(a.zone), dateStyle: 'full', timeStyle: 'long' }).format(new Date())
      } catch {
        throw new Error('Unknown time zone. Use a name such as Asia/Kolkata.')
      }
    } },
  date_math: { title: 'Date maths', description: 'Days between two dates, or a date plus a number of days. Dates are YYYY-MM-DD.',
    props: { from: text('Start date'), to: text('End date; leave out when adding days'), add_days: { type: 'integer' } }, required: ['from'],
    run: a => {
      const start = day(String(a.from))
      const named = t => new Date(t).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      if (a.to) return `${(day(String(a.to)) - start) / 864e5} days, from ${named(start)} to ${named(day(String(a.to)))}`
      const days = Math.trunc(Number(a.add_days ?? 0))
      if (!(Math.abs(days) <= 1e6)) throw new Error('add_days must be a number up to one million.')
      return `${new Date(start + days * 864e5).toISOString().slice(0, 10)}, ${named(start + days * 864e5)}`
    } },
  make_id: { title: 'Make an ID', description: 'Random IDs from a secure source: a UUID, or a token of 8 to 64 letters and digits.',
    props: { kind: { type: 'string', enum: ['uuid', 'token'] }, length: { type: 'integer', minimum: 8, maximum: 64 } }, required: [],
    run: a => {
      if (a.kind !== 'token') return crypto.randomUUID()
      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
      const out = []
      const length = Math.min(64, Math.max(8, Math.trunc(Number(a.length)) || 24))
      while (out.length < length) for (const byte of crypto.getRandomValues(new Uint8Array(64))) if (byte < 228 && out.length < length) out.push(letters[byte % 57])
      return out.join('')
    } }
}
function toolkitAnswer(message) {
  const { method, params } = message
  if (method === 'initialize')
    return { protocolVersion: ['2025-03-26', '2025-06-18'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ocade-toolkit', title: 'OCADE Toolkit', version: '1.0.0' } }
  if (method === 'ping') return {}
  if (method === 'tools/list')
    return { tools: Object.entries(TOOLKIT).map(([name, t]) => ({ name, title: t.title, description: t.description, annotations: read, inputSchema: { type: 'object', properties: t.props, required: t.required ?? Object.keys(t.props) } })) }
  if (method === 'tools/call') {
    const say = (body, isError) => ({ content: [{ type: 'text', text: body }], ...(isError ? { isError } : {}) })
    if (!Object.hasOwn(TOOLKIT, params?.name ?? '')) return say('Unknown tool.', true)
    try {
      return say(TOOLKIT[params.name].run(params.arguments ?? {}))
    } catch (error) {
      return say(error.message, true)
    }
  }
}
export async function toolkit(request) {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, mcp-protocol-version, mcp-session-id', 'access-control-allow-methods': 'POST', 'cache-control': 'no-store' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, allow: 'POST' } })
  const fail = (code, message, id = null, status = 400) => Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { status, headers })
  const body = await request.text()
  if (body.length > 20000) return fail(-32600, 'Too large', null, 413)
  let message
  try {
    message = JSON.parse(body)
  } catch {
    return fail(-32700, 'Parse error')
  }
  if (!message || typeof message.method !== 'string') return fail(-32600, 'Invalid request')
  if (message.id === undefined) return new Response(null, { status: 202, headers })
  const result = toolkitAnswer(message)
  return result ? Response.json({ jsonrpc: '2.0', id: message.id, result }, { headers }) : fail(-32601, 'Method not found', message.id, 200)
}
