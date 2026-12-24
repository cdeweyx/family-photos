// Turns the catalog into a place: a path through the dark, with stops along it and pictures hung around each stop.
// Distances are in "units"; a picture on the path is about 2 units tall.
import type { Catalog, Item } from '../core/types.ts'
import { clamp } from '../core/spring.ts'
import { yearOf } from '../core/time.ts'

export const FLOOR = -1.42
/** How far back a stop sits from its picture, on a wide screen. */
export const STAND = 4.3

export interface Placed {
  i: number
  /** Distance along the path, sideways, and up. */
  a: number; x: number; y: number
  yaw: number
  w: number; h: number
  /** 0 is the picture on the path; then best to worst. */
  rank: number
  stop: number
  c: [number, number, number]
  /** Where it floats when everything is seen at once. */
  cx: number; cy: number; ca: number
  seed: number
}
export interface Stop {
  a: number
  /** Index into placed, or -1 for a stop made of words. */
  main: number
  /** Indices into placed, in time order. */
  all: number[]
  moment: number
  year: number
}
export interface Words { text: string; a: number; x: number; y: number; h: number; year: boolean; gate: boolean; dim: number; label: boolean }
export interface Gap { from: number; to: number; y0: number; y1: number }
export interface Space {
  placed: Placed[]
  stops: Stop[]
  words: Words[]
  gaps: Gap[]
  years: { year: number; a: number }[]
  length: number
  /** Catalog index to placed index, or -1. */
  where: Int32Array
}

const PER_STOP = 9

