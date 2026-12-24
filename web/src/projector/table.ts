import { Spring } from '../core/spring.ts'
import type { Block, Life } from './model.ts'

/** One long light table: every year a panel, every moment a set on it. Leaning back is only ever a camera move. */
export interface Box { x: number; y: number; w: number; h: number }
export interface View { x: number; y: number; w: number; h: number }

export class Table {
  /** x, y, w, h for each slot, in units of about one picture's height. */
  readonly at: Float32Array
  readonly sets: Box[] = []
  readonly years: Box[] = []
  private life: Life
  constructor(life: Life, ratio: number) {
    this.life = life
    this.at = new Float32Array(life.n * 4)
    let x = 0
    for (const y of life.years) {
      const sets = life.blocks.filter((b) => b.a >= y.a && b.b <= y.b)
      const box = this.fill(sets, x, ratio)
      this.years.push(box)
      x += box.w * 1.12 + 2
    }
  }
  private fill(sets: Block[], x0: number, ratio: number): Box {
    const { aspect } = this.life
    const area = sets.map((b) => {
      let a = 0
      for (let s = b.a; s < b.b; s++) a += Math.min(aspect[s], 2)
      return a * 1.12 + 0.9
    })
    const total = area.reduce((a, b) => a + b, 0)
    const W = Math.sqrt(total * ratio)
    // Rows of sets, each row as tall as it needs to be for its sets to come out near 3:2.
    let y = 0
    for (let i = 0; i < sets.length;) {
      let best = Infinity, end = i + 1, sum = 0
      for (let j = i; j < sets.length; j++) {
        sum += area[j]
        const h = sum / W
        let bad = 0
        for (let k = i; k <= j; k++) {
          const r = area[k] / h / h / 1.5
          bad += (r > 1 ? r : 1 / r) * area[k]
        }
        bad /= sum
        if (bad <= best) { best = bad; end = j + 1 } else if (bad > best * 1.6) break
      }
      let rowArea = 0
      for (let k = i; k < end; k++) rowArea += area[k]
      const h = rowArea / W
      let x = x0
      for (let k = i; k < end; k++) {
        const w = area[k] / h
        this.sets[this.life.blocks.indexOf(sets[k])] = this.arrange(sets[k], x, y, w, h)
        x += w
      }
      y += h
      i = end
    }
    return { x: x0, y: 0, w: W, h: y }
  }
  /** Lays one set out in even rows that fill its place. */
  private arrange(b: Block, X: number, Y: number, W: number, H: number): Box {
    const { aspect } = this.life
    const g = 0.09, pad = Math.min(0.24, W * 0.09, H * 0.09)
    const w = W - pad * 2, h = H - pad * 2
    let sum = 0
    for (let s = b.a; s < b.b; s++) sum += aspect[s]
    let pick: { rows: [number, number][]; scale: number; hs: number[]; tw: number; th: number } | null = null
    const guess = Math.max(1, Math.round(Math.sqrt((sum * h) / w)))
    for (let n = Math.max(1, Math.min(b.b - b.a, guess) - 1); n <= Math.min(b.b - b.a, guess + 2); n++) {
      const rows: [number, number][] = []
      let s = b.a, used = 0
      for (let r = 0; r < n; r++) {
        const goal = (sum * (r + 1)) / n
        const a = s
        while (s < b.b && (s === a || used + aspect[s] / 2 <= goal) && b.b - s > n - r - 1) used += aspect[s++]
        if (r === n - 1) while (s < b.b) used += aspect[s++]
        rows.push([a, s])
      }
      const hs = rows.map(([a, z]) => {
        let t = 0
        for (let k = a; k < z; k++) t += aspect[k]
        return (w - g * (z - a - 1)) / t
      })
      const mid = [...hs].sort((p, q) => p - q)[hs.length >> 1]
      for (let r = 0; r < hs.length; r++) hs[r] = Math.min(hs[r], mid * 1.35)
      const th = hs.reduce((p, q) => p + q, 0) + g * (n - 1)
      const scale = Math.min(1, h / th)
      const cover = hs.reduce((t, x, r) => {
        let q = 0
        for (let k = rows[r][0]; k < rows[r][1]; k++) q += aspect[k]
        return t + q * x * x
      }, 0) * scale * scale
      if (!pick || cover > pick.scale) pick = { rows, scale: cover, hs: hs.map((x) => x * scale), tw: w * scale, th: th * scale }
    }
    const p = pick!
    let y = Y + (H - (p.hs.reduce((a, x) => a + x, 0) + g * (p.rows.length - 1))) / 2
    let x0 = Infinity, x1 = -Infinity
    const y0 = y
    p.rows.forEach(([a, z], r) => {
      const rh = p.hs[r]
      let rw = g * (z - a - 1)
      for (let k = a; k < z; k++) rw += aspect[k] * rh
      let x = X + (W - rw) / 2
      x0 = Math.min(x0, x)
      for (let k = a; k < z; k++) {
        this.at.set([x, y, aspect[k] * rh, rh], k * 4)
        x += aspect[k] * rh + g
      }
      x1 = Math.max(x1, x - g)
      y += rh + g
    })
    return { x: x0, y: y0, w: x1 - x0, h: y - g - y0 }
  }
  box(slot: number): Box {
    const i = slot * 4
    return { x: this.at[i], y: this.at[i + 1], w: this.at[i + 2], h: this.at[i + 3] }
  }
}

