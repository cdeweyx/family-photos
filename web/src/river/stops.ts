// What Play stops at in one album, and for how long. Pure functions, so they can be tested without a screen.
import { clamp, smooth } from '../core/spring.ts'
import type { Item } from '../core/types.ts'
import type { Line } from './said.ts'
import type { Group } from './layout.ts'

/** Seconds a photo stays. */
export const HOLD = 5.4
/** A film stays about this long, and never cuts anyone off for the sake of a second or two. */
const FILM = 14, LEAST = 9, MOST = 20

const MANY = 20

export const worth = (it: Item) => it.q + (it.face ?? 0) * 0.5 + Math.max(0, it.star ?? 0) * 0.2 + (it.loved ? 2 : 0) + (it.pl ? 1 : 0)
/** One marked as weak or too damaged is never on a cover, and never stops here either. */
export const fit = (it: Item) => it.star !== -1 && !it.dmg

/** The picture on the cover first, since that's the one that comes out of it. Then the rest in order, from the first moment to the last. */
export function stopsOf(items: Item[], groups: Group[], front: number): number[] {
  const all = groups.flatMap((g) => g.items), chosen = all.filter((i) => (items[i].pl || items[i].loved) && fit(items[i]))
  let list = chosen
  // A person can be in half of everything. Twenty from all along the way are enough for one sitting.
  if (chosen.length > MANY) list = Array.from({ length: MANY }, (_, n) => chosen.slice(Math.floor((n * chosen.length) / MANY), Math.floor(((n + 1) * chosen.length) / MANY)).reduce((a, b) => (worth(items[b]) > worth(items[a]) ? b : a)))
  if (chosen.length < Math.min(6, all.length)) {
    // Nobody has been through this one by eye: the best of each moment, and a second only when there's room for it.
    const most = Math.min(14, Math.max(10, Math.round(Math.sqrt(all.length) * 0.8)))
    const best = (n: number) => groups.map((g) => [...g.items].filter((i) => fit(items[i]) && worth(items[i]) > 0.2).sort((a, b) => worth(items[b]) - worth(items[a]))[n]).filter((i): i is number => i !== undefined)
    const near = (i: number, l: number[]) => l.some((j) => { const a = items[i], b = items[j]; return a.k === 's' ? a.v === b.v && Math.abs((a.at ?? a.a!) - (b.at ?? b.a!)) < 90 : a.d.includes('T') && Math.abs(a.t - b.t) * 1440 < 2 })
    list = [...chosen]
    for (const n of [0, 1, 2]) for (const i of best(n).sort((a, b) => worth(items[b]) - worth(items[a]))) if (list.length < most && !list.includes(i) && !near(i, list)) list.push(i)
  }
  const place = new Map(all.map((i, n) => [i, n]))
  list = list.filter((i) => i !== front).sort((a, b) => place.get(a)! - place.get(b)!)
  // It ends on a good one.
  while (list.length > 4 && !items[list.at(-1)!].pl && worth(items[list.at(-1)!]) < 0.45) list.pop()
  return [front, ...list]
}

/** Films begin at their best frame, or a little before it when there'd be nothing left to see. The one on a cover begins at the very frame that's in the window. */
export const startOf = (it: Item, front = false) => front && it.pt !== undefined && it.b! - it.pt >= 5 ? it.pt : Math.min(it.pt ?? it.a!, Math.max(it.a!, it.b! - FILM))
/** Opened by hand, a film begins at its still, so the picture you touched simply starts to move. With only a few seconds left there, it begins at the top. */
export const opensAt = (it: Item) => it.pt !== undefined && it.b! - it.pt > 8 ? it.pt : it.a!
/** Whether that's another shot than the still. */
export const cuts = (it: Item, from: number) => it.pt === undefined || Math.abs(from - it.pt) > 0.5
/** How a film takes over from its still, `t` seconds after its first frame: how much of it covers the still, and how bright it is. Another shot never mixes with the still: the picture goes dark and the film comes up out of it, like a projector starting. */
export const lamp = (t: number, cut: boolean, quick = 0.14): [cover: number, light: number] => (cut ? [clamp(t / 0.2, 0, 1), smooth(0.24, 0.62, t)] : [clamp(t / quick, 0, 1), 1])
/** Where a film stops: at a breath in what's being said, if there's one near enough. */
export function endOf(it: Item, from: number, lines: Line[]): number {
  const last = it.b! - 0.1
  if (last - from <= FILM + 3) return last
  const said = lines.filter((l) => l[1] > from).sort((a, b) => a[0] - b[0])
  let best = from + FILM, far = Infinity, until = from
  for (let n = 0; n <= said.length; n++) {
    const quiet = until, next = said[n]?.[0] ?? Infinity
    // A gap to stop in, a moment after the last word.
    const at = Math.max(from + LEAST, Math.min(Math.max(quiet + 0.5, from + FILM), next - 0.15))
    if (at >= quiet + 0.25 && at <= next && at <= from + MOST && Math.abs(at - from - FILM) < far) { far = Math.abs(at - from - FILM); best = at }
    if (said[n]) until = Math.max(until, said[n][1])
  }
  return Math.min(last, best)
}
