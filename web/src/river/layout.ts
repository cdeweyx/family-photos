// Where every picture sits at each closeness. Pure functions, so they can be tested without a screen.
// Left to right is always time. From far away every year is a box on a shelf. Closer, the box is open and everything in it is laid out beside it.
import type { Item } from '../core/types.ts'
import { LOOK } from '../core/look.ts'

export interface Group {
  key: string
  /** Item numbers, in time order. */
  items: number[]
  hero: number
  label: string
  sub?: string
  /** Groups with the same band share a heading when small (a year, a person). */
  band: string
  /** Years just before this group that have no pictures at all. `wide` is 0 to 1. */
  gap?: { label: string; sub: string; wide: number }
}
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
  boards?: { y: number; thick: number; say?: string }[]
}
export interface Box {
  text: string
  /** Left, width, top of the lid, top and height of the colored face. The picture on the front is between the lid and the face. */
  x: number; w: number; lid: number; y: number; h: number
  /** How thick the lid is, the space around the number, and the number's height. */
  cap: number; pad: number; num: number
}
export interface Stage { w: number; h: number; pad: number }

/** What a picture came in. */
export type Holder = 'slide' | 'film' | 'tape' | 'print'
export const holder = (it: Item): Holder => (it.k === 's' ? (it.quiet ? 'film' : 'tape') : it.t < 32873 ? 'slide' : 'print')
/** How much of the holder shows around a picture: left, top, right, bottom, as shares of the picture's size. */
export function rim(it: Item): [number, number, number, number] {
  const r = whole(it)
  // On a phone there's less room to give away, so everything it came in gets thinner.
  return slim ? [r[0] * 0.55, r[1] * 0.55, r[2] * 0.55, r[3] * (holder(it) === 'tape' ? 0.75 : 0.55)] : r
}
let slim = false
const whole = (it: Item): [number, number, number, number] => {
  const k = LOOK ? 'print' : holder(it)
  if (LOOK === 'white') return [0, 0, 0, 0]
  if (k === 'slide') return it.w >= it.h ? [0.055, 0.075, 0.055, 0.125] : [0.075, 0.055, 0.125, 0.055]
  if (k === 'film') return [0.125, 0.03, 0.035, 0.03]
  if (k === 'tape') return [0.026, 0.026, 0.026, 0.105]
  return [0.028, 0.028, 0.028, 0.028]
}

const blank = (n: number) => ({ rect: new Float32Array(n * 4), alpha: new Float32Array(n) })
const put = (l: { rect: Float32Array; alpha: Float32Array }, i: number, x: number, y: number, w: number, h: number, a = 1) => {
  l.rect[i * 4] = x
  l.rect[i * 4 + 1] = y
  l.rect[i * 4 + 2] = w
  l.rect[i * 4 + 3] = h
  l.alpha[i] = a
}
const aspect = (it: Item) => Math.min(2.4, Math.max(0.5, it.w / it.h))
/** Width over height of a picture with its holder around it. */
const outer = (it: Item) => {
  const a = aspect(it), g = Math.sqrt(a), [l, t, r, b] = rim(it)
  return (a + (l + r) * g) / (1 + (t + b) * g)
}
/** Puts a picture down by the outside of its holder: left, top, width. Returns the height it takes. */
function hold(out: { rect: Float32Array; alpha: Float32Array }, items: Item[], i: number, x: number, y: number, w: number): number {
  const a = aspect(items[i]), g = Math.sqrt(a), [l, t, r, b] = rim(items[i])
  const k = w / (a + (l + r) * g)
  put(out, i, x + (l * g + a / 2) * k, y + (t * g + 0.5) * k, a * k, k)
  return (1 + (t + b) * g) * k
}

