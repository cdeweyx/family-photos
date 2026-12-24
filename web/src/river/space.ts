// The one continuous space. Left to right is time, in and out is closeness.
// z: 0 everything, 1 years, 2 moments, 3 close, 4 one picture, past 4 inside the picture.
import type { Catalog, Item } from '../core/types.ts'
import { mediaUrl, videoUrl } from '../core/catalog.ts'
import { Spring, Zoom, clamp, lerp, rubber, smooth } from '../core/spring.ts'
import { Gpu, type Solo } from './gpu.ts'
import { lanes, layAll, thread, type Num, type Group, type Lane, type LaneBox, type LaneMark, type Layout } from './layout.ts'

export const PHOTO = 4
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]
const BLUE = rgb('#1f3fa8'), DEEP = rgb('#0e1d52'), DARK = rgb('#050a1f')
const DEEPEST = 5.6
const DEEP_STEP = 2.6

export interface Label { key: string; x: number; x1: number; y: number; text: string; sub?: string; alpha: number; kind: 'band' | 'moment' | 'gap'; index: number }
export interface Frame {
  z: number
  /** The item nearest the middle of the screen. */
  center: number
  /** Item under the pointer, or -1. */
  hover: number
  labels: Label[]
  /** Left and right edges of what's in view, as places along the strip, 0 to 1. */
  window: [number, number]
  open: number
  openRect: [number, number, number, number]
  settled: boolean
  strip: [number, number, number, number]
  lanes: { boxes: LaneBox[]; marks: LaneMark[]; alpha: number; off: number } | null
  scrubbing: boolean
  speed: number
  raised: [number, number, number, number, number]
  /** Turns a place in the space into a place on screen, for the line everything stands on. */
  line: LineView
}
export interface LineView {
  /** Which two levels it's between, and how far along. */
  a: Layout
  b: Layout
  u: number
  k: number
  x: (a: number, b: number) => number
  /** Up and down, and sizes, from the middle of the stage. */
  y: (a: number, b: number) => number
  size: (a: number, b: number) => number
  nums: { n: Num; m: Num }[]
  /** How much of it shows. */
  on: number
  /** How much is drawn so far, after a change of view. */
  drawn: number
  midY: number
  offY: number
}
const z0 = (s: Space) => s.z.x < 0.5
interface Pin { i: number; lx: number; ly: number }

export class Space {
  gpu: Gpu
  cat: Catalog
  items: Item[]
  groups: Group[] = []
  layouts: Layout[] = []
  /** The river as drawn along the bottom: always one line of time, even when the stage shows lanes. */
  stripL!: ReturnType<typeof thread>
  lanes: { boxes: LaneBox[]; marks: LaneMark[]; height: number } | null = null
  private laneList: Lane[] | null = null
  stripMarks: { label: string; x: number }[] = []
  order: Int32Array = new Int32Array(0)
  groupOf: Int32Array
  n: number
  z = new Zoom(0, 0.5)
  /** Where the pinned picture's pinned point sits on screen. */
  sx = new Spring(0, 0.5)
  offY = new Spring(0, 0.6)
  pin: Pin = { i: 0, lx: 0, ly: 0 }
  /** Position along the current level when nothing is zooming. */
  cam = new Spring(0, 0.16)
  zooming = false
  pinching = false
  glide = 0
  pointer = { x: -1e4, y: -1e4, inside: false, down: false }
  lens = new Spring(0, 0.32)
  hover = -1
  open = -1
  W = 0
  H = 0
  top = 84
  bottom = 104
  cur: Float32Array
  alpha: Float32Array
  from: Float32Array
  fromA: Float32Array
  delay: Float32Array
  morph = 1
  morphDur = 0.75
  reduced = false
  cross = 1
  scrubbing = false
  /** 0 to 1: how much of the interface shows. */
  chrome = new Spring(1, 0.5)
  stripOn = new Spring(0, 0.45)
  wipe = new Spring(0, 0.5)
  showBefore = false
  onFrame: (f: Frame) => void = () => {}
  onOpen: (i: number) => void = () => {}
  /** The browser wouldn't let a film start with its sound on. */
  onSilenced: () => void = () => {}
  onInput: () => void = () => {}
  /** The year whose number is at a point on the screen, or -1. */
  onNumber: (x: number, y: number) => number = () => -1
  /** A single tap on the picture that's already open. */
  onTapOpen: () => void = () => {}
  onVideo: (el: HTMLVideoElement | null) => void = () => {}
  paused = false
  dirty = 2
  speed = 0
  private last = 0
  private backs: { z: number; i: number; sx: number }[] = []
  private full: { i: number; now: Solo | null; before: Solo | null; since: number; job: number } = { i: -1, now: null, before: null, since: 0, job: 0 }
  video: HTMLVideoElement | null = null
  private videoFor = -1
  private videoTex: Solo | null = null
  private videoSince = 0
  private videoFresh = false
  muted = true
  /** Playing by itself. The open picture fills the room and comes very slowly closer. */
  touring = false
  private pushing: 0 | 1 | null = 0
  private pushed = 0
  push(on: 0 | 1 | null) { this.pushing = this.reduced && on ? null : on; this.wake() }
  /** Fade the sound out before leaving a film. */
  hush(ms: number) {
    const el = this.video, from = el?.volume ?? 0, t0 = performance.now()
    const down = () => { if (!el || this.video !== el) return; el.volume = from * clamp(1 - (performance.now() - t0) / ms, 0, 1); if (el.volume > 0) requestAnimationFrame(down) }
    down()
  }
  /** And brings it back up. */
  unhush(ms = 700) {
    const el = this.video, from = el?.volume ?? 1, t0 = performance.now()
    const up = () => { if (!el || this.video !== el) return; el.volume = from + (1 - from) * clamp((performance.now() - t0) / ms, 0, 1); if (el.volume < 1) requestAnimationFrame(up) }
    up()
  }
  /** The year or shelf a picture is under. */
  bandOf(i: number) { return this.groups[this.groupOf[i]]?.band }
  /** Straight to a picture with nothing in between, for when the screen is dark. */
  cut(i: number) {
    this.morph = 1
    this.z.set(PHOTO)
    this.offY.set(0)
    this.jumpTo(i)
    this.glide = 0
    this.wake()
  }
  /** Where to start a scene instead of its beginning, by item id. */
  startAt = new Map<string, number>()
  private wheelIdle = 0
  private bandStart: { key: string; from: number; to: number; label: string }[] = []
  private camSpeed = 0
  private lastCam = 0
  /** Where everything was a frame ago, so a move that's interrupted carries its speed into the next one. */
  private was = new Float32Array(0)
  private wasDt = 0
  private awake: Float32Array
  frames: number[] = []

  constructor(canvas: HTMLCanvasElement, cat: Catalog, opts: { small: boolean; reduced: boolean }) {
    this.cat = cat
    this.items = cat.items
    this.n = cat.items.length
    this.gpu = new Gpu(canvas, cat, opts.small)
    this.reduced = opts.reduced
    this.cur = new Float32Array(this.n * 4)
    this.was = new Float32Array(this.n * 4)
    this.alpha = new Float32Array(this.n)
    this.from = new Float32Array(this.n * 4)
    this.fromA = new Float32Array(this.n)
    this.delay = new Float32Array(this.n)
    this.groupOf = new Int32Array(this.n)
    this.awake = new Float32Array(this.n)
    this.woke = new Float32Array(this.n)
    this.lift = new Float32Array(this.n)
  }

  // ---- layout ----

  size(w: number, h: number, dpr: number) {
    const i = this.centerItem()
    this.W = w
    this.H = h
    this.top = w < 700 ? 112 : 84
    this.bottom = w < 700 ? 92 : 104
    this.gpu.resize(w, h, dpr)
    if (this.groups.length) {
      this.layout()
      this.jumpTo(i)
    }
    this.wake()
  }
  get stageH() { return this.H - this.top - this.bottom }
  get midY() { return this.top + this.stageH / 2 }

