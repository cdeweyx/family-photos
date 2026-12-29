// Where every picture sits at each closeness. Pure functions, so they can be tested without a screen.
// Left to right is always time. From far away every year is a box on a shelf. Closer, the box is open and everything in it is laid out beside it.
import type { Item } from '../core/types.ts'
import { ILLUSTRATED, plume, rnd } from './air.ts'

export interface Group {
  /** The picture for the front of its book, when that's been chosen, and how much of each edge its window leaves out. */
  front?: number
  crop?: [number, number, number, number]
  key: string
  /** The ones that plainly show what the book is about, or what was looked for. They're the large ones. */
  about?: Set<number>
  /** Item numbers, in time order. */
  items: number[]
  hero: number
  label: string
  /** Groups with the same band share a heading when small (a year, a person). */
  band: string
  /** Years just before this group that have no pictures at all. `wide` is 0 to 1. */
  gap?: { label: string; sub: string; wide: number }
}
/** The picture on the front of a book: one chosen for it, or the best there is. */
export const frontOf = (items: Item[], groups: Group[], list: number[]) => groups[0]?.front !== undefined && list.includes(groups[0].front) ? groups[0].front : cover(items, list)
export interface Layout {
  /** A typical picture's size here, which sets how fast zooming feels. */
  unit: number
  width: number
  /** Center x, center y (0 is the middle of the stage), width, height. */
  rect: Float32Array
  alpha: Float32Array
  /** Every year's box, in order: the colored part with its number on it. */
  boxes?: Box[]
  /** Where each group's words go: left, top, width. */
  words?: Float32Array
  /** With everything in view: the boards the boxes stand on, and what an empty stretch says. */
  boards?: { y: number; thick: number; say?: string; x?: number }[]
  /** With everything in view: each print's depth and its three tilts. */
  pose?: Float32Array
  /** The few in each column that are large enough to look at from here. */
  lead?: Uint8Array
  /** The ledge the books stand on. */
  floor?: number
}
export interface Box {
  /** Which book this is. Two can have the same title. */
  id: string
  text: string
  /** Left, width, top of the lid, top and height of the colored face. The picture on the front is between the lid and the face. */
  x: number; w: number; lid: number; y: number; h: number
  /** How thick the lid is, the space around the number, and the number's height. */
  cap: number; pad: number; num: number
  /** How thick the book is, and how many pictures are in it. */
  thick?: number; count?: number
}
export interface Stage { w: number; h: number; pad: number; /** Room kept clear over the highest column. */ head?: number; /** How far the ledge stands over the foot of it. */ lift?: number; /** A phone on its side, however narrow. */ low?: boolean }

/** The white border around a print: left, top, right, bottom, as shares of the picture's size. Thinner on a phone. */
export const rim = (_?: Item): [number, number, number, number] => (slim ? [0.0154, 0.0154, 0.0154, 0.0154] : [0.028, 0.028, 0.028, 0.028])
let slim = false

const blank = (n: number) => ({ rect: new Float32Array(n * 4), alpha: new Float32Array(n) })
const put = (l: { rect: Float32Array; alpha: Float32Array }, i: number, x: number, y: number, w: number, h: number, a = 1) => {
  l.rect[i * 4] = x
  l.rect[i * 4 + 1] = y
  l.rect[i * 4 + 2] = w
  l.rect[i * 4 + 3] = h
  l.alpha[i] = a
}
const aspect = (it: Item) => Math.min(2.4, Math.max(0.5, it.w / it.h))
/** Width over height of a picture with its border around it. */
const outer = (it: Item) => {
  const a = aspect(it), g = Math.sqrt(a), [l, t, r, b] = rim(it)
  return (a + (l + r) * g) / (1 + (t + b) * g)
}
/** Puts a picture down by the outside of its border: left, top, width. Returns the height it takes. */
function hold(out: { rect: Float32Array; alpha: Float32Array }, items: Item[], i: number, x: number, y: number, w: number): number {
  const a = aspect(items[i]), g = Math.sqrt(a), [l, t, r, b] = rim(items[i])
  const k = w / (a + (l + r) * g)
  put(out, i, x + (l * g + a / 2) * k, y + (t * g + 0.5) * k, a * k, k)
  return (1 + (t + b) * g) * k
}

