// Interface language. The app is written in English; any other language is translated on demand and cached in
// this browser: first by the browser's own on-device translator when it has one (nothing leaves the device),
// else by OCADE's online model through the `translate` route. Text written by people (chats, file names, the
// message box) is never translated: only elements of the interface are, and anything under [data-no-translate].
// Right-to-left languages flip the whole layout through <html dir="rtl">.

export const LANGUAGES = [
  ['en', 'English'], ['hi', 'हिन्दी (Hindi)'], ['bn', 'বাংলা (Bengali)'], ['ta', 'தமிழ் (Tamil)'], ['te', 'తెలుగు (Telugu)'],
  ['mr', 'मराठी (Marathi)'], ['gu', 'ગુજરાતી (Gujarati)'], ['kn', 'ಕನ್ನಡ (Kannada)'], ['ml', 'മലയാളം (Malayalam)'], ['pa', 'ਪੰਜਾਬੀ (Punjabi)'],
  ['ur', 'اردو (Urdu)'], ['ar', 'العربية (Arabic)'], ['fa', 'فارسی (Persian)'], ['he', 'עברית (Hebrew)'],
  ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['it', 'Italiano'], ['nl', 'Nederlands'],
  ['ru', 'Русский'], ['uk', 'Українська'], ['pl', 'Polski'], ['tr', 'Türkçe'], ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Melayu'],
  ['vi', 'Tiếng Việt'], ['th', 'ไทย (Thai)'], ['zh', '中文 (Chinese)'], ['ja', '日本語 (Japanese)'], ['ko', '한국어 (Korean)'],
  ['sw', 'Kiswahili'], ['fil', 'Filipino']
]
// Languages whose interface text ships with the app, so they work offline and without an AI provider.
const BUNDLED = { hi: () => import('./lang/hi.js') }
const RTL = new Set(['ar', 'ur', 'fa', 'he'])
export const isRtl = code => RTL.has(code)
const english = code => LANGUAGES.find(([c]) => c === code)?.[1].replace(/^.*\((.*)\)$/, '$1') || code

// Each node keeps its English text, so switching back (or to a third language) starts from the original.
let original = new WeakMap()
const ATTRS = ['placeholder', 'title', 'aria-label']
let lang = 'en'
let cache = {}
let observer
let pending = new Set()
let timer

const skip = node => node.parentElement?.closest('[data-no-translate], script, style, textarea, code, pre, kbd, .msg, .history, .owner-user summary, .file-name')
const worth = text => /\p{L}{2}/u.test(text) && text.trim().length < 300 && !/\S@\S|https?:\/\//.test(text)

function collect(root) {
  const items = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (skip(n)) continue
    const base = original.get(n) ?? n.nodeValue
    if (!worth(base)) continue
    if (!original.has(n)) original.set(n, base)
    items.push([n, null, base.trim()])
  }
  for (const el of root.querySelectorAll?.('[placeholder], [title], [aria-label]') || []) {
    if (el.closest('[data-no-translate]')) continue
    const saved = original.get(el) || {}
    for (const a of ATTRS) {
      const base = saved[a] ?? el.getAttribute(a)
      if (!base || !worth(base)) continue
      saved[a] = base
      items.push([el, a, base])
    }
    original.set(el, saved)
  }
  return items
}

// "Brush (B)" and "Bold (Ctrl+B)" reuse the translation of "Brush" and "Bold": shortcuts stay as they are.
function known(text) {
  if (cache[text] != null) return cache[text]
  const m = /^(.*\S) (\([^()]*\))$/.exec(text)
  return m && cache[m[1]] != null ? `${cache[m[1]]} ${m[2]}` : null
}

function apply([node, attr, base]) {
  const text = lang === 'en' ? base : known(base)
  if (text == null) return false
  if (attr) {
    if (node.getAttribute(attr) !== text) node.setAttribute(attr, text)
  } else {
    const raw = original.get(node)
    const out = raw.replace(base, text)
    if (node.nodeValue !== out) node.nodeValue = out
  }
  return true
}

