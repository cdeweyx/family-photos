import type { Catalog, Item, Moment } from '../core/types.ts'
import { say, yearOf } from '../core/time.ts'
import type { Group } from './layout.ts'

export const showable = (it: Item) => !it.dup && !it.bad && !it.hidden

const placed = new WeakMap<Moment[], Map<string, number>>()
/** The one year each moment is filed under. When a date could be several years, it stays with its neighbors. The date itself still says it's a guess. */
export function filed(ms: Moment[]): Map<string, number> {
  let out = placed.get(ms)
  if (out) return out
  out = new Map()
  let was = -Infinity
  for (const m of ms) {
    const a = yearOf(m.t), b = yearOf(m.t2)
    let y = yearOf((m.t + m.t2) / 2)
    if (a !== b && was >= a && was <= b) y = was
    y = Math.min(b, Math.max(y, was))
    out.set(m.id, y)
    was = y
  }
  placed.set(ms, out)
  return out
}
export function momentTitle(cat: Catalog, m: Moment): string {
  return m.title ?? cat.items.find((i) => i.id === m.hero)?.name ?? ''
}

/** Years between two headings, when nothing in the whole archive falls in them. */
export function gapBetween(cat: Catalog, a: number, b: number): Group['gap'] {
  if (b - a < 2) return
  for (const y of filed(cat.moments).values()) if (y > a && y < b) return
  const known = cat.gaps.filter((g) => g.year > a && g.year < b)
  if (!known.some((g) => g.folders) && b - a < 5) return
  return { label: a + 1 === b - 1 ? String(a + 1) : `${a + 1} to ${b - 1}`, sub: 'No pictures yet', wide: b - a > 5 ? 1 : 0.5 }
}

/** The whole archive, moment by moment. */
export function timeline(cat: Catalog, only?: (it: Item, i: number) => boolean): Group[] {
  const out: Group[] = []
  const years = filed(cat.moments)
  let last = 0
  cat.moments.forEach((m) => {
    const list: number[] = []
    for (let i = m.from; i < m.to; i++) if (showable(cat.items[i]) && (!only || only(cat.items[i], i))) list.push(i)
    if (!list.length) return
    let hero = list.find((i) => cat.items[i].id === m.hero) ?? -1
    if (hero < 0) hero = list.reduce((a, b) => (cat.items[b].q > cat.items[a].q ? b : a))
    const it = cat.items[m.from]
    const y = years.get(m.id)!
    const gap = last && y !== last ? gapBetween(cat, last, y) : undefined
    last = y
    out.push({ key: m.id, items: list, hero, label: m.title ?? cat.items[hero].name ?? '', sub: say(it.d.split('T')[0], m.conf), band: String(y), ...(gap && { gap }) })
  })
  return out
}
