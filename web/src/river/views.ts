// Moving between books: what's kept, which way it's bound, and telling the room about it.
import type { Catalog } from '../core/types.ts'
import { bound, type Keep } from './binding.ts'
import { dye } from '../core/look.ts'
import { captionOf, showable } from './groups.ts'
import { bandsOf, cover, frontOf, type Group } from './layout.ts'
import { signal } from '@preact/signals'
import { by, live, narrowed, tell, type Way } from './store.ts'

export const WAYS: { id: Way; one: string; all: string }[] = [
  { id: 'year', one: 'Year', all: 'All Years' },
  { id: 'person', one: 'Person', all: 'Everyone' },
  { id: 'place', one: 'Place', all: 'All Places' },
  { id: 'tradition', one: 'Occasion', all: 'All Occasions' },
]
/** What's kept right now, by item id, so a saved change can bind the new catalog the same way. */
let only: Set<string> | null = null
const kept: Keep = (it) => !only || only.has(it.id)
/** Of those, the ones that plainly show what was asked for. Their best goes on the front of each book. */
let plain: Set<string> | null = null

/** The picture on the front of a book leads its moment inside too, with its own words under it. */
export function led(cat: Catalog, groups: Group[]): Group[] {
  const out = [...groups]
  for (const b of bandsOf(groups)) {
    const f = frontOf(cat.items, b.groups, b.items), n = groups.findIndex((g) => g.band === b.band && g.items.includes(f)), m = cat.moments.find((m) => f >= m.from && f < m.to)
    if (n >= 0 && m && groups[n].hero !== f) out[n] = { ...groups[n], hero: f, label: captionOf(cat.items[f], m) }
  }
  return out
}
/** The books for what's kept. Each gets its color from the whole set, so it's the same book however few pictures are in it. */
export function books(cat: Catalog, way: Way, keep: Keep = kept): Group[] {
  if (way !== 'year') dye([...new Set(bound(cat, way).map((g) => g.band))])
  const groups = bound(cat, way, keep), books = new Map<string, number[]>()
  if (!plain?.size) return led(cat, groups)
  for (const g of groups) books.set(g.band, [...(books.get(g.band) ?? []), ...g.items.filter((i) => { const it = cat.items[i]; return plain!.has(it.id) && !it.dmg && it.star !== -1 })])
  return led(cat, groups.map((g) => { const l = books.get(g.band)!, still = l.filter((i) => cat.items[i].k === 'p'); return { ...g, about: new Set(l), ...(g.front === undefined && l.length && { front: cover(cat.items, still.length ? still : l) }) } }))
}

/** What's kept and how it's bound, small enough to go in the browser's history, so a reload finds the same books. */
export interface Shelved { way: Way; label?: string; only?: string[]; plain?: string[]; instead?: Way }
export const shelved = (): Shelved => ({ way: by.value, ...(only && narrowed.value && { label: narrowed.value.label, only: [...only], ...(plain && { plain: [...plain] }), ...(instead.value && { instead: instead.value }) }) })
/** Those same books again, or nothing if there are none any more. */
export function unshelve(cat: Catalog, was: Shelved): Group[] | null {
  if (!WAYS.some((w) => w.id === was.way)) return null
  only = was.only ? new Set(was.only) : null
  plain = was.plain ? new Set(was.plain) : null
  const groups = books(cat, was.way)
  if (!groups.length) { only = plain = null; return null }
  by.value = was.way
  narrowed.value = only ? { label: was.label ?? '', count: only.size } : null
  instead.value = was.instead ?? null
  return groups
}

/** Everything goes up and comes down in other books. */
export function bindBy(cat: Catalog, way: Way) {
  const s = live.space!, groups = books(cat, way)
  if (!groups.length) {
    tell(way === 'person' ? 'None of these have anyone with a name yet.' : `None of these have a ${way} yet.`)
    s.settle()
    return false
  }
  instead.value = null
  if (way === by.value && s.z.to < 0.5) { s.settle(); return true }
  s.bind(groups, () => { by.value = way })
  return true
}

/** When what's kept has no books the way they were, it goes by year. This is how they were, so it can go back. */
export const instead = signal<Way | null>(null)

/** Which pictures match, without moving any: they light up in the air while you type. With an `order`, the first ones sit nearest the middle. */
export function light(cat: Catalog, keep: Keep | null, order?: number[]): number {
  const s = live.space!
  if (!keep) { s.flock.light(null); s.wake(); return 0 }
  const lit = Uint8Array.from(cat.items, (it, i) => Number(showable(it) && keep(it, i))), n = lit.reduce((a, v) => a + v, 0)
  s.flock.light(n ? lit : null, order)
  s.wake()
  return n
}
/** Only these, bound this way: everything's in the air already, so they come down and the rest stay up. When most of them have no book that way, they come down by year, which has a place for every one. */
export function bindOnly(cat: Catalog, way: Way, label: string, keep: Keep | null, first: Set<string> | null = null) {
  plain = first
  only = keep ? new Set(cat.items.filter((it, i) => showable(it) && keep(it, i)).map((it) => it.id)) : null
  let w = way, groups = books(cat, w)
  if (only && new Set(groups.flatMap((g) => g.items)).size < only.size * 0.6) groups = books(cat, (w = 'year'))
  const was = w !== way ? way : null
  live.space!.bind(groups, () => { by.value = w; narrowed.value = only ? { label, count: only.size } : null; live.space!.flock.light(null); instead.value = was })
}

/** What's showing now, laid out again after a change. When its last picture is gone, that's everything. */
export function current(cat: Catalog): Group[] {
  const v = books(cat, by.value)
  if (v.length || !only) return v
  only = plain = null
  narrowed.value = null
  return books(cat, by.value)
}

export function widen(cat: Catalog) {
  only = plain = null
  const back = instead.value, s = live.space!
  instead.value = null
  if (back) return s.bind(books(cat, back), () => { by.value = back; narrowed.value = null; s.flock.light(null) })
  narrowed.value = null
  live.space!.show(books(cat, by.value), { z: 0 })
}
/** Every picture, by year, the way it opens. */
export function everythingBack(cat: Catalog) {
  const s = live.space!
  if (by.value === 'year') return widen(cat)
  only = plain = null
  s.bind(books(cat, 'year'), () => { by.value = 'year'; narrowed.value = null; s.flock.light(null) })
}
