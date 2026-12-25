// Search by meaning. Everything here is made up.
import { describe, expect, it } from 'vitest'
import { search, type Eyes } from '../shared/finder.ts'
import { answer, apart, early, understand, worldOf, type Look } from '../shared/ask.ts'
import { pieces, split } from '../shared/small.ts'
import type { Catalog, Item } from '../web/src/core/types.ts'
import { spanOf } from '../shared/apply.ts'
import { same } from '../web/src/river/find.ts'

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

describe('a whole archive', () => {
  // A hundred and twenty ordinary pictures, then a moment of four, a film with a song in it, two with a dog nobody has a face for, and a few with days.
  const lots = (): Catalog => {
    const items = [
      ...Array.from({ length: 120 }, (_, i) => item(`a${i}`, `2001-0${3 + Math.floor(i / 30)}-${10 + (i % 20)}`, { cap: i < 4 ? 'A dog on the grass' : 'A tree by a road' })),
      item('m1', '2002-10-05', { name: 'A basket', cap: 'A red basket' }), item('m2', '2002-10-05', { name: 'A gate', cap: 'A gate' }), item('m3', '2002-10-05', { name: 'A ladder', cap: 'A ladder' }), item('m4', '2002-10-05', { name: 'A wall', cap: 'A wall' }),
      item('v1-00000', '2003-05-01', { k: 's', v: 'v1', a: 0, b: 9, name: 'On the stage', ns: 'looking', said: 'And now he sings Tin Dog again' }),
      item('n1', '2003-06-01', { name: 'The dog', cap: 'A brown dog called Biscuit' }), item('v2-00000', '2003-06-02', { k: 's', v: 'v2', a: 0, b: 9, name: 'In the yard', ns: 'looking', said: 'come here, Biscuit, good boy' }),
      item('j1', '2004-07-04', { cap: 'A street' }), item('j2', '2004-07-05', { cap: 'A street' }), item('j3', '2005-07', { name: '4th of July week', ns: 'looking' }), item('x1', '2005-12', { name: 'Presents on Xmas', ns: 'looking' }),
      item('b1', '2006', { name: "Wren's Bday", ns: 'looking' }), item('b2', '2006', { name: 'Birthday', ns: 'looking' }), item('o1', '2007', { name: 'Granny Marlow visits', ns: 'looking' }), item('o2', '2007', { cap: 'Two people' }),
    ], at = (id: string) => items.findIndex((it) => it.id === id), moment = (from: string, to: string, title?: string) => ({ id: `m-${from}`, from: at(from), to: at(to) + 1, hero: to, t: 0, t2: 1, conf: 4, title })
    const alone = items.slice(at('v1-00000')).map((it) => moment(it.id, it.id))
    return { ...cat(), items, moments: [moment('a0', 'a119'), moment('m1', 'm4', 'Pear picking'), ...alone], places: [], traditions: [{ key: 'birthday', label: 'Birthdays', items: ['b1', 'b2'] }],
      people: [{ id: 'g1', name: 'Otis Marlow', era: 'slides', hero: '', faces: [face('f1', 'a1'), face('f2', 'a2')] }, { id: 'g2', name: 'Wren Marlow', era: 'slides', hero: '', faces: [face('f3', 'a3'), face('f4', 'b1')] }] }
  }
  const c = lots(), all = worldOf(c), flat = (likes: Record<string, number>, rest = 0.06) => (async () => Float32Array.from(c.items, (it, i) => likes[it.id] ?? rest + (i % 5) * 0.012)) as Look
  const of = async (q: string, look: Look | null = null) => (await answer(all, q, look, () => true)).map((i) => c.items[i].id)

  it('finds every picture in a moment, the one it was named for first', async () => {
    expect(await of('pear picking')).toEqual(['m4', 'm1', 'm2', 'm3'])
    expect((await of('pear picking', flat({}, 0)))[0]).toBe('m4')
    expect(await of('pear picking', flat({}, 0))).toHaveLength(4)
  })
  it("looks for a pet's name where it's written or said, never in what a picture looks like", async () => {
    expect(await of('biscuit', flat({ a5: 0.12 }))).toEqual(['n1', 'v2-00000'])
    expect(await of('bisc', flat({ a5: 0.12 }))).toEqual(['n1'])
  })
  it("doesn't fill the page for a name nobody here has", async () => expect(await of('zebulon', flat({ a5: 0.12 }))).toEqual([]))
  it('puts words someone says before a guess from the picture', async () => expect((await of('tin dog', flat({ a0: 0.15, a1: 0.14 }, 0)))[0]).toBe('v1-00000'))
  it("doesn't guess at words that title a moment its own pictures don't look like", async () => {
    const low = { m1: 0, m2: 0, m3: 0, m4: 0 }
    expect((await of('pear picking', flat({ ...low, a5: 0.14 }))).sort()).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(await of('pear picking', flat({ m1: 0.13, m2: 0.13, m3: 0.13, m4: 0.13, a5: 0.14 }))).toContain('a5')
  })
  it('reads a holiday however it is written', async () => {
    for (const q of ['july 4', 'July 4th', '4th of July', 'Fourth of July', 'the fourth of july', 'independence day']) expect((await of(q, flat({}))).sort(), q).toEqual(['j1', 'j3'])
    for (const q of ['xmas', 'Christmas', 'x-mas']) expect(await of(q), q).toEqual(['x1'])
    for (const q of ['bday', 'birthday', 'b-day']) expect((await of(q)).sort(), q).toEqual(['b1', 'b2'])
    expect(await of('july 5')).toEqual(['j2'])
    expect(await of('march 12 2001')).toEqual(['a2', 'a22'])
    expect(same('July 40')).toBe('July 40')
  })
  it("takes a relative with only a surname for what's written, not for everyone called that", async () => {
    expect(await of('granny marlow', flat({}))).toEqual(['o1'])
    expect(await of('grandpa marlow', flat({}))).toEqual([])
    expect(await of('aunt wren marlow', flat({}))).toEqual(['a3', 'b1'])
  })
  it("answers a birthday cake with the birthdays, where those can't be looked at", async () => {
    const blind = flat({ b1: -1, b2: -1 }, 0)
    expect((await of('birthday cake', blind)).sort()).toEqual(['b1', 'b2'])
    expect(await of('birthday pony', blind)).toEqual([])
    expect(await of('cake', blind)).toEqual(['b1', 'b2'])
    expect(await of('candle', blind)).toEqual([])
  })
})

