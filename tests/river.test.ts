import { describe, expect, it } from 'vitest'
import { developed, sheetsFirst } from '../web/src/core/textures.ts'
import { cellsOf } from '../web/src/river/gpu.ts'
import type { Catalog, Item, Moment } from '../web/src/core/types.ts'
import { asRead, close, everything, layAll, moments, restAt, single, years } from '../web/src/river/layout.ts'
import { bound } from '../web/src/river/binding.ts'
import { ageless, captionOf, filed, tellsAge, timeline, unfit, when } from '../web/src/river/groups.ts'
import { applyEdits, spanOf } from '../shared/apply.ts'
import { buildIndex, find, says } from '../web/src/river/find.ts'
import { HOLD, cuts, endOf, lamp, opensAt, startOf, stopsOf } from '../web/src/river/stops.ts'
import { bend, meant, Spring } from '../web/src/core/spring.ts'
import { among, swell } from '../web/src/river/swell.ts'
import { lying, narrow } from '../web/src/core/size.ts'
import { TOP, offer, seats } from '../web/src/river/seats.ts'
import { say, tapeName } from '../web/src/core/time.ts'
import { titleOf } from '../web/src/core/title.ts'

const item = (n: number, d: string, extra: Partial<Item> = {}): Item => {
  const [t, t2] = spanOf(d)
  return { id: `p${String(n).padStart(4, '0')}`, k: 'p', w: n % 3 ? 3000 : 2000, h: n % 3 ? 2000 : 3000, d, t, t2, conf: 4, ev: [], q: (n * 37 % 100) / 100, c: '888888', src: `x/${n}.jpg`, ...extra }
}
function made(sizes: [string, number][]): Catalog {
  const items: Item[] = [], ms: Moment[] = []
  for (const [d, n] of sizes) {
    const from = items.length
    for (let i = 0; i < n; i++) items.push(item(items.length, d))
    ms.push({ id: `m-${items[from].id}`, from, to: items.length, hero: items[from].id, t: items[from].t, t2: items[from].t2, conf: 4 })
  }
  return { made: '', micro: { stamp: '', pages: 1, cell: 64, page: 2048 }, items, moments: ms, videos: [], people: [], gaps: [] }
}
const stage = { w: 1440, h: 700, pad: 48, fullW: 1000, fullH: 650, top: 0 }
const cat = made([['1969-07-04', 9], ['1969-12-25', 1], ['1998-09-14', 40], ['2003-06-01', 3], ['2008-10-06', 300], ['2008-12-25', 12], ['2009-07-04', 2]])

describe('years', () => {
  it('files every moment under one year, never going backward', () => {
    const c = made([['1969-07', 2], ['1969/1972', 2], ['1971-05', 2], ['1970/1973', 2], ['1998-08', 2]])
    expect([...filed(c.moments).values()]).toEqual([1969, 1969, 1971, 1971, 1998])
  })
  it('says which years are empty, and never for years a filter hid', () => {
    const c = made([['1973-07', 2], ['1998-08', 2], ['2003-01', 2], ['2006-01', 2]])
    c.gaps = [{ year: 2005, folders: 3 }]
    expect(timeline(c).map((g) => g.gap && [g.gap.label, g.gap.sub])).toEqual([undefined, ['1974 to 1997', 'No pictures yet'], ['1999 to 2002', 'No pictures yet'], undefined])
    expect(timeline(c, (_, i) => i < 2 || i > 5)[1].gap).toBeUndefined()
  })
})

describe('captions', () => {
  const [a, b, c] = [item(1, '1970-05', { name: 'Robot', ns: 'looking' }), item(2, '1970-05', { name: 'Ramp at the robot fair', ns: 'looking' }), item(3, '1970-05', { name: 'Robot on a ramp' })]
  const m: Moment = { id: 'm', from: 0, to: 3, hero: a.id, title: 'Kite at the robot fair', t: a.t, t2: a.t2, conf: 4 }
  it("gives a moment's title to its best picture, and another picture its own name when someone gave it one", () => {
    expect([a, b, c].map((it) => captionOf(it, m))).toEqual(['Kite at the robot fair', 'Ramp at the robot fair', 'Kite at the robot fair'])
  })
})

