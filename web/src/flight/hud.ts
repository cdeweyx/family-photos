// The little there is on top of the pictures: when you are, the whole span along the bottom, and the way back.
import type { Item } from '../core/types.ts'
import { clamp } from '../core/spring.ts'
import { mediaUrl } from '../core/catalog.ts'
import { clock, say } from '../core/time.ts'
import type { Space } from './layout.ts'

export interface HudCalls {
  scrub(a: number, phase: 'down' | 'move' | 'up'): void
  all(): void
  back(): void
  toggleFilm(): void
  toggleSound(): void
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, into: HTMLElement, text = '') => {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  into.append(e)
  return e
}

export class Hud {
  root = document.getElementById('ui')!
  private year: HTMLElement; private line: HTMLElement; private why: HTMLElement
  private rail: HTMLElement; private strip: HTMLCanvasElement; private names: HTMLElement; private head: HTMLElement
  private tip: HTMLElement; private tipImg: HTMLImageElement; private tipText: HTMLElement
  private allBtn: HTMLButtonElement; private backBtn: HTMLButtonElement
  private film: HTMLElement; private playBtn: HTMLButtonElement; private soundBtn: HTMLButtonElement; private filmTime: HTMLElement
  private note: HTMLElement
  private space: Space; private items: Item[]; private call: HudCalls
  private wide = 1
  private was: Record<string, string> = {}
  scrubbing = false
  constructor(space: Space, items: Item[], call: HudCalls) {
    this.space = space
    this.items = items
    this.call = call
    const r = this.root
    el('div', 'shade', r)
    const when = el('div', 'when', r)
    this.year = el('div', 'year', when)
    this.line = el('div', 'line', when)
    this.why = el('div', 'why', when)
    this.note = el('div', 'note', r)
    this.backBtn = el('button', 'pill back', r)
    this.backBtn.hidden = true
    this.backBtn.onclick = () => call.back()
    this.allBtn = el('button', 'pill all', r, 'See everything')
    this.allBtn.onclick = () => call.all()
    this.film = el('div', 'film', r)
    this.filmTime = el('span', '', this.film)
    this.playBtn = el('button', '', this.film, 'Pause')
    this.playBtn.onclick = () => call.toggleFilm()
    this.soundBtn = el('button', '', this.film, 'Sound off')
    this.soundBtn.onclick = () => call.toggleSound()
    this.rail = el('div', 'rail', r)
    this.rail.tabIndex = 0
    this.rail.setAttribute('role', 'slider')
    this.rail.setAttribute('aria-label', 'Time')
    this.rail.setAttribute('aria-valuemin', String(space.years[0]?.year ?? 0))
    this.rail.setAttribute('aria-valuemax', String(space.years.at(-1)?.year ?? 0))
    this.strip = el('canvas', '', this.rail)
    this.names = el('div', 'names', this.rail)
    this.head = el('div', 'head', this.rail)
    this.tip = el('div', 'tip', this.rail)
    const inner = el('div', '', this.tip)
    this.tipImg = el('img', '', inner)
    this.tipImg.alt = ''
    this.tipText = el('b', '', inner)
    this.listen()
    this.resize()
  }
  private at(e: PointerEvent) {
    const b = this.strip.getBoundingClientRect()
    return clamp((e.clientX - b.left) / b.width, 0, 1) * this.space.length
  }
  private listen() {
    const r = this.rail
    let shown = -1
    const hint = (e: PointerEvent) => {
      const a = this.at(e)
      const b = this.strip.getBoundingClientRect(), left = r.getBoundingClientRect().left
      this.tip.classList.add('on')
      this.tip.style.transform = `translateX(${clamp(e.clientX - left, b.left + 60, b.right - 60)}px)`
      const gap = this.space.gaps.find((g) => a > g.from && a < g.to)
      let best = 0
      this.space.stops.forEach((s, i) => { if (s.main >= 0 && Math.abs(s.a - a) < Math.abs(this.space.stops[best].a - a) || this.space.stops[best].main < 0) best = i })
      if (gap) {
        this.tipImg.style.display = 'none'
        this.tipText.textContent = `No pictures, ${gap.y0 + 1} to ${gap.y1 - 1}`
        shown = -1
      } else if (best !== shown) {
        shown = best
        const it = this.items[this.space.placed[this.space.stops[best].main].i]
        this.tipImg.style.display = ''
        this.tipImg.src = mediaUrl(it, 's')
        this.tipImg.style.rotate = ''
        this.tipText.textContent = say(it.d, it.conf)
      }
    }
    r.addEventListener('pointerdown', (e) => {
      r.setPointerCapture(e.pointerId)
      this.scrubbing = true
      hint(e)
      this.call.scrub(this.at(e), 'down')
    })
    r.addEventListener('pointermove', (e) => {
      hint(e)
      if (this.scrubbing) this.call.scrub(this.at(e), 'move')
    })
    const up = (e: PointerEvent) => {
      if (!this.scrubbing) return
      this.scrubbing = false
      this.call.scrub(this.at(e), 'up')
      if (e.pointerType !== 'mouse') this.tip.classList.remove('on')
    }
    r.addEventListener('pointerup', up)
    r.addEventListener('pointercancel', up)
    r.addEventListener('pointerleave', () => { if (!this.scrubbing) this.tip.classList.remove('on') })
  }
  /** Every picture is a sliver of its own color, so the strip is the whole span at a glance. */
  resize() {
    const c = this.strip, dpr = Math.min(2, devicePixelRatio || 1)
    this.wide = c.clientWidth
    const W = (c.width = Math.round(this.wide * dpr)), H = (c.height = Math.round(38 * dpr))
    const g = c.getContext('2d')!
    const bar = Math.max(2, Math.round(1.5 * dpr)), step = bar + Math.max(1, Math.round(dpr * 0.5))
    const n = Math.floor(W / step)
    const bins = Array.from({ length: n }, () => ({ k: 0, r: 0, g: 0, b: 0 }))
    for (const p of this.space.placed) {
      const b = bins[clamp(Math.floor((p.a / this.space.length) * n), 0, n - 1)]
      const w = 1 + (Math.max(...p.c) - Math.min(...p.c)) * 6
      b.k += w
      b.r += p.c[0] * w
      b.g += p.c[1] * w
      b.b += p.c[2] * w
    }
    const most = Math.max(...bins.map((b) => b.k))
    g.clearRect(0, 0, W, H)
    bins.forEach((b, i) => {
      const x = i * step
      if (!b.k) {
        const a = ((i + 0.5) / n) * this.space.length
        g.fillStyle = 'rgba(255,255,255,.2)'
        if (this.space.gaps.some((q) => a > q.from && a < q.to)) return void g.fillRect(x, H / 2 - dpr / 2, Math.min(bar, dpr), dpr)
        return void g.fillRect(x, H / 2 - dpr, bar, 2 * dpr)
      }
      const h = Math.max(4 * dpr, Math.pow(b.k / most, 0.5) * H)
      const top = Math.max(b.r, b.g, b.b) / b.k
      const k = (255 * Math.min(1.7, 0.86 / Math.max(0.2, top))) / b.k
      g.fillStyle = `rgb(${b.r * k},${b.g * k},${b.b * k})`
      g.beginPath()
      g.roundRect(x, (H - h) / 2, bar, h, bar / 2)
      g.fill()
    })
    this.names.textContent = ''
    let edge = -99
    for (const y of this.space.years) {
      const x = (y.a / this.space.length) * this.wide
      if (x < edge + 40 || x > this.wide - 28) continue
      el('span', '', this.names, String(y.year)).style.left = `${x}px`
      edge = x
    }
  }
  private put(key: string, node: HTMLElement, text: string) {
    if (this.was[key] === text) return
    this.was[key] = text
    node.textContent = text
  }
  place(a: number) {
    this.head.style.transform = `translateX(${(clamp(a / this.space.length, 0, 1) * this.wide).toFixed(1)}px)`
  }
  say(year: string, line: string, why = '') {
    this.put('year', this.year, year)
    this.put('line', this.line, line)
    this.put('why', this.why, why)
    if (this.was.now !== year) this.rail.setAttribute('aria-valuenow', (this.was.now = year))
    this.rail.setAttribute('aria-valuetext', line || year)
  }
  mode(o: { landed: boolean; up: boolean; still: boolean; back: string | null }) {
    this.root.classList.toggle('landed', o.landed)
    this.root.classList.toggle('up', o.up)
    this.root.classList.toggle('still', o.still)
    this.put('all', this.allBtn, o.up ? 'Go back in' : 'See everything')
    this.allBtn.hidden = o.landed
    this.backBtn.hidden = !o.back
    if (o.back) this.put('back', this.backBtn, o.back)
  }
  reel(v: HTMLVideoElement | null, it: Item | null, silent: boolean) {
    this.film.classList.toggle('on', !!v)
    if (!v || !it) return
    this.put('t', this.filmTime, `${clock(v.currentTime - (it.a ?? 0))} of ${clock((it.b ?? 0) - (it.a ?? 0))}`)
    this.put('p', this.playBtn, v.paused ? 'Play' : 'Pause')
    this.soundBtn.style.display = silent ? 'none' : ''
    this.put('s', this.soundBtn, v.muted ? 'Turn sound on' : 'Turn sound off')
  }
  tell(text: string | null) {
    if (text) this.note.textContent = text
    this.note.classList.toggle('on', !!text)
  }
}