describe('the awkward ones', () => {
  /** A few pictures, each a moment of its own unless it says which it shares. */
  const small = (items: Item[], more: Partial<Catalog> = {}, moments = items.map((it, i) => ({ id: `m-${it.id}`, from: i, to: i + 1, hero: it.id, t: 0, t2: 1, conf: 4 }))): Catalog => ({ ...cat(), items, moments, people: [], places: [], traditions: [], ...more })
  const film = (id: string, said: string, more: Partial<Item> = {}) => item(id, '2003-05-01', { k: 's', v: id, a: 0, b: 9, name: 'In the yard', ns: 'looking', said, ...more })
  const who = (id: string, name: string, ...of: string[]) => ({ id, name, era: 'slides' as const, hero: '', faces: of.map((x) => face(`${id}-${x}`, x)) })
  const over = (c: Catalog, likes: Record<string, number> | null, real: (t: string) => boolean = () => true, family = {}) => async (q: string) => (await answer(worldOf(c, family), q, likes && (async () => Float32Array.from(c.items, (it) => likes[it.id] ?? 0)), real)).map((i) => c.items[i].id)

  it('opens a film where a word is said, not where it looks a bit like it', async () => {
    const c = small([film('f1', 'we sang paper moon today'), film('f2', '', { cap: 'A paper moon' })]), eyes: Eyes = { knows: () => true, look: async () => ({ like: Float32Array.from([0.12, 0.13]), at: Float32Array.from([7, 3]) }) }
    const found = await search(worldOf(c), 'paper moon', eyes)
    expect(found.hits).toHaveLength(2)
    expect(found.at).toEqual([[1, 3]])
    const only = { knows: () => true, look: async () => ({ like: Float32Array.from([0.06]), at: Float32Array.from([7]) }) }
    expect(await search(worldOf(small([film('f1', 'look at the lighthouse')])), 'lighthouse', only)).toEqual({ hits: [0], at: [] })
  })
  it('puts pictures that plainly show it before a title that only says it, and leaves out films that say it in passing', async () => {
    const c = small([film('f1', 'and then some paper boats for tea'), item('t', '2002', { name: 'Talking about paper boats', ns: 'looking' }), item('p', '2003', { cap: 'Two paper boats on a pond' }), film('f2', 'paper boats, look', { cap: 'A table with paper boats' })])
    expect(await over(c, { f1: 0.01, t: 0.02, p: 0.2, f2: 0.06 })('paper boats')).toEqual(['p', 'f2', 't'])
    // Something else that looks like it doesn't count, nor does a picture with the words on it that shows it badly.
    expect(await over(c, { f1: 0.01, t: 0.02, p: 0.055, f2: 0.15 })('paper boats')).not.toContain('f1')
    const dim = small([film('f1', 'and then some paper boats for tea'), item('p', '2003', { cap: 'Two paper boats on a pond' }), item('o', '2004')])
    expect((await over(dim, { f1: 0.01, p: 0.055, o: 0.15 })('paper boats'))[0]).toBe('f1')
    // With no picture to show it, what's said is all there is.
    expect((await over(c, { f1: 0.01, t: 0.02, p: 0.02, f2: 0.02 })('paper boats')).sort()).toEqual(['f1', 'f2', 't'])
  })
  it("doesn't take a rowboat for a kayak, and still guesses at what people are doing", async () => {
    const c = (word: string) => small([item('k', '2001', { cap: `Someone ${word}` }), item('r', '2002', { cap: 'A rowboat' })])
    expect(await over(c('kayak'), { k: 0.103, r: 0.099 })('kayak')).toEqual(['k'])
    expect(await over(c('kayak'), { k: 0.14, r: 0.11 })('kayak')).toEqual(['k', 'r'])
    expect(await over(c('laughing'), { k: 0.103, r: 0.099 })('laughing')).toEqual(['k', 'r'])
    expect(await over(c('green kayak'), { k: 0.103, r: 0.099 })('green kayak')).toEqual(['k', 'r'])
    expect(await over(small([film('f', 'we took the kayak out'), item('r', '2002')]), { f: 0.01, r: 0.1 })('kayak')).toEqual(['f'])
  })
  it('leads with a picture of a boat, not the one that a moment with boats in its title is named for', async () => {
    const c = small([item('b', '2001', { cap: 'A sailboat' }), item('h', '2001', { cap: 'Two people on a pier' })], {}, [{ id: 'm', from: 0, to: 2, hero: 'h', t: 0, t2: 1, conf: 4, title: 'Evening by the boats' }] as never)
    expect(await over(c, { b: 0.15, h: 0.06 })('boats')).toEqual(['b', 'h'])
  })
  it("keeps cake to what says cake first, then the birthdays that can't be looked at", async () => {
    const c = small([item('b1', '2001', { name: 'Blowing out candles', ns: 'looking' }), item('b2', '2002', { name: 'Birthday cake', ns: 'looking' }), item('p', '2003', { cap: 'A cake in a window' }), item('q', '2004')], { traditions: [{ key: 'birthday', label: 'Birthdays', items: ['b1', 'b2'] }] })
    const got = await over(c, { b1: -1, b2: -1, p: 0.2, q: 0 })('cake')
    expect(got.at(-1)).toBe('b1'); expect([...got].sort()).toEqual(['b1', 'b2', 'p'])
    expect((await over(c, { b1: -1, b2: -1, p: 0.2, q: 0 })('cakes')).at(-1)).toBe('b1')
    expect(await over(c, { b1: 0, b2: 0, p: 0.2, q: 0 })('cake')).not.toContain('b1')
    expect((await answer(worldOf(c), 'cake', async () => null, () => true)).map((i) => c.items[i].id)).not.toContain('b1')
    // A film that says it isn't lost behind them.
    const said = small([item('b1', '2001', { name: 'Blowing out candles', ns: 'looking' }), film('f', 'who wants some cake')], { traditions: [{ key: 'birthday', label: 'Birthdays', items: ['b1'] }] })
    expect(await over(said, { b1: -1, f: 0.01 })('cake')).toEqual(['f', 'b1'])
  })
  it("doesn't mind the small words in something said", async () => expect(await over(small([film('f1', 'we took a trip to the moon today'), item('p1', '2001')]), { p1: 0.2 })('trip to the moon')).toEqual(['f1', 'p1']))
  it("knows Grandma's surname once the family has said who she is, and not before", async () => {
    const c = small([item('a', '2001'), item('b', '2001'), item('c', '2002', { name: 'Granny Marlow at the gate', ns: 'looking' })], { people: [who('g1', 'Otis Marlow', 'a'), who('g2', 'Wren Marlow', 'a', 'b')] })
    expect(await over(c, null, () => true, { granny: ['g2'] })('granny marlow')).toEqual(['a', 'b', 'c'])
    expect(await over(c, null)('granny marlow')).toEqual(['c'])
    expect(await over({ ...c, people: [c.people[0]] }, null)('granny marlow')).toEqual(['c'])
    expect(await over(c, { b: 0.3 })('granny marlow and her dog')).toEqual([])
  })
  it('puts the picture a moment is named for first, among ones with no names and films that say it', async () => {
    const items = [item('m1', '2001'), film('m2', 'time for pear picking'), item('m3', '2001')], c = small(items, {}, [{ id: 'm', from: 0, to: 3, hero: 'm3', t: 0, t2: 1, conf: 4, title: 'Pear picking' }] as never)
    for (const likes of [null, { m1: 0.2, m2: 0.15, m3: 0.1 }]) { const out = await over(c, likes)('pear picking'); expect(out[0]).toBe('m3'); expect(out).toHaveLength(3) }
  })
  it('keeps looking for a harp when someone is called Harper', async () => {
    const c = small([item('n', '2001', { name: 'Lunch with Harper', ns: 'looking' }), item('h', '2001', { cap: 'A harp by a chair' }), item('l', '2001')])
    expect(await over(c, { h: 0.2, l: 0.19 })('harp')).toEqual(['h', 'l', 'n'])
    const two = small([...c.items, item('o', '2001', { name: 'Harper and Lunch with Harper', ns: 'looking' })])
    expect(await over(two, { h: 0.2, l: 0.19 })('harp')).toEqual(['h', 'l', 'n', 'o'])
    // A plain match shows, whoever's name it starts.
    const barn = small([item('n', '2001', { name: 'Lunch with Barnes', ns: 'looking' }), item('a', '2001'), item('b', '2001')])
    expect(await over(barn, { a: 0.2, b: 0.19 })('barn')).toEqual(['a', 'b', 'n'])
    expect(await over(barn, { a: 0.05, b: 0.04 })('barn')).toEqual(['n'])
    expect(await over(barn, { a: 0.2, b: 0.19 }, () => false)('bar')).toEqual(['n'])
    expect(await over(c, { h: 0.03, l: 0.2 })('harp')).toEqual(['l', 'n'])
    expect(await over(c, { h: 0.03, l: 0.1 })('harp')).toEqual(['n'])
    expect(await over(small([item('w', '2001', { name: 'Supper with Whiskers', ns: 'looking' }), item('x', '2001', { cap: 'A whisk in a bowl' })]), null)('whisk')).toEqual(['x', 'w'])
    const four = small([...two.items, item('q', '2002', { name: 'Harper at the gate', ns: 'looking' }), item('z', '2002')])
    expect(await over(four, { h: 0.03, n: 0.07, o: 0.06, q: 0.055, l: 0.085, z: 0.085 })('harp')).toEqual(['n', 'o', 'q'])
  })
  it('reads a holiday before a name, and a parade on one', async () => {
    const c = small([item('e', '2001-12-24'), item('p', '2001-03-17'), item('m', '2003-05-11'), item('x', '2002-02-02')], { people: [who('g1', 'Eve Fenn', 'x'), who('g2', 'Patrick Fenn', 'x')] })
    expect(await over(c, null)('christmas eve')).toEqual(['e'])
    expect(await over(c, null)("st patrick's day")).toEqual(['p'])
    expect(await over(c, { m: 0.2 })("mother's day parade")).toEqual(['m'])
  })
  it('takes July 4 either way round', () => { for (const q of ['4 july', '4th july', 'july  4', 'the 4th of July']) expect(same(q), q).toBe('july4') })
  it("doesn't put spelling right before it knows what's a word", async () => {
    const c = small([item('b', '2001', { cap: 'A boat at a dock' })]), w = worldOf(c)
    expect(await over(c, null, early(w))('boar')).toEqual([])
    expect(await over(c, null, early(w))('boa')).toEqual(['b'])
    expect(await over(c, null, () => false)('boar')).toEqual(['b'])
  })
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
