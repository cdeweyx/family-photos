import { clamp } from '../core/spring.ts'
import type { Life } from './model.ts'

export const REST = 24
export const SWELL = 78

/** The whole life across the bottom. It's a stretchy map from pixels to pictures, and it swells where you point. */
export class Strip {
  /** Resting left edge of each slot, 0 to 1. */
  readonly base: Float32Array
  /** Edge positions in px for this frame. */
  readonly edge: Float32Array
  x0 = 32
  x1 = 1408
  /** How far the swell spreads, in px. */
  reach = 135
  cols = new Float32Array(0)
  private life: Life
  constructor(life: Life) {
    this.life = life
    // Busy years get more room, but not all of it: 2008 shouldn't squeeze out a childhood.
    const w = new Float32Array(life.n)
    let sum = 0
    for (let s = 0; s < life.n; s++) {
      const y = life.years[life.yearAt[s]]
      w[s] = y ? Math.pow(y.b - y.a, -0.3) : 0
      sum += w[s]
    }
    for (let s = 0; s < life.n; s++) if (life.at[s] < 0) { w[s] = sum * 0.012 }
    sum = w.reduce((a, b) => a + b, 0)
    this.base = new Float32Array(life.n + 1)
    for (let s = 0; s < life.n; s++) this.base[s + 1] = this.base[s] + w[s] / sum
    this.edge = new Float32Array(life.n + 1)
  }
  /** Slot position (whole numbers are picture middles) at a resting x. */
  slotAt(x: number): number {
    const t = clamp((x - this.x0) / (this.x1 - this.x0), 0, 1)
    let a = 0, b = this.life.n
    while (b - a > 1) {
      const m = (a + b) >> 1
      if (this.base[m] <= t) a = m
      else b = m
    }
    return clamp(a + (t - this.base[a]) / (this.base[a + 1] - this.base[a]) - 0.5, 0, this.life.n - 1)
  }
  restX(p: number): number {
    const e = clamp(p + 0.5, 0, this.life.n), i = Math.min(this.life.n - 1, Math.floor(e))
    return this.x0 + (this.x1 - this.x0) * (this.base[i] + (this.base[i + 1] - this.base[i]) * (e - i))
  }
  /** Lays the strip out with slot position f held under pixel x, swollen by amount a (0 to 1). */
  layout(f: number, x: number, a: number) {
    const { life, edge, base } = this
    const n = life.n, W = this.x1 - this.x0
    const e = clamp(f + 0.5, 0, n - 1e-4), c = Math.floor(e), frac = e - c
    x = clamp(x, this.x0, this.x1)
    const rest = (s: number) => (base[s + 1] - base[s]) * W
    const h = (d: number) => REST + (SWELL - REST) * a * Math.exp(-((d / this.reach) ** 2))
    const width = (s: number, d: number) => {
      const g = Math.exp(-((d / this.reach) ** 2)) * a
      const r = rest(s)
      const asp = life.at[s] < 0 ? 0.5 : clamp(life.aspect[s], 0.6, 1.6)
      return r + Math.max(0, h(d) * asp + 3 - r) * g * g
    }
    const wc = width(c, Math.abs(0.5 - frac) * 60)
    const walk = (dir: 1 | -1) => {
      const own = dir > 0 ? wc * (1 - frac) : wc * frac
      const ws: number[] = [own]
      let d = own, s = c + dir, restLeft = 0
      while (s >= 0 && s < n) {
        const w = width(s, d + 8 * a)
        if (w - rest(s) < 0.02 * a + 0.004 || ws.length > 700) break
        ws.push(w)
        d += w
        s += dir
      }
      restLeft = (dir > 0 ? base[n] - base[clamp(s, 0, n)] : base[clamp(s + 1, 0, n)]) * W
      const room = dir > 0 ? this.x1 - x : x - this.x0
      // The part outside the swell gives up space evenly, down to half its width; past that the swell gives way too.
      const outer = Math.min(restLeft, Math.max(restLeft * 0.5, room - d))
      const k = d + outer > room ? Math.max(0, room - outer) / d : 1
      const outerNow = Math.max(0, room - d * k)
      let at = 0, q = c
      if (dir > 0) edge[c + 1] = x + own * k
      else edge[c] = x - own * k
      at = own * k
      for (let i = 1; i < ws.length; i++) {
        q += dir
        at += ws[i] * k
        if (dir > 0) edge[q + 1] = x + at
        else edge[q] = x - at
      }
      // Whatever's left over is laid out as it rests, squeezed.
      const span = restLeft || 1
      if (dir > 0) {
        const from = edge[q + 1], b0 = base[q + 1]
        for (let j = q + 2; j <= n; j++) edge[j] = from + ((base[j] - b0) * W * outerNow) / span
      } else {
        const from = edge[q], b0 = base[q]
        for (let j = q - 1; j >= 0; j--) edge[j] = from - ((b0 - base[j]) * W * outerNow) / span
      }
    }
    if (a < 0.002) {
      for (let j = 0; j <= n; j++) edge[j] = this.x0 + base[j] * W
      return
    }
    walk(1)
    walk(-1)
  }
  xOf(p: number): number {
    const e = clamp(p + 0.5, 0, this.life.n), i = Math.min(this.life.n - 1, Math.floor(e))
    return this.edge[i] + (this.edge[i + 1] - this.edge[i]) * (e - i)
  }
  height(x: number, at: number, a: number) {
    return REST + (SWELL - REST) * a * Math.exp(-(((x - at) / this.reach) ** 2))
  }
  /**
   * Cuts the strip into cells wide enough to be a picture. Where there's no room for every picture, the best of each
   * stretch stands in for its neighbors, so it's always made of pictures and opens into single ones where it swells.
   */
  private cut(at: number, a: number) {
    const { life, edge, cells } = this
    cells.length = 0
    const top = life.best.length - 1
    const go = (k: number, b: number) => {
      const from = b << k, to = Math.min(life.n, (b + 1) << k)
      if (from >= life.n) return
      const l = edge[from], r = edge[to], w = r - l
      const h = this.height((l + r) / 2, at, a)
      const splits = k > 0 && (w > h * 1.3 || this.gapIn(from, to) || life.year[from] !== life.year[to - 1])
      if (splits) { go(k - 1, b * 2); go(k - 1, b * 2 + 1); return }
      if (w > 0.2) cells.push({ l, r, slot: life.best[k][b], one: to - from === 1, from, to })
    }
    for (let b = 0; b < life.best[top].length; b++) go(top, b)
  }
  private gapIn(from: number, to: number) {
    for (const g of this.life.gaps.keys()) if (g >= from && g < to) return true
    return false
  }
  cells: { l: number; r: number; slot: number; one: boolean; from: number; to: number }[] = []
  /** Two rows of floats per device column: which picture, where in it, how tall, how lit; then its mid-size slot. */
  columns(dpr: number, at: number, a: number, p: number, midSlot: Int32Array, revealFrom: number, wide: number[]): Float32Array {
    const { life, cells } = this
    const W = Math.round((this.x1 - this.x0) * dpr)
    if (this.cols.length !== W * 8) this.cols = new Float32Array(W * 8)
    const c = this.cols
    wide.length = 0
    this.cut(at, a)
    let n = 0
    const cur = clamp(Math.round(p), 0, life.n - 1)
    for (let i = 0; i < W; i++) {
      const x = this.x0 + (i + 0.5) / dpr
      while (n < cells.length - 1 && cells[n].r <= x) n++
      const q = cells[n], s = q.slot, l = q.l, w = q.r - l, h = this.height(x, at, a)
      const idx = life.at[s]
      const o = i * 4, o2 = (W + i) * 4
      const gap = clamp((w - 3) / 4, 0, 1) * (0.5 + 0.8 * clamp((h - REST) / 40, 0, 1))
      const lit = gap > 0 ? clamp((Math.min(x - l, q.r - x) - gap) * dpr + 0.5, 0, 1) : 1
      const cw = Math.max(1, w - 2 * gap)
      const u = clamp((x - l - gap) / cw, 0, 1)
      const asp = life.aspect[s]
      // Narrow cells show a slice around what matters in the picture, wide ones all of it.
      const show = Math.min(1, cw / (h * asp))
      const fx = idx >= 0 && life.items[idx].fx ? life.items[idx].fx! : 0.5
      c[o] = idx
      c[o + 1] = clamp(fx - show / 2, 0, 1 - show) + u * show
      c[o + 2] = h
      c[o + 3] = lit * (idx < 0 ? 0 : 1) * clamp((x - revealFrom) / 60 + 0.5, 0, 1)
      const big = h * dpr > 72 && w > 16 && idx >= 0
      if (big && wide[wide.length - 1] !== idx) wide.push(idx)
      c[o2] = big ? midSlot[idx] : -1
      c[o2 + 1] = cur >= q.from && cur < q.to ? 1 : 0
      c[o2 + 2] = Math.min(1, (asp * h) / cw)
      c[o2 + 3] = h * dpr
    }
    return c
  }
}

