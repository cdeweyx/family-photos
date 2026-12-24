// Draws the line that everything stands on, and the year numbers it bends into. It lives on its own canvas over the pictures.
import { arc, band, number, type Pt } from '../core/stripes.ts'
import { clamp, smooth } from '../core/spring.ts'
import type { Frame, Space } from './space.ts'

const hex = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`

export class Line {
  private c: CanvasRenderingContext2D
  private el: HTMLCanvasElement
  private clean = true
  /** Where each number is on screen, for pointing at. */
  hits: { x: number; y: number; w: number; h: number; band: number }[] = []
  constructor(el: HTMLCanvasElement) {
    this.el = el
    this.c = el.getContext('2d')!
  }
  /** Which year's number is at a point, or -1. */
  at(x: number, y: number) { return this.hits.find((h) => x >= h.x - 4 && x <= h.x + h.w && y >= h.y - 4 && y <= h.y + h.h + 8)?.band ?? -1 }
  draw(f: Frame, space: Space) {
    const { c, el } = this, v = f.line, { W, H } = space, dpr = space.gpu.dpr
    if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) { el.width = Math.round(W * dpr); el.height = Math.round(H * dpr) }
    this.hits = []
    const lanes = f.lanes?.alpha ?? 0
    // With one picture open the line is part of the controls, and leaves with them.
    const near = smooth(3.1, 4, f.z)
    const on = v.on * (1 - near * (1 - space.chrome.x * space.lit)) * space.lit
    if (on < 0.01 && lanes < 0.01) {
      if (!this.clean) c.clearRect(0, 0, el.width, el.height)
      this.clean = true
      return
    }
    this.clean = false
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, W, H)
    const edge = hex(space.ground)
    if (lanes > 0.01) this.shelves(f, space, lanes)
    if (space.lanes && f.z < 1) c.globalAlpha = on * smooth(0.4, 0.95, f.z)
    else c.globalAlpha = on
    if (c.globalAlpha < 0.01) return void (c.globalAlpha = 1)
    const thick = v.size(v.a.thick ?? v.b.thick ?? 0, v.b.thick ?? 0)
    const flat = v.y(v.a.base ?? v.b.base ?? 0, v.b.base ?? 0)
    if (v.k === 0 && v.a.road && !space.lanes) this.road(f, space, thick, edge)
    else band(c, [[-40, flat], [W + 40, flat]], thick, 1, v.drawn)

    // The numbers, standing on it.
    const small = f.z > 3 ? 1 - smooth(3, 3.45, f.z) : 1
    const all = c.globalAlpha
    if (small > 0.01) v.nums.forEach(({ n, m }, k) => {
      const h = v.size(n.h, m.h), x = v.x(n.x, m.x), w = h * 1.5
      if (x > W + 20 || x + w < -20) return
      const y = v.y(n.y, m.y) + thick / 2
      // As the line reaches it.
      const come = v.drawn >= 1 ? 1 : clamp((v.drawn * 1.25 - clamp((x + w / 2) / W, 0, 1) * (v.k === 0 && v.a.road!.rows.length > 1 ? 0.5 : 1) - (v.k === 0 && v.a.road!.rows[1] && k >= v.a.road!.rows[1].from ? 0.5 : 0)) * 6, 0, 1)
      if (come <= 0) return
      c.globalAlpha = all * small * come
      number(c, n.text, x, y, h, edge)
      this.hits.push({ x, y: y - h, w, h, band: k })
    })
    c.globalAlpha = 1
  }

  /** With everything in view: along the first years, back across the ones with nothing in them, and along the rest. */
  private road(f: Frame, space: Space, thick: number, edge: string) {
    const { c } = this, v = f.line, r = v.a.road!, { W } = space, B = v.b
    const y = (a: number) => v.y(a, B.base!)
    if (r.rows.length < 2) return band(c, [[-40, y(r.rows[0].y)], [W + 40, y(r.rows[0].y)]], thick, 1, v.drawn)
    // Both ends of the empty stretch, here and one level in, where it's simply a gap on a straight line.
    const second = B.nums![r.rows[1].from], past = second.x - 60, before = past - 200
    const right = v.x(r.right + 4, before), left = v.x(r.left, past)
    const a = y(r.rows[0].y), s = y(r.sweep), b = y(r.rows[1].y)
    const turn = Math.max(thick / 2 + 1, (s - a) / 2), bend = Math.max(thick / 2 + 1, Math.min(v.size(34, 0), (b - s) / 2))
    const path: Pt[] = [
      [Math.min(-40, right - 10), a], ...arc(right, a + turn, turn, -90, 90),
      ...arc(left, s + bend, bend, -90, -180), ...arc(left, b - bend, bend, 180, 90), [Math.max(W + 40, left + 10), b],
    ]
    band(c, path, thick, 1, v.drawn)
    const say = r.label && smooth(0.55, 0.9, v.drawn) * (1 - smooth(0.02, 0.25, v.u))
    if (!say) return
    const text = `${r.label}. Nothing found yet.`
    const size = Math.round(16 * Math.max(1, thick / 20))
    c.font = `600 ${size}px Familjen, sans-serif`
    const w = c.measureText(text).width + size * 2, x = W / 2
    c.fillStyle = edge
    c.globalAlpha *= say
    c.fillRect(x - w / 2, s - thick / 2 - 2, w, thick + 4)
    c.fillStyle = '#fff'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, x, s + 1)
    c.globalAlpha /= say
  }

  /** Every shelf is the line too, with its pictures standing on it. */
  private shelves(f: Frame, space: Space, on: number) {
    const { c } = this, l = f.lanes!
    c.globalAlpha = on * space.lit
    for (const m of new Set(l.marks.map((m) => m.y))) {
      const y = space.midY + l.off + m + 3
      if (y > -20 && y < space.H + 20) band(c, [[-20, y], [space.W + 20, y]], 10, 1, f.line.drawn)
    }
    c.globalAlpha = 1
  }
}
