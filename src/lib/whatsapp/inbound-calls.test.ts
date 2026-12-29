import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { storeInboundCalls } from './inbound-calls'

function mockDb() {
  const upsert = vi.fn().mockResolvedValue({ error: null })
  const update = vi.fn().mockReturnValue({
    match: vi.fn().mockReturnValue({ in: vi.fn().mockResolvedValue({ error: null }) }),
  })
  const config = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { account_id: 'company-a' }, error: null }),
  }
  const from = vi.fn((table: string) => table === 'whatsapp_config' ? config : { upsert, update })
  return { db: { from } as unknown as SupabaseClient, upsert, update, config }
}

const metadata = { phone_number_id: 'business-phone' }
const connect = {
  id: 'wacid.call',
  event: 'connect',
  from_user_id: 'whatsapp-user',
  timestamp: String(Math.floor(Date.now() / 1000)),
  session: { sdp_type: 'offer', sdp: 'v=0' },
}

describe('storeInboundCalls', () => {
  it('routes an offer by business phone number and preserves existing state on duplicate delivery', async () => {
    const { db, upsert, config } = mockDb()
    await storeInboundCalls(db, 'messaging-account', { metadata, calls: [connect] })
    expect(config.eq).toHaveBeenCalledWith('phone_number_id', 'business-phone')
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      account_id: 'company-a',
      phone_number_id: 'business-phone',
      call_id: connect.id,
      caller: 'whatsapp-user',
      messaging_account_id: 'messaging-account',
      state: 'ringing',
      offer: 'v=0',
    }), { onConflict: 'account_id,phone_number_id,call_id', ignoreDuplicates: true })
  })

  it('clears the offer and writes ended state even if termination arrives first', async () => {
    const { db, upsert } = mockDb()
    await storeInboundCalls(db, 'messaging-account', {
      metadata,
      calls: [{ id: connect.id, event: 'terminate' }, connect],
    })
    expect(upsert).toHaveBeenNthCalledWith(1, expect.objectContaining({
      call_id: connect.id, state: 'ended', offer: null,
    }), expect.objectContaining({ defaultToNull: false }))
    expect(upsert.mock.calls[1][1].ignoreDuplicates).toBe(true)
  })

  it('ignores stale inbound offers and outbound offers', async () => {
    const { db, upsert } = mockDb()
    await storeInboundCalls(db, 'messaging-account', {
      metadata,
      calls: [
        { ...connect, timestamp: '1' },
        { ...connect, direction: 'BUSINESS_INITIATED' },
      ],
    })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('stores acceptance and the SDP answer even when the dial response has not been saved', async () => {
    const { db, upsert, update } = mockDb()
    await storeInboundCalls(db, 'messaging-account', {
      metadata,
      statuses: [{ id: connect.id, type: 'call', status: 'ACCEPTED' }],
      calls: [{ ...connect, direction: 'BUSINESS_INITIATED', session: { sdp_type: 'answer', sdp: 'v=0' } }],
    })
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      call_id: connect.id, state: 'active',
    }), expect.objectContaining({ ignoreDuplicates: true }))
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ outbound_accepted: true }))
    expect(update).toHaveBeenCalledWith({ answer: 'v=0' })
  })
})
