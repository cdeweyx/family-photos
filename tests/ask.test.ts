// Search by meaning. Everything here is made up.
import { describe, expect, it } from 'vitest'
import { search, type Eyes } from '../shared/finder.ts'
import { answer, apart, understand, worldOf, type Look } from '../shared/ask.ts'
import { pieces, split } from '../shared/small.ts'
import type { Catalog, Item } from '../web/src/core/types.ts'
import { spanOf } from '../shared/apply.ts'

const item = (id: string, d: string, more: Partial<Item> = {}): Item => { const [t, t2] = spanOf(d); return { id, k: 'p', w: 4, h: 3, d, t, t2, conf: 4, ev: [], q: 0.5, c: '888888', src: '', ...more } }
const face = (id: string, of: string) => ({ id, item: of, box: [0, 0, 1, 1] as [number, number, number, number] })
const cat = (): Catalog => ({
  made: '', micro: { stamp: '', pages: 0, cell: 64, page: 0 }, videos: [], gaps: [],
  items: [
    item('p0', '1974-07-04', { cap: 'A boy on a red sled' }),
    item('p1', '1996-07-04', { cap: 'A man at the harbor' }),
    item('p2', '1996-12-25', { cap: 'A cake on a table' }),
    item('p3', '2004-08-10', { cap: 'Two people on a porch' }),
    item('v4-00010', '2004-08-10', { k: 's', v: 'v4', a: 10, b: 90, said: 'look at the lighthouse' }),
    item('p5', '2004-08-11', { hidden: true, cap: 'A cake in the kitchen' }),
  ],
  moments: [{ id: 'm0', from: 0, to: 3, hero: 'p0', t: 0, t2: 1, conf: 4, title: 'Old days' }, { id: 'm1', from: 3, to: 6, hero: 'p3', t: 0, t2: 1, conf: 4, title: 'By the sea', place: 'Pelican Point, Fogland (likely)' }],
  people: [
    { id: 'g1', name: 'Otis Marlow', born: '1968-02-02', era: 'slides', hero: 'f1', faces: [face('f1', 'p0'), face('f2', 'p1'), face('f3', 'p3')] },
    { id: 'g2', name: 'Wren Marlow', era: 'camera', hero: 'f4', faces: [face('f4', 'p3'), face('f5', 'p5')] },
    { id: 'g3', label: 'The man with the hat', era: 'camera', hero: 'f6', faces: [face('f6', 'p2')] },
  ],
  traditions: [{ key: 'xmas', label: 'Christmas', items: ['p2'] }], places: [{ key: 'pp', label: 'Pelican Point, Fogland', items: ['p3', 'v4-00010'] }],
})
const w = worldOf(cat(), { dad: ['g1'], grandma: ['g3'] })
const meant = (q: string, real?: (t: string) => boolean) => { const m = understand(w, q, real); return { ids: w.shown.filter((i) => m.must.every((f) => f(i))).map((i) => w.cat.items[i].id), what: m.what } }
/** A picture model that only knows what it's told. */
const seeing = (likes: Record<string, number>): Look => (t) => Promise.resolve(Float32Array.from(w.cat.items, (it) => likes[`${t} ${it.id}`] ?? 0))
const ask = async (q: string, look: Look | null) => (await answer(w, q, look)).map((i) => w.cat.items[i].id)

describe('reading a search', () => {
  it('finds who, when and where, and leaves the rest to look for', () => {
    expect(meant('otis at the harbor')).toEqual({ ids: ['p0', 'p1', 'p3'], what: 'harbor' })
    expect(meant('Otis and Wren')).toEqual({ ids: ['p3'], what: '' })
    expect(meant('marlow 1996')).toEqual({ ids: ['p1'], what: '' })
    expect(meant('wren at pelican point')).toEqual({ ids: ['p3'], what: '' })
    expect(meant('summer 2004').ids).toEqual(['p3', 'v4-00010'])
    expect(meant('90s').ids).toEqual(['p1', 'p2'])
  })
  it('drops the words around it', () => {
    expect(meant('that time we went skating', () => true).what).toBe('skating')
    expect(meant('pictures of a red sled').what).toBe('red sled')
    expect(meant('home movies of the lighthouse')).toEqual({ ids: ['v4-00010'], what: 'lighthouse' })
  })
  it("uses the family's own words only for people the family named", () => {
    expect(meant('dad 1996').ids).toEqual(['p1'])
    expect(meant('grandma').what).toBe('grandma')
    expect(meant('the man with the hat').ids).toHaveLength(w.shown.length)
  })
  it('knows when someone was small', () => {
    expect(meant('dad as a kid')).toEqual({ ids: ['p0'], what: '' })
    expect(meant('when otis was little')).toEqual({ ids: ['p0'], what: '' })
    expect(meant('little boy').what).toBe('little boy')
  })
  it('puts a slip right, and leaves a real word alone', () => {
    expect(meant('otsi').ids).toHaveLength(w.shown.length)
    expect(meant('marlwo 1996').ids).toEqual(['p1'])
    expect(meant('pelcan point').ids).toEqual(['p3', 'v4-00010'])
    expect(meant('hrabor').what).toBe('harbor')
    expect(meant('barbor', () => true).what).toBe('barbor')
    expect(apart('caek', 'cake')).toBe(1)
  })
})

