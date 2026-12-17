// Image Studio AI: the model works like a person at the editor. It answers with a tool script (JSON steps using
// the studio's own tools: layers, gradients, shapes, brush strokes, type, selections, adjustments, filters,
// styles) and the studio carries the steps out one by one while the person watches, so every result is made of
// ordinary layers they can keep editing. A "photo" step asks the image model for a photographic layer when one is
// available; when it is not, the step is skipped and the rest of the picture is still drawn.
import { ADJUST, FILTER } from './studio-pixels.js'
import { BLENDS, selectShape, newDoc, loadImage } from './studio-doc.js'
import * as ops from './studio-ops.js'

const STEP_DOCS = `Steps (coordinates in pixels from the top-left; colours "#rrggbb"):
{"tool":"layer","name":"Sky"}  - a new empty layer; the steps after it draw on it
{"tool":"fill","color":FILL}  - fills the layer (or the selection)
{"tool":"gradient","type":"linear|radial","x1":0,"y1":0,"x2":0,"y2":1080,"from":"#rrggbb","to":"#rrggbb","opacity":1}
{"tool":"shape","type":"rect|ellipse|polygon|line|star","x":0,"y":0,"w":100,"h":100,"points":[[x,y],...],"x2":0,"y2":0,"fill":FILL,"stroke":"#rrggbb","strokeWidth":4,"radius":0,"rotate":0,"opacity":1}
{"tool":"brush","points":[[x,y],...],"size":20,"color":"#rrggbb","hardness":0.8,"opacity":1}  - a painted stroke through the points
{"tool":"eraser","points":[[x,y],...],"size":40}
{"tool":"text","text":"…","x":0,"y":0,"size":64,"weight":700,"font":"system-ui","color":"#rrggbb","align":"left|center|right"}
{"tool":"select","shape":"rect|ellipse","x":0,"y":0,"w":100,"h":100}  then {"tool":"deselect"}
{"tool":"adjust","name":"${Object.keys(ADJUST).join('|')}","params":{…}}
{"tool":"filter","name":"${Object.keys(FILTER).join('|')}","params":{…}}
{"tool":"style","shadow":{"on":true,"color":"#000000","blur":20,"x":8,"y":8,"opacity":0.5},"glow":{"on":true,"color":"#ffffff","blur":30},"stroke":{"on":true,"color":"#000000","width":4}}
{"tool":"adjustmentLayer","name":"hueSaturation","params":{…}}  - a non-destructive adjustment above the current layer
{"tool":"group","name":"Background elements"}  - puts the current layer into a new group
{"tool":"blend","mode":"${BLENDS.map(b => b[0]).join('|')}","opacity":1}
{"tool":"photo","prompt":"a photographic description"}  - a photo-realistic picture as its own layer, when realism matters
FILL is a colour or {"from":"#rrggbb","to":"#rrggbb","angle":0-360} or {"from":…,"to":…,"type":"radial"}.
Adjustment params: brightnessContrast {brightness,contrast}; levels {inBlack,inWhite,gamma}; curves {points:[[in,out],…]};
hueSaturation {hue,saturation,lightness}; colorBalance {cyanRed,magentaGreen,yellowBlue,tones}; vibrance {vibrance}; exposure {exposure};
sepia {amount}; threshold {level}; posterize {levels}. Filter params: gaussianBlur {radius}; motionBlur {angle,distance};
sharpen {amount,radius}; noise {amount,mono}; pixelate {size}; vignette {amount,size}.`

export const CREATE_BRIEF = `You are a digital artist working in a Photoshop-like editor. Build the requested picture step by step with the editor's tools, like a skilled person would: background first, then the main subject in several layers (shapes for forms, brush strokes for detail, gradients for light and shade), then type, then finishing adjustments. Reply with JSON only:
{"width":1080,"height":1080,"steps":[STEP,…]}
Use 15 to 80 steps, a clear focal point, depth (shadows, highlights), a harmonious palette and readable contrast. Text must be real words.
${STEP_DOCS}`

export const EDIT_BRIEF = `You are a digital artist editing a picture in a Photoshop-like editor. The current picture is attached; its layers are listed. Make the requested change with the editor's tools, changing as little as needed. Reply with JSON only: {"steps":[STEP,…]}
Extra step: {"tool":"use","layer":"Layer name"} makes an existing layer the one the next steps change.
${STEP_DOCS}`

