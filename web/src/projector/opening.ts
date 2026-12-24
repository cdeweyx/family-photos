import { clamp, smooth } from '../core/spring.ts'

/**
 * The lamp warms, one recent picture drops in and holds. Then time starts to go backward, slowly and then all at
 * once, and lands on the best of the oldest pictures. It isn't a spaceship, it's a time machine.
 */
export class Opening {
  t = 0
  readonly from: number
  readonly to: number
  private speeds: number[] = []
  static DROP = 1.05
  static GO = 2.75
  static RUN = 5.6
  constructor(from: number, to: number) {
    this.from = from
    this.to = to
    const dist = Math.max(0, from - to)
    // Speed climbs evenly in how fast it feels (its logarithm), holds, and comes down the same way.
    const shape = (x: number, top: number) => {
      const lo = Math.log(1.7), hi = Math.log(Math.max(2, top))
      return Math.exp(lo + (hi - lo) * Math.min(smooth(0, 0.42, x), smooth(1, 0.5, x)))
    }
    const N = 560
    const sum = (top: number) => { let s = 0; for (let i = 0; i < N; i++) s += shape((i + 0.5) / N, top); return (s * Opening.RUN) / N }
    let a = 2, b = 60000
    for (let i = 0; i < 50; i++) { const m = Math.sqrt(a * b); if (sum(m) > dist) b = m; else a = m }
    this.speeds = Array.from({ length: N + 1 }, (_, i) => shape(i / N, a))
  }
  /** Speed at this moment, or null once it's time to let go. */
  drive(t: number): number | null {
    if (t < Opening.GO) return 0
    const x = (t - Opening.GO) / Opening.RUN
    if (x >= 1) return null
    return -this.speeds[Math.min(this.speeds.length - 1, Math.floor(x * this.speeds.length))]
  }
  /** The bulb: a click, a stutter, then up. */
  lamp(t: number): number {
    if (t < 0.18) return 0
    const flick = t < 0.55 ? 0.55 + 0.45 * Math.sin(t * 46) * Math.exp(-(t - 0.18) * 9) : 1
    return smooth(0.18, 0.8, t) * flick
  }
  /** 0 is the empty gate, 1 is the first slide fully in. */
  drop(t: number): number { return clamp((t - Opening.DROP) / 0.42, 0, 1) }
}
