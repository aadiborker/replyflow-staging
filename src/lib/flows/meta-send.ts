import {
  sendInteractiveButtons,
  sendInteractiveCtaUrl,
  sendInteractiveCarousel,
  sendInteractiveList,
  sendMediaMessage,
  sendTextMessage,
  type CarouselCard,
  type InteractiveButton,
  type InteractiveListSection,
  type MediaKind,
} from '@/lib/whatsapp/meta-api'
import type { InteractiveMessagePayload } from '@/lib/whatsapp/interactive'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  sanitizePhoneForMeta,
  isValidE164,
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils'
import { dispatchMessageSentWebhook } from '@/lib/webhooks/message-sent'
import { supabaseAdmin } from './admin-client'
import { indicateFlowReply } from './inbound-receipt'

/** Reuse contact + decrypted token for ~15s (one webhook walk). */
type FlowSendContext = {
  contact: { id: string; phone: string }
  phoneNumberId: string
  accessToken: string
}

const sendCtxCache = new Map<
  string,
  { expires: number; value: FlowSendContext }
>()

function sendCtxKey(accountId: string, contactId: string): string {
  return `${accountId}:${contactId}`
}

export async function prefetchFlowSendContext(
  accountId: string,
  contactId: string,
): Promise<void> {
  try {
    await loadFlowSendContext(accountId, contactId)
  } catch {
    // First send will retry / throw with a clear error.
  }
}

async function loadFlowSendContext(
  accountId: string,
  contactId: string,
): Promise<FlowSendContext> {
  const key = sendCtxKey(accountId, contactId)
  const hit = sendCtxCache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value

  const db = supabaseAdmin()
  const [contactRes, configRes] = await Promise.all([
    db
      .from('contacts')
      .select('id, phone')
      .eq('id', contactId)
      .eq('account_id', accountId)
      .maybeSingle(),
    db
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle(),
  ])

  if (contactRes.error || !contactRes.data?.phone) {
    throw new Error('contact not found for this account')
  }
  if (configRes.error || !configRes.data) {
    throw new Error('WhatsApp not configured for this account')
  }

  const value: FlowSendContext = {
    contact: {
      id: contactRes.data.id as string,
      phone: contactRes.data.phone as string,
    },
    phoneNumberId: configRes.data.phone_number_id as string,
    accessToken: decrypt(configRes.data.access_token as string),
  }
  sendCtxCache.set(key, { expires: Date.now() + 15_000, value })
  return value
}

// ------------------------------------------------------------
// Flows-side Meta sender (interactive variants).
//
// Mirrors src/lib/automations/meta-send.ts (engineSendText /
// engineSendTemplate) but emits interactive button + list messages.
// Kept separate from the automations file so the two engines don't
// fight over each other's shape — once both stabilize, the
// phone-variant retry + DB persistence are obvious extraction
// candidates into a shared base.
//
// PR #1 ships this in isolation: callers don't exist yet. PR #2
// brings the flow runner online and wires it up. Shipping it now
// keeps the foundation PR self-contained and unit-testable.
// ------------------------------------------------------------

interface SendTextEngineArgs {
  /** Account-level tenancy key. Drives contact + whatsapp_config
   *  lookups so a flow authored by user A still sends through the
   *  WhatsApp number user B saved on the same account. */
  accountId: string
  /** Original author of the flow — used for INSERT audit columns
   *  and for resolving the agent's identity in logs. Not consulted
   *  for tenancy. */
  userId: string
  conversationId: string
  contactId: string
  text: string
  urlButton?: { title: string; url: string }
  /** Marks the persisted message row `ai_generated = true` so the inbox
   *  badges it as an AI reply. Only the auto-reply bot sets this;
   *  deterministic Flow/automation sends leave it false. */
  aiGenerated?: boolean
}

/**
 * Send a plain-text WhatsApp message from the Flows engine.
 *
 * Used by the runner's `send_message` and `collect_input` nodes —
 * both prompt the customer with text and either auto-advance (the
 * send_message case) or suspend awaiting a text reply (collect_input).
 *
 * Wraps the same phone-variant retry + DB persistence pattern as the
 * interactive senders; the duplication will be DRY'd into a shared
 * `engineSendBase` once the v2 features (templates with variables,
 * media sends) settle.
 */
