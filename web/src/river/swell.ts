// The row of tabs with a thumb on it (strip.tsx). The tab under the thumb grows, the ones beside it by less, and the rest give up the room, so every tab stays in sight.
import { clamp } from '../core/spring.ts'

/** Where one tab's part of the row ends and the next begins: the middle of the space between them. `spans` has a pair of edges for each tab. */
const parts = (spans: number[]) => { const e = [spans[0]]; for (let n = 1; n * 2 < spans.length; n++) e.push((spans[n * 2 - 1] + spans[n * 2]) / 2); e.push(spans[spans.length - 1]); return e }

/** Where that is among the tabs: 3.5 is the middle of the fourth. */
export function among(spans: number[], x: number): number {
  if (!spans.length) return 0
  const e = parts(spans)
  let k = 0
  while (k < e.length - 2 && x >= e[k + 1]) k++
  return k + clamp((x - e[k]) / Math.max(1e-6, e[k + 1] - e[k]), 0, 0.999)
}

/** The same tabs with a thumb at `x`, `at` among them. That place stays under the thumb. `near` is how close each one is to it, 0 to 1. */
export function swell(spans: number[], x: number, at: number, most = 52): { spans: number[]; near: number[] } {
  const n = spans.length / 2
  if (!n) return { spans: [], near: [] }
  const e = parts(spans), k = clamp(Math.floor(at), 0, n - 1), u = clamp(at - k, 0, 1), f = clamp(x, e[0], e[n])
  const near = Array.from({ length: n }, (_, i) => Math.exp(-(((i + 0.5 - k - u) / 1.25) ** 2)))
  const own = near.map((_, i) => e[i + 1] - e[i]), more = near.map((v, i) => Math.max(0, most - (spans[i * 2 + 1] - spans[i * 2])) * v)
  // Each side of the thumb makes its own room, and near an end there's less of it to be had.
  const side = (room: number, part: (i: number) => number) => {
    let a = 0, b = 0
    for (let i = 0; i < n; i++) { a += own[i] * part(i); b += more[i] * part(i) }
    const grow = b > 0 ? clamp((room - a * 0.45) / b, 0, 1) : 0, rest = a > 0 ? (room - b * grow) / a : 1
    return (i: number) => own[i] * rest + more[i] * grow
  }
  const L = side(f - e[0], (i) => (i < k ? 1 : i === k ? u : 0)), R = side(e[n] - f, (i) => (i > k ? 1 : i === k ? 1 - u : 0))
  const to = new Array<number>(n + 1)
  to[k] = f - L(k) * u
  to[k + 1] = f + R(k) * (1 - u)
  for (let i = k - 1; i >= 0; i--) to[i] = to[i + 1] - L(i)
  for (let i = k + 1; i < n; i++) to[i + 1] = to[i] + R(i)
  return { spans: spans.map((v, i) => { const edge = (i + 1) >> 1; return to[edge] + v - e[edge] }), near }
}
