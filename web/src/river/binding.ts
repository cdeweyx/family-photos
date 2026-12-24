// The same pictures, bound into different books: one for every year, person, place or occasion. In the code and the catalog an occasion is still a `tradition`.
import type { Catalog, Item, Person } from '../core/types.ts'
import { showable, timeline } from './groups.ts'
import type { Group } from './layout.ts'
import { nameOf } from './people.ts'

/** What there's a book for each of. */
export type Way = 'year' | 'person' | 'place' | 'tradition'
export type Keep = (it: Item, i: number) => boolean

/** Who a picture belongs to: whoever's face is largest in it. A person needs a few pictures before they get a book. */
function peoplesBooks(cat: Catalog) {
  const size = new Map<string, { who: string; big: number }>()
  for (const p of cat.people) for (const f of p.faces) {
    const big = f.box[2] * f.box[3], was = size.get(f.item)
    if (!was || big > was.big) size.set(f.item, { who: p.id, big })
  }
  const mine = new Map<string, string[]>()
  for (const [item, { who }] of size) mine.set(who, [...(mine.get(who) ?? []), item])
  return cat.people.filter((p) => (mine.get(p.id)?.length ?? 0) >= (p.name ? 3 : 10))
    .sort((a, b) => Number(!!b.name) - Number(!!a.name) || mine.get(b.id)!.length - mine.get(a.id)!.length)
    .slice(0, 14).map((p) => ({ key: p.id, label: nameOf(p), items: mine.get(p.id)!, ...portrait(cat, p, new Set(mine.get(p.id))) }))
}
/** A film's own picture is one moment of it. A face found at that moment is really in it. */
const still = (f: Person['faces'][0], it: Item) => f.t !== undefined && it.pt !== undefined && Math.abs(f.t - it.pt) < 0.1
/** The clearest look at someone, and how much to leave out around it so the window of their book is about them. */
export function portrait(cat: Catalog, p: Person, mine: Set<string>): { front?: string; crop?: Group['crop']; round?: Group['crop'] } {
  const of = (f: Person['faces'][0]) => { const it = byId(cat, f.item); return !it || !mine.has(it.id) || it.dmg || (it.k === 's' && !still(f, it)) ? -1 : (it.k === 's' ? -0.9 : 0) + 1 + (f.q ?? 0) + Math.min(0.5, f.box[3] * 1.6) + (f.id === p.hero ? 0.35 : 0) + Math.max(0, it.star ?? 0) * 0.05 }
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
export const placeName = (cat: Catalog, label: string) => { const short = label.split(',')[0]; return cat.places?.some((p) => p.label !== label && p.label.split(',')[0].startsWith(short + ' ')) ? short + ' State' : short }
/** Every picture goes in one book. Ones with no book this way stay in the air behind the others. */
export function bound(cat: Catalog, way: Way, keep: Keep = () => true): Group[] {
  if (way === 'year') return timeline(cat, keep)
  const index = new Map(cat.items.map((it, i) => [it.id, i])), taken = new Set<number>()
  const books: { key: string; label: string; items: string[]; front?: string; crop?: Group['crop'] }[] = way === 'person' ? peoplesBooks(cat) : (way === 'place' ? cat.places?.map((p) => ({ ...p, label: placeName(cat, p.label) })) : cat.traditions) ?? []
  return books.flatMap((b) => {
    const mine = new Set(b.items.map((id) => index.get(id)).filter((i): i is number => i !== undefined && !taken.has(i) && showable(cat.items[i]) && keep(cat.items[i], i)))
    mine.forEach((i) => taken.add(i))
    return timeline(cat, (_, i) => mine.has(i)).map((g) => ({ ...g, gap: undefined, key: b.key + g.key, band: `${b.key}|${b.label}`, ...(b.front && { front: index.get(b.front), crop: b.crop }) }))
  })
}