describe('layouts', () => {
  const groups = timeline(cat)
  const all = { everything: everything(cat.items, groups, stage), years: years(cat.items, groups, stage), moments: moments(cat.items, groups, stage), close: close(cat.items, groups, stage), single: single(cat.items, groups, stage) }
  const pages = Object.entries(all).filter(([k]) => k !== 'everything')
  it.each(pages)('%s places every picture once, inside its bounds, with a real size', (name, l) => {
    for (let i = 0; i < cat.items.length; i++) {
      const [x, y, w, h] = l.rect.subarray(i * 4, i * 4 + 4)
      expect(w, `${name} ${i}`).toBeGreaterThan(0)
      expect(h).toBeGreaterThan(0)
      expect(x - w / 2).toBeGreaterThan(-1)
      expect(x + w / 2).toBeLessThan(l.width + Math.max(2, stage.w))
      if (name !== 'single') expect(Math.abs(y) + h / 2).toBeLessThan(stage.h / 2 + 2)
    }
  })
  it('fits the whole life on one screen', () => expect(all.everything.width).toBeLessThanOrEqual(stage.w - 2 * stage.pad + 0.5))
  it.each(['years', 'close'] as const)('%s never overlaps two pictures', (k) => {
    const r = all[k].rect, shown = all[k].alpha
    for (let a = 0; a < cat.items.length; a++) for (let b = a + 1; b < cat.items.length; b++) {
      // What waits behind another picture isn't there to be seen.
      if (!shown[a] || !shown[b]) continue
      const dx = Math.abs(r[a * 4] - r[b * 4]) - (r[a * 4 + 2] + r[b * 4 + 2]) / 2
      const dy = Math.abs(r[a * 4 + 1] - r[b * 4 + 1]) - (r[a * 4 + 3] + r[b * 4 + 3]) / 2
      if (dx < -0.6 && dy < -0.6) throw new Error(`${a} and ${b} overlap in ${k}`)
    }
  })
  it.each([[1440, 700], [393, 560], [844, 276]])('rests on every picture somewhere real, even one whose moment waits behind the cover (%i wide)', (w, h) => {
    // Nothing in the Christmas of 1969 is worth showing large, so from a year away none of it is drawn.
    const c = made([['1969-07-04', 9], ['1969-12-25', 2], ['1998-09-14', 40]]); for (const i of [9, 10]) c.items[i].star = -1
    const g = timeline(c), s = { ...stage, w, h }, l = layAll(c.items, g, s), poor = g.find((x) => x.items.includes(9))!
    expect(poor.items.some((i) => l[1].alpha[i] > 0)).toBe(false)
    for (const z of [1, 2, 3]) for (const x of g) for (const i of x.items) { const at = restAt(l[z], x.items, i, w); expect(Number.isFinite(at), `${i} at ${z}`).toBe(true); expect(at).toBeGreaterThan(0); expect(at).toBeLessThan(w) }
    // It's behind the cover, and the cover takes the middle.
    expect(restAt(l[1], poor.items, 9, w)).toBe(w / 2)
    const front = c.items.findIndex((_, i) => i < 9 && l[1].alpha[i] > 0); expect([...l[1].rect.subarray(36, 38)]).toEqual([...l[1].rect.subarray(front * 4, front * 4 + 2)])
    // Not the first book's cover when it's in a later one.
    const later = made([['1969-07-04', 9], ['1998-09-14', 40], ['1998-12-25', 1]]); later.items[49].star = -1
    const [, y] = layAll(later.items, timeline(later), s), book = y.boxes![1]; expect(y.rect[49 * 4]).toBeGreaterThan(book.x)
  })
  it.each([[667, 127], [600, 196], [320, 256], [700, 76]])('gives every picture a place in a small window (%i by %i)', (w, h) => {
    for (const l of layAll(cat.items, groups, { ...stage, head: 80, pad: 16, w, h })) for (const v of l.rect) if (!Number.isFinite(v)) throw new Error('a picture lost its place')
  })
  it('lays an open year in one row on a phone held sideways, as tall as the room allows', () => {
    const s = { ...stage, w: 844, h: 276 }, l = years(cat.items, groups, s), shown = cat.items.map((_, i) => i).filter((i) => l.alpha[i])
    expect(shown.length).toBeGreaterThan(5)
    for (const i of shown) { expect(Math.abs(l.rect[i * 4 + 1]) + l.rect[i * 4 + 3] / 2).toBeLessThan(s.h / 2); expect(l.rect[i * 4 + 3]).toBeGreaterThan(s.h * 0.5) }
    const xs = shown.map((i) => [l.rect[i * 4] - l.rect[i * 4 + 2] / 2, l.rect[i * 4] + l.rect[i * 4 + 2] / 2]).sort((p, q) => p[0] - q[0])
    for (let k = 1; k < xs.length; k++) expect(xs[k][0]).toBeGreaterThan(xs[k - 1][1])
  })
  it.each([['a desk', stage], ['a phone', { ...stage, w: 390, h: 640, pad: 16 }]])('reads an open album down each column, then the next, on %s', (_, s) => {
    const l = years(cat.items, groups, s), list = asRead(l, groups.flatMap((g) => g.items)), left = (i: number) => l.rect[i * 4] - l.rect[i * 4 + 2] / 2
    expect(list.length).toBe(cat.items.filter((_, i) => l.alpha[i] > 0.5).length)
    for (let k = 1; k < list.length; k++) { const [a, b] = [list[k - 1], list[k]]; if (left(b) - left(a) < 40) expect(l.rect[b * 4 + 1]).toBeGreaterThan(l.rect[a * 4 + 1]); else expect(left(b)).toBeGreaterThan(left(a)) }
  })
  it('hangs the second picture right under the first on a phone, whatever shape they are', () => {
    const c = made(Array.from({ length: 24 }, (_, n) => [`2008-${String(1 + (n >> 1)).padStart(2, '0')}-${n % 2 ? 20 : 10}`, 1 + n % 5]))
    for (const w of [360, 390, 430]) for (const h of [540, 630, 720]) {
      const s = { w, h, pad: 16, fullW: w, fullH: h, top: 0 }, l = years(c.items, timeline(c), s), r = l.rect, shown = c.items.map((_, i) => i).filter((i) => l.alpha[i])
      const cols = new Map<number, number[]>()
      for (const i of shown) { const x = Math.round(r[i * 4] - r[i * 4 + 2] / 2); cols.set(x, [...(cols.get(x) ?? []), i]) }
      const pairs = [...cols.values()].filter((c) => c.length === 2).map((c) => c.sort((a, b) => r[a * 4 + 1] - r[b * 4 + 1]))
      expect(pairs.length).toBeGreaterThan(2)
      for (const [a, b] of pairs) {
        const gap = r[b * 4 + 1] - r[b * 4 + 3] / 2 - (r[a * 4 + 1] + r[a * 4 + 3] / 2)
        expect(gap).toBeGreaterThan(40)
        // Its words, one line or two, and no more than the little that lines it up with the next column.
        expect(gap).toBeLessThan(44 + 10 + 22 + 41)
        expect(r[b * 4 + 1] + r[b * 4 + 3] / 2).toBeLessThan(h / 2 + 2)
      }
    }
  })
  it('gives a film room for its controls when they would be over it', () => {
    const c = made([['2002', 2]]); c.items[1].k = 's'
    const l = single(c.items, timeline(c), { ...stage, film: 60 })
    expect(l.rect[3]).toBeGreaterThan(l.rect[7])
    expect(l.rect[5] + l.rect[7] / 2).toBeLessThanOrEqual(stage.fullH / 2 - 59)
  })
  it('always cuts a book at the edge when there are more than fit', () => {
    const many = made(Array.from({ length: 16 }, (_, i): [string, number] => [`${1966 + i}-05-01`, 3])), g = timeline(many)
    for (const w of [360, 375, 390, 430, 744, 820, 834]) {
      const l = everything(many.items, g, { ...stage, w, h: 900, pad: w < 700 ? 16 : 40 }), edge = w < 700 ? 10 : 32
      if (l.width > w) expect(l.boxes!.some((b) => b.x + edge < w - 12 && b.x + b.w + edge > w)).toBe(true)
    }
  })
  it('keeps years in order from left to right', () => {
    const x = (i: number) => all.years.rect[i * 4]
    expect(x(0)).toBeLessThan(x(10))
    expect(x(10)).toBeLessThan(x(60))
    expect(x(60)).toBeLessThan(x(364))
  })
  it.each([['a desk', stage], ['a phone', { ...stage, w: 390, h: 640, pad: 16 }]])('stands every picture over its own book on %s, with only the cover below', (_, s) => {
    const l = everything(cat.items, groups, s), bands = [...new Set(groups.map((g) => g.band))]
    expect(l.boxes!.map((b) => b.text)).toEqual(bands)
    bands.forEach((band, k) => {
      const box = l.boxes![k], cx = box.x + box.w / 2, inside = groups.filter((g) => g.band === band).flatMap((g) => g.items)
      const low = inside.filter((i) => l.rect[i * 4 + 1] > box.lid)
      expect(low.length, `${band} has one cover`).toBe(1)
      for (const i of inside) { expect(l.alpha[i]).toBe(1); expect(l.rect[i * 4 + 2]).toBeGreaterThan(0); expect(Math.abs(l.rect[i * 4] - cx)).toBeLessThan(box.w * 1.1); expect(l.rect[i * 4 + 1]).toBeGreaterThan(-s.h / 2 - 20) }
    })
    for (let k = 1; k < l.boxes!.length; k++) expect(l.boxes![k].x).toBeGreaterThan(l.boxes![k - 1].x + l.boxes![k - 1].w)
  })
})

