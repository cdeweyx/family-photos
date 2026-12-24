// Where every picture sits at each closeness. Pure functions, so they can be tested without a screen.
// Left to right is always time. Everything is centered on the middle of the stage, like a river.
import type { Item } from '../core/types.ts'
import { THICK, spread as wide } from '../core/stripes.ts'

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
  /** The year numbers standing on the line: left edge, the middle of the line under them, height. One for each band, in order. */
  nums?: Num[]
  /** The middle of the line everything stands on, and how thick it is. */
  base?: number
  thick?: number
  road?: Road
}
export interface Num { text: string; x: number; y: number; h: number }
/** The line with everything in view. Two rows when there's a long stretch with nothing in it: that stretch is the way back. */
export interface Road {
  rows: { from: number; to: number; y: number }[]
  left: number
  right: number
  /** The stretch between the rows, how tight its turns are, and what it's called. */
  sweep: number
  turn: number
  label?: string
}
export interface Stage { w: number; h: number; pad: number }

const blank = (n: number) => ({ rect: new Float32Array(n * 4), alpha: new Float32Array(n) })
const put = (l: { rect: Float32Array; alpha: Float32Array }, i: number, x: number, y: number, w: number, h: number, a = 1) => {
  l.rect[i * 4] = x
  l.rect[i * 4 + 1] = y
  l.rect[i * 4 + 2] = w
  l.rect[i * 4 + 3] = h
  l.alpha[i] = a
}
const aspect = (it: Item) => Math.min(2.4, Math.max(0.5, it.w / it.h))

/** How much a picture deserves to be large. Ones picked by eye come first, in the order they were picked. */
const worth = (it: Item) => it.q + (it.face ?? 0) * 0.5 + Math.max(0, it.star ?? 0) * 2 - (it.dmg ? 1 : 0) - (it.star === -1 ? 1 : 0)
interface Block { i: number; x: number; y: number; w: number; h: number }

/** A few pictures packed into one block, best one largest. Everything in the place stands for something this way: a year from
 *  far out, a moment from closer. */
function block(best: number[], w: number, h: number, g: number): Block[] {
  if (w / h > 0.88 && best.length >= 3) {
    const a = Math.round((w - g) * 0.62), b = w - g - a, half = (h - g) / 2
    return [{ i: best[0], x: 0, y: 0, w: a, h }, { i: best[1], x: a + g, y: 0, w: b, h: half }, { i: best[2], x: a + g, y: half + g, w: b, h: half }]
  }
  const n = h > w * 1.22 ? Math.min(3, best.length - 1) : 0
  if (n < 2) return [{ i: best[0], x: 0, y: 0, w, h }]
  const cell = (w - g * (n - 1)) / n, top = Math.min(h * 0.32, Math.max(cell * (n === 2 ? 0.8 : 1.15), h - w * 1.34))
  return [{ i: best[0], x: 0, y: top + g, w, h: h - top - g }, ...best.slice(1, n + 1).map((i, k) => ({ i, x: k * (cell + g), y: 0, w: cell, h: top }))]
}
/** The best of a list, one from each stretch of it so they aren't four of the same second. The very best comes first. */
function leads(items: Item[], list: number[], n: number, first?: number): number[] {
  const by = (a: number, b: number) => worth(items[b]) - worth(items[a])
  const picked = list.filter((i) => (items[i].star ?? 0) > 0).sort(by)
  const top = first ?? picked[0] ?? list.reduce((a, b) => (worth(items[b]) > worth(items[a]) ? b : a))
  const out = [top, ...picked.filter((i) => i !== top)].slice(0, n)
  const rest = list.filter((i) => !out.includes(i))
  const want = Math.min(n - out.length, rest.length)
  if (want > 0) out.push(...spread(rest, want, (i) => worth(items[i])).sort(by))
  return out
}
/** Puts a block down, and everything else it stands for behind its largest picture. */
function stand(out: Layout, places: Block[], list: number[], x: number, y: number) {
  const b = places[0], shown = new Set(places.map((p) => p.i))
  for (const p of places) put(out, p.i, x + p.x + p.w / 2, y + p.y + p.h / 2, p.w, p.h)
  for (const i of list) if (!shown.has(i)) put(out, i, x + b.x + b.w / 2, y + b.y + b.h / 2, b.w * 0.5, b.h * 0.5, 0)
}
const yearOfBand = (band: string) => band.split('|').pop()!.slice(-2)
export function bandsOf(groups: Group[]) {
  const out: { band: string; groups: Group[]; items: number[]; gap?: Group['gap'] }[] = []
  for (const g of groups) {
    const b = out[out.length - 1]
    if (b && b.band === g.band) { b.groups.push(g); b.items.push(...g.items) } else out.push({ band: g.band, groups: [g], items: [...g.items], gap: g.gap })
  }
  return out
}

