import { AdditiveBlending, CanvasTexture, DataTexture, LinearFilter, Mesh, NearestFilter, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType } from 'three'

// OCADE written in characters: a word built from blocks, a wireframe solid turning around it and source code that
// types itself into the space the two leave free. It fills its own scene after the hero and returns, dimmer, in
// the gap between two chapters, moving with the page. The script fills one small grid of characters a few times a second; the
// shader draws every glyph from an atlas in a single pass and gives the word its depth, so the cost does not grow with the number of characters.
const SOURCE = `type ToolId=u16; type FeatureId=u32; type W=f32;
struct Obs{tool:ToolId,reward:f32,lat:u32,tok:u16}
struct Belief{prior:W,conf:W,last:u64,uses:u32}

#[inline] fn sig(x:f32)->f32{1.0/(1.0+(-x).exp())}
#[inline] fn clamp8(x:f32)->f32{x.clamp(-8.0,8.0)}

fn score(theta:&[W],b:&[Belief],o:&Obs)->f32{
  let sparse=o.feat.iter().fold(0.0,|a,id|a+theta[*id]);
  let belief=b[o.tool].prior*b[o.tool].conf.max(0.15);
  sparse+belief-(o.lat as f32*0.00072)
}

fn update(theta:&mut[W],b:&mut[Belief],o:&Obs,eta:f32){
  let p=sig(score(theta,b,o));
  let e=(o.reward-p).clamp(-1.0,1.0);
  let step=eta*e/(o.feat.len().max(1)as f32).sqrt();
  for id in o.feat{
    let w=&mut theta[*id];
    *w=clamp8(*w+step-0.0003*w.signum());
  }
  let slot=&mut b[o.tool];
  slot.prior=slot.prior*0.86+e*0.06;
  slot.conf=(slot.conf*0.93+e.abs()*0.07).min(1.0);
  slot.uses=slot.uses.saturating_add(1);
}

fn discover(goal:&Goal)->Evidence{
  let context=understand(goal);
  for idea in explore(&context){
    let trial=test(idea);
    if verify(&trial){ learn(&trial); return trial.evidence; }
  }
  revise(context)
}
`
const LINES = SOURCE.split('\n').map(text => {
  const pink = new Uint8Array(text.length)
  for (const m of text.matchAll(/\b(?:type|struct|fn|let|mut|for|in|if|return|as)\b|\d+(?:\.\d+)?/g)) pink.fill(1, m.index, m.index + m[0].length)
  return [text, pink]
})
const WORDS = { signal: 'OCADE', problem: 'WORK', response: 'INVENT', research: 'LEARN', roadmap: 'VISION', market: 'MARKET', now: 'NOW', universe: 'CREATE', mind: 'MIND', work: 'MAKE', city: 'CITY', income: 'VALUE', agi: 'AGI', asi: 'ASI', agsi: 'AGSI', answers: 'ASK', milestones: 'NEXT', safety: 'SAFE', team: 'TEAM', studio: 'INDIA' }
// 5 × 7 letters, one number per row.
const FONT = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 14], I: [31, 4, 4, 4, 4, 4, 31],
  K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 27, 17], X: [17, 17, 10, 4, 10, 17, 17], Y: [17, 17, 10, 4, 4, 4, 4]
}
const BLOCK = 96
const RAMP = [...' .:;=+A'].map(c => c.charCodeAt(0) - 32).concat([BLOCK, BLOCK + 1, BLOCK + 2, BLOCK + 3])
const box = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
const boxEdges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
const gem = [[0, -1.5, 0], [0, 1.5, 0], [1.35, 0, 0], [-1.35, 0, 0], [0, 0, 1.35], [0, 0, -1.35]]
const gemEdges = [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 4], [4, 3], [3, 5], [5, 2]]
const hash = n => {
  const v = Math.sin(n * 127.1) * 43758.5453
  return v - Math.floor(v)
}
const clamp = v => (v < 0 ? 0 : v > 1 ? 1 : v)