export async function engineSendText(
  args: SendTextEngineArgs,
): Promise<{ whatsapp_message_id: string }> {
  const db = supabaseAdmin()
  const ctx = await loadFlowSendContext(args.accountId, args.contactId)
  const contact = ctx.contact

  const sanitized = sanitizePhoneForMeta(contact.phone)
  if (!isValidE164(sanitized)) {
    throw new Error(`contact phone invalid: ${contact.phone}`)
  }

  await indicateFlowReply()
  const attempt = async (phone: string): Promise<string> => {
    const recipient = {
      phoneNumberId: ctx.phoneNumberId,
      accessToken: ctx.accessToken,
      to: phone,
    }
    const r = args.urlButton
      ? await sendInteractiveCtaUrl({
          ...recipient,
          bodyText: args.text,
          displayText: args.urlButton.title,
          url: args.urlButton.url,
        })
      : await sendTextMessage({ ...recipient, text: args.text })
    return r.messageId
  }

  const variants = phoneVariants(sanitized)
  let workingPhone = sanitized
  let waMessageId = ''
  let lastError: unknown = null
  for (const v of variants) {
    try {
      waMessageId = await attempt(v)
      workingPhone = v
      lastError = null
      break
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!isRecipientNotAllowedError(msg)) throw err
      lastError = err
    }
  }
  if (lastError) throw lastError

  if (workingPhone !== sanitized) {
    await db.from('contacts').update({ phone: workingPhone }).eq('id', contact.id)
  }

  const contentText = args.urlButton
    ? `${args.text}\n\n${args.urlButton.title}: ${args.urlButton.url}`
    : args.text
  const { error: msgErr } = await db.from('messages').insert({
    conversation_id: args.conversationId,
    sender_type: 'bot',
    content_type: 'text',
    content_text: contentText,
    message_id: waMessageId,
    status: 'sent',
    ai_generated: args.aiGenerated ?? false,
  })
  if (msgErr) {
    throw new Error(`sent to Meta but DB insert failed: ${msgErr.message}`)
  }

  await db
    .from('conversations')
    .update({
      last_message_text: args.text,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', args.conversationId)

  await dispatchMessageSentWebhook(db, args.accountId, {
    conversation_id: args.conversationId,
    contact_id: args.contactId,
    whatsapp_message_id: waMessageId,
    content_type: 'text',
    text: contentText,
    sender_type: 'bot',
  })

  return { whatsapp_message_id: waMessageId }
}

interface SendMediaEngineArgs {
  accountId: string
  userId: string
  conversationId: string
  contactId: string
  kind: MediaKind
  /** Public URL Meta fetches at send time. */
  link: string
  caption?: string
  /** Document-only; ignored by Meta for image/video. */
  filename?: string
}

/**
 * Send an image / video / document from the Flows engine.
 *
 * Used by the runner's `send_media` node. Auto-advances after the
 * send lands (same suspend semantics as send_message). Same
 * phone-variant retry + DB persistence as the text/interactive
 * senders; persists the outgoing message with `content_type` matching
 * the media kind so the inbox renders the right preview.
 */
export async function engineSendMedia(
  args: SendMediaEngineArgs,
): Promise<{ whatsapp_message_id: string }> {
  const db = supabaseAdmin()
  const ctx = await loadFlowSendContext(args.accountId, args.contactId)
  const contact = ctx.contact

  const sanitized = sanitizePhoneForMeta(contact.phone)
  if (!isValidE164(sanitized)) {
    throw new Error(`contact phone invalid: ${contact.phone}`)
  }

  await indicateFlowReply()
  const attempt = async (phone: string): Promise<string> => {
    const r = await sendMediaMessage({
      phoneNumberId: ctx.phoneNumberId,
      accessToken: ctx.accessToken,
      to: phone,
      kind: args.kind,
      link: args.link,
      caption: args.caption,
      filename: args.filename,
    })
    return r.messageId
  }

  const variants = phoneVariants(sanitized)
  let workingPhone = sanitized
  let waMessageId = ''
  let lastError: unknown = null
  for (const v of variants) {
    try {
      waMessageId = await attempt(v)
      workingPhone = v
      lastError = null
      break
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!isRecipientNotAllowedError(msg)) throw err
      lastError = err
    }
  }
  if (lastError) throw lastError

  if (workingPhone !== sanitized) {
    await db.from('contacts').update({ phone: workingPhone }).eq('id', contact.id)
  }

  // content_type='image'|'video'|'document' — these are already in the
  // messages_content_type_check constraint (migration 001 + 010).
  // Always persist media_url so the inbox can render the attachment
  // (not a blank purple bubble). Caption may be empty.
  const preview = args.caption?.trim() || `[${args.kind}]`
  const contentText = args.caption?.trim() || preview
  const { error: msgErr } = await db.from('messages').insert({
    conversation_id: args.conversationId,
    sender_type: 'bot',
    content_type: args.kind,
    content_text: contentText,
    media_url: args.link,
    message_id: waMessageId,
    status: 'sent',
  })
  if (msgErr) {
    throw new Error(`sent to Meta but DB insert failed: ${msgErr.message}`)
  }

  await db
    .from('conversations')
    .update({
      last_message_text: preview,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', args.conversationId)

  await dispatchMessageSentWebhook(db, args.accountId, {
    conversation_id: args.conversationId,
    contact_id: args.contactId,
    whatsapp_message_id: waMessageId,
    content_type: args.kind,
    text: contentText,
    sender_type: 'bot',
  })

  return { whatsapp_message_id: waMessageId }
}

interface SendInteractiveButtonsEngineArgs {
  accountId: string
  userId: string
  conversationId: string
  contactId: string
  bodyText: string
  buttons: InteractiveButton[]
  headerText?: string
  footerText?: string
}

interface SendInteractiveListEngineArgs {
  accountId: string
  userId: string
  conversationId: string
  contactId: string
  bodyText: string
  buttonLabel: string
  sections: InteractiveListSection[]
  headerText?: string
  footerText?: string
}

/**
 * Send an interactive-button WhatsApp message from the Flows engine.
 *
 * Persists the outgoing message to `messages` with
 * `content_type='interactive'` and `sender_type='bot'` so the inbox
 * surfaces it with the "Button reply" affordance and the conversation
 * thread reflects the bot's prompt.
 *
 * Returns the Meta message id so the caller (engine) can stash it on
 * the `flow_runs.last_prompt_message_id` field for later reference.
 */
export async function engineSendInteractiveButtons(
  args: SendInteractiveButtonsEngineArgs,
): Promise<{ whatsapp_message_id: string }> {
  return sendInteractiveViaMeta({ ...args, kind: 'buttons' })
}

/**
 * Send an interactive-list WhatsApp message from the Flows engine.
 * Used when the flow needs more than 3 options (Meta's button cap).
 */
export async function engineSendInteractiveList(
  args: SendInteractiveListEngineArgs,
): Promise<{ whatsapp_message_id: string }> {
  return sendInteractiveViaMeta({ ...args, kind: 'list' })
}

interface SendInteractiveCarouselEngineArgs {
  accountId: string
  userId: string
  conversationId: string
  contactId: string
  bodyText: string
  cards: CarouselCard[]
}

/**
 * Send an interactive media carousel (image cards + URL buttons).
 * Auto-advancing — CTA taps open the browser; no webhook reply.
 */
export async function engineSendInteractiveCarousel(
  args: SendInteractiveCarouselEngineArgs,
): Promise<{ whatsapp_message_id: string }> {
  const db = supabaseAdmin()
  const ctx = await loadFlowSendContext(args.accountId, args.contactId)
  const contact = ctx.contact

  const sanitized = sanitizePhoneForMeta(contact.phone)
  if (!isValidE164(sanitized)) {
    throw new Error(`contact phone invalid: ${contact.phone}`)
  }

  await indicateFlowReply()
  const attempt = async (phone: string): Promise<string> => {
    const r = await sendInteractiveCarousel({
      phoneNumberId: ctx.phoneNumberId,
      accessToken: ctx.accessToken,
      to: phone,
      bodyText: args.bodyText,
      cards: args.cards,
    })
    return r.messageId
  }

  const variants = phoneVariants(sanitized)
  let workingPhone = sanitized
  let waMessageId = ''
  let lastError: unknown = null
  for (const v of variants) {
    try {
      waMessageId = await attempt(v)
      workingPhone = v
      lastError = null
      break
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!isRecipientNotAllowedError(msg)) throw err
      lastError = err
    }
  }
  if (lastError) throw lastError

  if (workingPhone !== sanitized) {
    await db.from('contacts').update({ phone: workingPhone }).eq('id', contact.id)
  }

  // Inbox preview as text — carousel payload isn't in InteractiveMessagePayload yet.
  const preview =
    args.bodyText.trim() ||
    `Product carousel (${args.cards.length} cards)`
  const { error: msgErr } = await db.from('messages').insert({
    conversation_id: args.conversationId,
    sender_type: 'bot',
    content_type: 'text',
    content_text: preview,
    message_id: waMessageId,
    status: 'sent',
  })
  if (msgErr) {
    console.error(
      '[flows] carousel sent to Meta but DB insert failed:',
      msgErr.message,
    )
  } else {
    await dispatchMessageSentWebhook(db, args.accountId, {
      conversation_id: args.conversationId,
      contact_id: args.contactId,
      whatsapp_message_id: waMessageId,
      content_type: 'text',
      text: preview,
      sender_type: 'bot',
    })
  }

  if (args.conversationId) {
    await db
      .from('conversations')
      .update({
        last_message_text: preview,
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', args.conversationId)
  }

  return { whatsapp_message_id: waMessageId }
}

type SendInput =
  | (SendInteractiveButtonsEngineArgs & { kind: 'buttons' })
  | (SendInteractiveListEngineArgs & { kind: 'list' })

async function sendInteractiveViaMeta(
  input: SendInput,
): Promise<{ whatsapp_message_id: string }> {
  const db = supabaseAdmin()
  const ctx = await loadFlowSendContext(input.accountId, input.contactId)
  const contact = ctx.contact

  const sanitized = sanitizePhoneForMeta(contact.phone)
  if (!isValidE164(sanitized)) {
    throw new Error(`contact phone invalid: ${contact.phone}`)
  }

  await indicateFlowReply()
  const attempt = async (phone: string): Promise<string> => {
    if (input.kind === 'buttons') {
      const r = await sendInteractiveButtons({
        phoneNumberId: ctx.phoneNumberId,
        accessToken: ctx.accessToken,
        to: phone,
        bodyText: input.bodyText,
        buttons: input.buttons,
        headerText: input.headerText,
        footerText: input.footerText,
      })
      return r.messageId
    }
    const r = await sendInteractiveList({
      phoneNumberId: ctx.phoneNumberId,
      accessToken: ctx.accessToken,
      to: phone,
      bodyText: input.bodyText,
      buttonLabel: input.buttonLabel,
      sections: input.sections,
      headerText: input.headerText,
      footerText: input.footerText,
    })
    return r.messageId
  }

  // Same phone-variant retry as automations/meta-send.ts. Numbers
  // registered with/without a trunk 0 + Meta's sandbox quirks all
  // need this to reliably land a message.
  const variants = phoneVariants(sanitized)
  let workingPhone = sanitized
  let waMessageId = ''
  let lastError: unknown = null
  for (const v of variants) {
    try {
      waMessageId = await attempt(v)
      workingPhone = v
      lastError = null
      break
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!isRecipientNotAllowedError(msg)) throw err
      lastError = err
    }
  }
  if (lastError) throw lastError

  // Customer already has the WhatsApp bubble once Meta accepts — persist
  // inbox rows in the background so keyword replies (e.g. "DKR") aren't
  // blocked on a second Supabase round-trip.
  const interactivePayload: InteractiveMessagePayload =
    input.kind === 'buttons'
      ? {
          kind: 'buttons',
          body: input.bodyText,
          header: input.headerText,
          footer: input.footerText,
          buttons: input.buttons,
        }
      : {
          kind: 'list',
          body: input.bodyText,
          header: input.headerText,
          footer: input.footerText,
          button_label: input.buttonLabel,
          sections: input.sections,
        }

  void (async () => {
    try {
      if (workingPhone !== sanitized) {
        await db
          .from('contacts')
          .update({ phone: workingPhone })
          .eq('id', contact.id)
      }
      const { error: msgErr } = await db.from('messages').insert({
        conversation_id: input.conversationId,
        sender_type: 'bot',
        content_type: 'interactive',
        content_text: input.bodyText,
        interactive_payload: interactivePayload,
        message_id: waMessageId,
        status: 'sent',
      })
      if (msgErr) {
        console.error(
          '[flows] interactive sent to Meta but DB insert failed:',
          msgErr.message,
        )
      } else {
        await dispatchMessageSentWebhook(db, input.accountId, {
          conversation_id: input.conversationId,
          contact_id: input.contactId,
          whatsapp_message_id: waMessageId,
          content_type: 'interactive',
          text: input.bodyText,
          sender_type: 'bot',
        })
      }
      if (input.conversationId) {
        await db
          .from('conversations')
          .update({
            last_message_text: input.bodyText,
            last_message_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', input.conversationId)
      }
    } catch (err) {
      console.error(
        '[flows] interactive post-send persist failed:',
        err instanceof Error ? err.message : err,
      )
    }
  })()

  return { whatsapp_message_id: waMessageId }
}
