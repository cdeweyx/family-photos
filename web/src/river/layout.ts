// Where every picture sits at each closeness. Pure functions, so they can be tested without a screen.
// Left to right is always time. Everything is centered on the middle of the stage, like a river.
import type { Item } from '../core/types.ts'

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

const lead = (it: Item) => (it.dmg ? -1 : (it.face ?? 0) > 0.03 ? 0.5 + it.q * 0.5 + Math.min(0.4, it.face ?? 0) : it.q * 0.4)

/** The whole life on one screen. Crowded years use smaller pictures, so one busy year never drowns out a childhood,
 *  and every year holds up a few faces big enough to know. */
export function everything(items: Item[], groups: Group[], s: Stage): Layout {
  // A phone can't show forty years at a size worth looking at, so there it runs past the edges and slides.
  const room = s.w < 700 ? s.w * 3.2 : s.w - s.pad * 2
  const bands: { items: number[]; heroes: number[]; gap?: Group['gap'] }[] = []
  let was = ''
  for (const g of groups) {
    if (!bands.length || was !== g.band) bands.push({ items: [], heroes: [], gap: g.gap })
    was = g.band
    bands[bands.length - 1].items.push(...g.items)
    bands[bands.length - 1].heroes.push(g.hero)
  }
  const most = Math.max(1, ...bands.map((b) => b.items.length))
  const small = s.w < 700
  const gap = Math.min(small ? 12 : 16, (room * 0.2) / Math.max(1, bands.length))
  const empty = small ? 70 : 96
  const between = bands.map((b, k) => (k ? (b.gap ? gap + (empty - gap) * b.gap.wide : gap) : 0))
  const plan = (unit: number) => bands.map((b) => {
    const n = b.items.length
    const cell = Math.min(small ? 60 : 120, unit * Math.pow(n, -0.21))
    const tall = Math.max(1, Math.floor((s.h * 0.96 * Math.pow(n / most, 0.17)) / cell))
    return { ...b, cell, block: bloom(items, b.items, b.heroes, tall, Math.min(small ? 120 : 178, s.h * 0.3) / cell, 0.75) }
  })
  const width = (p: ReturnType<typeof plan>) => p.reduce((w, b, k) => w + b.block.across * b.cell + between[k], 0)
  let lo = 1, hi = s.h
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    if (width(plan(mid)) <= room) lo = mid
    else hi = mid
  }
  const out = blank(items.length)
  const done = plan(lo)
  let x = 0
  let biggest = 0
  done.forEach((b, k) => {
    x += between[k]
    const gutter = Math.min(2, b.cell * 0.08)
    for (const p of b.block.places) {
      const size = p.s * b.cell - gutter
      put(out, p.i, x + (p.cx + p.s / 2) * b.cell, (p.cy + p.s / 2) * b.cell, size, size)
    }
    x += b.block.across * b.cell
    biggest = Math.max(biggest, b.cell)
  })
  return { ...out, unit: Math.max(3, Math.min(...done.map((b) => b.cell), biggest)), width: x }
}