/** Where the camera is: the middle of what it sees, and how many table units one screen pixel covers. */
export class Camera {
  private one = [new Spring(0, 0.32), new Spring(0, 0.32), new Spring(0, 0.32)]
  private set = [new Spring(0, 0.5), new Spring(0, 0.5), new Spring(0, 0.5)]
  private year = [new Spring(0, 0.6), new Spring(0, 0.6), new Spring(0, 0.6)]
  x = 0
  y = 0
  unit = 1
  /** log2 of how much smaller things get between levels, so a pinch can track the fingers. */
  reach: [number, number] = [2.5, 2.5]
  aimAt(table: Table, life: Life, slot: number, gateW: number, view: View, snap: boolean) {
    if (life.at[slot] < 0) slot = Math.max(0, slot - 1)
    const b = table.box(slot)
    const s = table.sets[life.blockOf[slot]], y = table.years[life.yearAt[slot]]
    const u0 = b.w / gateW
    const fit = (q: Box, m: number) => Math.max(q.w / (view.w * m), q.h / (view.h * m))
    const u2 = fit(y, 0.94)
    const u1 = Math.min(u2, Math.max(fit(s, 0.86), b.h / (view.h * 0.6), b.w / (view.w * 0.6)))
    // Sets bigger than the picture's own set still keep the current picture near.
    const go = (q: Spring[], x: number, yy: number, u: number) => [x, yy, Math.log2(u)].forEach((v, i) => (snap ? q[i].set(v) : (q[i].to = v)))
    go(this.one, b.x + b.w / 2, b.y + b.h / 2, u0)
    go(this.set, s.x + s.w / 2, s.y + s.h / 2, u1)
    go(this.year, y.x + y.w / 2, y.y + y.h / 2, u2)
    this.reach = [Math.log2(u1 / u0), Math.max(0.4, Math.log2(u2 / u1))]
  }
  tick(dt: number, z: number) {
    for (const q of [this.one, this.set, this.year]) for (const s of q) s.step(dt)
    const t = Math.max(0, Math.min(2, -z))
    const [a, b] = t < 1 ? [this.one, this.set] : [this.set, this.year]
    const f = t < 1 ? t : t - 1
    const l = a[2].x + (b[2].x - a[2].x) * f
    this.unit = Math.pow(2, l)
    // Move so the zoom holds one point still, instead of sliding and scaling separately.
    const ua = Math.pow(2, a[2].x), ub = Math.pow(2, b[2].x)
    const k = Math.abs(ub - ua) < 1e-9 ? f : (this.unit - ua) / (ub - ua)
    this.x = a[0].x + (b[0].x - a[0].x) * k
    this.y = a[1].x + (b[1].x - a[1].x) * k
  }
}
