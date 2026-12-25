import type { Job, Pixels } from './decode.worker.ts'
import type { Catalog, Item } from './types.ts'
import { flipUrl, mediaUrl } from './catalog.ts'
import { shut } from './shut.ts'

type Done = (levels: Pixels[] | null) => void
/** How much may go to the graphics card in one frame, shared by every size of picture. More than this at once and the frame is late. */
export class Allowance {
  left = 0
  fresh() { this.left = 4e6 }
  /** How many rows of `width` pixels still fit, up to `want`. */
  rows(width: number, want: number) {
    const n = Math.min(want, Math.floor(this.left / (width * 4)))
    this.left -= n * width * 4
    return n
  }
}

/** Gives a picture's memory back now, not whenever the browser next tidies up. Safari can be hundreds of megabytes behind. */
export const letGo = (...all: Pixels[]) => { for (const x of all) (x.data.buffer as { transfer?: (n: number) => unknown }).transfer?.(0) }

/** A few workers share the decoding. */
export class Decoder {
  private workers: Worker[]
  private next = 1
  private waiting = new Map<number, { done: Done; w: number }>()
  private load: number[]
  constructor(count = Math.min(6, Math.max(2, (navigator.hardwareConcurrency || 4) - 4))) {
    this.workers = Array.from({ length: count }, (_, i) => {
      const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e) => this.finish(e.data, i)
      return w
    })
    this.load = this.workers.map(() => 0)
  }
  get(job: Omit<Job, 'n'>, done: Done): number {
    const n = this.next++
    let w = 0
    for (let i = 1; i < this.load.length; i++) if (this.load[i] < this.load[w]) w = i
    this.load[w]++
    this.waiting.set(n, { done, w })
    this.workers[w].postMessage({ ...job, n })
    return n
  }
  cancel(n: number) {
    const j = this.waiting.get(n)
    if (j) this.workers[j.w].postMessage({ cancel: n })
  }
  private finish(m: { n: number; levels?: Pixels[]; status?: number }, i: number) {
    shut(m.status)
    this.load[i]--
    const j = this.waiting.get(m.n)
    this.waiting.delete(m.n)
    j?.done(m.levels ?? null)
  }
}

interface PoolSpec { cell: [number, number]; grid: [number, number]; layers: number; mips: number; inflight: number; url: (it: Item) => string | null; rot: boolean; /** Most visits never need it, so it takes no room until then. */ rare?: boolean }

