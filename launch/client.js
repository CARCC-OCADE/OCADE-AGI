import { createClient } from '@supabase/supabase-js'
import { admin } from './admin.js'
const $ = s => document.querySelector(s)
const base = 'https://sazhgaisyhkdbrooycdv.supabase.co'
const key = document.body.dataset.key
const { auth } = createClient(base, key, {
  auth: { flowType: 'pkce', detectSessionInUrl: false, storageKey: 'ocade-portal' }
})
const notify = text => {
  $('#notice').textContent = text
}
function report(error) {
  notify(
    {
      401: 'Please sign in with Google again.',
      403: 'Access denied.',
      429: 'Rate or usage limit reached. Try later.',
      503: 'This service is unavailable.'
    }[error.status] || 'Unable to complete the request. Please try again.'
  )
}
async function api(action, body = {}) {
  const {
    data: { session }
  } = await auth.getSession()
  const headers = { 'Content-Type': 'application/json', apikey: key }
  if (session) headers.Authorization = 'Bearer ' + session.access_token
  const r = await fetch(base + '/functions/v1/ocade-portal', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...body, action })
  })
  if (!r.ok) throw r
  return action === 'chat' ? r.body : r.json()
}
const dialog = $('dialog')
for (const button of document.querySelectorAll('[data-invest]')) button.onclick = () => dialog.showModal()
$('.close').onclick = () => dialog.close()
for (const form of document.querySelectorAll('[data-form]'))
  form.onsubmit = async e => {
    e.preventDefault()
    const submit = form.querySelector('button')
    submit.disabled = true
    try {
      await api(form.dataset.form, Object.fromEntries(new FormData(form)))
      form.reset()
      dialog.close()
      notify('Thank you. Your message has been received.')
      $('#notice').scrollIntoView()
    } catch (err) {
      report(err)
      if (dialog.open) $('output').textContent = $('#notice').textContent
    } finally {
      submit.disabled = false
    }
  }
async function login() {
  sessionStorage.setItem('return', location.pathname)
  const { error } = await auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + '/auth/callback' }
  })
  if (error) report(error)
}
async function start() {
  if (location.pathname === '/auth/callback') {
    const code = new URL(location.href).searchParams.get('code')
    history.replaceState(null, '', '/auth/callback')
    if (!code) throw Error()
    const { error } = await auth.exchangeCodeForSession(code)
    if (error) throw error
    const dest = sessionStorage.getItem('return')
    location.replace(dest === '/admin' ? dest : '/chat')
    return
  }
  const {
    data: { session }
  } = await auth.getSession()
  for (const btn of document.querySelectorAll('[data-login]')) {
    btn.onclick = () => login().catch(report)
    if (session) {
      const account = btn.id === 'account'
      btn.textContent = account ? 'Sign out' : 'Open chat'
      btn.onclick = async () => {
        if (account) {
          const { error } = await auth.signOut({ scope: 'local' })
          if (error) return report(error)
        }
        location.assign(account ? '/' : '/chat')
      }
    }
  }
  auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') location.replace('/')
  })
  const settings = await api('settings')
  $('#announcement').textContent = settings.announcement
  if (!$('#admin') && !$('#chat')) return
  if (!session) {
    notify('Sign in with Google to continue.')
    return
  }
  if ($('#admin')) return admin($('#admin'), api, report, notify)
  if (!settings.chat_enabled) {
    notify('Chat is paused.')
    return
  }
  chat()
}
function chat() {
  $('#chat').innerHTML =
    '<div id="thread" aria-live="polite"></div><form><label>Message<textarea required maxlength="4000"></textarea></label><label><input type="checkbox" required> I agree to send this conversation to Gemini for online processing.</label><button class="primary">Send</button></form>'
  const form = $('#chat form'),
    messages = []
  function line(text) {
    const el = document.createElement('p')
    el.textContent = text
    $('#thread').append(el)
    return el
  }
  form.onsubmit = async e => {
    e.preventDefault()
    const content = form.querySelector('textarea').value.trim(),
      button = form.querySelector('button')
    if (!content || button.disabled) return
    button.disabled = true
    const turn = { role: 'user', content }
    const history = [...messages, turn].slice(-23)
    while (JSON.stringify(history).length > 48000) history.splice(0, 2)
    const question = line('You · ' + content),
      answer = line('Waiting for a reply…')
    let text = '',
      buffer = ''
    try {
      const stream = await api('chat', { messages: history, consent: true })
      for await (const part of stream.pipeThrough(new TextDecoderStream())) {
        buffer += part
        const frames = buffer.split('\n\n')
        buffer = frames.pop()
        for (const frame of frames) {
          if (!frame.startsWith('data: ')) continue
          const item = JSON.parse(frame.slice(6))
          if (['error', 'refusal'].includes(item.type)) throw Error()
          if (item.type === 'token') {
            text += item.text
            answer.textContent = 'OCADE · ' + text
          }
        }
      }
      if (!text) throw Error()
      messages.push(turn, { role: 'assistant', content: text.slice(0, 12000) })
      form.querySelector('textarea').value = ''
      notify('')
    } catch (err) {
      question.remove()
      answer.remove()
      report(err)
    } finally {
      button.disabled = false
    }
  }
}
start().catch(report)
