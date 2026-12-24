// Stories told out loud: recording one, and hearing them again.
import { signal } from '@preact/signals'
import type { Item } from '../core/types.ts'
import { live } from './store.ts'

/** The picture whose story is being heard. */
export const hearing = signal<string | null>(null)
export const lengthOf = (it: Item) => (it.voices ?? []).reduce((a, v) => a + v.secs, 0)

const el = new Audio()
let turn = 0
/** Plays every recording of a picture, one after another. A film underneath goes quiet until it's over. */
export function hear(it: Item) {
  hush()
  if (!it.voices?.length) return
  const mine = ++turn, list = [...it.voices]
  hearing.value = it.id
  live.space?.hush(400)
  const next = () => {
    if (mine !== turn) return
    const v = list.shift()
    if (!v) return hush()
    el.src = `/lib/stories/${v.file}`
    el.onended = el.onerror = next
    el.play().catch(() => mine === turn && hush())
  }
  next()
}
export function hush() {
  turn++
  el.pause()
  if (hearing.value) { hearing.value = null; live.space?.unhush() }
}
export const hold = (on: boolean) => { if (hearing.value) { if (on) el.pause(); else void el.play().catch(() => {}) } }

export interface Take {
  stop(): Promise<{ sound: Blob; secs: number } | null>
  level(): number
  secs(): number
  /** It stopped, whether or not anyone asked it to. */
  over: Promise<void>
}
/** Starts listening. Rejects when there's no microphone or it isn't allowed. */
export async function record(): Promise<Take> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  const quiet = () => stream.getTracks().forEach((t) => t.stop())
  try {
    const type = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
    const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 96_000 })
    const parts: Blob[] = []
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    const ctx = new AudioContext(), ear = ctx.createAnalyser()
    ear.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(ear)
    const wave = new Float32Array(ear.fftSize)
    const t0 = performance.now()
    let end = 0
    const secs = () => ((end || performance.now()) - t0) / 1000
    // It's only in memory until it's saved, so closing the tab asks first.
    const stay = (e: BeforeUnloadEvent) => e.preventDefault()
    const over = new Promise<void>((ok) => {
      rec.onstop = () => {
        end ||= performance.now()
        removeEventListener('beforeunload', stay)
        quiet()
        void ctx.close()
        ok()
      }
    })
    rec.start(1000)
    addEventListener('beforeunload', stay)
    return {
      secs, over,
      level() { ear.getFloatTimeDomainData(wave); let s = 0; for (const v of wave) s += v * v; return Math.min(1, Math.sqrt(s / wave.length) * 5) },
      async stop() {
        end ||= performance.now()
        if (rec.state !== 'inactive') rec.stop()
        await over
        return parts.length && secs() > 0.6 ? { sound: new Blob(parts, { type: rec.mimeType.split(';')[0] }), secs: secs() } : null
      },
    }
  } catch (e) {
    quiet()
    throw e
  }
}