describe('binding the same pictures into other books', () => {
  const c = made([['1969-07-04', 9], ['1998-09-14', 14], ['2008-10-06', 30]])
  const id = (i: number) => c.items[i].id, face = (item: number, w: number) => ({ id: `${id(item)}-${w}`, item: id(item), box: [0.4, 0.2, w, w] as [number, number, number, number], q: 0.8 })
  c.places = [{ key: 'a', label: 'The lake', items: [0, 1, 2, 9].map(id) }, { key: 'b', label: 'Town', items: [2, 9, 10, 40].map(id) }]
  c.people = [
    { id: 'one', label: 'The boy', era: 'slides', hero: '', faces: Array.from({ length: 12 }, (_, i) => face(i, 0.1)) },
    { id: 'two', name: 'Sam', era: 'slides', hero: '', faces: [face(3, 0.3), face(20, 0.2), face(21, 0.2), face(22, 0.2)] },
    { id: 'three', name: 'Ann', era: 'camera', hero: '', faces: [face(21, 0.25)] },
    { id: 'big', label: 'A stranger', era: 'camera', hero: '', faces: Array.from({ length: 15 }, (_, i) => face(i + 14, 0.5)) },
    { id: 'few', label: 'Someone', era: 'camera', hero: '', faces: [face(30, 0.2)] },
  ]
  const books = (way: Parameters<typeof bound>[1]) => { const m = new Map<string, number[]>(); for (const g of bound(c, way)) m.set(g.band.split('|').pop()!, [...(m.get(g.band.split('|').pop()!) ?? []), ...g.items]); return m }
  it.each(['year', 'person', 'place', 'tradition'] as const)('by %s, no picture is in two books', (way) => { const all = [...books(way).values()].flat(); expect(new Set(all).size).toBe(all.length) })
  it('by year, every picture has a book', () => expect([...books('year').values()].flat().length).toBe(c.items.length))
  it('makes a book for each person with a name, and nobody else', () => expect([...books('person').keys()]).toEqual(['Sam', 'Ann']))
  it('gives a picture to the named person with the largest face, whoever else is in it', () => {
    expect(books('person').get('Sam')).toEqual([3, 20, 22])
    expect(books('person').get('Ann')).toEqual([21])
  })
  it('keeps a place in time order, and only what a search left', () => {
    expect(books('place').get('The lake')).toEqual([0, 1, 2, 9])
    expect(bound(c, 'place', (_, i) => i > 8).flatMap((g) => g.items)).toEqual([9, 10, 40])
  })
  it('puts the picture somebody chose on the front, when it is in the book', () => {
    const chosen = { ...c, places: [{ ...c.places![0], front: c.places![0].items[1] }] }
    expect(new Set(bound(chosen, 'place').map((g) => g.front))).toEqual(new Set([c.items.findIndex((it) => it.id === c.places![0].items[1])]))
  })
  it('never invents a cover: it is one of the pictures in the book', () => { for (const g of bound(c, 'person')) if (g.front !== undefined) expect(books('person').get(g.band.split('|').pop()!)).toContain(g.front) })
})

