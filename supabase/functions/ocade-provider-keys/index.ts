import { createClient } from 'npm:@supabase/supabase-js@2.110.7'

import { handleProviderKeys } from './handler.ts'
import { probeProvider } from './providers.ts'
import { credentialRpc } from './transport.ts'

function platformKey(plural: string, singular: string, legacy: string): string {
  let named = ''

  try { named = JSON.parse(Deno.env.get(plural) ?? '{}').default ?? '' } catch { /* The runtime may only expose legacy keys. */ }

  return named || Deno.env.get(singular) || Deno.env.get(legacy) || ''
}

const url = Deno.env.get('SUPABASE_URL') ?? ''
const publicKey = platformKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY')
const serviceKey = platformKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY')
const auth = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })

const rpc = (name: string, body: Record<string, unknown>) => credentialRpc(url, serviceKey, name, body)

Deno.serve(request => handleProviderKeys(request, {
  async verifyJwt(token) {
    const { data, error } = await auth.auth.getUser(token)

    if (error || !data.user) {return null}
    // Internal preview until a dedicated customer-key journey is verified.
    const access = await rpc('ocade_account_unlimited', { target_user: data.user.id })
    const owner = Array.isArray(access) && access.some(row => row?.why === 'owner')

    return owner || data.user.app_metadata?.production_verification === true ? { userId: data.user.id } : null
  },
  async metadata(userId) {
    return await rpc('ocade_provider_key_metadata', { p_user_id: userId })
  },
  async readStored(userId) {
    const key = await rpc('ocade_read_provider_key', { p_user_id: userId })

    if (key === null || typeof key === 'string') {return key}
    throw new Error('Stored credential unreadable')
  },
  async save(userId, key) { await rpc('ocade_save_provider_key', { p_user_id: userId, p_key: key }) },
  async remove(userId) { await rpc('ocade_delete_provider_key', { p_user_id: userId }) },
  async validate(candidate) { return await probeProvider(candidate) }
}))
