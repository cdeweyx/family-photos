// The one picture he has landed on, at full detail, or the film itself when it's a scene.
import type { Item } from '../core/types.ts'
import { mediaUrl, videoUrl } from '../core/catalog.ts'
import type { Painter } from './gl.ts'

const SLICE = 160
export class Detail {
  item = -1
  /** Seconds since the full picture was ready, or -1. */
  ready = -1
  video: HTMLVideoElement | null = null
  sound = true
  private n = 0
  private it: Item | null = null
  private parts: ImageBitmap[] = []
  private row = 0
  private tex: WebGLTexture | null = null
  private fresh = false
  private worker = new Worker(new URL('./detail.worker.ts', import.meta.url), { type: 'module' })
  private paint: Painter
  constructor(paint: Painter) {
    this.paint = paint
    this.worker.onmessage = (e) => this.got(e.data)
  }
  open(i: number, it: Item) {
    if (this.item === i) return
    this.close()
    this.item = i
    this.it = it
    if (it.k === 's' && it.v) return this.play(it)
    this.worker.postMessage({ n: this.n, url: mediaUrl(it, 'l'), long: 2880, rot: it.r ? 0 : it.rot ?? 0, slice: SLICE })
  }
  close() {
    this.n++
    this.item = -1
    this.ready = -1
    this.it = null
    this.parts.forEach((p) => p.close())
    this.parts = []
    this.paint.focus = this.paint.none
    if (this.tex) this.paint.gl.deleteTexture(this.tex)
    this.tex = null
    if (this.video) {
      this.video.pause()
      this.video.removeAttribute('src')
      this.video.load()
      this.video = null
    }
  }
  private got(m: { n: number; w: number; h: number; parts?: ImageBitmap[] }) {
    if (m.n !== this.n || !m.parts) return void m.parts?.forEach((p) => p.close())
    const gl = this.paint.gl
    this.tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(m.w, m.h))) + 1, gl.RGBA8, m.w, m.h)
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    this.paint.focusLods = Math.log2(Math.max(m.w, m.h))
    this.parts = m.parts
    this.row = 0
  }
  private play(it: Item) {
    const v = document.createElement('video')
    v.muted = !this.sound
    v.playsInline = true
    v.preload = 'auto'
    v.src = videoUrl(it)
    v.currentTime = it.a ?? 0
    const seen = () => {
      this.fresh = true
      if (this.video === v) v.requestVideoFrameCallback(seen)
    }
    v.requestVideoFrameCallback(seen)
    // A page can't start sound before the first click. Play silently rather than not at all.
    v.play().catch(() => {
      v.muted = true
      v.play().catch(() => {})
    })
    this.video = v
    this.tex = this.paint.blank()
    this.paint.focusLods = 0
  }
  /** Call once a frame. A slice or a film frame goes up, never more. */
  step(dt: number) {
    const gl = this.paint.gl
    if (this.ready >= 0) this.ready += dt
    if (this.video && this.it) {
      const { a = 0, b = a + 3 } = this.it
      if (this.video.currentTime >= b - 0.05 || this.video.currentTime < a - 0.5) this.video.currentTime = a
      if (this.fresh && this.tex && this.video.readyState >= 2) {
        gl.activeTexture(gl.TEXTURE7)
        gl.bindTexture(gl.TEXTURE_2D, this.tex)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.video)
        this.fresh = false
        if (this.ready < 0) this.ready = 0
        this.paint.focus = this.tex
      }
      return
    }
    const p = this.parts.shift()
    if (!p || !this.tex) return
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.row, p.width, p.height, gl.RGBA, gl.UNSIGNED_BYTE, p)
    this.row += p.height
    p.close()
    if (!this.parts.length) {
      gl.generateMipmap(gl.TEXTURE_2D)
      this.paint.focus = this.tex
      this.ready = 0
    }
  }
}