/** How much a picture deserves to be large. Ones picked by eye come first, in the order they were picked. */
const worth = (it: Item) => it.q + (it.face ?? 0) * 0.5 + Math.max(0, it.star ?? 0) * 2 - (it.dmg ? 1 : 0) - (it.star === -1 ? 1 : 0)
const best = (items: Item[], list: number[]) => list.reduce((a, b) => (worth(items[b]) > worth(items[a]) ? b : a))
/** Everything a picture stands for waits behind it. */
function behind(out: Layout, list: number[], front: number) {
  const f = front * 4
  for (const i of list) if (i !== front) put(out, i, out.rect[f], out.rect[f + 1], out.rect[f + 2] * 0.5, out.rect[f + 3] * 0.5, 0)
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

/** The whole life on one screen: a box for every year, on shelves. */
export function everything(items: Item[], groups: Group[], s: Stage): Layout {
  const bands = bandsOf(groups)
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, boxes: [], boards: [], words: new Float32Array(groups.length * 3) }
  const small = s.w < 700
  const room = s.w - s.pad * 2, g = LOOK === 'white' ? (small ? 8 : 14) : small ? 10 : 20
  // A long stretch with nothing in it is where one shelf ends and the next begins.
  const parts: (typeof bands)[] = []
  for (const b of bands) if (!parts.length || b.gap?.wide === 1) parts.push([b]); else parts[parts.length - 1].push(b)
  const most = s.w < s.h * 1.1 ? 5 : 11
  const rows = parts.flatMap((p) => { const n = Math.ceil(p.length / most); return Array.from({ length: n }, (_, k) => p.slice(Math.round((k * p.length) / n), Math.round(((k + 1) * p.length) / n))) })
  const top = -s.h / 2 + (small ? 4 : 2), low = s.h / 2 + (small ? 66 : 74)
  const thick = LOOK === 'white' ? 0 : small ? 7 : 10, air = small ? 26 : Math.max(46, s.h * 0.066)
  const each = Math.min((low - top) / rows.length, small ? 260 : s.h * 0.72) - thick - air
  // Fuller years get wider boxes.
  const weight = (b: { items: number[] }) => 0.62 + 0.5 * Math.min(2.2, Math.max(0, Math.log10(b.items.length / 8)))
  let y = top + Math.max(0, (low - top - rows.length * (each + thick + air)) / 2)
  rows.forEach((row, k) => {
    const floor = y + air + each
    const free = room - g * (row.length - 1), sum = row.reduce((a, b) => a + weight(b), 0)
    const cells = row.map((b) => Math.min(each * 0.98, (free * weight(b)) / sum))
    let x = 0
    row.forEach((b, j) => {
      const w = cells[j], year = Number(yearOfBand(b.band)) || 0
      // Real boxes are never quite the same height.
      const h = LOOK === 'white' ? each : each * (0.95 + 0.05 * (((year * 37) % 10) / 9))
      const pad = LOOK === 'white' ? 0 : small ? 6 : LOOK === 'club' ? Math.max(15, Math.min(20, w * 0.115)) : Math.max(11, Math.min(16, w * 0.085)), cap = LOOK === 'white' ? 0 : pad
      const num = LOOK === 'white' ? (small ? 17 : 27) : LOOK === 'club' ? (small ? 13 : 22) : Math.min(small ? 15 : 27, (w - pad * 2) * 0.27)
      const face = LOOK === 'white' ? num * 1.9 : LOOK === 'club' ? num * 2.5 : num + pad * 2.1
      const front = cover(items, b.items)
      const in0 = LOOK === 'albums' ? w * 0.055 : 0
      put(out, front, x + w / 2 + in0 / 2, floor - face - (h - face - cap) / 2, w - pad * 2 - in0, h - face - cap)
      behind(out, b.items, front)
      out.boxes!.push({ text: yearOfBand(b.band), x, w, lid: floor - h, y: floor - face, h: face, cap, pad, num })
      x += w + g
    })
    const next = rows[k + 1]?.[0]
    out.boards!.push({ y: floor, thick, say: next?.gap?.wide === 1 ? next.gap.label : undefined })
    out.width = Math.max(out.width, x - g)
    y = floor + thick
  })
  // Words at this distance are on the boxes. A group's own start where its year is.
  let n = 0
  bands.forEach((b, k) => b.groups.forEach(() => { const c = out.boxes![k]; out.words!.set([c.x, c.y + c.h, c.w], n * 3); n++ }))
  out.unit = Math.max(60, out.width / Math.max(1, ...rows.map((r) => r.length)))
  return out
}

