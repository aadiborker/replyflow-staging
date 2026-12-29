import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { MetaCallError, startMetaCall, updateMetaInboundCall } from '@/lib/whatsapp/meta-api'
import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

const table = 'whatsapp_inbound_calls'
const noStore = { 'Cache-Control': 'private, no-store' }

export async function GET() {
  try {
    const { accountId, userId } = await requireRole('agent')
    const { data, error } = await supabaseAdmin().from(table)
      .select('call_id,phone_number_id,caller,offer,state,answer,outbound_accepted')
      .eq('account_id', accountId)
      .gt('expires_at', new Date().toISOString())
      .or(`state.eq.ringing,and(state.in.(active,closing),agent_id.eq.${userId})`)
      .order('expires_at')
    if (error) throw error
    return Response.json({ calls: data }, { headers: noStore })
  } catch (error) {
    return toErrorResponse(error)
  }
}

async function dial(accountId: string, userId: string, conversationId: unknown, sdp: unknown) {
  if (typeof conversationId !== 'string' || !validSdp(sdp)) {
    return Response.json({ error: 'Invalid call request' }, { status: 400 })
  }
  const limit = checkRateLimit(`whatsapp-call:${userId}`, RATE_LIMITS.send)
  if (!limit.success) return rateLimitResponse(limit)

  const db = supabaseAdmin()
  const { data: conversation, error: conversationError } = await db.from('conversations')
    .select('contact:contacts(phone)').eq('account_id', accountId).eq('id', conversationId).maybeSingle()
  if (conversationError) throw conversationError
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 })
  const contact = Array.isArray(conversation.contact) ? conversation.contact[0] : conversation.contact
  const recipient = sanitizePhoneForMeta(contact?.phone ?? '')
  if (!isValidE164(recipient)) return Response.json({ error: 'Contact has no valid WhatsApp phone number' }, { status: 400 })

  const { data: config, error: configError } = await db.from('whatsapp_config')
    .select('phone_number_id,access_token,waba_id').eq('account_id', accountId).maybeSingle()
  if (configError) throw configError
  if (!config) return Response.json({ error: 'WhatsApp number unavailable' }, { status: 404 })
  const meta = {
    phoneNumberId: config.phone_number_id,
    accessToken: decrypt(config.access_token),
    messagingAccountId: config.waba_id,
  }
  let callId: string
  try {
    callId = await startMetaCall({ ...meta, recipient, sdp })
  } catch (error) {
    if (error instanceof MetaCallError) {
      if (error.code === 138006) {
        return Response.json({ error: 'The contact must allow calls from this business in WhatsApp first' }, { status: 403 })
      }
      return Response.json({
        error: `WhatsApp could not start the call${error.code ? ` (Meta error ${error.code})` : ''}`,
      }, { status: 502 })
    }
    throw error
  }

  const key = { account_id: accountId, phone_number_id: meta.phoneNumberId, call_id: callId }
  try {
    // A Meta webhook can arrive before the connect response. Preserve any
    // answer, acceptance or terminal state that the webhook already stored.
    const { error: seedError } = await db.from(table).upsert({
      ...key, state: 'active', expires_at: new Date(Date.now() + 120_000).toISOString(),
    }, { onConflict: 'account_id,phone_number_id,call_id', ignoreDuplicates: true })
    if (seedError) throw seedError
    const { data, error } = await db.from(table).update({
      agent_id: userId, caller: recipient, messaging_account_id: meta.messagingAccountId,
    }).match({ ...key, state: 'active' }).select('call_id,phone_number_id,caller,state,answer,outbound_accepted').maybeSingle()
    if (error) throw error
    if (!data) return Response.json({ error: 'The call already ended' }, { status: 409 })
    return Response.json({ call: data }, { headers: noStore })
  } catch (error) {
    await updateMetaInboundCall({ ...meta, callId, action: 'terminate' }).catch(() => {})
    throw error
  }
}

function validSdp(sdp: unknown): sdp is string {
  return typeof sdp === 'string' && sdp.startsWith('v=0') && sdp.length <= 32_768
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('agent')
    const body = await request.json().catch(() => null)
    const { callId, phoneNumberId, action, sdp } = body ?? {}
    if (action === 'connect') return await dial(accountId, userId, body.conversationId, sdp)
    if (typeof callId !== 'string' || typeof phoneNumberId !== 'string' ||
        !['accept', 'reject', 'terminate'].includes(action) ||
        (action === 'accept' && !validSdp(sdp))) {
      return Response.json({ error: 'Invalid call action' }, { status: 400 })
    }

    const db = supabaseAdmin()
    const match = { account_id: accountId, phone_number_id: phoneNumberId, call_id: callId }
    const { data: config, error: configError } = await db.from('whatsapp_config')
      .select('access_token').eq('account_id', accountId).eq('phone_number_id', phoneNumberId).maybeSingle()
    if (configError) throw configError
    if (!config) return Response.json({ error: 'WhatsApp number unavailable' }, { status: 404 })
    const accessToken = decrypt(config.access_token)

    const startingState = action === 'terminate' ? 'active' : 'ringing'
    const pendingState = action === 'accept' ? 'answering' : 'closing'
    const claim = db.from(table).update({ state: pendingState, agent_id: userId })
      .match({ ...match, state: startingState }).gt('expires_at', new Date().toISOString())
    if (action === 'terminate') claim.eq('agent_id', userId)
    const { data: call, error: claimError } = await claim.select('messaging_account_id').maybeSingle()
    if (claimError) throw claimError
    if (!call) return Response.json({ error: 'This call is no longer available' }, { status: 409 })

    const meta = { accessToken, phoneNumberId, callId, messagingAccountId: call.messaging_account_id }
    const pending = { ...match, agent_id: userId, state: pendingState }
    try {
      await updateMetaInboundCall(action === 'accept' ? { ...meta, action, sdp } : { ...meta, action })
    } catch (error) {
      console.error('WhatsApp call action failed:', error)
      if (action === 'accept') {
        // A network timeout can occur after Meta accepts the call.
        await updateMetaInboundCall({ ...meta, action: 'terminate' }).catch(() => {})
      }
      const { error: restoreError } = await db.from(table).update(action === 'accept'
        ? { state: 'ended', offer: null, expires_at: new Date().toISOString() }
        : { state: startingState, agent_id: action === 'terminate' ? userId : null })
        .match(pending)
      if (restoreError) throw restoreError
      return Response.json({ error: 'WhatsApp could not complete the call action' }, { status: 502 })
    }

    const accepted = action === 'accept'
    const { data: updated, error: updateError } = await db.from(table).update({
      state: accepted ? 'active' : 'ended',
      offer: null,
      answer: null,
      expires_at: new Date(Date.now() + (accepted ? 24 * 60 * 60_000 : 0)).toISOString(),
    }).match(pending).select('call_id').maybeSingle()
    if (updateError) {
      if (accepted) await updateMetaInboundCall({ ...meta, action: 'terminate' }).catch(() => {})
      throw updateError
    }
    if (accepted && !updated) return Response.json({ error: 'The caller hung up' }, { status: 409 })
    return Response.json({ ok: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}