/** The whole life on one screen: every year a block of its best pictures, standing on the line that writes its number. */
export function everything(items: Item[], groups: Group[], s: Stage): Layout {
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, nums: [] }
  const bands = bandsOf(groups)
  const small = s.w < 700
  // A phone can't show forty years at a size worth looking at, so there it's one long row that slides.
  const room = small ? Math.max(s.w - s.pad * 2, bands.length * 118) : s.w - s.pad * 2
  const g = small ? 10 : 12, thin = 3
  const scale = small ? 0.86 : Math.min(1.9, Math.max(0.72, Math.min(s.w / 1440, s.h / 712)))
  // Where the empty years are is where the line turns around.
  let cut = small ? 0 : bands.findIndex((b) => b.gap?.wide === 1)
  if (cut < 1 && !small && bands.length > 9) cut = Math.ceil(bands.length / 2)
  const rows = cut > 0 ? [bands.slice(0, cut), bands.slice(cut)] : [bands]
  const top = -s.h / 2 + (small ? 8 : 10), low = small ? s.h / 2 - 66 : s.h / 2 + 62
  const turn = 33 * scale
  const tall = rows.length > 1 ? (low - top - turn * 2) / 2 : Math.min(low - top - (small ? 0 : 70), 520 * scale)
  const y1 = rows.length > 1 ? top + tall * 0.965 : small ? low : top + 40 + tall
  const weight = (b: { items: number[] }) => (b.items.length < 6 ? 0.94 : 1 + 0.42 * Math.min(1.6, Math.max(0, Math.log10(b.items.length / 20))))
  const cells = rows.map((row) => {
    const free = room - g * (row.length - 1), sum = row.reduce((a, b) => a + weight(b), 0)
    return row.map((b) => Math.min((small ? 170 : 250) * scale, (free * weight(b)) / sum))
  })
  // One height for every number, small enough for the narrowest year.
  const d = Math.min(86 * scale, ...rows.flatMap((row, k) => row.map((b, j) => (cells[k][j] + g - 6) / wide(yearOfBand(b.band)))))
  const t = d * THICK
  out.road = { rows: [], left: 0, right: room, sweep: y1 + turn * 2, turn }
  let at = 0, first = 0
  rows.forEach((row, k) => {
    const y = k ? low : y1
    const most = (k ? low - out.road!.sweep - turn * 0.9 : y1 - top) - d * 0.6
    let x = 0
    row.forEach((b, j) => {
      const n = b.items.length, w = cells[k][j]
      const h = Math.min(w * 2.1, most * (0.42 + 0.58 * Math.min(1, Math.log(n + 1) / Math.log(140))))
      stand(out, block(leads(items, b.items, 4), w, h, thin), b.items, x, y + t / 2 - d * 0.6 - h)
      out.nums!.push({ text: yearOfBand(b.band), x, y, h: d })
      x += w + g
    })
    out.road!.rows.push({ from: first, to: first + row.length, y })
    first += row.length
    at = Math.max(at, x - g)
  })
  if (rows.length > 1) out.road.label = rows[1][0].gap?.wide === 1 ? rows[1][0].gap.label : undefined
  out.width = small ? at : room
  // Everything is sized from a typical year's picture.
  out.unit = cells[0][0] || 100
  out.thick = t
  out.base = y1
  return out
}

