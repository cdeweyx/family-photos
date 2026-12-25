// A film's sound: brought to the same loudness as every other film, and never cut off or started with a click.
// The files aren't touched. All of this happens on the way to the speakers.
import { clamp } from '../core/spring.ts'

let ctx: AudioContext | null = null
const make = () => { try { ctx ??= new AudioContext() } catch { /* No sound to be had. The films still play. */ } }
/** Starting the Mac's sound takes a fifth of a second and stops everything while it does, so it's never under a press. Asked for its list of speakers first, the browser does the slow part in the background. */
export function warm() { const list = navigator.mediaDevices?.enumerateDevices?.(); if (list) void list.then(make, make); else make() }
/** Browsers only allow sound after a click or a key, so this has to be called from one. */
export function wake() {
  make()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
}

/** Nobody has clicked yet, and this browser won't have sound until they do. Chrome lets a film start and then stops it dead when its sound comes up, so it's asked first. */
export const blocked = () => ctx?.state !== 'running' && navigator.userActivation?.hasBeenActive === false

export class FilmSound {
  private el: HTMLVideoElement
  private out: GainNode | null = null
  /** What it's fading to, how long that takes and since when, for when there's only the volume to turn. */
  private now = 0
  private job = 0
  private level: number

  /** `db` brings this scene to the common loudness. With `mono` only one side of the tape has sound, so both ears get it. */
  constructor(el: HTMLVideoElement, db = 0, mono = false) {
    this.el = el
    this.level = Math.pow(10, db / 20)
    // Through the mixer only once it's running: a film that's plugged into a stopped one plays silent.
    if (ctx?.state === 'running') {
      const src = ctx.createMediaElementSource(el), level = ctx.createGain()
      this.out = ctx.createGain()
      this.out.gain.value = 0
      level.gain.value = this.level
      if (mono) {
        const split = ctx.createChannelSplitter(2), sum = ctx.createGain()
        sum.channelCount = 1
        sum.channelCountMode = 'explicit'
        sum.gain.value = 0.5
        src.connect(split)
        split.connect(sum, 0)
        split.connect(sum, 1)
        sum.connect(level)
      } else src.connect(level)
      level.connect(this.out).connect(ctx.destination)
    } else el.volume = 0
  }
  /** Fades from wherever it is. Resolves when it gets there, or when another fade takes over. */
  to(v: number, ms: number): Promise<void> {
    const mine = ++this.job, from = this.value(), t0 = performance.now()
    this.now = v
    if (this.out) {
      const g = this.out.gain, t = ctx!.currentTime
      g.cancelScheduledValues(t)
      g.setValueAtTime(from, t)
      g.linearRampToValueAtTime(v, t + ms / 1000)
      return new Promise((ok) => setTimeout(ok, ms))
    }
    return new Promise((ok) => {
      const step = () => {
        if (mine !== this.job) return ok()
        const k = clamp((performance.now() - t0) / ms, 0, 1)
        this.el.volume = clamp((from + (v - from) * k) * Math.min(1, this.level), 0, 1)
        if (k < 1) setTimeout(step, 12)
        else ok()
      }
      step()
    })
  }
  value() { return this.out ? this.out.gain.value : this.el.volume / Math.min(1, this.level) }
  get target() { return this.now }
  /** Let go of the mixer once the film is gone. */
  close() { this.job++; this.out?.disconnect() }
}