describe('edits over the catalog', () => {
  it('moves a picture to its new date and keeps every other one', () => {
    const c = applyEdits(cat, [{ type: 'date', item: cat.items[12].id, date: '1970-05' }])
    const i = c.items.findIndex((x) => x.id === cat.items[12].id)
    expect(i).toBe(10)
    expect(c.items[i].conf).toBe(5)
    expect(new Set(c.items.map((x) => x.id)).size).toBe(cat.items.length)
    for (const m of c.moments) expect(c.items.slice(m.from, m.to).some((x) => x.id === m.hero)).toBe(true)
    expect(c.moments[c.moments.length - 1].to).toBe(c.items.length)
  })
  it('undoes a date with a later empty one, and leaves the original alone', () => {
    const c = applyEdits(cat, [{ type: 'date', item: cat.items[12].id, date: '1970' }, { type: 'date', item: cat.items[12].id, date: null }])
    expect(c.items.map((x) => x.id)).toEqual(cat.items.map((x) => x.id))
    expect(cat.items[12].conf).toBe(4)
  })
  it('splits a moment whose pictures were each given another year', () => {
    const two = made([['1969-07-04', 2], ['1998-09-14', 3]])
    const c = applyEdits(two, [{ type: 'date', item: two.items[0].id, date: '1969' }, { type: 'date', item: two.items[1].id, date: '1985' }])
    expect(c.moments.map((m) => m.to - m.from)).toEqual([1, 1, 3])
    expect(c.items.map((i) => i.d.slice(0, 4))).toEqual(['1969', '1985', '1998', '1998', '1998'])
  })
  it('gives a picture you date a moment of its own, even the first of its moment', () => {
    const m = cat.moments.find((m) => m.to - m.from > 1)!
    const c = applyEdits(cat, [{ type: 'date', item: cat.items[m.from].id, date: '1931' }])
    expect(new Set(c.moments.map((x) => x.id)).size).toBe(c.moments.length)
    expect(filed(c.moments).get(c.moments[0].id)).toBe(1931)
    expect(c.items[0].id).toBe(cat.items[m.from].id)
  })
  it('keeps every recording until it is taken away', () => {
    const v = (voice: string, keep: boolean) => ({ type: 'voice' as const, item: cat.items[3].id, voice, secs: 5, keep })
    const a = '0123456789abcdef.webm', b = 'fedcba9876543210.webm'
    expect(applyEdits(cat, [v(a, true), v(b, true)]).items[3].voices?.map((x) => x.file)).toEqual([a, b])
    expect(applyEdits(cat, [v(a, true), v(b, true), v(a, false)]).items[3].voices?.map((x) => x.file)).toEqual([b])
  })
  it('joins people, moves a face, and never loops', () => {
    const face = (id: string, it: string) => ({ id, item: it, box: [0, 0, 1, 1] as [number, number, number, number] })
    const with2 = { ...cat, people: [{ id: 'f1', era: 'slides' as const, hero: 'a1', faces: [face('a1', 'p0000'), face('a2', 'p0001')] }, { id: 'f2', era: 'tapes' as const, hero: 'b1', faces: [face('b1', 'p0010')] }] }
    const c = applyEdits(with2, [{ type: 'name', group: 'f1', name: 'Someone' }, { type: 'merge', group: 'f2', into: 'f1' }, { type: 'face', face: 'a2', group: null }])
    expect(c.people).toHaveLength(1)
    expect(c.people[0].faces.map((f) => f.id).sort()).toEqual(['a1', 'b1'])
    expect(applyEdits(with2, [{ type: 'merge', group: 'f1', into: 'f2' }, { type: 'merge', group: 'f2', into: 'f1' }]).people.length).toBe(1)
    expect(applyEdits(with2, [{ type: 'merge', group: 'f1', into: 'gone' }]).people.length).toBe(2)
  })
})

