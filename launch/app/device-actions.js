// Actions a computer carries out itself, with no AI model: undo, saved skills, file search, automations. Each is a small
// task with the scope ["do:NAME"]; the answer comes back through the task's result.
export async function run(ctx, deviceId, name, values = {}, { wait = 60_000, signal } = {}) {
  const { sb, state } = ctx
  const device = state.devices.find(d => d.id === deviceId)
  if (!device) throw new Error('This device is not connected any more.')
  if (!ctx.deviceOnline(device)) throw new Error(`${device.name} is not online. Turn it on and try again.`)
  const { data, error } = await sb.from('ocade_app_tasks').insert({ goal: JSON.stringify(values), device_id: deviceId, user_id: state.session.user.id, scope: ['do:' + name] }).select('id').single()
  if (error) throw new Error('This could not be sent. Check your connection and try again.')
  for (const end = Date.now() + wait; Date.now() < end && !signal?.aborted; await new Promise(r => setTimeout(r, 350))) {
    const { data: t } = await sb.from('ocade_app_tasks').select('status,result').eq('id', data.id).maybeSingle()
    if (t?.status === 'done') return t.result || ''
    if (['failed', 'cancelled'].includes(t?.status)) throw new Error(t.result || 'Stopped.')
  }
  await sb.rpc('ocade_app_cancel_task', { p_task: data.id })
  throw new Error(`${device.name} did not answer. Check that OCADE Companion is running.`)
}
/** Race mode uses the model and shows as a normal task; the others are quiet helpers. */
export const isAction = t => String(t.scope?.[0] || '').startsWith('do:') && t.scope[0] !== 'do:race'
export const computers = ctx => ctx.state.devices.filter(d => !ctx.deviceIsPhone(d))