describe('answering', () => {
  it('goes by what a picture shows, best first', async () => expect(await ask('snowman', seeing({ 'snowman p1': 0.12, 'snowman p3': 0.15 }))).toEqual(['p3', 'p1']))
  it('shows nothing when nothing is like it', async () => expect(await ask('submarine', seeing({ 'submarine p1': 0.06 }))).toEqual([]))
  it("doesn't take a caption's word for it when the picture says otherwise", async () => {
    expect(await ask('cake', seeing({ 'cake p2': 0.01, 'cake p3': 0.14 }))).toEqual(['p3'])
    expect(await ask('cake', seeing({ 'cake p2': 0.07, 'cake p3': 0.14 }))).toEqual(['p3', 'p2'])
  })
  it('still goes by words when it has no eyes', async () => {
    expect(await ask('cake', null)).toEqual(['p2'])
    expect(await ask('christmas', null)).toEqual(['p2'])
    expect(await ask('1996', null)).toEqual(['p1', 'p2'])
  })
  it("turns to what's said only when nothing shows it", async () => expect(await ask('lighthouse', seeing({}))).toEqual(['v4-00010']))
  it('never brings up a hidden picture', async () => {
    for (const q of ['cake', 'wren', '2004', 'pelican point', 'kitchen']) for (const look of [null, seeing({ [`${q} p5`]: 0.9 })]) expect(await ask(q, look), q).not.toContain('p5')
  })
  it('finds a name written on a picture where no face was matched', async () => {
    const c = cat(); c.items.find((it) => it.id === 'p2')!.name = "Wren's cake"
    const of = async (q: string) => (await search(worldOf(c), q, null)).hits.map((i) => c.items[i].id)
    expect(await of('wren')).toEqual(['p3', 'p2'])
    expect(await of('wren marlow')).toEqual(['p3'])
  })
  it('joins a word typed as two', async () => { expect(await ask('har bor', null)).toEqual(['p1']); expect(meant('at the harbor').what).toBe('harbor') })
  it("never guesses who someone's own relative is", async () => {
    const all = (q: string) => seeing({ [`${q} p1`]: 0.3 }), mine = ['mom', 'my brother', 'uncle zed', 'grandma cooking', 'grandpa and grandma', 'mom and dad'], anyone = ['mother and baby', 'a man and his son', 'dad with two kids', 'two sisters']
    const of = async (q: string) => { const c = worldOf(cat()), m = understand(c, q); return (await answer(c, q, all(m.what))).length }
    for (const q of mine) expect(await of(q), q).toBe(0)
    for (const q of anyone) expect(await of(q), q).toBe(1)
  })
  it('knows a relative by name', async () => expect(await ask('uncle otis', null)).toEqual(['p0', 'p1', 'p3']))
  it('gives nothing for nothing', async () => { for (const q of ['', '   ', 'the', '???']) expect(await ask(q, seeing({}))).toEqual([]) })
})

describe('in the page', () => {
  it('answers by words until its files are here', async () => {
    const c = cat(), i = c.items.findIndex((it) => it.id === 'p2')
    expect((await search(worldOf(c), 'cake', null)).hits).toEqual([i])
  })
  it('opens a film where the thing is, and leaves photos be', async () => {
    const eyes: Eyes = { knows: () => true, look: async () => ({ like: Float32Array.from([0, 0, 0, 0.13, 0.15, 0]), at: Float32Array.from([NaN, NaN, NaN, NaN, 12, NaN]) }) }
    expect(await search(w, 'swimming', eyes)).toEqual({ hits: [4, 3], at: [[4, 12]] })
  })
  it('never brings up a hidden picture', async () => {
    const c = cat(); c.items.find((it) => it.id === 'p2')!.hidden = true
    expect((await search(worldOf(c), 'cake', null)).hits).toEqual([])
  })
})

describe('the small text model', () => {
  it('splits words the way it was taught', () => {
    expect(split("Dad's paper-boat!")).toEqual(['dad', 'paper', 'boat'])
    // A word it doesn't know, in the pieces it does. One that carries on a word has a 0 in front.
    const rows = new Map(['bird', '0house', '0s', 'a'].map((t, i) => [t, i + 1]))
    expect(pieces(['birdhouses', 'a', '?'], rows, 24)).toEqual([1, 2, 3, 4])
    expect(pieces(['a', 'a', 'a', 'a'], rows, 4)).toEqual([4, 4])
  })
})
