import type { SupabaseClient } from '@supabase/supabase-js'

interface MetaCall {
  id: string
  event: string
  from?: string
  from_user_id?: string
  timestamp?: string
  direction?: string
  session?: { sdp_type?: string; sdp?: string }
}

export async function storeInboundCalls(db: SupabaseClient, messagingAccountId: string, value: {
  metadata?: { phone_number_id?: string }
  calls?: MetaCall[]
  statuses?: unknown
}) {
  const phoneNumberId = value.metadata?.phone_number_id
  const calls = Array.isArray(value.calls) ? value.calls : []
  const statuses = Array.isArray(value.statuses) ? value.statuses : []
  if (!phoneNumberId || (!calls.length && !statuses.length)) return

  const { data: config, error } = await db.from('whatsapp_config')
    .select('account_id').eq('phone_number_id', phoneNumberId).maybeSingle()
  if (error) throw error
  if (!config) return

  const callKey = (id: string) => ({
    account_id: config.account_id, phone_number_id: phoneNumberId, call_id: id,
  })
  const expiry = () => new Date(Date.now() + 120_000).toISOString()
  async function storeOutboundSignal(id: string, updates: { answer: string } | { outbound_accepted: true }) {
    const key = callKey(id)
    const { error: seedError } = await db.from('whatsapp_inbound_calls').upsert({
      ...key, state: 'active', expires_at: expiry(),
    }, { onConflict: 'account_id,phone_number_id,call_id', ignoreDuplicates: true })
    if (seedError) throw seedError
    const { error: signalError } = await db.from('whatsapp_inbound_calls').update(
      'outbound_accepted' in updates
        ? { ...updates, expires_at: new Date(Date.now() + 86_400_000).toISOString() }
        : updates,
    ).match(key).in('state', ['active', 'closing'])
    if (signalError) throw signalError
  }

  async function end(id: string) {
    const { error: endError } = await db.from('whatsapp_inbound_calls').upsert({
      ...callKey(id), state: 'ended', offer: null, answer: null,
      expires_at: new Date().toISOString(),
    }, { onConflict: 'account_id,phone_number_id,call_id', defaultToNull: false })
    if (endError) throw endError
  }

  for (const status of statuses) {
    if (status?.type !== 'call' || typeof status.id !== 'string') continue
    if (status.status === 'REJECTED') await end(status.id)
    if (status.status === 'ACCEPTED') await storeOutboundSignal(status.id, { outbound_accepted: true })
  }

  for (const call of calls) {
    if (!call?.id) continue
    const key = callKey(call.id)
    const conflict = 'account_id,phone_number_id,call_id'
    if (call.event === 'terminate') {
      await end(call.id)
      continue
    }

    if (call.event === 'connect' && call.session?.sdp_type === 'answer' && call.session.sdp) {
      await storeOutboundSignal(call.id, { answer: call.session.sdp })
      continue
    }
    if (call.direction === 'BUSINESS_INITIATED') continue
    if (call.event !== 'connect' || call.session?.sdp_type !== 'offer' || !call.session.sdp) continue
    const started = Number(call.timestamp) * 1000
    if (!Number.isFinite(started)) continue
    const expiry = Math.min(started, Date.now()) + 30_000
    if (expiry <= Date.now()) continue
    const { error: insertError } = await db.from('whatsapp_inbound_calls').upsert({
      ...key,
      messaging_account_id: messagingAccountId,
      caller: call.from || call.from_user_id || null,
      state: 'ringing',
      offer: call.session.sdp,
      expires_at: new Date(expiry).toISOString(),
    }, { onConflict: conflict, ignoreDuplicates: true })
    if (insertError) throw insertError
  }
}