/** A texture array cut into equal cells, holding whichever pictures were wanted most recently. */
export class Pool {
  /** Nothing yet, for one that's rarely needed. */
  tex: WebGLTexture | null = null
  private last = 0
  readonly slotOf: Int32Array
  /** When each item's picture arrived, in seconds, so it can fade in. */
  readonly since: Float32Array
  readonly capacity: number
  private itemIn: Int32Array
  private used: Float64Array
  private pending = new Map<number, number>()
  /** Ones that didn't come, how often, and when to ask again: soon at first, then once a minute. The server may only be restarting. */
  private failed = new Map<number, { n: number; at: number }>()
  /** When the next of those still wanted is due, in milliseconds, or 0. */
  get due() { let at = 0; for (const f of this.failed.values()) at = at ? Math.min(at, f.at) : f.at; return at }
  private ready: { item: number; levels: Pixels[]; slot: number; level: number; row: number }[] = []
  private frame = 0
  private free: number[]
  private gl: WebGL2RenderingContext
  private dec: Decoder
  private items: Item[]
  private can: Allowance
  readonly spec: PoolSpec
  constructor(gl: WebGL2RenderingContext, dec: Decoder, can: Allowance, items: Item[], spec: PoolSpec) {
    this.can = can
    this.gl = gl
    this.dec = dec
    this.items = items
    this.spec = spec
    this.capacity = spec.grid[0] * spec.grid[1] * spec.layers
    this.slotOf = new Int32Array(items.length).fill(-1)
    this.since = new Float32Array(items.length)
    this.itemIn = new Int32Array(this.capacity).fill(-1)
    this.used = new Float64Array(this.capacity)
    this.free = Array.from({ length: this.capacity }, (_, i) => this.capacity - 1 - i)
    if (!spec.rare) this.make()
  }
  private make() {
    const { gl, spec } = this
    this.tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, spec.mips, gl.RGBA8, spec.cell[0] * spec.grid[0], spec.cell[1] * spec.grid[1], spec.layers)
    // The first thing written makes the browser clear all of it, which takes a quarter of a second. Better now than while a book opens.
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, spec.mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  /** Hands its room back once nobody's wanted anything from it for a while. */
  private rest(now: number) {
    if (!this.spec.rare || !this.tex || now - this.last < 20 || this.pending.size || this.ready.length) return
    this.gl.deleteTexture(this.tex)
    this.tex = null
    this.slotOf.fill(-1); this.itemIn.fill(-1); this.used.fill(0)
    this.free = Array.from({ length: this.capacity }, (_, i) => this.capacity - 1 - i)
  }
  /** Ask for these, best first. Call every frame. Returns true while something is still on its way. */
  want(list: number[], now: number): boolean {
    if (list.length) { this.last = now; if (!this.tex) this.make() } else this.rest(now)
    this.frame++
    const max = Math.min(list.length, this.capacity)
    const keep = new Set<number>()
    let started = 0
    for (let i = 0; i < max; i++) {
      const it = list[i]
      keep.add(it)
      const slot = this.slotOf[it]
      if (slot >= 0) this.used[slot] = this.frame
    }
    for (const [it, job] of this.pending) if (!keep.has(it)) {
      this.dec.cancel(job)
      this.pending.delete(it)
    }
    for (const it of this.failed.keys()) if (!keep.has(it)) this.failed.delete(it)
    // Nor is there any use for one that's here but was scrolled past before its turn.
    this.ready = this.ready.filter((r) => { const ok = r.slot >= 0 || keep.has(r.item); if (!ok) letGo(...r.levels); return ok })
    for (let i = 0; i < max && this.pending.size + this.ready.length < this.spec.inflight; i++) {
      const it = list[i]
      if (this.slotOf[it] >= 0 || this.pending.has(it) || (this.failed.get(it)?.at ?? 0) > performance.now()) continue
      if (this.ready.some((r) => r.item === it)) continue
      const url = this.spec.url(this.items[it])
      if (!url) continue
      started++
      const id = this.items[it].id
      const job = this.dec.get({ url, w: this.spec.cell[0], h: this.spec.cell[1], mips: this.spec.mips, rot: this.spec.rot ? this.items[it].rot ?? 0 : 0, fit: 'stretch' }, (levels) => {
        // One that was called off on the way isn't one that didn't come.
        const wanted = this.pending.get(it) === job
        if (wanted) this.pending.delete(it)
        if (levels) this.failed.delete(it)
        if (levels && this.items[it]?.id === id) this.ready.push({ item: it, levels, slot: -1, level: 0, row: 0 })
        else if (levels) letGo(...levels)
        else if (wanted) { const n = (this.failed.get(it)?.n ?? 0) + 1; this.failed.set(it, { n, at: performance.now() + Math.min(60000, 1000 * 2 ** n) }) }
      })
      this.pending.set(it, job)
    }
    this.upload(now)
    return started > 0 || this.pending.size > 0 || this.ready.length > 0
  }
  reorder(items: Item[], was: number[]) {
    this.items = items
    const slots = this.slotOf.slice(), since = this.since.slice()
    this.itemIn.fill(-1)
    was.forEach((j, i) => {
      this.slotOf[i] = slots[j]
      this.since[i] = since[j]
      if (slots[j] >= 0) this.itemIn[slots[j]] = i
    })
    for (const job of this.pending.values()) this.dec.cancel(job)
    this.pending.clear()
    this.failed.clear()
    for (const r of this.ready) { letGo(...r.levels); if (r.slot >= 0) { this.used[r.slot] = 0; this.free.push(r.slot) } }
    this.ready = []
  }
  forget(item: number) {
    const s = this.slotOf[item]
    if (s < 0) return
    this.slotOf[item] = -1
    this.itemIn[s] = -1
    this.free.push(s)
  }
  private upload(now: number) {
    const { gl, spec, ready } = this
    if (!ready.length || this.can.left <= 0) return
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
    const [gx, gy] = spec.grid
    while (ready.length) {
      const r = ready[0]
      if (r.slot < 0) {
        if (this.slotOf[r.item] >= 0 || (r.slot = this.take()) < 0) { letGo(...r.levels); ready.shift(); continue }
        // Nobody else gets this place while it's being filled.
        this.used[r.slot] = Infinity
      }
      const layer = Math.floor(r.slot / (gx * gy)), cx = r.slot % gx, cy = Math.floor(r.slot / gx) % gy
      while (r.level < r.levels.length) {
        const i = r.level, { data, width, height } = r.levels[i], n = this.can.rows(width, height - r.row)
        if (n <= 0) return
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i, (cx * spec.cell[0]) >> i, ((cy * spec.cell[1]) >> i) + r.row, layer, width, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, data, r.row * width * 4)
        if ((r.row += n) >= height) { letGo(r.levels[i]); r.level++; r.row = 0 }
      }
      ready.shift()
      this.slotOf[r.item] = r.slot
      this.itemIn[r.slot] = r.item
      this.used[r.slot] = this.frame
      this.since[r.item] = now
    }
  }
  private take(): number {
    if (this.free.length) return this.free.pop()!
    let best = -1, oldest = this.frame
    for (let i = 0; i < this.capacity; i++) if (this.used[i] < oldest) {
      oldest = this.used[i]
      best = i
    }
    if (best >= 0) {
      const was = this.itemIn[best]
      if (was >= 0) this.slotOf[was] = -1
    }
    return best
  }
}

