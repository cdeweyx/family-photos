// What Play draws: one album in a dark room. It comes forward, opens, and its pictures fill the screen one at a time. At the end it shuts and the next one slides in.
// Everything here is a few springs. Whatever you press only gives them somewhere else to go, so any move can be turned around at any point.
import { Spring, clamp, lerp, smooth } from '../core/spring.ts'
import { mediaUrl, videoUrl } from '../core/catalog.ts'
import { asked } from '../core/shut.ts'
import { ROOM, rgb } from '../core/look.ts'
import type { Item } from '../core/types.ts'
import { EYE } from './air.ts'
import { RAISE, lift, tilt, type Standing } from './books.ts'
import type { Solo } from './gpu.ts'
import { rim } from './layout.ts'
import { linesFor } from './said.ts'
import { blocked, FilmSound } from './sound.ts'
import { TORN, type Space } from './space.ts'
import { HOLD, cuts, endOf, lamp, startOf } from './stops.ts'

export interface Album { band: number; id: string; label: string; stops: number[] }
export interface Lent { el: HTMLVideoElement; sound: FilmSound; tex: Solo | null }
/** Below this an album is shut, to the pixel. */
const SHUT = 0.03
const DARK = rgb(ROOM.dark)

/** Where a picture is: middle, size, depth and turn. */
interface Place { x: number; y: number; w: number; h: number; d: number; ry: number }
const between = (a: Place, b: Place, e: number): Place => ({
  x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), d: lerp(a.d, b.d, e), ry: lerp(a.ry, b.ry, e),
  // The same share bigger every moment, so it doesn't leap at the start and crawl at the end.
  w: a.w * Math.pow(b.w / a.w, e), h: a.h * Math.pow(b.h / a.h, e),
})

