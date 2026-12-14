function el(parent, tag, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  parent.append(node)
  return node
}
function button(parent, title, fn) {
  const btn = el(parent, 'button', title)
  btn.onclick = fn
  return btn
}
function field(parent, title, value = '', options) {
  const label = el(parent, 'label', title)
  const input = el(label, options ? 'select' : 'input')
  if (options) for (const o of options) el(input, 'option', o)
  input.value = value ?? ''
  return input
}
function csv(rows) {
  const columns = ['created_at', 'name', 'email', 'firm', 'cheque_size', 'message', 'stage', 'notes']
  const cell = v => {
    const s = String(v ?? '')
    return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
  }
  const data = [columns, ...rows.map(r => columns.map(k => r[k]))].map(row => row.map(cell).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }))
  a.download = 'investors.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export async function admin(root, api, report, notify) {
  let tab = 'Customers',
    data,
    busy = false
  async function refresh() {
    data = await api('dashboard')
    draw()
  }
  async function change(action, body) {
    if (busy) return
    busy = true
    try {
      await api(action, body)
      notify('Saved.')
      await refresh()
    } catch (err) {
      report(err)
    } finally {
      busy = false
    }
  }
  const roles = ['staff', 'readonly']
  const tabs = {
    Customers(panel) {
      const search = field(panel, 'Search by name or email')
      const results = el(panel, 'div')
      function display() {
        results.replaceChildren()
        for (const u of data.people.filter(u =>
          (u.name + ' ' + u.email).toLowerCase().includes(search.value.toLowerCase())
        )) {
          const c = el(results, 'article'),
            id = u.id
          el(c, 'h3', u.email)
          el(c, 'p', [u.name, u.suspended ? 'Suspended' : 'Active', u.used + ' / ' + u.quota + ' today'].join(' · '))
          const q = field(c, 'Daily chat requests', u.quota)
          q.type = 'number'
          q.min = '0'
          q.max = '10000'
          button(c, 'Update quota', () => change('quota', { id, quota: Number(q.value) }))
          button(c, u.suspended ? 'Restore account' : 'Suspend account', () =>
            change('suspend', { id, enabled: !u.suspended })
          )
          button(c, u.banned ? 'Allow chat' : 'Ban from chat', () => change('ban', { id, enabled: !u.banned }))
          button(c, 'Delete account', () => {
            if (u.email && prompt('Permanently delete this account? Type ' + u.email) === u.email)
              change('delete', { id, confirm: id })
          })
        }
      }
      search.oninput = display
      display()
    },
    Staff(panel) {
      const email = field(panel, 'Google account email'),
        role = field(panel, 'Role', 'readonly', roles)
      button(panel, 'Create invitation', () => change('invite', { email: email.value, role: role.value }))
      el(panel, 'p', 'Share https://ocade.in/admin with the invitee. Invitations expire in seven days.')
      for (const i of data.invites) {
        const c = el(panel, 'article', i.email + ' · ' + i.role + ' · ' + i.expires_at)
        button(c, 'Withdraw', () => change('withdraw', { email: i.email }))
      }
      for (const a of data.admins) {
        const id = a.user_id,
          c = el(panel, 'article', data.people.find(u => u.id === id)?.email || id)
        el(c, 'p', a.role)
        const input = field(c, 'New role', a.role, roles)
        button(c, 'Change role', () => change('role', { id, role: input.value }))
        button(c, 'Revoke', () => change('revoke', { id }))
      }
    },
    Investors(panel) {
      button(panel, 'Export displayed leads as CSV', () => csv(data.leads))
      for (const l of data.leads) {
        const c = el(panel, 'article')
        el(c, 'h3', l.name || l.email)
        el(c, 'p', [l.email, l.firm, l.cheque_size, l.message].filter(Boolean).join('\n'))
        const stage = field(c, 'Stage', l.stage, ['new', 'contacted', 'meeting', 'committed', 'declined'])
        const notes = el(el(c, 'label', 'Notes'), 'textarea')
        notes.value = l.notes || ''
        button(c, 'Save', () => change('lead', { id: l.id, stage: stage.value, notes: notes.value }))
      }
    },
    Emails(panel) {
      const email = field(panel, 'Recipient'),
        message = el(el(panel, 'label', 'Message'), 'textarea')
      button(panel, 'Send email', () => {
        if (confirm('Send to ' + email.value + '?')) change('send', { email: email.value, message: message.value })
      })
      for (const row of [...data.mail, ...data.leads.map(l => ({ ...l, status: 'investor' }))].sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      )) {
        const c = el(panel, 'article')
        el(c, 'h3', row.email + ' · ' + row.status)
        el(c, 'p', row.created_at + '\n' + (row.message || ''))
        button(c, 'Address reply', () => {
          email.value = row.email
          message.focus()
        })
      }
    },
    Abuse(panel) {
      el(panel, 'p', 'Up to five web chat requests per account per minute. Set daily quotas under Customers.')
      for (const u of data.people.filter(u => u.banned)) el(panel, 'article', u.email + ' · banned')
    },
    System(panel) {
      for (const [k, v] of Object.entries(data.health))
        el(panel, 'p', k + ' · ' + (typeof v === 'boolean' ? (v ? 'Configured' : 'Missing configuration') : v))
      const flag = field(panel, 'Website chat', data.settings.chat_enabled ? 'Enabled' : 'Paused', [
        'Enabled',
        'Paused'
      ])
      const announcement = field(panel, 'Announcement', data.settings.announcement)
      button(panel, 'Publish settings', () =>
        change('settingsUpdate', { chat_enabled: flag.value === 'Enabled', announcement: announcement.value })
      )
    },
    Audit(panel) {
      for (const a of data.history) el(panel, 'article', [a.created_at, a.actor, a.action, a.target].join(' · '))
    }
  }
  function draw() {
    root.replaceChildren()
    const nav = el(root, 'nav')
    for (const name of Object.keys(tabs)) {
      const b = button(nav, name, () => {
        tab = name
        draw()
      })
      if (name === tab) b.setAttribute('aria-current', 'page')
    }
    button(nav, 'Refresh', () => refresh().catch(report))
    tabs[tab](el(root, 'div'))
  }
  await refresh()
}