/** What's being held decides how much of the graphics card it may use. A phone or tablet closes a page that takes too much, and shows fewer pictures at once. */
export type Held = 'phone' | 'tablet' | 'desk'
/** How many of each size are kept: 36 small ones to a layer, one large one, one strip of film. No picture is wider than a phone's screen, so its large ones are smaller too. */
const KEEP = {
  phone: { mid: 4, large: 9, cell: 1024, flip: 8 },
  tablet: { mid: 6, large: 12, cell: 1280, flip: 12 },
  desk: { mid: 12, large: 26, cell: 1280, flip: 16 },
}

/** Every size of picture the space needs, from a 64 px cell that's always there to a 1280 px one. */
export class Textures {
  micro: WebGLTexture
  mid: Pool
  large: Pool
  flip: Pool
  readonly dec = new Decoder()
  readonly can = new Allowance()
  microReady: Promise<void>
  constructor(gl: WebGL2RenderingContext, cat: Catalog, held: Held = 'desk') {
    const keep = KEEP[held]
    const { page, pages, stamp, cell } = cat.micro
    this.micro = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.micro)
    const mips = Math.log2(cell) - 1
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, mips, gl.RGBA8, page, page, pages)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const load = async (i: number) => {
      const res = await fetch(`/lib/media/micro-${i}.jpg?${stamp}`)
      shut(res.status)
      if (!res.ok) throw new Error(String(res.status))
      const bmp = await createImageBitmap(await res.blob())
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.micro)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, page, page, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      bmp.close()
    }
    const smooth = () => { gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.micro); gl.generateMipmap(gl.TEXTURE_2D_ARRAY) }
    // The page opens even when one of these won't come. It keeps asking, and the sharper pictures arrive on their own.
    const again = (i: number, wait: number) => void setTimeout(() => load(i).then(smooth, () => again(i, Math.min(60000, wait * 2))), wait)
    this.microReady = Promise.all(Array.from({ length: pages }, (_, i) => load(i).catch(() => again(i, 1000)))).then(smooth)
    this.mid = new Pool(gl, this.dec, this.can, cat.items, { cell: [320, 320], grid: [6, 6], layers: keep.mid, mips: 4, inflight: 24, url: (it) => mediaUrl(it, 's'), rot: true })
    this.large = new Pool(gl, this.dec, this.can, cat.items, { cell: [keep.cell, keep.cell], grid: [1, 1], layers: keep.large, mips: 4, inflight: 4, url: (it) => mediaUrl(it, 'm'), rot: true })
    this.flip = new Pool(gl, this.dec, this.can, cat.items, { cell: [1152, 576], grid: [1, 1], layers: keep.flip, mips: 2, inflight: 4, url: (it) => (it.flip ? flipUrl(it) : null), rot: false, rare: held !== 'desk' })
  }
  reorder(items: Item[], was: number[]) {
    for (const p of [this.mid, this.large, this.flip]) p.reorder(items, was)
  }
}
