// One scene or several behind one face: { duration, sound, svg, frame(t), look(t), drawing(t), tones(rate), close }.
import { MakeError, open } from './frame.js'
import { said } from './said.js'

export async function film(code, options) {
  if (typeof code === 'string') return one(await open(code, options))
  const list = Array.isArray(code?.scenes) ? code.scenes.map(String) : []
  if (!list.length || list.length > 24) throw new MakeError('empty', 'A film needs 1 to 24 scenes.')
  const parts = []
  const close = () => parts.forEach(p => p.close())
  try {
    // Every scene is opened once, so a mistake in the last one shows before the first is drawn.
    for (const [i, scene] of list.entries()) try { parts.push(one(await open(scene, options))) } catch (e) { e.scene = i; throw e }
    if (parts.length === 1 && !code.sound) return parts[0]
    const missing = parts.findIndex(p => !(p.duration > 0))
    if (missing >= 0) throw Object.assign(new MakeError('scene', 'The scene does not say how long it is: window.DUR is missing.'), { scene: missing })
    const music = code.sound ? await open(String(code.sound), options) : null
    if (music) parts.push(music)
    const shows = parts.slice(0, list.length), fade = Math.max(0, Math.min(Number(code.fade) || 0, 2, ...shows.map(p => p.duration / 3)))
    let at = 0
    const starts = shows.map(p => { const s = at; at += p.duration - fade; return s }), duration = at + fade
    /** The scenes that are on at `t`, with their own time. */
    const on = t => { const hits = shows.map((p, i) => ({ p, i, t: t - starts[i] })).filter(x => x.t >= 0 && x.t < x.p.duration); return hits.length ? hits : [{ p: shows.at(-1), i: shows.length - 1, t: shows.at(-1).duration - 0.001 }] }
    const named = (i, work) => work.catch(e => { if (e.code !== 'stopped') e.scene ??= i; throw e })
    return { duration, close, svg: false, sound: Boolean(music?.sound) || shows.some(p => p.sound), starts, parts: shows,
      async frame(t) {
        const [a, b] = on(t), first = await named(a.i, a.p.frame(a.t))
        if (!b) return first
        const second = await named(b.i, b.p.frame(b.t)), c = new OffscreenCanvas(first.width, first.height), g = c.getContext('2d')
        g.drawImage(first, 0, 0)
        g.globalAlpha = Math.max(0, Math.min(1, b.t / fade))
        g.drawImage(second, 0, 0)
        first.close(); second.close()
        return c.transferToImageBitmap()
      },
      async tones(rate) {
        const out = [0, 1].map(() => new Float32Array(Math.ceil(duration * rate)))
        const mix = (channels, from, soft) => channels.forEach((c, k) => { for (let i = 0, n = Math.round(from * rate); i < c.length && n + i < out[k].length; i++) out[k][n + i] += c[i] * (soft ? Math.min(1, i / soft, (c.length - i) / soft) : 1) })
        for (const [i, p] of shows.entries()) if (p.sound) mix(await named(i, p.tones(rate)), starts[i], fade * rate)
        if (music?.sound) mix(await music.tones(rate, duration), 0, 0)
        let top = 1
        for (const c of out) for (const v of c) top = Math.max(top, Math.abs(v))
        if (top > 1) for (const c of out) for (let i = 0; i < c.length; i++) c[i] /= top // several sounds together may be too loud
        return out
      },
      async look(t, picture) { const [a] = on(t); return a.p.look(a.t, picture) },
      async drawing() { throw new MakeError('pixels', said('A film of several scenes cannot be saved as SVG.')) } }
  } catch (e) { close(); throw e }
}
const one = scene => ({ ...scene, starts: [0], parts: null })
