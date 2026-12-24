import type { Item } from '../core/types.ts'
import { videoUrl } from '../core/catalog.ts'
import { clamp } from '../core/spring.ts'

/** Home movies, played by a few hidden video elements and drawn as light like everything else. */
export interface Reel { idx: number; el: HTMLVideoElement; tex: WebGLTexture; src: string; ready: boolean; fresh: boolean; near: number; used: number; w: number; h: number }

export class Films {
  sound = false
  paused = false
  private gl: WebGL2RenderingContext
  private items: Item[]
  private reels: Reel[] = []
  private frame = 0
  constructor(gl: WebGL2RenderingContext, items: Item[]) {
    this.gl = gl
    this.items = items
  }
  private make(): Reel {
    const { gl } = this
    const el = document.createElement('video')
    el.muted = true
    el.playsInline = true
    el.preload = 'auto'
    el.disableRemotePlayback = true
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
    const r: Reel = { idx: -1, el, tex, src: '', ready: false, fresh: false, near: 0, used: 0, w: 0, h: 0 }
    const each = () => {
      const it = this.items[r.idx]
      if (it && el.currentTime >= it.a! - 0.1 && !el.seeking) r.fresh = true
      el.requestVideoFrameCallback(each)
    }
    el.requestVideoFrameCallback(each)
    this.reels.push(r)
    return r
  }
  private load(r: Reel, idx: number) {
    const it = this.items[idx]
    r.idx = idx
    r.ready = r.fresh = false
    r.near = 0
    r.el.pause()
    r.el.muted = true
    const src = videoUrl(it)
    if (r.src !== src) {
      r.src = src
      r.el.src = src
    }
    r.el.currentTime = it.a!
  }
  get(idx: number): Reel | undefined {
    const r = this.reels.find((q) => q.idx === idx)
    return r?.ready ? r : undefined
  }
  /** How far into the scene we are, 0 to 1, and its length. */
  progress(idx: number): number {
    const r = this.reels.find((q) => q.idx === idx), it = this.items[idx]
    return r ? clamp((r.el.currentTime - it.a!) / Math.max(0.1, it.b! - it.a!), 0, 1) : 0
  }
  /**
   * near: scenes close by with how close (1 is in the gate). The nearest plays, and because closeness
   * starts before you land, its sound comes up before its picture does.
   */
  tick(near: { idx: number; close: number }[], dt: number) {
    this.frame++
    const { gl } = this
    for (const { idx } of near.slice(0, 3)) {
      let r = this.reels.find((q) => q.idx === idx)
      if (!r) {
        const src = videoUrl(this.items[idx])
        const idle = this.reels.filter((q) => !near.some((n) => n.idx === q.idx) && q.near < 0.02)
        r = idle.find((q) => q.src === src) ?? (this.reels.length < 4 ? this.make() : idle.sort((a, b) => a.used - b.used)[0])
        if (!r) continue
        this.load(r, idx)
      }
      r.used = this.frame
    }
    for (const r of this.reels) {
      if (r.idx < 0) continue
      const it = this.items[r.idx]
      const close = near.find((n) => n.idx === r.idx)?.close ?? 0
      r.near += (close - r.near) * (1 - Math.exp(-dt / (close > r.near ? 0.35 : 0.16)))
      const play = close > 0.02 && !this.paused
      if (play && r.el.paused) void r.el.play().catch(() => {})
      else if (!play && !r.el.paused && (this.paused || r.near < 0.03)) r.el.pause()
      const left = it.b! - r.el.currentTime
      if (left <= 0.03 && !r.el.seeking) {
        r.el.currentTime = it.a!
      }
      const loud = this.sound ? r.near * r.near * clamp(left / 0.35, 0, 1) * clamp((r.el.currentTime - it.a!) / 0.25, 0, 1) : 0
      r.el.muted = !this.sound
      r.el.volume = clamp(loud, 0, 1)
      if (r.fresh && r.el.readyState >= 2) {
        r.fresh = false
        gl.bindTexture(gl.TEXTURE_2D, r.tex)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, r.el)
        r.w = r.el.videoWidth
        r.h = r.el.videoHeight
        r.ready = true
      }
    }
  }
  seek(idx: number, f: number) {
    const r = this.reels.find((q) => q.idx === idx), it = this.items[idx]
    if (!r || r.el.seeking) return
    r.el.currentTime = clamp(it.a! + f * (it.b! - it.a!), it.a!, it.b! - 0.2)
  }
  /** The page went out of sight: stop everything. The next frame picks it up again. */
  hush() { for (const r of this.reels) r.el.pause() }
}