/** One picture or film, ready to be shown. */
class Shot {
  readonly i: number
  readonly it: Item
  private s: Space
  tex: Solo | null = null
  since = 0
  /** Seconds it's been up, and how long it stays. */
  ran = 0
  long = HOLD
  /** How far the slow push in has gone. */
  near = 0
  el: HTMLVideoElement | null = null
  sound: FilmSound | null = null
  from = 0
  /** It begins at another shot than its still. */
  cut = false
  private fresh = false
  private came = false
  private job = 0
  /** Calls off a large one that's on its way to the graphics card. */
  private stop: (() => void) | null = null
  /** Its turn: running, or held right there. */
  on = false
  /** Seconds a film keeps moving after its turn, while it slides away. */
  private tail = 0
  broken = false
  gone = false
  constructor(s: Space, i: number, front: boolean, lent?: Lent) {
    this.s = s
    this.i = i
    this.it = s.items[i]
    if (this.it.k === 's') this.film(front, lent)
    // As sharp as this screen can show, and a little over for the slow push in.
    else this.job = s.gpu.tex.dec.get({ url: mediaUrl(this.it, 'l'), w: Math.ceil(s.W * s.gpu.dpr * 1.09), h: Math.ceil(s.H * s.gpu.dpr * 1.09), mips: 1, rot: this.it.rot ?? 0, fit: 'none' }, (b) => {
      this.job = 0
      if (b && !this.gone) this.stop = s.gpu.picture(b[0], (t) => { this.tex = t; this.stop = null; this.since = performance.now() / 1000; s.wake() })
      s.wake()
    })
  }
  private film(front: boolean, lent?: Lent) {
    const { it, s } = this, el = lent?.el ?? document.createElement('video')
    this.el = el
    if (lent) { this.tex = lent.tex; this.sound = lent.sound; this.from = clamp(el.currentTime, it.a!, it.b! - 1); this.on = !el.paused }
    else {
      this.from = startOf(it, front)
      this.cut = cuts(it, this.from)
      el.playsInline = true
      el.muted = s.muted
      el.preload = 'auto'
      el.src = `${videoUrl(it)}#t=${this.from}`
      el.addEventListener('loadedmetadata', () => { if (Math.abs(el.currentTime - this.from) > 0.5) el.currentTime = this.from })
      // Its first frame is ready to be seen before it moves. `tick` hears when there is one. These two come too soon: asked for a frame then, Safari can stop the whole page for a second. So they only count if nothing's heard for a while.
      for (const e of ['loadeddata', 'seeked']) el.addEventListener(e, () => { this.came = false; setTimeout(() => { if (!this.gone && !this.came) { this.fresh = true; s.wake() } }, 500) })
      el.addEventListener('error', () => { this.broken = true; if (!this.gone) void asked() })
    }
    this.long = Math.min(it.b! - this.from, 14)
    void linesFor(it).then((l) => { this.long = endOf(it, this.from, l) - this.from })
    const tick = () => { if (this.gone) return; this.came = this.fresh = true; s.wake(); el.requestVideoFrameCallback(tick) }
    el.requestVideoFrameCallback(tick)
  }
  /** Whether it's this one's turn. */
  turn(on: boolean, dt: number) {
    const { el, it } = this
    if (!el) return
    if (on && !this.on) {
      this.on = true
      this.sound ??= new FilmSound(el, it.db, !!it.mono)
      if (!this.s.muted && blocked()) { el.muted = true; this.s.silenced() }
      void el.play().then(() => { if (this.on && !this.s.muted) void this.sound!.to(1, 700) }, (e: Error) => {
        if (this.gone || e.name !== 'NotAllowedError') return
        el.muted = true
        this.s.silenced()
        void el.play().catch(() => { this.broken = true })
      })
    } else if (!on && this.on) {
      this.on = false
      this.tail = 0.9
      void this.sound?.to(0, 350)
    }
    if (!on && this.tail > 0) { this.tail -= dt; if (this.tail <= 0 || el.currentTime > it.b! - 0.1) { this.tail = 0; el.pause() } }
  }
  /** Stopped by hand: at once for the eye, a moment later for the ear. */
  hold(on: boolean) {
    const { el, sound } = this
    this.held = on
    if (!el || !this.on) return
    if (on) void (sound ? sound.to(0, 120) : Promise.resolve()).then(() => { if (this.held) el.pause() })
    else { void el.play().catch(() => {}); if (!this.s.muted) void sound?.to(1, 250) }
  }
  private held = false
  /** Time passes. True when it's had its turn. */
  clock(dt: number) {
    const { el, it } = this
    if (el && !this.broken) {
      const t = el.currentTime - this.from
      // A film that hasn't started counts slowly, so a tape that won't play never stops the show.
      this.ran = el.readyState >= 3 && !el.paused ? Math.max(t, 0) : this.ran + dt * 0.5
      if (this.ran > this.long - 0.8 && this.sound && this.sound.target > 0) void this.sound.to(0, 700)
      return this.ran >= this.long || el.ended || el.currentTime > it.b! - 0.08
    }
    this.ran += dt
    return this.ran >= (this.broken ? HOLD : this.long)
  }
  /** From the top, for when someone comes back to it. */
  again() {
    this.ran = 0
    if (this.el && this.el.currentTime > this.from + 1) this.el.currentTime = this.from
  }
  /** Hands a film's newest frame to the graphics card. */
  feed(now: number) {
    const { gpu } = this.s, { el } = this
    if (el && this.fresh && el.readyState >= 2 && !el.seeking) { this.fresh = false; const first = !this.tex; this.tex = gpu.video(this.tex, el); if (first) this.since = now }
  }
  drop() {
    this.gone = true
    const { el, sound } = this, { gpu } = this.s
    if (this.job) gpu.tex.dec.cancel(this.job)
    this.stop?.()
    gpu.drop(this.tex)
    this.tex = null
    if (el) void (el.paused || !sound ? Promise.resolve() : sound.to(0, 250)).then(() => { el.pause(); el.removeAttribute('src'); el.load(); sound?.close() })
  }
}

export class Reel {
  private s: Space
  readonly albums: Album[]
  /** The album that's open, or in the middle, and the one it's on its way to. */
  k: number
  want: number
  /** Which of its pictures. */
  n: number
  paused = false
  /** Which album is in the middle, how far it's open, which picture, and how far out of the room everything has come. */
  private at: Spring
  private open = new Spring(0, 1.8)
  private p = new Spring(0, 1)
  private out = new Spring(0, 1.15)
  /** The dark between two pictures, for people who'd rather nothing moved. */
  private curtain = new Spring(1, 0.3)
  /** Where a picture was when what it's heading for changed, so it carries on from there. */
  private slip = new Spring(0, 0.5)
  private off: Place = { x: 0, y: 0, w: 1, h: 1, d: 0, ry: 0 }
  private drawn: Place | null = null
  /** Its album is there to go back into. On an open page there's only the page. */
  private bound = new Spring(1, 0.45)
  /** 1 with room left under the picture for what's in your hands. */
  private room = new Spring(0, 0.6)
  /** The page's own copy of a picture that came from it or is going back to it. */
  private page = -1
  /** The album that has a place on the ledge right now. */
  private home = -1
  /** A pause before an album opens, long enough to read its number. */
  private beat = 0
  private entry = 0
  leaving = false
  private shots = new Map<number, Shot>()
  private lent: { i: number; it: Lent } | null = null
  private from: 'ledge' | 'page'
  /** Something to tell the controls. */
  onChange: () => void = () => {}
  onDone: () => void = () => {}
  onCurrent: (i: number) => void = () => {}

