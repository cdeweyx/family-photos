// The one continuous space. Left to right is time, in and out is closeness.
// z: 0 everything, 1 years, 2 moments, 3 close, 4 one picture, past 4 inside the picture.
import { blocked, FilmSound } from './sound.ts'
import type { Catalog, Item } from '../core/types.ts'
import { mediaUrl, videoUrl } from '../core/catalog.ts'
import { Spring, Zoom, clamp, lerp, rubber, smooth } from '../core/spring.ts'
import { Gpu, type Solo } from './gpu.ts'
import { asRead, frontOf, layAll, ledgeEdge, restAt, rim, thread, type Box, type Group, type Layout } from './layout.ts'
import { Glass } from './glass.ts'
import { ROOM as TONE, rgb } from '../core/look.ts'
import { Books, type Standing } from './books.ts'
import { EXTRA, Flock } from './flock.ts'
import { showable } from './groups.ts'
import { available } from './binding.ts'
import { cuts, lamp, opensAt } from './stops.ts'
import type { Lent, Reel } from './reel.ts'
import { rnd } from './air.ts'
import { type Held, letGo } from '../core/textures.ts'
import { even } from '../core/under.ts'
import { lying, narrow } from '../core/size.ts'
import { LIFT } from './small.ts'

export const PHOTO = 4
// One room, the same pale wall however close you are. It goes a shade deeper behind an open picture. Only Play turns the lights off (reel.ts).
const WALL = rgb(TONE.wall), DEEP = rgb(TONE.deep)
/** Tape is torn along its last few lines. This much of every edge stays out of sight, so the picture keeps its shape. */
export const TORN = [0.025, 0, 0.025, 0.05]
/** How gently a move begins, in seconds. */
const SOFT = 0.045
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
  scrubbing: boolean
  speed: number
  /** Turns a place in the space into a place on screen, for the boxes and shelves. */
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
  /** Every year's box at both levels, and how far it's lifted off the shelf. */
  boxes: { a: Box; b: Box; rise: number }[]
  /** How much of it shows. */
  on: number
  midY: number
  offY: number
}
interface Pin { i: number; lx: number; ly: number }

