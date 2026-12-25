// The Earth in the hand: a small WebGL picture of its own (no library, so it is there at once). It turns slowly around India,
// follows the pointer, can be spun by hand, and its cities light up one after another, starting in Bengaluru.
import { hueMatrix } from './colour.mjs'

const HOME = [12.97, 77.59]
const INDIA = [[12.97, 77.59], [13.08, 80.27], [17.39, 78.49], [9.93, 76.27], [19.08, 72.88], [18.52, 73.86], [28.61, 77.21], [22.57, 88.36], [23.02, 72.57], [26.91, 75.79], [26.85, 80.95], [21.15, 79.09],
  [22.72, 75.86], [25.59, 85.14], [17.69, 83.22], [20.3, 85.82], [26.14, 91.74], [30.73, 76.78], [11.02, 76.96], [21.17, 72.83], [23.34, 85.31], [15.3, 74.12], [8.52, 76.94], [34.08, 74.8], [32.73, 74.87], [31.63, 74.87]]
const WORLD = [[1.35, 103.82], [25.2, 55.27], [51.5, -0.12], [48.86, 2.35], [52.52, 13.4], [40.71, -74], [37.77, -122.42], [35.68, 139.69], [37.57, 126.98], [-33.87, 151.21], [-1.29, 36.82], [47.38, 8.54],
  [59.33, 18.07], [32.08, 34.78], [24.71, 46.68], [30.04, 31.24], [6.52, 3.38], [-26.2, 28.05], [41.01, 28.98], [55.75, 37.62], [40.42, -3.7], [41.9, 12.5], [39.9, 116.4], [31.23, 121.47], [22.32, 114.17], [13.75, 100.5],
  [-6.2, 106.85], [14.6, 120.98], [10.82, 106.63], [23.81, 90.41], [27.71, 85.32], [6.93, 79.85], [24.86, 67.01], [35.69, 51.39], [43.65, -79.38], [41.88, -87.63], [34.05, -118.24], [47.61, -122.33], [19.43, -99.13],
  [4.71, -74.07], [-12.05, -77.04], [-33.45, -70.67], [-34.6, -58.38], [-23.55, -46.63], [-37.81, 144.96], [-31.95, 115.86], [-36.85, 174.76], [60.17, 24.94], [50.08, 14.44], [9.03, 38.74], [5.6, -0.19], [33.57, -7.59]]
const LINKS = 14 // the first of the world's cities that a line of light reaches

const rad = Math.PI / 180
const place = ([lat, lon]) => [Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad), Math.cos(lat * rad) * Math.cos(lon * rad)]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const home = place(HOME)