  private layout() {
    const head = this.W >= 1800 ? 104 : 80 // the words above an open picture, larger on a big screen
    const s = { w: this.W, h: this.stageH, pad: this.W < 700 ? 16 : 48, fullH: this.H - (this.W < 700 ? 262 : head + 150), top: (this.W < 700 ? 124 + (this.H - 262) / 2 : head + (this.H - head - 150) / 2) - this.midY }
    this.layouts = layAll(this.items, this.groups, s)
    this.stripL = thread(this.items, this.groups, s)
    this.lanes = null
    if (this.laneList) {
      const l = lanes(this.items, this.laneList, s)
      this.layouts[0] = l.layout
      this.lanes = l
    }
    this.order = Int32Array.from(this.groups.flatMap((g) => g.items))
    this.groupOf.fill(-1)
    this.groups.forEach((g, k) => g.items.forEach((i) => (this.groupOf[i] = k)))
    this.bandStart = []
    let at = 0
    for (const g of this.groups) {
      const b = this.bandStart[this.bandStart.length - 1]
      if (!b || b.key !== g.band) this.bandStart.push({ key: g.band, from: at, to: at + g.items.length, label: g.band.split('|').pop()! })
      else b.to += g.items.length
      at += g.items.length
    }
    const [cam] = this.stripBounds()
    this.stripMarks = this.bandStart.map((b) => ({ label: b.label, x: this.stripL.rect[this.order[b.from] * 4] - this.stripL.rect[this.order[b.from] * 4 + 2] / 2 - cam }))
    this.onLayout()
  }
  onLayout: () => void = () => {}
  private stripBounds() { return [(this.stripL.width - this.W) / 2] }

  /** Show a different set of pictures, or the same ones arranged another way. Everything flows to its new place. */
  show(groups: Group[], opts: { z?: number; at?: number; instant?: boolean; lanes?: Lane[] | null } = {}) {
    const first = this.groups.length === 0
    if (!first) this.snapshot(opts.at ?? this.centerItem())
    const keep = opts.at ?? this.centerItem()
    this.groups = groups
    this.laneList = opts.lanes ?? null
    this.layout()
    this.backs = []
    this.zooming = false
    // Nothing is being pointed at until the hand moves again.
    this.pointer.inside = false
    this.glide = 0
    if (opts.z !== undefined) this.z.set(opts.z)
    else this.z.set(Math.round(this.z.x))
    const target = this.groupOf[keep] >= 0 ? keep : this.nearest(keep)
    this.jumpTo(target)
    this.offY.set(0)
    if (first || opts.instant) this.morph = 1
    else { this.drawn.set(0); this.drawn.to = 1 }
    this.wake()
  }
  /** Same screen, new catalog. When nothing moved, nothing on screen moves either, and a film keeps playing. */
  replace(cat: Catalog, groups: Group[], at: number, lanes: Lane[] | null = null) {
    const same = cat.items.length === this.items.length && cat.items.every((it, i) => it.id === this.items[i].id) &&
      groups.length === this.groups.length && groups.every((g, k) => g.items.length === this.groups[k].items.length && g.band === this.groups[k].band && g.hero === this.groups[k].hero)
    if (same) {
      this.cat = cat
      this.items = cat.items
      this.groups = groups
      return this.wake()
    }
    const old = new Map(this.items.map((it, i) => [it.id, i]))
    const move = (a: Float32Array, k: number) => { const b = a.slice(); cat.items.forEach((it, i) => { const j = old.get(it.id) ?? i; for (let n = 0; n < k; n++) a[i * k + n] = b[j * k + n] }) }
    this.place()
    move(this.cur, 4)
    move(this.alpha, 1)
    this.gpu.reorder(cat, cat.items.map((it) => old.get(it.id) ?? 0))
    this.cat = cat
    this.items = cat.items
    this.from.set(this.cur)
    this.fromA.set(this.alpha)
    this.delay.fill(0)
    this.stopVideo()
    this.full = { i: -1, now: null, before: null, since: 0, job: 0 }
    const z = Math.round(this.z.to)
    this.groups = groups
    this.laneList = lanes
    this.layout()
    this.z.set(z)
    this.offY.set(z ? 0 : clamp(this.offY.x, this.lowest, 0))
    this.jumpTo(this.groupOf[at] >= 0 ? at : this.nearest(at))
    this.morph = 0
    this.wake()
  }
  /** Start on one picture in the dark: used by the opening. */
  beginAt(i: number) {
    this.z.set(PHOTO)
    this.jumpTo(i)
    this.pin = { i, lx: 0, ly: 0 }
    this.fadeIn.set(0)
    this.chrome.set(0)
    this.opening = i
    this.wake()
  }
  endFadeIn() { this.fadeIn.to = 1; this.fadeIn.response = 0.3; this.opening = -1 }
  private fadeIn = new Spring(1, 1.6)
  private opening = -1
  private nearest(i: number) {
    let best = this.order[0] ?? 0, d = Infinity
    for (const j of this.order) if (Math.abs(j - i) < d) { d = Math.abs(j - i); best = j }
    return best
  }
  private snapshot(center: number) {
    this.place()
    this.from.set(this.cur)
    this.fromA.set(this.alpha)
    const cx = this.cur[center * 4] || this.W / 2
    for (let i = 0; i < this.n; i++) {
      // Things that were far away start just past the edge, so nothing has to travel from miles off.
      const x = this.from[i * 4]
      const over = this.W * 0.35
      this.from[i * 4] = clamp(x, -over, this.W + over)
      this.delay[i] = clamp(Math.abs(x - cx) / this.W, 0, 1) * 0.22 + ((i * 7919) % 97) / 97 * 0.06
    }
    this.morph = 0
  }

  // ---- camera ----

  private level() { return clamp(Math.floor(this.z.x + 1e-6), 0, PHOTO) }
  private bounds(l: number): [number, number] {
    const L = this.layouts[l]
    const edge = l === 0 ? (L.width > this.W ? 16 : 0) : l >= PHOTO ? this.W / 2 : this.W * 0.06
    if (L.width + edge * 2 <= this.W) return [(L.width - this.W) / 2, (L.width - this.W) / 2]
    if (l === PHOTO) {
      const a = this.order[0], b = this.order[this.order.length - 1]
      return [L.rect[a * 4] - this.W / 2, L.rect[b * 4] - this.W / 2]
    }
    return [-edge, L.width - this.W + edge]
  }
  /** On a phone the whole life is wider than the screen, so the strip is there from the start. */
  get slides() { return !this.lanes && this.W < 700 && this.layouts.length > 0 && this.layouts[0].width > this.W }
  /** How far up the shelves can slide. */
  private get lowest() { return this.lanes ? Math.min(0, this.stageH + this.bottom - 28 - this.lanes.height) : 0 }
  /** Where the stage rests up and down at a level: only the shelves are taller than the room. */
  private restY(z: number, i: number) {
    if (z > 0.5 || !this.lanes) return 0
    const r = this.layouts[0].rect
    const y = r[i * 4 + 1], h = r[i * 4 + 3] / 2 + 30
    const now = this.offY.x
    // Already in view: stay put.
    if (Math.abs(this.z.x) < 0.02 && y - h + now > -this.stageH / 2 && y + h + now < this.stageH / 2) return clamp(now, this.lowest, 0)
    return clamp(-y, this.lowest, 0)
  }
  private camFor(l: number, pin: Pin, sx: number) {
    const r = this.layouts[l].rect
    const c = r[pin.i * 4] + pin.lx * r[pin.i * 4 + 2] - sx
    const [a, b] = this.bounds(l)
    return clamp(c, a, b)
  }

