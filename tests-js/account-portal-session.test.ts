// @vitest-environment jsdom
import { expect, test } from 'vitest'

import { clearAccountView } from '../apps/account-portal/render'
import { isConnectionFailure, RefreshGate } from '../apps/account-portal/view'

const PAGE = `
<p id="account">a@example.com</p><p id="plan">Pro</p><p id="notice">x</p>
<section id="usage"><div id="windows"><div>12% used</div></div></section>
<section id="keys"><p id="key-status">ending 1234</p><input id="provider-key" type="password" value="AIza-secret">
<p id="key-message">Your key is connected.</p><button id="remove-key"></button></section>
<section id="computers"><div id="computer-rows"><div>Alice laptop</div></div><p id="computer-message">m</p></section>
<section id="staff"><div id="staff-rows"><form data-dirty="1"><input value="9"></form></div><p id="staff-message">s</p></section>`

test('sign-out and account switch remove every private value from the page', () => {
  document.body.innerHTML = PAGE
  clearAccountView(document)

  const visible = [...document.querySelectorAll('section')].filter(s => !s.hidden)
  expect(visible).toHaveLength(0)
  expect(document.body.textContent).not.toMatch(/a@example\.com|Alice laptop|ending 1234|12% used|connected/)
  expect((document.getElementById('provider-key') as HTMLInputElement).value).toBe('')
  expect(document.querySelector('[data-dirty]')).toBeNull()
})

test('an auth change supersedes an in-flight refresh so the old account cannot repaint', () => {
  const gate = new RefreshGate()
  const first = gate.begin(false)!
  expect(gate.begin(false)).toBeNull()
  const afterSignOut = gate.begin(true)!
  expect(gate.current(first)).toBe(false)
  expect(gate.current(afterSignOut)).toBe(true)
  gate.end(first)
  expect(gate.begin(false)).toBeNull()
  gate.end(afterSignOut)
  expect(gate.begin(false)).not.toBeNull()
})

test('the gate reports an account switch, including sign-out, but not the first sighting or a repeat', () => {
  const gate = new RefreshGate()
  expect(gate.switched('u1')).toBe(false)
  expect(gate.switched('u1')).toBe(false)
  expect(gate.switched('u2')).toBe(true)
  expect(gate.switched(null)).toBe(true)
  expect(gate.switched('u2')).toBe(true)
})

test('an action started under one account is told when the account changed before it finished', () => {
  const gate = new RefreshGate()
  gate.switched('u1')
  const started = gate.account
  expect(gate.account).toBe(started)
  gate.switched('u1')
  expect(gate.account).toBe(started)
  gate.switched(null)
  expect(gate.account).not.toBe(started)
})

test('only a failed connection counts as offline; a missing or invalid session is a sign-out', () => {
  expect(isConnectionFailure({ name: 'AuthRetryableFetchError', status: 0 })).toBe(true)
  expect(isConnectionFailure({ name: 'AuthSessionMissingError', status: 400 })).toBe(false)
  expect(isConnectionFailure({ name: 'AuthApiError', status: 401 })).toBe(false)
  expect(isConnectionFailure(null)).toBe(false)
})