/** How much a picture deserves to be large. Ones picked by eye come first, in the order they were picked. */
export const worth = (it: Item) => it.q + (it.face ?? 0) * 0.5 + Math.max(0, it.star ?? 0) * 2 - (it.dmg ? 1 : 0) - (it.star === -1 ? 1 : 0)
const best = (items: Item[], list: number[]) => list.reduce((a, b) => (worth(items[b]) > worth(items[a]) ? b : a))
/** Everything a picture stands for waits behind it. */
function behind(out: Layout, list: number[], front: number) {
  const f = front * 4
  for (const i of list) if (i !== front) put(out, i, out.rect[f], out.rect[f + 1], out.rect[f + 2] * 0.5, out.rect[f + 3] * 0.5, 0)
}
/** How far across the screen a picture of this moment comes to rest, with the whole moment in the middle if it fits. */
export function restAt({ rect, alpha }: Layout, moment: number[], i: number, W: number): number {
  let x0 = Infinity, x1 = -Infinity
  for (const j of moment) if (alpha[j] > 0) { x0 = Math.min(x0, rect[j * 4] - rect[j * 4 + 2] / 2); x1 = Math.max(x1, rect[j * 4] + rect[j * 4 + 2] / 2) }
  // A moment with nothing worth showing large waits behind its year's cover, so there's none of it to see from there. Then the cover takes the middle.
  if (x1 < x0) return W / 2
  const off = rect[i * 4] - (x0 + x1) / 2
  // Too wide to fit: lean toward the rest of it, with this picture still well inside.
  const most = x1 - x0 <= W - 96 ? Infinity : Math.max(0, Math.min(W * 0.2, W / 2 - rect[i * 4 + 2] / 2 - 48))
  return W / 2 + Math.max(-most, Math.min(most, off))
}
/** The pictures that are out, in the order you'd read them: down one column, then the next. The cover comes first, whenever it was taken. */
export function asRead({ rect, alpha }: Pick<Layout, 'rect' | 'alpha'>, list: number[]): number[] {
  const left = (i: number) => rect[i * 4] - rect[i * 4 + 2] / 2, all = list.filter((i) => alpha[i] > 0.5).sort((a, b) => left(a) - left(b)), out: number[] = []
  // Borders are thicker on a larger print, so the edges of one column are only nearly in line.
  for (let n = 0; n < all.length;) { const from = left(all[n]), col = []; while (n < all.length && left(all[n]) - from < 40) col.push(all[n++]); out.push(...col.sort((a, b) => rect[a * 4 + 1] - rect[b * 4 + 1])) }
  return out
}
const yearOfBand = (band: string) => band.split('|').pop()!
export function bandsOf(groups: Group[]) {
  const out: { band: string; groups: Group[]; items: number[]; gap?: Group['gap'] }[] = []
  for (const g of groups) {
    const b = out[out.length - 1]
    if (b && b.band === g.band) { b.groups.push(g); b.items.push(...g.items) } else out.push({ band: g.band, groups: [g], items: [...g.items], gap: g.gap })
  }
  return out
}
/** The picture on the front of a year's box. */
export const cover = (items: Item[], list: number[]) => best(items, list)