  /** Works out every tile's place for this instant. */
  place() {
    const z = this.z.x
    const { layouts, cur, alpha, W } = this
    const k = Math.min(PHOTO, this.level())
    const deep = Math.max(0, z - PHOTO)
    const u = k >= PHOTO ? 0 : z - k
    const A = layouts[k]
    const B = layouts[Math.min(PHOTO, k + 1)]
    const midY = this.midY
    const offY = this.offY.x
    if (deep > 1e-4) {
      // Inside one picture: everything scales around the pinned point.
      const s = Math.pow(DEEP_STEP, deep)
      const r = A.rect
      const i = this.pin.i
      const px = r[i * 4] + this.pin.lx * r[i * 4 + 2], py = r[i * 4 + 1] + this.pin.ly * r[i * 4 + 3]
      for (const j of this.order) {
        cur[j * 4] = this.sx.x + (r[j * 4] - px) * s
        cur[j * 4 + 1] = midY + py + offY + (r[j * 4 + 1] - py) * s
        cur[j * 4 + 2] = r[j * 4 + 2] * s
        cur[j * 4 + 3] = r[j * 4 + 3] * s
        alpha[j] = j === i ? 1 : Math.max(0, 1 - deep * 3)
      }
      return this.applyMorph()
    }
    const ra = A.rect, rb = B.rect
    let ca: number, cb: number
    if (this.zooming) {
      ca = this.camFor(k, this.pin, this.sx.x)
      cb = u > 0 ? this.camFor(k + 1, this.pin, this.sx.x) : 0
    } else {
      ca = this.cam.x
      cb = 0
    }
    const U = Math.pow(A.unit, 1 - u) * Math.pow(B.unit, u)
    const fa = (U / A.unit) * (1 - u), fb = (U / B.unit) * u
    // The pinned spot is where both layouts agree. Everything opens out from there.
    const sx = this.zooming ? clamp(this.sx.x, -W, W * 2) : W / 2
    const pa = ca + sx, pb = cb + sx
    this.see = { sx, pa, pb, fa, fb }
    for (const j of this.order) {
      const o = j * 4
      cur[o] = sx + (ra[o] - pa) * fa + (u > 0 ? (rb[o] - pb) * fb : 0)
      cur[o + 1] = midY + offY + ra[o + 1] * fa + rb[o + 1] * fb
      cur[o + 2] = ra[o + 2] * fa + rb[o + 2] * fb
      cur[o + 3] = ra[o + 3] * fa + rb[o + 3] * fb
      const aa = A.alpha[j], ab = B.alpha[j]
      alpha[j] = aa === ab ? aa : aa < ab ? smooth(0.5, 0.96, u) : 1 - smooth(0.04, 0.5, u)
    }
    if (z > PHOTO - 1 && this.chrome.x < 0.999) this.fillRoom(smooth(PHOTO - 0.5, PHOTO, z) * (1 - this.chrome.x))
    if (this.aside.x > 0.5 && z > PHOTO - 1) this.makeRoom(this.aside.x * smooth(PHOTO - 0.6, PHOTO, z))
    this.applyMorph()
  }
  private see = { sx: 0, pa: 0, pb: 0, fa: 1, fb: 0 }
  /** 0 before the first picture is lit, 1 after. */
  get lit() { return this.fadeIn.x }
  /** The line draws itself again whenever the pictures are arranged another way. */
  drawn = new Spring(1, 1.1)
  private lineView(): LineView {
    const k = Math.min(PHOTO, this.level()), z = this.z.x
    const A = this.layouts[k], B = this.layouts[Math.min(PHOTO, k + 1)]
    const { sx, pa, pb, fa, fb } = this.see
    const deep = z > PHOTO
    return {
      a: A, b: B, k, u: k >= PHOTO ? 0 : z - k,
      x: (a, b) => sx + (a - pa) * fa + (fb > 0 ? (b - pb) * fb : 0),
      y: (a, b) => this.midY + (k ? 0 : this.offY.x) + a * fa + b * fb,
      size: (a, b) => a * fa + b * fb,
      nums: (A.nums ?? []).map((n, i) => ({ n, m: B.nums?.[i] ?? n })),
      on: deep ? 1 - smooth(PHOTO, PHOTO + 0.2, z) : 1,
      drawn: this.reduced ? 1 : this.drawn.x, midY: this.midY, offY: this.offY.x,
    }
  }
  /** A panel on the right is open: the picture moves over so nothing covers it. */
  aside = new Spring(0, 0.42)
  private makeRoom(px: number) {
    const { cur, W, midY } = this
    const s = (W - px) / W, cx = (W - px) / 2
    for (const j of this.order) {
      const p = j * 4
      cur[p] = cx + (cur[p] - W / 2) * s
      cur[p + 1] = midY + (cur[p + 1] - midY) * s
      cur[p + 2] *= s
      cur[p + 3] *= s
    }
  }
  /** With nothing else showing, the open picture takes the whole room. */
  private fillRoom(t: number) {
    const { cur, W, H } = this
    let i = this.zooming ? this.pin.i : -1
    if (i < 0) { let d = Infinity; for (const j of this.order) if (Math.abs(cur[j * 4] - W / 2) < d) { d = Math.abs(cur[j * 4] - W / 2); i = j } }
    if (i < 0) return
    const o = i * 4, cx = W / 2, cy = cur[o + 1]
    const pad = W < 700 ? 0 : 26
    const s = lerp(1, Math.max(1, Math.min((H - pad * 2) / cur[o + 3], (W - pad * 2) / cur[o + 2])), t)
    const y = lerp(cy, H / 2, t)
    // The slow push goes toward the face, so nobody drifts out of their own picture. Films move enough already.
    const it = this.items[i], near = it.k === 'p' ? 1 + this.pushed * t : 1
    const fx = cx + (cur[o] - cx) * s + ((it.fx ?? 0.5) - 0.5) * cur[o + 2] * s, fy = y + ((it.fy ?? 0.5) - 0.5) * cur[o + 3] * s
    for (const j of this.order) {
      const p = j * 4
      cur[p] = fx + (cx + (cur[p] - cx) * s - fx) * near
      cur[p + 1] = fy + (y + (cur[p + 1] - cy) * s - fy) * near
      cur[p + 2] *= s * near
      cur[p + 3] *= s * near
    }
  }
  private applyMorph() {
    if (this.morph >= 1) return
    const { cur, from, fromA, alpha, delay } = this
    const t = this.morph * (this.morphDur + 0.3)
    for (let i = 0; i < this.n; i++) {
      const o = i * 4
      const p = clamp((t - delay[i]) / this.morphDur, 0, 1)
      const e = this.reduced ? 1 : 1 - Math.pow(1 - p, 3.4)
      if (this.groupOf[i] < 0) {
        // Leaving: shrinks where it stands.
        cur[o] = from[o]
        cur[o + 1] = from[o + 1]
        const s = this.reduced ? 1 : 1 - 0.4 * e
        cur[o + 2] = from[o + 2] * s
        cur[o + 3] = from[o + 3] * s
        alpha[i] = fromA[i] * (1 - smooth(0, 0.55, p))
        continue
      }
      if (fromA[i] < 0.01) {
        alpha[i] *= smooth(0.25, 0.9, p)
        const s = this.reduced ? 1 : lerp(0.72, 1, e)
        cur[o + 2] *= s
        cur[o + 3] *= s
        continue
      }
      cur[o] = lerp(from[o], cur[o], e)
      cur[o + 1] = lerp(from[o + 1], cur[o + 1], e)
      cur[o + 2] = lerp(from[o + 2], cur[o + 2], e)
      cur[o + 3] = lerp(from[o + 3], cur[o + 3], e)
      alpha[i] = lerp(fromA[i], alpha[i], smooth(0, 0.5, p))
    }
  }

  /** The picture at a point, or the closest one. */
  at(x: number, y: number, reach = 0): number {
    const { cur, alpha } = this
    let best = -1, bd = reach
    for (const j of this.order) {
      if (alpha[j] < 0.4) continue
      const o = j * 4
      const dx = Math.abs(x - cur[o]) - cur[o + 2] / 2, dy = Math.abs(y - cur[o + 1]) - cur[o + 3] / 2
      if (dx <= 0 && dy <= 0) return j
      const d = Math.hypot(Math.max(0, dx), Math.max(0, dy))
      if (d < bd) { bd = d; best = j }
    }
    return best
  }
  centerItem(): number {
    if (!this.order.length) return 0
    // While pictures trade places, others may cross the middle. The open one is still the open one.
    if (this.z.x > PHOTO - 0.02 && (this.zooming || this.morph < 1)) return this.pin.i
    const { cur } = this
    let best = this.order[0], d = Infinity
    for (const j of this.order) {
      const dx = Math.abs(cur[j * 4] - this.W / 2) + Math.abs(cur[j * 4 + 1] - this.midY) * 0.12
      if (dx < d && this.alpha[j] > 0.3) { d = dx; best = j }
    }
    return best
  }
  private pinAt(x: number, y: number, item?: number) {
    this.place()
    const i = item ?? (this.at(x, y, 1e9) >= 0 ? this.at(x, y, 1e9) : this.centerItem())
    const o = i * 4
    const { cur } = this
    this.pin = { i, lx: clamp((x - cur[o]) / Math.max(1, cur[o + 2]), -0.5, 0.5), ly: clamp((y - cur[o + 1]) / Math.max(1, cur[o + 3]), -0.5, 0.5) }
    this.sx.set(cur[o] + this.pin.lx * cur[o + 2])
    this.sizeUp()
    this.zooming = true
    this.glide = 0
  }
  /** Tell the zoom how big the picture it's following is at every level. */
  private sizeUp() {
    const i = this.pin.i
    this.z.follow(this.layouts.map((l) => l.rect[i * 4 + 2]), Math.log(DEEP_STEP))
  }
  /** How fast a picture is moving across the screen right now, in pixels a second. */
  private pace(i: number) {
    return this.wasDt > 0 ? clamp((this.cur[i * 4] - this.was[i * 4]) / this.wasDt, -9000, 9000) : 0
  }
  /** Zooming has finished on a whole level: hand the camera back to plain scrolling. */
  private land() {
    const l = clamp(Math.round(this.z.x), 0, PHOTO)
    this.cam.set(this.camFor(l, this.pin, this.sx.x))
    this.zooming = false
  }
  private jumpTo(i: number, sx = this.W / 2) {
    const l = clamp(Math.round(this.z.x), 0, PHOTO)
    const [a, b] = this.bounds(l)
    this.cam.set(clamp(this.layouts[l].rect[i * 4] - sx, a, b))
    this.pin = { i, lx: 0, ly: 0 }
    this.zooming = false
    this.place()
  }

