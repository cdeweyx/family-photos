// The family line: five stripes side by side, and the numbers they bend into.
// A digit is one or two paths down the middle of the band, one unit tall. Each stripe is that path moved over by its share.

export type Pt = [number, number]
interface Stroke { path: Pt[]; closed?: boolean; flip: 1 | -1 }

/** From the bottom of the band up. Numbers end in the same order along their feet, so each one runs into the line it stands on. */
export const STRIPES = ['#e8432e', '#f58fb0', '#f8b62c', '#f7f4ec', '#7fbdf0']
/** How thick the band is next to the height of a number. */
export const THICK = 0.225

const W = 0.62, r = 0.25
export function arc(cx: number, cy: number, q: number, a0: number, a1: number): Pt[] {
  const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 3))
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180
    return [cx + q * Math.cos(t), cy + q * Math.sin(t)]
  })
}
const z = W / 2, w = W
const DIGITS: Record<string, { w: number; strokes: Stroke[] }> = {
  0: { w, strokes: [{ path: [...arc(z, 1 - z, z, 0, 180), ...arc(z, z, z, 180, 360), [w, 1 - z]], closed: true, flip: -1 }] },
  1: { w: 0, strokes: [{ path: [[0, 1], [0, 0]], flip: 1 }] },
  2: { w, strokes: [{ path: [[0, 1], [w - r, 1], ...arc(w - r, 1 - r, r, 90, -90), [r, 0.5], ...arc(r, r, r, 90, 180), [0, 0.17], ...arc(0.17, 0.17, 0.17, 180, 270), [w, 0]], flip: -1 }] },
  3: { w, strokes: [{ path: [[0, 1], [w - r, 1], ...arc(w - r, 1 - r, r, 90, -90), [0.12, 0.5]], flip: 1 }, { path: [[0.12, 0.5], [w - r, 0.5], ...arc(w - r, r, r, 90, -90), [0, 0]], flip: 1 }] },
  4: { w, strokes: [{ path: [[0, 1], [0, 0.34 + r], ...arc(r, 0.34 + r, r, 180, 270), [w, 0.34]], flip: -1 }, { path: [[w, 1], [w, 0]], flip: 1 }] },
  5: { w, strokes: [{ path: [[w, 1], [r, 1], ...arc(r, 1 - r, r, 90, 270), [w - r, 0.5], ...arc(w - r, r, r, 90, -90), [0, 0]], flip: 1 }] },
  6: { w, strokes: [{ path: [[0, 0.5], [w - r, 0.5], ...arc(w - r, r, r, 90, -90), [r, 0]], flip: 1 }, { path: [[w, 1], [r, 1], ...arc(r, 1 - r, r, 90, 180), [0, r], ...arc(r, r, r, 180, 270), [w - r, 0]], flip: -1 }] },
  7: { w, strokes: [{ path: [[0, 1], [w - r, 1], ...arc(w - r, 1 - r, r, 90, 0), [w, 0]], flip: 1 }] },
  8: { w, strokes: [{ path: [...arc(r, 1 - r, r, 270, 90), ...arc(w - r, 1 - r, r, 90, -90), [r, 0.5]], closed: true, flip: 1 }, { path: [...arc(r, r, r, 270, 90), ...arc(w - r, r, r, 90, -90), [r, 0]], closed: true, flip: 1 }] },
  9: { w, strokes: [{ path: [[w, 0.5], [r, 0.5], ...arc(r, 1 - r, r, 270, 90), [w - r, 1]], flip: 1 }, { path: [[r, 1], [w - r, 1], ...arc(w - r, 1 - r, r, 90, 0), [w, r], ...arc(w - r, r, r, 0, -90), [0, 0]], flip: 1 }] },
}