/** How far in from the side the ledge starts when it's wider than the page, so its first book lines up with the name. */
export const ledgeEdge = (small: boolean) => (small ? 10 : 32)
/** The whole life at once: a book for every year (or person, or place) along one ledge, and its pictures in the air over it. */
export function everything(items: Item[], groups: Group[], s: Stage): Layout {
  const bands = bandsOf(groups), small = thin(s)
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, boxes: [], boards: [], words: new Float32Array(groups.length * 3), pose: new Float32Array(items.length * 4), lead: new Uint8Array(items.length) }
  // Taller than it is wide: bigger books, and pictures that rise to fill the room over them.
  const pose = out.pose!, upright = s.h > s.w * 0.9, room = s.w - s.pad * 2 - (small ? 0 : 12)
  const gaps: number[] = bands.map((b, k) => (k && b.gap?.wide === 1 ? (small ? 14 : 26) : 0)), spare = gaps.reduce((a, g) => a + g, 0)
  const least = small ? 106 : upright ? 96 : 62, even = Math.min(small ? least : Math.min(230, s.h * 0.27), Math.max(least, (room - spare) / Math.max(1, bands.length - 0.18)))
  /** How much of the book at the edge of the page shows, when each has this much room. */
  const peek = (n: number) => { let l = ledgeEdge(small); for (let k = 0; k < bands.length; k++) { l += gaps[k]; if (l + n > s.w) return (s.w - l) / n; l += n } return 1 }
  // More than fits: a book is always cut by the edge, so it's plain there's more that way.
  const sw = even * (bands.length - 0.18) + spare <= room + 1 ? even : [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((n) => even * (1 + n * 0.02)).find((n) => peek(n) > 0.38 && peek(n) < 0.8) ?? even
  // The first book starts where the title does, and the last ends as far from the other side.
  const wide = sw * (bands.length - 0.18) + spare
  // The stage ends above the shelf of years, which isn't out yet, so the ledge can sit lower.
  const floor = s.h / 2 - (s.lift ?? (small ? 76 : 22)), w = Math.min(sw * (small ? 0.84 : 0.82), 132), h = w * 1.34
  const top = -s.h / 2 + (s.head ?? 10), air = Math.max(0, floor - h - 10 - top)
  const most = Math.max(1, ...bands.map((b) => b.items.length))
  let x = small || wide > room + 1 ? 0 : (s.w - s.pad * 2 - wide) / 2 - sw * 0.09, n = 0
  bands.forEach((b, k) => {
    x += gaps[k]
    const cx = x + sw / 2, front = frontOf(items, b.groups, b.items), pad = Math.max(4, w * 0.085), cap = pad, inset = w * 0.055
    const num = Math.min(w * 0.16, 20), face = num * 2.15
    const thick = Math.min(w * 0.5, 7 + Math.sqrt(b.items.length) * w * 0.011)
    const at = floor - h
    // Its cover picture is in the window. It's a real print, and it comes out with the rest.
    put(out, front, cx + inset / 2, at + cap + (h - cap - face) / 2, w - pad * 2 - inset, h - cap - face)
    pose.set([thick / 2 + 0.6, 0, 0, 0], front * 4)
    const rest = b.items.filter((i) => i !== front), m = rest.length
    const tall = air * Math.min(1, (upright ? 0.76 : 0.36) + (upright ? 0.24 : 0.48) * Math.pow(b.items.length / most, 0.5))
    const each = Math.min(small ? 22 : 34, Math.max(small ? 9 : 11, Math.sqrt((sw * tall) / Math.max(1, m)) * 0.84))
    const about = b.groups[0].about, first = (i: number) => (about?.has(i) ? 20 : 0) + worth(items[i])
    // Never two from the same minute, on film or by the camera's own clock, or two of the same thing by name. The one on the cover counts.
    const again = (i: number, l: number[]) => { const p = items[i]; return [front, ...l].some((j) => { const o = items[j]; return (!!p.name && p.name === o.name) || (p.k === 's' ? o.v === p.v && Math.abs((o.at ?? o.a!) - (p.at ?? p.a!)) < 90 : p.d.includes('T') && o.d.includes('T') && Math.abs(o.t - p.t) * 1440 < 1.5) }) }
    // One from each moment, and only then a second from any of them.
    const count = Math.min(7, Math.round(1.4 + tall / (sw * 0.95))), moment = new Map(b.groups.flatMap((g, n) => g.items.map((i) => [i, n]))), ranked = rest.filter((i) => items[i].star !== -1).sort((p, q) => first(q) - first(p))
    const lead = new Set([false, true].reduce<number[]>((all, twice) => ranked.reduce((l, i) => (l.length < count && !l.includes(i) && !again(i, l) && (twice || !l.some((j) => moment.get(j) === moment.get(i))) ? [...l, i] : l), all), []))
    let l = 0
    const large: { i: number; y: number; w: number; h: number; near: number }[] = []
    rest.forEach((i, j) => {
      const q = plume(j, m, sw * 0.98, tall), a = Math.sqrt(aspect(items[i])), big = lead.has(i)
      let e = each * (0.78 + 0.5 * rnd(i, 41)), px = q.x, pz = q.z
      if (big) { e = Math.min(sw * (m < 8 ? 0.6 : 0.78), Math.max(each * 1.8, q.r * 1.2)); px = (l % 2 ? 0.2 : -0.2) * q.r; pz = Math.max(q.r * 2.05, sw * 0.8); l++; out.lead![i] = 1; e = Math.min(e, (sw * 0.92) / a); const side = Math.max(0, sw * 0.54 - (e * a) / 2); px = Math.min(side, Math.max(-side, px)) }
      if (ILLUSTRATED && small && upright && big && m <= 3) {
        e = Math.max(e, sw * 0.58)
        if (m > 1) q.y = q.y * 0.86 - tall * 0.04
      }
      // Nearer the eye is larger and farther from the middle. So a big one is placed by what you'll see: over its own book, and never across the one beside it.
      if (big && !small && wide <= room + 1) {
        const near = 1 - (pz + 30) / 1500, mid = (s.w - s.pad * 2) / 2
        e = Math.min(e, (sw * 1.04 * near) / a)
        const side = Math.max(0, (sw * 1.06 - (e * a) / near) / 2)
        px = mid + (cx + Math.min(side, Math.max(-side, px)) - mid) * near - cx
      }
      // Nobody at either end is cut off by the edge of the page.
      if (big && (!k || k === bands.length - 1)) {
        const near = 1 - (pz + 30) / 1500, edge = small || wide > room + 1 ? ledgeEdge(small) : s.pad, mid = s.w / 2 - edge, half = (e * a) / near / 2 + 14 - edge, there = mid + (cx + px - mid) / near
        if (!k) px = mid + (Math.max(there, half) - mid) * near - cx
        else if (!small && wide <= room + 1) px = mid + (Math.min(there, s.w - edge * 2 - half) - mid) * near - cx
      }
      put(out, i, cx + px, big ? Math.min(at - 24 - e / a / 2, at - 8 + q.y) : at - 8 + q.y, e * a, e / a)
      if (big) large.push({ i, y: out.rect[i * 4 + 1], w: e * a, h: e / a, near: 1 - (pz + 30) / 1500 })
      pose.set([pz, (rnd(i, 42) - 0.5) * (big ? 0.16 : 0.7), (rnd(i, 43) - 0.5) * (big ? 0.34 : 1.1), (rnd(i, 44) - 0.5) * (big ? 0.1 : 0.3)], i * 4)
    })
    // The large ones never cover each other, or somebody loses a face. From the book up, each one clears the last. With no room left, it goes back in with the small ones.
    let over = at - 20
    for (const o of large.sort((p, q) => q.y - p.y)) {
      const tall = (o.h + 14) / o.near, y = Math.min(o.y / o.near, over - tall / 2)
      if (y - tall / 2 < top) { out.lead![o.i] = 0; const e = each / Math.max(o.w, o.h); out.rect[o.i * 4 + 2] = o.w * e; out.rect[o.i * 4 + 3] = o.h * e; pose[o.i * 4] = -40; continue }
      out.rect[o.i * 4 + 1] = y * o.near
      over = y - tall / 2
    }
    out.boxes!.push({ id: b.band, text: yearOfBand(b.band), x: cx - w / 2, w, lid: at, y: floor - face, h: face, cap, pad, num, thick, count: b.items.length })
    b.groups.forEach(() => { out.words!.set([cx - w / 2, floor, w], n * 3); n++ })
    if (gaps[k]) out.boards!.push({ y: floor, thick: 0, say: b.gap!.label, x: x - gaps[k] / 2 })
    x += sw
  })
  out.width = small || wide > room + 1 ? x : s.w - s.pad * 2
  out.floor = floor
  out.unit = Math.max(50, w * 0.8)
  return out
}

