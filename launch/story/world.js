import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LineSegments,
  Mesh,
  OctahedronGeometry,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  NoBlending,
  Points,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  TorusGeometry,
  WebGLRenderTarget
} from 'three'
import markSvg from '../brand/mark.svg'
import { createSignal } from './signal.js'

// The 3D world behind every chapter: one particle cloud that takes a new shape for each chapter, crystals the
// camera flies past as the page scrolls, and the three planets of the roadmap. Shapes are blended in the vertex
// shader, so the whole world is a handful of draw calls and no per-particle work on the main thread.
const noise = `
float hash(vec2 p){vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
float hash3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return noise3(p)*.55+noise3(p*2.1)*.27+noise3(p*4.3)*.13;}`

const TAU = Math.PI * 2
const CAMERA_Z = 8
const rand = Math.random
const spread = size => (rand() - 0.5) * size

// The OCADE mark as a point sampler: the logo is straight-edged, so an even-odd test on its polygons is enough.
function markSampler() {
  const [vx, vy, vw, vh] = /viewBox="([^"]+)"/.exec(markSvg)[1].split(' ').map(Number)
  const rings = / d="([^"]+)"/
    .exec(markSvg)[1]
    .split('Z')
    .filter(Boolean)
    .map(ring => ring.match(/-?[\d.]+/g).map(Number))
  const inside = (x, y) => {
    let odd = false
    for (const ring of rings)
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
        if (ring[i + 1] > y !== ring[j + 1] > y && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i])
          odd = !odd
    return odd
  }
  return () => {
    for (;;) {
      const x = vx + rand() * vw,
        y = vy + rand() * vh
      if (inside(x, y)) return [((x - vx) / vw - 0.5) * 5, (0.5 - (y - vy) / vh) * 5, spread(0.7)]
    }
  }
}