describe('search', () => {
  const c = made([['1969-07-04', 2], ['2002-12-25', 2]])
  c.items[0].name = 'Birthday cake on the porch'
  c.items[2].cap = 'Seven penguins wrap presents'
  c.items[3].said = 'happy birthday to you'
  const ix = buildIndex(c)
  it('needs every word, in any order, half typed at the end', () => {
    expect([...find(ix, 'birthday')].sort()).toEqual([0, 3])
    expect([...find(ix, 'porch birthdays')]).toEqual([0])
    expect([...find(ix, 'pres')]).toEqual([2])
  })
  it('knows what a picture says it shows from what it was only near', () => {
    const it = item(1, '1969-07', { name: 'Cake on the porch', cap: 'Three children at the beaches' })
    expect(says(it, 'the beach')).toBe(true)
    expect(says(it, 'snow')).toBe(false)
  })
  it('stops guessing at the rest of a word once it is one', () => {
    const c = made([['1969-07-04', 4]])
    ;['A plaid car', 'Juggling cards', 'A carousel', 'Birthday cards'].forEach((cap, i) => (c.items[i].cap = cap))
    expect([...find(buildIndex(c), 'car')]).toEqual([0])
    expect([...find(buildIndex(c), 'caro')]).toEqual([2])
    expect([...find(buildIndex(c), 'card')]).toEqual([1, 3])
  })
  it('understands years, decades and months', () => {
    expect([...find(ix, '1969')]).toEqual([0, 1])
    expect([...find(ix, '60s')]).toEqual([0, 1])
    expect([...find(ix, 'december 2002')]).toEqual([2, 3])
    expect(find(ix, 'zebra').size).toBe(0)
  })
})

describe('words for dates', () => {
  it('sounds as sure as it is', () => {
    expect(say('1969', 1)).toBe('About 1969')
    expect(say('1969-07-04', 4)).toBe('July 4, 1969')
    expect(say('1971-04', 2)).toBe('About April 1971')
    expect(say('2002-07', 3)).toBe('July 2002')
    expect(say('1968/1970', 2)).toBe('Between 1968 and 1970')
  })
})

describe('springs', () => {
  it('lands on the same spot at any frame rate, without overshooting', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      const s = new Spring(0, 0.4)
      s.to = 100
      let peak = 0
      for (let t = 0; t < 2; t += dt) { s.step(dt); peak = Math.max(peak, s.x) }
      expect(s.x).toBeCloseTo(100, 2)
      expect(peak).toBeLessThanOrEqual(100.001)
    }
  })
})

describe('search by month', () => {
  it('finds a scene whose date covers two months by either one', () => {
    const c = made([['1987-12/1988-01', 2], ['1988-06', 1]])
    expect([...find(buildIndex(c), 'january 1988')]).toEqual([0, 1])
    expect([...find(buildIndex(c), 'december 1987')]).toEqual([0, 1])
  })
})

describe('people', () => {
  const face = (id: string, n: number) => ({ id, item: `p${String(n).padStart(4, '0')}`, box: [0, 0, 1, 1] as [number, number, number, number] })
  const withPeople = () => ({ ...made([['1970', 6]]), people: [
    { id: 'ga', era: 'slides' as const, hero: 'f1', faces: [face('f1', 0), face('f2', 1)], maybe: ['gb', 'gc'] },
    { id: 'gb', era: 'camera' as const, hero: 'f3', faces: [face('f3', 2)], kid: 1 as const, bornGuess: '1960' },
    { id: 'gc', era: 'camera' as const, hero: 'f4', faces: [face('f4', 3)] },
  ] })
  it('joins two groups, keeps what was known, and stops asking', () => {
    const p = applyEdits(withPeople(), [{ type: 'merge', group: 'gb', into: 'ga' }]).people
    expect(p.map((x) => [x.id, x.faces.length])).toEqual([['ga', 3], ['gc', 1]])
    expect(p[0]).toMatchObject({ kid: 1, bornGuess: '1960', maybe: ['gc'] })
  })
  it("doesn't ask again about two people who aren't the same", () => {
    expect(applyEdits(withPeople(), [{ type: 'apart', group: 'gb', other: 'ga', apart: true }]).people[0].maybe).toEqual(['gc'])
    expect(applyEdits(withPeople(), [{ type: 'apart', group: 'gb', other: 'ga', apart: true }, { type: 'apart', group: 'ga', other: 'gb', apart: false }]).people[0].maybe).toEqual(['gb', 'gc'])
  })
})

it('a tape is called what its label says', () => {
  expect(tapeName('a/Nov1987_Feb1988.mp4')).toBe('Nov 1987 / Feb 1988')
  expect(tapeName('a/1987 Fall.mp4')).toBe('1987 Fall')
  expect(tapeName('b/555-77000.mp4')).toBe('Tape 77')
  expect(tapeName('b/555-88.mp4')).toBe('')
})

