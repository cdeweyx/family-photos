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
