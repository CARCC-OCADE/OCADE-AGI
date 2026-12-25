// The sound of the page, made in the browser note by note: nothing is downloaded. Soft glass for the pointer, a bell for each
// chapter and a quiet chord underneath, all from one scale and in one room, so whatever sounds together fits together.
// Browsers allow sound only after the first click, tap or key; until then the page is silent. The choice is remembered.
const KEY = 'sound'
const CHORD = 0.05 // how loud the background is
const SCALE = [0, 2, 4, 7, 9] // five notes that never clash
const note = (step, octave = 0) => 220 * 2 ** ((SCALE[((step % 5) + 5) % 5] + 12 * (Math.floor(step / 5) + octave)) / 12)

export function mountSound(button, sections) {
  let on = true, audio, out, room, chord
  try {
    on = localStorage.getItem(KEY) !== 'off'
  } catch {}
  const show = () => {
    button.setAttribute('aria-pressed', on)
    button.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on')
    button.title = on ? 'Sound is on' : 'Sound is off'
  }

  function build() {
    audio = new (window.AudioContext ?? window.webkitAudioContext)({ latencyHint: 'interactive' })
    const { sampleRate } = audio
    out = audio.createGain()
    out.gain.value = 0.8 // nothing sounds yet, and the first note must not be faded in
    // Evens out several sounds at once, so nothing is ever loud.
    const limit = audio.createDynamicsCompressor()
    limit.threshold.value = -16
    limit.ratio.value = 6
    out.connect(limit).connect(audio.destination)
    // A large, soft room: noise that dies away, different on each side and darker toward its end.
    const tail = audio.createBuffer(2, sampleRate * 2, sampleRate)
    for (let side = 0; side < 2; side++) {
      const data = tail.getChannelData(side)
      let soft = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length
        soft += ((Math.random() * 2 - 1) - soft) * (0.65 - 0.55 * t)
        data[i] = soft * (1 - t) ** 3.2 * Math.min(1, i / 400)
      }
    }
    room = audio.createConvolver()
    room.buffer = tail
    const wet = audio.createGain()
    wet.gain.value = 0.85
    room.connect(wet).connect(out)
    // The chord: six slow voices, each wandering a little, behind a filter that opens and closes like breath.
    chord = audio.createGain()
    chord.gain.value = 0
    chord.gain.setTargetAtTime(CHORD, audio.currentTime + 0.3, 1.4) // it comes in slowly, after the first note
    const filter = audio.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 520
    const breath = audio.createOscillator(), depth = audio.createGain()
    breath.frequency.value = 0.055
    depth.gain.value = 210
    breath.connect(depth).connect(filter.frequency)
    breath.start()
    for (const [i, step] of [-10, -7, -5, -3, 0, 2].entries()) {
      const voice = audio.createOscillator(), level = audio.createGain(), side = audio.createStereoPanner()
      voice.type = i < 2 ? 'sine' : 'triangle'
      voice.frequency.value = note(step)
      voice.detune.value = (i % 2 ? 1 : -1) * 4
      level.gain.value = i < 2 ? 0.5 : 0.22
      side.pan.value = (i / 5) * 1.4 - 0.7
      voice.connect(level).connect(side).connect(filter)
      voice.start()
    }
    filter.connect(chord)
    chord.connect(out)
    chord.connect(room)
  }
  // A struck glass: a clear tone, a faint higher one that fades sooner, and the room.
  function strike(frequency, { level = 0.1, length = 0.5, pan = 0, wet = 0.5, attack = 0.004, delay = 0 } = {}) {
    if (!on || !audio) return
    // The very first click is what wakes the sound; it is played as soon as the browser has let it start.
    if (audio.state !== 'running') {
      const asked = performance.now(), again = arguments
      return void audio.resume().then(() => performance.now() - asked < 400 && strike(...again)).catch(() => {})
    }
    const t = audio.currentTime + 0.012 + delay // a moment ahead, or a busy computer would cut off the start
    const side = audio.createStereoPanner(), send = audio.createGain()
    side.pan.value = Math.max(-0.8, Math.min(0.8, pan))
    send.gain.value = wet
    side.connect(out)
    side.connect(send).connect(room)
    for (const [ratio, share, life] of [[1, 1, 1], [2.756, 0.18, 0.4], [5.404, 0.06, 0.2]]) {
      const tone = audio.createOscillator(), gain = audio.createGain()
      tone.frequency.value = frequency * ratio
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(level * share, t + attack)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + length * life)
      tone.connect(gain).connect(side)
      tone.start(t)
      tone.stop(t + attack + length * life + 0.05)
    }
    setTimeout(() => side.disconnect(), (delay + length + 0.4) * 1000)
  }
  const across = event => (event.clientX / innerWidth) * 1.4 - 0.7

  const wake = () => {
    if (!on) return
    if (!audio) build()
    if (audio.state !== 'running') audio.resume().catch(() => {})
    out.gain.cancelScheduledValues(audio.currentTime)
    out.gain.setTargetAtTime(0.8, audio.currentTime, 0.015)
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, event => event.target !== button && !button.contains(event.target) && wake(), { passive: true })
  button.onclick = () => {
    on = !on
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off')
    } catch {}
    show()
    if (on) {
      wake()
      setTimeout(() => [0, 2, 4].forEach((s, i) => strike(note(s, 1), { delay: i * 0.07, length: 0.9 })), 60)
    } else if (audio) {
      out.gain.cancelScheduledValues(audio.currentTime)
      out.gain.setTargetAtTime(0, audio.currentTime, 0.06)
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (audio && on) document.hidden ? audio.suspend() : audio.resume()
  })

  // Passing over something that can be pressed: each has its own note, by its place on the screen.
  const PRESS = 'a, button, summary, input, .orb'
  let over = null, quiet = 0
  addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return
    const target = event.target.closest(PRESS + ', .glass')
    if (target === over) return
    over = target
    const now = performance.now()
    if (!target || now - quiet < 70) return
    quiet = now
    const step = Math.round((1 - event.clientY / innerHeight) * 9), press = target.matches(PRESS)
    strike(note(step, 1), { level: press ? 0.045 : 0.018, length: press ? 0.28 : 0.4, pan: across(event), wet: 0.35 })
  }, { passive: true })
  addEventListener('pointerdown', event => {
    const press = event.target.closest(PRESS)
    strike(note(press ? 5 : 0, 0), { level: press ? 0.13 : 0.06, length: 0.5, pan: across(event) })
    if (press) strike(note(7, 1), { level: 0.06, length: 0.8, pan: across(event), delay: 0.055 })
  }, { passive: true })
  // Each chapter arrives with two notes of its own.
  let here = sections[0]
  const arrive = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || target === here) continue
      here = target
      const i = sections.indexOf(target)
      strike(note(i % 7, 0), { level: 0.075, length: 2.4, attack: 0.03, wet: 0.9, pan: -0.3 })
      strike(note((i % 7) + 2, 1), { level: 0.03, length: 2, attack: 0.05, wet: 1, pan: 0.35, delay: 0.12 })
    }
  }, { rootMargin: '-49% 0px -49% 0px' })
  for (const section of sections) arrive.observe(section)
  // The programs of the page speak too: `sound` with a step of the scale (live.js, universe.js).
  document.addEventListener('sound', ({ detail }) => strike(note(detail.step, detail.octave ?? 1), { level: detail.level ?? 0.04, length: detail.length ?? 0.6, wet: 0.7, pan: detail.pan ?? 0.3 }))
  show()
}