function atlas() {
  const w = 18,
    h = 30
  const canvas = document.createElement('canvas')
  canvas.width = w * 16
  canvas.height = h * 8
  const g = canvas.getContext('2d')
  g.fillStyle = '#fff'
  g.font = '500 20px ui-monospace, Menlo, Consolas, "Liberation Mono", monospace'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (let i = 1; i < 95; i++) g.fillText(String.fromCharCode(i + 32), ((i % 16) + 0.5) * w, (Math.floor(i / 16) + 0.53) * h)
  // Shades as an even screen of dots rather than font glyphs, so neighbouring cells join without seams.
  for (let k = 0; k < 4; k++)
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2)
        if (((x / 2 + (y / 2) * 2) % 4) <= k) g.fillRect(k * w + x, 6 * h + y, 2, 2)
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  texture.generateMipmaps = false
  texture.minFilter = texture.magFilter = LinearFilter
  return texture
}

export function createSignal({ mobile, uniforms }) {
  const cellW = mobile ? 5.5 : 9,
    cellH = mobile ? 9 : 15
  let cols = 0,
    rows = 0,
    cells,
    lum,
    solid,
    noise,
    map = null,
    drawn = -1,
    shown = 0,
    word = 'OCADE'
  const turn = { x: 0, y: 0 }
  const own = {
    grid: { value: [1, 1] },
    map: { value: null },
    glyphs: { value: atlas() },
    power: { value: 0 },
    view: { value: [1, 1] },
    warm: { value: 1 },
    lean: { value: [0, 0] },
    box: { value: [0, 0, 0, 0] }
  }
  const scene = new Scene()
  const mesh = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      defines: { DEPTH: mobile ? 4 : 7 },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...own, time: uniforms.time, tint: uniforms.tint, ptr: uniforms.ptr, burst: uniforms.burst, burstAge: uniforms.burstAge },
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D map,glyphs;uniform vec2 grid,view,ptr,burst,lean;uniform float power,time,burstAge,warm;uniform vec3 tint;uniform vec4 box;varying vec2 v;
vec4 at(vec2 cell){return texture2D(map,(cell+.5)/grid);}
void main(){
 vec2 g=vec2(v.x,1.-v.y)*grid;vec2 cell=floor(g);vec4 d=at(cell);
 // Most of the screen is empty: nothing written here, and no letter near enough to show its side.
 bool inside=cell.x>=box.x&&cell.y>=box.y&&cell.x<=box.z&&cell.y<=box.w;
 if(d.g<.004&&!inside)discard;
 float i=floor(d.r*255.+.5);
 float ink=texture2D(glyphs,(vec2(mod(i,16.),floor(i/16.))+clamp(g-cell,.03,.97))/vec2(16.,8.)).r*d.g;
 vec3 paper=mix(mix(tint,vec3(1.),.35),vec3(1.,.93,.84),warm);
 vec3 face=mix(paper,vec3(1.,.5,.62),d.b);
 // Light travels over the front of the word.
 float sweep=exp(-pow((v.x+(v.y-.5)*.35-fract(time*.09)*1.8+.4)*7.,2.));
 vec3 c=face*ink*(1.+sweep*.55*step(.5,d.a));
 // Solid blocks have sides: the way back through the word, seen at the angle the plane is turned to.
 // Only cells near a letter can see one behind them; the rest of the screen skips the search.
 if(d.a<.5&&inside){
  for(int k=1;k<=DEPTH;k++){
   float f=float(k)/float(DEPTH);
   vec4 b=at(floor(g-lean*f));
   if(b.a>.5){c+=face*b.g*(.5-.36*f)*(.75+.25*step(.5,fract(g.y*2.)));break;}
  }
 }
 vec2 w=(v-.5)*view;float near=exp(-dot(w-ptr,w-ptr)*1.6);
 float ring=length(w-burst)-burstAge*6.;float wave=exp(-ring*ring*3.)*max(0.,1.-burstAge);
 vec2 edge=smoothstep(vec2(0.),vec2(.05),v)*smoothstep(vec2(0.),vec2(.05),1.-v);
 gl_FragColor=vec4(c*power*edge.x*edge.y*(.88+.12*sin(time*1.1+cell.y*.35))*(1.+near*.7+wave*1.5),1.);}`
    })
  )
  mesh.frustumCulled = false
  scene.add(mesh)

  function measure(view) {
    own.view.value = [view.w, view.h]
    mesh.scale.set(view.w * 1.04, view.h * 1.04, 1)
    const c = Math.ceil(innerWidth / cellW),
      r = Math.ceil(innerHeight / cellH)
    if (c === cols && r === rows) return
    cols = c
    rows = r
    cells = new Uint8Array(cols * rows * 4)
    lum = new Float32Array(cols * rows)
    solid = new Uint8Array(cols * rows)
    noise = Float32Array.from(lum, (_, i) => hash(i + 1))
    map?.dispose()
    map = new DataTexture(cells, cols, rows, RGBAFormat, UnsignedByteType)
    map.minFilter = map.magFilter = NearestFilter
    own.map.value = map
    own.grid.value = [cols, rows]
    drawn = -1
  }

  // The word: letters arrive one after another, each cell climbing the ramp from dots to solid blocks.
  function stampWord(time, reveal, passing) {
    const units = word.length * 6 - 1
    const uw = Math.max(1, Math.min(passing ? 2 : 4, Math.floor((cols * (mobile ? 0.92 : cols < 130 ? 0.75 : 0.6)) / units))),
      uh = Math.max(2, passing ? uw : Math.round(uw * (innerHeight > innerWidth ? 1.5 : 1)))
    const x0 = Math.round((cols - units * uw) / 2),
      y0 = Math.round((rows - 7 * uh + 60 / cellH) / 2) // centred below the header
    const beat = Math.floor(time * 9)
    const reach = Math.ceil(Math.max(...own.lean.value.map(Math.abs))) + 1
    own.box.value = [x0 - reach, y0 - reach, x0 + units * uw + reach, y0 + 7 * uh + reach]
    for (let k = 0; k < word.length; k++) {
      const arrive = reveal * (1 + word.length * 0.22) - k * 0.22
      if (arrive <= 0) continue
      const glyph = FONT[word[k]]
      for (let gy = 0; gy < 7; gy++)
        for (let gx = 0; gx < 5; gx++) {
          if (!((glyph[gy] >> (4 - gx)) & 1)) continue
          for (let j = 0; j < uh; j++)
            for (let i = 0; i < uw; i++) {
              const x = x0 + (k * 6 + gx) * uw + i,
                y = y0 + gy * uh + j
              if (x < 0 || y < 0 || x >= cols || y >= rows) continue
              const n = noise[y * cols + x]
              let l = clamp(arrive * 1.7 - n * 0.7)
              // Now and then a patch loosens into characters and settles again.
              const wear = Math.sin(time * 0.6 + k * 1.9 + gy * 0.7 + gx * 0.4)
              if (wear > 0.8) l *= 1 - (wear - 0.8) * 3.4 * hash(n * 91 + beat)
              lum[y * cols + x] = Math.max(0.09, l)
              solid[y * cols + x] = l > 0.6 ? 255 : 0
            }
        }
    }
  }
  function line(x0, y0, x1, y1, l0, l1) {
    const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0,
        x = Math.round(x0 + (x1 - x0) * t),
        y = Math.round(y0 + (y1 - y0) * t),
        l = l0 + (l1 - l0) * t
      if (x < 0 || y < 0 || x >= cols || y >= rows) continue
      const at = y * cols + x
      // Always behind the letters, so the word stays readable.
      if (!lum[at]) lum[at] = Math.max(l * 0.62, 0.12)
    }
  }
  function stampSolid(time, reveal, pointer) {
    const [points, edges] = word === 'OCADE' ? [box, boxEdges] : [gem, gemEdges]
    const a = time * 0.42 + (pointer.x - 0.5) * 1.6,
      b = 0.5 + Math.sin(time * 0.31) * 0.35 + (pointer.y - 0.5) * 0.9
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b)
    const size = Math.min(rows * 0.34, (cols * 0.32 * cellW) / cellH) * (0.6 + 0.4 * reveal)
    const flat = points.map(([x, y, z]) => {
      const u = x * ca + z * sa,
        w = -x * sa + z * ca,
        v = y * cb - w * sb,
        d = y * sb + w * cb,
        s = (size * 4.2) / (4.2 - d)
      return [cols / 2 + ((u * 1.35 * s) * cellH) / cellW, rows / 2 + v * s * 0.86, clamp(0.5 + d * 0.3)]
    })
    for (const [i, j] of edges) {
      const p = flat[i], q = flat[j]
      line(p[0], p[1], p[0] + (q[0] - p[0]) * reveal, p[1] + (q[1] - p[1]) * reveal, 0.16 + p[2] * 0.84, 0.16 + q[2] * 0.84)
    }
  }
  // Code runs down both margins and wraps around whatever the row already holds.
  function stampCode(time, reveal) {
    const margin = Math.max(2, Math.round(cols * 0.045)),
      widest = mobile ? cols - margin * 2 : Math.min(38, Math.floor(cols * 0.27))
    const scroll = Math.floor(time * 1.1)
    const last = Math.floor(reveal * rows * 1.05)
    const top = Math.max(2, Math.round(rows * 0.12))
    for (let y = top; y < Math.min(rows - 2, last); y++) {
      let left = cols,
        right = -1
      const row = y * cols
      for (let x = 0; x < cols; x++)
        if (lum[row + x]) {
          if (x < left) left = x
          right = x
        }
      if (mobile && right >= 0) continue
      put(LINES[(y + scroll) % LINES.length], margin, Math.min(margin + widest, left - 2), row)
      if (!mobile) {
        const start = Math.max(right + 3, cols - margin - widest)
        put(LINES[(y + scroll + 17) % LINES.length], start, cols - margin, row)
      }
    }
    if (last < rows - 2 && last > top && Math.floor(time * 2) % 2 === 0) {
      const at = (last * cols + margin) * 4
      cells[at] = BLOCK + 3
      cells[at + 1] = 255
    }
  }
  function put([text, pink], from, to, row) {
    for (let i = 0; i < text.length && from + i < to; i++) {
      const at = (row + from + i) * 4
      cells[at] = text.charCodeAt(i) - 32
      cells[at + 1] = 150
      cells[at + 2] = pink[i] ? 255 : 0
    }
  }

  function update(time, { from, to, eased, pointer, gap, view }) {
    const own1 = from === 'signal' ? 1 - eased : to === 'signal' ? eased : 0
    // The next chapter's word stands in the gap between two chapters, brightest as the gap crosses the screen.
    // The challenges turn into responses in place, so there is no gap there.
    const pass = own1 || !WORDS[to] || to === 'response' ? 0 : clamp(1.15 - Math.abs(gap / view.h) * 2.1) * 0.5
    const goal = Math.max(own1, pass)
    if (goal < 0.01) {
      shown = 0
      own.power.value = 0
      return
    }
    const next = own1 ? 'OCADE' : WORDS[to]
    if (next !== word) {
      word = next
      shown = 0
    }
    own.power.value = goal
    own.warm.value = own1 ? 1 : 0.25
    // The whole plane sways like a screen on a gimbal, every frame; only the characters on it change in steps.
    turn.y += (Math.sin(time * 0.37) * 0.2 + (pointer.x - 0.5) * 0.35 - turn.y) * 0.06
    turn.x += (Math.sin(time * 0.29 + 1) * 0.09 + (pointer.y - 0.5) * 0.2 - turn.x) * 0.06
    mesh.rotation.set(turn.x, turn.y, 0)
    // The visitor arrives from afar and leaves through the letters, which fall back into dots on the way.
    const leaving = from === 'signal'
    mesh.position.set(0, own1 ? 0 : gap, own1 ? (1 - own1) * (leaving ? (mobile ? 0.7 : 3.4) : -3) : -0.6)
    own.lean.value = [turn.y * (mobile ? 8 : 16), -1.1 - turn.x * 8]
    if (time - drawn < 1 / 24) return
    // Built over time, not scroll, so stopping half way never leaves it unfinished.
    shown = Math.min(1, shown + Math.min(0.25, time - drawn) * (own1 ? 0.95 : 2.2))
    drawn = time
    lum.fill(0)
    solid.fill(0)
    cells.fill(0)
    const built = own1 && leaving ? shown * (1 - eased * 0.8) : shown
    stampWord(time, built, !own1)
    if (own1) {
      stampSolid(time, clamp(built * 1.6 - 0.5), pointer)
      stampCode(time, built)
    }
    for (let i = 0; i < lum.length; i++) {
      const l = lum[i]
      if (!l) continue
      const at = i * 4
      cells[at] = RAMP[Math.min(10, 1 + Math.floor(l * 9.99))]
      cells[at + 1] = 90 + 165 * l
      cells[at + 2] = 0
      cells[at + 3] = solid[i]
    }
    map.needsUpdate = true
  }
  // The finished scene at full strength, only to be timed; afterwards it starts from nothing again.
  function heavy(time, at) {
    shown = 1
    drawn = -1
    update(time, { ...at, from: 'signal', to: 'market', eased: 0, gap: 0 })
    shown = 0
    drawn = -1
  }
  return { scene, measure, update, heavy, on: () => own.power.value > 0 }
}