export class Space {
  gpu: Gpu
  cat: Catalog
  items: Item[]
  groups: Group[] = []
  layouts: Layout[] = []
  /** The river as drawn along the bottom: one line of time. */
  stripL!: ReturnType<typeof thread>
  stripMarks: { id: string; label: string; x: number; w: number }[] = []
  order: Int32Array = new Int32Array(0)
  groupOf: Int32Array
  n: number
  z = new Zoom(0, 0.5)
  /** Where the pinned picture's pinned point sits on screen. */
  sx = new Spring(0, 0.5)
  offY = new Spring(0, 0.6)
  /** The same up and down, while a picture travels between levels on its own. */
  private sy = new Spring(0, 0.5)
  private riding = false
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
  /** All of the room that's drawn, and the part of it that's in the window. */
  H = 0
  R = 0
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
  /** 1 when an open picture has the whole screen. */
  private fill = new Spring(0, 0.5)
  /** Playing: an album, in front of all this (reel.ts). The room waits behind it. */
  reel: Reel | null = null
  stripOn = new Spring(0, 0.45)
  /** 1 with the scan as it was over the restored picture. */
  private bare = new Spring(0, 0.22)
  onFrame: (f: Frame) => void = () => {}
  onOpen: (i: number) => void = () => {}
  /** The browser wouldn't let a film start with its sound on. */
  onSilenced: () => void = () => {}
  /** The browser wants a click before there's any sound. The films after this one start quiet too, until someone turns it on. */
  silenced() { this.muted = true; this.onSilenced() }
  onInput: () => void = () => {}
  /** The year whose number is at a point on the screen, or -1. */
  onNumber: (x: number, y: number) => number = () => -1
  /** The moment whose words are at a point on the screen, by its name, or nothing. */
  onWords: (x: number, y: number) => string = () => ''
  /** The picture those words are about. */
  about(x: number, y: number): number {
    const key = this.onWords(x, y), g = key ? this.groups.find((g) => g.key === key) : undefined, z = clamp(Math.round(this.z.to), 0, PHOTO)
    // Closer in, a moment has several out. It's the one those words are under.
    let best = -1, near = Infinity
    for (const i of g?.items ?? []) if (this.layouts[z].alpha[i] > 0.5) {
      const o = i * 4, d = Math.hypot(Math.max(0, Math.abs(x - this.cur[o]) - this.cur[o + 2] / 2), Math.max(0, Math.abs(y - this.cur[o + 1]) - this.cur[o + 3] / 2))
      if (d < near) { near = d; best = i }
    }
    return best
  }
  /** A single tap on the picture that's already open. */
  onTapOpen: () => void = () => {}
  /** A second tap right after it, on a film. */
  onTapTwice: (mouse: boolean) => void = () => {}
  /** The open picture has the whole screen already. */
  get wide() { return this.glass.alone }
  onVideo: (el: HTMLVideoElement | null) => void = () => {}
  dirty = 2
  /** The graphics card isn't ours right now. */
  lost = false
  speed = 0
  private last = 0
  private backs: { z: number; i: number; sx: number }[] = []
  /** The longest side of a picture you're right inside. A phone can't unpack more than 16 megapixels. */
  private longest = Infinity
  private full: { i: number; now: Solo | null; before: Solo | null; since: number; job: number; asked: boolean; /** Smaller than its file, since this screen can't show more of it yet. */ less?: boolean } = { i: -1, now: null, before: null, since: 0, job: 0, asked: false }
  video: HTMLVideoElement | null = null
  private videoFor = -1
  private videoTex: Solo | null = null
  private videoSince = 0
  /** It begins at another shot than the still. */
  private videoCut = false
  private videoFresh = false
  muted = true
  private sound: FilmSound | null = null
  /** The film stops at once for the eye, and over an eighth of a second for the ear. */
  pauseFilm() {
    const { video, sound } = this
    if (!video || video.paused) return
    this.stopping = true
    void sound?.to(0, 120).then(() => { if (this.stopping) video.pause() })
    this.onPlaying(false)
  }
  playFilm() {
    const { video } = this
    if (!video) return
    // It broke, maybe only because the server was starting again. Pressing play tries from the top.
    if (video.error) { this.stopVideo(); return this.wake() }
    this.stopping = false
    this.onPlaying(true)
    if (video.paused) void video.play().catch(() => {})
    void this.sound?.to(1, 220)
  }
  /** To another place in the film. The sound dips for the jump, so a scrub doesn't crackle. */
  seekFilm(t: number) {
    const { video, sound } = this, first = this.seekTo < 0
    if (!video || !sound) return
    this.seekTo = t
    if (!first) return
    void (video.paused || sound.target === 0 ? Promise.resolve() : sound.to(0, 28)).then(() => {
      if (this.video !== video) return
      const at = this.seekTo
      this.seekTo = -1
      this.landFilm(at)
    })
  }
  /** Lands somewhere in the film, and brings the sound up once it's really there. */
  private landFilm(t: number) {
    const { video, sound } = this
    if (!video || !sound) return
    video.currentTime = t
    video.addEventListener('seeked', () => setTimeout(() => { if (this.video === video && this.seekTo < 0 && !this.filmPaused && !this.muted) void sound.to(1, 250) }, 70), { once: true })
  }
  private seekTo = -1
  get filmPaused() { return !this.video || !!this.video.error || this.video.paused || this.stopping }
  private stopping = false
  onPlaying: (on: boolean) => void = () => {}
  /** Sound off or on, without a click. */
  mute(on: boolean) {
    this.muted = on
    this.reel?.mute(on)
    const { video, sound } = this
    if (!video || !sound) return
    if (on) void sound.to(0, 100).then(() => { if (this.muted) video.muted = true })
    else { video.muted = false; if (!this.filmPaused) void sound.to(1, 220) }
  }
  /** The picture everything moves around. */
  get pinned() { return this.pin.i }
  /** Hands over the open film, picture and sound, still running. */
  lend(i: number): Lent | null {
    const { video: el, sound, videoTex: tex } = this
    // Another one was open. It stops here, since nothing else will be looking after it.
    if (el && this.videoFor !== i) this.stopVideo()
    if (!el || !sound || el.error || !this.video) return null
    el.onpause = el.onplay = el.onerror = null
    this.video = this.sound = this.videoTex = null
    this.videoFor = -1
    this.videoSince = 0
    this.onVideo(null)
    return { el, sound, tex }
  }
  /** There at once, for when nobody can see the room: the whole ledge with this album on it, or its open page. */
  stand(band: number, z: number, item = this.order[this.bandStart[band].from]) {
    this.morph = 1
    this.glide = 0
    this.backs = []
    this.z.set(z)
    this.offY.set(0)
    const i = z ? item : this.frontAt(band)!
    this.marked = i
    this.jumpTo(i, z ? this.standAt(i, z) : this.W / 2)
    this.stoodAt.clear()
    this.settledOnce = false
    this.wake()
  }
  /** Straight to a picture with nothing in between, for when the screen is dark. */
  cut(i: number) {
    this.morph = 1
    this.z.set(PHOTO)
    this.offY.set(0)
    this.jumpTo(i)
    this.glide = 0
    this.wake()
  }
  /** Where you are, and what puts you back there after the page is opened again. Nothing while things are moving. */
  spot(): { id: string; z: number; x: number } | null {
    if (this.busy || this.reel || this.scrubbing || !this.order.length || Math.abs(this.cam.to - this.cam.x) > 1) return null
    const z = clamp(Math.round(this.z.x), 0, PHOTO), i = this.centerItem()
    return { id: this.items[i].id, z, x: Math.round(this.layouts[z].rect[i * 4] - this.cam.x) }
  }
  stay(i: number, z: number, x: number) {
    this.z.set(clamp(Math.round(z), 0, PHOTO - 1))
    this.offY.set(0)
    this.jumpTo(i, x)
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
  /** 0 with every picture in its book, 1 with all of them in the air. */
  air = new Spring(0, 1.5)
  /** What the pictures do while the books are shut. */
  flock: Flock
  shelf: Books
  /** What you steer with. */
  glass: Glass
  /** Where each book stands on its ledge right now, by its name: one that has to make room slides, and a new one comes up. */
  private stoodAt = new Map<string, { x: number; w: number; top: number; h: number; gone: number }>()
  /** Every book as it stands right now, on the screen. */
  books: Standing[] = []
  /** Pictures that are anyone's to look at: in a book, or loose because this way of sorting has no book for them. */
  shown: Uint8Array
  /** 1 for the picture in the window of a cover. */
  front: Uint8Array
  private crops = new Map<number, [number, number, number, number]>()
  /** How much of each edge the window of a cover leaves out. */
  cropOf(i: number) { return this.crops.get(i) }
  /** Room kept clear over the columns, for whatever hangs there. */
  head = 10
  eye: [number, number] = [0, 0]
  private next: (() => void) | null = null
  /** Everything went up or is coming down, and whether someone's there to choose what comes down. */
  onAir: (up: boolean, choosing: boolean) => void = () => {}

  constructor(canvas: HTMLCanvasElement, cat: Catalog, opts: { held: Held; reduced: boolean; /** Every picture in the order the library lists them. */ made?: Item[] }) {
    this.cat = cat
    this.items = cat.items
    this.n = cat.items.length
    this.gpu = new Gpu(canvas, cat, opts.held, opts.made)
    this.sight = new Float64Array(cat.micro.pages)
    if (opts.held !== 'desk') this.longest = 4096
    this.reduced = opts.reduced
    this.cur = new Float32Array(this.n * 4)
    this.was = new Float32Array(this.n * 4)
    this.alpha = new Float32Array(this.n)
    this.from = new Float32Array(this.n * 4)
    this.fromA = new Float32Array(this.n)
    this.delay = new Float32Array(this.n)
    this.groupOf = new Int32Array(this.n)
    this.bandOfItem = new Int32Array(this.n)
    this.awake = new Float32Array(this.n)
    this.woke = new Float32Array(this.n)
    this.lift = new Float32Array(this.n)
    this.flock = new Flock(this.n)
    this.shelf = new Books(this.gpu.gl)
    this.glass = new Glass(this.gpu)
    this.shown = Uint8Array.from(cat.items, (it) => Number(showable(it)))
    this.front = new Uint8Array(this.n)
    this.air.near = 0.002
    this.z.soft = this.sx.soft = this.sy.soft = this.offY.soft = SOFT
    this.sx.near = this.sy.near = this.offY.near = this.cam.near = 0.03
  }

  // ---- layout ----

  /** `sink` is how much of the room is drawn below the window, behind an iPhone's own bar (core/under.ts). */
  size(w: number, h: number, dpr: number, sink = 0) {
    const i = this.centerItem()
    this.W = w
    this.R = h
    this.H = h + sink
    this.shelf.even = even()
    this.top = narrow(w, h) ? 112 : lying(w, h) ? 62 : 84
    this.bottom = narrow(w, h) ? 92 : lying(w, h) ? 52 : 104
    this.gpu.resize(w, this.H, dpr)
    if (this.groups.length) {
      this.layout()
      this.jumpTo(i)
    }
    this.wake()
  }
  get stageH() { return this.R - this.top - this.bottom }
  /** A phone held upright, and one on its side (core/size.ts). */
  get narrow() { return narrow(this.W, this.R) }
  get lying() { return lying(this.W, this.R) }
  get midY() { return this.top + this.stageH / 2 }

  private layout() {
    // An open picture hangs in the middle, clear of what's over it, under it and at its sides.
    const phone = this.narrow, low = this.lying, over = phone ? 78 : low ? 60 : 96, under = phone ? 76 : low ? 14 : 100, side = phone ? 18 : this.W < 1000 ? 84 : 112
    const fullH = this.R - over - under
    const s = { head: phone ? 0 : this.head, low, lift: phone ? LIFT[0] : low ? LIFT[1] : undefined, w: this.W, h: this.stageH, pad: phone ? 16 : 40, film: low ? 62 : 0, fullW: this.W - side * 2, fullH, top: over + fullH / 2 - this.midY }
    this.layouts = layAll(this.items, this.groups, s)
    this.stripL = thread(this.items, this.groups, s)
    this.photo = this.layouts[PHOTO].rect.slice()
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
    this.bandOfItem.fill(0)
    this.bandStart.forEach((b, k) => { for (let n = b.from; n < b.to; n++) this.bandOfItem[this.order[n]] = k })
    this.rise = new Float32Array(this.bandStart.length)
    this.front.fill(0)
    this.crops.clear()
    for (const g of this.groups) if (g.front !== undefined && g.crop) this.crops.set(g.front, g.crop)
    for (const b of this.bandStart) this.front[this.coverOf(b)] = 1
    const [cam] = this.stripBounds(), S = this.stripL.rect
    this.stripMarks = this.bandStart.map((b) => {
      const i = this.order[b.from] * 4, j = this.order[b.to - 1] * 4, x = S[i] - S[i + 2] / 2
      return { id: b.key, label: b.label, x: x - cam, w: S[j] + S[j + 2] / 2 - x }
    })
    this.onLayout()
  }
  onLayout: () => void = () => {}
  /** Every picture's place when it's the open one, as things are right now: larger once it has the whole screen. */
  private photo: Float32Array = new Float32Array(0)
  bandOfItem: Int32Array
  /** How far each box is off its shelf, 0 to 1, and the one being pointed at. */
  private rise = new Float32Array(0)
  hoverBox = -1
  private heldFrom = [0, 0]
  private stripBounds() { return [(this.stripL.width - this.W) / 2] }

  /** Show a different set of pictures, or the same ones arranged another way. Everything flows to its new place. */
  show(groups: Group[], opts: { z?: number; at?: number; instant?: boolean } = {}) {
    const first = this.groups.length === 0
    if (!first) this.snapshot(opts.at ?? this.centerItem())
    const keep = opts.at ?? this.centerItem()
    this.groups = groups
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
    else if (this.z.x < 0.5) { this.morph = 1; this.flock.shuffle() }
    this.wake()
  }
  /** How many times the books have changed. It's a show the first time or two, and quicker after that. */
  private rounds = 0
  /** Everything goes up, and stays there until it's told where to come down. */
  throwUp(choosing = true) {
    if (choosing && !this.next && !available(this.cat).search) return
    if (this.z.to > 0.5) this.go(this.centerItem(), 0, { remember: false })
    this.air.response = this.reduced ? 0.01 : this.rounds > 1 ? 1 : 1.5
    this.air.to = 1
    this.onAir(true, choosing && !this.next)
    this.lookAway = true
    this.flock.stir()
    this.wake()
  }
  /** Back into the same books. */
  settle() {
    this.next = null
    this.air.response = this.reduced ? 0.01 : this.rounds > 1 ? 1.25 : 1.7
    this.air.to = 0
    this.onAir(false, false)
    this.lookAway = true
    this.flock.stir()
    this.wake()
  }
  /** The same pictures, bound into other books. They all go up first, and come down where they belong now. */
  bind(groups: Group[], then: () => void = () => {}) {
    this.rounds++
    this.marked = -1
    this.next = () => {
      this.groups = groups
      this.layout()
      this.backs = []
      this.z.set(0)
      this.offY.set(0)
      this.morph = 1
      this.glide = 0
      // A new shelf is always seen from its beginning, so nothing's hidden off to the left.
      this.jumpTo(this.order[0])
      then()
      this.settle()
    }
    if (this.air.to < 0.5) this.throwUp()
    else this.onAir(true, false)
    // Tossed a little higher than it needs to go, so it turns over at the top and never hangs there.
    if (!this.reduced) this.air.to = 1.14
    this.wake()
  }
  /** Same screen, new catalog. When nothing moved, nothing on screen moves either, and a film keeps playing. */
  replace(cat: Catalog, groups: Group[], at: number) {
    this.marked = -1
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
    this.shown = Uint8Array.from(cat.items, (it) => Number(showable(it)))
    this.cat = cat
    this.items = cat.items
    this.from.set(this.cur)
    this.fromA.set(this.alpha)
    this.delay.fill(0)
    this.stopVideo()
    this.full = { i: -1, now: null, before: null, since: 0, job: 0, asked: false }
    const z = Math.round(this.z.to)
    this.groups = groups
    this.layout()
    this.z.set(z)
    this.offY.set(0)
    this.jumpTo(this.groupOf[at] >= 0 ? at : this.nearest(at))
    this.morph = 0
    this.wake()
  }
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

  /** Going a long way along: the pages in the middle are left out, so it's one turn of the page and not a hundred flying by. Between the two ends of the way, what's past `at` stands `by` closer. */
  private short: { lo: number; hi: number; at: number; by: number; to: number } | null = null
  /** The camera goes there at this closeness, by the short way if it's far. */
  private slide(to: number, response: number) {
    this.whole()
    const lo = Math.min(to, this.cam.x), hi = Math.max(to, this.cam.x), way = this.W * 2.2
    if (hi - lo > this.W * 3) this.short = { lo, hi, at: lo + way / 2, by: hi - lo - way, to }
    this.glide = 0
    this.cam.response = this.short ? 0.62 : response
    this.cam.soft = SOFT * 0.7
    this.cam.to = to
    this.wake()
  }
  private seenFrom() { const h = this.short; return h ? h.lo + (this.cam.x - h.lo) * ((this.W * 2.2) / (h.hi - h.lo)) : this.cam.x }
  /** Everything's back in its own place, with the same thing in view. */
  private whole() {
    const h = this.short
    if (!h) return
    const x = this.seenFrom()
    this.cam.v *= (this.W * 2.2) / (h.hi - h.lo)
    this.cam.x = x + this.W / 2 > h.at ? x + h.by : x
    this.lastCam = this.cam.x
    this.short = null
  }
  /** Between an album and one picture nothing else is shown on the way: the picture grows straight out of its page, and goes straight back. */
  private straight = false
  /** The two layouts this moment is between, and how far along. The two ways of going agree at both ends, so it can be turned round anywhere. */
  private pair(): [number, number, number] {
    const z = this.z.x, k = Math.min(PHOTO, this.level())
    if (!this.straight || z <= 1 || z >= PHOTO) return [k, Math.min(PHOTO, k + 1), k >= PHOTO ? 0 : z - k]
    const a = this.z.size(1), b = this.z.size(PHOTO)
    return [1, PHOTO, clamp((this.z.size(z) - a) / (b - a), 0, 1)]
  }
  /** Where the page around it goes on the straight way: it's all one page being gone into, so it grows by as much as the picture does, and parts to either side of it. */
  private around() {
    const a = this.layouts[1].rect, b = this.photo, o = this.pin.i * 4, s = b[o + 2] / Math.max(1, a[o + 2]), { W } = this
    return {
      s, x: (x: number, side = Math.sign(x - a[o])) => b[o] + (x - a[o]) * s + side * W * 0.9,
      y: (y: number) => b[o + 1] + (y - a[o + 1]) * s,
    }
  }
  private parted = new Float32Array(0)
  private part() {
    const a = this.layouts[1].rect, p = this.around(), { order } = this, out = this.parted.length === a.length ? this.parted : (this.parted = new Float32Array(a.length)), me = this.pin.i * 4
    let side = -1
    for (const j of order) {
      const o = j * 4
      if (o === me) { side = 1; out.set(this.photo.subarray(o, o + 4), o); continue }
      const dx = a[o] - a[me]
      out[o] = p.x(a[o], Math.abs(dx) > 1 ? Math.sign(dx) : side)
      out[o + 1] = p.y(a[o + 1]); out[o + 2] = a[o + 2] * p.s; out[o + 3] = a[o + 3] * p.s
    }
    return out
  }
  /** From here on every closeness counts again. In the middle of the straight way, the pictures slide over to where they'd be. */
  private byStep() {
    if (this.straight && this.z.x > 1.001 && this.z.x < PHOTO - 0.001) { this.snapshot(this.centerItem()); this.delay.fill(0); this.morphDur = 0.3 }
    this.straight = false
  }
  private level() { return clamp(Math.floor(this.z.x + 1e-6), 0, PHOTO) }
  /** How far an open book stands from the left of the page. */
  private get inset() { return this.narrow ? 16 : 40 }
  private bounds(l: number): [number, number] {
    const L = this.layouts[l]
    const edge = l === 0 ? (L.width > this.W ? ledgeEdge(this.narrow) : 0) : l >= PHOTO ? this.W / 2 : this.W * 0.06
    if (L.width + edge * 2 <= this.W) return [(L.width - this.W) / 2, (L.width - this.W) / 2]
    if (l === PHOTO) {
      const a = this.order[0], b = this.order[this.order.length - 1]
      return [L.rect[a * 4] - this.W / 2, L.rect[b * 4] - this.W / 2]
    }
    // A short last book still opens where the others do, a little in from the left.
    return [-edge, Math.max(L.width - this.W + edge, l ? L.boxes!.at(-1)!.x - this.inset : 0)]
  }
  private camFor(l: number, pin: Pin, sx: number) {
    const r = this.rects(l)
    const c = r[pin.i * 4] + pin.lx * r[pin.i * 4 + 2] - sx
    const [a, b] = this.bounds(l)
    return clamp(c, a, b)
  }

  private rects(l: number) { return l === PHOTO ? this.photo : this.layouts[l].rect }
  /** The open picture's place: on the wall, or as big as the screen. */
  private expose() {
    const alone = this.fill.x, base = this.layouts[PHOTO].rect, { photo, W, R: H } = this
    const pad = this.narrow ? 0 : 22, mid = H / 2 - this.midY
    for (const j of this.order) {
      const o = j * 4, w = base[o + 2], h = base[o + 3]
      const f = alone > 0 ? 1 + (Math.max(1, Math.min((H - pad * 2) / h, (W - pad * 2) / w)) - 1) * alone : 1
      photo[o] = base[o]
      photo[o + 1] = lerp(base[o + 1], mid, alone)
      photo[o + 2] = w * f
      photo[o + 3] = h * f
    }
  }
  /** How wide a picture is once it has the whole room. */
  widthAlone(i: number) {
    const b = this.layouts[PHOTO].rect, w = b[i * 4 + 2], h = b[i * 4 + 3], pad = this.narrow ? 0 : 22
    return w * Math.max(1, Math.min((this.R - pad * 2) / h, (this.W - pad * 2) / w))
  }
  /** Works out every tile's place for this instant. */
  place() {
    const z = this.z.x
    const { layouts, cur, alpha, W } = this
    const [k, next, u] = this.pair()
    const deep = Math.max(0, z - PHOTO)
    const A = layouts[k]
    const B = layouts[next]
    const midY = this.midY
    const offY = this.offY.x
    if (next === PHOTO) this.expose()
    if (deep > 1e-4) {
      // Inside one picture: everything scales around the pinned point.
      const s = Math.pow(DEEP_STEP, deep)
      const r = this.photo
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
    const ra = this.rects(k), straight = next - k > 1, rb = straight ? this.part() : this.rects(next)
    let ca: number, cb: number
    if (this.zooming) {
      ca = this.camFor(k, this.pin, this.sx.x)
      cb = u > 0 ? this.camFor(next, this.pin, this.sx.x) : 0
    } else {
      ca = this.seenFrom()
      cb = 0
    }
    const ua = straight ? 1 : A.unit, ub = straight ? this.around().s : B.unit, U = Math.pow(ua, 1 - u) * Math.pow(ub, u)
    const fa = (U / ua) * (1 - u), fb = (U / ub) * u
    // The pinned spot is where both layouts agree. Everything opens out from there.
    const sx = this.zooming ? clamp(this.sx.x, -W, W * 2) : W / 2
    const pa = ca + sx, pb = cb + sx
    this.see = { sx, pa, pb, fa, fb }
    const cut = this.zooming ? null : this.short
    for (const j of this.order) {
      const o = j * 4
      cur[o] = sx + (ra[o] - pa) * fa + (u > 0 ? (rb[o] - pb) * fb : 0)
      cur[o + 1] = midY + offY + ra[o + 1] * fa + rb[o + 1] * fb
      cur[o + 2] = ra[o + 2] * fa + rb[o + 2] * fb
      cur[o + 3] = ra[o + 3] * fa + rb[o + 3] * fb
      if (cut && ra[o] > cut.at) {
        if (ra[o] < cut.at + cut.by) { cur[o] = -1e5; alpha[j] = 0; continue }
        cur[o] -= cut.by * fa
      }
      const aa = A.alpha[j], ab = B.alpha[j]
      // Going back to the shelf, everything is still there until it's in its box.
      alpha[j] = straight ? (j === this.pin.i ? 1 : aa) : aa === ab ? aa : aa < ab ? smooth(0.5, 0.96, u) : k === 0 ? 1 - smooth(0.86, 0.985, u) : 1 - smooth(0.04, 0.5, u)
    }
    this.applyMorph()
  }
  private see = { sx: 0, pa: 0, pb: 0, fa: 1, fb: 0 }
  private lineView(): LineView {
    const none: Box = { id: '', text: '', x: 0, w: 0, lid: 0, y: 0, h: 0, cap: 0, pad: 0, num: 0 }
    const [k, next, u] = this.pair(), z = this.z.x
    const A = this.layouts[k], B = this.layouts[next]
    const { sx, pa, pb, fa, fb } = this.see
    const deep = z > PHOTO, page = next - k > 1 ? this.around() : null, cut = this.zooming ? null : this.short
    return {
      a: A, b: B, k, u,
      x: (a, b) => cut && a > cut.at ? (a < cut.at + cut.by ? -1e5 : sx + (a - cut.by - pa) * fa) : sx + (a - pa) * fa + (fb > 0 ? ((page ? page.x(a) : b) - pb) * fb : 0),
      y: (a, b) => this.midY + (k ? 0 : this.offY.x) + a * fa + (page ? page.y(a) : b) * fb,
      size: (a, b) => a * fa + (page ? a * page.s : b) * fb,
      boxes: (A.boxes ?? B.boxes ?? []).map((a, i) => ({ a, b: B.boxes?.[i] ?? a ?? none, rise: (this.rise[i] ?? 0) * (1 - clamp(z, 0, 1)) })),
      on: deep ? 1 - smooth(PHOTO, PHOTO + 0.2, z) : 1,
      midY: this.midY, offY: this.offY.x,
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

  /** Something's on its way somewhere. */
  get busy() { return this.zooming || this.pinching || !!this.next || this.morph < 1 || Math.abs(this.air.x - this.air.to) > 0.002 }
  /** The books are shut, or not all the way open yet. */
  get home() { return this.z.x < 1 }
  /** The picture at a point, or the closest one. */
  at(x: number, y: number, reach = 0): number {
    const { alpha } = this, home = this.home, cur = home ? this.flock.seen : this.cur, list = home ? this.flock.list.subarray(0, this.flock.n).slice().reverse() : this.order
    let best = -1, bd = reach
    for (const j of list) {
      if (alpha[j] < 0.4 || this.groupOf[j] < 0 || (home && this.flock.quiet(j))) continue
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
    const near = item ?? this.at(x, y, 1e9)
    this.place()
    const i = near >= 0 ? near : this.centerItem()
    const o = i * 4
    const { cur } = this
    this.pin = { i, lx: clamp((x - cur[o]) / Math.max(1, cur[o + 2]), -0.5, 0.5), ly: clamp((y - cur[o + 1]) / Math.max(1, cur[o + 3]), -0.5, 0.5) }
    this.riding = false
    this.sx.set(cur[o] + this.pin.lx * cur[o + 2])
    this.sizeUp()
    this.zooming = true
    this.glide = 0
  }
  /** Tell the zoom how big the picture it's following is at every level. */
  private sizeUp() {
    const i = this.pin.i
    const w = this.layouts.map((_, l) => this.rects(l)[i * 4 + 2]), unit = this.layouts.map((l) => l.unit)
    this.z.follow(w, Math.log(DEEP_STEP), (k, u) => Math.pow(unit[k], 1 - u) * Math.pow(unit[k + 1], u) * ((w[k] / unit[k]) * (1 - u) + (w[k + 1] / unit[k + 1]) * u))
  }
  /** How fast a picture is moving across the screen right now, in pixels a second. */
  private pace(i: number, k = 0) {
    return this.wasDt > 0 ? clamp((this.cur[i * 4 + k] - this.was[i * 4 + k]) / this.wasDt, -9000, 9000) : 0
  }
  /** On the way in or out, the picture goes up or down in one smooth line, whatever the levels between would have it do. */
  private ride(dt: number) {
    const l = Math.round(this.z.to), r = this.rects(l), i = this.pin.i * 4
    if (l === PHOTO) this.expose()
    this.sy.to = this.midY + this.offY.to + r[i + 1] + this.pin.ly * r[i + 3]
    const on = this.sy.step(dt)
    const to = this.offY.to
    this.place()
    this.offY.set(this.offY.x + this.sy.x - this.pinY())
    this.offY.to = to
    return on
  }
  /** Zooming has finished on a whole level: hand the camera back to plain scrolling. */
  private land() {
    const l = clamp(Math.round(this.z.x), 0, PHOTO)
    this.cam.set(this.camFor(l, this.pin, this.sx.x))
    this.zooming = false
    if (this.riding) this.offY.set(this.offY.to)
    this.riding = false
  }
  private jumpTo(i: number, sx = this.W / 2) {
    this.short = null
    const l = clamp(Math.round(this.z.x), 0, PHOTO)
    const [a, b] = this.bounds(l)
    this.cam.set(clamp(this.layouts[l].rect[i * 4] - sx, a, b))
    this.pin = { i, lx: 0, ly: 0 }
    this.zooming = this.riding = false
    this.place()
  }

  // ---- what people do ----

  wake() { this.dirty = 3; if (this.flock.calm < 0.5) this.flock.stir() }

  pinchStart(x: number, y: number) {
    this.whole()
    if (!this.pinching) this.pinAt(x, y, this.z.x > PHOTO - 0.05 && this.at(x, y) < 0 ? this.centerItem() : undefined)
    // A pause of a few frames in the middle of one pinch doesn't make it a second one.
    if (!this.pinching) this.fromAfar = this.z.x < PHOTO - 0.02 || (this.fromAfar && performance.now() - this.pinchDone < 350)
    this.riding = false
    if (!this.pinching) { this.byStep(); this.pinchY = this.pinY(); this.z.to = this.z.x }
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
    const z = this.z.to
    const k = clamp(Math.floor(z), 0, PHOTO)
    const step = k >= PHOTO ? DEEP_STEP : this.layouts[k + 1].unit / this.layouts[k].unit
    let dz = Math.log(scale) / Math.log(Math.max(1.4, step))
    if (z + dz < 0) dz *= 0.25
    // Coming in from the timeline stops at the whole picture. Going inside takes a second pinch.
    const max = this.fromAfar ? PHOTO : this.deepest(this.pin.i)
    if (z + dz > max) dz = Math.min(dz, Math.max(0, max - z) + 0.12 * (dz - Math.max(0, max - z)))
    // The hand sends its moves unevenly, so the picture follows a hair behind and stays smooth.
    this.z.soft = 0
    this.z.response = 0.075
    this.z.to = clamp(z + dz, -0.12, max + 0.1)
    this.sx.set(this.sx.x + (x - this.pinchX))
    this.pinchX = x
    this.pinchY += dy
    this.wake()
  }
  pinchX = 0
  private pinchY = 0
  /** Every frame of a pinch: closer or farther, with the same point still under the fingers. */
  private pinchStep(dt: number) {
    this.z.step(dt)
    this.place()
    this.offY.set(this.offY.x + this.pinchY - this.pinY())
    if (this.z.x > PHOTO + 0.1) {
      const [tx, ty] = this.strayed(this.z.x)
      this.sx.set(this.sx.x + tx * 0.3)
      this.offY.set(this.offY.x + ty * 0.3)
      this.pinchY += ty * 0.3
    }
  }
  private pinY() {
    const o = this.pin.i * 4
    return this.cur[o + 1] + this.pin.ly * this.cur[o + 3]
  }
  pinchEnd(v = 0) {
    if (!this.pinching) return
    this.pinching = false
    this.pinchDone = performance.now()
    const z = this.z.to
    this.offY.set(this.offY.x)
    this.z.soft = SOFT
    if (z > PHOTO + 0.12 && !this.fromAfar) {
      this.z.to = clamp(z, PHOTO, this.deepest(this.pin.i))
      this.keepInside()
    } else {
      this.z.response = 0.42
      if (z < -0.05) this.throwUp()
      this.z.to = clamp(Math.round(z + clamp(v * 0.18, -0.45, 0.45)), 0, PHOTO)
      this.offY.response = 0.5
      this.offY.to = 0
      if (this.z.to === PHOTO) this.center(this.pin.i)
    }
    this.wake()
  }
  /** Bring the pinned picture to the middle as it opens. */
  private center(i: number) {
    if (this.pin.i !== i) return
    const w = this.photo[i * 4 + 2]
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
    const r = this.photo
    const w = r[i * 4 + 2] * s, h = r[i * 4 + 3] * s
    const cx = this.sx.x - this.pin.lx * w
    const py = r[i * 4 + 1] + this.pin.ly * r[i * 4 + 3]
    const cy = this.midY + py + this.offY.x - this.pin.ly * h
    const mx = Math.max(0, (w - this.W) / 2), my = Math.max(0, (h - this.R) / 2)
    const tx = clamp(cx, this.W / 2 - mx, this.W / 2 + mx), ty = clamp(cy, this.R / 2 - my, this.R / 2 + my)
    return [tx - cx, ty - cy]
  }

  scroll(dx: number, dy = 0, hand: 'wheel' | 'drag' = 'wheel') {
    this.wake()
    this.glide = 0
    if (this.z.x > PHOTO + 0.02) {
      this.sx.set(this.sx.x - dx)
      this.offY.set(this.offY.x - dy)
      this.wheelIdle = 0.09
      return
    }
    if (hand === 'wheel' && this.z.to === PHOTO && this.z.x > PHOTO - 0.9) return this.turn(dx)
    if (this.zooming) return void this.sx.set(this.sx.x - dx)
    const l = Math.round(this.z.x)
    if (l === 0 && this.air.to > 0.5) { this.flock.spinV = clamp(this.flock.spinV + (hand === 'drag' ? -dx : dx) * -0.012, -2.4, 2.4); return }
    if (l === 0 && this.layouts[0].width <= this.W) return this.dive(dx)
    const [a, b] = this.bounds(l)
    let c = this.cam.to
    const over = c < a ? c - a : c > b ? c - b : 0
    if (over && Math.sign(over) === Math.sign(dx)) dx *= rubber(1, 200) * 0.3
    c += dx
    this.cam.response = 0.035
    this.cam.soft = 0
    this.cam.to = clamp(c, a - 160, b + 160)
    this.wheelIdle = 0.1
  }
  private swipe = { t: 0, sum: 0, dir: 0, done: false, max: 0, low: 0, falling: false, at: 0 }
  /** One swipe turns one picture. It follows the fingers first, then goes, and whatever glide is left over is ignored. */
  private turn(dx: number) {
    const s = this.swipe, now = performance.now(), size = Math.abs(dx), dir = Math.sign(dx)
    const fresh = now - s.t > 70 || (s.done && ((dir !== s.dir && size > 2) || (s.falling && size > s.low * 1.6 + 5)))
    s.t = now
    if (fresh) { s.sum = 0; s.done = s.falling = false; s.max = 0; s.low = Infinity }
    s.max = Math.max(s.max, size)
    if (size < s.max * 0.7) s.falling = true
    if (s.falling) s.low = Math.min(s.low, size)
    if (s.done || !dir) return
    s.dir = dir
    s.sum += dx
    // A click of a mouse wheel is a page of its own. A run of them turns a few a second.
    if (Math.abs(s.sum) > (size >= 80 ? 60 : 76) && now - s.at > 180) {
      s.done = true
      s.at = now
      this.wheelIdle = 0
      return this.step(Math.sign(s.sum))
    }
    if (this.zooming) return
    this.cam.response = 0.035
    this.cam.soft = 0
    this.cam.to += dx
    this.wheelIdle = 0.075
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
    // A flick goes on in its own direction. Let go slowly, and it's whichever you were closer to, with a little help.
    const off = this.cam.to + this.W / 2 - r[here * 4], k = this.order.indexOf(here)
    const d = Math.abs(v) > 300 ? (Math.sign(v) === Math.sign(off) ? Math.sign(v) : 0) : Math.abs(off) > this.W * 0.2 ? Math.sign(off) : 0
    const i = this.order[clamp(k + d, 0, this.order.length - 1)]
    this.cam.response = 0.42
    this.cam.soft = 0
    if (v) this.cam.v = clamp(v, -6000, 6000)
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
    this.marked = i
    this.whole()
    const ends = (q: number) => q < 1.001 || q > PHOTO - 0.001
    if (ends(z) && (this.straight || ends(this.z.x))) { if (i !== this.pin.i) this.byStep(); this.straight = true } else this.byStep()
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
      this.offY.set(0)
      return this.wake()
    }
    if (!this.zooming || this.pin.i !== i) {
      const x = this.cur[o], v = this.pace(i)
      this.pin = { i, lx: 0, ly: 0 }
      this.sx.set(x)
      this.sx.v = v
      this.sizeUp()
      this.sy.set(this.cur[o + 1])
      this.sy.v = this.pace(i, 1)
      this.zooming = true
    } else if (!this.riding) {
      this.sy.set(this.pinY())
      this.sy.v = this.pace(i, 1)
    }
    this.riding = true
    this.pinching = false
    // The farther there is to go, in how much bigger or smaller it gets, the longer it takes.
    const r = opts.response ?? clamp(0.44 + 0.13 * Math.abs(this.z.size(z) - this.z.size(this.z.x)), 0.46, 1.1)
    this.z.response = r
    this.sx.response = this.sy.response = r * 0.92
    this.offY.response = r
    this.z.to = z
    this.sx.to = this.standAt(i, z)
    this.offY.to = 0
    this.wake()
  }
  /** Where a picture comes to rest. On its own it takes the middle. Among others, the whole moment does, if it fits. */
  private standAt(i: number, z: number): number { return z >= PHOTO || z < 1 ? this.W / 2 : restAt(this.layouts[Math.round(z)], this.groups[this.groupOf[i]].items, i, this.W) }
  /** How close going back would leave you: where you came from, or the album a picture's in. */
  backTo(): number {
    if (this.z.to > PHOTO + 0.02) return PHOTO
    this.forget()
    const b = this.backs[this.backs.length - 1]
    return b && b.z < this.z.to ? b.z : this.z.to > 1.5 ? 1 : 0
  }
  /** Going closer and out again leaves steps that aren't back from here. */
  private forget() { while (this.backs.length && this.backs[this.backs.length - 1].z >= Math.round(this.z.to)) this.backs.pop() }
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
    const i = (this.keyed ? this.mark()?.i : undefined) ?? this.centerItem()
    this.forget()
    const b = this.backs.pop()
    if (b && b.z < this.z.to) {
      this.go(i, b.z, { remember: false })
      if (b.i === i) this.sx.to = b.sx
      return true
    }
    if (this.z.to >= 1) {
      this.go(i, this.backTo(), { remember: false })
      return true
    }
    return false
  }
  /** Keys are doing the moving, so what Enter opens has a ring around it. */
  keyed = false
  /** Where the keys have got to. On the ledge it stands for its whole book. */
  private marked = -1
  /** What Enter opens: a book on the ledge, a picture in an album. */
  mark(): { i: number; band: number } | null {
    const z = clamp(Math.round(this.z.to), 0, PHOTO)
    if (z === PHOTO || this.air.to > 0.5 || this.reel || !this.order.length) return null
    const had = this.marked >= 0 && this.groupOf[this.marked] >= 0 && (this.busy || Math.abs(this.cam.to - this.cam.x) > 1 || this.inView(this.marked, z))
    if (!z) {
      const band = had ? this.bandOfItem[this.marked] : Math.max(0, this.books.findIndex((b) => b.x + b.w * 0.5 > 0))
      return { i: this.frontAt(band)!, band }
    }
    // Not every picture is out at every closeness. One that's in a stack is opened from the picture on top of it.
    const out = this.layouts[z].alpha, i = !had ? this.centerItem() : out[this.marked] > 0.5 ? this.marked : this.groups[this.groupOf[this.marked]].items.find((j) => out[j] > 0.5) ?? this.centerItem()
    return { i, band: this.bandOfItem[i] }
  }
  /** The room can move without the keys, and nobody should open what they can't see. */
  private inView(i: number, z: number) { const b = this.books[this.bandOfItem[i]], x = z ? this.cur[i * 4] : b ? b.x + b.w / 2 : -1; return x > 0 && x < this.W }
  /** Where that is on the screen, once things are still. */
  ring(): [number, number, number, number] | null {
    const m = this.keyed && !this.busy ? this.mark() : null
    if (!m) return null
    if (this.z.to < 0.5) { const b = this.books[m.band]; return b ? [b.x, b.top, b.w, b.h] : null }
    const { cur } = this, o = m.i * 4, g = Math.sqrt(cur[o + 2] * cur[o + 3]) * rim(this.items[m.i])[0], w = cur[o + 2] + g * 2, h = cur[o + 3] + g * 2
    return [cur[o] - w / 2, cur[o + 1] - h / 2, w, h]
  }
  /** The arrow keys: one book along the ledge, one picture along an album. The first press only shows where you are. */
  nudge(d: number) {
    const m = this.mark(), z = Math.round(this.z.to), shown = this.keyed || this.marked >= 0
    this.keyed = true
    if (!m) return this.step(d)
    let i = m.i
    if (shown && !z) i = this.frontAt(clamp(m.band + d, 0, this.bandStart.length - 1))!
    else if (shown) { const list = asRead(this.layouts[z], Array.from(this.order)); i = list[clamp(list.indexOf(i) + d, 0, list.length - 1)] ?? i }
    this.goTo(i)
  }
  /** The keys go to this one, and the room moves over if it's near an edge. */
  goTo(i: number) {
    this.marked = i
    const z = Math.round(this.z.to), b = z ? null : this.layouts[0].boxes![this.bandOfItem[i]], r = this.layouts[z].rect, w = b ? b.w : r[i * 4 + 2], x = (b ? b.x + w / 2 : r[i * 4]) - this.cam.to
    if (this.zooming || x - w / 2 < this.inset || x + w / 2 > this.W - this.inset * 1.5) this.travel(i)
    this.wake()
  }
  /** Home and End. */
  edge(last: boolean) {
    const z = Math.round(this.z.to), list = z && z < PHOTO ? asRead(this.layouts[z], Array.from(this.order)) : z ? Array.from(this.order) : this.bandStart.map((_, k) => this.frontAt(k)!)
    if (z < PHOTO) this.keyed = true
    this.travel(list[last ? list.length - 1 : 0])
  }
  /** Enter. With no ring yet, it opens the cover that's pointed at, or only shows where you are. */
  openMark() {
    const m = this.mark(), shown = this.keyed
    if (!m) return this.stepLevel(1)
    this.keyed = true
    if (!shown && this.hoverBox >= 0) return this.enter(this.hoverBox)
    if (!shown) return this.goTo(m.i)
    if (this.z.to < 0.5) this.enter(m.band); else this.go(m.i)
  }
  stepLevel(d: number) {
    if (d < 0 && this.z.to < 0.5) return this.throwUp()
    if (d > 0 && this.z.to < 0.5 && this.air.to > 0.5) return this.settle()
    const i = this.keyed && this.mark() ? this.mark()!.i : this.pointer.inside && this.hover >= 0 && d > 0 && this.z.x < PHOTO ? this.hover : this.centerItem()
    this.go(i, clamp(Math.round(this.z.to) + d, 0, PHOTO), { remember: false })
  }
  /** Into a year, from its number: its beginning, with the number still in view. */
  enter(band: number) {
    const b = this.bandStart[band]
    if (!b) return
    const i = this.coverOf(b)
    this.go(i, this.z.to < 0.5 ? 1 : clamp(Math.round(this.z.to) + 1, 1, PHOTO - 1), { remember: true })
    const L = this.layouts[Math.round(this.z.to)], [lo, hi] = this.bounds(Math.round(this.z.to))
    // The open box a little in from the left, and the year running on from it.
    this.arrive(i, clamp(L.boxes![band].x - this.inset, lo, hi), L)
  }
  /** Whether there's more to see to the left and to the right, with a year's pictures laid out. */
  get more(): [boolean, boolean] {
    if (this.zooming || this.z.x < 0.95 || this.z.x > 3.2) return [false, false]
    const [lo, hi] = this.bounds(clamp(Math.round(this.z.x), 1, 3))
    return [this.cam.to > lo + 8, this.cam.to < hi - 8]
  }
  /** Most of a screen along, so what was at the edge ends up at the other side. */
  page(d: number) {
    const [lo, hi] = this.bounds(clamp(Math.round(this.z.x), 1, 3))
    this.onInput()
    this.marked = -1
    this.glide = 0
    this.cam.response = this.reduced ? 0.01 : 0.55
    this.cam.soft = SOFT * 0.7
    this.cam.to = clamp(this.cam.to + d * this.W * 0.72, lo, hi)
    this.wake()
  }
  /** To a year from its block along the bottom: its open box, wherever you were. */
  openYear(band: number) {
    const b = this.bandStart[band]
    if (!b) return
    const i = this.coverOf(b)
    this.marked = i
    if (this.z.to > 0.5 && this.z.to < 1.5 && !this.zooming) {
      const L = this.layouts[1], [lo, hi] = this.bounds(1), to = clamp(L.boxes![band].x - this.inset, lo, hi)
      if (!this.reduced) return this.slide(to, 0.42)
      this.snapshot(this.centerItem())
      this.morphDur = 0.3
      this.cam.set(to)
      this.glide = 0
      return this.wake()
    }
    // Too far off to fly over, so first the year's cover takes the middle.
    if (this.z.to >= 1.5 && this.bandOfItem[this.centerItem()] !== band) this.cut(i)
    this.backs = []
    this.go(i, 1, { remember: false })
    const L = this.layouts[1], [lo, hi] = this.bounds(1)
    this.arrive(i, clamp(L.boxes![band].x - this.inset, lo, hi), L)
  }
  /** Where the last move ends. When that was too far to fly, it's there already. */
  private arrive(i: number, to: number, l: Layout) {
    this.sx.to = l.rect[i * 4] - to
    if (!this.zooming) this.cam.set(to)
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
    if (l < PHOTO) {
      const [a, b] = this.bounds(l)
      this.marked = -1
      this.cam.response = 0.4
      this.cam.to = clamp(this.cam.to + d * this.W * 0.6, a, b)
      return this.wake()
    }
    const k = this.order.indexOf(this.zooming ? this.pin.i : now)
    this.travel(this.order[clamp(k + d, 0, this.order.length - 1)])
  }
  /** Along time at the same closeness. */
  travel(i: number, response = 0.42) {
    this.marked = i
    if (this.zooming) {
      // Still on the way in or out: carry on, to the new picture.
      if (this.z.x !== this.z.to) return this.go(i, clamp(Math.round(this.z.to), 0, PHOTO), { remember: false })
      this.land()
    }
    const l = clamp(Math.round(this.z.x), 0, PHOTO)
    const [a, b] = this.bounds(l)
    const to = clamp(this.layouts[l].rect[i * 4] - this.W / 2, a, b)
    if (!this.reduced) return this.slide(to, response)
    this.snapshot(this.centerItem())
    this.morphDur = 0.3
    this.pin = { i, lx: 0, ly: 0 }
    this.cam.set(to)
    this.glide = 0
    this.wake()
  }
  /** Scrub: a place along the whole life, 0 to 1, straight to that time at this closeness. */
  scrub(p: number) {
    if (!this.order.length) return
    this.whole()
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
    this.cam.soft = 0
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
    // Every picture has its own place along the strip, left to right in time.
    let lo = 0, hi = o.length - 1
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (r[o[m] * 4] < x) lo = m + 1
      else hi = m
    }
    const i = Math.max(0, lo - 1), xa = r[o[i] * 4], xb = r[o[lo] * 4]
    const t = xb > xa ? clamp((x - xa) / (xb - xa), 0, 1) : 0
    return (l: number) => {
      const R = this.layouts[l].rect
      return lerp(R[o[i] * 4], R[o[Math.min(i + 1, o.length - 1)] * 4], t)
    }
  }
  private stripX0() { return this.inset }
  private stripW() { return this.W - this.stripX0() * 2 }
  stripItem(p: number): number {
    const x = this.along(p)(PHOTO)
    return this.nearestAlong(PHOTO, x)
  }

  /** A hand took over from the keys. */
  letGoOfKeys() { this.marked = -1; if (this.keyed) { this.keyed = false; this.wake() } }
  setPointer(x: number, y: number, inside: boolean) {
    // Pressing where you already are isn't a move: a quick tap opens the picture that's up.
    if (Math.hypot(x - this.pointer.x, y - this.pointer.y) > 2 || inside !== this.pointer.inside) { this.moved = true; this.lookAway = false }
    this.pointer.x = x
    this.pointer.y = y
    this.pointer.inside = inside
    this.flock.stir()
    this.wake()
  }
  /** The pointer went somewhere since the last frame, so what it's over isn't known yet. */
  moved = false
  /** Everything just went up or came down, so what's under a hand that hasn't moved isn't something it chose. */
  private lookAway = false

  // ---- every frame ----

  tick = (ms: number) => {
    const dt = clamp((ms - this.last) / 1000, 0.001, 0.05)
    const real = ms - this.last
    this.last = ms
    if (!this.layouts.length || this.lost) return
    const now = ms / 1000
    let moving = false
    if (this.morph < 1) {
      this.morph = Math.min(1, this.morph + dt / (this.morphDur + 0.3))
      moving = true
      if (this.morph === 1) this.morphDur = 0.75
    }
    if (!this.pinching) {
      const a = this.z.step(dt), b = this.zooming && this.sx.step(dt)
      const c = this.riding && this.zooming && this.z.to <= PHOTO ? this.ride(dt) : this.offY.step(dt)
      if (this.zooming && !a && !b && !c && this.z.to <= PHOTO) this.land()
      moving = a || b || c || moving
    } else { this.pinchStep(dt); moving = true }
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
      this.whole()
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
    } else if (!this.zooming) {
      if (this.short && this.cam.to !== this.short.to) this.whole()
      const more = this.cam.step(dt)
      if (this.short && !more) this.short = null
      moving = more || moving
    }
    this.camSpeed = lerp(this.camSpeed, Math.abs(this.seenFrom() - this.lastCam) / dt, 0.3)
    this.lastCam = this.seenFrom()

    if (this.hover !== this.held) { this.held = this.hover; this.heldAt = ms }
    const wantLens = this.pointer.inside && !this.lookAway && this.hover >= 0 && (this.lens.to > 0 || ms - this.heldAt > 80) && this.camSpeed < 240 && this.wheelIdle <= 0 && !this.pointer.down && !this.pinching && this.z.x < 0.5 && !this.reduced && this.pointer.y > this.top - 30
    this.lens.to = wantLens ? 1 - smooth(0.05, 0.4, this.z.x) : 0
    moving = this.lens.step(dt) || moving
    this.stripOn.to = this.z.x > 0.3 ? 1 : 0
    moving = this.stripOn.step(dt) || moving
    moving = this.chrome.step(dt) || moving
    moving = this.bare.step(dt) || moving
    this.fill.to = this.glass.alone ? 1 : 0
    moving = this.fill.step(dt) || moving
    if (this.reel) moving = this.reel.tick(dt) || moving
    moving = this.air.step(dt) || moving
    this.rising = this.air.x < 0.002 ? 1 : lerp(this.rising, this.air.to > 0.5 ? 1 : 0, 1 - Math.exp(-dt * 12))
    // The last one's up, so it turns over right there. Past the top nothing moves, and it would only hang.
    if (this.next && this.air.x > 0.96) { const f = this.next; this.next = null; this.air.set(1); f(); if (!this.reduced) this.air.v = -1.2 }
    // Once a page is open there's nobody left in the air to come back to.
    if (this.air.x > 0 && this.z.x > 0.97 && !this.next && this.z.to >= 1 && this.z.to < PHOTO) { this.air.set(0); this.onAir(false, false) }

    // The pictures over the books are never quite still while someone's here.
    if (this.home && this.flock.calm > 0) moving = true
    if (!moving && this.dirty <= 0 && !this.video) return void (this.wasDt = 0)
    this.dirty = moving ? 2 : this.dirty - 1
    this.was.set(this.cur)
    this.wasDt = dt
    this.place()
    this.reel?.cloak()
    this.draw(now, dt)
    if (real < 200) this.frames.push(real)
    if (this.frames.length > 4000) this.frames.splice(0, 2000)
  }
  private settleEdges() {
    const [a, b] = this.bounds(Math.round(this.z.x))
    if (this.cam.x < a || this.cam.x > b) {
      this.cam.response = 0.4
      this.cam.soft = 0
      this.cam.to = clamp(this.cam.x, a, b)
    }
  }

  /** How far the books have gone, 0 to 1. On the way up they stay until their pictures have left, and on the way down they're standing before one lands. */
  private rising = 0
  private away() { return smooth(lerp(0.5, 0.31, this.rising), lerp(0.84, 0.46, this.rising), this.air.x) }

  private draw(now: number, dt: number) {
    const { gpu, cur, alpha, W, H, items } = this
    const tex = gpu.tex
    const z = this.z.x
    const dpr = gpu.dpr
    const more = this.near - this.deep
    this.deep = Math.abs(more) < 0.002 ? this.near : this.deep + more * (1 - Math.exp(-dt * 12))
    if (this.deep !== this.near) this.fading = true
    this.ground = this.shade()
    if (this.reel?.covers) { gpu.begin(this.ground); tex.can.fresh(); tex.flip.clear(now); this.sight.fill(0); if (tex.develop(this.sight, 1, now)) this.dirty = 2; this.reel.draw(now); return this.onFrame(this.report(-1)) }
    const home = z < 1
    this.look(dt, home)

    // Point at a picture and it comes up to meet you. The rest stay where they are, in a little less light.
    const lens = this.lens.x
    const lx = this.pointer.x, ly = this.pointer.y
    const { lift } = this
    const visible: { i: number; d: number }[] = []
    // The box you point at comes up off its shelf.
    this.hoverBox = home && z < 0.4 && this.air.x < 0.3 && this.pointer.inside && !this.pointer.down ? this.onNumber(lx, ly) : -1
    for (let k = 0; k < this.rise.length; k++) {
      const goal = k === this.hoverBox ? 1 : 0
      if (this.books[k]) this.books[k].rise = this.rise[k]
      if (this.rise[k] !== goal) { this.rise[k] = this.reduced ? goal : lerp(this.rise[k], goal, 1 - Math.exp(-dt * 16)); if (Math.abs(goal - this.rise[k]) < 0.004) this.rise[k] = goal; this.fading = true }
    }
    // Books are drawn first, on their own, so the screen itself is only ever gone over once.
    const floor = (this.floorY = this.midY + this.offY.x * (1 - clamp(z, 0, 1)) + (this.layouts[0].floor ?? 0) * (1 + clamp(z, 0, 1) * 2))
    if (this.shelf.prepare(this.reel ? this.books.filter((_, k) => !this.reel!.away(k)) : this.books, [W, H], this.eye, floor, this.away())) this.fading = true
    gpu.begin(this.ground)
    this.shelf.wall(this.ground, 1, W / H)
    this.shelf.draw()
    if (home) { this.settledOnce = true; this.flock.step(this, dt) }
    // The tiny copy is enough for the smallest, unless its sheet didn't come.
    const least = !tex.whole && tex.sheets.late.length ? 14 : 40
    let hover = -1, hoverD = Infinity
    const { extra, seen } = this.flock
    const pts = this.vis
    let vn = 0
    for (const j of home ? this.flock.list.subarray(0, this.flock.n) : this.morph < 1 ? this.all() : this.order) {
      if (alpha[j] < 0.004) continue
      const o = j * 4
      let x = cur[o], y = cur[o + 1], w = cur[o + 2], h = cur[o + 3]
      if (lens > 0.001 || lift[j] > 0) {
        const goal = j === this.hover ? lens : 0
        lift[j] = this.reduced ? goal : lift[j] + clamp(goal - lift[j], -dt * 3.6, dt * 8)
        if (lift[j] > 0.001) {
          const e = lift[j] * lift[j] * (3 - 2 * lift[j])
          const it = items[j], a = clamp(it.w / it.h, 0.66, 1.5), side = Math.max(home ? (W < 700 ? 150 : 236) : 184, Math.max(w, h) * 1.12)
          w = lerp(w, a >= 1 ? side : side * a, e)
          h = lerp(h, a >= 1 ? side / a : side, e)
          if (home) {
            // It comes to the page itself, sharp and square on.
            const e6 = j * EXTRA
            x = lerp(x, seen[o], e); y = lerp(y, seen[o + 1], e)
            for (let q = 0; q < EXTRA; q++) extra[e6 + q] *= 1 - e
          }
          y = lerp(y, clamp(y, this.top + h / 2 - 20, this.R - 24 - h / 2 + 10), e)
          x = lerp(x, clamp(x, w / 2 + 12, W - w / 2 - 12), e)
          this.fading = true
        }
      }
      const X = home ? seen[o] : x, Y = home ? seen[o + 1] : y, ww = home ? seen[o + 2] : w, hh = home ? seen[o + 3] : h
      if (X + ww / 2 < -60 || X - ww / 2 > W + 60 || Y + hh / 2 < -60 || Y - hh / 2 > H + 60) continue
      const p = vn++ * 6
      pts[p] = j; pts[p + 1] = x; pts[p + 2] = y; pts[p + 3] = w; pts[p + 4] = h; pts[p + 5] = alpha[j]
      // Pointing uses the resting place, so a raised picture never holds on to the pointer.
      const rest = lens > 0.001 || lift[j] > 0
      const far = home ? Math.max(Math.abs(lx - X) - ww / 2, Math.abs(ly - Y) - hh / 2) - (j === this.held && lens > 0.2 ? 14 : 0)
        : Math.max(Math.abs(lx - (rest ? cur[o] : x)) - (rest ? cur[o + 2] : w) / 2, Math.abs(ly - (rest ? cur[o + 1] : y)) - (rest ? cur[o + 3] : h) / 2)
      // The nearest one wins, and the one already up keeps its place.
      if (home) {
        if (this.pointer.inside && !this.lookAway && this.hoverBox < 0 && !this.flock.quiet(j) && this.groupOf[j] >= 0 && !this.front[j] && extra[j * EXTRA] < 520) {
          if (far <= 0) { if (hoverD > 0 || hover !== this.held) hover = j; hoverD = 0 }
          // Between two of them, the closer one.
          else if (far < Math.min(26, hoverD)) { hoverD = far; hover = j }
        }
      }
      else if (this.pointer.inside && far < Math.min(hoverD, 0) && alpha[j] > 0.4) { hoverD = far; hover = j }
      const size = Math.max(ww, hh, w, h) * dpr
      if (size > least) visible.push({ i: j, d: home ? -size : Math.abs(x - W / 2) - size * 0.4 })
    }
    // The columns turn, but a picture you've stopped on stays until your hand moves. So a click opens the one you're looking at.
    const { x: hx, y: hy } = this.pointer
    if (hover === this.held) this.heldFrom = [hx, hy]
    else if (home && this.held >= 0 && !this.lookAway && !this.flock.quiet(this.held) && lens > 0.2 && this.pointer.inside && this.hoverBox < 0 && alpha[this.held] > 0.2 && Math.hypot(hx - this.heldFrom[0], hy - this.heldFrom[1]) < 4) hover = this.held
    this.hover = hover
    this.moved = false
    visible.sort((a, b) => a.d - b.d)

    // Ask for sharper pictures, nearest the middle first. At full speed, only what can arrive in time.
    const fast = this.camSpeed > W * 7
    const mid: number[] = [], tiny: number[] = [], large: number[] = [], flip: number[] = [], plain = new Set<number>(), tight = visible.length > tex.mid.capacity
    for (const { i } of visible) {
      const o = i * 4
      const size = (home ? Math.max(seen[o + 2], seen[o + 3], cur[o + 2]) : Math.max(cur[o + 2], cur[o + 3])) * dpr * (lift[i] > 0.1 ? 1.6 : 1)
      // With room for fewer than are in sight, the ones the tiny copy is enough for come last.
      if (mid.length < 380) (tight && size <= 64 ? tiny : mid).push(i)
      if (size <= 150) plain.add(i)
      if (size > 420 && !fast && large.length < 26) large.push(i)
      if (items[i].flip && cur[o + 2] > 64 && flip.length < 40 && ((z > 1.3 && !this.straight) || (home && (this.flock.near(i) > 0.1 || i === this.hover)))) flip.push(i)
    }
    if (z > 2.9 && !this.scrubbing) {
      // The pictures on either side are ready before they're asked for.
      const c = this.order.indexOf(this.centerItem())
      for (let d = 1; d <= 3; d++) for (const s of [1, -1]) {
        const j = this.order[c + d * s]
        if (j !== undefined && !large.includes(j)) large.push(j)
      }
    }
    mid.push(...tiny)
    mid.unshift(...this.flock.handful)
    if (this.glass.marbles.length) mid.unshift(...this.glass.marbles.map((m) => m.item))
    if (this.reel) { const l = this.reel.needs; mid.unshift(...l); large.unshift(...l) }
    // While a print in sight is still blank, that comes first. Beside it come the covers, then the largest pictures. Unless something's moving, more may go over at once.
    const bare = tex.whole ? 0 : this.blanks(vn)
    tex.can.fresh(bare && !this.busy && this.camSpeed < 1 ? 4 : 1)
    let loading = tex.develop(this.sight, bare ? 0 : this.fetching ? 1 : 3, now)
    this.fetching = tex.mid.want(bare ? [...mid.filter((i) => this.front[i]), ...mid.filter((i) => !this.front[i] && !plain.has(i))] : mid, now, bare ? 6 : undefined)
    loading = this.fetching || loading
    loading = tex.large.want(large, now) || loading
    loading = tex.flip.want(flip, now) || loading
    loading = gpu.fill() || loading

    const open = z > PHOTO - 0.5 && this.order.length ? this.centerItem() : -1
    const nowOpen = z > PHOTO - 0.03 && this.z.to >= PHOTO ? open : -1
    if (nowOpen !== this.open) {
      this.open = nowOpen
      this.onOpen(nowOpen)
    }
    this.feedOpen(open, now)

    // Tiles, smallest first so big ones sit on top.
    const heads: number[] = [], back: number[] = [], main: number[] = [], lead: number[] = []
    const behind = z >= 1 && z < 3
    for (let v = 0; v < vn; v++) {
      const p = v * 6, i = pts[p]
      if (lift[i] > 0.001) heads.push(v)
      // The picture you came for, or came from, stays in front until everything settles.
      else if (this.zooming && i === this.pin.i) lead.push(v)
      // Pictures on their way in or out pass behind the ones that stay.
      else if (behind && (pts[p + 5] < 0.995 || (z < 1 && !this.layouts[0].alpha[i]))) back.push(v)
      else main.push(v)
    }
    heads.sort((x, y) => lift[pts[x * 6]] - lift[pts[y * 6]])
    // What each picture came in shows once its box is open. A few at a time so that a picture never slides under another's holder.
    const held = z < 1 ? 0 : 1
    for (const set of [back, main, lead, heads]) {
      if (!set.length) continue
      if (held > 0.003) {
        const m = gpu.count
        const pile = (z < 1 ? 0 : 1) * (1 - smooth(1.08, 1.5, z))
        for (const v of set) {
          // A moment with more in it lies on a small stack.
          const i = pts[v * 6], n = pile > 0.01 && this.layouts[1].alpha[i] > 0.5 ? this.groups[this.groupOf[i]]?.items.length ?? 0 : 0
          if (n > 6) this.mat(v * 6, held * pile, 5.5, 0.955)
          if (n > 2) this.mat(v * 6, held * pile, 2.6, 0.978, n > 6)
          this.mat(v * 6, held, 0, 1, n > 2)
        }
        gpu.mats(m, gpu.count)
      }
      const a = gpu.count
      for (const v of set) this.tile(v * 6, now, dt, held, pts[v * 6] === hover)
      gpu.tiles(a, gpu.count)
    }
    if (open >= 0) this.drawOpen(open, now, pts, vn)
    if (home) this.glass.reflect(W, H, this.floorY, this.narrow ? 220 : 62, (this.narrow ? 0.55 : W < 981 ? 0.24 : 0.42) * (1 - smooth(0, 0.4, z)) * (1 - smooth(0.1, 0.6, this.air.x)))
    if (this.glass.frame({ W, H, z, dt, now, dark: 0, busy: this.air.x, chrome: this.chrome.to, still: this.reduced, pointer: this.pointer })) this.fading = true
    this.reel?.draw(now)

    // The open covers' stamps, one at a time, once everything's still and before anyone opens a book.
    if (home && this.settledOnce && z < 0.001 && this.air.x < 0.001 && now - this.cutAt > 0.12) { this.cutAt = now; this.shelf.ahead(this.books); gpu.gl.activeTexture(gpu.gl.TEXTURE0) }
    if (loading || this.fading || flip.length) this.dirty = Math.max(this.dirty, 2)
    // Something didn't come. Ask again when it's time, even with nothing moving.
    if (!this.asking) { const due = Math.min(...[tex.sheets, tex.mid, tex.large, tex.flip].map((p) => p.due || Infinity)); if (due < Infinity) this.asking = window.setTimeout(() => { this.asking = 0; this.wake() }, Math.max(250, due - performance.now())) }
    this.fading = false
    this.onFrame(this.report(nowOpen))
  }
  /** How much of the screen each sheet of tiny pictures would fill, leaving out prints that already have a better one. Gives back how many are waited for. */
  private sight: Float64Array
  private fetching = false
  private blanks(vn: number): number {
    const { gpu, vis, sight } = this, { mid, sheets } = gpu.tex
    sight.fill(0)
    for (let v = 0; v < vn; v++) { const p = v * 6, i = vis[p]; if (mid.slotOf[i] < 0) sight[gpu.tex.sheetOf(gpu.cellOf(i))] += vis[p + 3] * vis[p + 4] }
    for (const m of this.glass.marbles) if (mid.slotOf[m.item] < 0) sight[gpu.tex.sheetOf(gpu.cellOf(m.item))] += m.r * m.r * 4
    let n = 0
    for (let s = 0; s < sight.length; s++) if (sight[s] > 0 && sheets.slotOf[s] < 0 && !sheets.off(s)) n++
    return n
  }
  /** The eye leans a little with the hand, so near things slide past far ones. */
  private look(dt: number, home: boolean) {
    const p = this.pointer, on = home && p.inside && !this.reduced ? 1 - clamp(this.z.x, 0, 1) : 0, e = 1 - Math.exp(-dt * 3.2)
    this.eye[0] += ((on ? (p.x - this.W / 2) * -0.085 * on : 0) - this.eye[0]) * e
    this.eye[1] += ((on ? (p.y - this.H / 2) * -0.06 * on : 0) - this.eye[1]) * e
    if (!home) this.eye[0] = this.eye[1] = 0
    this.gpu.eye = this.eye
    const v = this.lineView(), inside = this.layouts[1].boxes!
    if (!home) {
      // Once one picture is open its cover is out of the way.
      const on = v.on * (1 - smooth(3.05, 3.7, this.z.x))
      this.books = on < 0.01 ? [] : v.boxes.map(({ a, b }, k) => { const top = v.y(a.lid, b.lid); return { box: a, inside: inside[k], u: 1, x: v.x(a.x, b.x), w: v.size(a.w, b.w), top, h: v.y(a.y, b.y) + v.size(a.h, b.h) - top, rise: 0, gone: 0, opening: false, on } })
      return
    }
    const gone = this.away() * (1 - smooth(0.2, 0.9, clamp(this.z.x, 0, 1))), which = this.bandOfItem[this.pin.i]
    if (this.stoodAt.size !== v.boxes.length || v.boxes.some((b) => !this.stoodAt.has(b.a.id))) for (const k of [...this.stoodAt.keys()]) if (!v.boxes.some((b) => b.a.id === k)) this.stoodAt.delete(k)
    this.books = v.boxes.map(({ a, b, rise }, k) => {
      const lid = v.y(a.lid, b.lid), h = v.y(a.y + a.h, b.y + b.h) - lid, x = v.x(a.x, b.x), w = v.size(a.w, b.w)
      let at = this.stoodAt.get(a.id)
      if (!at) this.stoodAt.set(a.id, (at = { x, w, top: lid, h, gone: this.air.x > 0.5 || this.morph < 1 || !this.settledOnce ? 0 : 1 }))
      const e = v.u > 0 || this.reduced || this.layouts[0].width > this.W ? 1 : 1 - Math.exp(-dt * 9)
      at.x += (x - at.x) * e; at.w += (w - at.w) * e; at.h += (h - at.h) * e; at.top += (lid - at.top) * e; at.gone += -at.gone * e
      if (Math.abs(x - at.x) + at.gone > 0.02) this.fading = true
      const off = Math.max(gone, at.gone)
      return { box: a, inside: inside[k], u: v.u, x: at.x, w: at.w, top: at.top + off * 90, h: at.h, rise, gone: off, opening: k === which && v.u > 0, on: 1 }
    })
  }
  private settledOnce = false
  private cutAt = 0
  private asking = 0
  private floorY = 0
  /** The color of the room. */
  ground: [number, number, number] = WALL
  /** How far one picture is off the wall and in front of you. */
  private get near() { return smooth(PHOTO - 0.9, PHOTO - 0.05, this.z.x) }
  /** The wall follows that in its own time, so a move that skips the way there never makes it jump. */
  private deep = 0
  /** On an iPhone held upright it never deepens: what's behind the clock and Safari's bar is one color, and this meets it. */
  private shade(): [number, number, number] {
    const n = this.shelf.even ? 0 : this.deep, f = (k: number) => lerp(WALL[k], DEEP[k], n)
    return [f(0), f(1), f(2)]
  }
  /** The white paper a picture is printed on. */
  private mat(p: number, held: number, off = 0, dim = 1, lies = false) {
    const { gpu, vis: v } = this, i = v[p], it = this.items[i]
    const x = v[p + 1] + off, y = v[p + 2] + off * 0.9, w = v[p + 3], h = v[p + 4]
    const g = Math.sqrt(w * h), n = this.near, thin = lerp(1, 0.5, n) * (this.W < 700 ? 1 - this.fill.x : 1), [l, t, r, b] = rim(it).map((q) => q * g * thin)
    gpu.mat(x + (r - l) / 2, y + (b - t) / 2, w + l + r, h + t + b, [x - (x + (r - l) / 2), y - (y + (b - t) / 2), off ? 0 : w, off ? 0 : h],
      g, v[p + 5] * held, dim, lies, n, off ? this.askew(i, off, g) : 0)
  }
  /** Nobody squares a stack up perfectly. The lower ones fan out while things are moving, and settle. */
  private askew(i: number, off: number, g: number) {
    const low = off > 4, way = rnd(i, low ? 61 : 62) > 0.5 ? 1 : -1, u = this.pair()[2], loose = this.reduced ? 0 : 1 - smooth(0, 1, clamp(1 - Math.min(u, 1 - u) * 9, 0, 1))
    return way * (low ? 1 : -1) * (low ? 5.2 : 3.4) / Math.max(120, g) * (0.7 + 0.6 * rnd(i, 63)) * (1 + 2.4 * loose)
  }
  /** The picture on the front of a book. */
  frontAt(band: number): number | undefined { const b = this.bandStart[band]; return b && this.coverOf(b) }
  private coverOf(b: { from: number; to: number }) { return frontOf(this.items, [this.groups[this.groupOf[this.order[b.from]]]], Array.from(this.order.subarray(b.from, b.to))) }
  /** The name on the book a picture's in. */
  bookOf(i: number) { return this.bandStart[this.bandOfItem[i]]?.label ?? '' }
  /** Which one of its book's pictures this is, and how many there are. */
  placeOf(i: number): [number, number] { const b = this.bandStart[this.bandOfItem[i]]; return b ? [this.order.indexOf(i) - b.from + 1, b.to - b.from] : [0, 0] }
  private vis = new Float32Array(6 * 20000)
  private fading = false
  private held = -1
  private heldAt = 0
  private lift = new Float32Array(0)
  private woke = new Float32Array(0)
  private everyone: Int32Array | null = null
  private all() { return (this.everyone ??= Int32Array.from({ length: this.n }, (_, i) => i)) }

  private tile(p: number, now: number, dt: number, held: number, hot: boolean) {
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
      const want = hot ? 1 : this.home ? this.flock.near(i) : near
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
    d[o + 16] = 0
    d[o + 17] = 1
    if (it.comb) d.set(TORN, o + 20)
    if (this.home) {
      const e = i * EXTRA, x = this.flock.extra
      for (let q = 0; q < EXTRA; q++) d[o + 24 + q] = x[e + q]
      const crop = this.front[i] ? this.crops.get(i) : undefined, inn = (1 - smooth(0.05, 0.6, this.z.x)) * (1 - smooth(0.1, 0.9, this.air.x))
      if (crop && inn > 0.001) {
        // Someone's own book is about them, so the window looks at the middle of the crop, wherever the picture's own middle is.
        for (let q = 0; q < 4; q++) d[o + 20 + q] = lerp(d[o + 20 + q], crop[q], inn)
        d[o + 5] = lerp(d[o + 5], (1 + crop[0] - crop[2]) / 2, inn); d[o + 6] = lerp(d[o + 6], (1 + crop[1] - crop[3]) / 2, inn)
      }
      d[o + 30] = Math.max(0.9, 0.028 * Math.sqrt(pts[p + 3] * pts[p + 4]))
      d[o + 31] = this.front[i] && this.z.x < 0.04 && this.air.x < 0.02 ? 0 : lerp(this.layouts[0].lead![i] ? 0.75 : 0.22, 1.7, this.lift[i])
    }
    if (this.lens.x > 0.001 && !this.home) {
      const away = Math.hypot(pts[p + 1] - this.pointer.x, pts[p + 2] - this.pointer.y) / 260
      const dark = lerp(0.62, 0.78, clamp(this.z.x, 0, 1))
      d[o + 17] *= lerp(1, Math.max(this.lift[i], dark + (0.92 - dark) * Math.exp(-away * away)), this.lens.x)
    }
    d[o + 19] = 1
    // A small mark on what moves. Tape too damaged to look at goes quiet and gray.
    if (it.dmg) d[o + 18] = -1
    else if (it.k === 's' && (held > 0.5 || (this.home && this.layouts[0].lead![i] === 1)) && pts[p + 3] > 38) d[o + 18] = smooth(38, 46, pts[p + 3]) * (1 - smooth(PHOTO - 0.7, PHOTO - 0.2, this.z.x)) * (i === this.hover ? 1 - this.lens.x : 1)
  }

  // ---- the open picture ----

  private feedOpen(i: number, now: number) {
    const { gpu, full } = this
    const near = i >= 0 && this.z.to >= PHOTO && Math.abs(this.z.x - this.z.to) < 0.4 && !this.scrubbing && this.camSpeed < this.W * 1.5
    if (full.i !== i && (near || i < 0)) {
      if (full.job) gpu.tex.dec.cancel(full.job)
      gpu.drop(full.now)
      gpu.drop(full.before)
      this.full = { i, now: null, before: null, since: 0, job: 0, asked: false }
      this.bare.set(0)
      if (i >= 0 && this.items[i].k === 'p') {
        const it = this.items[i]
        const mine = this.full
        // As much of it as this screen can show, with some room to go closer. A whole one is up to 80 MB on the graphics card.
        const most = Math.round(Math.max(this.W, this.R) * gpu.dpr * 1.25)
        mine.job = gpu.tex.dec.get({ url: mediaUrl(it, 'l'), w: most, h: most, mips: 1, rot: it.rot ?? 0, fit: 'none' }, (b) => {
          mine.job = 0
          mine.less = !!b && Math.max(b[0].width, b[0].height) === most
          if (b && this.full !== mine) letGo(...b)
          if (b && this.full === mine) gpu.picture(b[0], (s) => {
            if (this.full !== mine) return gpu.drop(s)
            mine.now = s
            mine.since = performance.now() / 1000
          })
          // Until the full one comes, the smaller one stays up.
          if (!b && this.full === mine) setTimeout(() => { if (this.full === mine) { this.full = { ...mine, i: -1 }; this.wake() } }, 4000)
          this.wake()
        })
      }
    }
    // Closer than that, all of it.
    if (full.i === i && full.now && full.less && this.cur[i * 4 + 2] * gpu.dpr > full.now.w) {
      full.less = false
      full.job = gpu.tex.dec.get({ url: mediaUrl(this.items[i], 'l'), w: this.longest, h: this.longest, mips: 1, rot: this.items[i].rot ?? 0, fit: 'none' }, (b) => {
        full.job = 0
        if (b && this.full !== full) letGo(...b)
        if (b && this.full === full) gpu.picture(b[0], (s) => { if (this.full !== full) return gpu.drop(s); gpu.drop(full.now); full.now = s; this.wake() })
        this.wake()
      })
    }
    // Video: one real player, for the open scene only.
    const wantsVideo = near && !this.reel && i >= 0 && this.items[i].k === 's' ? i : -1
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
  private startVideo(i: number, url = videoUrl(this.items[i])) {
    this.videoFor = i
    if (typeof url !== 'string') {
      void url.then(src => { if (this.videoFor === i && !this.video) this.startVideo(i, src) })
      return
    }
    const it = this.items[i]
    const el = document.createElement('video')
    el.playsInline = true
    el.muted = this.muted
    el.preload = 'auto'
    // It starts at the moment you were already looking at, so the still simply begins to move.
    const from = clamp(this.startAt.get(it.id) ?? opensAt(it), it.a!, it.b! - 0.5)
    this.videoCut = cuts(it, from)
    this.startAt.delete(it.id)
    el.src = `${url}#t=${from}`
    this.video = el
    // Nothing left over from the film before. Asked for a frame that hasn't come yet, Safari stops the whole page for up to a second.
    this.videoFresh = false
    const tick = () => {
      if (this.video !== el) return
      // On its way to where it begins, it may show the start of the tape first.
      if (this.videoSince || !el.seeking) this.videoFresh = true
      // Round again: down before the end, back up from the start.
      const left = it.b! - el.currentTime
      if (left < 0.3 && this.sound && this.sound.target > 0) void this.sound.to(0, Math.max(80, left * 1000 - 40))
      if (left <= 0.04 && !el.seeking) this.landFilm(it.a!)
      this.wake()
      el.requestVideoFrameCallback(tick)
    }
    el.addEventListener('loadedmetadata', () => { if (Math.abs(el.currentTime - from) > 0.5) el.currentTime = from })
    el.requestVideoFrameCallback(tick)
    // Sound comes up gently instead of all at once, from when the film is really going.
    const sound = this.sound = new FilmSound(el, it.db, !!it.mono)
    this.stopping = false
    this.seekTo = -1
    el.addEventListener('playing', () => { if (this.video === el && !this.stopping && !this.muted) void sound.to(1, 600) }, { once: true })
    if (!this.muted && blocked()) { el.muted = true; this.silenced() }
    void el.play().catch((e: Error) => {
      // Left before it started is no reason to go quiet. Only a browser that insists on a click first is.
      if (this.video !== el || e.name !== 'NotAllowedError') return
      el.muted = true
      this.silenced()
      void el.play().catch(() => {})
    })
    this.onVideo(el)
  }
  private stopVideo() {
    this.videoFor = -1
    if (!this.video) return
    // The picture is gone at once. The sound takes a quarter of a second to follow.
    const el = this.video, sound = this.sound
    el.onpause = el.onplay = el.onerror = null
    void (el.paused ? Promise.resolve() : sound!.to(0, 250)).then(() => { el.pause(); el.removeAttribute('src'); el.load(); sound!.close() })
    this.video = this.sound = null
    this.gpu.drop(this.videoTex)
    this.videoTex = null
    this.videoSince = 0
    this.onVideo(null)
  }
  /** The scan before it was restored, fetched once it might be asked for. */
  private scan() {
    const { full, gpu } = this, it = this.items[full.i]
    if (!it?.r || full.asked) return
    full.asked = true
    gpu.tex.dec.get({ url: mediaUrl(it, 'm', false), w: 0, h: 0, mips: 1, rot: it.rot ?? 0, fit: 'none' }, (b) => {
      // It fades in from wherever the hand already is.
      if (b && this.full === full) gpu.picture(b[0], (s) => {
        if (this.full !== full) return gpu.drop(s)
        full.before = s
        const to = this.bare.to
        this.bare.set(0)
        this.bare.to = to
      })
      else full.asked = false
      this.wake()
    })
  }
  /** Whether the open picture is a restored one. A press on it might become a hold, so the scan starts on its way. */
  restored(i: number) { const yes = i >= 0 && i === this.open && !!this.items[i].r; if (yes) this.scan(); return yes }
  /** The picture as it was scanned, for as long as someone holds it. */
  original(on: boolean) {
    if (on) this.scan()
    this.bare.response = this.reduced ? 0.01 : on ? 0.22 : 0.3
    this.bare.to = on ? 1 : 0
    this.wake()
  }
  private drawOpen(i: number, now: number, pts: Float32Array, vn: number) {
    const { gpu, full } = this
    let p = -1
    for (let v = 0; v < vn; v++) if (pts[v * 6] === i) p = v * 6
    if (p < 0) return
    const push = () => {
      const o = gpu.push(i, pts[p + 1], pts[p + 2], pts[p + 3], pts[p + 4], pts[p + 5])
      gpu.data[o + 16] = 0
      return gpu.count - 1
    }
    if (this.videoTex && this.videoFor === i) {
      const [m, light] = lamp(now - this.videoSince, this.videoCut)
      const at = push()
      gpu.data[at * 32 + 17] *= light
      const it = this.items[i], [l, t, r, b] = it.trim ?? [0, 0, 0, 0], cut = it.comb ? TORN : [0, 0, 0, 0]
      gpu.data.set([l + cut[0] * (1 - l - r), t + cut[1] * (1 - t - b), r + cut[2] * (1 - l - r), b + cut[3] * (1 - t - b)], at * 32 + 20)
      gpu.one(at, this.videoTex, m, null, 0, it.comb ? this.videoTex.h : 0)
      if (m < 1 || light < 1) this.fading = true
    } else if (full.i === i && full.now) {
      const m = clamp((now - full.since) / 0.25, 0, 1)
      gpu.one(push(), full.now, m, full.before, this.bare.x)
      if (m < 1) this.fading = true
    } else if (full.i === i && full.before) gpu.one(push(), full.before, 0, full.before, this.bare.x)
  }

  // ---- what the interface needs to know ----

  private report(open: number): Frame {
    const { cur, W, H } = this
    const z = this.z.x
    const labels: Label[] = []
    const o = this.order
    // Years with nothing in them say so, right where they'd be.
    const v = this.lineView()
    const gapA = (1 - smooth(3.3, 3.8, z)) * smooth(0.6, 0.95, z)
    if (gapA > 0.01) for (let k = 1; k < this.bandStart.length; k++) {
      const a = this.bandStart[k - 1], b = this.bandStart[k]
      const gap = this.groups[this.groupOf[o[b.from]]].gap
      if (!gap) continue
      const l = o[a.to - 1] * 4
      let x0 = cur[l] + cur[l + 2] / 2, x1 = Infinity
      for (let n = Math.max(a.from, a.to - 60); n < a.to; n++) { const c = o[n] * 4; x0 = Math.max(x0, cur[c] + cur[c + 2] / 2) }
      { const c = v.boxes[k]; x1 = c ? v.x(c.a.x, c.b.x) : x0 }
      if (x1 < -200 || x0 > W + 200 || x1 - x0 < 40) continue
      // A raised picture may be in front of these words.
      const held = this.hover >= 0 && Math.abs(cur[this.hover * 4] - (x0 + x1) / 2) < 104 + (x1 - x0) / 2 ? 1 - this.lens.x : 1
      labels.push({ key: 'g' + a.key, x: (x0 + x1) / 2, x1: x1 - x0, y: this.midY, text: gap.label, sub: gap.sub, alpha: gapA * held, kind: 'gap', index: o[a.to - 1] })
    }
    // Words stay with their picture, so they step aside while the pictures trade places, and come back once those have landed.
    const momA = smooth(0.6, 0.95, z) * (1 - smooth(3.3, 3.8, z)) * (this.straight ? 1 - smooth(0.01, 0.12, v.u) : 1 - smooth(0.004, 0.05, Math.min(v.u, 1 - v.u)))
    if (momA > 0.01) {
      const wa = v.a.words ?? v.b.words!, wb = v.b.words ?? wa
      this.groups.forEach((g, n) => {
        const x = v.x(wa[n * 3], wb[n * 3]), w = v.size(wa[n * 3 + 2], wb[n * 3 + 2])
        if (!g.label || w < 20 || x + w < -40 || x > W + 40) return
        labels.push({ key: g.key, x, x1: x + w, y: v.y(wa[n * 3 + 1], wb[n * 3 + 1]), text: g.label, alpha: momA, kind: 'moment', index: g.items[0] })
      })
    }
    const center = this.centerItem()
    const vis = o.length ? this.visibleRange(z < 1.6) : [0, 0]
    const L = this.stripL, [cam] = this.stripBounds()
    const toStrip = (i: number) => clamp((L.rect[i * 4] - cam - this.stripX0()) / this.stripW(), 0, 1)
    const c = Math.max(0, open) * 4
    return {
      z, center, hover: this.hover, labels, open, settled: !this.zooming && this.morph >= 1 && Math.abs(this.cam.v) < 5,
      window: [toStrip(vis[0]), toStrip(vis[1])] as [number, number],
      openRect: [cur[c], cur[c + 1], cur[c + 2], cur[c + 3]],
      strip: [this.stripX0(), this.R - 58, this.stripW(), 36],
      scrubbing: this.scrubbing, speed: this.camSpeed, line: v,
    }
  }
  private visibleRange(whole: boolean): [number, number] {
    const { cur, W, order } = this
    if (whole) {
      // Out here what's in view is years, not pictures.
      let a = Infinity, b = -1
      for (const j of order) if (this.alpha[j] > 0.2 && Math.abs(cur[j * 4] - W / 2) < W * 0.36) { const k = this.bandOfItem[j]; a = Math.min(a, k); b = Math.max(b, k) }
      if (b >= 0) return [order[this.bandStart[a].from], order[this.bandStart[b].to - 1]]
    }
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
