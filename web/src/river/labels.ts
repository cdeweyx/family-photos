// Words that live in the space. They move with the pictures, so they're placed by hand every frame.
import { clamp } from '../core/spring.ts'
import type { Frame, Space } from './space.ts'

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
    if (this.tip) this.tip.i = -1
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
      const y = l.kind === 'gap' ? l.y : l.y + (space.W < 700 ? 8 : 14)
      p.el.style.transform = `translate3d(${l.x.toFixed(1)}px,${y.toFixed(1)}px,0)`
      // Half a title looks broken, so a name waits until most of its picture is on the screen.
      const seen = l.kind === 'moment' && l.x1 > space.W ? clamp(((space.W - l.x) / Math.max(1, l.x1 - l.x) - 0.45) * 5, 0, 1) : 1
      p.el.style.opacity = (l.alpha * seen * (space.reduced ? 1 : clamp((this.n - p.born + 1) / 10, 0, 1))).toFixed(3)
      if (l.kind === 'gap') p.el.classList.toggle('tight', l.x1 < 112)
      // In steps, since every new width means drawing the words again.
      const wide = l.kind === 'gap' ? `${Math.max(56, Math.floor((l.x1 - 16) / 12) * 12)}px` : l.kind === 'moment' ? `${Math.max(space.W < 700 ? 96 : 150, Math.min(420, Math.floor((l.x1 - l.x) / 12) * 12))}px` : ''
      if (wide !== p.wide) p.el.style.maxWidth = p.wide = wide
    }
    // The loop rests when nothing moves, so ask for more frames until every line is up.
    if (more) space.wake()
    this.caption(f)
    if (f.lanes && f.lanes.alpha > 0.01) this.lanes(f, space)
    for (const [k, p] of this.pool) if (p.seen !== this.n) {
      p.el.remove()
      this.pool.delete(k)
    }
  }
  /** What the raised picture is, in words under it. */
  describe: (i: number) => [string, string] = () => ['', '']
  private tip: { el: HTMLElement; b: HTMLElement; s: HTMLElement; i: number } | null = null
  private caption(f: Frame) {
    const [x, y, w, h, a] = f.raised
    if (!this.tip) {
      const el = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span')
      el.className = 'label tip'
      el.append(b, s)
      this.root.append(el)
      this.tip = { el, b, s, i: -1 }
    }
    const { tip } = this
    tip.el.style.opacity = f.hover < 0 ? '0' : clamp((a - 0.45) / 0.55, 0, 1).toFixed(2)
    if (f.hover < 0 || a < 0.4) return
    if (tip.i !== f.hover) {
      tip.i = f.hover
      const [title, when] = this.describe(f.hover)
      tip.b.textContent = title || when
      tip.s.textContent = title ? when : ''
    }
    if (!tip.b.textContent) { tip.el.style.opacity = '0'; return }
    // Written along the bottom of the raised picture itself, so it never lands on its neighbors.
    tip.el.style.width = `${w.toFixed(0)}px`
    tip.el.style.transform = `translate3d(${(x - w / 2).toFixed(1)}px,${(y + h / 2).toFixed(1)}px,0) translateY(-100%)`
  }
  private lanes(f: Frame, space: Space) {
    const small = space.W < 700
    const pad = small ? 16 : 48
    const place = (key: string, cls: string, text: string, sub: string | undefined, x: number, y: number) => {
      if (y < 40 || y > space.H) return
      let p = this.pool.get(key)
      if (!p) {
        const el = document.createElement('div')
        el.className = 'label ' + cls
        const b = document.createElement('b')
        b.textContent = text
        el.append(b)
        if (sub) { const s = document.createElement('span'); s.textContent = sub; el.append(s) }
        this.root.append(el)
        this.pool.set(key, (p = { el, seen: 0, born: 0, wide: '' }))
      }
      p.seen = this.n
      p.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
      p.el.style.opacity = f.lanes!.alpha.toFixed(3)
    }
    for (const b of f.lanes!.boxes) place('lane' + b.key, 'lane', b.label, b.sub, pad, space.midY + f.lanes!.off + b.y - (small ? 0 : 2))
    for (const m of f.lanes!.marks) {
      place(`mark${m.label},${m.x | 0},${m.y | 0}`, 'band', m.label, undefined, pad + m.x, space.midY + f.lanes!.off + m.y)
    }
  }
}
