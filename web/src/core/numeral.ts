// Year numbers that always fill their box: the height is fixed and the width of the letters does the rest.
import { DIGITS } from './digits.ts'
import { clamp, lerp } from './spring.ts'

/** Height of the digits, as a share of an em. */
const CAP = 0.678
const cut = (t: number): [0 | 1, number] => (t < 0.5 ? [0, t * 2] : [1, t * 2 - 1])
const at = (d: number, t: number, k: 'adv' | 'x0' | 'x1') => {
  const [a, f] = cut(t), m = DIGITS[d].m
  return lerp(m[a][k], m[a + 1][k], f) / 1000
}
const digits = (text: string) => [...text].map(Number)
/** How wide a number is for a height of one, at a stretch of 0 to 1. */
export function wide(text: string, t: number) {
  const d = digits(text)
  let w = 0
  d.forEach((n, i) => { w += i === d.length - 1 ? at(n, t, 'x1') : at(n, t, 'adv'); if (!i) w -= at(n, t, 'x0') })
  return w / CAP
}
/** The stretch and height that fill a space. It's shorter only when even the narrowest cut is too wide. */
export function fit(text: string, w: number, h: number): { t: number; h: number } {
  const lo = wide(text, 0), hi = wide(text, 1)
  if (w <= lo * h) return { t: 0, h: w / lo }
  return { t: clamp((w / h - lo) / (hi - lo), 0, 1), h }
}
/** Draws it with its foot on `y` and its left side on `x`. */
export function numeral(c: CanvasRenderingContext2D, text: string, x: number, y: number, h: number, t: number, color: string) {
  const em = h / CAP, [a, f] = cut(t), k = em / 1000
  let pen = 0
  c.fillStyle = color
  c.beginPath()
  digits(text).forEach((n, i) => {
    const { ops, m } = DIGITS[n], p = m[a].p, q = m[a + 1].p
    if (!i) pen -= at(n, t, 'x0') * em
    const X = (j: number) => x + pen + lerp(p[j], q[j], f) * k, Y = (j: number) => y - lerp(p[j + 1], q[j + 1], f) * k
    let j = 0
    for (const o of ops) {
      if (o === 'M') { c.moveTo(X(j), Y(j)); j += 2 }
      else if (o === 'L') { c.lineTo(X(j), Y(j)); j += 2 }
      else if (o === 'Q') { c.quadraticCurveTo(X(j), Y(j), X(j + 2), Y(j + 2)); j += 4 }
      else if (o === 'C') { c.bezierCurveTo(X(j), Y(j), X(j + 2), Y(j + 2), X(j + 4), Y(j + 4)); j += 6 }
      else c.closePath()
    }
    pen += at(n, t, 'adv') * em
  })
  c.fill()
}