/** The strip along the bottom: a sliver of every moment, wider when more was photographed. `rect` puts each picture at its
 *  own spot inside its moment, so a finger on the strip lands on a picture and not only a day. */
export function thread(items: Item[], groups: Group[], s: Stage): Layout & { slivers: { hero: number; x: number; w: number }[] } {
  const out = blank(items.length)
  const small = thin(s)
  const room = s.w - s.pad * 2
  const gaps = groups.map((g, k) => (!k ? 0 : g.band === groups[k - 1].band ? 0 : (small ? 3 : 8) + (g.gap ? (small ? 6 : 34) * g.gap.wide : 0)))
  // Busy years are wider, but every year has room for its name. On a phone there's only just room, so they're all alike.
  const many = new Map<string, number>()
  for (const g of groups) many.set(g.band, (many.get(g.band) ?? 0) + Math.pow(g.items.length, 0.45))
  const all = [...many.values()].reduce((a, v) => a + v, 0)
  // A long name gets a longer tab, so it's never cut.
  const letters = (band: string) => Math.max(5, yearOfBand(band).length) + 3, sum = [...many.keys()].reduce((a, b) => a + letters(b), 0)
  const size = groups.map((g) => { const b = many.get(g.band)!; return (Math.pow(g.items.length, 0.45) / b) * (small ? 1 / many.size : (0.66 * letters(g.band)) / sum + (0.34 * b) / all) })
  const each = (room - gaps.reduce((a, g) => a + g, 0)) / Math.max(1, size.reduce((a, g) => a + g, 0))
  const slivers: { hero: number; x: number; w: number }[] = []
  let x = 0
  groups.forEach((g, k) => {
    x += gaps[k]
    const w = size[k] * each
    slivers.push({ hero: g.hero, x: x + w / 2, w })
    g.items.forEach((i, n) => put(out, i, x + (w * (n + 0.5)) / g.items.length, 0, w / g.items.length, s.h * 0.94))
    x += w
  })
  return { ...out, unit: each / 2, width: x, slivers }
}

