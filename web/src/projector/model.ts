import type { Catalog, Item, Moment } from '../core/types.ts'
import { smooth } from '../core/spring.ts'
import { yearOf } from '../core/time.ts'

/** The whole life as one line of slots: a picture, a scene, or one empty slot where years are missing. */
export interface Block { a: number; b: number; year: number; m: Moment }
export interface Year { a: number; b: number; year: number }
export interface Life {
  items: Item[]
  /** Catalog index for each slot, or -1 for an empty one. */
  at: Int32Array
  year: Int32Array
  n: number
  blocks: Block[]
  blockOf: Int32Array
  years: Year[]
  yearAt: Int32Array
  /** best[k][b] is the best picture among slots b*2^k up to (b+1)*2^k. */
  best: Int32Array[]
  aspect: Float32Array
  lum: Float32Array
  gaps: Map<number, [number, number]>
}
const EMPTY_YEARS = 4

export function buildLife(cat: Catalog): Life {
  const { items } = cat
  const at: number[] = [], year: number[] = [], blockOf: number[] = [], yearAt: number[] = []
  const blocks: Block[] = [], years: Year[] = []
  const gaps = new Map<number, [number, number]>()
  for (const m of cat.moments) {
    const keep: number[] = []
    for (let i = m.from; i < m.to; i++) if (!items[i].dup && !items[i].bad && !items[i].hidden) keep.push(i)
    if (!keep.length) continue
    const mid = (i: number) => (items[i].t + items[i].t2) / 2
    const y = yearOf(mid(keep[0]))
    const last = years[years.length - 1]
    if (last && y - last.year >= EMPTY_YEARS) {
      gaps.set(at.length, [last.year + 1, y - 1])
      at.push(-1); year.push(last.year); blockOf.push(-1); yearAt.push(-1)
    }
    let now = years[years.length - 1]
    if (!now || y > now.year) years.push((now = { a: at.length, b: at.length, year: y }))
    const b: Block = { a: at.length, b: at.length + keep.length, year: now.year, m }
    for (const i of keep) {
      at.push(i); year.push(now.year); blockOf.push(blocks.length); yearAt.push(years.length - 1)
    }
    now.b = at.length
    blocks.push(b)
  }
  const n = at.length
  const score = (s: number) => {
    const it = items[at[s]]
    return it ? it.q * (it.w >= it.h ? 1 : 0.8) : -1
  }
  const best: Int32Array[] = [Int32Array.from({ length: n }, (_, i) => i)]
  while (best[best.length - 1].length > 4) {
    const under = best[best.length - 1]
    best.push(Int32Array.from({ length: Math.ceil(under.length / 2) }, (_, b) => {
      const l = under[b * 2], r = under[b * 2 + 1]
      return r === undefined || score(l) >= score(r) ? l : r
    }))
  }
  const aspect = Float32Array.from(at, (i) => (i < 0 ? 1.5 : items[i].w / items[i].h))
  const lum = Float32Array.from(at, (i) => {
    if (i < 0) return 0.2
    const c = parseInt(items[i].c, 16)
    const f = (x: number) => Math.pow((x & 255) / 255, 2.2)
    return 0.21 * f(c >> 16) + 0.72 * f(c >> 8) + 0.07 * f(c)
  })
  return { items, at: Int32Array.from(at), year: Int32Array.from(year), n, blocks, blockOf: Int32Array.from(blockOf), years, yearAt: Int32Array.from(yearAt), best, aspect, lum, gaps }
}

/** The best photo between two slots for the opening: good, wide, and with a face you can see if there is one. */
export async function pickBest(life: Life, from: number, to: number): Promise<number> {
  const list: { s: number; v: number }[] = []
  for (let s = Math.max(0, from); s < Math.min(life.n, to); s++) {
    const it = life.items[life.at[s]]
    if (it?.k === 'p') list.push({ s, v: it.q * (it.w > it.h ? 1 : 0.6) * (life.lum[s] < 0.03 ? 0.5 : 1) })
  }
  const top = list.sort((a, b) => b.v - a.v).slice(0, 28)
  const faces = Promise.all(top.map(async (c) => {
    const res = await fetch(`/lib/analysis/vision/${life.items[life.at[c.s]].id}.json`).catch(() => null)
    if (!res?.ok) return
    const found = ((await res.json()) as { faces?: { box: number[]; conf?: number }[] }).faces ?? []
    const tall = Math.max(0, ...found.filter((f) => (f.conf ?? 1) > 0.55).map((f) => f.box[3]))
    c.v *= 1 + smooth(0.06, 0.2, tall)
  })).catch(() => {})
  await Promise.race([faces, new Promise((r) => setTimeout(r, 900))])
  return top.reduce((a, b) => (b.v > a.v ? b : a), top[0] ?? { s: from, v: 0 }).s
}
