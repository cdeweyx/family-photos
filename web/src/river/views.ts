// Moving between books: what's kept, which way it's bound, and telling the room about it.
import type { Catalog } from '../core/types.ts'
import { bound, type Keep } from './binding.ts'
import { dye } from '../core/look.ts'
import { showable, timeline } from './groups.ts'
import type { Group } from './layout.ts'
import { signal } from '@preact/signals'
import { by, live, narrowed, tab, tell, type Tab, type Way } from './store.ts'

export const WAYS: { id: Way; one: string; all: string }[] = [
  { id: 'year', one: 'year', all: 'All years' },
  { id: 'person', one: 'person', all: 'Everyone' },
  { id: 'place', one: 'place', all: 'All places' },
  { id: 'tradition', one: 'tradition', all: 'All traditions' },
]
/** What's kept right now, by item id, so a saved change can bind the new catalog the same way. */
let only: Set<string> | null = null
const kept: Keep = (it) => !only || only.has(it.id)

/** The books for what's kept. Each gets its color from the whole set, so it's the same book however few pictures are in it. */
function books(cat: Catalog, way: Way, keep: Keep = kept): Group[] {
  if (way !== 'year') dye([...new Set(bound(cat, way).map((g) => g.band))])
  return bound(cat, way, keep)
}

/** Everything goes up and comes down in other books. */
export function bindBy(cat: Catalog, way: Way) {
  const s = live.space!, groups = books(cat, way)
  if (!groups.length) {
    tell(way === 'person' ? 'Nobody has been found in these yet.' : `None of these have a ${way} yet.`)
    s.settle()
    return false
  }
  instead.value = null
  if (tab.value !== 'time') openTab(cat, 'time')
  if (way === by.value && s.z.to < 0.5) { s.settle(); return true }
  s.bind(groups, () => { by.value = way })
  return true
}

export function openTab(cat: Catalog, t: Tab) {
  const s = live.space!, page = t !== 'time'
  const was = tab.value
  tab.value = t
  if (page) { if (s.open >= 0) { s.z.set(0); s.show(s.groups, { z: 0, instant: true }) } s.leave(); s.settle() } else if (was !== 'time') s.show(books(cat, by.value), { z: 0, instant: true })
}

/** When what's kept has no books the way they were, it goes by year. This is how they were, so it can go back. */
export const instead = signal<Way | null>(null)

/** Which pictures match, without moving any: they light up in the air while you type. */
export function light(cat: Catalog, keep: Keep | null): number {
  const s = live.space!
  if (!keep) { s.flock.lit = null; s.wake(); return 0 }
  const lit = Uint8Array.from(cat.items, (it, i) => Number(showable(it) && keep(it, i))), n = lit.reduce((a, v) => a + v, 0)
  s.flock.lit = n ? lit : null
  s.wake()
  return n
}
/** Only these, bound this way: everything's in the air already, so they come down and the rest stay up. When most of them have no book that way, they come down by year, which has a place for every one. */
export function bindOnly(cat: Catalog, way: Way, label: string, keep: Keep | null) {
  only = keep ? new Set(cat.items.filter((it, i) => showable(it) && keep(it, i)).map((it) => it.id)) : null
  let w = way, groups = books(cat, w)
  if (only && new Set(groups.flatMap((g) => g.items)).size < only.size * 0.6) groups = books(cat, (w = 'year'))
  const was = w !== way ? way : null
  live.space!.bind(groups, () => { by.value = w; narrowed.value = only ? { label, count: only.size } : null; live.space!.flock.lit = null; instead.value = was })
}

/** What's showing now, laid out again after a change. When its last picture is gone, that's everything. */
export function current(cat: Catalog): Group[] {
  const v = books(cat, by.value)
  if (v.length || !only) return v
  only = null
  narrowed.value = null
  return bound(cat, by.value)
}

/** Only these pictures stay in the books. The rest lift out and wait behind. */
export function narrow(cat: Catalog, label: string, keep: Keep) {
  const mine = new Set(cat.items.filter((it, i) => showable(it) && keep(it, i)).map((it) => it.id))
  if (!mine.size) return 0
  only = mine
  let groups = books(cat, by.value)
  if (!groups.length) { by.value = 'year'; groups = books(cat, 'year') }
  narrowed.value = { label, count: mine.size }
  live.space!.show(groups, { z: 0 })
  return mine.size
}
export function widen(cat: Catalog) {
  only = null
  const back = instead.value, s = live.space!
  instead.value = null
  if (back) return s.bind(books(cat, back), () => { by.value = back; narrowed.value = null; s.flock.lit = null })
  narrowed.value = null
  live.space!.show(books(cat, by.value), { z: 0 })
}
/** Every picture, by year, the way it opens. */
export function everythingBack(cat: Catalog) {
  const s = live.space!
  if (by.value === 'year') return widen(cat)
  only = null
  s.bind(books(cat, 'year'), () => { by.value = 'year'; narrowed.value = null; s.flock.lit = null })
}
/** Makes sure a picture is in one of the books before going to it. */
export function within(cat: Catalog, i: number) {
  const s = live.space!
  if (s.groupOf[i] >= 0) return
  only = null
  narrowed.value = null
  by.value = 'year'
  s.show(timeline(cat), { z: 0, instant: true })
}