/** A phone on its side: wide, and hardly any height. One row of pictures, as tall as it can be. */
const low = (s: Stage) => !!s.low || (s.w >= 700 && s.h < 420)
/** A phone held upright, or a window that small. */
const thin = (s: Stage) => s.w < 700 && !s.low
const scale = (s: Stage) => (thin(s) ? 0.8 : low(s) ? 0.6 : Math.min(1.6, Math.max(0.86, s.h / 712)))
/** Inside, a year starts with its cover, opened, and the pictures lie beside it. */
const openBox = (s: Stage) => Math.round(thin(s) ? s.w * 0.15 : Math.min(s.w * 0.24, 218 * scale(s)))
function lay(items: Item[], groups: Group[], s: Stage, between: number, year: (b: ReturnType<typeof bandsOf>[0], x: number, first: number, words: Float32Array, out: Layout) => number): Layout {
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, boxes: [], words: new Float32Array(groups.length * 3) }
  const k = scale(s), top = -s.h / 2 + 4, h = s.h - (thin(s) ? 8 : low(s) ? 30 : 12)
  let x = 0, first = 0
  for (const b of bandsOf(groups)) {
    if (first) x += between + (b.gap ? Math.min(330, s.w * 0.42) * b.gap.wide : 0)
    const w = openBox(s), pad = (thin(s) ? 12 : 22) * k, cap = (thin(s) ? 26 : 38) * k
    out.boxes!.push({ id: b.band, text: yearOfBand(b.band), x, w, lid: top, y: top + cap, h: h - cap, cap, pad, num: Math.min(76 * k, (w - pad * 2) * 0.3) })
    x = year(b, x + w + (thin(s) ? 16 : 30) * k, first, out.words!, out)
    first += b.groups.length
  }
  out.width = x
  return out
}
/** The room pictures have, top to bottom, with a line or two of words under them. */
const tray = (s: Stage) => ({ top: -s.h / 2 + 4, tall: s.h - 8, foot: thin(s) ? 44 : low(s) ? 34 : 52 * Math.max(1, scale(s)) })