/** A path moved sideways, for one stripe. */
export function beside(p: Pt[], d: number, closed = false): Pt[] {
  const n = p.length
  return p.map((at, i) => {
    const a = closed && i === 0 ? p[n - 2] : p[Math.max(0, i - 1)], b = closed && i === n - 1 ? p[1] : p[Math.min(n - 1, i + 1)]
    const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1
    return [at[0] - (y / l) * d, at[1] + (x / l) * d]
  })
}
const apart = (p: Pt[]) => p.filter((v, i) => !i || Math.hypot(v[0] - p[i - 1][0], v[1] - p[i - 1][1]) > 1e-4)

/** One digit in ink units: 1 tall including the band, x from 0. Ready to scale, stroke width and all. */
interface Cut { width: number; stripes: Path2D[][]; whole: Path2D[] }
const cuts = new Map<string, Cut>()
function cut(d: string): Cut {
  const had = cuts.get(d)
  if (had) return had
  const g = DIGITS[d], h = 1 - THICK, half = THICK / 2
  const toPath = (p: Pt[], closed?: boolean) => { const o = new Path2D(); p.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y))); if (closed) o.closePath(); return o }
  const out: Cut = { width: g.w * h + THICK, stripes: [], whole: [] }
  for (const s of g.strokes) {
    // Straight stems reach the very top, and stop on the line. Round ones already get there with their outer edge.
    const p = apart(s.path.map(([x, y]) => {
      const foot = y === 0 && (d === '1' || d === '7' || (d === '4' && x > 0.5)), head = y === 1 && (d === '1' || d === '4')
      return [half + x * h, -(half + (foot ? half / h : head ? 1 + half / h : y) * h)] as Pt
    }))
    out.whole.push(toPath(p, s.closed))
    out.stripes.push(STRIPES.map((_, k) => toPath(beside(p, -s.flip * (2 - k) * (THICK / 5), s.closed), s.closed)))
  }
  cuts.set(d, out)
  return out
}
const GAP = 0.055
/** How wide a number is, next to its height. */
export const spread = (text: string) => [...text].reduce((a, d) => a + cut(d).width + GAP, -GAP)

/** A number standing on `y`, its left edge at `x`, `h` tall. `edge` is the ground color, drawn around it so it stays clear of
 *  whatever is behind. Uses the canvas as it's already scaled. */
export function number(c: CanvasRenderingContext2D, text: string, x: number, y: number, h: number, edge?: string) {
  c.save()
  c.translate(x, y)
  c.scale(h, h)
  c.lineJoin = 'round'
  c.lineCap = 'butt'
  if (edge) {
    // Only above the line. On it, the two run together.
    c.save()
    c.beginPath()
    c.rect(-0.2, -1.2, 9, 1.2 - THICK)
    c.clip()
    c.strokeStyle = edge
    c.lineWidth = THICK + Math.min(0.07, 6 / h)
    let at = 0
    for (const d of text) { const g = cut(d); c.translate(at, 0); for (const p of g.whole) c.stroke(p); at = g.width + GAP }
    c.restore()
  }
  c.lineWidth = THICK / 5 + 0.6 / h
  for (const d of text) {
    const g = cut(d)
    for (const s of g.stripes) s.forEach((p, k) => { c.strokeStyle = STRIPES[k]; c.stroke(p) })
    c.translate(g.width + GAP, 0)
  }
  c.restore()
}

/** The band itself, along any path. `part` is how much of it is drawn so far. */
export function band(c: CanvasRenderingContext2D, p: Pt[], thick: number, flip: 1 | -1 = 1, part = 1) {
  if (part <= 0) return
  p = apart(p)
  const t = thick / 5
  let long = 0
  for (let i = 1; i < p.length; i++) long += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
  c.save()
  c.lineJoin = 'round'
  c.lineCap = 'butt'
  c.lineWidth = t + 0.6
  if (part < 1) c.setLineDash([long * part, long * 2])
  STRIPES.forEach((color, k) => {
    c.strokeStyle = color
    c.beginPath()
    beside(p, flip * (2 - k) * t).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.stroke()
  })
  c.restore()
}
