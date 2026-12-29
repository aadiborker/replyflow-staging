'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Phone } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

type Call = {
  call_id: string
  phone_number_id: string
  caller: string | null
  offer: string | null
  state: 'ringing' | 'active' | 'closing'
  answer?: string | null
  outbound_accepted?: boolean
}

const endpoint = '/api/whatsapp/calls'
const OutboundCall = createContext<{
  dial: (conversationId: string) => void
  disabled: boolean
} | null>(null)

export function WhatsAppCallButton({ conversationId }: { conversationId: string }) {
  const outbound = useContext(OutboundCall)
  if (!outbound) return null
  return (
    <Button variant="ghost" size="icon" className="size-8" title="Call on WhatsApp"
      aria-label="Call on WhatsApp" disabled={outbound.disabled}
      onClick={() => outbound.dial(conversationId)}>
      <Phone className="size-4" aria-hidden="true" />
    </Button>
  )
}

function callRequest(call: Call, action: 'accept' | 'reject' | 'terminate', sdp?: string) {
  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callId: call.call_id, phoneNumberId: call.phone_number_id, action, sdp }),
    keepalive: action === 'terminate',
  })
}

function waitForIce(peer: RTCPeerConnection) {
  return new Promise<void>((resolve, reject) => {
    if (peer.iceGatheringState === 'complete') {
      resolve()
      return
    }
    const timeout = window.setTimeout(() => {
      peer.removeEventListener('icegatheringstatechange', onChange)
      reject(new Error('Could not prepare the call connection in time'))
    }, 7_000)
    function onChange() {
      if (peer.iceGatheringState !== 'complete') return
      window.clearTimeout(timeout)
      peer.removeEventListener('icegatheringstatechange', onChange)
      resolve()
    }
    peer.addEventListener('icegatheringstatechange', onChange)
  })
}