// One function per chapter: particle i of n → a position in world units.
const shapes = {
  mind: (i, n) => shapes.agi(i, n),
  // A spiral galaxy around the planet in the hero artwork.
  origin(i, n) {
    const t = Math.sqrt(i / n),
      arm = ((i % 3) * TAU) / 3 + t * 5.4 + spread(0.7)
    return [Math.cos(arm) * t * 7.5, spread(0.5) * (1.3 - t) + Math.sin(arm) * t * 2.1, Math.sin(arm) * t * 5 - 1.5]
  },
  // Ten separate boxes: the problems.
  problem(i) {
    const box = i % 10,
      axis = Math.floor(rand() * 3),
      p = [spread(1.5), spread(1.5), spread(1.5)]
    // Points on box edges only.
    for (let k = 0; k < 3; k++) if (k !== axis) p[k] = rand() > 0.5 ? 0.75 : -0.75
    return [p[0] + ((box % 5) - 2) * 2.7, p[1] + (box < 5 ? 1.7 : -1.7), p[2] - 1.5 - (box % 3)]
  },
  // The boxes become the OCADE mark.
  response: markSampler(),
  // The learning loop: a torus with five nodes.
  research(i) {
    const node = i % 4 === 0,
      a = node ? (Math.floor(rand() * 5) * TAU) / 5 + Math.PI / 2 : rand() * TAU,
      b = rand() * TAU
    if (node) {
      const r = 0.34 * Math.cbrt(rand()),
        up = spread(2),
        flat = Math.sqrt(1 - up * up)
      return [Math.cos(a) * 2.3 + Math.cos(b) * flat * r, Math.sin(a) * 2.3 + Math.sin(b) * flat * r, up * r]
    }
    return [Math.cos(a) * (2.3 + 0.13 * Math.cos(b)), Math.sin(a) * (2.3 + 0.13 * Math.cos(b)), Math.sin(b) * 0.31]
  },
  // Wide orbits around the three horizons.
  roadmap(i) {
    const orbit = i % 5,
      a = rand() * TAU,
      r = 4.4 + orbit * 0.95 + spread(0.07)
    return [Math.cos(a) * r, Math.sin(a) * r * 0.24 + spread(0.05), Math.sin(a) * r * 0.9 - 3]
  },
  // A landscape that rolls away under the page.
  answers(i, n) {
    const cols = Math.round(Math.sqrt(n * 2.2)),
      x = ((i % cols) / cols - 0.5) * 19,
      z = -(Math.floor(i / cols) / (n / cols)) * 15 + 5
    return [x, -2.7 + Math.sin(x * 0.9) * Math.cos(z * 0.8) * 0.55, z]
  },
  // A double helix: one step after another.
  milestones(i, n) {
    const t = i / n,
      a = t * TAU * 4 + (i % 2) * Math.PI
    if (i % 9 === 0) {
      const k = spread(2)
      const rung = Math.round(t * 48) / 48
      return [(rung - 0.5) * 15, Math.cos(rung * TAU * 4) * k * 1.4, Math.sin(rung * TAU * 4) * k * 1.4 - 1.5]
    }
    return [(t - 0.5) * 15, Math.cos(a) * 1.4 + spread(0.1), Math.sin(a) * 1.4 - 1.5 + spread(0.1)]
  },
  // A core inside three crossed rings, one for each safety principle.
  safety(i) {
    if (i % 4 === 0) {
      const up = spread(2),
        flat = Math.sqrt(1 - up * up),
        a = rand() * TAU
      return [Math.cos(a) * flat * 0.8, up * 0.8, Math.sin(a) * flat * 0.8]
    }
    const ring = i % 4,
      a = rand() * TAU,
      r = 1.35 + ring * 0.42 + spread(0.07),
      tilt = ring * 1.05
    const x = Math.cos(a) * r,
      y = Math.sin(a) * r * Math.cos(tilt)
    return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt), Math.sin(a) * r * Math.sin(tilt)]
  },
  // A globe of people and links.
  team(i, n) {
    const y = 1 - (2 * (i + 0.5)) / n,
      r = Math.sqrt(1 - y * y),
      a = i * 2.39996,
      ripple = 2.5 + 0.12 * Math.sin(a * 0.02 + y * 18)
    return [Math.cos(a) * r * ripple, y * ripple, Math.sin(a) * r * ripple]
  },
  signal: () => [spread(22), spread(12), spread(16) - 5],
  // A market that grows: bars of light, each taller than the last.
  market(i) {
    const bar = i % 14,
      tall = 0.5 + (bar / 13) ** 2.2 * 5.2
    return [(bar - 6.5) * 1.15 + spread(0.5), -3.1 + rand() * tall, -2.5 + spread(0.5)]
  },
  // One line of light that climbs, faster and faster, toward the right.
  now(i, n) {
    const t = i / n,
      wide = i % 5 ? 0.07 : 0.9
    return [(t - 0.5) * 17, -2.6 + t ** 3 * 5.4 + spread(wide), -2 + spread(wide)]
  },
  universe: () => [spread(22), spread(12), spread(16) - 5],
  // A folded surface in two halves: a mind.
  agi(i, n) {
    const y = 1 - (2 * (i + 0.5)) / n,
      r = Math.sqrt(1 - y * y),
      a = i * 2.39996,
      side = Math.cos(a) > 0 ? 1 : -1,
      fold = 1 + 0.09 * Math.sin(a * 0 + y * 15 + Math.sin(Math.atan2(Math.sin(a), Math.cos(a)) * 5) * 2.2)
    return [(Math.abs(Math.cos(a)) * r * 1.75 + 0.12) * side * fold, y * 1.9 * fold, Math.sin(a) * r * 2.4 * fold]
  },
  // Shell around shell: far more than one mind could hold.
  asi(i) {
    const shell = 1 + (i % 4),
      up = spread(2),
      flat = Math.sqrt(1 - up * up),
      a = rand() * TAU
    return [Math.cos(a) * flat * shell * 0.95, up * shell * 0.95, Math.sin(a) * flat * shell * 0.95 - 1]
  },
  // A flower that opens out of one point: something new.
  agsi(i, n) {
    const t = Math.sqrt(i / n),
      a = i * 2.39996,
      petal = 0.55 + 0.45 * Math.abs(Math.sin(a * 0.5 * 5))
    return [Math.cos(a) * t * 4.6 * petal, Math.sin(a) * t * 4.6 * petal, (1 - t) * 2.6 - 1.6 + 0.5 * Math.sin(t * 14)]
  },
  studio: () => [spread(22), spread(12), spread(16) - 5],
  // One idea that sets five groups of people to work.
  work(i) {
    const group = i % 5,
      up = spread(2),
      a = rand() * TAU,
      flat = Math.sqrt(1 - up * up),
      r = (0.35 + group * 0.17) * Math.cbrt(rand())
    if (i % 7 === 0) return [spread(12), Math.sin(rand() * 9) * 0.08, -1.5]
    return [(group - 2) * 3 + Math.cos(a) * flat * r, up * r, Math.sin(a) * flat * r - 1.5]
  },
  // A skyline that is taller toward its middle.
  city(i) {
    const block = i % 34,
      tall = 0.5 + Math.abs(Math.sin(block * 12.9898)) * 3.4 * Math.exp(-(((block - 20) / 13) ** 2))
    return [(block - 16.5) * 0.52 + spread(0.36), -3.2 + rand() * tall, -2 - (block % 3) + spread(0.4)]
  },
  // Two streams that become one.
  income(i, n) {
    const t = i / n,
      side = i % 2 ? 1 : -1,
      apart = Math.max(0, 1 - t * 1.6)
    return [(t - 0.5) * 16, side * apart * 2.6 + Math.sin(t * 9 + side) * 0.25 + spread(0.22), spread(0.5) - 2]
  },
  // A tunnel that opens toward what comes next.
  invest(i, n) {
    const a = i * 2.39996,
      z = 6 - (i / n) * 26,
      r = 3.4 + 0.5 * Math.sin(z * 0.8)
    return [Math.cos(a) * r, Math.sin(a) * r, z]
  }
}
// Where each shape sits: [x, y, scale, brightness, turn]. Quieter behind dense text.
const poses = {
  origin: [1.4, 0.2, 1, 0.75, 0.05],
  signal: [0, 0, 1, 0.35, 0.05],
  market: [0, 0, 1, 0.55, 0],
  now: [0, 0, 1, 0.6, 0],
  problem: [0, 0, 1, 0.62, 0.12],
  response: [0, 0, 1.15, 0.55, 0.3],
  roadmap: [0, 0.1, 1, 0.5, 0.1],
  agi: [-0.4, 0, 1.25, 0.5, 1.2],
  asi: [-0.4, 0, 1, 0.5, 1.2],
  agsi: [-0.4, 0, 1.05, 0.6, 0.3],
  universe: [0, 0, 1, 0.3, 0.1],
  mind: [0, 0, 1.5, 0.4, 1.2],
  work: [0, -0.2, 1, 0.5, 0.05],
  city: [0, 0, 1, 0.55, 0.05],
  income: [0, 0, 1, 0.45, 0],
  research: [0, 0, 1, 1, 0],
  milestones: [0, -3.05, 0.85, 0.75, 0],
  safety: [2.9, 0, 1.05, 0.95, 1.2],
  team: [0, 0, 1.45, 0.45, 1.2],
  studio: [0, 0, 1, 0.6, 0.1],
  answers: [0, 0, 1, 0.7, 0],
  invest: [0, 0, 1, 0.8, 0]
}
// How each shape moves while its chapter is read: [orbit, roll, wave, fly].
const motions = {
  origin: [1, 0, 0, 0],
  market: [0, 0, 0.12, 0],
  now: [0, 0, 0.12, 0],
  income: [0, 0, 0.3, 0],
  problem: [0, 0, 0.35, 0],
  roadmap: [1, 0, 0, 0],
  answers: [0, 0, 1, 0],
  milestones: [0, 1, 0, 0],
  signal: [0, 0, 0, 1],
  studio: [0, 0, 0, 1],
  universe: [0, 0, 0, 1],
  invest: [0, 0, 0, 1]
}
// Width, height, depth and centre of the ellipse the orbiting shapes run along.
const ellipses = { origin: [7.5, 2.1, 5, -1.5], roadmap: [1, 0.24, 0.9, -3] }
const STILL = [0, 0, 0, 0]

