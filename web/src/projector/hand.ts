import { Spring, clamp, rubber } from '../core/spring.ts'

/** Where we are in the life and how fast it's going by. One number, always live, always grabbable. */
export type Mode = 'rest' | 'hold' | 'coast' | 'drive'
const COAST = 0.42

export class Hand {
  p: number
  v = 0
  mode: Mode = 'rest'
  /** Where it will come to rest, known the moment you let go, so that picture can be fetched before you land. */
  target: number
  aim: number
  speed = 0
  private s: Spring
  private n: number
  private driver: ((dt: number) => number | null) | null = null
  constructor(n: number, at: number) {
    this.n = n
    this.p = this.target = this.aim = at
    this.s = new Spring(at, 0.4, 0.8)
  }
  get max() { return this.n - 1 }
  clampSlot(x: number) { return clamp(Math.round(x), 0, this.max) }

  /** The hand takes hold: from here it only goes where it's moved. */
  hold() {
    if (this.mode === 'hold') return
    this.driver = null
    this.mode = 'hold'
    this.aim = this.p
  }
  push(d: number) {
    this.hold()
    this.aim = clamp(this.aim + d, -40, this.max + 40)
  }
  moveTo(p: number) {
    this.hold()
    this.aim = clamp(p, 0, this.max)
  }
  /** Let go at a speed. It rolls on and drops into the nearest picture to where it would have stopped. */
  release(v = this.v) {
    this.driver = null
    let to = this.clampSlot(this.p + v * COAST)
    if (Math.abs(v) > 1.2 && to === Math.round(this.p)) to = this.clampSlot(v > 0 ? Math.floor(this.p) + 1 : Math.ceil(this.p) - 1)
    this.land(to, v)
  }
  land(to: number, v = this.v, response = 0.4, damping = 0.8) {
    this.driver = null
    this.target = this.clampSlot(to)
    this.v = v
    const far = Math.abs(this.target - this.p)
    if (far > 1.05 && Math.sign(v) === Math.sign(this.target - this.p) && Math.abs(v) > 3) {
      this.mode = 'coast'
      return
    }
    this.mode = 'rest'
    this.s.x = this.p
    this.s.v = v
    this.s.to = this.target
    this.s.response = response
    this.s.damping = damping
  }
  /** Fly to a far picture. Everything between runs past on the way. */
  go(to: number, response = 0.95) {
    const far = Math.abs(to - this.p)
    this.land(to, 0, far <= 1.5 ? 0.42 : response, far <= 1.5 ? 0.82 : 1)
  }
  /** One step per press. Presses in a hurry add up. */
  step(d: number) {
    const from = this.mode === 'rest' ? this.target : Math.round(this.p)
    this.land(from + d, this.v, 0.42, 0.82)
    this.mode = 'rest'
    this.s.to = this.target
  }
  /** Something else sets the speed: the arrow keys held down, the opening, a recording. */
  drive(f: (dt: number) => number | null) {
    this.driver = f
    this.mode = 'drive'
  }
  jump(to: number) {
    this.driver = null
    this.p = this.target = this.aim = this.clampSlot(to)
    this.v = 0
    this.speed = 0
    this.s.set(this.p)
    this.mode = 'rest'
  }
  tick(dt: number) {
    if (this.mode === 'hold') {
      const over = this.aim < 0 ? this.aim : this.aim > this.max ? this.aim - this.max : 0
      this.s.x = this.p
      this.s.v = this.v
      this.s.to = over ? this.aim - over + rubber(over, 0.7, 0.25) : this.aim
      this.s.response = 0.085
      this.s.damping = 1
      this.s.step(dt)
      this.p = this.s.x
      this.v = this.s.v
      this.target = this.clampSlot(this.p + this.v * COAST * 0.6)
    } else if (this.mode === 'coast') {
      const e = Math.exp(-dt / COAST)
      const left = this.target - this.p
      const want = left / COAST
      this.v += (want - this.v) * (1 - Math.exp(-dt / 0.03))
      this.p = this.target - left * e
      if (Math.abs(this.target - this.p) < 0.85) this.land(this.target, (this.target - this.p) / COAST, 0.46, 0.8)
    } else if (this.mode === 'drive' && this.driver) {
      const v = this.driver(dt)
      if (v === null) this.release(this.v)
      else {
        this.v = v
        this.p += v * dt
        this.target = this.clampSlot(this.p + v * 0.1)
        if (this.p <= 0 || this.p >= this.max) {
          this.p = clamp(this.p, 0, this.max)
          this.v = 0
        }
      }
    } else {
      this.s.step(dt)
      this.p = this.s.x
      this.v = this.s.v
    }
    const a = Math.abs(this.v)
    this.speed += (a - this.speed) * (1 - Math.exp(-dt / (a > this.speed ? 0.04 : 0.07)))
    if (this.speed < 0.01) this.speed = a
  }
  get still() { return this.mode === 'rest' && Math.abs(this.v) < 0.02 && Math.abs(this.p - this.target) < 0.004 }
}

/** Slow hands move one picture at a time. Fast hands move years. */
export const SLIDE = 120
export const gain = (pxPerSec: number) => (1 + Math.pow(Math.abs(pxPerSec) / 720, 1.6)) / SLIDE