export function IncomingWhatsAppCall({ children }: { children: ReactNode }) {
  const [ringing, setRinging] = useState<Call | null>(null)
  const [active, setActive] = useState<Call | null>(null)
  const [busy, setBusy] = useState(false)
  const [muted, setMuted] = useState(false)
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [outbound, setOutbound] = useState(false)
  const [outboundConnected, setOutboundConnected] = useState(false)
  const dialing = useRef(false)
  const actionPending = useRef(false)
  const audio = useRef<HTMLAudioElement>(null)
  const media = useRef<{ peer: RTCPeerConnection; mic: MediaStream } | null>(null)
  const current = useRef<Call | null>(null)
  const mounted = useRef(false)

  function releaseMedia() {
    const session = media.current
    media.current = null
    session?.peer.close()
    session?.mic.getTracks().forEach(track => track.stop())
    if (audio.current) audio.current.srcObject = null
  }

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    let timer: number
    function disconnect() {
      const call = current.current
      current.current = null
      releaseMedia()
      if (call) void callRequest(call, 'terminate').catch(() => {})
    }
    async function poll() {
      const observed = current.current
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal })
        if (response.status === 401 || response.status === 403) {
          disconnect()
          setRinging(null)
          setActive(null)
          return
        }
        if (!response.ok) return
        const { calls }: { calls: Call[] } = await response.json()
        if (controller.signal.aborted) return
        setRinging(calls.find(call => call.state === 'ringing') ?? null)
        if (!observed || observed !== current.current) return
        const updated = calls.find(call => call.call_id === observed.call_id &&
          call.phone_number_id === observed.phone_number_id && call.state !== 'ringing')
        if (!updated) {
          current.current = null
          releaseMedia()
          setActive(null)
          return
        }
        const session = media.current
        if (dialing.current && session) {
          try {
            if (updated.answer && session.peer.signalingState === 'have-local-offer') {
              await session.peer.setRemoteDescription({ type: 'answer', sdp: updated.answer })
            }
            if (current.current === observed && updated.outbound_accepted && session.peer.remoteDescription) {
              session.mic.getAudioTracks().forEach(track => { track.enabled = true })
              dialing.current = false
              setOutboundConnected(true)
            }
          } catch {
            if (current.current === observed) {
              disconnect()
              setActive(null)
              toast.error('Could not connect WhatsApp call audio')
            }
          }
        }
      } catch {
        // Retain the current call during a transient polling failure.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 2_000)
      }
    }
    function onPageHide() {
      disconnect()
      setActive(null)
    }
    void poll()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      mounted.current = false
      controller.abort()
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', onPageHide)
      disconnect()
    }
  }, [])

  async function prepareMedia(offer?: string) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('WhatsApp calling requires microphone access in a secure browser session')
    }
    setMuted(false)
    setAudioBlocked(false)
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (!mounted.current) {
      mic.getTracks().forEach(track => track.stop())
      return
    }
    const stun = process.env.NEXT_PUBLIC_WHATSAPP_CALL_STUN_URL
    let peer: RTCPeerConnection
    try {
      peer = new RTCPeerConnection({ iceServers: stun ? [{ urls: stun }] : [] })
    } catch (error) {
      mic.getTracks().forEach(track => track.stop())
      throw error
    }
    media.current = { peer, mic }
    const speakers = new MediaStream()
    peer.ontrack = ({ track }) => {
      if (media.current?.peer !== peer || !audio.current) return
      speakers.addTrack(track)
      audio.current.srcObject = speakers
      void audio.current.play().catch(() => {
        if (media.current?.peer === peer) setAudioBlocked(true)
      })
    }
    const track = mic.getAudioTracks()[0]
    track.enabled = false
    if (offer) {
      await peer.setRemoteDescription({ type: 'offer', sdp: offer })
      const transceiver = peer.getTransceivers().find(item => item.receiver.track.kind === 'audio')
      if (!transceiver) throw new Error('The incoming call did not offer audio')
      transceiver.direction = 'sendrecv'
      await transceiver.sender.replaceTrack(track)
      await peer.setLocalDescription(await peer.createAnswer())
    } else {
      peer.addTrack(track, mic)
      await peer.setLocalDescription(await peer.createOffer())
    }
    await waitForIce(peer)
    const sdp = peer.localDescription?.sdp
    if (!sdp) throw new Error('Could not prepare the call audio')
    return sdp
  }

  async function dial(conversationId: string) {
    if (actionPending.current || current.current) return
    actionPending.current = true
    setBusy(true)
    try {
      const sdp = await prepareMedia()
      if (!mounted.current || !media.current || !sdp) return
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'connect', conversationId, sdp }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.call) throw new Error(result?.error ?? 'Could not start the WhatsApp call')
      const call: Call = result.call
      if (!mounted.current || !media.current) {
        void callRequest(call, 'terminate').catch(() => {})
        return
      }
      current.current = call
      dialing.current = true
      setOutbound(true)
      setOutboundConnected(false)
      setActive(call)
    } catch (error) {
      releaseMedia()
      if (mounted.current) toast.error(error instanceof Error ? error.message : 'Could not start the WhatsApp call')
    } finally {
      actionPending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  async function act(call: Call, action: 'accept' | 'reject' | 'terminate') {
    if (actionPending.current) return
    actionPending.current = true
    setBusy(true)
    try {
      let sdp: string | undefined
      if (action === 'accept') {
        if (!call.offer) throw new Error('The incoming call is no longer available')
        sdp = await prepareMedia(call.offer)
        if (!sdp || !media.current) return
      }
      if (!mounted.current) return
      const response = await callRequest(call, action, sdp)
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error ?? 'The call action failed')
      }
      if (action === 'accept') {
        if (!mounted.current || !media.current) {
          void callRequest(call, 'terminate').catch(() => {})
          return
        }
        current.current = call
        dialing.current = false
        setOutbound(false)
        media.current.mic.getAudioTracks().forEach(track => { track.enabled = true })
        setActive(call)
      }
      if (action === 'terminate') {
        current.current = null
        releaseMedia()
        setActive(null)
      }
      setRinging(previous => previous?.call_id === call.call_id ? null : previous)
    } catch (error) {
      if (action === 'accept') releaseMedia()
      if (mounted.current) toast.error(error instanceof Error ? error.message : 'The call action failed')
    } finally {
      actionPending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const call = active ?? ringing
  return (
    <OutboundCall.Provider value={{ dial: conversationId => void dial(conversationId), disabled: busy || !!active }}>
      {children}
      <audio ref={audio} autoPlay />
      {call && (
        <section aria-label="WhatsApp call" className="fixed inset-x-3 bottom-4 z-50 rounded-lg border bg-background p-4 shadow-lg sm:left-auto sm:right-4 sm:w-96">
          <p role="status" className="flex items-center gap-2 font-medium">
            <Phone className="size-4" aria-hidden="true" />
            {active ? (outbound && !outboundConnected ? 'Calling on WhatsApp…' : 'WhatsApp call in progress') : 'Incoming WhatsApp call'}
          </p>
          <p className="mt-1 truncate text-sm text-muted-foreground">{call.caller ?? 'WhatsApp caller'}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {active ? (
              <>
                <Button variant="outline" size="sm" disabled={outbound && !outboundConnected} onClick={() => {
                  media.current?.mic.getAudioTracks().forEach(track => { track.enabled = muted })
                  setMuted(!muted)
                }}>{muted ? 'Unmute' : 'Mute'}</Button>
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => void act(call, 'terminate')}>Hang up</Button>
                {audioBlocked && <Button variant="outline" size="sm" onClick={() => {
                  void audio.current?.play().then(() => setAudioBlocked(false)).catch(() => toast.error('Could not play call audio'))
                }}>Play audio</Button>}
              </>
            ) : (
              <>
                <Button size="sm" disabled={busy} onClick={() => void act(call, 'accept')}>Answer</Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void act(call, 'reject')}>Decline</Button>
              </>
            )}
          </div>
        </section>
      )}
    </OutboundCall.Provider>
  )
}
