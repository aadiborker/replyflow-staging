import { AsyncLocalStorage } from 'node:async_hooks'
import { markInboundRead } from '@/lib/whatsapp/meta-api'

type Receipt = Parameters<typeof markInboundRead>[0]
const flowReceipt = new AsyncLocalStorage<{ receipt: Receipt; sent: boolean }>()

async function acknowledge(receipt: Receipt, typing: boolean) {
  try {
    await markInboundRead({ ...receipt, typing })
  } catch (error) {
    console.warn('[flows] WhatsApp read receipt failed:', error)
  }
}

export async function withFlowInboundReceipt<T>(receipt: Receipt, run: () => Promise<T>): Promise<T> {
  const state = { receipt, sent: false }
  try {
    return await flowReceipt.run(state, run)
  } finally {
    if (!state.sent) await acknowledge(receipt, false)
  }
}

export async function indicateFlowReply() {
  const state = flowReceipt.getStore()
  if (!state || state.sent) return
  state.sent = true
  await acknowledge(state.receipt, true)
}