/** The strip along the bottom: a sliver of every moment, wider when more was photographed. `rect` puts each picture at its
 *  own spot inside its moment, so a finger on the strip lands on a picture and not only a day. */
export function thread(items: Item[], groups: Group[], s: Stage): Layout & { slivers: { hero: number; x: number; w: number }[] } {
  const out = blank(items.length)
  const small = s.w < 700
  const room = s.w - s.pad * 2
  const gaps = groups.map((g, k) => (!k ? 0 : g.band === groups[k - 1].band ? 0 : (small ? 3 : 8) + (g.gap ? (small ? 6 : 34) * g.gap.wide : 0)))
  // Busy years are wider, but every year has room for its name.
  const many = new Map<string, number>()
  for (const g of groups) many.set(g.band, (many.get(g.band) ?? 0) + Math.pow(g.items.length, 0.45))
  const all = [...many.values()].reduce((a, v) => a + v, 0)
  const size = groups.map((g) => { const b = many.get(g.band)!; return (Math.pow(g.items.length, 0.45) / b) * (0.62 / many.size + (0.38 * b) / all) })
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
  const cell = full / 3
  const head = small ? 34 : 0, foot = 24, between = small ? 26 : 30
  const out = blank(items.length)
  const boxes: LaneBox[] = []
  const marks: LaneMark[] = []
  let y = -s.h / 2 + (small ? 6 : 14)
  for (const lane of list) {
    const top = y
    y += head
    const heroes = new Set(lane.groups.map((g) => g.hero))
    const of = (i: number) => worth(items[i]) + (heroes.has(i) ? 0.2 : 0)
    const years = [...new Set(lane.groups.map(yearKey))].map((k) => ({ k, list: lane.groups.filter((g) => yearKey(g) === k).flatMap((g) => g.items) }))
    // A year or two too many: everyone makes a little room, so nobody ends up alone on a second row.
    const fits = (room - (years.length - 1) * gap) / years.length
    const lead = !small && fits < full && fits >= full * 0.62 ? fits : full
    // Spare room on the shelf goes to the fullest years, a column of three at a time.
    const extra = years.map(() => 0)
    let spare = room - years.length * lead - (years.length - 1) * gap
    while (!small && spare >= cell) {
      let best = -1, need = 2
      years.forEach((v, n) => { const left = (v.list.length - 1 - extra[n] * 3) / (extra[n] + 1); if (left >= need) { need = left; best = n } })
      if (best < 0) break
      extra[best]++
      spare -= cell
    }
    let x = side
    years.forEach((v, n) => {
      const w = lead + extra[n] * cell
      if (x > side && x + w > side + room + 1) { x = side; y += lead + foot + 6 }
      const best = v.list.reduce((a, b) => (of(b) > of(a) ? b : a))
      const rest = v.list.filter((i) => i !== best)
      const shown = new Set(spread(rest, extra[n] * 3, of))
      let k = 0
      for (const i of rest) {
        if (!shown.has(i)) { put(out, i, x + lead / 2, y + lead / 2, lead * 0.5, lead * 0.5, 0); continue }
        const col = Math.floor(k / 3), row = k % 3
        put(out, i, x + lead + (col + 0.5) * cell + 1, y + (row + 0.5) * cell, cell - 2, cell - 2)
        k++
      }
      put(out, best, x + lead / 2 - 1, y + lead / 2, lead - 2, lead - 2)
      marks.push({ label: v.k, x, y: y + lead + 3 })
      x += w + gap
    })
    boxes.push({ key: lane.key, label: lane.label, sub: lane.sub, y: top, h: lead })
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

/** Up close everything stands on one straight line, with room under it for names and dates. */
const ground = (s: Stage) => {
  // A year begins with its number. It's the line itself bending, so the two are always equally thick.
  const num = Math.min(s.h * 0.37, s.w * (s.w < 700 ? 0.4 : 0.26))
  const thick = num * THICK, base = s.h / 2 - (s.w < 700 ? 74 : 102)
  return { num, thick, base, floor: base - thick / 2, tall: base - thick / 2 + s.h / 2 - (s.w < 700 ? 0 : 8) }
}
/** Inside a year: every moment is a block of its own, the way every year is one from farther out. */
export function years(items: Item[], groups: Group[], s: Stage): Layout {
  const { num: d, thick, base, floor, tall } = ground(s)
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, nums: [], base, thick }
  const size = Math.min(1.8, Math.max(0.6, s.h / 712))
  let x = 0
  let band = ''
  for (const grp of groups) {
    if (band !== grp.band) {
      if (band) x += grp.gap ? 90 + Math.min(330, s.w * 0.4) * grp.gap.wide : 90
      const text = yearOfBand(grp.band)
      out.nums!.push({ text, x, y: base, h: d })
      x += wide(text) * d + 34 * size
    } else x += 30 * size
    band = grp.band
    const n = grp.items.length, big = Math.min(1, Math.log(n + 1) / Math.log(40))
    const w = Math.round((190 + 70 * big + (n > 60 ? 150 : 0)) * size)
    const h = Math.min(w * (n > 60 ? 1.1 : 1.95), tall * (0.5 + 0.42 * big))
    stand(out, block(leads(items, grp.items, 4, items[grp.hero].dmg ? undefined : grp.hero), w, h, 4), grp.items, x, floor - h)
    x += w
  }
  return { ...out, unit: 250 * size, width: x }
}

/** Fills a column of the given height exactly, keeping every picture whole. */
function column(items: Item[], list: number[], height: number, gutter: number) {
  const w = (height - gutter * (list.length - 1)) / list.reduce((a, i) => a + 1 / aspect(items[i]), 0)
  return { w, h: list.map((i) => w / aspect(items[i])) }
}

/** Moments as spreads: the best picture large, a few beside it, the rest tucked behind it. */
export function moments(items: Item[], groups: Group[], s: Stage): Layout {
  const { num: d, thick, base, floor, tall } = ground(s)
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, nums: [], base, thick }
  const g = 6
  let x = 0
  let band = ''
  for (const grp of groups) {
    if (band !== grp.band) {
      if (band) x += grp.gap ? 120 + Math.min(330, s.w * 0.45) * grp.gap.wide : 120
      const text = yearOfBand(grp.band)
      out.nums!.push({ text, x, y: base, h: d })
      x += wide(text) * d + 44
    } else x += 44
    band = grp.band
    const best = grp.items.length <= 7 ? grp.items : pick(items, grp, 7)
    const rest = best.filter((i) => i !== grp.hero)
    // Bigger moments stand taller, and heights breathe so the row never looks like a wall.
    const breathe = 0.5 + 0.5 * Math.sin(grp.items[0] * 12.9898)
    const H = tall * Math.min(1, 0.6 + 0.1 * Math.log2(grp.items.length) + 0.1 * breathe)
    const from = floor - H
    const heroH = Math.min(H, (s.w * 0.7) / aspect(items[grp.hero]))
    const heroW = heroH * aspect(items[grp.hero])
    const side = grp.items[0] % 3 === 1 && rest.length > 2
    const cols: number[][] = []
    const per = rest.length <= 1 ? 1 : rest.length === 4 ? 2 : 3
    for (let k = 0; k < rest.length; k += per) cols.push(rest.slice(k, k + per))
    if (cols.length > 1 && cols[cols.length - 1].length === 1 && per === 3) cols[cols.length - 1].unshift(cols[cols.length - 2].pop()!)
    const placeHero = () => {
      put(out, grp.hero, x + heroW / 2, floor - heroH / 2, heroW, heroH)
      x += heroW + g
    }
    if (!side) placeHero()
    cols.forEach((c, k) => {
      const c1 = column(items, c, Math.min(H, c.length === 1 ? H * 0.5 : H), g)
      const maxW = s.w * 0.42
      const f = c1.w > maxW ? maxW / c1.w : 1
      let y = Math.max(from, floor - (c1.h.reduce((a, b) => a + b, 0) * f + g * (c.length - 1)))
      c.forEach((i, j) => {
        const h = c1.h[j] * f
        put(out, i, x + (c1.w * f) / 2, y + h / 2, c1.w * f, h)
        y += h + g
      })
      x += c1.w * f + g
      if (side && k === 0) placeHero()
    })
    if (side && !cols.length) placeHero()
    x -= g
    const hr = grp.hero * 4
    const shown = new Set(best)
    for (const i of grp.items) if (!shown.has(i)) put(out, i, out.rect[hr], out.rect[hr + 1], out.rect[hr + 2] * 0.5, out.rect[hr + 3] * 0.5, 0)
  }
  return { ...out, unit: s.h * 0.26, width: x }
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
  const { num: d, thick, base, floor, tall: H } = ground(s)
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, nums: [], base, thick }
  const g = 8
  let x = 0
  let band = ''
  for (const grp of groups) {
    if (band !== grp.band) {
      if (band) x += grp.gap ? 160 + Math.min(330, s.w * 0.45) * grp.gap.wide : 160
      const text = yearOfBand(grp.band)
      out.nums!.push({ text, x, y: base, h: d })
      x += wide(text) * d + 56
    } else x += 72
    band = grp.band
    const goal = s.w < 700 ? s.w * 0.62 : Math.max(300, s.h * 0.58)
    let k = 0
    while (k < grp.items.length) {
      // Add pictures until the column is about as wide as we'd like.
      const c = [grp.items[k++]]
      // Whichever is nearer to it, with one more or without. Going closer should never make a picture smaller.
      const off = (l: number[]) => Math.abs(Math.log(column(items, l, H, g).w / goal))
      while (k < grp.items.length && off([...c, grp.items[k]]) < off(c)) c.push(grp.items[k++])
      let { w, h } = column(items, c, H, g)
      let colH = H
      if (w > goal * 1.7) {
        const f = (goal * 1.7) / w
        w *= f
        h = h.map((v) => v * f)
        colH = h.reduce((a, b) => a + b, 0) + g * (h.length - 1)
      }
      let y = floor - colH
      c.forEach((i, j) => {
        put(out, i, x + w / 2, y + h[j] / 2, w, h[j])
        y += h[j] + g
      })
      x += w + g
    }
    x -= g
  }
  return { ...out, unit: s.h * 0.5, width: x }
}

