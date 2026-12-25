/** Critically damped or bouncy spring, solved exactly, so it's stable at any frame rate and can be redirected mid-flight. */
export class Spring {
  x: number
  v = 0
  to: number
  response: number
  damping: number
  /** Seconds a new goal takes to be felt in full. A little of this and nothing ever starts or turns with a kick. */
  soft = 0
  /** Close enough to its goal to stop, and slow enough. */
  near = 1e-5
  protected aim: number
  constructor(x: number, response = 0.4, damping = 1) {
    this.x = this.to = this.aim = x
    this.response = response
    this.damping = damping
  }
  set(x: number) {
    this.x = this.to = this.aim = x
    this.v = 0
  }
  protected lead(dt: number, near: number) {
    this.aim = this.soft > 0 && Math.abs(this.to - this.aim) > near ? this.aim + (this.to - this.aim) * (1 - Math.exp(-dt / this.soft)) : this.to
    return this.aim
  }
  step(dt: number): boolean {
    const to = this.lead(dt, Math.max(1e-3, this.near))
    const d = this.x - to
    if (to === this.to && Math.abs(d) < this.near && Math.abs(this.v) < this.near * 10) {
      this.x = this.to
      this.v = 0
      return false
    }
    const w = (2 * Math.PI) / this.response
    const z = this.damping
    if (z >= 1) {
      const c = this.v + w * d
      const e = Math.exp(-w * dt)
      this.x = to + (d + c * dt) * e
      this.v = (this.v - w * c * dt) * e
    } else {
      const wd = w * Math.sqrt(1 - z * z)
      const e = Math.exp(-z * w * dt)
      const c = (this.v + z * w * d) / wd
      const cos = Math.cos(wd * dt)
      const sin = Math.sin(wd * dt)
      this.x = to + e * (d * cos + c * sin)
      this.v = e * (this.v * cos - ((z * w * this.v + w * w * d) / wd) * sin)
    }
    return true
  }
}

/**
 * Closeness, moved so that every moment of a zoom magnifies by the same amount.
 * The levels are very unequal steps (the first one makes a picture twenty times bigger, the last one barely a third),
 * so a spring on the level itself is a lurch and then a crawl. This one runs on the logarithm of how big the picture is.
 */
export class Zoom extends Spring {
  /** The followed picture's size at each whole level, as a logarithm. */
  sizes: number[] = [0, 1, 2, 3, 4]
  beyond = 1
  /** Its size anywhere between two levels, when that's known exactly. */
  private exact: ((k: number, u: number) => number) | null = null
  private even: boolean[] = []
  follow(widths: number[], beyond: number, exact?: (k: number, u: number) => number) {
    const s: number[] = [], even: boolean[] = []
    widths.forEach((w, k) => {
      const l = Math.log(Math.max(1, w))
      s.push(Math.max(l, k ? s[k - 1] + 0.12 : -Infinity))
      if (!k || !exact) return
      // Only where it grows all the way, so there's one closeness for every size.
      let ok = s[k] === l && s[k - 1] === Math.log(Math.max(1, widths[k - 1]))
      for (let n = 1, was = s[k - 1]; ok && n <= 12; n++) { const v = Math.log(Math.max(1, exact(k - 1, n / 12))); ok = v > was; was = v }
      even[k - 1] = ok
    })
    this.sizes = s
    this.beyond = beyond
    this.exact = exact ?? null
    this.even = even
  }
  private slope(z: number) {
    const { sizes } = this, k = Math.floor(z)
    if (k >= 0 && k < sizes.length - 1 && this.even[k]) { const a = Math.max(k, z - 1e-3), b = Math.min(k + 1, z + 1e-3); return Math.max(0.05, (this.size(b === k + 1 ? k + 1 - 1e-9 : b) - this.size(a)) / (b - a)) }
    return k < 0 ? sizes[1] - sizes[0] : k >= sizes.length - 1 ? this.beyond : sizes[k + 1] - sizes[k]
  }
  size(z: number) {
    const { sizes } = this, k = clamp(Math.floor(z), 0, sizes.length - 1)
    if (z >= 0 && this.even[k]) return Math.log(Math.max(1, this.exact!(k, z - k)))
    return sizes[k] + (z - k) * (z < 0 ? sizes[1] - sizes[0] : k >= sizes.length - 1 ? this.beyond : sizes[k + 1] - sizes[k])
  }
  private level(s: number) {
    const { sizes } = this
    let k = 0
    while (k < sizes.length - 1 && s >= sizes[k + 1]) k++
    if (s >= sizes[0] && this.even[k]) {
      let a = 0, b = 1
      for (let n = 0; n < 26; n++) { const m = (a + b) / 2; if (Math.log(Math.max(1, this.exact!(k, m))) < s) a = m; else b = m }
      return k + (a + b) / 2
    }
    return k + (s - sizes[k]) / (s < sizes[0] ? sizes[1] - sizes[0] : k >= sizes.length - 1 ? this.beyond : sizes[k + 1] - sizes[k])
  }
  step(dt: number): boolean {
    if (this.x === this.to && this.aim === this.to && this.v === 0) return false
    const goal = this.lead(dt, 2e-4)
    const run = new Spring(0, this.response, this.damping)
    run.x = this.size(this.x)
    run.v = this.v * this.slope(this.x)
    run.to = this.size(goal)
    run.step(dt)
    // Under a third of a pixel on a full picture: there's nothing left to see.
    if (goal === this.to && Math.abs(run.x - run.to) < 3e-4 && Math.abs(run.v) < 6e-3) {
      this.x = goal
      this.v = 0
      return false
    }
    this.x = this.level(run.x)
    this.v = run.v / this.slope(this.x)
    return true
  }
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Where `v` falls when the edges in `from` are drawn at `to`. */
export function bend(v: number, from: number[], to: number[]): number {
  if (!from.length || v <= from[0]) return v
  let k = 1
  while (k < from.length - 1 && v > from[k]) k++
  return v > from[k] ? v : to[k - 1] + ((v - from[k - 1]) / Math.max(1e-6, from[k] - from[k - 1])) * (to[k] - to[k - 1])
}
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Past an edge, follow less and less. */
export const rubber = (over: number, size: number, c = 0.55) => (over * size * c) / (size + c * Math.abs(over))
/** The tab a press is meant for: the nearest one. The one you're already at gives a little of its room to its neighbors. */
export function meant(x: number, spans: number[], lit: number): number {
  let best = 0, near = Infinity
  for (let n = 0; n * 2 < spans.length; n++) {
    const give = n === lit ? Math.min(10, (spans[n * 2 + 1] - spans[n * 2]) / 4) : 0, off = Math.max(0, spans[n * 2] + give - x, x - spans[n * 2 + 1] + give)
    if (off < near) { near = off; best = n }
  }
  return best
}
