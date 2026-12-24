// Speaking to OCADE and hearing it: voice input for the message box, read aloud, and the hands-free conversation.
import { prefs } from './store.js'

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition

/** OCADE speaks with a female voice when the browser has one for this language. */
const FEMALE = /female|woman|samantha|victoria|karen|moira|tessa|fiona|zira|aria|jenny|sonia|libby|natasha|hazel|susan|serena|allison|ava|nova|emma|joanna|salli|kendra|heera|veena/i
export function spoken(text) {
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' code block ').replace(/[#*_`>|]/g, ''))
  const lang = (document.documentElement.lang || navigator.language || 'en').slice(0, 2).toLowerCase()
  const voices = speechSynthesis.getVoices().filter(v => v.lang?.toLowerCase().startsWith(lang))
  u.voice = voices.find(v => FEMALE.test(v.name) && v.localService === false) || voices.find(v => FEMALE.test(v.name)) || voices[0] || null
  u.pitch = 1.05
  u.rate = Number(prefs().voiceRate) || 1.02
  return u
}
if ('speechSynthesis' in globalThis) speechSynthesis.getVoices() // starts loading the list early

// One microphone: dictation in any box and the hands-free conversation never listen at the same time.
let listening = null

/** Voice input for a message box: the browser's speech recognition (often a cloud service, so online only). */
export function mountDictation({ mic, box, say, heard, saved }) {
  let mine = null
  mic.onclick = () => {
    if (listening) return listening.stop()
    if (!navigator.onLine) return say('Voice input needs the internet in this browser.')
    const rec = (mine = listening = new Recognition())
    rec.lang = navigator.language
    rec.interimResults = true
    const start = box.value
    rec.onresult = e => {
      if (mine !== rec) return
      box.value = (start ? start + ' ' : '') + [...e.results].map(r => r[0].transcript).join('')
      heard()
    }
    rec.onerror = e => mine === rec && say(e.error === 'not-allowed' ? 'Allow microphone access to use voice input.' : 'Voice input stopped.')
    rec.onend = () => {
      if (listening === rec) listening = null
      mic.setAttribute('aria-pressed', 'false')
      if (mine !== rec) return
      mine = null
      saved()
    }
    mic.setAttribute('aria-pressed', 'true')
    rec.start()
  }
  /** The text was sent or another chat opened: words still on their way belong to neither. */
  const stop = () => {
    const rec = mine
    mine = null
    rec?.abort()
  }
  return { can: Boolean(Recognition), stop }
}

export function mountVoice({ state, $, say, send, changed }) {
  // Voice conversation (as ChatGPT's voice mode and Grok's voice): OCADE listens, answers aloud, then listens
  // again, hands-free, until the person presses the button again or says nothing.
  function listenOnce(overSpeech = false) {
    if (!state.talk || listening) return
    const rec = (listening = new Recognition())
    rec.lang = navigator.language
    let heard = ''
    rec.onresult = e => {
      heard = [...e.results].map(r => r[0].transcript).join('').trim()
      if (heard && speechSynthesis.speaking) speechSynthesis.cancel()
    }
    rec.onerror = e => {
      if (e.error === 'not-allowed') say('Allow microphone access to talk with OCADE.')
      stopTalk()
    }
    rec.onend = () => {
      listening = null
      if (!state.talk) return
      if (!heard && overSpeech) return speechSynthesis.speaking ? listenOnce(true) : listenOnce()
      if (!heard) return stopTalk('Voice conversation ended.')
      setTalkStatus('Thinking…')
      // In OCADE Control a spoken sentence is a command for the computer: it becomes a task right away.
      if (state.mode === 'control') return send(heard).then(() => speakThenListen('On it. Tell me the next thing whenever you like.'))
      send(heard)
    }
    if (!overSpeech) setTalkStatus('Listening…')
    rec.start()
  }
  // Barge-in: OCADE listens while it speaks, so the person can interrupt as in a real conversation; the moment
  // words are heard, it stops talking and takes the new turn.
  function speakThenListen(text) {
    const u = spoken(text)
    u.lang = document.documentElement.lang
    u.onend = u.onerror = () => { if (!listening) listenOnce() }
    setTalkStatus('Speaking… (talk to interrupt)')
    speechSynthesis.speak(u)
    listenOnce(true)
  }
  function setTalkStatus(text) {
    $('#talk').title = text
    $('#status').textContent = text
  }
  function stopTalk(message) {
    state.talk = false
    listening?.abort()
    speechSynthesis.cancel()
    $('#talk').setAttribute('aria-pressed', 'false')
    changed()
    $('#status').textContent = ''
    if (message) say(message)
  }
  $('#talk').onclick = () => {
    if (state.talk) return stopTalk('Voice conversation ended.')
    if (!navigator.onLine) return say('Voice conversation needs the internet in this browser.')
    state.talk = true
    $('#talk').setAttribute('aria-pressed', 'true')
    changed()
    listenOnce()
  }
  return { speakThenListen }
}
