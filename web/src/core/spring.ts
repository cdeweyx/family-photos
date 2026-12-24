/** Critically damped or bouncy spring, solved exactly, so it's stable at any frame rate and can be redirected mid-flight. */
export class Spring {
  x: number
  v = 0
  to: number
  response: number
  damping: number
  constructor(x: number, response = 0.4, damping = 1) {
    this.x = this.to = x
    this.response = response
    this.damping = damping
  }
  set(x: number) {
    this.x = this.to = x
    this.v = 0
  }
  step(dt: number): boolean {
    const d = this.x - this.to
    if (Math.abs(d) < 1e-5 && Math.abs(this.v) < 1e-4) {
      this.x = this.to
      this.v = 0
      return false
    }
    const w = (2 * Math.PI) / this.response
    const z = this.damping
    if (z >= 1) {
      const c = this.v + w * d
      const e = Math.exp(-w * dt)
      this.x = this.to + (d + c * dt) * e
      this.v = (this.v - w * c * dt) * e
    } else {
      const wd = w * Math.sqrt(1 - z * z)
      const e = Math.exp(-z * w * dt)
      const c = (this.v + z * w * d) / wd
      const cos = Math.cos(wd * dt)
      const sin = Math.sin(wd * dt)
      this.x = this.to + e * (d * cos + c * sin)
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
  follow(widths: number[], beyond: number) {
    const s: number[] = []
    for (const w of widths) s.push(Math.max(Math.log(Math.max(1, w)), s.length ? s[s.length - 1] + 0.12 : -Infinity))
    this.sizes = s
    this.beyond = beyond
  }
  private slope(z: number) {
    const { sizes } = this, k = Math.floor(z)
    return k < 0 ? sizes[1] - sizes[0] : k >= sizes.length - 1 ? this.beyond : sizes[k + 1] - sizes[k]
  }
  size(z: number) {
    const { sizes } = this, k = clamp(Math.floor(z), 0, sizes.length - 1)
    return sizes[k] + (z - k) * this.slope(z)
  }
  private level(s: number) {
    const { sizes } = this
    let k = 0
    while (k < sizes.length - 1 && s >= sizes[k + 1]) k++
    return k + (s - sizes[k]) / (s < sizes[0] ? this.slope(0) : this.slope(k))
  }
  step(dt: number): boolean {
    if (this.x === this.to && this.v === 0) return false
    const goal = this.to
    const run = new Spring(0, this.response, this.damping)
    run.x = this.size(this.x)
    run.v = this.v * this.slope(this.x)
    run.to = this.size(goal)
    run.step(dt)
    // Under a third of a pixel on a full picture: there's nothing left to see.
    if (Math.abs(run.x - run.to) < 3e-4 && Math.abs(run.v) < 6e-3) {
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
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Apple's scroll projection: where a flick would come to rest. */
export const project = (v: number, rate = 0.998) => ((v / 1000) * rate) / (1 - rate)
/** Past an edge, follow less and less. */
export const rubber = (over: number, size: number, c = 0.55) => (over * size * c) / (size + c * Math.abs(over))
