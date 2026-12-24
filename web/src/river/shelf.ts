// Draws the shelves, and every year's box: its lid, its colored face and its number. It has its own canvas over the pictures.
import { INK, coatOf } from '../core/palette.ts'
import { fit, numeral } from '../core/numeral.ts'
import { clamp, smooth } from '../core/spring.ts'
import { narrowed } from './store.ts'
import { RISE, type Frame, type Space } from './space.ts'

export interface Face { x: number; y: number; w: number; h: number; top: number; cap: number; pad: number; num: number; year: number }

export class Shelf {
  private c: CanvasRenderingContext2D
  private el: HTMLCanvasElement
  private clean = true
  /** Where each box is on screen, front and all, for pointing at. */
  hits: Face[] = []
  constructor(el: HTMLCanvasElement) {
    this.el = el
    this.c = el.getContext('2d')!
  }
  /** Which year's box is at a point, or -1. From far away that's the whole box, up close only its open face. */
  at(x: number, y: number) { return this.hits.findIndex((h) => h.w > 0 && x >= h.x - 3 && x <= h.x + h.w + 3 && y >= h.top - 2 && y <= h.y + h.h + 14) }
  draw(f: Frame, space: Space) {
    const { c, el } = this, v = f.line, { W, H } = space, dpr = space.gpu.dpr
    if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) { el.width = Math.round(W * dpr); el.height = Math.round(H * dpr) }
    this.hits = []
    const lanes = f.lanes?.alpha ?? 0
    // Once one picture is open its box is out of the way.
    const on = v.on * (1 - smooth(3.05, 3.7, f.z)) * space.lit * (f.lanes ? smooth(0.5, 0.95, f.z) : 1)
    if (on < 0.01 && lanes < 0.01) {
      if (!this.clean) c.clearRect(0, 0, el.width, el.height)
      this.clean = true
      return
    }
    this.clean = false
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, W, H)
    if (lanes > 0.01) {
      c.globalAlpha = lanes * space.lit
      const lane = f.lanes!
      for (const y of new Set(lane.marks.map((m) => m.y))) {
        const at = space.midY + lane.off + y - 7
        // Thick enough for its years to be written along the edge.
        if (at > -50 && at < H + 30) this.board(0, at, W, 27, 14, space.night.x)
      }
    }
    if (on < 0.01) return void (c.globalAlpha = 1)
    c.globalAlpha = on
    const far = v.k === 0 && !f.lanes ? 1 - smooth(0.02, 0.55, v.u) : 0
    if (far > 0.01 && v.a.boards) for (const b of v.a.boards) {
      c.globalAlpha = on * far
      const y = v.y(b.y, b.y > 0 ? b.y * 4 : b.y * 3), t = b.thick
      this.board(0, y, W, t, 26)
      if (b.say) {
        const size = clamp(t * 0.64, 14, 20)
        c.font = `600 ${size}px Familjen, sans-serif`
        c.fillStyle = INK.navy
        c.textBaseline = 'middle'
        c.textAlign = 'right'
        const pad = W < 700 ? 16 : 40
        c.fillText(W < 700 ? `Nothing from ${b.say} yet` : `Nothing from ${b.say} yet. If a box turns up, it goes here.`, W - pad, y + t / 2 + 1)
      }
    }
    const last = far > 0.01 ? v.a.boards?.at(-1) : undefined
    if (last && !narrowed.value) {
      // How much is in all of them, and what to do, along the edge of the lowest shelf.
      const y = v.y(last.y, last.y > 0 ? last.y * 4 : last.y * 3), size = clamp(last.thick * 0.64, 14, 20)
      c.globalAlpha = on * far
      c.font = `600 ${size}px Familjen, sans-serif`
      c.fillStyle = INK.navy
      c.textBaseline = 'middle'
      c.textAlign = 'left'
      c.fillText(this.total(space), W < 700 ? 16 : 40, y + last.thick / 2 + 1)
    }
    c.globalAlpha = on
    for (const { a, b, rise } of v.boxes) {
      const m: Face = { x: v.x(a.x, b.x), w: v.size(a.w, b.w), top: v.y(a.lid, b.lid) - RISE * rise, y: v.y(a.y, b.y) - RISE * rise, h: v.size(a.h, b.h), cap: v.size(a.cap, b.cap), pad: v.size(a.pad, b.pad), num: v.size(a.num, b.num), year: Number(a.text) }
      this.hits.push(m)
      if (m.x > W + 30 || m.x + m.w < -30) continue
      this.box(m, a.text, far, rise, W < 700 ? 1 - far : 0)
    }
    c.globalAlpha = 1
  }
  private said = { of: null as unknown, wide: 0, text: '' }
  private total(space: Space) {
    if (this.said.of === space.order && this.said.wide === space.W) return this.said.text
    let n = 0, sec = 0
    for (const i of space.order) { const it = space.items[i]; if (it.k === 's') sec += it.b! - it.a!; else n++ }
    const hours = Math.round(sec / 3600), films = hours > 1 ? ` and ${hours} hours of home movies` : ''
    this.said = { of: space.order, wide: space.W, text: space.W < 700 ? `${n.toLocaleString()} pictures${films}. Tap a year.` : `${n.toLocaleString()} pictures${films}. Pick a year to open its box.` }
    return this.said.text
  }
  /** A white board, seen a little from above. */
  private board(x: number, y: number, w: number, t: number, drop: number, night = 0) {
    const { c } = this
    c.fillStyle = night > 0.5 ? '#2c3767' : '#d3e1e6'
    c.fillRect(x, y - t * 0.12, w, t * 0.34)
    c.fillStyle = night > 0.5 ? '#222c57' : '#f6f9f9'
    c.fillRect(x, y + t * 0.2, w, t * 0.8)
    if (!drop) return
    const g = c.createLinearGradient(0, y + t, 0, y + t + drop)
    g.addColorStop(0, 'rgb(23 52 88 / 0.26)')
    g.addColorStop(1, 'rgb(23 52 88 / 0)')
    c.fillStyle = g
    c.fillRect(x, y + t, w, drop)
  }
  private box(m: Face, text: string, far: number, rise: number, turned = 0) {
    const { c } = this, coat = coatOf(m.year), { x, w, y, h, top, cap } = m
    const foot = y + h
    // The side of the box, in its own shadow, and the shadow it throws along the shelf.
    if (far > 0.01) {
      const all = c.globalAlpha
      c.globalAlpha = all * far
      const g = c.createLinearGradient(x + w, 0, x + w + 7 + rise * 5, 0)
      g.addColorStop(0, `rgb(16 34 70 / ${0.5})`)
      g.addColorStop(1, 'rgb(16 34 70 / 0)')
      c.fillStyle = g
      c.fillRect(x + w, top + 3, 7 + rise * 5, foot - top - 3)
      if (rise > 0.01) {
        const s = c.createLinearGradient(0, foot, 0, foot + RISE * rise)
        s.addColorStop(0, 'rgb(16 34 70 / 0.42)')
        s.addColorStop(1, 'rgb(16 34 70 / 0.12)')
        c.fillStyle = s
        c.fillRect(x + 2, foot, w - 4, RISE * rise)
      }
      c.globalAlpha = all
    }
    c.fillStyle = INK[coat.box]
    c.fillRect(x, y, w, h)
    // One band, behind the number.
    const { t, h: tall } = fit(text, w - m.pad * 2, m.num)
    const base = far > 0 && y - top > cap + 1 ? foot - m.pad - (h - m.pad * 2 - tall) / 2 : y + m.pad + tall
    const full = c.globalAlpha
    if (turned < 1) {
      c.globalAlpha = full * (1 - turned)
      c.fillStyle = INK[coat.band]
      c.fillRect(x, base - tall * 0.62, w, tall * 0.3)
      numeral(c, text, x + m.pad, base, tall, t, INK[coat.ink])
    }
    if (turned > 0) {
      // On a narrow screen an open box stands on its side, and its spine has the number running down it.
      const d = fit(text, h * 0.46, w * 0.6), foot = d.h / 2
      c.save()
      c.globalAlpha = full * turned
      c.translate(x + w / 2, y)
      c.rotate(Math.PI / 2)
      c.fillStyle = INK[coat.band]
      c.fillRect(0, foot - d.h * 0.62, h, d.h * 0.3)
      numeral(c, text, w * 0.3, foot, d.h, d.t, INK[coat.ink])
      c.restore()
    }
    c.globalAlpha = full
    // The lid sits over the top edge and throws a thin shadow on what's under it.
    const g = c.createLinearGradient(0, top + cap, 0, top + cap + Math.max(3, cap * 0.35))
    g.addColorStop(0, 'rgb(10 14 40 / 0.4)')
    g.addColorStop(1, 'rgb(10 14 40 / 0)')
    c.fillStyle = g
    c.fillRect(x, top + cap, w, Math.max(3, cap * 0.35))
    c.fillStyle = INK[coat.lid]
    c.fillRect(x - 1.5, top, w + 3, cap)
    c.fillStyle = 'rgb(255 255 255 / 0.3)'
    c.fillRect(x - 1.5, top, w + 3, 1)
    c.fillStyle = 'rgb(10 14 40 / 0.2)'
    c.fillRect(x + w - 1.5, y, 1.5, h)
  }
}