// Some Chromium builds have the translator's API but never answer it, so it gets a second to do so.
const onDevice = {}
const translatorState = to => globalThis.Translator && Promise.race([
  Translator.availability({ sourceLanguage: 'en', targetLanguage: to }).catch(() => null),
  new Promise(done => setTimeout(done, 1000, null))
])

/** Translates a batch of strings; on-device first, then the online model. Resolves { [english]: translated }. */
async function translateMany(strings, online) {
  const out = {}
  try {
    // An on-device model that still has to download is fetched in the background for next time; it never
    // holds up this pass (a download can take minutes, or wait for a user gesture).
    const state = await (onDevice[lang] ??= translatorState(lang))
    if (state === 'available') {
      const t = await Translator.create({ sourceLanguage: 'en', targetLanguage: lang })
      for (const s of strings) out[s] = await t.translate(s)
      return out
    }
    if (state === 'downloadable') Translator.create({ sourceLanguage: 'en', targetLanguage: lang }).catch(() => {})
  } catch {}
  if (!online) return out
  for (let i = 0; i < strings.length; i += 120) {
    const part = strings.slice(i, i + 120)
    const got = await online({ lang: english(lang), strings: part }).catch(() => null)
    got?.strings?.forEach((t, j) => (out[part[j]] = t))
  }
  return out
}

let onlineCall = null
async function pass(root = document.body) {
  const items = collect(root)
  const mine = lang === 'en' ? null : personal()
  const missing = [...new Set(items.filter(it => lang !== 'en' && known(it[2]) == null && !mine(it[2])).map(it => it[2]))]
  items.forEach(apply) // what is already known shows at once
  observe() // text that appears while the rest is being translated counts too
  if (!missing.length) return
  const asked = lang
  const got = await translateMany(missing, onlineCall)
  if (lang !== asked) return
  Object.assign(cache, got)
  try { localStorage.setItem('ocade.i18n.' + lang, JSON.stringify(cache)) } catch {}
  items.forEach(apply)
}

function observe() {
  if (lang === 'en') return
  observer ??= new MutationObserver(records => {
    for (const { target, attributeName: a } of records) {
      const saved = a && original.get(target)
      if (!a || (saved?.[a] && target.getAttribute(a) === known(saved[a]))) continue // our own translation
      if (saved) delete saved[a] // the app wrote new English text here
      pending.add(target.parentElement)
    }
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) pending.add(n.nodeType === 1 ? n : n.parentElement)
    clearTimeout(timer)
    timer = setTimeout(() => {
      const roots = [...pending].filter(n => n?.isConnected)
      pending = new Set()
      for (const r of roots) pass(r)
    }, 120)
  })
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ATTRS })
}

/** Names and notes the person wrote. A text with one of them in it never leaves the browser to be translated. */
let own = () => []
export const keepPrivate = names => { own = names }
const personal = () => {
  const names = own().filter(n => typeof n === 'string' && n.trim().length > 1).map(n => n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!names.length) return () => false
  const any = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join('|')})(?![\\p{L}\\p{N}])`, 'u')
  return text => any.test(text)
}

/** Switches the interface language. `call` translates strings online: ({ lang, strings }) => Promise<{ strings }>. */
export async function setLanguage(code, call) {
  onlineCall = call || onlineCall
  if (lang === 'en') original = new WeakMap() // nothing was translated: what the page says now is the English text
  lang = LANGUAGES.some(([c]) => c === code) ? code : 'en'
  document.documentElement.lang = lang
  document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr'
  observer?.disconnect()
  try { cache = lang === 'en' ? {} : JSON.parse(localStorage.getItem('ocade.i18n.' + lang) || '{}') } catch { cache = {} }
  if (BUNDLED[lang]) cache = { ...cache, ...(await BUNDLED[lang]()).default }
  await pass()
}

/** The English text of a node, whatever language it shows. */
export const source = node => original.get(node) ?? node.nodeValue
export const languageName = english
