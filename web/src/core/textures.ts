import type { Job, Pixels } from './decode.worker.ts'
import type { Catalog, Item } from './types.ts'
import { flipUrl, mediaUrl } from './catalog.ts'
import { shut } from './shut.ts'

type Done = (levels: Pixels[] | null) => void
/** How much may go to the graphics card in one frame, shared by every size of picture. More than this at once and the frame is late. */
export class Allowance {
  left = 0
  fresh(times = 1) { this.left = 4e6 * times }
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

interface PoolSpec { cell: [number, number]; grid: [number, number]; layers: number; mips: number; inflight: number; url: (it: Item) => string | null; rot: boolean; /** Most visits never need it, so it takes no room until then. */ rare?: boolean; /** Each has its own place and keeps it, and one that's been asked for always comes. */ stays?: boolean }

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
  /** How long the last one took to come, in milliseconds. */
  took = Infinity
  /** Ones that didn't come, how often, and when to ask again: soon at first, then once a minute. The server may only be restarting. */
  private failed = new Map<number, { n: number; at: number }>()
  /** It didn't come, and it isn't time to ask again. */
  off(it: number) { return (this.failed.get(it)?.at ?? 0) > performance.now() }
  /** The ones it's waiting to ask for again. */
  get late() { return [...this.failed.keys()].filter((it) => this.off(it)) }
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
  /** Hands it back now, when something else needs the room more. */
  clear(now: number) { if (this.spec.rare && this.tex) { this.want([], now); this.last = -Infinity; this.rest(now) } }
  /** Ask for these, best first. Call every frame. Returns true while something is still on its way. */
  want(list: number[], now: number, inflight = this.spec.inflight): boolean {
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
    if (!this.spec.stays) for (const [it, job] of this.pending) if (!keep.has(it)) {
      this.dec.cancel(job)
      this.pending.delete(it)
    }
    for (const it of this.failed.keys()) if (!keep.has(it)) this.failed.delete(it)
    // Nor is there any use for one that's here but was scrolled past before its turn.
    this.ready = this.ready.filter((r) => { const ok = this.spec.stays || r.slot >= 0 || keep.has(r.item); if (!ok) letGo(...r.levels); return ok })
    for (let i = 0; i < max && this.pending.size + this.ready.length < inflight; i++) {
      const it = list[i]
      if (this.slotOf[it] >= 0 || this.pending.has(it) || this.off(it)) continue
      if (this.ready.some((r) => r.item === it)) continue
      const url = this.spec.url(this.items[it])
      if (!url) continue
      started++
      const id = this.items[it].id, asked = performance.now()
      const job = this.dec.get({ url, w: this.spec.cell[0], h: this.spec.cell[1], mips: this.spec.mips, rot: this.spec.rot ? this.items[it].rot ?? 0 : 0, fit: 'stretch' }, (levels) => {
        // One that was called off on the way isn't one that didn't come.
        const wanted = this.pending.get(it) === job
        if (wanted) this.pending.delete(it)
        if (levels) { this.failed.delete(it); this.took = performance.now() - asked }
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
        if (this.slotOf[r.item] >= 0 || (r.slot = this.spec.stays ? r.item : this.take()) < 0) { letGo(...r.levels); ready.shift(); continue }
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

/** How many colors to a row. */
const TINTS = 64
/** On a quick line everything's here before anyone could look at a blank, so it comes up at once. */
const SOON = 0.9
/** How far a picture has come up, 0 to 1, `t` seconds after its sheet came. Each starts in its own time, so a sheet never shows as a block. */
export function developed(t: number, n: number, soon: boolean): number {
  const x = soon ? t / 0.16 : (t - ((n * 0.618034) % 1) * 0.3) / 0.5, k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}
/** The sheets still to come: those in sight, the fullest first, then the rest, the nearest to what's in sight first. `seen` is how many are in sight. */
export function sheetsFirst(sight: ArrayLike<number>, here: (s: number) => boolean): { list: number[]; seen: number } {
  const all = Array.from(sight, (_, s) => s), top = all.reduce((a, s) => (sight[s] > sight[a] ? s : a), 0), list = all.filter((s) => !here(s))
  list.sort((a, b) => sight[b] - sight[a] || Math.abs(a - top) - Math.abs(b - top) || a - b)
  return { list, seen: list.filter((s) => sight[s] > 0).length }
}

/** Every size of picture the space needs, from a 64 px cell that's always there to a 1280 px one. */
export class Textures {
  /** Every picture at 64 px, on sheets that stay. They come a few at a time, the ones in sight first. */
  sheets: Pool
  mid: Pool
  large: Pool
  flip: Pool
  readonly dec = new Decoder()
  readonly can = new Allowance()
  /** Each picture's own color, and how far it's come up from that, 0 to 255. Until its sheet is here it's a blank print. */
  readonly tint: WebGLTexture
  private ink: Uint8Array
  private up: Uint8Array
  private per: number
  private first = -1
  /** Every sheet is here and every picture has come up. */
  whole = false
  private gl: WebGL2RenderingContext
  /** `made` is every picture in the order the sheets were made in. */
  constructor(gl: WebGL2RenderingContext, cat: Catalog, held: Held = 'desk', made: Item[] = cat.items) {
    const keep = KEEP[held]
    const { page, pages, stamp, cell } = cat.micro
    this.gl = gl
    this.per = (page / cell) ** 2
    this.up = new Uint8Array(pages)
    this.sheets = new Pool(gl, this.dec, this.can, Array.from({ length: pages }, (_, i) => ({ id: String(i) }) as Item), { cell: [page, page], grid: [1, 1], layers: pages, mips: Math.log2(cell) - 1, inflight: 3, url: (it) => `/lib/media/micro-${it.id}.jpg?${stamp}`, rot: false, stays: true })
    const n = made.length
    this.ink = new Uint8Array(TINTS * Math.ceil(n / TINTS) * 4)
    made.forEach((it, i) => { const c = parseInt(it.c?.replace('#', '') ?? '', 16); const v = Number.isNaN(c) ? 0xb9c0c6 : c; this.ink[i * 4] = v >> 16; this.ink[i * 4 + 1] = (v >> 8) & 255; this.ink[i * 4 + 2] = v & 255 })
    this.tint = gl.createTexture()!
    // This place is never used for anything else, so it's set once.
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, this.tint)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TINTS, this.ink.length / 4 / TINTS)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    this.colors()
    this.mid = new Pool(gl, this.dec, this.can, cat.items, { cell: [320, 320], grid: [6, 6], layers: keep.mid, mips: 4, inflight: 24, url: (it) => mediaUrl(it, 's'), rot: true })
    this.large = new Pool(gl, this.dec, this.can, cat.items, { cell: [keep.cell, keep.cell], grid: [1, 1], layers: keep.large, mips: 4, inflight: 4, url: (it) => mediaUrl(it, 'm'), rot: true })
    this.flip = new Pool(gl, this.dec, this.can, cat.items, { cell: [1152, 576], grid: [1, 1], layers: keep.flip, mips: 2, inflight: 4, url: (it) => (it.flip ? flipUrl(it) : null), rot: false, rare: held !== 'desk' })
  }
  private colors() {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE7)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TINTS, this.ink.length / 4 / TINTS, gl.RGBA, gl.UNSIGNED_BYTE, this.ink)
    gl.activeTexture(gl.TEXTURE0)
  }
  /** Which sheet a cell is on. */
  sheetOf(cell: number) { return Math.floor(cell / this.per) }
  /** Asks for sheets and brings up what's on the ones that have come. `sight` is how much of the screen each one would fill, and `rest` is how many of the others may come along. True while there's more to do. */
  develop(sight: ArrayLike<number>, rest: number, now: number): boolean {
    if (this.whole) return false
    if (this.first < 0) this.first = now
    // One that won't come doesn't hold up the others. It keeps its turn, and is asked for again in time.
    const { list, seen } = sheetsFirst(sight, (s) => this.sheets.slotOf[s] >= 0 || this.sheets.off(s)), late = this.sheets.late
    // On a slow line a few at a time, so the first ones are whole sooner. A quick one can take many small ones at once.
    const coming = this.sheets.want([...list.slice(0, seen + rest), ...late], now, this.sheets.took < 250 && this.sheets.spec.cell[0] < 1024 ? 12 : 3)
    let changed = false, fading = false
    for (let s = 0; s < this.up.length; s++) {
      if (this.up[s] || this.sheets.slotOf[s] < 0) continue
      const from = s * this.per, to = Math.min(this.ink.length / 4, from + this.per), t = now - this.sheets.since[s], soon = this.sheets.since[s] - this.first < SOON
      let done = true
      for (let n = from; n < to; n++) { const a = developed(t, n, soon); if (a < 1) done = false; this.ink[n * 4 + 3] = Math.round(a * 255) }
      if (done) this.up[s] = 1; else fading = true
      changed = true
    }
    if (changed) this.colors()
    this.whole = this.up.every((x) => x > 0)
    return coming || fading
  }
  reorder(items: Item[], was: number[]) {
    for (const p of [this.mid, this.large, this.flip]) p.reorder(items, was)
  }
}