  constructor(s: Space, albums: Album[], k: number, n: number, from: 'ledge' | 'page') {
    this.s = s
    this.albums = albums
    this.k = this.want = k
    this.n = n
    this.from = from
    this.at = new Spring(k, 0.9)
    this.p.set(n)
    for (const q of [this.at, this.open, this.p, this.out]) { q.soft = 0.05; q.near = 0.0006 }
    this.out.to = 1
    const i = albums[k].stops[n]
    if (from === 'ledge') { this.home = s.reduced ? -1 : k; this.beat = 0.2 }
    else { this.page = i; this.slow = false; this.bound.set(0); const it = s.lend(i); if (it) this.lent = { i, it } }
    this.shot(i)
    s.wake()
  }
  get item() { return this.albums[this.k].stops[this.n] }
  get film() { return this.s.items[this.item]?.k === 's' }
  get video() { return this.shots.get(this.item)?.el ?? null }
  /** How much of this album has played. */
  get progress() {
    const a = this.albums[this.k], h = this.shots.get(this.item)
    return this.want !== this.k ? 0 : (this.n + (h ? Math.min(1, h.ran / h.long) : 0)) / a.stops.length
  }
  /** Nothing of the room behind can be seen, so nobody has to draw it. */
  get covers() { return this.out.x > 0.985 && !this.leaving }
  /** An album's in the middle, not a picture. */
  get between() { return this.want !== this.k || this.open.x < 0.8 }
  /** How dark the room is. */
  get dark() { return clamp(this.out.x, 0, 1) }
  /** The one print and the one album that are out of their places. */
  cloak() { if (this.page >= 0) this.s.alpha[this.page] = 0; if (this.home >= 0) this.s.alpha[this.front(this.home)] = 0 }
  away(band: number) { return this.home >= 0 && this.albums[this.home].band === band }

  // ---- what people do ----

  /** One picture on or back. Past the end of an album, it's the next album. */
  step(d: number, auto = false) {
    if (this.leaving) return
    if (this.want !== this.k) {
      // It's between two albums. Going back changes its mind, going on hurries it.
      if (d < 0 && this.want === this.k + 1 && this.entry === 0) { this.want = this.k; this.shots.get(this.item)?.again(); this.onChange() }
      this.beat = Math.min(this.beat, 0.15)
      return this.s.wake()
    }
    if (this.open.to < 1) { if (d > 0) { this.beat = 0; return this.s.wake() } }
    const m = this.n + d, a = this.albums[this.k]
    if (m < 0 && !this.k) return void (this.p.v = -2.2, this.s.wake())
    if (m < 0) return this.to(this.k - 1, false, true)
    if (m >= a.stops.length) return this.k + 1 < this.albums.length ? this.to(this.k + 1, auto) : this.leave()
    this.p.response = auto ? 1.05 : 0.6
    this.p.to = m
    this.n = m
    this.shot(a.stops[m]).again()
    this.current()
    this.onChange()
    this.s.wake()
  }
  /** To another album: this one shuts, and that one comes to the middle and opens. */
  to(k: number, auto = false, end = false) {
    if (this.leaving) return
    k = clamp(k, 0, this.albums.length - 1)
    if (k === this.want) {
      if (k === this.k && this.n) { this.p.response = 0.7; this.step(-this.n) } else if (k === this.k) this.shots.get(this.item)?.again()
      return
    }
    this.want = k
    // Back to the one that was only just shutting: its picture has its turn over again.
    if (k === this.k) this.shots.get(this.item)?.again()
    this.entry = end ? this.albums[k].stops.length - 1 : 0
    // Already on its way to one, it hurries.
    this.open.response = auto ? 1.6 : this.open.x > 0.9 ? 1.05 : 0.6
    this.at.response = auto ? 0.95 : 0.42 + 0.05 * Math.min(8, Math.abs(k - this.at.x))
    this.beat = auto ? 0.7 : 0.26
    this.slow = auto
    this.ajar()
    this.onChange()
    this.s.wake()
  }
  private slow = true
  pause(on = !this.paused) {
    if (this.leaving) return
    this.paused = on
    this.shots.get(this.item)?.hold(on)
    this.onChange()
    this.s.wake()
  }
  give(on: boolean) { this.room.to = on ? 1 : 0; this.s.wake() }
  mute(on: boolean) {
    for (const h of this.shots.values()) if (h.el) {
      if (on) void h.sound?.to(0, 120)
      // The ones that haven't had their turn were loaded silent too.
      else { h.el.muted = false; if (h.on && !this.paused) void h.sound?.to(1, 250) }
    }
  }
  /** Under a finger: the picture follows it, and goes on or back when it's let go. */
  drag(dx: number) {
    if (this.want !== this.k || this.open.to < 1 || this.s.reduced) return
    const last = this.albums[this.k].stops.length - 1, x = this.n - dx / (this.s.W * 1.04)
    this.p.soft = 0
    this.p.response = 0.04
    this.p.to = x < 0 && !this.k ? x * 0.3 : clamp(x, -0.4, last + 0.4)
    this.s.wake()
  }
  drop(dx: number, v: number) {
    this.p.soft = 0.03
    this.p.to = this.n
    this.p.response = 0.5
    if (Math.abs(v) > 0.35 ? Math.sign(v) === Math.sign(dx) : Math.abs(dx) > this.s.W * 0.22) this.step(-Math.sign(dx))
    this.p.response = 0.5
    this.s.wake()
  }
  /** Back to the room, at the album you were watching. */
  leave() {
    if (this.leaving) return
    this.leaving = true
    this.onChange()
    this.open.response = this.s.reduced ? 0.01 : 0.6
    this.shots.get(this.item)?.turn(false, 0)
    this.s.wake()
  }

