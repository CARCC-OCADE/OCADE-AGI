import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
  DoubleSide,
  Group
} from 'three'
import { createWorld } from './world.js'

// Coordinates in the artwork's 836 × 470.5 design space. The front surface
// of each volume receives the same camera projection as the backdrop.
const W = 836,
  H = 470.5
const noise = `
float hash(vec2 p) {
 vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float noise(vec2 p) {
 vec2 i=floor(p), f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
            mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}`
const uvVertex = `varying vec2 v;
void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
// Every scene paints an opaque full-frame plate, so an opaque drawing buffer
// looks identical and lets the compositor skip blending the canvas.
function renderer() {
  const r = new WebGLRenderer({ alpha: false, antialias: false, powerPreference: 'low-power' })
  r.domElement.setAttribute('aria-hidden', 'true')
  return r
}
function project(geometry, x, y) {
  const p = geometry.attributes.position,
    uv = geometry.attributes.uv
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + x) / W, 1 - (y - p.getY(i)) / H)
  return geometry
}
// Elliptical cross sections along the forearm, palm, thumb and fingers.
function limb(rows) {
  const vertices = [],
    indices = [],
    sides = 24
  rows.forEach(([x, top, bottom, depth], i) => {
    for (let j = 0; j < sides; j++) {
      const t = (j * 2 * Math.PI) / sides
      vertices.push(x, -(top + bottom + (bottom - top) * Math.cos(t)) * 0.5, Math.sin(t) * depth)
      if (!i) continue
      const a = i * sides + j,
        b = i * sides + ((j + 1) % sides)
      indices.push(a, b, a - sides, b, b - sides, a - sides)
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((vertices.length / 3) * 2), 2))
  g.setIndex(indices)
  return project(g, 0, 0)
}
function hand(material) {
  const group = new Group()
  const profiles = [
    [
      [387, 333, 350, 4],
      [435, 312, 370, 18],
      [486, 303, 389, 33],
      [531, 306, 388, 36],
      [593, 302, 390, 39],
      [635, 286, 407, 48],
      [682, 303, 456, 55],
      [704, 322, 480, 59],
      [761, 347, 505, 64],
      [844, 367, 524, 73]
    ],
    [
      [544, 293, 305, 5],
      [554, 279, 314, 16],
      [582, 276, 321, 22],
      [606, 279, 334, 28],
      [632, 263, 347, 33],
      [660, 266, 354, 30],
      [678, 290, 358, 20]
    ],
    [
      [321, 255, 260, 2],
      [333, 247, 280, 9],
      [350, 255, 303, 13],
      [380, 283, 331, 14],
      [419, 305, 353, 14],
      [470, 322, 352, 12]
    ],
    [
      [357, 262, 267, 3],
      [370, 258, 287, 12],
      [389, 271, 310, 12],
      [407, 294, 327, 13],
      [461, 315, 337, 10]
    ],
    [
      [397, 278, 282, 3],
      [412, 273, 299, 12],
      [433, 289, 311, 12],
      [465, 301, 324, 12],
      [491, 313, 337, 8]
    ],
    [
      [332, 275, 280, 3],
      [345, 270, 305, 10],
      [373, 290, 329, 14],
      [401, 315, 351, 16],
      [450, 330, 365, 14]
    ],
    [
      [360, 298, 303, 4],
      [375, 293, 328, 13],
      [391, 302, 356, 14],
      [426, 321, 370, 20],
      [478, 337, 381, 16]
    ]
  ]
  profiles.forEach(rows => group.add(new Mesh(limb(rows), material)))
  return group
}
function particles(uniforms, count) {
  const geometry = new BufferGeometry(),
    seeds = []
  for (let i = 0; i < count; i++) seeds.push(Math.random(), Math.random(), Math.random())
  geometry.setAttribute('position', new Float32BufferAttribute(seeds, 3))
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: `uniform float time,phase;uniform vec2 pointer;
 varying float light;
 void main(){
  float a=position.x*6.2831853;
  float seed=position.z;
  float wave=sin(time*(.6+seed)+a*13.);
   float rise=smoothstep(seed*.58,seed*.58+.42,phase);
   vec2 p=vec2(540.,-162.)+vec2(cos(a),sin(a))*sqrt(position.y)*111.;
   p+=vec2(sin(time+a*17.)*(2.+34.*rise),rise*(160.+100.*seed)+wave*2.);
   light=(.65+.34*wave)*(smoothstep(.0,.1,rise)*(1.-rise)+step(.98,seed)*.75);
  vec2 d=p-pointer;
  p+=d*exp(-dot(d,d)*.00038)*.7;
  gl_PointSize=1.+seed*2.;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,180.,1.);
 }`,
    fragmentShader: `varying float light;
 void main(){gl_FragColor=vec4(1.,.78,.94,light*(1.-smoothstep(.08,.5,length(gl_PointCoord-.5))));}`
  })
  const points = new Points(geometry, mat)
  points.frustumCulled = false
  return points
}

function buildHero(texture, uniforms, mobile) {
  const scene = new Scene()
  const plate = new Mesh(
    new PlaneGeometry(W, H),
    new ShaderMaterial({
      uniforms: { ...uniforms, plate: { value: texture } },
      vertexShader: uvVertex,
      fragmentShader: `uniform sampler2D plate;uniform float phase,time;varying vec2 v;
  void main(){
   vec2 p=v*vec2(836.,470.5)-vec2(540.,308.5);
   float r=length(p);
   vec3 rgb=texture2D(plate,v).rgb;
   vec3 sky=vec3(.006,.03,.024)*(.9+.1*sin(time));
   float fading=(1.-smoothstep(112.,155.,r))*smoothstep(.0,.17,phase);
   gl_FragColor=vec4(mix(rgb,sky,fading),1.);
   #include <colorspace_fragment>
  }`
    })
  )
  plate.position.set(W / 2, -H / 2, -120)
  const globe = new Mesh(
    project(new SphereGeometry(111.3, 64, 40), 540, 162),
    new ShaderMaterial({
      uniforms: { ...uniforms, plate: { value: texture } },
      vertexShader: uvVertex,
      fragmentShader: `uniform sampler2D plate;uniform float phase,time;varying vec2 v;
  ${noise}
  void main(){
   float edge=noise(v*43.)*.24+noise(v*140.)*.14+(v.y-.41)*1.15;
   float cut=phase*1.06;
   if(edge<cut)discard;
   vec3 rgb=texture2D(plate,v).rgb;
   rgb+=vec3(.36,.95,.76)*(1.-smoothstep(0.,.026,edge-cut));
   rgb+=vec3(.004,.03,.022)*(.5+.5*sin(time*1.2))*noise(v*40.+time*.12);
   gl_FragColor=vec4(rgb,1.);
   #include <colorspace_fragment>
  }`
    })
  )
  globe.position.set(540, -162, 1)
  const arm = hand(new MeshBasicMaterial({ map: texture, side: DoubleSide }))
  scene.add(plate, arm, globe, particles(uniforms, mobile ? 1050 : 3800))
  return { scene, arm, globe }
}
function studio(texture) {
  const scene = new Scene(),
    material = new MeshBasicMaterial({ map: texture })
  function panel(x, y, w, h, z) {
    const mesh = new Mesh(project(new PlaneGeometry(w, h), x + w / 2, y + h / 2), material)
    mesh.position.set(x + w / 2, -y - h / 2, z)
    scene.add(mesh)
  }
  panel(0, 0, W, H, -120)
  for (const x of [38, 312, 747]) panel(x, 0, 15, 390, -55)
  panel(355, 223, 291, 154, 0)
  panel(0, 396, W, 76, 23)
  panel(668, 370, 44, 44, 38)
  const figure = new Mesh(
    limb([
      [150, 414, 471, 4],
      [169, 333, 471, 16],
      [192, 298, 471, 32],
      [232, 281, 471, 37],
      [249, 274, 471, 44],
      [317, 275, 471, 46],
      [374, 305, 471, 36],
      [420, 388, 417, 9]
    ]),
    material
  )
  figure.position.z = 45
  scene.add(figure)
  const head = new Mesh(project(new SphereGeometry(1, 36, 24).scale(46, 51, 42), 282, 231), material)
  head.position.set(282, -231, 85)
  scene.add(head)
  return scene
}
// Frames slower than this on average mean the GPU cannot keep up; the canvases then render fewer pixels
// instead of dropping frames. The hero is capped at 30 fps, so its limit is lower.
const SLOW_FRAME = 0.024
const SLOW_HERO = 0.04
const MIN_QUALITY = 0.5
export async function render(art, room, pointer) {
  const mobile = matchMedia('(max-width: 800px)').matches
  const sky = renderer(),
    stage = renderer()
  const camera = new OrthographicCamera(0, W, 0, -H, 1, 1200)
  camera.position.z = 500
  const uniforms = { time: { value: 0 }, phase: { value: 0 }, pointer: { value: [0, 0] } }
  const world = createWorld([...document.querySelectorAll('section')], { mobile, pointer })
  // Same-origin images load without CORS so the request matches the one the
  // stylesheet already made instead of downloading the image a second time.
  const loader = new TextureLoader().setCrossOrigin(undefined)
  // The stylesheet has already fetched the artwork as AVIF; drawing from the same file saves a second download.
  async function texture(name) {
    const seen = getComputedStyle(name === 'world' ? art : room).backgroundImage.match(/"([^"]+\.avif[^"]*)"/)?.[1]
    const t = await loader.loadAsync(seen ?? '/investor-assets/' + name + '.webp').catch(() => loader.loadAsync('/investor-assets/' + name + '.webp'))
    // Decode off the main thread, then upload once, before the first frame needs it.
    await t.image.decode?.().catch(() => {})
    t.colorSpace = SRGBColorSpace
    stage.initTexture(t)
    return t
  }
  const hero = buildHero(await texture('world'), uniforms, mobile)
  // Compile every program in parallel where the driver allows it, so the first
  // frames do not stall the main thread on shader linking.
  await Promise.all([world.compile(sky), stage.compileAsync(hero.scene, camera)])
  let night,
    current,
    last = 0
  const observer = new IntersectionObserver(
    entries => {
      if (entries[0].isIntersecting) {
        observer.disconnect()
        texture('studio').then(async t => {
          const scene = studio(t)
          await stage.compileAsync(scene, camera)
          night = scene
        })
      }
    },
    { rootMargin: '100%' }
  )
  observer.observe(room)
  // Without a graphics card the processor draws every pixel: start light instead of finding out the slow way.
  const gl = sky.getContext()
  const software = /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
  let quality = software ? MIN_QUALITY : 1
  function resize() {
    const ratio = Math.min(devicePixelRatio, mobile ? 1 : 1.25, 1800 / innerWidth) * quality
    sky.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio), false)
    world.measure()
    current = null
    last = 0
  }
  addEventListener('resize', resize)
  resize()
  // Rolling mean of the frame interval while a canvas is drawing.
  let previous = 0,
    mean = 1 / 60,
    watched = 0,
    calm = mobile || software
  function adapt(time, limit) {
    const step = time - previous
    previous = time
    // Ignore pauses (hidden tab, idle sky) so only sustained slowness counts.
    if (step <= 0 || step > 0.6) return
    mean += (step - mean) * Math.min(0.5, step * 3)
    watched += step
    if (watched < 1.5 || mean < limit || (calm && quality <= MIN_QUALITY)) return
    // First give up the extra frames of a drifting scene, then resolution.
    if (calm) quality = Math.max(MIN_QUALITY, quality * 0.7)
    calm = true
    watched = 0
    mean = 1 / 60
    resize()
  }
  function fallback() {
    for (const node of [room, art]) node.classList.remove('live')
    stage.domElement.remove()
  }
  stage.domElement.addEventListener('webglcontextlost', fallback)
  let yaw = 0,
    pitch = 0,
    drawn = 0
  // Runs first in the ticker, before scroll and tween writes, so the layout
  // reads below never force a synchronous reflow.
  const draw = time => {
    if (document.hidden || stage.getContext().isContextLost()) return
    const rect = art.getBoundingClientRect()
    let target = rect.bottom > 0 ? art : null
    let covered = false
    if (!target && night) {
      const box = room.getBoundingClientRect()
      if (box.top < innerHeight && box.bottom > 0) target = room
      covered = box.top <= 0 && box.bottom >= innerHeight && !(room.style.opacity < 1)
    }
    uniforms.time.value = time
    // Behind the page: every frame, except that a phone or a slow computer draws half of them while the scene only drifts.
    if (!covered && time - last > (calm && !world.moving() ? 1 / 31 : 1 / 62)) {
      if (!target) adapt(time, calm ? SLOW_HERO : SLOW_FRAME)
      world.render(sky, time)
      // An opaque canvas is black until drawn, so it joins the page only once it holds a frame.
      if (!sky.domElement.isConnected) {
        document.querySelector('.sky').append(sky.domElement)
        document.body.classList.add('world')
      }
      last = time
    }
    if (!target) return
    // Both canvases are capped at 30 fps: the motion is slow, so the eye cannot tell, and the GPU idles half the time.
    if (time - drawn < 1 / 31) return
    drawn = time
    adapt(time, SLOW_HERO)
    if (current !== target) {
      fallback()
      const ratio = Math.min(devicePixelRatio, mobile ? 1 : 1.25) * quality
      const w = Math.min(1672, Math.round(target.clientWidth * ratio))
      stage.setSize(w, Math.round((w * H) / W), false)
      target.prepend(stage.domElement)
      target.classList.add('live')
      current = target
    }
    yaw += ((pointer.x - 0.5) * 0.11 - yaw) * 0.055
    pitch += ((pointer.y - 0.5) * 0.06 - pitch) * 0.055
    if (target === art) {
      art.style.opacity = art.dataset.fade ?? 1
      uniforms.pointer.value = [
        ((pointer.x * innerWidth - rect.left) * W) / rect.width,
        (-(pointer.y * innerHeight - rect.top) * H) / rect.height
      ]
      uniforms.phase.value = Number(art.dataset.dissolve || 0)
      hero.globe.rotation.y = yaw + 0.018 * Math.sin(time * 0.45)
      hero.arm.rotation.y = yaw
      hero.globe.rotation.x = pitch
      hero.arm.rotation.x = pitch * 0.5 + 0.01 * Math.sin(time * 0.78)
      stage.render(hero.scene, camera)
    } else {
      night.rotation.y = yaw + 0.015 * Math.sin(time * 0.38)
      night.rotation.x = pitch * 0.5 + 0.012 * Math.cos(time * 0.5)
      stage.render(night, camera)
    }
  }
  return { draw, world }
}