function cloud(count, uniforms) {
  const geometry = new BufferGeometry()
  const formed = {}
  // Neighbours in a shape are not neighbours in memory, so any part of the points still shows the whole shape.
  const place = Uint32Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[place[i], place[j]] = [place[j], place[i]]
  }
  // Shapes are generated on first use, a chapter ahead, so start-up stays short.
  const form = id => {
    if (formed[id]) return formed[id]
    const data = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) data.set(shapes[id](i, count), place[i] * 3)
    return (formed[id] = new BufferAttribute(data, 3))
  }
  geometry.setAttribute('seed', new BufferAttribute(Float32Array.from({ length: count }, rand), 1))
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms,
    vertexShader: `uniform float time,mixer,bright,size,warp,burstAge;uniform vec2 ptr;uniform vec2 burst;uniform vec4 live,ell;
attribute vec3 target;attribute float seed;varying float glow;varying float tone;
void main(){
 float t=clamp(mixer*1.35-seed*.35,0.,1.);t=t*t*(3.-2.*t);
 vec3 p=mix(position,target,t);
 // Each motion is a full transform blended by weight, so chapters fade between them without a jump.
 float turn=time*.13,co=cos(turn),si=sin(turn);vec2 o=vec2(p.x/ell.x,(p.z-ell.w)/ell.z);
 vec2 off=vec2(0.,p.y-o.y*ell.y);o=mat2(co,si,-si,co)*o;p=mix(p,vec3(o.x*ell.x,o.y*ell.y+off.y,o.y*ell.z+ell.w),live.x);
 turn=time*.55;co=cos(turn);si=sin(turn);vec2 h=mat2(co,si,-si,co)*vec2(p.y,p.z+1.5);p=mix(p,vec3(p.x,h.x,h.y-1.5),live.y);
 p.y+=(sin(p.x*.9+time*1.1)*.34+sin(p.z*.8-time*1.5)*.26)*live.z;
 p.z=mix(p.z,mod(p.z+20.+time*1.7,26.)-20.,live.w);
 // Between shapes the particles swirl outward instead of sliding in straight lines.
 float lift=sin(t*3.14159);
 float a=lift*(seed-.5)*2.2;
 p.xy=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xy;
 p+=vec3(sin(seed*91.),cos(seed*57.),sin(seed*33.))*lift*1.25;
 p+=vec3(sin(time*.7+seed*40.),cos(time*.6+seed*70.),sin(time*.5+seed*20.))*.035;
 vec4 w=modelMatrix*vec4(p,1.);
 vec2 d=w.xy-ptr;float near=exp(-dot(d,d)*1.3);
 w.xyz+=vec3(d*.55,.9)*near;
 vec2 b=w.xy-burst;float ring=length(b)-burstAge*6.;
 w.xyz+=vec3(normalize(b+.0001)*.5,.7)*exp(-ring*ring*2.5)*max(0.,1.-burstAge);
 vec4 view=viewMatrix*w;
 float depth=-view.z;
 glow=bright*(.45+.55*seed)*(.75+.25*sin(time*(1.+seed*2.)+seed*60.))*smoothstep(.4,2.2,depth)*(1.-smoothstep(15.,27.,depth))+near*.25;
 // A band of light sweeps across every shape.
 float sweep=sin(w.x*.42+w.y*.3-time*.9);glow*=1.+1.5*smoothstep(.82,1.,sweep);
 tone=seed;
 gl_PointSize=size*(.7+seed*1.1+near)*(1.+warp)/depth;
 gl_Position=projectionMatrix*view;
}`,
    fragmentShader: `uniform vec3 tint;varying float glow;varying float tone;
void main(){float r=length(gl_PointCoord-.5);float a=smoothstep(.5,.08,r);
 vec3 c=mix(tint,vec3(.86,.98,.94),step(.8,tone));gl_FragColor=vec4(c*a*glow,1.);}`
  })
  const points = new Points(geometry, material)
  points.frustumCulled = false
  let from, to
  return {
    points,
    share: part => geometry.setDrawRange(0, Math.round(count * part)),
    prepare: form,
    show(a, b) {
      if (a === from && b === to) return
      from = a
      to = b
      geometry.setAttribute('position', form(a))
      geometry.setAttribute('target', form(b))
    }
  }
}