/** One year: a leaf of small squares around its few best pictures. Left to right is still time. cy is 0 at the middle. */
function bloom(items: Item[], list: number[], heroes: number[], tall: number, biggest: number, slim: number) {
  const n = list.length
  // One from each part of the year, people before places.
  const worth = (i: number) => items[i].q + (items[i].face ?? 0) * 0.5 - (items[i].dmg ? 1 : 0)
  const parts = Math.min(6, Math.max(1, Math.ceil(n / 14)))
  const best = Array.from({ length: parts }, (_, k) => list.slice(Math.floor((k * n) / parts), Math.floor(((k + 1) * n) / parts)))
    .map((l) => { const h = l.filter((i) => heroes.includes(i)); return (h.some((i) => items[i].face) ? h : l).reduce((a, b) => (worth(b) > worth(a) ? b : a)) })
    .sort((a, b) => worth(b) - worth(a))
  // How big, in squares. The first is the face of the year.
  const top = Math.min(Math.floor(biggest), Math.floor(tall * 0.62), Math.max(1, Math.floor(Math.sqrt(n) * slim)))
  const sizes = [1, 0.62, 0.62, 0.45, 0.45, 0.45].map((f) => Math.max(1, Math.round(top * f))).filter((z, k) => z > 1 && k <= n / 14).slice(0, best.length)
  const big = new Map(sizes.map((z, k) => [best[k], z]))
  const need = n + [...big.values()].reduce((a, z) => a + z * z - 1, 0)
  for (let across = Math.max(1, ...sizes, Math.ceil(need / tall)); ; across++) {
    const rows = Array.from({ length: across }, (_, c) => Math.max(1, Math.round(tall * (across < 4 ? 1 : 0.5 + 0.5 * Math.sin((Math.PI * (c + 0.7)) / (across + 0.4))))))
    if (rows.reduce((a, r) => a + r, 0) < need) continue
    const used = new Uint8Array(across * tall)
    const open = (c: number, r: number) => c >= 0 && c < across && r >= Math.floor((tall - rows[c]) / 2) && r < Math.floor((tall - rows[c]) / 2) + rows[c] && !used[c * tall + r]
    const places: { i: number; s: number; cx: number; cy: number }[] = []
    let ok = true
    for (const [i, z] of big) {
      const goal = (list.indexOf(i) / Math.max(1, n - 1)) * (across - z)
      let at: [number, number] | null = null, score = Infinity
      for (let c = 0; c + z <= across; c++) for (let r = 0; r + z <= tall; r++) {
        const d = Math.abs(c - goal) + 0.55 * Math.abs(r + z / 2 - tall / 2)
        if (d >= score) continue
        let fits = true
        for (let y = r; y < r + z && fits; y++) for (let x = c; x < c + z && fits; x++) fits = open(x, y)
        if (fits) { score = d; at = [c, r] }
      }
      if (!at) { ok = false; break }
      for (let y = at[1]; y < at[1] + z; y++) for (let x = at[0]; x < at[0] + z; x++) used[x * tall + y] = 1
      places.push({ i, s: z, cx: at[0], cy: at[1] - tall / 2 })
    }
    if (!ok) continue
    const rest = list.filter((i) => !big.has(i))
    let k = 0
    // The last columns may have room to spare, so what's left is spread over all of them.
    const free = rows.map((_, c) => Array.from({ length: tall }, (_, r) => r).filter((r) => open(c, r)))
    const total = free.reduce((a, f) => a + f.length, 0)
    let seen = 0
    free.forEach((f) => {
      seen += f.length
      const upto = Math.min(rest.length, Math.round((seen / total) * rest.length))
      const mine = rest.slice(k, Math.max(k, upto)).sort((a, b) => items[b].q - items[a].q)
      k = Math.max(k, upto)
      const c = free.indexOf(f)
      f.sort((a, b) => Math.abs(a + 0.5 - tall / 2) - Math.abs(b + 0.5 - tall / 2))
      mine.forEach((i, j) => places.push({ i, s: 1, cx: c, cy: f[j] - tall / 2 }))
    })
    return { across, places }
  }
}

/** The strip along the bottom: a sliver of every moment, wider when more was photographed. `rect` puts each picture at its
 *  own spot inside its moment, so a finger on the strip lands on a picture and not only a day. */
