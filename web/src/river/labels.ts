// Words that live in the space. They move with the pictures, so they're placed by hand every frame.
import { clamp } from '../core/spring.ts'
import type { Frame, Space } from './space.ts'
import { narrow } from '../core/size.ts'

export class Labels {
  private pool = new Map<string, { el: HTMLElement; seen: number; born: number; wide: string }>()
  private n = 0
  private root: HTMLElement
  constructor(root: HTMLElement) {
    this.root = root
  }
  /** Words may have changed, so write them all again. */
  clear() {
    for (const p of this.pool.values()) p.el.remove()
    this.pool.clear()
  }
  /** Whose words are at a point, with a little room around them for a finger. */
  at(x: number, y: number): string {
    for (const [key, { el }] of this.pool) {
      if (!el.classList.contains('moment') || Number(el.style.opacity) < 0.5) continue
      const r = el.getBoundingClientRect()
      if (x > r.left - 8 && x < r.right + 8 && y > r.top - 9 && y < r.bottom + 11) return key
    }
    return ''
  }
  draw(f: Frame, space: Space) {
    this.n++
    // Drawing a new line of words costs the browser a few milliseconds, so a fast scrub gets a few per frame and each fades in.
    let fresh = 0, more = false
    for (const l of f.labels) {
      let p = this.pool.get(l.key)
      if (!p) {
        if (l.alpha < 0.02) continue
        if (this.n > 1 && fresh >= 2) { more = true; continue }
        fresh++
        const el = document.createElement('div')
        el.className = 'label ' + l.kind
        const b = document.createElement('b')
        b.textContent = l.text
        el.append(b)
        if (l.sub) {
          const s = document.createElement('span')
          s.textContent = l.sub
          el.append(s)
        }
        this.root.append(el)
        this.pool.set(l.key, (p = { el, seen: 0, born: this.n, wide: '' }))
      }
      p.seen = this.n
      if (this.n - p.born < 10) more = true
      const y = l.kind === 'gap' ? l.y : l.y + (narrow(space.W, space.H) ? 12 : 14)
      p.el.style.transform = `translate3d(${l.x.toFixed(1)}px,${y.toFixed(1)}px,0)`
      // Half a title looks broken, so a name waits until most of its picture is on the screen.
      const seen = l.kind === 'moment' && l.x1 > space.W ? clamp(((space.W - l.x) / Math.max(1, l.x1 - l.x) - 0.45) * 5, 0, 1) : 1
      p.el.style.opacity = (l.alpha * seen * (space.reduced ? 1 : clamp((this.n - p.born + 1) / 10, 0, 1))).toFixed(3)
      if (l.kind === 'gap') p.el.classList.toggle('tight', l.x1 < 112)
      // In steps, since every new width means drawing the words again.
      const wide = l.kind === 'gap' ? `${Math.max(56, Math.floor((l.x1 - 16) / 12) * 12)}px` : l.kind === 'moment' ? `${Math.max(narrow(space.W, space.H) ? 96 : space.H < 500 ? 84 : 150, Math.min(420, Math.floor((l.x1 - l.x) / 12) * 12))}px` : ''
      if (wide !== p.wide) p.el.style.maxWidth = p.wide = wide
    }
    // The loop rests when nothing moves, so ask for more frames until every line is up.
    if (more) space.wake()
    for (const [k, p] of this.pool) if (p.seen !== this.n) {
      p.el.remove()
      this.pool.delete(k)
    }
  }
}