function crystals(count, uniforms) {
  const base = new OctahedronGeometry(1, 0)
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', base.attributes.position)
  geometry.setAttribute('normal', base.attributes.normal)
  geometry.instanceCount = count
  const place = [],
    look = []
  for (let i = 0; i < count; i++) {
    // Kept off the centre line, where the text is.
    const a = rand() * TAU,
      r = 4.4 + rand() * 6
    place.push(Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.8, rand() * 34)
    look.push(rand(), 0.07 + rand() ** 3 * 0.34, rand())
  }
  geometry.setAttribute('place', new InstancedBufferAttribute(new Float32Array(place), 3))
  geometry.setAttribute('look', new InstancedBufferAttribute(new Float32Array(look), 3))
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      transparent: true,
      uniforms,
      vertexShader: `uniform float time,travel;attribute vec3 place,look;varying vec3 n,e;varying float fade;varying float tone;
mat3 spin(float a,vec3 u){float c=cos(a),s=sin(a);return mat3(c+u.x*u.x*(1.-c),u.y*u.x*(1.-c)+u.z*s,u.z*u.x*(1.-c)-u.y*s,u.x*u.y*(1.-c)-u.z*s,c+u.y*u.y*(1.-c),u.z*u.y*(1.-c)+u.x*s,u.x*u.z*(1.-c)+u.y*s,u.y*u.z*(1.-c)-u.x*s,c+u.z*u.z*(1.-c));}
void main(){
 mat3 r=spin(time*(.15+look.x*.5)+look.z*6.3+travel*.4,normalize(vec3(look.x-.5,look.z-.5,.4)));
 vec3 at=vec3(place.xy,mod(place.z+travel*2.4+time*.12,34.)-26.);
 vec4 w=modelMatrix*vec4(r*(position*vec3(1.,1.7,1.))*look.y+at,1.);
 vec4 view=viewMatrix*w;n=normalize(mat3(viewMatrix)*mat3(modelMatrix)*r*normal);e=normalize(-view.xyz);tone=look.z;
 fade=smoothstep(1.2,3.5,-view.z)*(1.-smoothstep(14.,30.,-view.z));gl_Position=projectionMatrix*view;}`,
      fragmentShader: `varying vec3 n,e;varying float fade;varying float tone;
void main(){vec3 m=normalize(n);float rim=pow(1.-abs(dot(m,e)),2.2);float key=max(0.,dot(m,normalize(vec3(-.5,.8,.6))));
 float spec=pow(max(0.,dot(reflect(-e,m),normalize(vec3(-.4,.7,.6)))),18.);
 vec3 c=mix(vec3(.03,.16,.13),vec3(.12,.1,.24),tone);
 c+=key*mix(vec3(.1,.42,.33),vec3(.25,.22,.48),tone)+rim*mix(vec3(.3,.95,.7),vec3(.66,.58,.98),tone)+spec;
 gl_FragColor=vec4(c,fade*.7);
 #include <colorspace_fragment>
}`
    })
  )
  mesh.frustumCulled = false
  return mesh
}

