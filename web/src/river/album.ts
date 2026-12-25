// The small album with the family's name on it. It lies on its side with its spine to you, and it's a real thing: put a finger on it and it tips, press it and it opens.
import { Spring, clamp } from '../core/spring.ts'
import { HAND } from './flock.ts'
import { live } from './store.ts'

export class Album {
  private el: HTMLElement
  private body: HTMLElement
  private lid: HTMLElement
  /** How far it's tipped toward you, how far its cover is up, how bright the light on it is, and where. */
  private tip = new Spring(0, 0.34, 0.9)
  private up = new Spring(0, 0.3, 0.86)
  private lit = new Spring(0, 0.3)
  private at = new Spring(0.2, 0.16)
  private last = 0
  private frame = 0
  private shut = 0
  private over = false
  private waiting = false
  private still = matchMedia('(prefers-reduced-motion: reduce)')
  private off = new AbortController()
  constructor(el: HTMLElement) {
    this.el = el
    this.body = el.querySelector('.album')!
    this.lid = el.querySelector('.lid')!
    this.tip.near = this.up.near = this.lit.near = this.at.near = 1e-3
    const on = { signal: this.off.signal }
    el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; this.point(e); this.at.set(this.at.to); this.wakeUp(true) }, on)
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { this.point(e); this.run() } }, on)
    el.addEventListener('pointerleave', () => this.wakeUp(el.matches(':focus-visible')), on)
    el.addEventListener('focus', () => { if (!el.matches(':focus-visible')) return; this.at.set(0); this.at.to = 0.5; this.wakeUp(true) }, on)
    el.addEventListener('blur', () => this.wakeUp(el.matches(':hover')), on)
  }
  end() { this.off.abort(); cancelAnimationFrame(this.frame); clearTimeout(this.shut) }
  private point(e: PointerEvent) { const r = this.el.getBoundingClientRect(); this.at.to = this.still.matches ? 0.5 : clamp((e.clientX - r.left) / r.width, 0, 1) }
  private wakeUp(on: boolean) {
    this.over = on
    // While it's open it finishes what it's doing first.
    if (!this.up.to) this.tip.to = this.lit.to = on ? 1 : 0
    const s = live.space
    // The ones that would come out are fetched now, so they're sharp if they do.
    if (on && s && !this.still.matches) { s.flock.gather(s, HAND); s.wake() }
    this.run()
  }
  /** Pressed. It opens, a few prints slip out and go to their books, and it falls shut. */
  open() {
    const s = live.space
    this.lit.to = 1
    if (this.still.matches || !s) { clearTimeout(this.shut); this.shut = window.setTimeout(() => { this.lit.to = this.over ? 1 : 0; this.run() }, 400); return this.run() }
    this.tip.to = 1
    this.up.to = 1
    this.up.v = Math.max(this.up.v, 7)
    if (!this.over) { this.at.set(0); this.at.to = 1 }
    if (!s.flock.handful.length) s.flock.gather(s, HAND)
    s.wake()
    this.waiting = true
    clearTimeout(this.shut)
    this.run()
  }
  private close = () => { this.up.to = 0; this.tip.to = this.lit.to = this.over ? 1 : 0; this.run() }
  private run() { if (!this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.step) } }
  private step = (now: number) => {
    const dt = clamp((now - this.last) / 1000, 1 / 240, 1 / 30), quiet = this.still.matches, s = live.space
    this.last = now
    let going = false
    for (const x of [this.tip, this.up, this.lit, this.at]) going = x.step(dt) || going
    // They leave once the cover's far enough up, and there's a room for them to fall into.
    if (this.waiting && s && this.up.x > 0.3) {
      if (s.z.x < 0.96 && !s.lost) {
        this.waiting = false
        const r = this.el.getBoundingClientRect()
        s.flock.toss(s, { x: r.left, y: r.top, w: r.width, h: r.height })
        s.wake()
        // It falls shut behind the last of them.
        this.shut = window.setTimeout(this.close, 460)
      } else if (s.z.to >= 0.5) {
        // Somebody went back in before it got that far.
        this.waiting = false
        this.close()
      }
    }
    const b = this.body.style, tip = quiet ? 0 : this.tip.x, up = quiet ? 0 : this.up.x
    b.transform = tip || up ? `translateY(calc(${(tip * 5 + up * 11).toFixed(2)}px * var(--k))) rotateX(${(-13 * tip - 3 * up).toFixed(2)}deg)` : ''
    this.lid.style.transform = `rotateX(${(90 - up * 9).toFixed(2)}deg)`
    this.lid.style.visibility = tip || up ? 'visible' : 'hidden'
    b.setProperty('--lit', this.lit.x.toFixed(3))
    b.setProperty('--at', `${(this.at.x * 100).toFixed(1)}%`)
    this.frame = going || this.waiting ? requestAnimationFrame(this.step) : 0
  }
}