/** Inside a year: one picture for every moment. The one on the front of the box comes first and largest, then the rest in order. */
export function years(items: Item[], groups: Group[], s: Stage): Layout {
  const { top, tall, foot } = tray(s), k = scale(s), g = 26 * k
  const goal = (thin(s) ? 190 : 296) * k
  const out = lay(items, groups, s, 70 * k, (b, x, first, words, out) => {
    const front = frontOf(items, b.groups, b.items)
    const heads = b.groups.map((v) => (v.items.includes(front) ? front : v.hero))
    const at = heads.indexOf(front)
    // Long names take a second line when their picture is narrow.
    const under = (v: Group, w: number) => {
      if (!thin(s)) return foot + (v.label.length * (s.w >= 1800 ? 12 : 10) > w - 12 ? (s.w >= 1800 ? 30 : 25) : 0)
      return foot + 10 + (v.label.length * 9 > w - 12 ? 22 : 0)
    }
    const place = (list: number[], w: number, most?: (n: number) => number, second = 0) => {
      let y = top
      for (const n of list) {
        if (n === list[1]) y = Math.max(y, top + second)
        const i = heads[n], h = hold(out, items, i, x, y, most ? Math.min(w, most(n) * outer(items[i])) : w)
        behind(out, b.groups[n].items, i)
        words.set([x, y + h, w], (first + n) * 3)
        y += h + under(b.groups[n], w)
      }
      x += w + g
    }
    // A moment with nothing worth showing large waits until you go closer.
    const poor = (n: number) => b.groups[n].items.every((i) => items[i].star === -1 || items[i].dmg)
    const rest = b.groups.map((_, n) => n).filter((n) => n !== at && !poor(n))
    // Those wait behind the year's cover, so it has to have its place first.
    const from = x, wait = () => b.groups.forEach((v, n) => { if (n !== at && poor(n)) { behind(out, v.items, front); words.set([from, top + tall, 0], (first + n) * 3) } })
    if (!thin(s)) {
      // The cover comes first. Where the room is taller than it, the next ones hang underneath.
      const fit = (words: number) => Math.min((tall - words) * outer(items[front]), s.w * (s.w < 1000 ? 0.46 : 0.56)), w = fit(under(b.groups[at], fit(foot))), first = [at], fits = new Map([[at, tall]])
      let spare = tall - w / outer(items[front]) - under(b.groups[at], w)
      while (rest.length && spare - under(b.groups[rest[0]], w) > 150 * k) { const n = rest.shift()!, most = spare - under(b.groups[n], w); fits.set(n, most); spare = most - Math.min(most, w / outer(items[heads[n]])); first.push(n) }
      // On a tablet held upright they grow until they fill the height.
      const per = first.reduce((a, n) => a + 1 / outer(items[heads[n]]), 0), full = Math.min(s.w * 0.575, (tall - first.reduce((a, n) => a + under(b.groups[n], w), 0)) / per)
      if (s.h > s.w && first.length > 1 && full > w) place(first, full)
      else place(first, w, (n) => fits.get(n)!)
      wait()
    }
    if (thin(s)) {
      // A phone is tall: every column is the same width, and holds as many as fit.
      // The year's cover gets a column's full width, and the rest are sized so two always fit.
      const w = s.w * 0.69
      const tight = new Map<number, number>()
      const most = (n: number) => tight.get(n) ?? (n === at ? tall - under(b.groups[n], w) : Math.min(tall * 0.405, tall / 2 - under(b.groups[n], w)))
      const cols: number[][] = []
      const tallOf = (n: number) => Math.min(w / outer(items[heads[n]]), most(n)) + under(b.groups[n], w)
      let c: number[] = [], used = 0
      for (const n of [at, ...rest]) {
        const spare = tall - used - under(b.groups[n], w)
        // Under the cover there's sometimes room for a smaller one.
        if (c.length === 1 && c[0] === at && spare > 96 && spare < most(n)) tight.set(n, spare)
        const h = tallOf(n)
        if (c.length && used + h > tall + 14) { cols.push(c); c = []; used = 0 }
        c.push(n)
        used += h
      }
      if (c.length) cols.push(c)
      // The second picture sits right under the first. Where two columns come out nearly the same, they line up.
      const firsts = cols.filter((l) => l.length === 2).map((l) => tallOf(l[0])).filter((h) => h <= tall / 2 + 1).sort((a, b) => b - a)
      const lines: number[] = []
      for (const h of firsts) if (!lines.length || lines[lines.length - 1] - h > 40) lines.push(h)
      for (const l of cols) place(l, w, most, lines.findLast((y) => y >= tallOf(l[0]) && y - tallOf(l[0]) <= 40))
      wait()
      return x - g
    }
    for (let n = 0; n < rest.length;) {
      // One more under it, or not: whichever comes out nearer the width we want.
      const width = (l: number[]) => {
        const per = l.reduce((a, m) => a + 1 / outer(items[heads[m]]), 0)
        // How much room the words need depends on the width, so work it out twice.
        const at = (w: number) => (tall - l.reduce((a, m) => a + under(b.groups[m], w), 0)) / per
        return Math.min(at(goal), at(at(goal)))
      }
      const c = [rest[n++]]
      const off = (l: number[]) => Math.abs(Math.log(width(l) / goal))
      while (n < rest.length && c.length < (low(s) ? 1 : 3) && off([...c, rest[n]]) < off(c)) c.push(rest[n++])
      place(c, Math.min(width(c), goal * 1.6))
    }
    return x - g
  })
  return { ...out, unit: 250 * k }
}