/** The first JSON object in a model answer as a script { width?, height?, steps }, or null. */
export function script(text) {
  const s = String(text || '')
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const d = JSON.parse(s.slice(start, end + 1))
    const steps = Array.isArray(d.steps) ? d.steps : Array.isArray(d.layers) ? legacy(d) : null
    if (!steps) return null
    const out = { steps: steps.filter(x => x && typeof x.tool === 'string').slice(0, 150) }
    if (d.width) out.width = Math.min(4000, Math.max(64, +d.width || 1080))
    if (d.height) out.height = Math.min(4000, Math.max(64, +d.height || 1080))
    return out
  } catch {
    return null
  }
}
/** The previous Image Studio's layer designs ({ background, layers: [rect|ellipse|text|line|polygon] }) as steps. */
export function legacy(d) {
  const steps = [{ tool: 'fill', color: d.background || '#ffffff' }]
  for (const l of d.layers || []) {
    if (!['rect', 'ellipse', 'text', 'line', 'polygon'].includes(l?.type)) continue
    if (l.type === 'text') { steps.push({ tool: 'text', ...l, color: typeof l.fill === 'string' ? l.fill : l.fill?.from }); continue }
    steps.push({ tool: 'layer', name: l.name || l.type }, { tool: 'shape', ...l, strokeWidth: l.width })
  }
  return steps
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const pts = list => (Array.isArray(list) ? list.slice(0, 600).filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map(([x, y]) => [+x, +y]) : [])

/** Where a step happens, for the agent cursor. */
function spot(st) {
  if (Array.isArray(st.points) && st.points[0]) return st.points[0]
  if (isFinite(st.x1)) return [st.x1, st.y1]
  if (isFinite(st.x)) return [+st.x + (+st.w || 0) / 2, +st.y + (+st.h || 0) / 2]
  return null
}

/** Carries out one step. Returns a short label, or '' when the step was skipped. */
export async function step(S, st, api) {
  const l = ops.active(S)
  switch (st.tool) {
    case 'layer': ops.addLayer(S, { name: String(st.name || 'Layer').slice(0, 60) }); return 'New layer ' + (st.name || '')
    case 'use': {
      const i = S.doc.layers.findIndex(x => x.name === st.layer)
      if (i < 0) return ''
      S.doc.active = i
      return 'Use ' + st.layer
    }
    case 'fill': return ops.fill(S, st.color ?? S.fg) ? 'Fill' : ''
    case 'gradient': return ops.gradient(S, { x1: +st.x1 || 0, y1: +st.y1 || 0, x2: +st.x2 || 0, y2: +st.y2 || S.doc.height, from: st.from || S.fg, to: st.to || S.bg, type: st.type, opacity: st.opacity ?? 1 }) ? 'Gradient' : ''
    case 'shape': return ops.shape(S, { ...st, points: st.type === 'polygon' ? pts(st.points) : st.points }) ? 'Shape ' + (st.type || 'rect') : ''
    case 'brush':
    case 'eraser': {
      const p = pts(st.points)
      if (!p.length) return ''
      const s = ops.stroke(S, { mode: st.tool, size: Math.max(1, Math.min(500, +st.size || 20)), hardness: st.hardness ?? 0.8, color: st.color || S.fg, opacity: st.opacity ?? 1 }, p[0])
      if (!s) return ''
      for (const q of p.slice(1)) { s.to(q); S.cursor?.(q) }
      s.end()
      return st.tool === 'brush' ? 'Brush stroke' : 'Erase'
    }
    case 'text':
      ops.text(S, st, st.name)
      return 'Type “' + String(st.text || '').slice(0, 24) + '”'
    case 'select': {
      const p = new Path2D()
      st.shape === 'ellipse' ? p.ellipse(+st.x + st.w / 2, +st.y + st.h / 2, Math.abs(st.w / 2), Math.abs(st.h / 2), 0, 0, Math.PI * 2) : p.rect(+st.x, +st.y, +st.w, +st.h)
      selectShape(S.doc, p, st.mode || 'new')
      return 'Select'
    }
    case 'adjustmentLayer':
      if (!ADJUST[st.name]) return ''
      ops.addLayer(S, { kind: 'adjust', name: String(st.label || st.name), adjust: { name: st.name, params: st.params || {} }, group: l?.group ?? null })
      return 'Adjustment layer ' + st.name
    case 'group': {
      if (!l) return ''
      const header = ops.addLayer(S, { kind: 'group', name: String(st.name || 'Group').slice(0, 60), group: l.group ?? null })
      l.group = header.id
      return 'Group ' + header.name
    }
    case 'deselect': S.doc.selection = null; return 'Deselect'
    case 'adjust': return ADJUST[st.name] && ops.apply(S, 'adjust', st.name, st.params || {}) ? 'Adjust ' + st.name : ''
    case 'filter': return FILTER[st.name] && ops.apply(S, 'filter', st.name, st.params || {}) ? 'Filter ' + st.name : ''
    case 'style': if (!l) return ''; l.style = { ...l.style, ...Object.fromEntries(['shadow', 'glow', 'stroke'].filter(k => st[k]).map(k => [k, { on: true, ...st[k] }])) }; l.v++; return 'Layer style'
    case 'blend':
      if (!l) return ''
      if (BLENDS.some(([b]) => b === st.mode)) l.blend = st.mode
      if (st.opacity != null) l.opacity = Math.max(0, Math.min(1, +st.opacity))
      return 'Blend'
    case 'photo': {
      try {
        const { image } = await api('image', { prompt: String(st.prompt || '').slice(0, 2000), width: S.doc.width, height: S.doc.height })
        if (!image) return ''
        ops.place(S, await loadImage(image), 'Photo: ' + String(st.prompt || '').slice(0, 30), { cover: true })
        return 'Photo layer'
      } catch {
        S.status?.('Photo generation is not available right now; drawing the rest with the tools.')
        return ''
      }
    }
    default: return ''
  }
}

/** Runs a script visibly: one step at a time with the agent cursor, then one history entry for the whole run. */
export async function run(S, sc, { api, label = 'AI', fresh = false, delay = 60, signal } = {}) {
  if (fresh) {
    const doc = newDoc(sc.width || S.doc.width, sc.height || S.doc.height, '#ffffff')
    Object.assign(S.doc, doc)
    S.fit?.()
  }
  let done = 0
  for (const [i, st] of sc.steps.entries()) {
    if (signal?.aborted) break
    const at = spot(st)
    if (at) S.cursor?.(at)
    let what = ''
    try { what = await step(S, st, api) } catch { what = '' }
    if (what) done++
    S.status?.(`Step ${i + 1} of ${sc.steps.length}: ${what || 'skipped'}`)
    S.refresh?.()
    if (delay) await sleep(delay)
  }
  S.cursor?.(null)
  S.commit(label)
  return done
}