describe('ages', () => {
  it('are never in a title', () => {
    expect(ageless("Sam's 4th birthday")).toBe("Sam's birthday")
    expect(ageless("Ann's first birthday party")).toBe("Ann's birthday party")
    expect(ageless('Birthday number 87')).toBe('Birthday')
    expect(ageless('Nine candles on a pie')).toBe('Candles on a pie')
    expect(ageless('First day of robot camp')).toBe('First day of robot camp')
  })
  it('nor a birth date, from the day of the party', () => {
    expect(when("Sam's birthday", '1984-05-06', 4)).toBe('1984')
    expect(when('A walk in the woods', '1984-05-06', 4)).toBe('May 6, 1984')
  })
  it('and a swear the computer thinks it heard is left out', () => {
    for (const w of ['Oh shit', "It's pissing down"]) expect(unfit(w)).toBe(true)
    for (const w of ['Middlesex County', 'What a mess', 'They kissed the trophy']) expect(unfit(w)).toBe(false)
  })
  it('and words that give one away are left out', () => {
    for (const w of ['The robot turns 9 years old', "Sam's fourth birthday", 'Today is his birthday, March the 3rd', 'a two-year-old']) expect(tellsAge(w)).toBe(true)
    for (const w of ['Happy birthday to you', 'Turn around', 'We march in the parade']) expect(tellsAge(w)).toBe(false)
  })
})

describe('the tabs along the bottom', () => {
  // The middle one of three has grown from 10 wide to 30, and the others gave up the room.
  const own = [0, 40, 40, 50, 50, 90], drawn = [0, 30, 30, 60, 60, 90]
  it('are pressed where they are drawn', () => {
    expect(bend(45, own, drawn)).toBe(45)
    expect(bend(58, drawn, own)).toBeCloseTo(49.33, 1)
    expect(bend(62, drawn, own)).toBeGreaterThan(50)
    for (const v of [0, 7, 33, 47, 71, 90]) expect(bend(bend(v, own, drawn), drawn, own)).toBeCloseTo(v)
  })
  it('a press goes to the nearest one, and the one you are at gives a little room to its neighbors', () => {
    const spans = [0, 20, 24, 62, 66, 86]
    expect([10, 21, 26, 43, 60, 64, 200].map((x) => meant(x, spans, 1))).toEqual([0, 0, 0, 1, 2, 2, 2])
    expect(meant(26, spans, 0)).toBe(1)
  })
  it('and leave what is past either end alone', () => {
    expect(bend(-5, own, drawn)).toBe(-5)
    expect(bend(120, own, drawn)).toBe(120)
    expect(bend(5, [], [])).toBe(5)
  })
  // Seventeen tabs 18 wide, 3 apart, as on a phone.
  const row = Array.from({ length: 17 }, (_, n) => [16 + n * 21, 34 + n * 21]).flat()
  it('grow under a thumb, which stays on the same tab', () => {
    for (let k = 1; k < 16; k++) {
      const x = 25 + k * 21, { spans, near } = swell(row, x, k + 0.5)
      expect(spans[k * 2 + 1] - spans[k * 2]).toBeGreaterThan(k > 3 && k < 13 ? 44 : 32)
      expect(meant(x, spans, -1)).toBe(k)
      expect(near.indexOf(Math.max(...near))).toBe(k)
    }
  })
  it('all stay in sight, in order, inside the same row', () => {
    for (let x = 0; x <= 390; x++) {
      const { spans } = swell(row, x, among(row, x))
      expect(spans[0]).toBeCloseTo(row[0])
      expect(spans[33]).toBeCloseTo(row[33])
      for (let n = 0; n < 17; n++) expect(spans[n * 2 + 1] - spans[n * 2]).toBeGreaterThan(6)
      for (let n = 1; n < 17; n++) expect(spans[n * 2] - spans[n * 2 - 1]).toBeCloseTo(3)
    }
  })
  it('follow a slow slide without a jump', () => {
    let was = swell(row, 16, 0).spans
    for (let x = 16.25; x <= 370; x += 0.25) {
      const { spans } = swell(row, x, among(row, x))
      expect(Math.max(...spans.map((v, n) => Math.abs(v - was[n])))).toBeLessThan(1.5)
      was = spans
    }
  })
  it('and tabs with room already only make way', () => {
    const wide = [16, 100, 104, 190, 194, 374]
    swell(wide, 60, among(wide, 60)).spans.forEach((v, n) => expect(v).toBeCloseTo(wide[n]))
    expect(swell([], 5, 0).spans).toEqual([])
  })
})

