import type { Textures } from '../core/textures.ts'
import { clamp, lerp, smooth } from '../core/spring.ts'
import type { DeepPictures } from './deep.ts'
import type { Films } from './films.ts'
import type { Life } from './model.ts'
import type { Copy, Layer } from './render.ts'
import { SLIDE } from './hand.ts'

export interface Area { x: number; y: number; w: number; h: number }
/** Pictures a second the eye can still catch. Faster than this, the best of each stretch stands in for it. */
const CATCH = 9
const FILM = 1.5
/** What a television would have shown of a tape: the ragged edges stay hidden. */
export const SAFE = [0.022, 0.012, 0.956, 0.95] as const

/** Turns "where we are in the life, and how fast" into what's in the gate this instant. */
export class Gate {
  /** Which way things travel: sideways with a drag, upward with a scroll. */
  ax = 1
  ay = 0
  level = 0
  film = 0
  /** log2 of how many pixels across each picture is showing. This is the focus ring. */
  readonly focus: Float32Array
  private shown = new Int32Array(0)
  private frame = 0
  private running = false
  private mean = 0.18
  private life: Life
  private tx: Textures
  private deep: DeepPictures
  private films: Films
  gentle = false
  constructor(life: Life, tx: Textures, deep: DeepPictures, films: Films) {
    this.life = life
    this.tx = tx
    this.deep = deep
    this.films = films
    this.focus = new Float32Array(life.items.length)
    this.shown = new Int32Array(life.items.length)
  }
  window(slot: number, area: Area, film = 0): [number, number] {
    const a = Math.exp(lerp(Math.log(this.life.aspect[slot]), Math.log(FILM), film))
    const w = Math.min(area.w, area.h * a)
    return [w / 2, w / a / 2]
  }
  best(idx: number): number {
    if (idx < 0) return 9
    const d = this.deep.get(idx)
    if (d) return Math.log2(Math.max(d.w, d.h))
    if (this.tx.large.slotOf[idx] >= 0) return 10.32
    if (this.tx.mid.slotOf[idx] >= 0) return 8.32
    return 6
  }
  /** The cheapest copy that's at least this sharp, or the sharpest there is. */
  copy(idx: number, want: number): Copy {
    const { tx, deep, films, life } = this
    if (idx < 0) return { src: -1, cell: [0, 0, 1, 1], layer: 0, lod: 0, w: 64, h: 64, tex: null }
    const it = life.items[idx]
    if (it.k === 's') {
      const r = films.get(idx)
      if (r) return { src: 4, cell: [0, 0, 1, 1], layer: 0, lod: 0, w: r.w, h: r.h, tex: r.tex, tape: true }
    }
    const own = deep.get(idx), l = tx.large.slotOf[idx], m = tx.mid.slotOf[idx]
    const mid = (): Copy => ({ src: 1, cell: [(m % 6) / 6, (Math.floor(m / 6) % 6) / 6, 1 / 6, 1 / 6], layer: Math.floor(m / 36), lod: clamp(8.32 - want, 0, 3), w: 320, h: 320, tex: null })
    const large = (): Copy => ({ src: 2, cell: [0, 0, 1, 1], layer: l, lod: clamp(10.32 - want, 0, 3), w: 1280, h: 1280, tex: null })
    if (want > 10.2 && own) return { src: 4, cell: [0, 0, 1, 1], layer: 0, lod: Math.max(0, Math.log2(Math.max(own.w, own.h)) - want), w: own.w, h: own.h, tex: own.tex }
    if (want <= 8.2 && m >= 0) return mid()
    if (l >= 0) return large()
    if (m >= 0) return mid()
    if (own) return { src: 4, cell: [0, 0, 1, 1], layer: 0, lod: clamp(Math.log2(Math.max(own.w, own.h)) - want, 0, 6), w: own.w, h: own.h, tex: own.tex }
    return { src: 0, cell: [(idx & 31) / 32, ((idx >> 5) & 31) / 32, 1 / 32, 1 / 32], layer: idx >> 10, lod: clamp(6 - want, 0, 3), w: 64, h: 64, tex: null }
  }
  /** Which pictures stand on either side of p, and how far between them we are. */
  pair(p: number): { a: number; b: number; u: number } {
    const row = this.life.best[Math.min(this.level, this.life.best.length - 1)]
    const q = p / 2 ** this.level
    const f = clamp(Math.floor(q), 0, row.length - 1)
    return { a: row[f], b: row[Math.min(row.length - 1, f + 1)], u: clamp(q - f, 0, 1) }
  }
  tick(p: number, v: number, speed: number, dt: number, area: Area): Layer[] {
    const { life } = this
    this.frame++
    // Either slides or film, never half of each: that's where the ghosts are.
    if (this.gentle || speed < 4.8) this.running = false
    else if (speed > 7.5) this.running = true
    const film = this.running ? 1 : 0
    this.film += (film - this.film) * (1 - Math.exp(-dt / 0.045))
    if (Math.abs(this.film - film) < 0.01) this.film = film
    const need = Math.log2(Math.max(1e-3, speed / (this.gentle ? 3 : CATCH)))
    if (need > this.level + 0.15) this.level = Math.min(life.best.length - 1, Math.ceil(need - 0.15))
    else if (need < this.level - 1.25) this.level = Math.max(0, Math.ceil(need))
    const F = this.film, B = 2 ** this.level
    const { a, b, u } = this.pair(p)
    const pull = (x: number) => smooth(0.3, 0.7, x)
    const e = pull(u)
    const du = (v * dt) / B
    const e0 = pull(clamp(u - du, 0, 1))
    const c = this.gentle ? smooth(0.25, 0.75, u) : smooth(0.27, 0.73, u)
    // Going slowly there's a beat of dark between slides, the way a carousel does it. In a hurry they overlap.
    const hurry = this.gentle ? 1 : smooth(3.2, 7.5, speed)
    const out = lerp(1 - smooth(0.2, 0.56, u), 1 - c, hurry), into = lerp(smooth(0.44, 0.8, u), c, hurry)
    const dip = this.gentle ? 0 : 4 * c * (1 - c) * (1 - F) * hurry
    const D = this.gentle ? 0 : SLIDE
    const layers: Layer[] = []
    const make = (slot: number, side: 0 | 1) => {
      const [hw, hh] = this.window(slot, area, F)
      const idx = life.at[slot]
      const travel = Math.abs(this.ax) * (2 * hw + 26) + Math.abs(this.ay) * (2 * hh + 26)
      const off = lerp((side - u) * D, (side - e) * travel, F)
      const bl = Math.min(travel, Math.abs(lerp(v * dt * D, (e - e0) * travel, F)) * 0.92)
      const w = lerp(side ? into : out, 1, F)
      if (w <= 0.001 || (F > 0.99 && Math.abs(off) >= travel - 20)) return
      // Focus: a slide arrives a touch soft and pulls sharp as it comes to rest.
      const best = this.best(idx)
      if (idx >= 0) {
        if (this.shown[idx] < this.frame - 1) this.focus[idx] = Math.min(best, this.gentle ? 12 : 7.5)
        this.shown[idx] = this.frame
        const moving = clamp(speed / 2.5, 0, 1)
        const cap = lerp(lerp(12.6, 9.6, moving), 8.32, F)
        const goal = Math.min(best, cap)
        const tau = goal > this.focus[idx] ? lerp(0.085, 0.2, moving * (1 - F)) : 0.1
        this.focus[idx] += (goal - this.focus[idx]) * (1 - Math.exp(-dt / tau))
      }
      const want = idx >= 0 ? this.focus[idx] + (this.focus[idx] > best - 0.12 ? 0.12 : 0) : 6
      const it = life.items[idx]
      const ai = life.aspect[slot], aw = hw / hh
      let crop: Layer['crop'] = [0, 0, 1, 1]
      if (Math.abs(ai / aw - 1) > 0.002) {
        if (aw > ai) { const s = ai / aw; crop = [0, clamp((it?.fy ?? 0.42) - s / 2, 0, 1 - s), 1, s] }
        else { const s = aw / ai; crop = [clamp((it?.fx ?? 0.5) - s / 2, 0, 1 - s), 0, s, 1] }
      }
      if (it?.k === 's') crop = [crop[0] + SAFE[0] * crop[2], crop[1] + SAFE[1] * crop[3], crop[2] * SAFE[2], crop[3] * SAFE[3]]
      const cx = area.x + area.w / 2, cy = area.y + area.h / 2
      // At speed, even out the brightness so years go by as a flow and not as a flicker.
      const even = lerp(1, clamp(Math.sqrt(Math.min(0.17, this.mean) / Math.max(0.01, life.lum[slot])), 0.42, 1.25), F * 0.9)
      layers.push({
        copy: this.copy(idx, want),
        win: [cx + off * this.ax * (1 - F), cy + off * this.ay * (1 - F), hw, hh],
        move: [off * this.ax * F, off * this.ay * F, bl * this.ax, bl * this.ay],
        crop, weight: w, gain: even * (1 - 0.3 * dip),
      })
      this.mean += (life.lum[slot] - this.mean) * (1 - Math.exp(-dt / 0.5)) * 0.5
    }
    make(a, 0)
    if (b !== a) make(b, 1)
    return layers
  }
}