/** The strip along the bottom: a sliver of every moment, wider when more was photographed. `rect` puts each picture at its
 *  own spot inside its moment, so a finger on the strip lands on a picture and not only a day. */
export function thread(items: Item[], groups: Group[], s: Stage): Layout & { slivers: { hero: number; x: number; w: number }[] } {
  const out = blank(items.length)
  const small = s.w < 700
  const room = s.w - s.pad * 2
  const gaps = groups.map((g, k) => (!k ? 0 : g.band === groups[k - 1].band ? 0 : (small ? 3 : 8) + (g.gap ? (small ? 6 : 34) * g.gap.wide : 0)))
  // Busy years are wider, but every year has room for its name. On a phone there's only just room, so they're all alike.
  const many = new Map<string, number>()
  for (const g of groups) many.set(g.band, (many.get(g.band) ?? 0) + Math.pow(g.items.length, 0.45))
  const all = [...many.values()].reduce((a, v) => a + v, 0)
  const size = groups.map((g) => { const b = many.get(g.band)!; return (Math.pow(g.items.length, 0.45) / b) * (small ? 1 / many.size : 0.62 / many.size + (0.38 * b) / all) })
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

/** Small ones stand two high beside a large one: any smaller and you can't tell who's in them. */
const ROWS = 2
export interface Lane { key: string; label: string; sub?: string; groups: Group[] }
export interface LaneBox { key: string; label: string; sub?: string; /** Top of its first row, from the middle of the stage. */ y: number; h: number }
export interface LaneMark { label: string; x: number; y: number }

/** What comes back every year, one shelf each: Christmas, then every Christmas side by side. Each year is one large
 *  picture with a few small ones beside it. The rest wait behind it until you go closer. */
export function lanes(items: Item[], list: Lane[], s: Stage): { layout: Layout; boxes: LaneBox[]; marks: LaneMark[]; height: number } {
  const small = s.w < 700
  const side = small ? 0 : 196
  const room = s.w - s.pad * 2 - side
  const gap = small ? 8 : 16
  const full = small ? (room - gap * 2) / 3 : Math.max(96, Math.min(168, s.h / 5))
  const cell = full / ROWS
  const head = small ? 34 : 0, foot = 31, between = small ? 26 : 30
  const out = blank(items.length)
  const boxes: LaneBox[] = []
  const marks: LaneMark[] = []
  let y = -s.h / 2 + (small ? 6 : 14)
  for (const lane of list) {
    const start = y
    y += head
    const heroes = new Set(lane.groups.map((g) => g.hero))
    const of = (i: number) => worth(items[i]) + (heroes.has(i) ? 0.2 : 0)
    const years = [...new Set(lane.groups.map(yearKey))].map((k) => ({ k, list: lane.groups.filter((g) => yearKey(g) === k).flatMap((g) => g.items) }))
    // A year or two too many: everyone makes a little room, so nobody ends up alone on a second row.
    const fits = (room - (years.length - 1) * gap) / years.length
    const lead = !small && fits < full && fits >= full * 0.62 ? fits : full
    // Spare room on the shelf goes to the fullest years, a column of two at a time.
    const extra = years.map(() => 0)
    let spare = room - years.length * lead - (years.length - 1) * gap
    while (!small && spare >= cell) {
      let best = -1, need = 2
      years.forEach((v, n) => { const left = (v.list.length - 1 - extra[n] * ROWS) / (extra[n] + 1); if (left >= need) { need = left; best = n } })
      if (best < 0) break
      extra[best]++
      spare -= cell
    }
    let x = side
    years.forEach((v, n) => {
      const w = lead + extra[n] * cell
      if (x > side && x + w > side + room + 1) { x = side; y += lead + foot + 6 }
      const top = v.list.reduce((a, b) => (of(b) > of(a) ? b : a))
      const rest = v.list.filter((i) => i !== top)
      const shown = new Set(spread(rest, extra[n] * ROWS, of))
      let k = 0
      for (const i of rest) {
        if (!shown.has(i)) { put(out, i, x + lead / 2, y + lead / 2, lead * 0.5, lead * 0.5, 0); continue }
        const col = Math.floor(k / ROWS), row = k % ROWS
        put(out, i, x + lead + (col + 0.5) * cell + 1, y + (row + 0.5) * cell, cell - 2, cell - 2)
        k++
      }
      put(out, top, x + lead / 2 - 1, y + lead / 2, lead - 2, lead - 2)
      marks.push({ label: v.k, x, y: y + lead + 7 })
      x += w + gap
    })
    boxes.push({ key: lane.key, label: lane.label, sub: lane.sub, y: start, h: lead })
    y += lead + foot + between
  }
  return { layout: { ...out, unit: cell, width: s.w - s.pad * 2 }, boxes, marks, height: y - between + s.h / 2 }
}

/** The best few, taken from all along the list so they aren't seven of the same second. */
function spread(list: number[], n: number, of: (i: number) => number): number[] {
  if (list.length <= n) return list
  return Array.from({ length: n }, (_, k) => list.slice(Math.floor((k * list.length) / n), Math.floor(((k + 1) * list.length) / n))).filter((l) => l.length).map((l) => l.reduce((a, b) => (of(b) > of(a) ? b : a)))
}
const yearKey = (g: Group) => g.band.split('|').pop()!

/** Inside, a year starts with its box, opened: its number and what's in it. The pictures lie beside it. */
export const listed = (s: Stage) => (s.w < 700 ? 0 : Math.max(6, Math.floor((s.h - 12 - 178 * scale(s)) / (23 * scale(s)))))
const scale = (s: Stage) => (s.w < 700 ? 0.8 : Math.min(1.6, Math.max(0.86, s.h / 712)))
export const openBox = (s: Stage, count: number) => (s.w < 700 ? Math.round(s.w * 0.15) : Math.round((count > listed(s) ? 540 : 324) * scale(s)))
function lay(items: Item[], groups: Group[], s: Stage, between: number, year: (b: ReturnType<typeof bandsOf>[0], x: number, first: number, words: Float32Array, out: Layout) => number): Layout {
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, boxes: [], words: new Float32Array(groups.length * 3) }
  const k = scale(s), top = -s.h / 2 + 4, h = s.h - (s.w < 700 ? 8 : 12)
  let x = 0, first = 0
  for (const b of bandsOf(groups)) {
    if (first) x += between + (b.gap ? Math.min(330, s.w * 0.42) * b.gap.wide : 0)
    const w = openBox(s, b.groups.length), pad = (s.w < 700 ? 12 : 22) * k, cap = (s.w < 700 ? 26 : 38) * k
    out.boxes!.push({ text: yearOfBand(b.band), x, w, lid: top, y: top + cap, h: h - cap, cap, pad, num: Math.min((b.groups.length > listed(s) ? 104 : 76) * k, (w - pad * 2) * 0.3) })
    x = year(b, x + w + (s.w < 700 ? 16 : 30) * k, first, out.words!, out)
    first += b.groups.length
  }
  out.width = x
  return out
}
/** The room pictures have, top to bottom, with a line or two of words under them. */
const tray = (s: Stage) => ({ top: -s.h / 2 + 4, tall: s.h - 8, foot: s.w < 700 ? 58 : 60 * Math.max(1, scale(s)) })

