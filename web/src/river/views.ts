// The different ways to arrange the same pictures.
import type { Catalog, Item, LaneData } from '../core/types.ts'
import { showable, timeline } from './groups.ts'
import type { Group, Lane } from './layout.ts'
import { live, narrowed, tab, type Tab } from './store.ts'

/** Each lane becomes a run of moments, so zooming into Christmas keeps you in Christmases. */
export function laneGroups(cat: Catalog, list: LaneData[]): { groups: Group[]; lanes: Lane[] } {
  const taken = new Set<number>()
  const index = new Map(cat.items.map((it, i) => [it.id, i]))
  const lanes: Lane[] = []
  for (const l of list) {
    const mine = new Set(l.items.map((id) => index.get(id)).filter((i): i is number => i !== undefined && !taken.has(i) && showable(cat.items[i])))
    if (!mine.size) continue
    mine.forEach((i) => taken.add(i))
    const groups = timeline(cat, (_, i) => mine.has(i)).map((g) => ({ ...g, gap: undefined, key: l.key + g.key, band: `${l.key}|${g.band}` }))
    lanes.push({ key: l.key, label: l.label, sub: l.sub, groups })
  }
  return { lanes, groups: lanes.flatMap((l) => l.groups) }
}

/** How the pictures are arranged right now, so a saved change can arrange the new catalog the same way. */
type View = (cat: Catalog) => { groups: Group[]; lanes?: Lane[] | null }
export const view: { now: View } = { now: (cat) => ({ groups: timeline(cat) }) }
const whole: View = (cat) => ({ groups: timeline(cat) })

export function openTab(cat: Catalog, t: Tab, at?: number) {
  const s = live.space!
  tab.value = t
  narrowed.value = null
  if (t === 'places' || t === 'traditions') {
    const mine: View = (c) => laneGroups(c, (t === 'places' ? c.places : c.traditions) ?? [])
    const v = mine(cat)
    if (v.groups.length) { view.now = mine; return s.show(v.groups, { z: 0, lanes: v.lanes, at }) }
  }
  view.now = whole
  const page = t === 'people' || t === 'age'
  s.show(timeline(cat), { z: t === 'time' ? undefined : 0, at, instant: page && s.open >= 0 })
  if (page) s.leave()
}

/** What's showing now, laid out again after a change. When its last picture is gone, that's everything. */
export function current(cat: Catalog) {
  const v = view.now(cat)
  if (v.groups.length || !narrowed.value) return v
  narrowed.value = null
  view.now = whole
  return whole(cat)
}

/** Only these pictures, still in time order. */
export function narrow(cat: Catalog, label: string, keep: (it: Item, i: number) => boolean, opts: { z?: number } = {}) {
  const groups = timeline(cat, keep)
  const count = groups.reduce((a, g) => a + g.items.length, 0)
  if (!count) return 0
  narrowed.value = { label, count }
  // The same pictures after a change, even if they've moved to another year.
  const mine = new Set(groups.flatMap((g) => g.items.map((i) => cat.items[i].id)))
  view.now = (c) => ({ groups: timeline(c, (it) => mine.has(it.id)) })
  live.space!.show(groups, { z: opts.z ?? 0 })
  return count
}
export function widen(cat: Catalog) {
  narrowed.value = null
  view.now = whole
  const s = live.space!
  s.show(timeline(cat), { at: s.order.length ? s.centerItem() : 0 })
}
