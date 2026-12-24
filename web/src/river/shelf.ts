// Draws the shelves, and every year's box: its lid, its colored face and its number. It has its own canvas over the pictures.
import { LOOK } from '../core/look.ts'
import { INKED, album, bare, frame, swing, type Body } from './material.ts'
import { clamp, smooth } from '../core/spring.ts'
import { narrowed } from './store.ts'
import { RISE, type Frame, type Space } from './space.ts'

const SANS = LOOK === 'white' ? 'Ysabeau' : 'Hanken'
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
      this.board(0, y, W, t, 30)
      if (b.say) {
        const size = W < 700 ? 13 : 15.5
        c.font = `500 ${size}px ${SANS}, sans-serif`
        c.fillStyle = INKED
        c.textBaseline = 'middle'
        c.textAlign = 'right'
        const pad = W < 700 ? 16 : 40
        c.fillText(W < 700 ? `Nothing from ${b.say} yet` : `Nothing from ${b.say} yet. If any turn up, they go here.`, W - pad, y + t + size * 1.25)
      }
    }
    const last = far > 0.01 ? v.a.boards?.at(-1) : undefined
    if (last && !narrowed.value) {
      // How much is in all of them, and what to do, along the edge of the lowest shelf.
      const y = v.y(last.y, last.y > 0 ? last.y * 4 : last.y * 3), size = W < 700 ? 13 : 15.5
      c.globalAlpha = on * far
      c.font = `500 ${size}px ${SANS}, sans-serif`
      c.fillStyle = INKED
      c.textBaseline = 'middle'
      c.textAlign = 'left'
      c.fillText(this.total(space), W < 700 ? 16 : 40, y + last.thick + size * 1.25)
    }
    c.globalAlpha = on
    // One year at a time opens. The rest go by as they are.
    const opening = v.k === 0 && !f.lanes && v.u > 0.001 && v.u < 0.999 && LOOK === 'albums' ? space.bandOfItem[space.pinned] : -1
    let n = -1, turning: (() => void) | null = null
    for (const { a, b, rise } of v.boxes) {
      n++
      const m: Face = { x: v.x(a.x, b.x), w: v.size(a.w, b.w), top: v.y(a.lid, b.lid) - RISE * rise, y: v.y(a.y, b.y) - RISE * rise, h: v.size(a.h, b.h), cap: v.size(a.cap, b.cap), pad: v.size(a.pad, b.pad), num: v.size(a.num, b.num), year: Number(a.text) }
      this.hits.push(m)
      if (m.x > W + 30 || m.x + m.w < -30) continue
      if (n === opening) {
        const face = (q: typeof a, far: number): Body => ({ w: q.w, h: q.y + q.h - q.lid, year: m.year, text: a.text, far, rise, turned: far ? 0 : W < 700 ? 1 : 0, num: q.num, pad: q.pad, cap: q.cap, hole: far ? [q.pad + q.w * 0.055, q.cap, q.w - q.pad * 2 - q.w * 0.055, q.y - q.lid - q.cap] : [q.pad, q.cap, q.w - q.pad * 2, 0] })
        const turn = smooth(0.04, 0.94, v.u)
        turning = () => swing(c, face(a, 1), face(b, 0), turn, m.x + m.w * turn, m.top, m.w, m.y + m.h - m.top, dpr)
        continue
      }
      this.box(m, a.text, far, rise, W < 700 ? 1 - far : 0)
    }
    turning?.()
    c.globalAlpha = 1
  }
  private said = { of: null as unknown, wide: 0, text: '' }
  private total(space: Space) {
    if (this.said.of === space.order && this.said.wide === space.W) return this.said.text
    let n = 0, sec = 0
    for (const i of space.order) { const it = space.items[i]; if (it.k === 's') sec += it.b! - it.a!; else n++ }
    const hours = Math.round(sec / 3600), films = hours > 1 ? ` and ${hours} hours of home movies` : ''
    this.said = { of: space.order, wide: space.W, text: space.W < 700 ? `${n.toLocaleString()} pictures${films}. Tap a year.` : `${n.toLocaleString()} pictures${films}. Pick a year to open it.` }
    return this.said.text
  }
  /** What they stand on. */
  private board(x: number, y: number, w: number, t: number, drop: number, night = 0) {
    const { c } = this
    if (LOOK === 'white' && !night) return
    const dark = night > 0.5 || LOOK === 'club'
    c.fillStyle = dark ? (LOOK === 'club' ? '#0f2c25' : '#22344d') : '#dfe5ea'
    c.fillRect(x, y - 2, w, 2.5)
    const f = c.createLinearGradient(0, y, 0, y + t)
    if (dark) { f.addColorStop(0, LOOK === 'club' ? '#4f7a6c' : '#31475f'); f.addColorStop(0.12, LOOK === 'club' ? '#23503f' : '#1d2f47'); f.addColorStop(1, LOOK === 'club' ? '#17392f' : '#182840') }
    else { f.addColorStop(0, '#ffffff'); f.addColorStop(1, '#f4f7f9') }
    c.fillStyle = f
    c.fillRect(x, y, w, t)
    if (!drop) return
    const g = c.createLinearGradient(0, y + t, 0, y + t + drop)
    g.addColorStop(0, dark ? 'rgb(0 8 6 / 0.4)' : 'rgb(30 48 70 / 0.2)')
    g.addColorStop(0.3, dark ? 'rgb(0 8 6 / 0.16)' : 'rgb(30 48 70 / 0.07)')
    g.addColorStop(1, 'rgb(30 48 70 / 0)')
    c.fillStyle = g
    c.fillRect(x, y + t, w, drop)
  }
  private box(m: Face, text: string, far: number, rise: number, turned = 0) {
    const { c } = this, dpr = Math.min(2, devicePixelRatio || 1), h = m.y + m.h - m.top
    const in0 = LOOK === 'albums' ? m.w * 0.055 * far : 0
    c.save()
    c.translate(m.x, m.top)
    const body: Body = { w: m.w, h, year: m.year, text, far, rise, turned, num: m.num, pad: m.pad, cap: m.cap, hole: [m.pad + in0, m.cap, m.w - m.pad * 2 - in0, m.y - m.top - m.cap] }
    if (LOOK === 'albums') album(c, body, dpr); else if (LOOK === 'club') frame(c, body, dpr); else bare(c, body)
    c.restore()
  }
}