/** Where on the strip the pointer is. Slow movement picks one picture at a time; fast movement crosses decades. */
export class Lens {
  f = 0
  x = 0
  private strip: Strip
  private drift = 0
  private last = 0
  constructor(strip: Strip) { this.strip = strip }
  enter(x: number, t: number, f = this.strip.slotAt(x)) {
    this.x = x
    this.last = t
    this.f = f
    this.drift = this.f - this.strip.slotAt(x)
  }
  move(x: number, t: number) {
    const dx = x - this.x, dt = Math.max(4, t - this.last)
    this.last = t
    this.x = x
    if (!dx) return
    const speed = (Math.abs(dx) / dt) * 1000
    const here = this.strip.slotAt(x), was = this.strip.slotAt(x - dx)
    const fast = clamp((speed - 160) / 700, 0, 1)
    const fine = dx / 13
    const coarse = here - was
    const go = Math.abs(fine) < Math.abs(coarse) ? fine + (coarse - fine) * fast : coarse
    this.drift += go - coarse
    this.drift *= Math.exp((-Math.abs(dx) * fast) / 90)
    // Near the ends of the strip the ends have to stay reachable.
    const edge = Math.min(x - this.strip.x0, this.strip.x1 - x)
    if (edge < 60) this.drift *= clamp(edge / 60, 0, 1)
    this.f = clamp(here + this.drift, 0, this.strip.slotAt(1e9))
  }
}