  // ---- what people do ----

  wake() { this.dirty = 3 }

  pinchStart(x: number, y: number) {
    if (!this.pinching) this.pinAt(x, y, this.z.x > PHOTO - 0.05 && this.at(x, y) < 0 ? this.centerItem() : undefined)
    // A pause of a few frames in the middle of one pinch doesn't make it a second one.
    if (!this.pinching) this.fromAfar = this.z.x < PHOTO - 0.02 || (this.fromAfar && performance.now() - this.pinchDone < 350)
    this.pinching = true
    this.wake()
  }
  private fromAfar = false
  private pinchDone = 0
  /** How far in a picture goes: twice its size, or until one of its own dots fills one on the screen. Past that there's nothing more to see. */
  deepest(i: number) {
    const it = this.cat.items[i], w = this.layouts[PHOTO].rect[i * 4 + 2]
    // Tape and film have little to give up close.
    if (it.k === 's') return PHOTO + 0.35
    const own = it.r ? Math.min(it.w, 2880) : it.w
    return clamp(PHOTO + Math.log(Math.max(2, own / Math.max(1, w) / Math.min(2, devicePixelRatio || 1))) / Math.log(DEEP_STEP), PHOTO + 0.4, DEEPEST)
  }
  /** scale is relative: 1.02 means two percent bigger. */
  pinch(scale: number, x: number, dy = 0) {
    const z = this.z.x
    const k = clamp(Math.floor(z), 0, PHOTO)
    const step = k >= PHOTO ? DEEP_STEP : this.layouts[k + 1].unit / this.layouts[k].unit
    let dz = Math.log(scale) / Math.log(Math.max(1.4, step))
    if (z + dz < 0) dz *= 0.25
    // Coming in from the timeline stops at the whole picture. Going inside takes a second pinch.
    const max = this.fromAfar ? PHOTO : this.deepest(this.pin.i)
    if (z + dz > max) dz = Math.min(dz, Math.max(0, max - z) + 0.12 * (dz - Math.max(0, max - z)))
    const y0 = this.pinY()
    this.z.set(clamp(z + dz, -0.12, max + 0.1))
    this.sx.set(this.sx.x + (x - this.pinchX))
    this.pinchX = x
    this.place()
    // Keep the pinned point under the fingers up and down as well.
    this.offY.set(this.offY.x + y0 + dy - this.pinY())
    if (this.z.x > PHOTO + 0.1) {
      const [tx, ty] = this.strayed(this.z.x)
      this.sx.set(this.sx.x + tx * 0.6)
      this.offY.set(this.offY.x + ty * 0.6)
    }
    this.wake()
  }
  pinchX = 0
  private pinY() {
    const o = this.pin.i * 4
    return this.cur[o + 1] + this.pin.ly * this.cur[o + 3]
  }
  pinchEnd(v = 0) {
    if (!this.pinching) return
    this.pinching = false
    this.pinchDone = performance.now()
    const z = this.z.x
    if (z > PHOTO + 0.12 && !this.fromAfar) {
      this.z.to = clamp(z, PHOTO, this.deepest(this.pin.i))
      this.keepInside()
    } else {
      this.z.response = 0.42
      this.z.to = clamp(Math.round(z + clamp(v * 0.18, -0.45, 0.45)), 0, PHOTO)
      this.offY.response = 0.5
      this.offY.to = this.restY(this.z.to, this.pin.i)
      if (this.z.to === PHOTO) this.center(this.pin.i)
    }
    this.wake()
  }
  /** Bring the pinned picture to the middle as it opens. */
  private center(i: number) {
    if (this.pin.i !== i) return
    const w = this.layouts[PHOTO].rect[i * 4 + 2]
    this.sx.response = this.z.response
    this.sx.to = this.W / 2 + this.pin.lx * w
  }
  private keepInside() {
    const [dx, dy] = this.strayed(this.z.to)
    this.sx.response = this.offY.response = 0.4
    this.sx.to = this.sx.x + dx
    this.offY.to = this.offY.x + dy
  }
  /** How far an enlarged picture has to move so that no edge comes into the room. */
  private strayed(z: number): [number, number] {
    const i = this.pin.i, s = Math.pow(DEEP_STEP, z - PHOTO)
    const r = this.layouts[PHOTO].rect
    const w = r[i * 4 + 2] * s, h = r[i * 4 + 3] * s
    const cx = this.sx.x - this.pin.lx * w
    const py = r[i * 4 + 1] + this.pin.ly * r[i * 4 + 3]
    const cy = this.midY + py + this.offY.x - this.pin.ly * h
    const mx = Math.max(0, (w - this.W) / 2), my = Math.max(0, (h - this.H) / 2)
    const tx = clamp(cx, this.W / 2 - mx, this.W / 2 + mx), ty = clamp(cy, this.H / 2 - my - 8, this.H / 2 + my - 8)
    return [tx - cx, ty - cy]
  }

  scroll(dx: number, dy = 0) {
    this.wake()
    this.glide = 0
    if (this.z.x > PHOTO + 0.02) {
      this.sx.set(this.sx.x - dx)
      this.offY.set(this.offY.x - dy)
      this.wheelIdle = 0.09
      return
    }
    if (this.zooming) return void this.sx.set(this.sx.x - dx)
    const l = Math.round(this.z.x)
    if (l === 0 && this.lanes) {
      this.offY.response = 0.05
      this.offY.to = clamp(this.offY.to - (dy || dx), this.lowest, 0)
      return
    }
    if (l === 0 && this.layouts[0].width <= this.W) return this.dive(dx)
    const [a, b] = this.bounds(l)
    let c = this.cam.to
    const over = c < a ? c - a : c > b ? c - b : 0
    if (over && Math.sign(over) === Math.sign(dx)) dx *= rubber(1, 200) * 0.3
    c += dx
    this.cam.response = 0.05
    this.cam.to = clamp(c, a - 160, b + 160)
    this.wheelIdle = 0.1
  }
  /** With everything in view there's nowhere to scroll to, so moving along time takes you in to where there is. */
  private dive(dx: number) {
    if (performance.now() - this.divedAt > 260) this.dived = 0
    this.divedAt = performance.now()
    this.dived += dx
    if (Math.abs(this.dived) < 36) return
    this.dived = 0
    const x = this.pointer.inside ? this.pointer.x : this.W / 2
    this.pinAt(x, this.midY)
    this.sx.response = this.offY.response = 0.6
    this.z.response = this.reduced ? 0.01 : 0.6
    this.z.to = 1
  }
  private dived = 0
  private divedAt = 0
  /** Let go of a drag: keep going and slow down. */
  fling(v: number, vy = 0) {
    if (this.zooming || this.z.x > PHOTO + 0.02) return
    if (this.lanes && this.z.x < 0.5) {
      this.offY.response = 0.5
      this.offY.to = clamp(this.offY.x + vy * 0.3, this.lowest, 0)
      return this.wake()
    }
    this.glide = -v
    if (Math.round(this.z.x) === PHOTO) {
      this.glide = 0
      this.snapPhoto(-v)
    }
    this.wake()
  }
  private snapPhoto(v = 0) {
    const r = this.layouts[PHOTO].rect
    const here = this.nearestAlong(PHOTO, this.cam.to + this.W / 2)
    const goal = this.nearestAlong(PHOTO, this.cam.to + this.W / 2 + clamp(v * 0.22, -this.W * 0.9, this.W * 0.9))
    const k = this.order.indexOf(here), g = this.order.indexOf(goal)
    const i = this.order[clamp(g, k - 1, k + 1)]
    this.cam.response = 0.42
    this.cam.v = v
    this.cam.to = r[i * 4] - this.W / 2
  }
  private nearestAlong(l: number, x: number) {
    const r = this.layouts[l].rect, o = this.order
    let lo = 0, hi = o.length - 1
    if (l === PHOTO) {
      while (lo < hi) {
        const m = (lo + hi) >> 1
        if (r[o[m] * 4] < x) lo = m + 1
        else hi = m
      }
      return lo > 0 && x - r[o[lo - 1] * 4] < r[o[lo] * 4] - x ? o[lo - 1] : o[lo]
    }
    let best = o[0], d = Infinity
    for (const j of o) if (Math.abs(r[j * 4] - x) < d) { d = Math.abs(r[j * 4] - x); best = j }
    return best
  }

