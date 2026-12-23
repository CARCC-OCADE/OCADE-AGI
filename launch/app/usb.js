// An Android phone by USB cable: live screen, touch and typing, and the same screen as a readable list. Always shows
// that the phone is being controlled, with Pause and Stop.

const VERSION = new URL(document.querySelector('script[src*="/app.js"]')?.src || location.href).searchParams.get('v') || ''
const load = () => import(/* @vite-ignore */ '/app-usb.js?v=' + VERSION)
let phone // stays connected while the person looks at other pages
let paused = false

export function usbPage(root, ctx) {
  const { el, say } = ctx
  const button = (text, onclick, cls = 'btn small', extra = {}) => el('button', { type: 'button', className: cls, textContent: text, onclick, ...extra })
  root.append(el('div', { className: 'page-head' }, el('p', { className: 'muted', textContent: 'Control an Android phone from this browser. Nothing is installed on the phone, and its screen never leaves this computer.' })))
  if (!('usb' in navigator) && !globalThis.__ocadePhone) {
    return root.append(el('div', { className: 'empty-state' }, el('strong', { textContent: 'This browser cannot use USB' }), el('p', { textContent: 'Open this page in Chrome or Edge on a computer. Or connect the phone by signing in on it: then no cable is needed.' }),
      el('a', { className: 'btn small primary', href: '#/devices', textContent: 'Connect by signing in' })))
  }
  const box = el('div')
  root.append(box)
  const start = () => {
    const go = button('Choose phone', async () => {
      go.disabled = true
      go.replaceChildren(el('span', { className: 'spinner' }), 'Connecting')
      try {
        const adb = await load()
        const device = globalThis.__ocadePhone || (await adb.choose())
        if (!device) return start()
        say('Look at the phone and select Allow.')
        phone = await adb.connect(device)
        paused = false
        show()
      } catch (e) {
        start()
        say(/busy|claim|in use|used by/i.test(e.message + e.name) ? 'Another program is using this phone. Close Android Studio or any ADB tool, then try again.' : 'The phone did not connect. Unlock it, check the cable and that USB debugging is on, then try again.')
      }
    }, 'btn primary')
    box.replaceChildren(el('ol', { className: 'steps' }, ...['On the phone open Settings, About phone, and tap Build number seven times. This turns on Developer options.', 'In Settings, System, Developer options, turn on USB debugging.', 'Plug the phone into this computer and unlock it.', 'Select Choose phone below, pick the phone, then select Allow on the phone.'].map(textContent => el('li', { textContent }))),
      el('p', { className: 'banner', textContent: 'USB debugging gives this computer full control of the phone. Turn it off again when you are done.' }), el('div', { className: 'row' }, go))
  }
  const show = () => {
    const canvas = el('canvas', { className: 'phone-screen', tabIndex: 0, ariaLabel: 'Phone screen. Click to tap, drag to swipe, or type.' })
    const list = el('div', { className: 'phone-elements', role: 'list', ariaLabel: 'On the screen now' })
    const state = el('strong', { textContent: `Controlling ${phone.name}` })
    let size = { w: 1080, h: 2400 }
    // One after another, so Enter never overtakes the text before it.
    let queue = Promise.resolve()
    const act = work => {
      if (paused) return say('Paused. Select Resume to go on.')
      queue = queue.then(work).catch(e => say(e.message))
      return queue
    }
    const read = async () => {
      list.replaceChildren(el('div', { className: 'skeleton' }), el('div', { className: 'skeleton' }))
      try {
        const found = await phone.read()
        list.replaceChildren(...found.map(e => el('div', { role: 'listitem' }, el('button', { type: 'button', className: 'split-item', disabled: !e.pressable, onclick: () => act(async () => { await phone.tap(e.x, e.y); setTimeout(read, 700) }) },
          el('span', { textContent: e.label || (e.secret ? 'Password (type it on the phone)' : e.kind) }), el('small', { textContent: e.kind })))))
        if (!found.length) list.append(el('p', { className: 'muted', textContent: 'Nothing readable. Use the picture instead.' }))
      } catch { list.replaceChildren(el('p', { className: 'muted', textContent: 'The screen could not be read while it moves. Try again.' })) }
    }
    let down = null
    const at = e => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * size.w, ((e.clientY - r.top) / r.height) * size.h] }
    canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); down = [...at(e), performance.now()] }
    canvas.onpointerup = e => {
      if (!down) return
      const [x, y, t] = down
      const [x2, y2] = at(e)
      down = null
      const ms = performance.now() - t
      act(() => (Math.hypot(x2 - x, y2 - y) < 20 && ms < 400 ? phone.tap(x, y) : phone.swipe(x, y, x2, y2, ms)))
    }
    let typed = ''
    let timer
    const flush = () => { const text = typed; typed = ''; if (text) act(() => phone.type(text)) }
    canvas.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return
      const special = { Enter: 'enter', Backspace: 'delete', Escape: 'back' }[e.key]
      if (special) { e.preventDefault(); clearTimeout(timer); flush(); act(() => phone.key(special)) }
      else if (e.key.length === 1) { e.preventDefault(); typed += e.key; clearTimeout(timer); timer = setTimeout(flush, 120) }
    }
    const text = el('input', { id: 'phone-text', placeholder: 'Type here, then Send to phone', autocomplete: 'off' })
    const label = () => {
      pause.textContent = paused ? 'Resume' : 'Pause'
      state.textContent = paused ? `Paused: ${phone.name}` : `Controlling ${phone.name}`
    }
    const pause = button('Pause', () => {
      paused = !paused
      label()
      if (paused) phone.stopLive?.()
      else live()
    })
    const stop = async () => { const p = phone; phone = null; await p?.close().catch(() => {}); if (box.isConnected) start(); say('Stopped. The phone is no longer controlled.') }
    const live = async () => {
      try { phone.stopLive?.(); size = await phone.live(canvas, { onerror: () => say('The live picture stopped. The list on the right still works.') }); canvas.style.aspectRatio = `${size.w} / ${size.h}` } catch { say('The live picture could not start. Use the list instead.') }
    }
    box.replaceChildren(
      el('div', { className: 'control-bar', role: 'status' }, el('span', { className: 'agents-pulse', ariaHidden: 'true' }), state, pause, button('Stop', stop, 'btn small danger solid')),
      el('div', { className: 'phone-stage' }, el('div', {}, canvas,
        el('div', { className: 'row phone-keys' }, ...[['back', 'Back'], ['home', 'Home'], ['recents', 'Recent apps']].map(([k, label]) => button(label, () => act(() => phone.key(k))))),
        el('form', { className: 'toolbar', onsubmit: e => { e.preventDefault(); act(async () => { await phone.type(text.value); text.value = '' }) } }, el('label', { className: 'sr', htmlFor: 'phone-text', textContent: 'Text to type' }), text, el('button', { className: 'btn small', textContent: 'Send to phone' }))),
      el('section', { className: 'section' }, el('div', { className: 'row between' }, el('h2', { textContent: 'On the screen now' }), button('Read again', read)), list)))
    label()
    if (!paused) live()
    read()
    addEventListener('hashchange', () => phone?.stopLive?.(), { once: true }) // no picture is taken while this page is closed
    const here = phone
    here.gone.then(() => {
      if (phone !== here) return
      phone = null
      if (box.isConnected) start()
      say('The phone was unplugged. It is no longer controlled.')
    })
  }
  phone ? show() : start()
}