// Lines of light around the camera: a few drift by at rest, and fast scrolling stretches them all into a warp.
function streaks(count, uniforms) {
  const place = [],
    end = []
  for (let i = 0; i < count; i++) {
    const a = rand() * TAU,
      r = 2.6 + rand() * 6,
      at = [Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.8, rand() * 34]
    place.push(...at, ...at)
    const speed = rand()
    end.push(0, speed, 1, speed)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(place), 3))
  geometry.setAttribute('end', new BufferAttribute(new Float32Array(end), 2))
  const lines = new LineSegments(
    geometry,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms,
      vertexShader: `uniform float time,travel,warp;attribute vec2 end;varying float glow;
void main(){float comet=step(.94,end.y);
 float z=mod(position.z+travel*7.+time*(.4+comet*9.),34.)-27.;
 z-=end.x*(warp*3.6*(.4+end.y)+comet*2.4);
 vec4 view=viewMatrix*vec4(position.xy,z,1.);
 glow=(1.-end.x)*(min(1.,warp*1.1)*.75+comet*.6)*smoothstep(1.,4.,-view.z)*(1.-smoothstep(16.,30.,-view.z));
 gl_Position=projectionMatrix*view;}`,
      fragmentShader: `uniform vec3 tint;varying float glow;void main(){gl_FragColor=vec4(mix(tint,vec3(1.),.45)*glow,1.);}`
    })
  )
  lines.frustumCulled = false
  return lines
}

// The three horizons: a living planet, a banded giant and a star.
function planets(detail) {
  const looks = [
    `float land=smoothstep(.47,.53,fbm(q*2.2));float cloud=smoothstep(.5,.75,fbm(q*3.1+vec3(time*.05,0.,time*.03)));
     base=mix(vec3(.01,.1,.24),mix(vec3(.05,.3,.17),vec3(.32,.36,.2),noise3(q*7.)),land);base=mix(base,vec3(.8,.93,.95),cloud*.75);
     night=land*step(.72,noise3(q*22.))*(1.-cloud);`,
    `float band=fbm(vec3(q.x*.7,q.y*7.+fbm(q*2.+time*.03)*1.8,q.z*.7));
     base=mix(vec3(.14,.08,.34),vec3(.7,.55,.98),smoothstep(.2,.75,band));base=mix(base,vec3(.98,.82,.92),smoothstep(.62,.8,band)*.6);
     night=band;`,
    `float heat=fbm(q*2.6+vec3(0.,time*.12,time*.08));float vein=1.-smoothstep(0.,.1,abs(heat-.47));
     base=mix(vec3(.02,.2,.15),vec3(.24,.85,.6),smoothstep(.25,.75,heat))+vein*vec3(.7,1.,.8);
     night=0.;`,
    // The planet of the hero, whole again at the end of the page.
    `float land=smoothstep(.4,.68,fbm(q*2.3));
     base=mix(vec3(.008,.07,.055),vec3(.2,.82,.6),land*(.55+.45*noise3(q*19.)));
     night=1.;`
  ]
  // The colour of each planet's night side, and how much its day shines through it.
  const nights = [[1, 0.72, 0.34, 0], [0.25, 0.12, 0.5, 0], [0, 0, 0, 0.75], [0.01, 0.06, 0.045, 0]]
  const sphere = new IcosahedronGeometry(1, detail),
    halo = new PlaneGeometry(3.4, 3.4),
    ring = new TorusGeometry(1.55, 0.012, 6, 96)
  return looks.map((look, i) => {
    const uniforms = { time: { value: 0 }, skin: { value: null }, night: { value: nights[i] }, air: { value: new Color(...[[0.3, 0.72, 1], [0.72, 0.56, 1], [0.42, 1, 0.74], [0.36, 1, 0.74]][i]) } }
    const body = new Mesh(
      sphere,
      new ShaderMaterial({
        uniforms,
        vertexShader: `varying vec3 q,n,e;void main(){q=position;n=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);e=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}`,
        fragmentShader: `uniform sampler2D skin;uniform vec4 night;uniform vec3 air;varying vec3 q,n,e;
void main(){vec3 p=normalize(q);vec4 s=texture2D(skin,vec2(atan(p.z,p.x)*.1591549+.5,asin(clamp(p.y,-1.,1.))*.3183099+.5));
 vec3 base=s.rgb*s.rgb,lights=night.rgb*s.a+base*night.a;
 vec3 m=normalize(n);float sun=dot(m,vec3(-.5521,.502,.6727));float day=smoothstep(-.15,.55,sun);
 float rim=pow(1.-max(0.,dot(m,normalize(e))),3.);
 gl_FragColor=vec4(base*(day*1.05+.03)+lights*(1.-day)*.8+air*rim*(.35+day*.9),1.);
 #include <colorspace_fragment>
}`
      })
    )
    const glow = new Mesh(
      halo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms,
        vertexShader: `varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform vec3 air;uniform float time;varying vec2 v;void main(){float r=length(v)*1.7;
 gl_FragColor=vec4(air*smoothstep(1.7,.98,r)*(.3+.06*sin(time*1.3)),1.);}`
      })
    )
    glow.position.z = -0.4
    const orbit = new Mesh(
      ring,
      new ShaderMaterial({
        transparent: true,
        uniforms,
        vertexShader: `varying float a;void main(){a=atan(position.y,position.x);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform vec3 air;uniform float time;varying float a;void main(){float c=pow(.5+.5*cos(a-time*.9),6.);gl_FragColor=vec4(mix(air,vec3(1.),c),.25+.75*c);}`
      })
    )
    orbit.rotation.set(1.25, 0.32, 0)
    const group = new Group()
    group.add(glow, body, orbit)
    group.visible = false
    return { group, body, orbit, uniforms, look }
  })
}

