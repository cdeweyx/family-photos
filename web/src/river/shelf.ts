// The words on the ledge, and every open cover once you're inside. The shut books are real things in the room (books.ts); this is a flat canvas over the pictures.
import { INKED, album, type Body } from './material.ts'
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
    const on = v.on * (1 - smooth(3.05, 3.7, f.z)) * space.lit, air = space.air.x
    if (on < 0.01 || (f.z < 0.9 && air > 0.8)) {
      if (!this.clean) c.clearRect(0, 0, el.width, el.height)
      this.clean = true
      return
    }
    this.clean = false
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, W, H)
    const words = v.k === 0 ? on * (1 - smooth(0.02, 0.3, v.u)) * (1 - smooth(0.05, 0.35, air)) : 0
    if (words > 0.01) {
      const small = W < 700, size = small ? 12.5 : 14.5, dark = space.night.x > 0.5
      c.globalAlpha = words * 0.86
      c.font = `450 ${size}px Hanken, sans-serif`
      c.fillStyle = dark ? '#fff' : INKED
      c.textBaseline = 'middle'
      c.textAlign = 'center'
      const y = v.y(v.a.floor ?? 0, v.a.floor ?? 0) + (small ? 38 : 45)
      for (const b of v.a.boards ?? []) if (b.say && !small) c.fillText(`Nothing from ${b.say} yet`, v.x(b.x!, b.x!), y)
      c.textAlign = 'left'
      c.fillText(this.total(space), small ? 18 : 42, y)
    }
    c.globalAlpha = on * (v.k === 0 ? smooth(0.95, 1, v.u) : 1)
    for (const { a, b, rise } of v.boxes) {
      const m: Face = { x: v.x(a.x, b.x), w: v.size(a.w, b.w), top: v.y(a.lid, b.lid) - 8 * rise, y: v.y(a.y, b.y) - 8 * rise, h: v.size(a.h, b.h), cap: v.size(a.cap, b.cap), pad: v.size(a.pad, b.pad), num: v.size(a.num, b.num), text: a.text }
      this.hits.push(m)
      if (m.x > W + 30 || m.x + m.w < -30 || c.globalAlpha < 0.01) continue
      const body: Body = { w: m.w, h: m.y + m.h - m.top, text: a.text, far: 0, rise: 0, turned: W < 700 ? 1 : 0, num: m.num, pad: m.pad, cap: m.cap, hole: [m.pad, m.cap, m.w - m.pad * 2, 0] }
      c.save()
      c.translate(m.x, m.top)
      album(c, body, dpr)
      c.restore()
    }
    c.globalAlpha = 1
  }
  private said = { of: null as unknown, wide: 0, text: '' }
  private total(space: Space) {
    if (this.said.of === space.order && this.said.wide === space.W) return this.said.text
    let n = 0, sec = 0
    for (const i of space.order) { const it = space.items[i]; if (it.k === 's') sec += it.b! - it.a!; else n++ }
    const hours = Math.round(sec / 3600), films = hours > 1 ? ` and ${hours} hours of home movies` : ''
    this.said = { of: space.order, wide: space.W, text: `${n.toLocaleString()} pictures${films}` }
    return this.said.text
  }
}