describe('Play', () => {
  const film = (n: number, extra: Partial<Item> = {}) => item(n, '2003-06', { k: 's', a: 0, b: 60, v: 'v', ...extra })
  const of = (items: Item[], sizes: number[]) => { let at = 0; return sizes.map((n, k) => ({ key: `g${k}`, items: Array.from({ length: n }, () => at++), hero: at - 1, label: '', band: '2003' })) }
  it('starts on the cover of the album, then goes through it in order', () => {
    const items = Array.from({ length: 9 }, (_, n) => item(n, `2008-0${n + 1}`, { q: 0.8 }))
    expect(stopsOf(items, of(items, [1, 1, 1, 1, 1, 1, 1, 1, 1]), 4)).toEqual([4, 0, 1, 2, 3, 5, 6, 7, 8])
  })
  it('plays what was chosen by eye, and what someone loves, and nothing marked as weak or damaged', () => {
    const items = Array.from({ length: 30 }, (_, n) => item(n, '2008-05', { q: 0.9, ...(n % 4 === 0 && { pl: 1 as const }), ...(n === 5 && { loved: true }), ...(n === 8 && { star: -1 }), ...(n === 12 && { dmg: 1 as const }) }))
    expect(stopsOf(items, of(items, [10, 10, 10]), 4)).toEqual([4, 0, 5, 16, 20, 24, 28])
  })
  it('finds a few from different moments when nobody has been through an album', () => {
    const items = Array.from({ length: 300 }, (_, n) => item(n, '2008-05', { q: 0.4 + (n % 7) / 20 })), groups = of(items, Array.from({ length: 30 }, () => 10)), list = stopsOf(items, groups, 3)
    expect(list.length).toBeGreaterThanOrEqual(8)
    expect(list.length).toBeLessThanOrEqual(15)
    const where = list.slice(1).map((i) => Math.floor(i / 10))
    expect(new Set(where).size).toBe(where.length)
    expect(where).toEqual([...where].sort((a, b) => a - b))
  })
  it('takes twenty from all along a very long one', () => {
    const items = Array.from({ length: 90 }, (_, n) => item(n, '2008-05', { q: 0.9, pl: 1 as const })), list = stopsOf(items, of(items, [45, 45]), 80)
    expect(list.length).toBeLessThanOrEqual(21)
    expect(Math.min(...list)).toBeLessThan(5)
    expect(Math.max(...list)).toBeGreaterThanOrEqual(85)
  })
  it('an album of one picture is one stop', () => { const items = [item(0, '1969', { star: -1 })]; expect(stopsOf(items, of(items, [1]), 0)).toEqual([0]) })
  it('a film begins at its best frame, unless that is nearly the end', () => {
    expect(startOf(film(0, { pt: 20 }))).toBe(20)
    expect(startOf(film(0, { pt: 57 }))).toBe(46)
    expect(startOf(film(0, { a: 10, b: 18, pt: 15 }))).toBe(10)
  })
  it('a film opened by hand begins at its still, or at the top when that is nearly the end', () => {
    expect(opensAt(film(0, { pt: 20 }))).toBe(20)
    expect(opensAt(film(0, { pt: 50 }))).toBe(50)
    expect(opensAt(film(0, { pt: 57 }))).toBe(0)
    expect(cuts(film(0, { pt: 20 }), 20)).toBe(false)
    expect(cuts(film(0, { pt: 57 }), 0)).toBe(true)
    expect(cuts(film(0, { pt: undefined }), 0)).toBe(true)
  })
  it('two different shots are never mixed: the film only lights up once the still is covered', () => {
    for (let t = 0; t < 1; t += 0.01) { const [cover, light] = lamp(t, true); if (light > 0) expect(cover).toBe(1) }
    expect(lamp(1, true)).toEqual([1, 1])
    expect(lamp(0.07, false)[1]).toBe(1)
  })
  it('works the same online, where each scene is a file that starts at nothing', () => {
    const tape = film(0, { a: 600, b: 660, pt: 620 }), own = film(0, { a: 0, b: 60, pt: 20, at: 600 })
    expect(startOf(own, true)).toBe(startOf(tape, true) - 600)
    expect(endOf(own, 20, [[30, 35, 'a']])).toBeCloseTo(endOf(tape, 620, [[630, 635, 'a']]) - 600)
    // Two scenes far apart on one tape both begin at 0 there, and still aren't taken for the same minute.
    const pick = (hosted: boolean) => { const items = Array.from({ length: 8 }, (_, n) => film(n, { v: 'one', q: 0.8, d: `2008-0${n + 1}`, ...(hosted ? { a: 0, b: 60, at: n * 200 } : { a: n * 200, b: n * 200 + 60 }) })); return stopsOf(items, of(items, items.map(() => 1)), 0) }
    expect(pick(true)).toEqual(pick(false))
    expect(pick(true).length).toBe(8)
  })
  it('and ends in a gap between words, never in the middle of one', () => {
    const it = film(0)
    expect(endOf(it, 0, [])).toBeCloseTo(14)
    const end = endOf(it, 0, [[1, 5, 'a'], [11, 15.5, 'b'], [17, 30, 'c']])
    expect(end).toBeGreaterThan(15.5); expect(end).toBeLessThan(17)
    expect(endOf(film(0, { b: 16 }), 0, [])).toBeCloseTo(15.9)
    // Someone who never stops talking is cut at the usual length, not after a minute.
    expect(endOf(it, 0, [[0, 60, 'x']])).toBeLessThanOrEqual(20)
    expect(HOLD).toBeGreaterThan(4)
  })
})

describe('the first visit', () => {
  it('asks for the sheets in sight first, the fullest before the rest, and then the nearest', () => {
    expect(sheetsFirst([0, 0, 5, 90, 0, 0], () => false)).toEqual({ list: [3, 2, 4, 1, 5, 0], seen: 2 })
    expect(sheetsFirst([0, 0, 5, 90, 0, 0], (s) => s === 3)).toEqual({ list: [2, 4, 1, 5, 0], seen: 1 })
    expect(sheetsFirst([1, 1], () => true)).toEqual({ list: [], seen: 0 })
  })
  it('brings each picture up from its blank in its own time, and all the way', () => {
    for (const n of [0, 1, 7, 63, 2000]) {
      let was = 0
      for (let t = 0; t <= 1; t += 0.05) { const a = developed(t, n, false); expect(a).toBeGreaterThanOrEqual(was); was = a }
      expect(developed(0, n, false)).toBe(0); expect(developed(0.91, n, false)).toBe(1)
    }
    expect(developed(0.3, 1, false)).not.toBe(developed(0.3, 2, false))
  })
  it("finds each picture's cell when a saved change has moved it", () => {
    const made = ['a', 'b', 'c'].map((id) => ({ id }))
    expect(cellsOf(made, made)).toBeNull(); expect(cellsOf([...made], made)).toBeNull()
    expect([...cellsOf([made[2], made[0], made[1]], made)!]).toEqual([2, 0, 1])
  })
  it('is no slower on a quick line', () => { for (const n of [0, 5, 99]) expect(developed(0.16, n, true)).toBe(1) })
})