export function thread(items: Item[], groups: Group[], s: Stage): Layout & { slivers: { hero: number; x: number; w: number }[] } {
  const out = blank(items.length)
  const small = s.w < 700
  const room = s.w - s.pad * 2
  const gaps = groups.map((g, k) => (!k ? 0 : g.band === groups[k - 1].band ? 0 : (small ? 3 : 8) + (g.gap ? (small ? 6 : 34) * g.gap.wide : 0)))
  const size = groups.map((g) => Math.pow(g.items.length, 0.45))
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
    const worth = (i: number) => items[i].q + (items[i].face ?? 0) * 0.5 + (heroes.has(i) ? 0.2 : 0) + (items[i].star ? 2 : 0) - (items[i].dmg ? 1 : 0)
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
      const best = v.list.reduce((a, b) => (worth(b) > worth(a) ? b : a))
      const rest = v.list.filter((i) => i !== best)
      const shown = new Set(spread(rest, extra[n] * 3, worth))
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
function spread(list: number[], n: number, worth: (i: number) => number): number[] {
  if (list.length <= n) return list
  return Array.from({ length: n }, (_, k) => list.slice(Math.floor((k * list.length) / n), Math.floor(((k + 1) * list.length) / n))).filter((l) => l.length).map((l) => l.reduce((a, b) => (worth(b) > worth(a) ? b : a)))
}
const yearKey = (g: Group) => g.band.split('|').pop()!

/** Inside a year every moment is a leaf of its own, the way every year is one from farther out: its clearest face large, more
 *  people around it, and runs of things and views small. There's room under each for its name. */
export function years(items: Item[], groups: Group[], s: Stage): Layout {
  const out = blank(items.length)
  const cell = Math.max(30, Math.min(58, s.h / 14.5))
  const rows = Math.max(6, Math.floor((s.h * 0.87) / cell))
  const empty = Math.min(420, s.w * 0.5)
  let x = 0
  let band = ''
  for (const grp of groups) {
    const between = cell * 2.4
    x += band === '' ? 0 : band === grp.band ? cell * 0.62 : grp.gap ? between + (empty - between) * grp.gap.wide : between
    band = grp.band
    const { across, places } = leaf(items, grp, rows)
    for (const p of places) {
      const size = p.s * cell - 3
      put(out, p.i, x + (p.cx + p.s / 2) * cell, (p.cy + p.s / 2) * cell - cell * 0.55, size, size)
    }
    // Even a narrow one gets room for its name.
    x += Math.max(across, 3.6) * cell
  }
  return { ...out, unit: cell * 2, width: x }
}

/** One moment in squares, left to right in time and widest around the middle. cy is 0 at the middle. */
function leaf(items: Item[], grp: Group, rows: number) {
  const list = grp.items, n = list.length
  const face = list.reduce((a, i) => (lead(items[i]) > lead(items[a]) ? i : a), grp.hero)
  const first = lead(items[face]) > 0.5 ? face : grp.hero
  const head = items[first].dmg ? 2 : n >= 24 ? 5 : 4
  const people = list.filter((i) => i !== first && !items[i].dmg && (n <= 7 || lead(items[i]) > 0.5)).sort((a, b) => lead(items[b]) - lead(items[a])).slice(0, n <= 7 ? 6 : Math.ceil(n * 0.35))
  const two = new Set(people)
  const need = head * head + people.length * 4 + (n - 1 - people.length)
  // Even, so pairs sit side by side.
  const start = Math.max(head, 2 * Math.round(Math.sqrt(need / 2.1) / 2), Math.ceil(need / rows))
  for (let across = start; ; across++) {
    const tall = Math.min(rows, Math.max(head, Math.ceil((need / across) * 1.12) + (across > head ? 1 : 0)))
    if (across * tall < need) continue
    const used = new Uint8Array(across * tall)
    const places: { i: number; s: number; cx: number; cy: number }[] = []
    const set = (i: number, z: number, goal: number) => {
      let at = -1, score = Infinity
      for (let c = 0; c + z <= across; c++) for (let r = 0; r + z <= tall; r++) {
        const d = Math.abs(c + z / 2 - goal) * 0.8 + Math.abs(r + z / 2 - tall / 2)
        if (d >= score) continue
        let fits = true
        for (let x = c; x < c + z && fits; x++) for (let y = r; y < r + z && fits; y++) fits = !used[x * tall + y]
        if (fits) { score = d; at = c * tall + r }
      }
      if (at < 0) return false
      const cx = Math.floor(at / tall), cy = at % tall
      for (let x = cx; x < cx + z; x++) for (let y = cy; y < cy + z; y++) used[x * tall + y] = 1
      places.push({ i, s: z, cx, cy: cy - tall / 2 })
      return true
    }
    const goal = (i: number) => ((list.indexOf(i) + 0.5) / n) * across
    if (set(first, head, goal(first)) && people.every((i) => set(i, 2, goal(i))) && list.every((i) => i === first || two.has(i) || set(i, 1, goal(i)))) return { across, places }
  }
}

/** Fills a column of the given height exactly, keeping every picture whole. */
function column(items: Item[], list: number[], height: number, gutter: number) {
  const w = (height - gutter * (list.length - 1)) / list.reduce((a, i) => a + 1 / aspect(items[i]), 0)
  return { w, h: list.map((i) => w / aspect(items[i])) }
}

/** Moments as spreads: the best picture large, a few beside it, the rest tucked behind it. */
export function moments(items: Item[], groups: Group[], s: Stage): Layout {
  const out = blank(items.length)
  const g = 6
  let x = 0
  let band = ''
  for (const grp of groups) {
    x += band === '' ? 0 : band === grp.band ? 44 : grp.gap ? 150 + Math.min(310, s.w * 0.45) * grp.gap.wide : 96
    band = grp.band
    const best = grp.items.length <= 7 ? grp.items : pick(items, grp, 7)
    const rest = best.filter((i) => i !== grp.hero)
    // Bigger moments stand taller, and heights breathe so the row never looks like a wall.
    const breathe = 0.5 + 0.5 * Math.sin(grp.items[0] * 12.9898)
    const H = s.h * Math.min(0.94, 0.5 + 0.1 * Math.log2(grp.items.length) + 0.1 * breathe)
    const heroH = Math.min(H, (s.w * 0.7) / aspect(items[grp.hero]))
    const heroW = heroH * aspect(items[grp.hero])
    const side = grp.items[0] % 3 === 1 && rest.length > 2
    const cols: number[][] = []
    const per = rest.length <= 1 ? 1 : rest.length === 4 ? 2 : 3
    for (let k = 0; k < rest.length; k += per) cols.push(rest.slice(k, k + per))
    if (cols.length > 1 && cols[cols.length - 1].length === 1 && per === 3) cols[cols.length - 1].unshift(cols[cols.length - 2].pop()!)
    const placeHero = () => {
      const top = -H / 2
      put(out, grp.hero, x + heroW / 2, top + heroH / 2, heroW, heroH)
      x += heroW + g
    }
    if (!side) placeHero()
    cols.forEach((c, k) => {
      const c1 = column(items, c, Math.min(H, c.length === 1 ? H * 0.5 : H), g)
      const maxW = s.w * 0.42
      const f = c1.w > maxW ? maxW / c1.w : 1
      let y = -H / 2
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
  const out = blank(items.length)
  const g = 8
  // Room underneath for the name and date, so they never run into the strip.
  const H = s.h - (s.w < 700 ? 40 : 58)
  let x = 0
  let band = ''
  for (const grp of groups) {
    x += band === '' ? 0 : band === grp.band ? 72 : grp.gap ? 190 + Math.min(330, s.w * 0.45) * grp.gap.wide : 120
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
      let y = -colH / 2 - (s.w < 700 ? 16 : 26)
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
  const out = blank(items.length)
  const gap = s.w < 700 ? 24 : 56
  const boxW = s.w - (s.w < 700 ? 0 : 2 * 76)
  let x = 0
  for (const grp of groups) for (const i of grp.items) {
    const a = items[i].w / items[i].h
    const h = Math.min(s.fullH, boxW / a)
    const w = h * a
    // Each picture owns at least most of a screen, so neighbors only peek in.
    const own = Math.max(w, s.w * (s.w < 700 ? 1 : 0.6))
    put(out, i, x + own / 2, s.top, w, h)
    x += own + gap
  }
  return { ...out, unit: s.fullH, width: Math.max(0, x - gap) }
}

/** All five, for one stage and one set of groups. */
export function layAll(items: Item[], groups: Group[], s: Stage & { fullH: number; top: number }): Layout[] {
  return [everything(items, groups, s), years(items, groups, s), moments(items, groups, s), close(items, groups, s), single(items, groups, s)]
}