/** Pictures in columns that fill the height exactly, every one whole in its border. Returns where they end. */
function columns(out: Layout, items: Item[], list: number[], x: number, top: number, tall: number, goal: number, g: number) {
  for (let k = 0; k < list.length;) {
    const c = [list[k++]]
    const width = (l: number[]) => (tall - g * (l.length - 1)) / l.reduce((a, i) => a + 1 / outer(items[i]), 0)
    // Whichever is nearer to it, with one more or without. Going closer should never make a picture smaller.
    const off = (l: number[]) => Math.abs(Math.log(width(l) / goal))
    while (k < list.length && off([...c, list[k]]) < off(c)) c.push(list[k++])
    const w = Math.min(width(c), goal * 1.7)
    let y = top
    for (const i of c) y += hold(out, items, i, x, y, w) + g
    x += w + g
  }
  return x - g
}

/** Moments: the best picture large, a few beside it, the rest tucked behind it. */
export function moments(items: Item[], groups: Group[], s: Stage): Layout {
  const { top, tall, foot } = tray(s), k = scale(s), g = 14 * k, H = tall - foot
  if (thin(s)) return stacked(items, groups, s)
  const out = lay(items, groups, s, 90 * k, (b, x, first, words, out) => {
    b.groups.forEach((grp, n) => {
      const x0 = x
      const some = grp.items.length <= 7 ? grp.items : pick(items, grp, 7)
      const w = Math.min(H * outer(items[grp.hero]), s.w * 0.62)
      const h = hold(out, items, grp.hero, x, top, w)
      behind(out, grp.items, grp.hero)
      x += w + g
      const rest = some.filter((i) => i !== grp.hero)
      if (rest.length) x = columns(out, items, rest, x, top, h, Math.min(s.w * 0.5, 250 * k), g) + g
      x -= g
      words.set([x0, top + h, x - x0], (first + n) * 3)
      x += 44 * k
    })
    return x - 44 * k
  })
  return { ...out, unit: s.h * 0.34 }
}