  // ---- every frame ----

  private current() { this.onCurrent(this.item) }
  private shot(i: number) {
    let h = this.shots.get(i)
    if (!h) { this.shots.set(i, (h = new Shot(this.s, i, this.albums.some((a) => a.stops[0] === i), this.lent?.i === i ? this.lent.it : undefined))); if (this.lent?.i === i) this.lent = null }
    return h
  }
  /** The next few are ready before they're asked for. The rest are let go. */
  private stock() {
    const a = this.albums[this.k], keep = new Set<number>()
    const add = (i?: number) => { if (i !== undefined) keep.add(i) }
    for (const d of [0, 1, -1]) add(a.stops[this.n + d])
    if (this.s.items[a.stops[this.n + 2]]?.k === 'p') add(a.stops[this.n + 2])
    if (this.n > a.stops.length - 3) add(this.albums[this.k + 1]?.stops[0])
    if (this.want !== this.k) add(this.albums[this.want].stops[this.entry])
    for (const d of [Math.floor(this.p.x), Math.ceil(this.p.x)]) add(a.stops[d])
    // One new one a frame, the one on the screen first.
    for (const i of keep) if (!this.shots.has(i)) { this.shot(i); break }
    for (const [i, h] of this.shots) if (!keep.has(i)) { h.drop(); this.shots.delete(i) }
  }
  private turnTo(k: number) {
    this.k = k
    this.n = this.entry
    this.p.set(this.n)
    this.open.set(0)
    this.shot(this.item).again()
    this.current()
    this.onChange()
  }
  /** What it goes back into has changed, from the page to its album or the other way. It carries on from where it is. */
  private ajar() {
    if (this.page < 0) return
    const was = this.drawn
    this.page = -1
    this.bound.to = 1
    if (was && this.open.x < 0.995) this.carry(was)
  }
  private carry(was: Place) {
    const now = this.path(this.albums[this.k].stops[Math.round(this.p.x)], this.open.x)
    this.off = { x: was.x - now.x, y: was.y - now.y, w: was.w / now.w, h: was.h / now.h, d: was.d - now.d, ry: was.ry - now.ry }
    this.slip.set(1)
    this.slip.to = 0
  }
  /** Time passes. False when nothing is moving. */
  tick(dt: number): boolean {
    const { s, open, at, out, p } = this
    if (this.leaving) this.goHome()
    else if (this.want !== this.k) {
      open.to = 0
      if (open.x < 0.34) at.to = this.want
      if (open.x < SHUT) this.turnTo(this.want)
    } else {
      at.to = this.k
      if (open.to < 1 && Math.abs(at.x - this.k) < 0.05 && (out.x > 0.86 || this.page >= 0) && (this.beat -= dt) <= 0) { open.to = 1; open.response = this.slow ? 2 : 1.45 }
    }
    let moving: boolean
    if (s.reduced) moving = this.still(dt)
    else {
      const m = [at.step(dt), open.step(dt), p.step(dt), out.step(dt), this.slip.step(dt), this.bound.step(dt), this.room.step(dt)]
      moving = m.some(Boolean)
    }
    if (!this.leaving) this.stock()
    const up = !this.leaving && this.want === this.k && open.x > 0.9 && Math.abs(p.x - this.n) < 0.12
    // One that was already running, on the page it came from or held by hand, stays as it is.
    const kept = !this.leaving && this.want === this.k && (this.paused || this.page === this.item)
    for (const [i, h] of this.shots) h.turn(i === this.item && ((up && !this.paused) || (kept && h.on)), dt)
    const h = this.shots.get(this.item)
    if (up && h && !this.paused) {
      moving = true
      if (open.x > 0.97 && Math.abs(p.x - this.n) < 0.04) {
        if (h.it.k === 'p' && !s.reduced) h.near = Math.min(0.09, h.near + dt * 0.0078)
        if (h.clock(dt)) this.step(1, true)
      }
    }
    return moving || this.beat > 0 || this.want !== this.k || this.leaving
  }
  /** Nothing travels: it goes dark for a moment, and there it is. */
  private still(dt: number) {
    const { at, open, p, out, curtain } = this, set = [at, open, p].some((q) => Math.abs(q.x - q.to) > 1e-4)
    out.response = 0.4
    out.step(dt)
    curtain.to = set ? 0 : 1
    curtain.step(dt)
    if (set && curtain.x < 0.03) for (const q of [at, open, p]) q.set(q.to)
    this.bound.set(this.bound.to)
    this.room.set(this.room.to)
    this.slip.set(0)
    return set || curtain.x < 1 || out.x < 1
  }
  private goHome() {
    const { s, open, out } = this, a = this.albums[this.k]
    if (this.want !== this.k && open.x < SHUT) this.turnTo(this.want)
    this.want = this.k
    this.at.to = this.k
    if (this.back) { if (out.x < 0.004 && open.x < 0.004) this.onDone(); return }
    // Not all the way in yet: the room's still there, and so is this album's place in it.
    if (this.out.to === 1 && out.x < 0.985 && (this.from === 'page' ? this.page === this.item : this.home === this.k || s.reduced)) this.back = true
    else {
      if (out.x < 0.985) return
      if (this.from === 'ledge') { open.to = 0; if (open.x > 0.4) return; s.stand(a.band, 0); this.home = s.reduced ? -1 : this.k }
      else {
        const was = this.drawn, shut = open.x < SHUT
        s.stand(a.band, 1, this.item)
        if (!shut) this.page = this.item
        this.bound.to = 0
        if (was && !shut && open.x < 0.995) this.carry(was)
      }
      this.back = true
    }
    open.to = out.to = 0
    out.response = s.reduced ? 0.4 : 0.8
    out.near = 0.002
    open.near = 0.002
  }
  private back = false