/** Inside a year: one picture for every moment. The one on the front of the box comes first and largest, then the rest in order. */
export function years(items: Item[], groups: Group[], s: Stage): Layout {
  const { top, tall, foot } = tray(s), k = scale(s), g = 26 * k
  const goal = (s.w < 700 ? 190 : 296) * k
  const out = lay(items, groups, s, 70 * k, (b, x, first, words, out) => {
    const front = cover(items, b.items)
    const heads = b.groups.map((v) => (v.items.includes(front) ? front : v.hero))
    const at = heads.indexOf(front)
    // Long names take a second line when their picture is narrow.
    const under = (v: Group, w: number) => {
      if (s.w >= 700) return foot + (v.label.length * 9.2 * k > w ? 24 * k : 0)
      return foot + 10 + (v.label.length * 8.6 > w ? 20 : 0)
    }
    const place = (list: number[], w: number, most?: (n: number) => number) => {
      let y = top
      for (const n of list) {
        const i = heads[n], h = hold(out, items, i, x, y, most ? Math.min(w, most(n) * outer(items[i])) : w)
        behind(out, b.groups[n].items, i)
        words.set([x, y + h, w], (first + n) * 3)
        y += h + under(b.groups[n], w)
      }
      x += w + g
    }
    if (s.w >= 700) place([at], Math.min((tall - foot) * outer(items[front]), s.w * 0.56))
    // A moment with nothing worth showing large waits until you go closer.
    const poor = (n: number) => b.groups[n].items.every((i) => items[i].star === -1 || items[i].dmg)
    const rest = b.groups.map((_, n) => n).filter((n) => n !== at && !poor(n))
    const tuck = (l: number[]) => behind(out, l, front)
    b.groups.forEach((v, n) => { if (n !== at && poor(n)) { tuck(v.items); words.set([x, top + tall, 0], (first + n) * 3) } })
    if (s.w < 700) {
      // A phone is tall: every column is the same width, and holds as many as fit.
      // The year's cover gets a column's full width, and the rest are sized so two always fit.
      const w = s.w * 0.63
      const tight = new Map<number, number>()
      const most = (n: number) => tight.get(n) ?? (n === at ? tall - under(b.groups[n], w) : Math.min(tall * 0.405, tall / 2 - under(b.groups[n], w)))
      let c: number[] = [], used = 0
      for (const n of [at, ...rest]) {
        const i = heads[n], spare = tall - used - under(b.groups[n], w)
        // Under the cover there's sometimes room for a smaller one.
        if (c.length === 1 && c[0] === at && spare > 96 && spare < most(n)) tight.set(n, spare)
        const h = Math.min(w / outer(items[i]), most(n)) + under(b.groups[n], w)
        if (c.length && used + h > tall + 14) { place(c, w, most); c = []; used = 0 }
        c.push(n)
        used += h
      }
      if (c.length) place(c, w, most)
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
      while (n < rest.length && c.length < 3 && off([...c, rest[n]]) < off(c)) c.push(rest[n++])
      place(c, Math.min(width(c), goal * 1.6))
    }
    return x - g
  })
  return { ...out, unit: 250 * k }
}