const head = 'precision highp float;uniform mat3 turn;uniform float time,open,scale;'
const programs = {
  // Painted once when the page opens: land, and the grain of its surface.
  bake: [`attribute vec2 at;varying vec2 v;void main(){v=at*.5+.5;gl_Position=vec4(at,0.,1.);}`,
    `precision highp float;uniform sampler2D land;varying vec2 v;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){float a=(v.x-.5)*6.2831853,b=(.5-v.y)*3.1415927;vec3 q=vec3(cos(b)*sin(a),sin(b),cos(b)*cos(a));
 gl_FragColor=vec4(texture2D(land,v).r,noise(q*7.)*.45+noise(q*19.)*.33+noise(q*47.)*.22,0.,1.);}`],
  ball: [`${head}attribute vec2 at;varying vec2 p;void main(){p=at*1.5;gl_Position=vec4(at,0.,1.);}`,
    `${head}uniform sampler2D land;uniform float gone;varying vec2 p;
void main(){
 float r=length(p);if(r>1.4)discard;
 vec3 sun=vec3(-.66,.6,.45);
 float side=dot(p/max(r,.001),sun.xy);
 float halo=exp(-(r-1.)*9.)*smoothstep(1.4,1.05,r)*(.05+.42*max(0.,side))*open*(1.-gone);
 vec4 air=vec4(vec3(.2,.95,.66)*halo,halo*.55);
 if(r>1.){gl_FragColor=air;return;}
 vec3 n=vec3(p,sqrt(1.-r*r)),q=n*turn;
 vec2 skin=texture2D(land,vec2(atan(q.x,q.z)*.15915494+.5,.5-asin(clamp(q.y,-1.,1.))*.31830989)).rg;float l=skin.r,grain=skin.g;
 float day=smoothstep(.12,1.02,dot(n,sun));day*=day;
 float high=smoothstep(.3,.75,grain);vec3 sea=vec3(.004,.05,.036)*(.6+grain*.8),ground=mix(vec3(.015,.16,.105),vec3(.3,.86,.62),high*high);
 float coast=l*(1.-l)*4.;
 vec3 c=mix(sea,ground,l)*(day*1.5+.012)+vec3(.02,.2,.14)*coast*(.09+day*.8);
 c+=vec3(.0015,.013,.009)*(.6+high)*l;
 // Light that spreads over the land from Bengaluru.
 float far=distance(q,vec3(${home.map(v => v.toFixed(4)).join(',')}));
 float wave=smoothstep(.0,.05,open*3.2-far)*exp(-max(0.,open*3.2-far)*5.);
 c+=l*wave*vec3(.12,.5,.34)*step(open,.999);
 c+=l*exp(-far*far*26.)*vec3(.04,.27,.17)*open;
 float rim=pow(1.-n.z,4.);c+=vec3(.35,1.,.76)*rim*(.025+1.1*max(0.,side));
 float edge=smoothstep(1.,1.-scale*1.6,r),cut=1.;
 if(gone>0.){float e=grain*.7+(p.y+1.)*.22;cut=step(gone*1.25,e+.02);c+=vec3(.4,1.,.76)*(1.-smoothstep(0.,.05,e-gone*1.25));}
 gl_FragColor=mix(air,vec4(sqrt(clamp(c,0.,1.)),1.),edge)*cut;
}`],
  // x, y, z on the ball; w = how far from Bengaluru, which is when it lights up.
  city: [`${head}attribute vec4 at;attribute float big;varying float glow;void main(){vec3 n=turn*at.xyz;
 float on=smoothstep(0.,.12,open*3.4-at.w);float fresh=exp(-max(0.,open*3.4-at.w)*5.)*step(open,.999);
 glow=on*smoothstep(.02,.25,n.z)*(.72+.28*sin(time*(1.+at.w*3.)+at.w*50.))*(big+fresh);
 gl_PointSize=(5.+big*7.+fresh*12.)/(scale*420.)*.9;gl_Position=vec4(n.xy/1.5,0.,1.);}`,
    `${head}uniform float gone;varying float glow;void main(){float r=length(gl_PointCoord-.5)*2.;float a=(exp(-r*r*5.)+.8*smoothstep(.34,.1,r))*glow*(1.-gone);gl_FragColor=vec4(mix(vec3(.35,1.,.7),vec3(1.,1.,.93),smoothstep(.6,.0,r))*a,a*.4);}`],
  // Lines of light: w = place along the line, delay = when it leaves.
  line: [`${head}attribute vec4 at;attribute float delay;varying float w,k,seen;void main(){vec3 n=turn*at.xyz;w=at.w;k=delay;
 seen=n.z>0.?1.:smoothstep(.98,1.04,length(n.xy));gl_Position=vec4(n.xy/1.5,0.,1.);}`,
    `${head}uniform float gone;varying float w,k,seen;void main(){float t=(open-.38-k*.25)*3.4;if(w>t)discard;
 float pulse=fract(time*.16+k*3.7)*1.5;float a=(.26+exp(-abs(w-t)*16.)*step(t,1.3)+.95*exp(-abs(w-pulse)*14.))*seen*(1.-gone);
 gl_FragColor=vec4(vec3(.62,1.,.84)*a,a*.35);}`],
  // The front of the ring in the picture, which the ball would cover.
  ring: [`${head}attribute vec2 at;varying float r;void main(){r=length(at);gl_Position=vec4(at/1.5,0.,1.);}`,
    `${head}uniform float gone;varying float r;void main(){if(r>1.)discard;float a=.62*smoothstep(.9,1.,open)*(1.-gone);gl_FragColor=vec4(vec3(.3,.93,.68)*a,a);}`]
}