/** Moments on a phone, which is tall and narrow: the best picture across the screen, a few in rows under it, and the next moment below when there's room. */
function stacked(items: Item[], groups: Group[], s: Stage): Layout {
  const { top, tall, foot } = tray(s), g = 8, W = s.w * 0.8
  const out = lay(items, groups, s, 64, (b, x, first, words, out) => {
    let y = top
    b.groups.forEach((grp, n) => {
      const i = grp.hero, w = Math.min(W, (tall - foot) * 0.72 * outer(items[i])), h = w / outer(items[i])
      if (y > top && y + h + foot > top + tall) { x += W + 26; y = top }
      const from = y
      hold(out, items, i, x, y, w)
      behind(out, grp.items, i)
      y += h
      const rest = grp.items.filter((j) => j !== i), rows: { l: number[]; h: number }[] = []
      const some = rest.length <= 8 ? rest : pick(items, grp, 9).filter((j) => j !== i)
      for (let k = 0; k < some.length;) {
        const l = [some[k++]]
        const high = () => (W - g * (l.length - 1)) / l.reduce((a, j) => a + outer(items[j]), 0)
        while (k < some.length && high() > 150) l.push(some[k++])
        rows.push({ l, h: Math.min(high(), 170) })
      }
      for (const r of rows) {
        if (y + g + r.h + foot > top + tall) break
        y += g
        let at = x
        for (const j of r.l) { const jw = r.h * outer(items[j]); hold(out, items, j, at, y, jw); at += jw + g }
        y += r.h
      }
      words.set([x, y, W], (first + n) * 3)
      y += foot
      // A moment that nearly fills the column has it to itself.
      if (y - from > tall * 0.7) y = top + tall
    })
    return x + W
  })
  return { ...out, unit: s.w * 0.62 }
}

function pick(items: Item[], g: Group, n: number): number[] {
  // Spread picks through the moment instead of taking seven of the same second.
  const picks = new Set<number>([g.hero])
  const step = g.items.length / (n - 1)
  for (let k = 0; k < n - 1; k++) {
    const part = g.items.slice(Math.floor(k * step), Math.floor((k + 1) * step)).filter((i) => !picks.has(i))
    if (part.length) picks.add(part.reduce((a, b) => (items[b].q > items[a].q ? b : a)))
  }
  return g.items.filter((i) => picks.has(i))
}

/** Everything in a moment, whole and large, two or three to a column. */
export function close(items: Item[], groups: Group[], s: Stage): Layout {
  const { top, tall, foot } = tray(s), k = scale(s)
  const goal = thin(s) ? s.w * 0.66 : Math.max(320, s.h * 0.62)
  const out = lay(items, groups, s, 110 * k, (b, x, first, words, out) => {
    b.groups.forEach((grp, n) => {
      const end = columns(out, items, grp.items, x, top, tall - foot, goal, 16 * k)
      words.set([x, top + tall - foot, end - x], (first + n) * 3)
      x = end + 60 * k
    })
    return x - 60 * k
  })
  return { ...out, unit: s.h * 0.5 }
}

/** One picture at a time, each with the whole room to itself. */
export function single(items: Item[], groups: Group[], s: Stage & { fullW: number; fullH: number; top: number; /** Room a film gives up for its controls, when they'd be over it. */ film?: number }): Layout {
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, boxes: [], words: new Float32Array(groups.length * 3) }
  // Far enough apart that the next one's edge never shows beside this one.
  const step = s.w * 1.06
  let band = '', x = 0
  groups.forEach((grp, n) => {
    for (const i of grp.items) {
      const a = items[i].w / items[i].h
      const less = items[i].k === 's' ? s.film ?? 0 : 0, h = Math.min(s.fullH - less, s.fullW / a)
      if (grp.band !== band) out.boxes!.push({ id: grp.band, text: yearOfBand(grp.band), x: x - s.w * 0.4, w: 60, lid: -s.h / 2, y: -s.h / 2 + 20, h: s.h - 20, cap: 20, pad: 8, num: 20 })
      band = grp.band
      put(out, i, x + s.w / 2, s.top - less / 2, h * a, h)
      x += step
    }
    out.words!.set([out.rect[grp.items[0] * 4] - s.w / 2, s.h / 2, s.w], n * 3)
  })
  return { ...out, unit: s.fullH, width: x }
}

/** All five, for one stage and one set of groups. */
export function layAll(items: Item[], groups: Group[], s: Parameters<typeof single>[2]): Layout[] {
  slim = thin(s)
  return [everything(items, groups, s), years(items, groups, s), moments(items, groups, s), close(items, groups, s), single(items, groups, s)]
}
