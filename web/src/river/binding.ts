// The same pictures, bound into different books: one for every year, person, place or occasion. In the code and the catalog an occasion is still a `tradition`.
import type { Catalog, Item, Person } from '../core/types.ts'
import { showable, timeline } from './groups.ts'
import type { Group } from './layout.ts'

/** What there's a book for each of. */
export type Way = 'year' | 'person' | 'place' | 'tradition'
export type Keep = (it: Item, i: number) => boolean

/** A folder of photos may have dates but no names, places or occasions. */
export function available(cat: Catalog) {
  const person = cat.people.some((p) => p.name && p.faces.length)
  const place = !!cat.places?.some((p) => p.items.length)
  const tradition = !!cat.traditions?.some((p) => p.items.length)
  const search = person || place || tradition || cat.moments.some((m) => m.title) ||
    cat.items.some((i) => i.d || i.name || i.cap || i.tags?.length || i.story || i.said || i.notes?.length || i.loved || i.k === 's')
  return { year: true, person, place, tradition, search }
}

/** The people the family has named. Everyone else the computer found stays in the data, and is never shown as a person. */
export const named = (cat: Catalog) => cat.people.filter((p): p is Person & { name: string } => !!p.name)
/** Who a picture belongs to: whoever has the largest face in it, of the people with a name. */
function peoplesBooks(cat: Catalog) {
  const people = named(cat)
  const size = new Map<string, { who: string; big: number }>()
  for (const p of people) for (const f of p.faces) {
    const big = f.box[2] * f.box[3], was = size.get(f.item)
    if (!was || big > was.big) size.set(f.item, { who: p.id, big })
  }
  const mine = new Map<string, string[]>()
  for (const [item, { who }] of size) mine.set(who, [...(mine.get(who) ?? []), item])
  return people.filter((p) => mine.has(p.id)).sort((a, b) => mine.get(b.id)!.length - mine.get(a.id)!.length)
    .map((p) => ({ key: p.id, label: p.name, items: mine.get(p.id)!, ...portrait(cat, p, new Set(mine.get(p.id))) }))
}
/** A film's own picture is one moment of it. A face found at that moment is really in it. */
const still = (f: Person['faces'][0], it: Item) => f.t !== undefined && it.pt !== undefined && Math.abs(f.t - it.pt) < 0.1
/** How far a face is from the middle of its window, when the edge of the picture is in the way. */
const aside = (f: Person['faces'][0], it: Item) => { const [x, , w, h] = f.box, wide = Math.min(1, (Math.min(1, Math.max(h * 2.7, 0.34)) * it.h) / it.w), cx = x + w / 2; return Math.max(0, wide / 2 - cx, cx + wide / 2 - 1) / wide * 1.6 }
/** The clearest look at someone, and how much to leave out around it so the window of their book is about them. */
export function portrait(cat: Catalog, p: Person, mine: Set<string>): { front?: string; crop?: Group['crop']; round?: Group['crop'] } {
  const of = (f: Person['faces'][0]) => { const it = byId(cat, f.item); return !it || !mine.has(it.id) || it.dmg || (it.k === 's' && !still(f, it)) ? -1 : (it.k === 's' ? -0.9 : 0) + 1 + (f.q ?? 0) + Math.min(0.5, f.box[3] * 1.6) + (f.item === p.front ? 9 : 0) + (f.id === p.hero ? 0.35 : 0) + Math.max(0, it.star ?? 0) * 0.05 - aside(f, it) }
  const f = [...p.faces].sort((a, b) => of(b) - of(a))[0], it = f && byId(cat, f.item)
  if (!f || !it || of(f) < 0) return {}
  // A window about three faces tall, never past the edge of the picture.
  const [x, y, w, h] = f.box, tall = Math.min(1, Math.max(h * 2.7, 0.34)), wide = Math.min(1, (tall * it.h) / it.w), cx = x + w / 2, cy = y + h * 0.62
  const l = Math.min(1 - wide, Math.max(0, cx - wide / 2)), t = Math.min(1 - tall, Math.max(0, cy - tall / 2))
  // For a marble: a square with the face in the middle of it, as wide as the picture allows.
  const wideOf = it.w / it.h, side = Math.max(h * 1.45, Math.min(Math.max(h * 2.3, 0.3), 2 * Math.min(cx, 1 - cx) * wideOf, 2 * Math.min(y + h * 0.5, 1 - y - h * 0.5))), sw = Math.min(1, side / wideOf), sh = Math.min(1, side)
  const rl = Math.min(1 - sw, Math.max(0, cx - sw / 2)), rt = Math.min(1 - sh, Math.max(0, y + h * 0.5 - sh / 2))
  return { round: [rl, rt, 1 - rl - sw, 1 - rt - sh], front: it.id, crop: [l, t, 1 - l - wide, 1 - t - tall] }
}
const ids = new WeakMap<Item[], Map<string, Item>>()
const byId = (cat: Catalog, id: string) => { let m = ids.get(cat.items); if (!m) ids.set(cat.items, (m = new Map(cat.items.map((it) => [it.id, it])))); return m.get(id) }
/** A place without its state after it. A state with the same name as a city in it says so. */
export const placeName = (cat: Catalog, label: string) => { const short = label.split(',')[0]; return cat.places?.some((p) => p.label !== label && p.label.split(',')[0].startsWith(short + ' ')) ? short + ' State' : short.replace(/ National Park$/, '') }
/** The pictures whose own words name an occasion: a bat for baseball, not whoever was there. */
export function pictured(cat: Catalog, label: string, list: number[]) {
  const word = label.toLowerCase().replace(/^(the|on) /, '').replace(/s$/, '')
  return list.filter((i) => cat.items[i].k === 'p' && (cat.items[i].cap ?? '').toLowerCase().replace(/baseball (cap|hat)/g, '').includes(word))
}
/** Every picture goes in one book. Ones with no book this way stay in the air behind the others. */
export function bound(cat: Catalog, way: Way, keep: Keep = () => true): Group[] {
  if (way === 'year') return timeline(cat, keep)
  const index = new Map(cat.items.map((it, i) => [it.id, i])), taken = new Set<number>()
  const books: { key: string; label: string; items: string[]; front?: string; crop?: Group['crop'] }[] = way === 'person' ? peoplesBooks(cat) : (way === 'place' ? cat.places?.map((p) => ({ ...p, label: placeName(cat, p.label) })) : cat.traditions) ?? []
  return books.flatMap((b) => {
    const mine = new Set(b.items.map((id) => index.get(id)).filter((i): i is number => i !== undefined && !taken.has(i) && showable(cat.items[i]) && keep(cat.items[i], i)))
    mine.forEach((i) => taken.add(i))
    const about = way === 'tradition' ? new Set(pictured(cat, b.label, [...mine])) : undefined
    return timeline(cat, (_, i) => mine.has(i)).map((g) => ({ ...g, gap: undefined, ...(about && { about }), key: b.key + g.key, band: `${b.key}|${b.label}`, ...(b.front && { front: index.get(b.front), crop: b.crop }) }))
  })
}