  /** Dive to a picture (or rise to any level) in one move, and remember the way back. */
  go(i: number, z = PHOTO, opts: { remember?: boolean; response?: number } = {}) {
    if (this.groupOf[i] < 0) return
    this.place()
    const o = i * 4
    const far = this.cur[o] < -this.W * 0.6 || this.cur[o] > this.W * 1.6
    if (opts.remember !== false && z > this.z.x + 0.5) this.backs.push({ z: clamp(Math.round(this.z.x), 0, PHOTO), i, sx: clamp(this.cur[o], 0, this.W) })
    if (this.reduced || far) {
      this.snapshot(this.centerItem())
      if (this.reduced) this.morphDur = 0.3
      this.z.set(z)
      this.jumpTo(i, this.standAt(i, z))
      this.pin = { i, lx: 0, ly: 0 }
      this.offY.set(this.restY(z, i))
      return this.wake()
    }
    if (!this.zooming || this.pin.i !== i) {
      const x = this.cur[o], v = this.pace(i)
      this.pin = { i, lx: 0, ly: 0 }
      this.sx.set(x)
      this.sx.v = v
      this.sizeUp()
      this.offY.set(this.offY.x)
      this.zooming = true
    }
    this.pinching = false
    // The farther there is to go, in how much bigger or smaller it gets, the longer it takes.
    const r = opts.response ?? clamp(0.44 + 0.13 * Math.abs(this.z.size(z) - this.z.size(this.z.x)), 0.46, 1.1)
    this.z.response = r
    this.sx.response = r * 0.92
    this.offY.response = r
    this.z.to = z
    this.sx.to = this.standAt(i, z)
    this.offY.to = this.restY(z, i)
    this.wake()
  }
  /** Where a picture comes to rest. On its own it takes the middle. Among others, the whole moment does, if it fits. */
  private standAt(i: number, z: number): number {
    const { W } = this
    if (z >= PHOTO || z < 1 || this.lanes) return W / 2
    const { rect, alpha } = this.layouts[Math.round(z)]
    let x0 = Infinity, x1 = -Infinity
    for (const j of this.groups[this.groupOf[i]].items) if (alpha[j] > 0) { x0 = Math.min(x0, rect[j * 4] - rect[j * 4 + 2] / 2); x1 = Math.max(x1, rect[j * 4] + rect[j * 4 + 2] / 2) }
    const off = rect[i * 4] - (x0 + x1) / 2
    // Too wide to fit: lean toward the rest of it, with this picture still well inside.
    const most = x1 - x0 <= W - 96 ? Infinity : Math.max(0, Math.min(W * 0.2, W / 2 - rect[i * 4 + 2] / 2 - 48))
    return W / 2 + clamp(off, -most, most)
  }
  /** Out the way you came. */
  back(): boolean {
    if (this.z.to > PHOTO + 0.02) {
      this.z.response = this.offY.response = 0.45
      this.z.to = PHOTO
      this.offY.to = 0
      this.center(this.pin.i)
      this.wake()
      return true
    }
    const i = this.centerItem()
    const b = this.backs.pop()
    if (b && b.z < this.z.to) {
      this.go(i, b.z, { remember: false })
      if (b.i === i) this.sx.to = b.sx
      return true
    }
    if (this.z.to >= 1) {
      this.go(i, Math.round(this.z.to) - 1, { remember: false })
      return true
    }
    return false
  }
  stepLevel(d: number) {
    const i = this.pointer.inside && this.hover >= 0 && d > 0 && this.z.x < PHOTO ? this.hover : this.centerItem()
    this.go(i, clamp(Math.round(this.z.to) + d, 0, PHOTO), { remember: false })
  }
  /** Into a year, from its number: its beginning, with the number still in view. */
  enter(band: number) {
    const b = this.bandStart[band]
    if (!b) return
    const i = this.groups[this.groupOf[this.order[b.from]]].hero
    this.go(i, this.z.to < 0.5 ? 1 : clamp(Math.round(this.z.to) + 1, 1, PHOTO - 1), { remember: true })
    const L = this.layouts[Math.round(this.z.to)], [lo, hi] = this.bounds(Math.round(this.z.to))
    // The number a little in from the left, and the year running on from it.
    this.sx.to = L.rect[i * 4] - clamp(L.nums![band].x - (this.W < 700 ? 16 : 48), lo, hi)
  }
  /** Next or previous picture, or whole moment. */
  step(d: number, moment = false) {
    if (!this.order.length) return
    const l = Math.round(this.z.to)
    const now = this.z.to >= PHOTO ? this.nearestAlong(PHOTO, this.cam.to + this.W / 2) : this.centerItem()
    if (this.z.x > PHOTO + 0.05) this.back()
    if (moment || l === 2 || l === 3) {
      const g = clamp(this.groupOf[this.zooming ? this.pin.i : now] + d, 0, this.groups.length - 1)
      return this.travel(this.groups[g].hero)
    }
    if (l === 0 && this.lanes) {
      this.offY.response = 0.4
      this.offY.to = clamp(this.offY.to - d * this.stageH * 0.6, this.lowest, 0)
      return this.wake()
    }
    if (l < PHOTO) {
      const [a, b] = this.bounds(l)
      this.cam.response = 0.4
      this.cam.to = clamp(this.cam.to + d * this.W * 0.6, a, b)
      return this.wake()
    }
    const k = this.order.indexOf(this.zooming ? this.pin.i : now)
    this.travel(this.order[clamp(k + d, 0, this.order.length - 1)])
  }
  /** Along time at the same closeness. */
  travel(i: number, response = 0.42) {
    if (this.zooming) {
      // Still on the way in or out: carry on, to the new picture.
      if (this.z.x !== this.z.to) return this.go(i, clamp(Math.round(this.z.to), 0, PHOTO), { remember: false })
      this.land()
    }
    const l = clamp(Math.round(this.z.x), 0, PHOTO)
    const [a, b] = this.bounds(l)
    const to = clamp(this.layouts[l].rect[i * 4] - this.W / 2, a, b)
    if (this.reduced || Math.abs(to - this.cam.x) > this.W * 6) {
      this.snapshot(this.centerItem())
      if (this.reduced) this.morphDur = 0.3
      this.pin = { i, lx: 0, ly: 0 }
      this.cam.set(to)
    } else {
      this.cam.response = response
      this.cam.to = to
    }
    this.glide = 0
    this.wake()
  }
  /** Scrub: a place along the whole life, 0 to 1, straight to that time at this closeness. */
  scrub(p: number) {
    if (!this.order.length) return
    if (this.zooming) {
      // Grabbed in the middle of a zoom: the rest of the way is a quick glide from exactly where things are.
      if (Math.abs(this.z.x - this.z.to) > 0.01) { this.snapshot(this.centerItem()); this.delay.fill(0); this.morphDur = 0.3 }
      this.z.set(clamp(Math.round(this.z.to), 0, PHOTO))
      this.offY.set(0)
      this.land()
    }
    const l = Math.round(this.z.x)
    const x = this.along(p)
    const [a, b] = this.bounds(l)
    this.glide = 0
    this.cam.response = l === PHOTO ? 0.09 : 0.14
    this.cam.to = clamp(x(l) - this.W / 2, a, b)
    this.scrubbing = true
    this.wake()
  }
  scrubEnd() {
    this.scrubbing = false
    if (Math.round(this.z.x) === PHOTO) this.snapPhoto()
    this.wake()
  }
  /** Turns a place on the strip into a place on any level, moving smoothly between pictures. */
  private along(p: number) {
    const r = this.stripL.rect, o = this.order
    const [cam] = this.stripBounds()
    const x = cam + this.stripX0() + p * this.stripW()
    // Strips are chronological in x, so the order's running position is close to sorted.
    let lo = 0, hi = o.length - 1
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (r[o[m] * 4] < x) lo = m + 1
      else hi = m
    }
    // Spread evenly over the pictures that share this sliver of the strip.
    const x0 = r[o[lo] * 4]
    let a = lo, b = lo
    const cell = this.stripL.unit * 2.2
    while (a > 0 && Math.abs(r[o[a - 1] * 4] - x0) < cell) a--
    while (b < o.length - 1 && Math.abs(r[o[b + 1] * 4] - x0) < cell) b++
    const xa = r[o[a] * 4], xb = r[o[b] * 4]
    const f = b > a && xb > xa ? clamp((x - xa) / (xb - xa), 0, 1) : 0
    const k = clamp(a + f * (b - a), 0, o.length - 1)
    const i = Math.floor(k), t = k - i
    return (l: number) => {
      const R = this.layouts[l].rect
      return lerp(R[o[i] * 4], R[o[Math.min(i + 1, o.length - 1)] * 4], t)
    }
  }
  private stripX0() { return this.W < 700 ? 16 : 48 }
  private stripW() { return this.W - this.stripX0() * 2 }
  stripItem(p: number): number {
    const x = this.along(p)(PHOTO)
    return this.nearestAlong(PHOTO, x)
  }

  setPointer(x: number, y: number, inside: boolean) {
    this.pointer.x = x
    this.pointer.y = y
    this.pointer.inside = inside
    this.wake()
  }

  // ---- every frame ----

  tick = (ms: number) => {
    const dt = clamp((ms - this.last) / 1000, 0.001, 0.05)
    const real = ms - this.last
    this.last = ms
    if (this.paused || !this.layouts.length) return
    const now = ms / 1000
    let moving = false
    if (this.morph < 1) {
      this.morph = Math.min(1, this.morph + dt / (this.morphDur + 0.3))
      moving = true
      if (this.morph === 1) this.morphDur = 0.75
    }
    if (!this.pinching) {
      const a = this.z.step(dt), b = this.zooming && this.sx.step(dt), c = this.offY.step(dt)
      if (this.zooming && !a && !b && !c && this.z.to <= PHOTO) this.land()
      moving = a || b || c || moving
    } else moving = true
    if (this.wheelIdle > 0) {
      this.wheelIdle -= dt
      moving = true
      if (this.wheelIdle <= 0 && !this.pointer.down) {
        if (this.z.x > PHOTO + 0.02) this.keepInside()
        else if (!this.zooming && Math.round(this.z.x) === PHOTO && !this.scrubbing) this.snapPhoto()
        else if (!this.zooming) this.settleEdges()
      }
    }
    if (Math.abs(this.glide) > 4) {
      this.cam.set(this.cam.x + this.glide * dt)
      this.glide *= Math.pow(0.998, dt * 1000)
      const [a, b] = this.bounds(Math.round(this.z.x))
      if (this.cam.x < a || this.cam.x > b) {
        // Past the end, the speed it still has goes into a soft stop.
        const v = this.glide
        this.glide = 0
        this.settleEdges()
        this.cam.v = clamp(v, -3200, 3200)
      } else if (Math.abs(this.glide) <= 4) this.glide = 0
      moving = true
    } else if (!this.zooming) moving = this.cam.step(dt) || moving
    if (this.pushing === 1 && this.pushed < 0.09) { this.pushed += dt * 0.0085; moving = true }
    if (this.pushing === 0 && this.pushed > 0) { this.pushed = Math.max(0, this.pushed - Math.max(0.01, this.pushed) * dt * 1.6); moving = true }
    this.camSpeed = lerp(this.camSpeed, Math.abs(this.cam.x - this.lastCam) / dt, 0.3)
    this.lastCam = this.cam.x

    if (this.hover !== this.held) { this.held = this.hover; this.heldAt = ms }
    const wantLens = this.pointer.inside && this.hover >= 0 && (this.lens.to > 0 || ms - this.heldAt > 80) && this.camSpeed < 240 && this.wheelIdle <= 0 && !this.pointer.down && !this.pinching && this.z.x < 1.3 && !this.reduced && this.pointer.y > this.top - 30 && this.pointer.y < this.H - (this.lanes ? 0 : z0(this) ? 20 : this.bottom - 30)
    this.lens.to = wantLens ? 1 - smooth(0.9, 1.3, this.z.x) : 0
    moving = this.lens.step(dt) || moving
    this.stripOn.to = this.z.x > 0.3 || this.slides ? 1 : 0
    moving = this.stripOn.step(dt) || moving
    moving = this.chrome.step(dt) || moving
    moving = this.wipe.step(dt) || moving
    moving = this.aside.step(dt) || moving
    moving = this.fadeIn.step(dt) || moving
    moving = this.drawn.step(dt) || moving

    if (!moving && this.dirty <= 0 && !this.video) return void (this.wasDt = 0)
    this.dirty = moving ? 2 : this.dirty - 1
    this.was.set(this.cur)
    this.wasDt = dt
    this.place()
    this.draw(now, dt)
    if (real < 200) this.frames.push(real)
    if (this.frames.length > 4000) this.frames.splice(0, 2000)
  }
  private settleEdges() {
    const [a, b] = this.bounds(Math.round(this.z.x))
    if (this.cam.x < a || this.cam.x > b) {
      this.cam.response = 0.4
      this.cam.to = clamp(this.cam.x, a, b)
    }
  }

  private draw(now: number, dt: number) {
    const { gpu, cur, alpha, W, H, items } = this
    const tex = gpu.tex
    const z = this.z.x
    const dpr = gpu.dpr
    gpu.begin((this.ground = this.shade()))

    // Point at a picture and it comes up to meet you. The rest stay where they are, in a little less light.
    const lens = this.lens.x
    const lx = this.pointer.x, ly = this.pointer.y
    const { lift } = this
    const visible: { i: number; d: number }[] = []
    let hover = -1, hoverD = Infinity
    const pts = this.vis
    let vn = 0
    for (const j of this.morph < 1 ? this.all() : this.order) {
      if (alpha[j] < 0.004) continue
      const o = j * 4
      let x = cur[o], y = cur[o + 1], w = cur[o + 2], h = cur[o + 3]
      if (lens > 0.001 || lift[j] > 0) {
        const goal = j === this.hover ? lens : 0
        lift[j] = this.reduced ? goal : lift[j] + clamp(goal - lift[j], -dt * 3.6, dt * 8)
        if (lift[j] > 0.001) {
          const e = lift[j] * lift[j] * (3 - 2 * lift[j])
          const it = items[j], a = clamp(it.w / it.h, 0.66, 1.5), side = Math.max(184, Math.max(w, h) * 1.12)
          w = lerp(w, a >= 1 ? side : side * a, e)
          h = lerp(h, a >= 1 ? side / a : side, e)
          y = lerp(y, clamp(y, this.top + h / 2 - 20, H - (this.lanes ? 24 : this.bottom) - h / 2 + 10), e)
          x = lerp(x, clamp(x, w / 2 + 12, W - w / 2 - 12), e)
          this.fading = true
        }
      }
      if (x + w / 2 < -40 || x - w / 2 > W + 40 || y + h / 2 < -40 || y - h / 2 > H + 40) continue
      const p = vn++ * 6
      pts[p] = j; pts[p + 1] = x; pts[p + 2] = y; pts[p + 3] = w; pts[p + 4] = h; pts[p + 5] = alpha[j]
      // Pointing uses the resting place, so a raised picture never holds on to the pointer.
      const rest = lens > 0.001 || lift[j] > 0
      const far = Math.max(Math.abs(lx - (rest ? cur[o] : x)) - (rest ? cur[o + 2] : w) / 2, Math.abs(ly - (rest ? cur[o + 1] : y)) - (rest ? cur[o + 3] : h) / 2)
      if (this.pointer.inside && far < Math.min(hoverD, z < 1.3 ? 9 : 0) && alpha[j] > 0.4) { hoverD = far; hover = j }
      const size = Math.max(w, h) * dpr
      if (size > 40) visible.push({ i: j, d: Math.abs(x - W / 2) - size * 0.4 })
    }
    this.hover = hover
    visible.sort((a, b) => a.d - b.d)

    // Ask for sharper pictures, nearest the middle first. At full speed, only what can arrive in time.
    const fast = this.camSpeed > W * 7
    const mid: number[] = [], large: number[] = [], flip: number[] = []
    for (const { i } of visible) {
      const o = i * 4
      const size = Math.max(cur[o + 2], cur[o + 3]) * dpr
      if (mid.length < 380) mid.push(i)
      if (size > 420 && !fast && large.length < 26) large.push(i)
      if (items[i].flip && cur[o + 2] > 64 && flip.length < 40 && z > 1.3) flip.push(i)
    }
    if (z > 2.9 && !this.scrubbing) {
      // The pictures on either side are ready before they're asked for.
      const c = this.order.indexOf(this.centerItem())
      for (let d = 1; d <= 3; d++) for (const s of [1, -1]) {
        const j = this.order[c + d * s]
        if (j !== undefined && !large.includes(j)) large.push(j)
      }
    }
    let loading = tex.mid.want(mid, now)
    loading = tex.large.want(large, now) || loading
    loading = tex.flip.want(flip, now) || loading

    const open = z > PHOTO - 0.5 && this.order.length ? this.centerItem() : -1
    const nowOpen = z > PHOTO - 0.03 && this.z.to >= PHOTO ? open : -1
    if (nowOpen !== this.open) {
      this.open = nowOpen
      this.onOpen(nowOpen)
    }
    this.feedOpen(open, now)

    // Once the first picture has joined the others, it's one of them.
    if (this.opening >= 0 && z < PHOTO - 1) this.opening = -1
    // Tiles, smallest first so big ones sit on top.
    const a = gpu.count
    const heads: number[] = []
    // Pictures on their way in or out pass behind the ones that stay.
    if (z > 1 && z < 3) for (let v = 0; v < vn; v++) if (pts[v * 6 + 5] < 0.995) this.tile(v * 6, now, dt, 0, 1, false)
    const behind = z > 1 && z < 3
    const radius = 0
    const squares = 1
    let front = -1
    for (let v = 0; v < vn; v++) {
      const p = v * 6
      const i = pts[p]
      if (behind && pts[p + 5] < 0.995) continue
      if (lift[i] > 0.001) { heads.push(v); continue }
      // The picture you came for, or came from, stays in front until everything settles.
      if (this.zooming && i === this.pin.i) { front = v; continue }
      this.tile(p, now, dt, radius, squares, i === hover)
    }
    if (front >= 0) this.tile(front * 6, now, dt, radius, squares, pts[front * 6] === hover)
    heads.sort((x, y) => lift[pts[x * 6]] - lift[pts[y * 6]])
    this.raised[4] = 0
    for (const v of heads) if (pts[v * 6] === hover) this.raised = [pts[v * 6 + 1], pts[v * 6 + 2], pts[v * 6 + 3], pts[v * 6 + 4], lift[hover]]
    for (const v of heads) this.tile(v * 6, now, dt, radius, squares, pts[v * 6] === hover)
    gpu.tiles(a, gpu.count)
    if (open >= 0) this.drawOpen(open, now, pts, vn)

    if (loading || this.fading || flip.length) this.dirty = Math.max(this.dirty, 2)
    this.fading = false
    this.onFrame(this.report(nowOpen))
  }
  /** The color of the room, 0 to 1. Blue with the whole life in view, deeper around one picture, nearly dark when it's alone. */
  ground: [number, number, number] = BLUE
  private shade(): [number, number, number] {
    const z = this.z.x, near = smooth(PHOTO - 0.9, PHOTO, z), alone = near * (1 - this.chrome.x * this.fadeIn.x)
    const f = (k: number) => lerp(lerp(BLUE[k], DEEP[k], near), DARK[k], alone)
    return [f(0), f(1), f(2)]
  }
  private vis = new Float32Array(6 * 20000)
  private fading = false
  private held = -1
  private heldAt = 0
  private lift = new Float32Array(0)
  private woke = new Float32Array(0)
  /** The raised picture as it was last drawn: center, size, how far up. */
  private raised: [number, number, number, number, number] = [0, 0, 0, 0, 0]
  private everyone: Int32Array | null = null
  private all() { return (this.everyone ??= Int32Array.from({ length: this.n }, (_, i) => i)) }

  private tile(p: number, now: number, dt: number, radius: number, crop: number, hot: boolean) {
    const { gpu, W } = this
    const pts = this.vis
    const i = pts[p]
    const it = this.items[i]
    const o = gpu.push(i, pts[p + 1], pts[p + 2], pts[p + 3], pts[p + 4], pts[p + 5])
    const d = gpu.data
    const { mid, large, flip } = gpu.tex
    const fade = this.reduced ? 0.01 : 0.18
    const s = mid.slotOf[i]
    if (s >= 0) {
      const m = clamp((now - mid.since[i]) / fade, 0, 1)
      d[o + 8] = s
      d[o + 9] = m
      if (m < 1) this.fading = true
    }
    const l = large.slotOf[i]
    if (l >= 0) {
      const m = clamp((now - large.since[i]) / fade, 0, 1)
      d[o + 10] = l
      d[o + 11] = m
      if (m < 1) this.fading = true
    }
    // Films stir when they're near the middle, or under the pointer.
    const f = it.flip ? flip.slotOf[i] : -1
    if (f >= 0 && !this.reduced) {
      const near = 1 - smooth(0.14, 0.32, Math.abs(pts[p + 1] - W / 2) / W)
      const want = hot ? 1 : near
      // When the still is one of these frames, start on it, so the picture simply begins to move.
      if (this.awake[i] <= 0 && want > 0) this.woke[i] = now - (it.fs ?? (i * 5) % 24) / 8
      const quick = it.fs === undefined ? 7 : 3
      const a = (this.awake[i] += clamp(want - this.awake[i], -dt * quick, dt * quick))
      if (a > 0.003) {
        d[o + 12] = f
        d[o + 13] = ((now - this.woke[i]) * 8) % 24
        d[o + 14] = a * (1 - smooth(PHOTO - 0.6, PHOTO - 0.05, this.z.x))
      }
    }
    d[o + 16] = Math.min(radius, pts[p + 3] * 0.12)
    // On the open level only the middle picture is fully lit. Its neighbors wait in the half dark.
    const off = smooth(PHOTO - 0.7, PHOTO, this.z.x) * smooth(0.12, 0.5, Math.abs(pts[p + 1] - W / 2) / W)
    d[o + 17] = this.fadeIn.x * (1 - 0.72 * off * (this.scrubbing ? 0.4 : 1))
    if (this.lens.x > 0.001) {
      const away = Math.hypot(pts[p + 1] - this.pointer.x, pts[p + 2] - this.pointer.y) / 260
      const dark = lerp(0.62, 0.78, clamp(this.z.x, 0, 1))
      d[o + 17] *= lerp(1, Math.max(this.lift[i], dark + (0.92 - dark) * Math.exp(-away * away)), this.lens.x)
    }
    // Before the first picture is lit there's nothing there, not even its shape.
    if (this.opening >= 0) d[o + 7] *= i === this.opening ? smooth(0, 0.12, this.fadeIn.x) : 1 - smooth(PHOTO - 0.7, PHOTO - 0.02, this.z.x)
    d[o + 19] = crop
    // A small mark on what moves. Tape too damaged to look at goes quiet and gray.
    if (it.dmg) d[o + 18] = -1
    else if (it.k === 's' && !this.touring && pts[p + 3] > 74) d[o + 18] = smooth(74, 110, pts[p + 3]) * (1 - smooth(PHOTO - 0.7, PHOTO - 0.2, this.z.x)) * (i === this.hover ? 1 - this.lens.x : 1)
  }

  // ---- the open picture ----

  private feedOpen(i: number, now: number) {
    const { gpu, full } = this
    const near = i >= 0 && this.z.to >= PHOTO && Math.abs(this.z.x - this.z.to) < 0.4 && !this.scrubbing && this.camSpeed < this.W * 1.5
    if (full.i !== i && (near || i < 0)) {
      if (full.job) gpu.tex.dec.cancel(full.job)
      gpu.drop(full.now)
      gpu.drop(full.before)
      this.full = { i, now: null, before: null, since: 0, job: 0 }
      this.wipe.set(0)
      this.showBefore = false
      if (i >= 0 && i === this.opening) this.reveal(i)
      if (i >= 0 && this.items[i].k === 'p') {
        const it = this.items[i]
        const mine = this.full
        mine.job = gpu.tex.dec.get({ url: mediaUrl(it, 'l'), w: 0, h: 0, mips: 1, rot: it.rot ?? 0, fit: 'none' }, (b) => {
          mine.job = 0
          if (b && this.full === mine) {
            mine.now = gpu.picture(b[0])
            mine.since = performance.now() / 1000
          }
          b?.forEach((x) => x.close())
          this.wake()
        })
      }
    }
    // Video: one real player, for the open scene only.
    const wantsVideo = near && i >= 0 && this.items[i].k === 's' ? i : -1
    if (wantsVideo !== this.videoFor && (wantsVideo >= 0 || i < 0 || this.items[i].k !== 's' || i !== this.videoFor)) {
      this.stopVideo()
      if (wantsVideo >= 0) this.startVideo(wantsVideo)
    }
    if (this.video && this.videoFresh && this.video.readyState >= 2) {
      this.videoTex = gpu.video(this.videoTex, this.video)
      if (!this.videoSince) this.videoSince = now
      this.videoFresh = false
    }
  }
  /** The opening picture arrives as it was scanned, faded, and its color comes back in front of you. */
  private reveal(i: number) {
    const mine = this.full, it = this.items[i]
    const start = () => { this.fadeIn.response = 1.8; this.fadeIn.to = 1; this.wake() }
    if (!it.r) return start()
    this.wipe.set(1)
    this.gpu.tex.dec.get({ url: mediaUrl(it, 'm', false), w: 0, h: 0, mips: 1, rot: it.rot ?? 0, fit: 'none' }, (b) => {
      if (b && this.full === mine) {
        mine.before = this.gpu.picture(b[0])
        start()
        setTimeout(() => {
          if (this.full !== mine) return
          this.wipe.response = 2.4
          this.wipe.to = 0
          this.wake()
        }, 1500)
      } else start()
      b?.forEach((x) => x.close())
    })
  }
  private startVideo(i: number) {
    const it = this.items[i]
    const el = document.createElement('video')
    el.playsInline = true
    el.muted = this.muted
    el.preload = 'auto'
    // It starts at the moment you were already looking at, so the still simply begins to move.
    const still = it.pt !== undefined && it.b! - it.pt > 4 ? it.pt : it.a!
    const from = clamp(this.startAt.get(it.id) ?? still, it.a!, it.b! - 0.5)
    this.startAt.delete(it.id)
    el.src = `${videoUrl(it)}#t=${from}`
    this.video = el
    this.videoFor = i
    const tick = () => {
      if (this.video !== el) return
      this.videoFresh = true
      if (el.currentTime >= it.b! - 0.04) el.currentTime = it.a!
      this.wake()
      el.requestVideoFrameCallback(tick)
    }
    el.addEventListener('loadedmetadata', () => { if (Math.abs(el.currentTime - from) > 0.5) el.currentTime = from })
    el.requestVideoFrameCallback(tick)
    // Sound comes up gently instead of all at once.
    el.volume = 0
    const t0 = performance.now()
    const rise = () => {
      if (this.video !== el) return
      el.volume = clamp((performance.now() - t0 - 150) / 700, 0, 1)
      if (el.volume < 1) requestAnimationFrame(rise)
    }
    requestAnimationFrame(rise)
    void el.play().catch((e: Error) => {
      // Left before it started is no reason to go quiet. Only a browser that insists on a click first is.
      if (this.video !== el || e.name !== 'NotAllowedError') return
      el.muted = true
      this.onSilenced()
      void el.play().catch(() => {})
    })
    this.onVideo(el)
  }
  /** Another page has the room: put the open picture down and stop its film. */
  leave() {
    if (this.open < 0) return
    this.open = -1
    this.stopVideo()
    this.onOpen(-1)
  }
  private stopVideo() {
    if (!this.video) return
    this.video.pause()
    this.video.removeAttribute('src')
    this.video.load()
    this.video = null
    this.videoFor = -1
    this.gpu.drop(this.videoTex)
    this.videoTex = null
    this.videoSince = 0
    this.onVideo(null)
  }
  /** Compare with the scan as it is today. */
  toggleBefore() {
    const { full, gpu } = this
    const it = this.items[full.i]
    if (!it?.r) return
    this.showBefore = !this.showBefore
    const move = () => {
      this.wipe.response = 0.7
      this.wipe.to = this.showBefore ? 1 : 0
      this.wake()
    }
    if (full.before) return move()
    gpu.tex.dec.get({ url: mediaUrl(it, 'm', false), w: 0, h: 0, mips: 1, rot: it.rot ?? 0, fit: 'none' }, (b) => {
      if (b && this.full === full) {
        full.before = gpu.picture(b[0])
        move()
      }
      b?.forEach((x) => x.close())
    })
  }
  setWipe(p: number) {
    this.wipe.set(clamp(p, 0, 1))
    this.showBefore = p > 0.5
    this.wake()
  }
  private drawOpen(i: number, now: number, pts: Float32Array, vn: number) {
    const { gpu, full } = this
    let p = -1
    for (let v = 0; v < vn; v++) if (pts[v * 6] === i) p = v * 6
    if (p < 0) return
    const push = () => {
      const o = gpu.push(i, pts[p + 1], pts[p + 2], pts[p + 3], pts[p + 4], pts[p + 5] * (i === this.opening ? smooth(0, 0.12, this.fadeIn.x) : 1))
      gpu.data[o + 17] = this.fadeIn.x
      gpu.data[o + 16] = 0
      return gpu.count - 1
    }
    if (this.videoTex && this.videoFor === i) {
      const m = clamp((now - this.videoSince) / 0.14, 0, 1)
      const at = push()
      gpu.data.set(this.items[i].trim ?? [0, 0, 0, 0], at * 24 + 20)
      gpu.one(at, this.videoTex, m, null, 0, 0, this.items[i].comb ? this.videoTex.h : 0)
      if (m < 1) this.fading = true
    } else if (full.i === i && full.now) {
      const m = clamp((now - full.since) / 0.25, 0, 1)
      gpu.one(push(), full.now, m, full.before, 1, this.wipe.x)
      if (m < 1) this.fading = true
    } else if (full.i === i && full.before) gpu.one(push(), full.before, 0, full.before, 1, this.wipe.x)
  }

  // ---- what the interface needs to know ----

  private report(open: number): Frame {
    const { cur, W, H } = this
    const z = this.z.x
    const labels: Label[] = []
    const o = this.order
    // Years with nothing in them say so, right where they'd be.
    const gapA = (1 - smooth(3.3, 3.8, z)) * smooth(0.6, 0.95, z)
    if (gapA > 0.01) for (let k = 1; k < this.bandStart.length; k++) {
      const a = this.bandStart[k - 1], b = this.bandStart[k]
      const gap = this.groups[this.groupOf[o[b.from]]].gap
      if (!gap) continue
      const l = o[a.to - 1] * 4
      let x0 = cur[l] + cur[l + 2] / 2, x1 = Infinity
      for (let n = Math.max(a.from, a.to - 60); n < a.to; n++) { const c = o[n] * 4; x0 = Math.max(x0, cur[c] + cur[c + 2] / 2) }
      for (let n = b.from; n < Math.min(b.to, b.from + 60); n++) { const c = o[n] * 4; x1 = Math.min(x1, cur[c] - cur[c + 2] / 2) }
      if (x1 < -200 || x0 > W + 200 || x1 - x0 < 40) continue
      // A raised picture may be in front of these words.
      const held = this.hover >= 0 && Math.abs(cur[this.hover * 4] - (x0 + x1) / 2) < 104 + (x1 - x0) / 2 ? 1 - this.lens.x : 1
      labels.push({ key: 'g' + a.key, x: (x0 + x1) / 2, x1: x1 - x0, y: this.midY + this.layouts[1].base! / 2, text: gap.label, sub: gap.sub, alpha: gapA * held, kind: 'gap', index: o[a.to - 1] })
    }
    const momA = smooth(0.6, 0.95, z) * (1 - smooth(3.3, 3.8, z))
    const v = this.lineView()
    const under = v.y(v.a.base ?? 0, v.b.base ?? 0) + v.size(v.a.thick ?? 0, v.b.thick ?? 0) / 2
    if (momA > 0.01) {
      this.groups.forEach((g) => {
        const c0 = g.items[0] * 4, c1 = g.items[g.items.length - 1] * 4
        if (cur[c1] + cur[c1 + 2] < -200 && cur[g.hero * 4] + cur[g.hero * 4 + 2] < -200) return
        if (cur[c0] - cur[c0 + 2] > W + 200 && cur[g.hero * 4] - cur[g.hero * 4 + 2] > W + 200) return
        let x0 = Infinity, x1 = -Infinity
        for (const i of g.items) {
          if (this.alpha[i] < 0.02 && i !== g.hero) continue
          const c = i * 4
          x0 = Math.min(x0, cur[c] - cur[c + 2] / 2)
          x1 = Math.max(x1, cur[c] + cur[c + 2] / 2)
        }
        if (x1 < -20 || x0 > W + 20) return
        labels.push({ key: g.key, x: Math.min(Math.max(x0, 24), Math.max(x0, x1 - 180)), x1, y: under, text: g.label, sub: g.sub, alpha: momA, kind: 'moment', index: g.items[0] })
      })
    }
    const center = this.centerItem()
    const vis = o.length ? this.visibleRange() : [0, 0]
    const L = this.stripL, [cam] = this.stripBounds()
    const toStrip = (i: number) => clamp((L.rect[i * 4] - cam - this.stripX0()) / this.stripW(), 0, 1)
    const c = Math.max(0, open) * 4
    return {
      z, center, hover: this.hover, labels, open, settled: !this.zooming && this.morph >= 1 && Math.abs(this.cam.v) < 5,
      window: [toStrip(vis[0]), toStrip(vis[1])] as [number, number],
      openRect: [cur[c], cur[c + 1], cur[c + 2], cur[c + 3]],
      strip: [this.stripX0(), H - 58, this.stripW(), 36],
      lanes: this.lanes ? { ...this.lanes, off: this.offY.x, alpha: 1 - smooth(0.05, 0.5, z) } : null,
      scrubbing: this.scrubbing, speed: this.camSpeed, raised: this.raised, line: v,
    }
  }
  private visibleRange(): [number, number] {
    const { cur, W, order } = this
    let a = -1, b = 0
    for (const j of order) {
      const x = cur[j * 4], w = cur[j * 4 + 2] / 2
      if (x + w > 0 && x - w < W && this.alpha[j] > 0.2) {
        if (a < 0) a = j
        b = j
      }
    }
    return a < 0 ? [order[0], order[0]] : [a, b]
  }
}