/** Draws the Earth on its own canvas; `draw(seconds)` each frame. Returns null where WebGL is missing. */
export async function createGlobe(landUrl, hue) {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance' })
  if (!gl) return null
  const m = hue ? hueMatrix(hue) : null
  const tint = m ? `gl_FragColor.rgb=clamp(mat3(${[0, 1, 2].flatMap(c => m.map(row => row[c].toFixed(5))).join(',')})*gl_FragColor.rgb,0.,1.);` : ''
  const made = {}
  for (const [name, [vertex, fragment]] of Object.entries(programs)) {
    const program = gl.createProgram()
    // The colour of the page is applied to whatever a program wrote, whichever way it ended.
    const body = tint && name !== 'bake' ? fragment.replace('void main(){', 'void run(){') + `void main(){run();${tint}}` : fragment
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, body]]) {
      const shader = gl.createShader(type)
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    made[name] = { program }
  }
  for (const part of Object.values(made)) {
    if (!gl.getProgramParameter(part.program, gl.LINK_STATUS)) return null
    part.at = Object.fromEntries(['turn', 'time', 'open', 'scale', 'gone', 'land'].map(n => [n, gl.getUniformLocation(part.program, n)]))
  }
  const shape = (name, layout, data) => {
    const buffer = gl.createBuffer(), size = layout.reduce((sum, [, n]) => sum + n, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW)
    Object.assign(made[name], { buffer, layout: layout.map(([n, count]) => [gl.getAttribLocation(made[name].program, n), count]), size, count: data.length / size })
  }
  for (const name of ['bake', 'ball']) shape(name, [['at', 2]], [-1, -1, 1, -1, -1, 1, 1, 1])
  shape('city', [['at', 4], ['big', 1]], [...INDIA.map((c, i) => [c, i ? 0.55 : 1.5]), ...WORLD.map((c, i) => [c, i < LINKS ? 0.45 : 0.24])].flatMap(([c, big]) => {
    const p = place(c)
    return [...p, Math.hypot(...p.map((v, k) => v - home[k])), big]
  }))
  shape('line', [['at', 4], ['delay', 1]], WORLD.slice(0, LINKS).flatMap((c, i) => {
    const end = place(c), angle = Math.acos(dot(home, end)), points = []
    for (let k = 0; k <= 40; k++) {
      const t = k / 40, a = Math.sin((1 - t) * angle) / Math.sin(angle), b = Math.sin(t * angle) / Math.sin(angle)
      const high = 1 + Math.sin(t * Math.PI) * Math.min(0.32, angle * 0.17)
      points.push([...home.map((v, j) => (v * a + end[j] * b) * high), t, i / LINKS])
    }
    return points.slice(1).flatMap((p, k) => [...points[k], ...p])
  }))
  shape('ring', [['at', 2]], Array.from({ length: 65 }, (_, i) => {
    const a = (i / 64) * Math.PI, x = Math.cos(a) * 1.405, y = -Math.sin(a) * 0.24, c = Math.cos(20.5 * rad), s = Math.sin(20.5 * rad)
    return [0.045 + x * c - y * s, 0.03 + x * s + y * c]
  }).flat())
  const picture = new Image()
  picture.src = landUrl
  await picture.decode()
  const texture = (...from) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, ...from)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  const show = (name, mode) => {
    const part = made[name]
    gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer)
    let offset = 0
    for (const [index, n] of part.layout) {
      gl.enableVertexAttribArray(index)
      gl.vertexAttribPointer(index, n, gl.FLOAT, false, part.size * 4, offset * 4)
      offset += n
    }
    gl.drawArrays(mode, 0, part.count)
    for (const [index] of part.layout) gl.disableVertexAttribArray(index)
  }
  const land = texture(gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, picture)
  const skin = texture(gl.RGBA, 1024, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const frame = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, skin, 0)
  gl.viewport(0, 0, 1024, 512)
  gl.useProgram(made.bake.program)
  gl.bindTexture(gl.TEXTURE_2D, land)
  show('bake', gl.TRIANGLE_STRIP)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.deleteFramebuffer(frame)
  gl.deleteTexture(land)
  gl.bindTexture(gl.TEXTURE_2D, skin)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  const spin = { x: 0, y: 0, vx: 0, vy: 0 }
  let yaw = 0, pitch = 0
  const globe = {
    canvas,
    open: 0, // 0 dark, 1 every city lit
    gone: 0, // 1 dissolved
    pointer: { x: 0.5, y: 0.5 },
    held: false,
    size(pixels) {
      const px = Math.round(pixels)
      if (canvas.width !== px) canvas.width = canvas.height = px
    },
    push(dx, dy) {
      spin.vx = dx * 0.006
      spin.vy = dy * 0.005
    },
    draw(time) {
      if (gl.isContextLost()) return
      spin.x += spin.vx
      spin.y = Math.max(-0.9, Math.min(0.9, spin.y + spin.vy))
      // Let go, it runs on for a while and then comes home to India.
      const keep = globe.held ? 0.6 : 0.95
      spin.vx *= keep
      spin.vy *= keep
      if (!globe.held && Math.abs(spin.vx) < 0.002) {
        spin.x *= 0.985
        spin.y *= 0.985
      }
      yaw += ((globe.pointer.x - 0.5) * 0.7 - yaw) * 0.06
      pitch += ((globe.pointer.y - 0.5) * 0.4 - pitch) * 0.06
      const a = -(72 * rad) + Math.sin(time * 0.13) * 0.32 + yaw + spin.x, b = 0.3 + pitch + spin.y
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b)
      // Around the axis of the Earth, then toward the viewer (column by column).
      const turn = [ca, sb * sa, -cb * sa, 0, cb, sb, sa, -sb * ca, cb * ca]
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      for (const [name, mode] of [['ball', gl.TRIANGLE_STRIP], ['city', gl.POINTS], ['line', gl.LINES], ['ring', gl.LINE_STRIP]]) {
        const part = made[name]
        gl.useProgram(part.program)
        gl.uniformMatrix3fv(part.at.turn, false, turn)
        gl.uniform1f(part.at.time, time)
        gl.uniform1f(part.at.open, globe.open)
        gl.uniform1f(part.at.gone, globe.gone)
        gl.uniform1f(part.at.scale, 1.5 / canvas.width)
        show(name, mode)
      }
    }
  }
  return globe
}