/** Pictures in columns that fill the height exactly, every one whole in its holder. Returns where they end. */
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
  if (s.w < 700) return stacked(items, groups, s)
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
  const goal = s.w < 700 ? s.w * 0.66 : Math.max(320, s.h * 0.62)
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
export function single(items: Item[], groups: Group[], s: Stage & { fullW: number; fullH: number; top: number }): Layout {
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, boxes: [], words: new Float32Array(groups.length * 3) }
  // Far enough apart that the next one's edge never shows beside this one.
  const step = s.w * (s.w < 1000 ? 1.16 : 1)
  let band = '', x = 0
  groups.forEach((grp, n) => {
    for (const i of grp.items) {
      const a = items[i].w / items[i].h
      // On a phone a film's controls go under its name, so the film gives up that much.
      const less = s.w < 700 && items[i].k === 's' ? 70 : 0, fullH = s.fullH - less
      const h = Math.min(fullH, s.fullW / a)
      if (grp.band !== band) out.boxes!.push({ text: yearOfBand(grp.band), x: x - s.w * 0.4, w: 60, lid: -s.h / 2, y: -s.h / 2 + 20, h: s.h - 20, cap: 20, pad: 8, num: 20 })
      band = grp.band
      put(out, i, x + s.w / 2, s.top - less / 2, h * a, h)
      x += step
    }
    out.words!.set([out.rect[grp.items[0] * 4] - s.w / 2, s.h / 2, s.w], n * 3)
  })
  return { ...out, unit: s.fullH, width: x }
}

/** All five, for one stage and one set of groups. */
export function layAll(items: Item[], groups: Group[], s: Stage & { fullW: number; fullH: number; top: number }): Layout[] {
  slim = s.w < 700
  return [everything(items, groups, s), years(items, groups, s), moments(items, groups, s), close(items, groups, s), single(items, groups, s)]
}