describe('looking for something on a phone on its side', () => {
  const NAME = 45
  it('keeps both rows and their names between the field and the bottom edge, large enough to touch', () => {
    for (const [W, H] of [[568, 256], [667, 311], [667, 375], [740, 300], [844, 330], [932, 370], [932, 430]]) {
      const [people, , occasions] = offer(W, H), at = seats([people, occasions, 0], W, H), rows = [at.slice(0, people), at.slice(people)]
      expect(lying(W, H)).toBe(true); expect(at).toHaveLength(people + occasions)
      for (const { x, y, r } of at) { expect(r).toBeGreaterThanOrEqual(22); expect(y - r).toBeGreaterThanOrEqual(TOP); expect(y + r + NAME).toBeLessThanOrEqual(H); expect(x - r).toBeGreaterThan(0); expect(x + r).toBeLessThan(W) }
      expect(rows[1][0].y - rows[1][0].r).toBeGreaterThanOrEqual(rows[0][0].y + rows[0][0].r + NAME)
      // The names are wider than the marbles, so there's room for those too.
      expect(rows[0][1].x - rows[0][0].x).toBeGreaterThanOrEqual(74); expect(rows[1][1].x - rows[1][0].x).toBeGreaterThanOrEqual(2 * at[0].r + 36)
    }
  })
  it('has something to say for a family with only a few names, or none', () => {
    expect(seats([0, 0, 0], 667, 311)).toEqual([]); expect(seats([2, 0, 0], 667, 311)).toHaveLength(2); expect(seats([0, 3, 0], 667, 311)).toHaveLength(3)
  })
  it('leaves an upright phone, a tablet and a computer as they are', () => {
    for (const [W, H] of [[375, 603], [440, 796], [412, 380], [820, 1100], [1280, 800]]) expect(lying(W, H)).toBe(false)
    expect(offer(375, 603)).toEqual([8, 4, 4]); expect(offer(1280, 800)).toEqual([8, 4, 6])
  })
})

describe('which phone it is', () => {
  it('is always one or the other for a phone, and neither for a tablet or a computer', () => {
    for (const [W, H] of [[320, 454], [375, 603], [430, 740], [440, 796], [412, 380], [699, 900]]) expect([narrow(W, H), lying(W, H)]).toEqual([true, false])
    for (const [W, H] of [[568, 256], [667, 311], [844, 330], [932, 370]]) expect([narrow(W, H), lying(W, H)]).toEqual([false, true])
    for (const [W, H] of [[700, 900], [768, 1024], [1280, 800], [1920, 1080]]) expect([narrow(W, H), lying(W, H)]).toEqual([false, false])
  })
  it('lays a small phone on its side out like a large one: one row, with the ledge right above the words', () => {
    const items = Array.from({ length: 40 }, (_, n) => item(n, '1999-06-01')), groups = Array.from({ length: 10 }, (_, k) => ({ key: `g${k}`, items: [0, 1, 2, 3].map((n) => k * 4 + n), hero: k * 4, label: '', band: `${1990 + k}` })), s = { w: 667, h: 197, pad: 40, film: 62, fullW: 499, fullH: 237, top: 0, lift: 16 }
    const [shelf, inside] = layAll(items, groups, { ...s, low: true }), large = layAll(items, groups, { ...s, w: 844, low: true })[1], floor = Math.max(...shelf.boxes!.map((b) => b.y + b.h))
    expect(floor).toBeCloseTo(s.h / 2 - 16, 0); expect(shelf.boxes![0].y).toBeGreaterThan(-s.h / 2 + 60)
    const tallest = (l: typeof inside) => Math.max(...items.map((_, i) => (l.alpha[i] ? l.rect[i * 4 + 3] : 0)))
    expect(tallest(inside)).toBeCloseTo(tallest(large), 0)
  })
})

describe('looking for something on a short phone held upright', () => {
  it('keeps every row and its names between the field and Sign Out, large enough to touch', () => {
    for (const [W, H] of [[320, 454], [360, 560], [375, 548], [375, 603], [430, 777], [440, 796]]) {
      const at = seats(offer(W, H), W, H)
      for (const { y, r } of at) { expect(r).toBeGreaterThanOrEqual(22); expect(y - r).toBeGreaterThanOrEqual(66); expect(y + r + 45).toBeLessThanOrEqual(H - 60) }
    }
    expect(offer(320, 454)).toEqual([8, 0, 4]); expect(offer(375, 548)).toEqual([8, 4, 4])
  })
})

it("makes the browser's title from the family's name, with the apostrophe where it belongs", () => {
  expect(titleOf('The Made-Up Vales')).toBe("The Made-Up Vales' Photo Album")
  expect(titleOf('The Vale Family')).toBe("The Vale Family's Photo Album")
})
