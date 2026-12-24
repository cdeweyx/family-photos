// Every open cover once you're inside. The shut books are real things in the room (books.ts); this is a flat canvas over the pictures.
import { album, type Body } from './material.ts'
import { smooth } from '../core/spring.ts'
import type { Frame, Space } from './space.ts'

export interface Face { x: number; y: number; w: number; h: number; top: number; cap: number; pad: number; num: number; text: string }

export class Shelf {
  private c: CanvasRenderingContext2D
  private el: HTMLCanvasElement
  private clean = true
  /** Where each book is on screen, front and all, for pointing at. */
  hits: Face[] = []
  constructor(el: HTMLCanvasElement) {
    this.el = el
    this.c = el.getContext('2d')!
  }
  /** Which book is at a point, or -1. */
  at(x: number, y: number) { return this.hits.findIndex((h) => h.w > 0 && x >= h.x - 3 && x <= h.x + h.w + 3 && y >= h.top - 4 && y <= h.y + h.h + 30) }
  draw(f: Frame, space: Space) {
    const { c, el } = this, v = f.line, { W, H } = space, dpr = space.gpu.dpr
    if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) { el.width = Math.round(W * dpr); el.height = Math.round(H * dpr) }
    this.hits = []
    // Once one picture is open its cover is out of the way.
    const on = v.on * (1 - smooth(3.05, 3.7, f.z)) * space.lit
    if (on < 0.01 || (f.z < 0.9 && space.air.x > 0.8)) {
      if (!this.clean) c.clearRect(0, 0, el.width, el.height)
      this.clean = true
      return
    }
    this.clean = false
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, W, H)
    c.globalAlpha = on * (v.k === 0 ? smooth(0.95, 1, v.u) : 1)
    for (const { a, b, rise } of v.boxes) {
      const m: Face = { x: v.x(a.x, b.x), w: v.size(a.w, b.w), top: v.y(a.lid, b.lid) - 8 * rise, y: v.y(a.y, b.y) - 8 * rise, h: v.size(a.h, b.h), cap: v.size(a.cap, b.cap), pad: v.size(a.pad, b.pad), num: v.size(a.num, b.num), text: a.text }
      this.hits.push(m)
      if (m.x > W + 30 || m.x + m.w < -30 || c.globalAlpha < 0.01) continue
      const body: Body = { w: m.w, h: m.y + m.h - m.top, id: a.id, text: a.text, far: 0, rise: 0, turned: W < 700 ? 1 : 0, num: m.num, pad: m.pad, cap: m.cap, hole: [m.pad, m.cap, m.w - m.pad * 2, 0] }
      c.save()
      c.translate(m.x, m.top)
      album(c, body, dpr)
      c.restore()
    }
    c.globalAlpha = 1
  }
}
