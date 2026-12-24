import type { Item } from '../core/types.ts'
import { mediaUrl } from '../core/catalog.ts'

interface Tile { x: number; y: number; b: ImageBitmap }
export interface Deep { idx: number; tex: WebGLTexture; w: number; h: number; cap: number; used: number }

/** Full-size pictures for the one you're looking at and its neighbors, a few tiles a frame. */
export class DeepPictures {
  private gl: WebGL2RenderingContext
  private items: Item[]
  private workers: Worker[]
  private have = new Map<number, Deep>()
  private pending = new Map<number, { n: number; cap: number; w: number }>()
  private filling: { idx: number; cap: number; w: number; h: number; tiles: Tile[]; tex: WebGLTexture | null; levels: number }[] = []
  private failed = new Set<number>()
  private n = 1
  private frame = 0
  private keep: number
  private turn = 0
  constructor(gl: WebGL2RenderingContext, items: Item[], keep: number) {
    this.gl = gl
    this.items = items
    this.keep = keep
    this.workers = [0, 1].map(() => {
      const w = new Worker(new URL('./deep.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e) => this.done(e.data)
      return w
    })
  }
  get(idx: number): Deep | undefined { return this.have.get(idx) }
  want(list: { idx: number; cap: number }[], upload: boolean) {
    this.frame++
    for (const { idx } of list) {
      const d = this.have.get(idx)
      if (d) d.used = this.frame
    }
    for (const [idx, p] of this.pending) if (!list.some((l) => l.idx === idx)) {
      this.workers[p.w].postMessage({ cancel: p.n })
      this.pending.delete(idx)
    }
    for (const { idx, cap } of list) {
      if (this.pending.size >= 2) break
      const d = this.have.get(idx), it = this.items[idx]
      if (it.k !== 'p' || this.failed.has(idx) || this.pending.has(idx) || this.filling.some((f) => f.idx === idx)) continue
      if (d && (d.cap >= cap || Math.max(d.w, d.h) < d.cap)) continue
      const n = this.n++, w = this.turn++ % this.workers.length
      this.pending.set(idx, { n, cap, w })
      this.workers[w].postMessage({ n, url: mediaUrl(it, 'l'), rot: it.rot ?? 0, cap })
    }
    if (upload) this.fill()
  }
  private done(m: { n: number; w?: number; h?: number; tiles?: Tile[]; error?: string }) {
    for (const [idx, p] of this.pending) if (p.n === m.n) {
      this.pending.delete(idx)
      if (m.tiles) this.filling.push({ idx, cap: p.cap, w: m.w!, h: m.h!, tiles: m.tiles, tex: null, levels: 0 })
      else if (m.error) this.failed.add(idx)
      return
    }
    m.tiles?.forEach((t) => t.b.close())
  }
  private fill() {
    const { gl } = this
    const f = this.filling[0]
    if (!f) return
    if (!f.tex) {
      f.tex = gl.createTexture()!
      f.levels = Math.floor(Math.log2(Math.max(f.w, f.h))) - 3
      gl.bindTexture(gl.TEXTURE_2D, f.tex)
      gl.texStorage2D(gl.TEXTURE_2D, f.levels, gl.RGBA8, f.w, f.h)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return
    }
    gl.bindTexture(gl.TEXTURE_2D, f.tex)
    const t = f.tiles.shift()
    if (t) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, t.x, t.y, gl.RGBA, gl.UNSIGNED_BYTE, t.b)
      t.b.close()
      return
    }
    gl.generateMipmap(gl.TEXTURE_2D)
    this.filling.shift()
    const old = this.have.get(f.idx)
    if (old) gl.deleteTexture(old.tex)
    this.have.set(f.idx, { idx: f.idx, tex: f.tex, w: f.w, h: f.h, cap: f.cap, used: this.frame })
    while (this.have.size > this.keep) {
      let worst: Deep | null = null
      for (const d of this.have.values()) if (d.used < this.frame && (!worst || d.used < worst.used)) worst = d
      if (!worst) break
      gl.deleteTexture(worst.tex)
      this.have.delete(worst.idx)
    }
  }
}