// The surface of a planet is many layers of noise. It is worked out once, onto a map, instead of for every pixel of every frame.
function paint(renderer, orbs, size) {
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  for (const { look, uniforms } of orbs) {
    const map = new WebGLRenderTarget(size, size / 2, { depthBuffer: false, wrapS: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearFilter })
    const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      depthTest: false, depthWrite: false, blending: NoBlending,
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `varying vec2 v;${noise}
void main(){float time=0.,night=0.;vec2 a=vec2((v.x-.5)*6.2831853,(v.y-.5)*3.1415927);vec3 q=vec3(cos(a.x)*cos(a.y),sin(a.y),sin(a.x)*cos(a.y)),base;${look}
 gl_FragColor=vec4(sqrt(clamp(base,0.,1.)),night);}`
    }))
    sheet.frustumCulled = false
    const scene = new Scene()
    scene.add(sheet)
    renderer.setRenderTarget(map)
    renderer.render(scene, flat)
    renderer.setRenderTarget(null)
    sheet.geometry.dispose()
    sheet.material.dispose()
    uniforms.skin.value = map.texture
  }
}

export function createWorld(sections, { mobile, pointer }) {
  const ids = sections.map(s => s.id)
  const scene = new Scene()
  const camera = new PerspectiveCamera(48, 1, 0.1, 60)
  camera.position.z = CAMERA_Z
  const uniforms = {
    time: { value: 0 },
    mixer: { value: 0 },
    bright: { value: 1 },
    size: { value: 1 },
    warp: { value: 0 },
    travel: { value: 0 },
    ptr: { value: [99, 99] },
    burst: { value: [0, 0] },
    burstAge: { value: 2 },
    tint: { value: new Color(0.3, 0.95, 0.68) },
    live: { value: [0, 0, 0, 0] },
    ell: { value: ellipses.origin }
  }
  const swarm = cloud(mobile ? 2400 : 7600, uniforms)
  const orbs = planets(mobile ? 14 : 28)
  scene.add(crystals(mobile ? 18 : 48, uniforms), streaks(mobile ? 60 : 200, uniforms), swarm.points, ...orbs.map(o => o.group))

  // Drifting mist, drawn small a few times a second and stretched: it has no detail to lose.
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const small = new WebGLRenderTarget(160, 100, { magFilter: LinearFilter, minFilter: LinearFilter, depthBuffer: false })
  const quad = (fragmentShader, extra) => {
    const s = new Scene()
    const vertexShader = `varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`
    const m = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...uniforms, ...extra }, vertexShader, fragmentShader }))
    m.frustumCulled = false
    s.add(m)
    return s
  }
  const mist = quad(`uniform float time,travel;uniform vec3 tint;varying vec2 v;${noise}
void main(){vec3 p=vec3(v*vec2(3.,2.2)+vec2(time*.02,travel*.35),time*.03);float f=fbm(p)+.35*fbm(p*2.);
 float band=exp(-3.4*abs(v.y-.42-(v.x-.5)*.3+f*.3-.2));
 vec3 c=vec3(.0022,.0036,.0032)+mix(vec3(.006,.045,.038),tint*.075,v.x)*f*f*band*1.1;
 // Stored as square roots: eight bits are too few for tones this dark.
 gl_FragColor=vec4(sqrt(c),1.);}`)
  const sheet = quad(`uniform sampler2D map;varying vec2 v;${noise}
void main(){vec3 c=texture2D(map,v).rgb+(hash(gl_FragCoord.xy)-.5)*.012;vec2 d=(v-.5)*1.42;c*=1.-.2*smoothstep(.54,1.,length(d));gl_FragColor=vec4(c*c,1.);
 #include <colorspace_fragment>
}`, { map: { value: small.texture } })

  const signal = createSignal({ mobile, uniforms })
  let centres = [],
    view = { w: 1, h: 1 }
  const orbNodes = [...document.querySelectorAll('.orb')]
  const ringNode = document.querySelector('.ring')
  const measure = () => {
    // Each chapter owns the middle of its scroll range.
    centres = sections.map(s => s.offsetTop + s.offsetHeight / 2 - innerHeight / 2)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    const h = 2 * CAMERA_Z * Math.tan((camera.fov * Math.PI) / 360)
    view = { w: h * camera.aspect, h }
    signal.measure(view)
  }
  const toWorld = (x, y) => [(x / innerWidth - 0.5) * view.w, (0.5 - y / innerHeight) * view.h]

  const spin = { x: 0, y: 0, vx: 0, vy: 0 }
  let burstAt = -9,
    clock = 0,
    lastY = scrollY,
    speed = 0,
    misted = -1,
    at = 0,
    arrived = 0
  const pose = [0, 0, 1, 1, 0]
  const tints = { origin: [0.3, 0.95, 0.68], problem: [0.95, 0.6, 0.5], research: [0.35, 0.95, 0.85], roadmap: [0.55, 0.62, 1], milestones: [0.62, 0.55, 1], agi: [0.35, 0.85, 1], asi: [0.72, 0.6, 1], agsi: [0.42, 1, 0.74], now: [0.6, 1, 0.8], universe: [0.62, 0.75, 1], mind: [0.35, 0.85, 1], work: [1, 0.82, 0.5], city: [1, 0.78, 0.45], income: [0.5, 1, 0.7], team: [0.35, 0.8, 1], invest: [0.4, 1, 0.72] }
  const tintOf = id => tints[id] ?? tints.origin

  function update(time) {
    const step = Math.min(0.1, Math.max(0.001, time - clock))
    clock = time
    const y = scrollY
    speed += ((y - lastY) / innerHeight / step - speed) * 0.12
    lastY = y
    let i = 0
    while (i < centres.length - 2 && y > centres[i + 1]) i++
    const raw = Math.min(1, Math.max(0, (y - centres[i]) / (centres[i + 1] - centres[i])))
    at = i + raw
    // A shape holds while its chapter is read and changes on the way to the next one.
    const mixer = Math.min(1, Math.max(0, (raw - 0.28) / 0.44))
    const a = ids[i],
      b = ids[i + 1]
    swarm.show(a, b)
    const eased = mixer * mixer * (3 - 2 * mixer)
    for (let k = 0; k < 5; k++) pose[k] = poses[a][k] + (poses[b][k] - poses[a][k]) * eased
    const m1 = motions[a] ?? STILL,
      m2 = motions[b] ?? STILL
    for (let k = 0; k < 4; k++) uniforms.live.value[k] = m1[k] + (m2[k] - m1[k]) * eased
    uniforms.ell.value = ellipses[a] ?? ellipses[b] ?? ellipses.origin
    // A finished shape announces itself with a wave from its centre.
    const chapter = mixer === 1 ? i + 1 : mixer === 0 ? i : arrived
    if (chapter !== arrived) {
      arrived = chapter
      uniforms.burst.value = [poses[ids[chapter]][0], poses[ids[chapter]][1]]
      burstAt = time
    }
    signal.update(time, { from: a, to: b, eased, pointer, gap: (0.5 - (sections[i + 1].offsetTop - y) / innerHeight) * view.h, view })
    let [px, py, scale] = pose
    const narrow = Math.min(1, camera.aspect / 1.5)
    px *= narrow
    scale *= 0.45 + 0.55 * narrow
    // The loop particles sit on the ring drawn in the page.
    const loop = a === 'research' ? 1 - eased : b === 'research' ? eased : 0
    if (loop > 0) {
      const box = ringNode.getBoundingClientRect()
      const [rx, ry] = toWorld(box.left + box.width / 2, box.top + box.height / 2)
      // The untransformed width: the box of a turning square grows and shrinks.
      const size = (((ringNode.offsetWidth * (ringNode.dataset.zoom ?? 1)) / innerWidth) * view.w) / 4.6
      px += (rx - px) * loop
      py += (ry - py) * loop
      scale += (size - scale) * loop
    }
    spin.vx *= 0.95
    spin.vy *= 0.95
    spin.x += spin.vx
    spin.y = Math.max(-0.7, Math.min(0.7, spin.y + spin.vy)) * 0.985
    const mesh = swarm.points
    // One flight through the whole page: the shape that is left passes the camera, the next one comes from far away. Half way,
    // where the one becomes the other, both are dark.
    const flies = b === 'response' ? 0 : 1 - loop
    mesh.position.set(px, py, flies * (eased < 0.5 ? 7 * (2 * eased) ** 2 : -16 * (2 - 2 * eased) ** 2))
    mesh.scale.setScalar(scale)
    mesh.rotation.y = Math.sin(time * 0.18) * 0.28 * (1 - loop) * Math.min(1, pose[4] * 4) + spin.x + (pointer.x - 0.5) * 0.35 * (1 - loop)
    if (pose[4] > 1) mesh.rotation.y += time * 0.1
    mesh.rotation.x = spin.y + (pointer.y - 0.5) * 0.18
    mesh.rotation.z = loop * time * 0.12

    const t1 = tintOf(a),
      t2 = tintOf(b)
    uniforms.tint.value.setRGB(...t1.map((v, k) => v + (t2[k] - v) * eased))
    uniforms.time.value = time
    uniforms.mixer.value = mixer
    const dark = 1 - Math.min(1, Math.abs(2 * eased - 1) * 1.7)
    uniforms.bright.value = pose[3] * (0.2 + 0.8 * narrow) * (1 - dark * dark * (3 - 2 * dark) * flies)
    uniforms.travel.value = at * 1.6
    uniforms.warp.value = Math.min(1.4, Math.abs(speed) * 0.35)
    uniforms.burstAge.value = time - burstAt
    const [mx, my] = toWorld(pointer.x * innerWidth, pointer.y * innerHeight)
    const smooth = uniforms.ptr.value
    smooth[0] += (mx - smooth[0]) * 0.12
    smooth[1] += (my - smooth[1]) * 0.12

    const near = Math.abs(at - ids.indexOf('roadmap')) < 1
    camera.position.x += ((pointer.x - 0.5) * 0.9 - camera.position.x) * 0.05
    camera.position.y += ((0.5 - pointer.y) * 0.55 - camera.position.y) * 0.05
    camera.rotation.z = Math.max(-0.05, Math.min(0.05, speed * 0.012)) * (near ? 0 : 1)
    // Off-axis view: the plane of the page (z = 0) stays put, so shapes drawn over page elements never drift
    // off them, while everything nearer or farther shifts with the pointer.
    const m = camera.projectionMatrix.elements
    m[8] = (-m[0] * camera.position.x) / CAMERA_Z
    m[9] = (-m[5] * camera.position.y) / CAMERA_Z

    orbs.forEach((orb, k) => {
      orb.group.visible = false
      if (k < 3 ? !near : i < centres.length - 2) return
      const box = orbNodes[k].getBoundingClientRect()
      if (box.bottom < -80 || box.top > innerHeight + 80) return
      orb.group.visible = true
      const [ox, oy] = toWorld(box.left + box.width / 2, box.top + box.height / 2)
      orb.group.position.set(ox, oy, 0)
      orb.group.scale.setScalar(((box.width / innerWidth) * view.w) / 2)
      orb.body.rotation.y = time * (0.16 + k * 0.05) + spin.x * 2
      orb.body.rotation.x = 0.25 + spin.y
      orb.orbit.rotation.z = time * 0.2
      orb.uniforms.time.value = time
    })
  }

  function render(renderer, time, full) {
    update(time)
    if (full) signal.heavy(time, { pointer, view })
    uniforms.size.value = renderer.domElement.height * 0.026
    renderer.autoClear = false
    if (time - misted > 0.1) {
      misted = time
      renderer.setRenderTarget(small)
      renderer.render(mist, flat)
      renderer.setRenderTarget(null)
    }
    renderer.render(sheet, flat)
    renderer.render(scene, camera)
    if (signal.on()) renderer.render(signal.scene, camera)
  }

  return {
    camera,
    scene,
    measure,
    scenes: [scene, signal.scene, sheet], // the mist is turned as part of the sheet that shows it
    share: swarm.share,
    // Everything a later chapter needs is made here, so no scroll ever waits for it: programs, planet maps, shapes, and one
    // small frame of each scene, because drivers finish their work only at the first drawing.
    async compile(renderer) {
      paint(renderer, orbs, mobile ? 256 : 512)
      swarm.show(ids[0], ids[1])
      for (const orb of orbs) orb.group.visible = true
      await Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(signal.scene, camera)])
      const tiny = new WebGLRenderTarget(8, 8)
      renderer.setRenderTarget(tiny)
      for (const s of [scene, signal.scene]) renderer.render(s, camera)
      renderer.setRenderTarget(null)
      tiny.dispose()
      for (const orb of orbs) orb.group.visible = false
    },
    prepare() {
      const left = [...ids]
      const next = () => {
        swarm.prepare(left.shift())
        if (left.length) (window.requestIdleCallback ?? setTimeout)(next)
      }
      next()
    },
    // A drag on empty space turns the shape and lets it coast.
    drag(dx, dy) {
      spin.vx = dx * 0.0032
      spin.vy = dy * 0.0024
    },
    pulse(x, y) {
      uniforms.burst.value = toWorld(x, y)
      burstAt = clock
    },
    moving: () => Math.abs(speed) > 0.02 || clock - burstAt < 1.2 || Math.abs(spin.vx) > 0.0005,
    render: (renderer, time) => render(renderer, time),
    // The page's heaviest frame, whatever chapter is open: space.js times it to choose how much to draw.
    heavy: (renderer, time) => render(renderer, time, true)
  }
}