/** One picture at a time. */
export function single(items: Item[], groups: Group[], s: Stage & { fullH: number; top: number }): Layout {
  const out: Layout = { ...blank(items.length), unit: 1, width: 0, nums: [], base: s.h / 2 + (s.w < 700 ? 40 : 52), thick: s.w < 700 ? 10 : 13 }
  const gap = s.w < 700 ? 24 : 56
  let band = ''
  const boxW = s.w - (s.w < 700 ? 0 : 2 * 76)
  let x = 0
  for (const grp of groups) for (const i of grp.items) {
    const a = items[i].w / items[i].h
    const h = Math.min(s.fullH, boxW / a)
    const w = h * a
    // Each picture owns at least most of a screen, so neighbors only peek in.
    const own = Math.max(w, s.w * (s.w < 700 ? 1 : 0.6))
    if (grp.band !== band) out.nums!.push({ text: yearOfBand(grp.band), x, y: out.base!, h: 40 })
    band = grp.band
    put(out, i, x + own / 2, s.top, w, h)
    x += own + gap
  }
  return { ...out, unit: s.fullH, width: Math.max(0, x - gap) }
}

/** All five, for one stage and one set of groups. */
export function layAll(items: Item[], groups: Group[], s: Stage & { fullH: number; top: number }): Layout[] {
  return [everything(items, groups, s), years(items, groups, s), moments(items, groups, s), close(items, groups, s), single(items, groups, s)]
}