  // ---- where things go ----

  private front(k: number) { return this.s.frontAt(this.albums[k].band)! }
  private box(k: number) { return this.s.layouts[0].boxes![this.albums[k].band] }
  /** An album in the middle of the room: how big, and where. */
  private stage(k: number, d: number) {
    const { W, H } = this.s, b = this.box(k), tall = (b.y + b.h - b.lid) / b.w, w0 = Math.min(W * (W < 700 ? 0.56 : 0.34), (H * (H < 500 ? 0.62 : 0.5)) / tall), far = Math.min(1, Math.abs(d)), w = w0 * lerp(1, 0.72, far), h = w * tall
    // The ones on either side draw back a little when this one opens.
    const wide = 1 + 0.3 * smooth(SHUT, 0.5, this.open.x), gap = Math.max(w0 * 1.22, Math.min(W * 0.31, w0 * 1.5))
    return { x: W / 2 + d * gap * wide - w / 2, top: H * 0.47 - h / 2, w, h, lit: lerp(1, 0.36, far) }
  }
  private standing(k: number): Standing & { yaw: number; turn: number; cx: number; f: number } {
    const { s } = this, box = this.box(k), g = this.stage(k, k - this.at.x), mine = k === this.k, o = mine ? this.open.x : 0
    let { x, top, w, h, lit } = g, rise = 0
    if (k === this.home) {
      const b = s.books[this.albums[k].band], e = clamp(this.out.x, 0, 1.2)
      if (b) { x = lerp(b.x, x, e); top = lerp(b.top, top, e); w = lerp(b.w, w, e); h = lerp(b.h, h, e); rise = lerp(b.rise, 0, e) }
    }
    const u = 0.93 * clamp((o - SHUT) / (0.52 - SHUT), 0, 1), turn = u > 0 ? smooth(0.03, 0.94, u) : 0, big = 1 + 0.28 * smooth(SHUT, 0.5, o) - 0.36 * smooth(0.58, 0.94, o)
    // Open, it's twice as wide, so the fold comes to the middle. Then the page does, its picture lifts straight off it, and the book sinks back behind.
    const cx0 = x + w / 2, cy = top + h / 2
    w *= big; h *= big; x = cx0 - w / 2 - (w * turn * (1 + smooth(0.56, 0.96, o))) / 2; top = cy - h / 2
    const f = w / box.w, far = Math.abs(k - this.at.x)
    // The others are only there while it's shut, and never as far out as the arrows.
    const gone = mine ? Math.max(smooth(0.82, 0.97, o), 1 - this.bound.x) : Math.max(smooth(1.06, 1.4, far), smooth(SHUT, 0.4, this.open.x), 1 - smooth(0.84, 1, this.out.x))
    return { box: { ...box, thick: (box.thick ?? 14) * f }, inside: s.layouts[1].boxes![this.albums[k].band], on: 1, still: true, foot: k === this.home ? 1 - smooth(0, 0.35, this.out.x) : 0, u, x, w, top, h, rise, gone, opening: mine && u > 0, lit, yaw: tilt(rise) * (1 - turn), turn, cx: x + w / 2 + w * turn, f }
  }
  /** The print in the window of a cover, wherever the cover is. Null once it's facing away. */
  private pane(k: number, b = this.standing(k)): Place | null {
    const { s } = this, i = this.front(k) * 4, r = s.layouts[0].rect, box = this.box(k), z = s.layouts[0].pose![i] * b.f + 0.4
    const X = (r[i] - (box.x + box.w / 2)) * b.f, y = b.top + (r[i + 1] - box.lid) * b.f - RAISE * b.rise, ca = Math.cos(b.yaw), sa = Math.sin(b.yaw)
    const w = r[i + 2] * b.f, h = r[i + 3] * b.f
    const q = b.turn * Math.PI, away = X + b.w / 2, half = ((b.box.thick ?? 14) * (1 - smooth(0.4, 0.95, b.u))) / 2, lean = z - (b.box.thick ?? 14) / 2
    const lx = -b.w / 2 + Math.cos(q) * away - Math.sin(q) * lean, ld = half + Math.sin(q) * away + Math.cos(q) * lean, ry = b.yaw - q
    if (ry < -1.4) return null
    return { x: b.cx + lx * ca + ld * sa, y, w, h, d: lift(b.rise) * (1 - b.u) + ld * ca - lx * sa, ry }
  }
  /** The right-hand page, where a picture lies until the cover is out of its way. */
  private leaf(i: number, b: ReturnType<Reel['standing']>): Place {
    const it = this.s.items[i], a = it.w / it.h, w = Math.min(b.w * 0.78, b.h * 0.7 * a)
    return { x: b.cx, y: b.top + b.h / 2, w, h: w / a, d: 1, ry: b.yaw }
  }
  /** As large as the screen allows. */
  private whole(i: number): Place {
    const { W, H, items } = this.s, a = items[i].w / items[i].h, small = W < 700 || H < 500, pad = small ? 0 : 22, under = lerp(pad, H < 500 ? 78 : W < 700 ? 176 : 126, this.room.x), h = Math.min(H - pad - under, (W - pad * 2) / a)
    // No higher than it has to go.
    return { x: W / 2, y: Math.min(H / 2, H - under - h / 2), w: h * a, h, d: 0, ry: 0 }
  }
  /** Where a picture is, between the album or page it comes from and the whole screen. */
  private path(i: number, o: number): Place & { e: number } {
    const full = this.whole(i)
    if (this.page === i) {
      const { cur } = this.s, n = i * 4, e = smooth(0, 1, o)
      return { ...between({ x: cur[n], y: cur[n + 1], w: Math.max(8, cur[n + 2]), h: Math.max(8, cur[n + 3]), d: 0, ry: 0 }, full, e), e }
    }
    const b = this.standing(this.k), e = smooth(0.56, 1, o), at = between(this.leaf(i, b), full, e)
    // It comes up toward you before it settles.
    at.d += Math.sin(Math.PI * e) * 90
    return { ...at, e }
  }