export function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
function dice(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rgb = (c: string): [number, number, number] => {
  const n = parseInt(c || '808080', 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
/** Same area whatever the shape, inside a maximum. */
function size(it: Item, area: number, maxW: number, maxH: number): [number, number] {
  const ar = clamp(it.w / Math.max(1, it.h), 0.4, 2.6)
  let h = Math.sqrt(area / ar)
  let w = h * ar
  const k = Math.min(1, maxW / w, maxH / h)
  w *= k
  h *= k
  return [w, h]
}

export function build(cat: Catalog): Space {
  const items = cat.items
  const placed: Placed[] = []
  const stops: Stop[] = []
  const words: Words[] = []
  const gaps: Gap[] = []
  const years: Space['years'] = []
  const where = new Int32Array(items.length).fill(-1)
  const ok = (it: Item) => !it.dup && !it.bad && !it.hidden
  const mid = (it: Item) => (it.t + it.t2) / 2
  let z = 0
  let last: number | null = null
  let lastYear = 0
  let lastConf = 5

  cat.moments.forEach((m, mi) => {
    const ids: number[] = []
    for (let i = m.from; i < m.to; i++) if (ok(items[i])) ids.push(i)
    if (!ids.length) return
    const t = mid(items[ids[0]])
    const year = yearOf(t)
    const days = last === null ? 0 : Math.max(0, t - last)
    const n = year - lastYear - 1
    // Guessed dates can leave a hole that isn't one, so a short gap counts only when both sides are fairly sure.
    const sure = Math.min(lastConf, items[ids[0]].conf) >= 2
    if (days > 900 && (n >= 4 || (n >= 2 && sure))) {
      const len = clamp(40 + n * 13, 60, 480)
      const from = z + 6
      const stop = (at: number, text: string, y = 0.62, h = 0.66) => {
        words.push({ text, a: at, x: 0, y, h, year: false, gate: false, dim: 0.92, label: false })
        stops.push({ a: at, main: -1, all: [], moment: -1, year: 0 })
      }
      if (n >= 6) {
        stop(from + len * 0.1, `The pictures stop in ${lastYear}.`)
        stop(from + len * 0.48, `${n} years with no pictures.`)
        stop(from + len * 0.86, `They start again in ${year}.`)
      } else stop(from + len * 0.5, n === 1 ? `Nothing from ${lastYear + 1}.` : `Nothing from ${lastYear + 1} to ${year - 1}.`)
      for (let y = lastYear + 1; y < year; y++) {
        const f = (y - lastYear) / (n + 1)
        const side = y % 2 ? 1 : -1
        words.push({ text: String(y), a: from + len * f, x: side * 3.6, y: FLOOR + 0.62, h: 0.86, year: true, gate: false, dim: 0.34, label: false })
      }
      gaps.push({ from, to: from + len, y0: lastYear, y1: year })
      z = from + len
    } else if (last !== null) z += 2.5 + Math.min(9, 1.2 * Math.log2(1 + days))
    if (year !== lastYear) {
      z += 9
      words.push({ text: String(year), a: z, x: 0, y: 0.42, h: 3.1, year: true, gate: true, dim: 0.5, label: false })
      years.push({ year, a: z })
      z += 7
    }
    lastYear = year
    lastConf = items[ids[ids.length - 1]].conf
    last = Math.max(last ?? 0, mid(items[ids[ids.length - 1]]))

    const parts = Math.max(1, Math.round(ids.length / PER_STOP))
    for (let p = 0; p < parts; p++) {
      const part = ids.slice(Math.round((p * ids.length) / parts), Math.round(((p + 1) * ids.length) / parts))
      if (part.length) z = hang(part, z, mi, year)
    }
  })

  function hang(part: number[], at: number, moment: number, year: number): number {
    // The picture on the path: the best one, leaning toward wide ones because they fill the view.
    const worth = (i: number) => items[i].q + (items[i].w > items[i].h ? 0.06 : 0) + (items[i].k === 's' ? 0.04 : 0) + (items[i].id === cat.moments[moment].hero ? 0.05 : 0)
    const order = [...part].sort((a, b) => worth(b) - worth(a))
    const si = stops.length
    const a0 = at + 3.4
    const deep = 4.2 + (part.length - 1) * 0.46
    const stop: Stop = { a: a0, main: -1, all: [], moment, year }
    stops.push(stop)
    const seen: { x: number; y: number; w: number; h: number }[] = []
    const roll = dice(hash(items[part[0]].id))
    let lean = 0
    order.forEach((i, rank) => {
      const it = items[i]
      const g = () => (roll() + roll() + roll() - 1.5) / 1.5
      const cloud = { cx: g(), cy: g(), ca: a0 + g() * 16, seed: roll() }
      let best: Placed
      if (!rank) {
        const [w, h] = size(it, 5.7, 3.15, 2.45)
        best = { i, a: a0, x: 0, y: 0.06, yaw: 0, w, h, rank, stop: si, c: rgb(it.c), ...cloud }
        seen.push({ x: 0, y: 0.06 / STAND, w: w / STAND, h: h / STAND })
      } else {
        // Try many places and keep the one that reads best from the stop: seen whole, near if it's good, nothing hidden.
        let low = Infinity
        best = null!
        const near = (rank - 1) / Math.max(1, order.length - 1)
        const [w, h] = size(it, 3.4 - 1.5 * near, 2.5, 2.1)
        for (let n = 0; n < 70; n++) {
          const side = roll() < 0.5 ? -1 : 1
          const dz = 0.4 + roll() * (deep - 1.2)
          const d = STAND + dz
          const x = side * (1.55 + w / 2 + roll() * 0.5 * d)
          const y = clamp(FLOOR + 0.22 + h / 2 + roll() * roll() * 0.62 * d, FLOOR + 0.22 + h / 2, 4.4)
          const r = { x: x / d, y: y / d, w: w / d, h: h / d }
          let cost = 0
          for (const o of seen) {
            const ox = Math.min(r.x + r.w / 2, o.x + o.w / 2) - Math.max(r.x - r.w / 2, o.x - o.w / 2) + 0.022
            const oy = Math.min(r.y + r.h / 2, o.y + o.h / 2) - Math.max(r.y - r.h / 2, o.y - o.h / 2) + 0.022
            if (ox > 0 && oy > 0) cost += (ox * oy) / (r.w * r.h) * 3
          }
          cost += Math.max(0, Math.abs(r.x) + r.w / 2 - 0.62) * 5 + Math.max(0, r.y + r.h / 2 - 0.37) * 5 + Math.max(0, -(r.y - r.h / 2) - 0.27) * 3
          cost += (dz / deep) * (1 - near) * 0.5 + Math.abs(lean + side) * 0.12 + roll() * 0.08
          if (cost < low) {
            low = cost
            best = { i, a: a0 + dz, x, y, yaw: Math.atan2(x, d) * 0.72, w, h, rank, stop: si, c: rgb(it.c), ...cloud }
          }
        }
        lean = clamp(lean + Math.sign(best.x), -2, 2)
        const d = STAND + best.a - a0
        seen.push({ x: best.x / d, y: best.y / d, w: best.w / d, h: best.h / d })
      }
      where[i] = placed.length
      if (!rank) stop.main = placed.length
      placed.push(best)
    })
    stop.all = part.map((i) => where[i])
    return a0 + deep
  }

  // Seen from outside there's room for only a few years: the ones that start a stretch come first.
  const total = z + STAND
  const kept: number[] = []
  const starts = (a: number) => a === years[0].a || gaps.some((g) => a > g.to - 1 && a < g.to + 30)
  for (const y of [...years.filter((y) => starts(y.a)), ...years.filter((y) => !starts(y.a))]) {
    if (kept.some((a) => Math.abs(a - y.a) < total * 0.1)) continue
    kept.push(y.a)
    words.find((w) => w.gate && w.a === y.a)!.label = true
  }

  return { placed, stops, words, gaps, years, length: z + STAND, where }
}