  // ---- drawing ----

  draw(now: number) {
    const { s, at, open, out } = this, { gpu } = s
    const eye = gpu.eye, still = clamp(1 - out.x, 0, 1)
    gpu.eye = [s.eye[0] * still, s.eye[1] * still]
    this.shade(clamp(out.x, 0, 1) >= 0.985 ? 1 : smooth(0, 1, out.x))
    const mid = Math.round(at.x), row: number[] = []
    if (open.x < 0.92 && this.bound.x > 0.01) for (let k = mid - 3; k <= mid + 3; k++) {
      if (!this.albums[k] || (this.leaving && this.back && k !== this.k)) continue
      if (k !== this.k && this.from === 'page' && this.bound.to < 1) continue
      row.push(k)
    }
    const stands = row.map((k) => this.standing(k)).map((b, n) => ({ ...b, k: row[n] })).filter((b) => b.gone < 0.99 && b.x < s.W + 80 && b.x + b.w * 2 > -80)
    if (stands.length) {
      s.shelf.prepare(stands, [s.W, s.H], gpu.eye, 0, 1)
      s.shelf.draw()
      for (const b of stands.sort((p, q) => Number(p.k === this.k) - Number(q.k === this.k))) {
        const i = this.front(b.k), w = this.pane(b.k, b)
        if (w) this.print(i, w, 0, now, { light: b.lit! * (0.86 + 0.14 * Math.cos(w.ry)), alpha: 1 - b.gone })
      }
    }
    this.drawn = null
    const a = this.albums[this.k], x = this.p.x
    for (const j of [Math.floor(x), Math.ceil(x)].filter((v, n, l) => l.indexOf(v) === n)) {
      const i = a.stops[j]
      if (i === undefined) continue
      const { e, ...r } = this.path(i, open.x), d = j - x, main = j === Math.round(x)
      if (!main && open.x < 0.6) continue
      const inside = this.page !== i
      let cut = 0, lies = 0
      if (inside && open.x < 0.9) {
        // It's under the cover until the cover has swung past it.
        const b = this.standing(this.k), q = b.turn * Math.PI, ca = Math.cos(b.yaw), sa = Math.sin(b.yaw)
        const seen = (x: number, d: number) => s.W / 2 + (b.cx + x * ca + d * sa - s.W / 2) / (1 - (d * ca - x * sa) / EYE)
        lies = 0.5 * smooth(0.6, 0.95, b.turn)
        cut = clamp((seen(-b.w / 2 + Math.cos(q) * b.w, Math.sin(q) * b.w + (b.box.thick ?? 0) / 2) - (r.x - r.w / 2)) / r.w, 0, 1)
      }
      if (cut >= 1) continue
      if (main && this.slip.x > 0.001) { const f = this.slip.x, o = this.off; r.x += o.x * f; r.y += o.y * f; r.w *= Math.pow(o.w, f); r.h *= Math.pow(o.h, f); r.d += o.d * f; r.ry += o.ry * f }
      r.x += d * s.W * 1.04
      const h = this.shots.get(i), it = s.items[i], z = (h?.near ?? 0) * e
      if (z > 0) { r.x -= ((it.fx ?? 0.5) - 0.5) * r.w * z; r.y -= ((it.fy ?? 0.5) - 0.5) * r.h * z; r.w *= 1 + z; r.h *= 1 + z }
      if (main) this.drawn = { ...r }
      // Behind another picture on its page, it goes in under it.
      const under = this.page === i && s.layouts[1].alpha[i] < 0.5 && s.z.to < 3 ? smooth(0, 0.3, e) : 1
      this.print(i, r, this.page === i ? 0 : e, now, { light: 1 - 0.5 * Math.min(1, Math.abs(d)), alpha: under, cut, paper: this.page === i ? 1 - e : 0, big: true, lies })
    }
    gpu.eye = eye
    if (this.curtain.x < 0.999) this.shade(1 - this.curtain.x)
    this.gather(now)
  }
  private shade(a: number) { this.s.shelf.dim(DARK, a) }
  /** What's needed next, in the order it's needed. */
  get needs() {
    const { at, k, n } = this, stops = this.albums[k].stops, near = [k, this.want, k + 1, k - 1, Math.round(at.x), Math.round(at.x) + 1].filter((j) => this.albums[j]).map((j) => this.front(j))
    return [...new Set([stops[n], ...near, stops[n + 1], stops[n + 2], stops[n - 1], this.albums[k + 1]?.stops[0]].filter((i) => i !== undefined))]
  }
  private gather(now: number) {
    const { s, open, at, p } = this, { tex } = s.gpu, want = this.needs
    // While the room shows too, it asks for both of them (space.ts). Asking twice would have each call off the other's.
    const a = this.covers && tex.mid.want(want.concat(this.albums.map((_, j) => this.front(j))), now), b = this.covers && tex.large.want(want, now)
    const calm = Math.abs(open.x - open.to) < 0.01 && Math.abs(p.x - p.to) < 0.01 && Math.abs(at.x - at.to) < 0.01 && this.out.x > 0.98
    for (const h of this.shots.values()) h.feed(now)
    let more = this.covers && s.gpu.fill()
    // The stamps of every cover that could be next are cut while nothing moves.
    if (calm && !more) more = s.shelf.ahead([this.k, this.k + 1, this.k - 1].filter((j) => this.albums[j]).map((j) => this.standing(j)))
    if (a || b || more) s.wake()
  }
  /** One picture: the best copy that has come, over the ones before it. `e` is how far it is from its window to all of itself. */
  private print(i: number, r: Place, e: number, now: number, o: { light: number; alpha: number; cut?: number; paper?: number; big?: boolean; /** Its shadow on the page. */ lies?: number }) {
    const { s } = this, { gpu } = s, it = s.items[i], { mid, large } = gpu.tex, h = o.big ? this.shots.get(i) : undefined
    const crop = o.big ? undefined : s.cropOf(i)
    const first = gpu.count
    if (o.paper! > 0.01) {
      const g = Math.sqrt(r.w * r.h), [a, b, c, d] = rim(it).map((q) => q * g)
      gpu.mat(r.x + (c - a) / 2, r.y + (d - b) / 2, r.w + a + c, r.h + b + d, [(a - c) / 2, (b - d) / 2, r.w, r.h], g, o.paper! * o.alpha, 1)
      gpu.mats(first, gpu.count)
    }
    const push = (trim: readonly number[], solo: boolean) => {
      // The part of the picture that shows: what its window leaves, less torn tape, less whatever's covering it.
      const c = (crop ?? [0, 0, 0, 0]).map((v, q) => lerp(v, 0, e)), [l, t, R, B] = c.map((v, q) => Math.max(v, crop && e < 1 ? v : 0))
      const sw = 1 - l - R, sh = 1 - t - B, ra = r.w / r.h, ia = (it.w * sw) / (it.h * sh), vw = ra > ia ? 1 : ra / ia, vh = ra > ia ? ia / ra : 1
      const fx = crop ? lerp(0.5, it.fx ?? 0.5, e) : it.fx ?? 0.5, fy = crop ? lerp(0.5, it.fy ?? 0.42, e) : it.fy ?? 0.42
      const px = clamp(fx - vw / 2, 0, 1 - vw), py = clamp(fy - vh / 2, 0, 1 - vh)
      let x0 = l + px * sw, y0 = t + py * sh, x1 = x0 + vw * sw, y1 = y0 + vh * sh, x = r.x, w = r.w
      const cut = o.cut ?? 0
      if (cut > 0) { x0 = lerp(x0, x1, cut); x += (w * cut) / 2; w *= 1 - cut }
      const [tl, tt, tr, tb] = trim, tw = 1 - tl - tr, th = 1 - tt - tb, n = gpu.push(i, x, r.y, w, r.h, o.alpha), d = gpu.data
      d[n + 16] = 0; d[n + 17] = o.light
      d[n + 19] = solo ? 1 : 0
      d[n + 20] = tl + x0 * tw; d[n + 21] = tt + y0 * th; d[n + 22] = 1 - (tl + x1 * tw); d[n + 23] = 1 - (tt + y1 * th)
      d[n + 24] = r.d; d[n + 26] = r.ry
      d[n + 30] = o.big && this.page === i ? 0 : Math.max(0.9, 0.028 * Math.sqrt(r.w * r.h)) * (1 - smooth(0.1, 0.8, e))
      if (o.lies) d[n + 31] = o.lies * (1 - smooth(0.2, 0.8, e))
      return n
    }
    const torn = it.comb ? TORN : [0, 0, 0, 0]
    // With the whole of it already there, the smaller copies underneath would only be drawn to be covered.
    const [full, light] = h?.tex ? lamp(now - h.since, h.cut, 0.28) : [0, 1]
    if (full < 1 || e < 0.9) {
      const a = gpu.count, n = push(torn, false), d = gpu.data
      const m = mid.slotOf[i], l = large.slotOf[i]
      if (m >= 0) { d[n + 8] = m; d[n + 9] = clamp((now - mid.since[i]) / 0.18, 0, 1) }
      if (l >= 0) { d[n + 10] = l; d[n + 11] = clamp((now - large.since[i]) / 0.18, 0, 1) }
      gpu.tiles(a, a + 1)
    }
    if (h?.tex) {
      const tape = !!h.el, [l, t, R, B] = tape ? it.trim ?? [0, 0, 0, 0] : [0, 0, 0, 0], a = gpu.count
      push(tape ? [l + torn[0] * (1 - l - R), t + torn[1] * (1 - t - B), R + torn[2] * (1 - l - R), B + torn[3] * (1 - t - B)] : torn, true)
      gpu.data[a * 32 + 17] *= light
      gpu.one(a, h.tex, full, null, 0, tape && it.comb ? h.tex.h : 0)
      if (full < 1 || light < 1) s.wake()
    }
  }
  end() { for (const h of this.shots.values()) h.drop(); this.shots.clear(); }
}
