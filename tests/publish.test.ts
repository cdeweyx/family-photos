// What goes up, checked against a made-up family that has one hidden picture and everything a real picture might carry.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Catalog } from '../web/src/core/types.ts'
import { bare, parts } from '../host/publish/jpeg.ts'
import { madeUp, packUp, SIGHTS } from '../host/publish/madeup.ts'
import { clear, make, online, rebound, type Places, type Site } from '../host/publish/make.ts'
import { search } from '../host/publish/search.ts'
import { Store } from '../host/publish/store.ts'
import { worldOf } from '../shared/ask.ts'
import { search as ask, type Eyes } from '../shared/finder.ts'
import { Pictures, type Pack } from '../shared/pictures.ts'
import { pieces, split } from '../shared/small.ts'
import { Turns, type Mac } from '../host/publish/turns.ts'
import { audit, reaches, readEdits, tellsAge, telling, trim, ailing, ails, without, type Line } from '../host/publish/trim.ts'

// Making a film or a large picture waits for as long as this Mac is busy, five minutes at the least. That's right for real tapes, but here it stopped the setup whenever other work pushed the load up.
// So everything in here is made on a Mac that's never busy. If something would still wait, it fails at once and says so.
vi.mock('../host/publish/turns.ts', async (real) => {
  const all = await real<typeof import('../host/publish/turns.ts')>()
  const calm: Mac = { now: Date.now, trouble: () => '', free: () => 1e12, sleep: async () => { throw new Error('Nothing in this test should wait for a turn.') } }
  return { ...all, Turns: class extends all.Turns { constructor(dir: string, say: (s: string) => void, takes = false, on = calm) { super(dir, say, takes, on) } } }
})

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const root = mkdtempSync(join(tmpdir(), 'made-up-')), dist = join(root, 'dist')
let p: Places, site: Site, cat: Catalog, before = '', secret = ''
const snapshot = (dir: string) => readdirSync(dir, { recursive: true }).map((f) => { const s = statSync(join(dir, String(f))); return `${f} ${s.size} ${s.mtimeMs}` }).sort().join('\n')
/** The library's own id for a picture, from its online one. */
const own = (id: string) => site.files.find((f) => f.own && f.address.includes(id))!.own!
const library = () => JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog
const file = async (address: string) => (await site.files.find((f) => f.address === address)!.bytes())
beforeAll(async () => {
  p = await madeUp(join(root, 'family'), { each: 3, films: 1 })
  cpSync(join(import.meta.dirname, '../web/public'), dist, { recursive: true }); writeFileSync(join(dist, 'index.html'), '<div id="app"></div>')
  secret = (JSON.parse(readFileSync(join(p.library, 'edits.jsonl'), 'utf8').split('\n').find((l) => l.includes('"hide"'))!) as { item: string }).item
  before = snapshot(p.library) + snapshot(p.originals)
  site = await make(p, { dist })
  cat = JSON.parse(String(await file('lib/catalog.json')))
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('what goes up', () => {
  it('leaves the library and the originals exactly as they were', () => expect(snapshot(p.library) + snapshot(p.originals)).toBe(before))
  it('has no trace of the hidden picture', async () => {
    for (const f of site.files) {
      expect(f.what + f.address).not.toContain(secret)
      const b = await f.bytes()
      expect(b.includes(secret), f.address).toBe(false)
      expect(b.includes('Secret'), f.address).toBe(false)
    }
    // It was the only magenta one, so any of it left on the sheet would show.
    let magenta = 0
    for (let n = 0; n < cat.micro.pages; n++) {
      const { data, info } = await sharp(await file(`lib/media/micro-${n}.jpg`)).raw().toBuffer({ resolveWithObject: true })
      for (let i = 0; i < data.length; i += info.channels) if (data[i] > 200 && data[i + 1] < 70 && data[i + 2] > 200) magenta++
    }
    // The made-up films have a magenta bar in them, 64 by 64 and a sixth of the width. A whole picture of it would be 4,096.
    expect(magenta).toBeLessThan(cat.items.filter((i) => i.k === 's').length * 900)
    const own = await sharp(join(p.library, 'media/s', `${secret}.jpg`)).stats()
    expect(own.channels[0].mean).toBeGreaterThan(200)
  })
  it("keeps the sheet's cells in step with the list", async () => {
    const { page, cell, pages } = cat.micro, across = page / cell, per = across ** 2
    expect(pages).toBe(Math.ceil(cat.items.length / per))
    for (const n of [0, 5, per - 1, per, cat.items.length - 1].filter((n) => n < cat.items.length)) {
      const k = n % per, at = await sharp(await file(`lib/media/micro-${Math.floor(n / per)}.jpg`)).extract({ left: (k % across) * cell, top: Math.floor(k / across) * cell, width: cell, height: cell }).resize(1, 1).raw().toBuffer(), it = cat.items[n]
      const own = await sharp(await file(`lib/media/${it.r ? 'r/' : ''}s/${it.id}.jpg?z=${it.z}`)).resize(64, 64, { fit: 'fill' }).resize(1, 1).raw().toBuffer()
      for (let c = 0; c < 3; c++) expect(Math.abs(at[c] - own[c])).toBeLessThan(8)
    }
  })
  it('takes the place, the camera and the comments out of every picture', async () => {
    const original = await sharp(join(p.originals, 'Album (1)/made up 0.jpg')).metadata()
    expect(original.exif!.includes('Made-up Camera')).toBe(true)
    for (const f of site.files.filter((f) => /\.jpg|original\/p/.test(f.address))) {
      const b = await f.bytes(), m = await sharp(b).metadata()
      expect([m.exif, m.xmp, m.iptc, m.comments], f.address).toEqual([undefined, undefined, undefined, undefined])
      expect(/made-up secret|Made-up Camera|Juniper/i.test(b.toString('latin1')), f.address).toBe(false)
      expect(Math.max(m.width, m.height)).toBeLessThanOrEqual(2880)
    }
  })
  it('lists every picture at the size of the file it serves, in exactly the shape it had', async () => {
    const raw = new Map((JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog).items.map((i) => [i.id, i])), changed = { plain: 0, restored: 0 }
    for (const i of cat.items.filter((i) => i.k === 'p')) {
      const m = await sharp(await file(i.r ? `lib/media/r/l/${i.id}.jpg?z=${i.z}` : `original/${i.id}?z=${i.z}`)).metadata(), was = raw.get(own(i.id))!
      expect(Math.max(i.w, i.h)).toBe(Math.max(m.width, m.height))
      expect(Math.abs(Math.min(i.w, i.h) - Math.min(m.width, m.height))).toBeLessThan(1)
      expect(i.w / i.h).toBeCloseTo(was.w / was.h, 10)
      if (was.w > i.w) changed[i.r ? 'restored' : 'plain']++
    }
    expect(changed.plain).toBeGreaterThan(0)
    expect(changed.restored).toBeGreaterThan(0)
  })
  it('sends a film of one scene, with a clock that starts at nothing and nothing written in it', async () => {
    const it_ = cat.items.find((i) => i.k === 's')!, b = await file(`original/${it_.id}?z=${it_.z}`), f = join(root, 'film.mp4')
    writeFileSync(f, b)
    const about = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', f], { encoding: 'utf8' }))
    expect(it_.a).toBe(0)
    expect(it_.b!).toBeLessThan(Number(about.format.duration))
    expect(it_.pt).toBeCloseTo(3, 1)
    expect(about.streams.map((s: { codec_name: string }) => s.codec_name)).toEqual(['h264', 'aac'])
    expect(about.streams[0].pix_fmt).toBe('yuv420p')
    expect(JSON.stringify(about)).not.toMatch(/secret|122\.5|creation_time/)
    // The index comes before the picture, so it starts before the whole of it has come.
    expect(b.indexOf('moov')).toBeLessThan(b.indexOf('mdat'))
    expect(String(await file(`lib/said/${it_.id}.json?z=${it_.z}`))).toBe('[[1,3,"Look at the pond, everybody."],[8.5,9.5,"Wave to the camera!"]]')
  })
  it('says nobody\'s age or birthday, no folder names, no guesses and no reasons', () => {
    const s = JSON.stringify(cat)
    for (const no of ['4th', 'four years', '1990-05-19', '1986-05-19', 'secret folder', 'Album (1)', 'A made-up reason', 'A stranger', 'made-up guess', '1970-01', '"born', '"run"', '"group"', '"scan"']) expect(s, no).not.toContain(no)
    const m = cat.moments.find((m) => /Birthday/.test(m.title ?? ''))!
    expect(m.title).toBe("Juniper's Birthday")
    expect(cat.items.slice(m.from, m.to).every((i) => i.d === '1990')).toBe(true)
    expect(cat.moments.every((m) => /^m\d+$/.test(m.id))).toBe(true)
  })
  it('cuts the date to the year when the words told an age without saying birthday', () => {
    const raw = JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog, edits = [{ type: 'hide' as const, item: secret, hidden: true }], m = raw.moments[0], [a, b] = raw.items.slice(m.from, m.to)
    for (const i of raw.items) delete i.said
    const run = (change: () => void) => { a.cap = b.cap = 'A lawn.'; m.title = 'A Picnic'; change(); const t = trim(raw, edits, () => []).cat; return [a, b].map((x) => t.items.find((i) => i.id === x.id)?.d.length ?? 0) }
    expect(run(() => {})).toEqual([10, 10])
    expect(run(() => { a.cap = 'He is four years old here.' })).toEqual([4, 4])
    // It was his birthday, and nothing left in it could say so, so it isn't there to wonder about.
    expect(run(() => { a.cap = 'Otis turns five.' })).toEqual([0, 0])
    expect(run(() => { a.cap = "Otis turns five on his birthday." })).toEqual([4, 4])
    expect(run(() => { m.title = 'Just Born' })).toEqual([4, 4])
    a.cap = 'He is four years old here.'
    expect(audit(JSON.stringify({ items: [{ id: a.id, d: '1971-06-12' }] }), raw, [])).toHaveLength(1)
    expect(audit(JSON.stringify({ items: [{ id: a.id, d: '1971' }] }), raw, [])).toHaveLength(0)
  })
  it("keeps an age out of a book's name, and a moment's place at home", () => {
    const raw = JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog
    raw.places![0].label = 'Otis turns five at the lake'; raw.places![0].sub = 'He is 5 years old'; raw.traditions![0].label = 'The 70th Birthday'; raw.moments[0].title = 'Fourth grade graduation'
    const t = trim(raw, [{ type: 'hide', item: secret, hidden: true }], () => []).cat
    expect(t.places!.map((l) => l.label)).toEqual(['Fernhill, Oregon'])
    expect(t.traditions![0].label).toBe('The Birthday')
    expect(t.moments[0].title).toBe('School graduation')
    expect(JSON.stringify(t)).not.toMatch(/"place"|"sub"|Otis turns/)
    for (const x of [{ label: 'He turns 5' }, { key: 'turns-5' }]) expect(audit(JSON.stringify({ places: [x] }), raw, []), JSON.stringify(x)).toHaveLength(1)
  })
  it('knows the many ways to say an age', () => {
    for (const s of ['a 53-day-old', 'He is 53 days old.', "I'm three", 'I am almost four!', 'She is four.', "He's two now", 'two and a half years old', 'at age 7', 'turning six', 'Born in May', 'turning fifteen', "I'm nearly fourteen", "He's seventeen, you know", 'Otis is almost five', 'She was nineteen.', "He's twenty-one now", 'He was twenty-five.', "She's in the third grade", 'a fourth grader', 'grade 5', 'His bar mitzvah', 'Finally a teenager!', 'three going on four', 'a big girl of six', "She's a year old", 'The class of 1998', 'I was about 15.', 'three years older than him']) expect(tellsAge(s), s).toBe(true)
    for (const s of ["I'm one of them", 'Two dogs on a lawn', 'The old barn', "He's one of the best", 'Three days at the lake', 'First day of school', 'A grade school play', 'The first grading of the road', "I'm ten feet up", 'It is almost two o\'clock', "She's seven feet away", 'She is up on the hill']) expect(tellsAge(s), s).toBe(false)
  })
  it('knows an address, a phone number, an email address and a number off a card', () => {
    for (const s of ['12 Elm Street', 'We are at 1408 North Maple Dr.', 'Fourteen Maple Drive', 'We live at 12 now', 'PO Box 9', 'Call 555-0142', '(212) 555-0142', '212 555 0142', 'five five five, oh one four two', '078-05-1120', '4111 1111 1111 1111', 'otis@example.com', 'otis at example dot com', 'The account number is 88']) expect(reaches(s), s).toBe(true)
    for (const s of ['Two people by the road', 'One, two, three, four', 'It cost $1,234,567.00', 'The summer of 1986', '1986-1987', 'Going to get your phone number', 'Drive down the street', '10, 20, 30', 'Three Otters Playing']) expect(reaches(s), s).toBe(false)
    const raw = JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog, film = raw.items.find((i) => i.k === 's')!, at = film.a!
    raw.items[0].cap = 'A porch. The house at 12 Elm Street. Green hills.'
    const t = trim(raw, [{ type: 'hide', item: secret, hidden: true }], (id) => (id === film.id ? [[at, at + 1, 'Hello.'], [at + 1, at + 2, 'Call five five five'], [at + 2, at + 3, 'oh one four two.'], [at + 3, at + 4, 'Goodbye.']] : []))
    expect(t.cat.items.find((i) => i.id === raw.items[0].id)!.cap).toBe('A porch. Green hills.')
    expect(t.lines.get(film.id)!.map((l) => l[2])).toEqual(['Hello.', 'Goodbye.'])
    expect(audit(JSON.stringify({ items: [{ cap: 'Call 555-0142' }] }), raw, [])).toHaveLength(1)
  })
  it('names files so the program can find each one, and changes the name when the file changes', () => {
    expect(new Set(site.files.map((f) => f.what)).size).toBe(site.files.length)
    expect(cat.items.every((i) => /^[0-9a-f]{12}$/.test(i.z!))).toBe(true)
  })
  it('makes nothing twice, and the same thing comes out the same', async () => {
    const t = Date.now(), again = await make(p, { dist })
    expect(again.release).toBe(site.release)
    expect(again.files.map((f) => f.what)).toEqual(site.files.map((f) => f.what))
    expect(again.films.todo).toBe(0)
    expect(Date.now() - t).toBeLessThan(15_000)
  }, 30_000)
  it('clears a film that is safely in storage, and still counts it as there', async () => {
    const out = join(root, 'cleared'); cpSync(p.out, out, { recursive: true })
    const films = () => readdirSync(join(out, 'films')).filter((f) => f.endsWith('.mp4')), had = films()
    expect((await clear(out, () => false, async () => false)).films).toBe(0); expect(films()).toEqual(had)
    expect((await clear(out, () => true, async () => true)).films).toBe(0); expect(films()).toEqual(had)
    expect((await clear(out, () => false, async (id) => `${id}.mp4` === had[0])).films).toBe(1); expect(films()).toEqual(had.slice(1))
    for (const dry of [true, false]) {
      const s = await make({ ...p, out }, { dist, dry })
      expect(s.release).toBe(site.release); expect(s.files.map((f) => f.what)).toEqual(site.files.map((f) => f.what)); expect(s.films.todo).toBe(0)
      await expect(s.files.find((f) => f.address.startsWith('original/') && f.own === had[0].slice(0, -4))!.bytes()).rejects.toThrow(/--again/)
    }
    expect(films()).toEqual(had.slice(1))
    const s = await make({ ...p, out }, { dist, again: true })
    expect(films()).toEqual(had); expect(s.release).toBe(site.release)
  }, 60_000)
  it("doesn't make anything on a dry run", async () => {
    const out = join(root, 'dry'); cpSync(join(p.out), out, { recursive: true, filter: () => false }); execFileSync('mkdir', ['-p', out])
    const s = await make({ ...p, out }, { dist, dry: true })
    expect(s.files.filter((f) => f.guess).length).toBeGreaterThan(5)
    // A name made from a guess would change later, so nothing of that picture goes ahead of the rest.
    const early = new Set(s.files.filter((f) => f.guess).map((f) => f.address.split('?z=')[1]))
    expect(s.files.filter((f) => f.address.includes('?z=')).every((f) => !!f.early === early.has(f.address.split('?z=')[1]))).toBe(true)
    expect(readdirSync(out)).toEqual([])
  }, 30_000)
  it("puts a new page around the list that's up, without the library", async () => {
    const live = async (f: string) => { const at = site.files.find((x) => x.address === f && x.what.startsWith('page/')); return at ? at.bytes() : null }, next = join(root, 'next')
    // The same page again is the same release, so nothing would be sent.
    expect((await rebound(live, dist)).release).toBe(site.release)
    cpSync(dist, next, { recursive: true }); writeFileSync(join(next, 'index.html'), '<div id="app">new</div>')
    const s = await rebound(live, next), got = async (f: string) => s.files.find((x) => x.address === f)!.bytes()
    expect(s.release).not.toBe(site.release); expect(String(await got(''))).toContain('new'); expect(s.files.every((f) => f.what.startsWith(`page/${s.release}/`))).toBe(true)
    for (const f of site.files.filter((x) => x.what.startsWith('page/') && x.address)) expect((await got(f.address)).equals(await f.bytes()), f.address).toBe(true)
    await expect(rebound(async (f) => (f === 'lib/search/words.bin' ? null : f.startsWith('lib/search/') ? Buffer.from('1') : live(f)), next)).rejects.toThrow(/all of search/)
    await expect(rebound(async (f) => (f === 'lib/media/micro-0.jpg' ? null : live(f)), next)).rejects.toThrow(/didn't give back/)
  })
  it('lays the tiny pictures out again when the new page wants its sheets another size', async () => {
    const page = 1024, per = (page / 64) ** 2, n = cat.items.length, was = cat.micro, across = was.page / was.cell, per0 = across ** 2, sheets: Buffer[] = []
    const cell = async (list: Buffer[], size: number, k: number) => sharp(list[Math.floor(k / (size / 64) ** 2)]).extract({ left: ((k % (size / 64) ** 2) % (size / 64)) * 64, top: Math.floor((k % (size / 64) ** 2) / (size / 64)) * 64, width: 64, height: 64 }).raw().toBuffer()
    const first = await Promise.all(Array.from({ length: Math.ceil(n / per0) }, (_, i) => file(`lib/media/micro-${i}.jpg`))), cells = await Promise.all(cat.items.map((_, k) => cell(first, was.page, k)))
    for (let from = 0; from < n; from += per) sheets.push(await sharp({ create: { width: page, height: page, channels: 3, background: '#000' } }).composite(cells.slice(from, from + per).map((input, k) => ({ input, raw: { width: 64, height: 64, channels: 3 as const }, left: (k % 16) * 64, top: Math.floor(k / 16) * 64 }))).jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toBuffer())
    const other = JSON.stringify({ ...cat, micro: { stamp: 'other', pages: sheets.length, cell: 64, page } }), live = async (f: string) => { const m = /micro-(\d+)/.exec(f); return f === 'lib/catalog.json' ? Buffer.from(other) : m ? sheets[+m[1]] ?? null : (await site.files.find((x) => x.address === f && x.what.startsWith('page/'))?.bytes()) ?? null }
    const s = await rebound(live, dist), list = JSON.parse(String(await s.files.find((f) => f.address === 'lib/catalog.json')!.bytes())) as Catalog, made = await Promise.all(Array.from({ length: list.micro.pages }, (_, i) => s.files.find((f) => f.address === `lib/media/micro-${i}.jpg`)!.bytes()))
    expect(list.items).toEqual(cat.items); expect([list.micro.page, list.micro.pages, list.micro.stamp === 'other']).toEqual([was.page, was.pages, false])
    for (let k = 0; k < n; k++) { const a = await cell(made, list.micro.page, k); let off = 0; for (let i = 0; i < a.length; i++) off += Math.abs(a[i] - cells[k][i]); expect(off / a.length, `picture ${k}`).toBeLessThan(2) }
    await expect(rebound(async (f) => (f.includes('micro-') ? first[0] : live(f)), dist)).rejects.toThrow(/don't match the list/)
  })
})

describe("where something sits never says when it was", () => {
  const edits = () => readEdits(readFileSync(join(p.library, 'edits.jsonl'), 'utf8')), none = (): Line[] => []
  /** The same family, but the moment called `title` really happened on another day of its year, so the library has it somewhere else. */
  const moved = (title: string, d: string, change: (raw: Catalog) => void = () => {}) => {
    const raw = library()
    change(raw)
    const parts = raw.moments.map((m) => ({ m, list: raw.items.slice(m.from, m.to) })), t = Date.parse(d) / 864e5 + 25567
    for (const x of parts) if (x.m.title === title) { x.m.t = t; x.m.t2 = t + 1; for (const i of x.list) Object.assign(i, { d, t, t2: t + 1 }) }
    parts.sort((a, b) => a.m.t + a.m.t2 - b.m.t - b.m.t2)
    raw.items = parts.flatMap((x) => x.list)
    let n = 0
    raw.moments = parts.map(({ m, list }) => ({ ...m, from: n, to: (n += list.length) }))
    return raw
  }
  /** Two more moments in the birthday's year, one on either side of it. */
  const around = (raw: Catalog) => { for (const i of raw.items) { i.cap = 'A lawn.'; delete i.said } for (const [title, d] of [['Kites on the Hill', '1990-05-10'], ['The Blue Canoe', '1990-05-28']]) { const m = raw.moments.find((m) => m.title === title); if (!m) continue; const t = Date.parse(d) / 864e5 + 25567; m.t = t; m.t2 = t + 1; for (const i of raw.items.slice(m.from, m.to)) Object.assign(i, { d, t, t2: t + 1 }) } }
  const BIRTHDAY = "Juniper's 4th Birthday"
  it('puts a birthday in the same place whatever day it was', () => {
    const out = ['1990-01-03', '1990-05-19', '1990-05-11', '1990-12-30'].map((d) => { const t = trim(moved(BIRTHDAY, d, around), edits(), none); return JSON.stringify([t.cat, [...t.lines]]) })
    expect(new Set(out).size).toBe(1)
    expect(out[0]).toContain('1990-05-10')
    expect(out[0]).not.toMatch(/1990-(?:01-03|05-19|05-11|12-30)/)
    // An ordinary moment does move, or this would prove nothing.
    expect(JSON.stringify(trim(moved('The Big Parade', '1990-02-01', around), edits(), none).cat)).not.toBe(JSON.stringify(trim(moved('The Big Parade', '1990-11-01', around), edits(), none).cat))
  })
  it("doesn't say where on a tape a scene was, or which tape", () => {
    const at = (by: number) => { const raw = library(), film = raw.items.filter((i) => i.k === 's'); for (const i of film) { i.a! += by; i.b! += by; i.pt! += by } return JSON.stringify(trim(raw, edits(), none).cat) }
    expect(at(1200)).toBe(at(0))
    const film = library().items.filter((i) => i.v), rest = film.reduce((s, i) => s.replaceAll(i.id, ''), at(0)); for (const i of film) expect(rest).not.toContain(i.v)
  })
  it('keeps every date of a moment or none, and of a moment that shares its name with a birthday', () => {
    const raw = library(), m = raw.moments[6]
    raw.items[m.from].cap = 'He is four years old here.'
    const other = raw.moments[8], [t, t2] = [raw.moments[5].t + 30, raw.moments[5].t + 31]
    other.title = BIRTHDAY.replace('4th ', ''); for (const i of raw.items.slice(other.from, other.to)) { i.d = '1990-06-18'; i.t = t; i.t2 = t2; i.name = undefined }
    const c = trim(raw, edits(), none).cat
    for (const x of c.moments) expect(new Set(c.items.slice(x.from, x.to).map((i) => /^\d{4}$/.test(i.d))).size).toBe(1)
    for (const list of [m, other]) for (const i of raw.items.slice(list.from, list.to)) expect(c.items.find((x) => x.id === i.id)!.d).toMatch(/^\d{4}$/)
  })
  it('says nothing about a birthday but whose it is, and puts it in no book but the one of birthdays', () => {
    const raw = library(), m = raw.moments[5], mine = raw.items.slice(m.from, m.to)
    raw.places![0].items.push(mine[0].id); raw.places![0].front = mine[0].id; mine[0].name = "Otis's birthday at the lake"; mine[0].notes = ['See you next year.']
    mine[0].cap = 'Cake on the porch. It was two days after Halloween. Everyone sang.'; mine[1].name = 'A Winter Party'; m.title = "Otis's Christmas Birthday"; mine[2].tags = ['cake', 'October']
    const c = trim(raw, edits(), none).cat, get = (id: string) => c.items.find((i) => i.id === id)!
    expect(c.places![0].items).not.toContain(mine[0].id); expect(c.places![0].front).toBeUndefined()
    expect(c.traditions!.find((l) => l.key === 'birthday')!.items).toContain(mine[0].id)
    for (const x of mine) { const i = get(x.id); expect([i.cap, i.story, i.said, i.notes, i.tags]).toEqual([undefined, undefined, undefined, undefined, undefined]) }
    expect([get(mine[0].id).name, get(mine[1].id).name]).toEqual(["Otis's birthday", undefined]); expect(c.moments.find((x) => x.hero === m.hero)!.title).toBe('Birthday')
    // Anywhere else those words are fine.
    const q = raw.moments[9], calm = raw.items.slice(q.from, q.to); for (const i of calm) i.cap = 'The week before Halloween.'; expect(trim(raw, edits(), none).cat.items.find((i) => i.id === calm[0].id)!.cap).toBe('The week before Halloween.')
  })
  it("goes by new names online, so an address doesn't say which tape or where on it", async () => {
    const raw = library(), mine = new Set(raw.items.flatMap((i) => (i.v ? [i.id, i.v] : [i.id])))
    for (const f of site.files) { for (const id of mine) expect(f.what + f.address).not.toContain(id); if (/json|edits|page\//.test(f.what)) { const b = String(await f.bytes()); for (const id of mine) expect(b.includes(id), f.address).toBe(false) } }
    expect(cat.items.filter((i) => i.k === 's').every((i) => /^v[0-9a-f]{10}-00000$/.test(i.id))).toBe(true)
    expect(cat.people.every((q) => q.faces.every((f, i) => f.id === `f${i + 1}`) && q.faces.some((f) => f.id === q.hero))).toBe(true)
    const place = new Map(cat.items.map((i, n) => [i.id, n]))
    for (const l of [...cat.people.map((q) => q.faces.map((f) => f.item)), ...cat.places!.map((x) => x.items), ...cat.traditions!.map((x) => x.items)]) { const at = l.map((i) => place.get(i)!); expect(at).toEqual([...at].sort((a, b) => a - b)) }
    expect(online('ab'.repeat(32))('p0123456789')).not.toBe(online('cd'.repeat(32))('p0123456789'))
  })
  it('leaves out the answer as well as the question, however far apart they are', () => {
    const heard = (said: string[], party = false) => { const l = said.map((s, i): Line => [i, i + 1, s]), bad = telling(l, party); return said.filter((_, i) => !bad[i]) }
    expect(heard(['Hello there.', 'How old are you?', 'Look at the camera.', 'Tell them.', 'Um.', 'Six!', 'Wave to everyone.'])).toEqual(['Hello there.', 'Look at the camera.', 'Tell them.', 'Um.', 'Wave to everyone.'])
    expect(heard(['How', 'old is she now?', 'Four.', 'What a day.'])).toEqual(['What a day.'])
    expect(heard(['When is your birthday?', 'October', 'the twelfth.', 'Good.'])).toEqual(['Good.'])
    expect(heard(['Next week you will be six.', 'She turned three.', 'Five candles.', 'At the age of two.', 'Birthday number 12.', 'Otis is four today.', 'Pass the plates.'])).toEqual(['Pass the plates.'])
    expect(heard(['Happy birthday!', 'One.', 'Two of them.', 'That one is mine.', 'Right after Christmas.'])).toEqual(['Happy birthday!', 'That one is mine.'])
    expect(heard(['The fourteenth.', 'Smile.'], true)).toEqual(['Smile.'])
    // With no birthday and no age about, numbers are only numbers.
    expect(heard(['Two boats.', 'Three more over there.', 'We go home in October.'])).toEqual(['Two boats.', 'Three more over there.', 'We go home in October.'])
  })
  it("splits a long moment with a birthday in it, so nothing ties the party to what's around it", () => {
    const raw = library(), m = raw.moments[8], list = raw.items.slice(m.from, m.to), film = raw.items.find((i) => i.k === 's')!
    // One tape of a whole summer: a ball game, a vacation and a party, with some minutes between them.
    list.forEach((i, n) => { delete (i as { flip?: 1 }).flip; Object.assign(i, { k: 's', v: film.v, a: 300 + n * 40, b: 330 + n * 40, pt: 305 + n * 40, d: '2003-06/2003-08', cap: ['A ball game.', 'A vacation.', 'Otis has a birthday.'][n] }) })
    const go = (ids = list) => { const c = trim({ ...raw, items: raw.items.map((i) => ids[list.indexOf(i)] ?? i) }, edits(), none).cat; return c }
    const c = go(), mine = c.moments.filter((x) => c.items.slice(x.from, x.to).some((i) => list.some((l) => l.id === i.id)))
    expect(mine).toHaveLength(3)
    for (const x of mine) { const [i] = c.items.slice(x.from, x.to); expect(x.to - x.from).toBe(1); expect(i.d).toBe('2003'); expect([i.v, i.at]).toEqual(['m1', 0]) }
    // The other way round on the tape, it comes out in the same places.
    const places = (c: Catalog) => list.map((l) => c.items.findIndex((i) => i.id === l.id))
    expect(places(go([...list].reverse()))).toEqual(places(c))
  })
  it('gives a birthday one year, even when it could be either side of New Year', () => {
    const raw = moved(BIRTHDAY, '1990-12-30'), m = raw.moments.find((x) => x.title === BIRTHDAY)!
    for (const i of raw.items.slice(m.from, m.to)) { i.d = '1990-12-28/1991-01-03'; i.t2 += 5 }
    m.t2 += 5
    const c = trim(raw, edits(), none).cat, id = raw.items[m.from].id, x = c.moments.find((x) => c.items.slice(x.from, x.to).some((i) => i.id === id))!
    for (const i of c.items.slice(x.from, x.to)) expect(i.d).toMatch(/^199[01]$/)
    expect(x.t2 - x.t).toBeLessThan(367)
  })
  it('holds back a birthday film with the date burned into the picture, and only then', () => {
    const raw = library(), film = raw.items.find((i) => i.k === 's')!, other = library(), theirs = other.items.find((i) => i.id === film.id)!
    film.ev = ["The camcorder's own date, June 12, 1971, is burned into the picture."]; film.cap = 'Happy birthday.'
    theirs.ev = film.ev; for (const i of other.items) { delete i.said; i.cap = 'A lawn.' }
    // Even when someone has set its date by hand since, which replaces the reasons.
    const t = trim(raw, [...edits(), { type: 'date', item: film.id, date: '1971-06-12' }], none)
    expect(t.cat.items.some((i) => i.id === film.id)).toBe(false); expect(t.cuts.some((c) => c.item === film.id)).toBe(false); expect(JSON.stringify(t.cat)).not.toContain(film.id)
    expect(trim(other, edits(), none).cat.items.some((i) => i.id === film.id)).toBe(true)
  })
  it('keeps a picture from a known birthday home when nothing in it says so', () => {
    const raw = library(), m = raw.moments[7], list = raw.items.slice(m.from, m.to); m.title = 'A Lawn'; for (const i of list) { i.d = '1990-03-02'; i.cap = 'A lawn.'; i.name = undefined; delete i.said }
    const go = (born = '1962-07') => { const c = trim(raw, [...edits(), { type: 'born', group: raw.people[0].id, born }], none).cat; return list.filter((l) => c.items.some((i) => i.id === l.id)).length }
    expect(go()).toBe(list.length); expect(go('1962-03-02')).toBe(0)
    m.title = "Otis's Birthday"; expect(go('1962-03-02')).toBe(list.length)
  })
  it('says nothing of a baby on the way, which is a birthday to come', () => {
    for (const s of ['Three months to go.', 'She is pregnant.', 'We are expecting a boy.', 'The baby is due in March.', 'Mom and future Otis.', 'My due date', "Kicking inside my tummy", 'before you were born']) expect(tellsAge(s), s).toBe(true)
    for (const s of ['The library book is due.', 'I was expecting rain.', 'A bright future', 'The bus is coming.', 'Two miles to go.']) expect(tellsAge(s), s).toBe(false)
    const lines = [[0, 1, 'Only three'], [1, 2, 'months to go.'], [2, 3, 'Look at the kite.']] as Line[]; expect(telling(lines)).toEqual([true, true, false])
  })
  it("doesn't let a tape's loudness, or how sure a date was, lead from a birthday to the days around it", () => {
    const raw = library(), film = raw.items.filter((i) => i.k === 's'); for (const i of raw.items) { i.db = 3.7; i.mono = 1; i.conf = 5 }
    film[0].cap = 'Happy birthday.'
    const c = trim(raw, edits(), none).cat, i = c.items.find((x) => x.id === film[0].id)!, m = c.moments.find((x) => c.items.slice(x.from, x.to).includes(i))!
    expect([i.d.length, i.db, i.mono, i.conf, m.conf]).toEqual([4, undefined, undefined, 2, 2]); expect(c.items.some((x) => x.db === 3.7)).toBe(true)
  })
  it("keeps a damaged birthday film home, and doesn't say another one without its day is damaged", () => {
    const go = (cap: string) => { const raw = library(), film = raw.items.find((i) => i.k === 's')!, m = raw.moments.find((m) => raw.items.slice(m.from, m.to).includes(film))!; for (const i of raw.items.slice(m.from, m.to)) { i.cap = 'A lawn.'; delete i.said } film.dmg = 1; film.cap = cap; const t = trim(raw, edits(), none); return [t.cat.items.find((i) => i.id === film.id), t.cuts.some((c) => c.item === film.id)] as const }
    const [party, cut] = go('Happy birthday.'), [old] = go('He is four years old here.'), [plain] = go('A lawn.')
    expect([party, cut]).toEqual([undefined, false]); expect([old!.d.length, old!.dmg, old!.star]).toEqual([4, undefined, -1]); expect(plain!.dmg).toBe(1)
  })
  it('holds back a picture of a sign that says what grade someone is in, and calls a toddler a child', () => {
    const raw = library(), id = raw.items[0].id; raw.items[0].cap = 'A toddler waves. Two toddlers sleep.'; raw.items[0].tags = ['toddler']
    const go = (sign: string) => trim(raw, edits(), none, (i) => (i === id ? sign : '')).cat.items.find((i) => i.id === id)
    expect(go('Welcome to the Fifth Grade Play')).toBeUndefined(); const i = go('50th Street')!; expect([i.cap, i.tags]).toEqual(['A child waves. Two children sleep.', ['child']])
  })
  it('shows a birthday film with its date when the family approved that film, and still says only the year', () => {
    const raw = library(), film = raw.items.find((i) => i.k === 's')!, m = raw.moments.find((m) => raw.items.slice(m.from, m.to).includes(film))!, rest = raw.items.slice(m.from, m.to).filter((i) => i !== film)
    film.ev = ["The camcorder's own date, June 12, 1971, is burned into the picture."]; film.cap = 'Happy birthday. It was June.'; m.title = "Otis's Birthday"
    for (const i of rest) { i.ev = i.k === 's' ? film.ev : []; i.cap = 'Happy birthday.' }
    const c = trim(raw, edits(), none, undefined, new Set([film.id])).cat, i = c.items.find((x) => x.id === film.id)!, x = c.moments.find((x) => c.items.slice(x.from, x.to).includes(i))!
    expect([i.d.length, i.cap, i.db, i.conf]).toEqual([4, undefined, undefined, 2]); expect(x.to - x.from).toBe(1)
    for (const r of rest) expect(c.items.some((y) => y.id === r.id)).toBe(r.k !== 's')
  })
  it('gives a film that shows its date no words and no group, birthday or not, and keeps holidays out of any other without its day', () => {
    const raw = library(), film = raw.items.find((i) => i.k === 's')!, m = raw.moments.find((m) => raw.items.slice(m.from, m.to).includes(film))!, other = raw.items.find((i) => i.k === 'p' && i.id !== secret && !raw.items.slice(m.from, m.to).includes(i))!
    film.ev = ["The camcorder's own date, June 12, 1971, is burned into the picture."]
    raw.traditions = [{ key: 'halloween', label: 'Halloween', items: [film.id, other.id] }, { key: 'boats', label: 'Boats', items: [film.id, other.id] }]
    const heard: Line[] = [[film.a!, film.a! + 1, 'He is four years old.'], [film.a! + 1, film.a! + 2, 'We got Halloweened.'], [film.a! + 2, film.a! + 3, 'They went trick-or-treating.'], [film.a! + 3, film.a! + 4, 'Pass the turkey.'], [film.a! + 4, film.a! + 5, 'Look at the kite.']]
    film.cap = 'A dog waits by the door. Two children trick-or-treat. A turkey on the table.'; for (const i of raw.items.slice(m.from, m.to)) if (i !== film) i.cap = 'A lawn.'
    const c = trim(raw, edits(), (id) => (id === film.id ? heard : []), undefined, new Set([film.id])).cat, i = c.items.find((x) => x.id === film.id)!
    expect([i.d.length, i.name, i.cap, i.said, i.tags, i.notes]).toEqual([4, undefined, undefined, undefined, undefined, undefined]); expect(c.traditions!.map((l) => l.items)).toEqual([[other.id], [other.id]])
    film.ev = []; const plain = trim(raw, edits(), (id) => (id === film.id ? heard : [])).cat.items.find((x) => x.id === film.id)!
    expect([plain.d.length, plain.cap, plain.said]).toEqual([4, 'A dog waits by the door.', 'Look at the kite.'])
  })
  it("says a school's name another way everywhere, spoken words and hand-made edits included, and stops if it's still there", () => {
    const raw = library(), m = raw.moments[7], it = raw.items[m.from], film = raw.items.find((i) => i.k === 's')!, never = ['Blue Heron', 'Pondside baseball'], swaps = [['at Blue Heron Elementary', 'at school'], ['Pondside baseball', 'Baseball']] as [string, string][]
    m.title = 'Pondside baseball'; it.name = 'Picnic at Blue Heron Elementary'; it.cap = 'A blue heron stands in a pond.'; it.notes = ['Kites at Blue Heron Elementary']; raw.places = [{ key: 'p', label: 'Lunch at Blue Heron Elementary', items: [it.id] }]
    const go = (w: typeof swaps, heard = 'Here we are at Blue Heron Elementary.') => trim(raw, edits(), (id) => (id === film.id ? [[film.a!, film.a! + 1, heard]] : []), undefined, undefined, [], [], w), t = go(swaps), got = t.cat.items.find((i) => i.id === it.id)!
    expect([t.cat.moments.find((x) => t.cat.items.slice(x.from, x.to).includes(got))!.title, got.name, got.cap, got.notes, t.cat.places![0].label]).toEqual(['Baseball', 'Picnic at school', 'A blue heron stands in a pond.', ['Kites at school'], 'Lunch at school'])
    expect(t.lines.get(film.id)![0][2]).toBe('Here we are at school.'); expect(raw.items[m.from].name).toBe('Picnic at Blue Heron Elementary')
    expect(audit(JSON.stringify(t.cat), raw, [], [], [], never)).toEqual([]); expect(audit(JSON.stringify(go([]).cat), raw, [], [], [], never).length).toBeGreaterThan(3); expect(audit(JSON.stringify(go(swaps, 'The Blue  Heron play.').cat), raw, [], [], [], never)).toEqual([`something that's never to go up is in "said"`])
  })
  it('calls a kindergarten a school', () => {
    const raw = library(); raw.items[0].name = 'Kindergarten Graduation'; raw.items[0].cap = 'A preschool stage. Two kindergartners wave.'
    const i = trim(raw, edits(), none).cat.items.find((x) => x.id === raw.items[0].id)!
    expect([i.name, i.cap]).toEqual(['School Graduation', 'A school stage. Two students wave.'])
  })
  it('takes the names of people outside the family out of titles and captions, and keeps what still reads well', () => {
    const them = ['Fennimore', 'Juniper Fennimore', "Rex O'Dell"], say = (s: string) => without(them, s)
    expect(["Juniper Fennimore's birthday", 'Dinner with Rex O’Dell', "Pony rides at Juniper Fennimore's birthday", "Pool at the Fennimores' house", "Thanksgiving at Grandma Fennimore's", "Grandma Fennimore's kitchen", 'Fennimore waves.', "Otis's kite", 'The Fennimorean coast'].map(say))
      .toEqual(['Birthday', 'Dinner', 'Pony rides at a birthday', "Pool at the Fennimores' house", "Thanksgiving at Grandma's", "Grandma's kitchen", undefined, "Otis's kite", 'The Fennimorean coast'])
    expect(without([...them, 'Fennimores'], "Pool at the Fennimores' house")).toBe('Pool at a house')
    const raw = library(), m = raw.moments[7], it = raw.items[m.from], cake = raw.items.find((i) => i.id !== it.id && i.k === 'p' && !(i.id === secret))!
    m.title = 'Kites with Juniper Fennimore'; it.name = "Rex O'Dell's kite"; it.cap = "A windy field. Rex O'Dell holds the string."; it.notes = ["At Grandma Fennimore's"]; it.tags = ['kite', 'fennimore']; cake.name = "Juniper Fennimore's birthday"
    const c = trim(raw, edits(), none, undefined, undefined, them).cat, got = c.items.find((i) => i.id === it.id)!
    expect([c.moments.find((x) => c.items.slice(x.from, x.to).includes(got))!.title, got.name, got.cap, got.notes, got.tags]).toEqual(['Kites', 'Kite', 'A windy field.', ["At Grandma's"], ['kite']])
    expect(c.items.find((i) => i.id === cake.id)!.name).toBe('Birthday'); expect(JSON.stringify(c)).not.toMatch(/fennimore|o'dell/i)
    expect(audit(JSON.stringify(c), raw, [], them)).toEqual([]); expect(audit(JSON.stringify(trim(raw, edits(), none).cat), raw, [], them).join()).toMatch(/outside the family/)
  })
  it("leaves out what's said or written about someone's health, with the answers to it", () => {
    const heard = (said: string[]) => { const l = said.map((s, i): Line => [i, i + 1, s]), bad = ailing(l); return said.filter((_, i) => !bad[i]) }
    expect(heard(['We had a great time.', 'Otis goes in for surgery on Monday.', 'How are you, Juniper?', 'Good.'])).toEqual(['We had a great time.', 'How are you, Juniper?', 'Good.'])
    expect(heard(['Did that happen to your elbow?', 'You had a boo-boo.', 'Yes, and I cried.', 'But it is better now?', 'Show me your room.'])).toEqual(['Show me your room.'])
    expect(heard(['They took her to the', 'hospital on Friday.', 'Pass the plates.'])).toEqual(['Pass the plates.'])
    for (const s of ['He got his ankle hurt.', 'She broke her arm.', 'I broke my hands up.', "Lift your leg, it's broken.", 'Juniper was sick all week.', 'He was in the hospital.', 'Thank you for our good health.']) expect(ails(s), s).toBe(true)
    for (const s of ['Juniper plays doctor', 'A church used as a hospital long ago.', "You're going to hurt yourself on this step.", 'A close shot of a painted boat', 'Girl with glasses', 'Put your hand right here.', 'Good eye.']) expect(ails(s), s).toBe(false)
    const raw = library(), it = raw.items[raw.moments[7].from]; it.name = 'After the surgery'; it.cap = 'A porch swing. Otis broke his wrist.'
    const c = trim(raw, edits(), none).cat, got = c.items.find((i) => i.id === it.id)!; expect([got.name, got.cap]).toEqual([undefined, 'A porch swing.']); expect(audit(JSON.stringify(c), raw, [])).toEqual([])
    expect(audit(JSON.stringify({ said: ['He was in the hospital.'] }), raw, []).join()).toMatch(/health/)
  })
  it('takes a name out of the spoken words too when it should never be said, and leaves other names there', () => {
    const raw = library(), film = raw.items.find((i) => i.k === 's' && i.said)!, words = (unsaid: string[]) => { const t = trim(raw, edits(), (id) => (id === film.id ? ["Here we are at Grandma Fennimore's on vacation.", 'Fennimore.', 'Wave to Rex.'].map((s, i): Line => [film.a! + i, film.a! + i + 1, s]) : []), undefined, undefined, ['Rex'], unsaid); return { said: t.lines.get(film.id)!.map((l) => l[2]), list: JSON.stringify(t.cat) } }
    expect(words(['Fennimore']).said).toEqual(["Here we are at Grandma's on vacation.", 'Wave to Rex.']); expect(words([]).said).toHaveLength(3)
    expect(audit(words(['Fennimore']).list, raw, [], [], ['Fennimore'])).toEqual([]); expect(audit(words([]).list, raw, [], [], ['Fennimore']).join()).toMatch(/shouldn't be said/)
  })
  it('leaves out an airplane number', () => {
    const raw = library(); raw.items[0].name = 'The Yellow Plane N12345'; raw.items[0].cap = 'A yellow plane, N12345, on the grass. Green hills.'
    const i = trim(raw, edits(), none).cat.items.find((x) => x.id === raw.items[0].id)!
    expect([i.name, i.cap]).toEqual(['The Yellow Plane', 'A yellow plane, on the grass. Green hills.'])
    for (const n of ['N12345', 'N1A', 'N42B']) expect(reaches(n), n).toBe(true)
    for (const n of ['N 5th', 'NATO', 'N5']) expect(reaches(n), n).toBe(false)
  })
})

describe('search', () => {
  const lib = join(root, 'searched'), read = (f: string) => readFileSync(join(lib, 'search', f))
  /** Two rows a film, one a picture. Every number in a row is that picture's place in the library, so it's plain whose they are. */
  const pack = (ids: string[], change: (p: { items: string[]; rows: number[]; times: (number | null)[]; [k: string]: unknown }) => void = () => {}) => {
    const raw = new Map((JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog).items.map((i, n) => [i.id, { ...i, n }])), rows = ids.flatMap((id, i) => (raw.get(id)?.k === 's' ? [i, i] : [i]))
    const s = { shape: { dim: 4, heads: 1, layers: 1, long: 16, letters: 0, space: 4, parts: { word: { at: 0, n: 8, bits: 4 }, '0.n1.w': { at: 4, n: 1 } }, note: 'made-up' }, scale: 0.01, items: ids, rows, times: rows.map((r, n) => { const it = raw.get(ids[r]); return it?.k === 's' ? (rows[n - 1] === r ? 6 : 2) : null }), usual: ids.map((_, i) => i / 100), path: '/Users/made-up' }
    change(s)
    rmSync(join(lib, 'search'), { recursive: true, force: true }); mkdirSync(join(lib, 'search'), { recursive: true })
    writeFileSync(join(lib, 'search/search.json'), JSON.stringify(s)); writeFileSync(join(lib, 'search/pictures.bin'), Buffer.concat(rows.map((r) => Buffer.alloc(4, raw.get(ids[r])?.n ?? 0))))
    writeFileSync(join(lib, 'search/words.txt'), 'lake\nkite\n0ing\n01984\n0a'); writeFileSync(join(lib, 'search/words.bin'), Buffer.alloc(8, 1))
    return raw
  }
  const all = () => (JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog).items.map((i) => i.id)
  beforeAll(() => cpSync(p.library, lib, { recursive: true }))
  it('goes without when there are no files yet', () => { expect(site.files.some((f) => f.address.includes('search'))).toBe(false); expect(search(p.library, new Set(), [], new Map())).toEqual([]) })
  it("drops what's hidden from the list and from the numbers, and leaves a film's seconds as they are", async () => {
    // The hidden one is packed on purpose, as if someone hid it afterwards.
    const raw = pack(all().reverse()), s = await make({ ...p, library: lib }, { dist }), get = async (f: string) => s.files.find((x) => x.address === `lib/search/${f}`)!.bytes()
    expect(String(read('search.json'))).toContain(secret)
    for (const f of s.files) expect((await f.bytes()).includes(secret), f.address).toBe(false)
    const up = JSON.parse(String(await get('search.json'))) as { items: string[]; rows: number[]; times: (number | null)[]; usual: number[] }, dots = await get('pictures.bin'), list = JSON.parse(String(await s.files.find((f) => f.address === 'lib/catalog.json')!.bytes())) as Catalog
    // A birthday isn't there to compare: the pictures most like it are the ones from the same week.
    const parties = new Set(list.traditions!.find((l) => l.key === 'birthday')!.items); expect(parties.size).toBeGreaterThan(0)
    expect([...up.items].sort()).toEqual(list.items.map((i) => i.id).filter((id) => !parties.has(id)).sort())
    expect(Object.keys(up).sort()).toEqual(['items', 'rows', 'scale', 'shape', 'times', 'usual'])
    expect(JSON.stringify(up)).not.toContain('made-up')
    expect(dots.length).toBe(up.rows.length * 4)
    up.rows.forEach((r, n) => { const it = raw.get(own(up.items[r]))!; expect(dots[n * 4]).toBe(it.n); if (it.k === 's') expect([2, 6]).toContain(up.times[n]); else expect(up.times[n]).toBeNull() })
    up.items.forEach((id, i) => expect(up.usual[i]).toBe(all().reverse().indexOf(own(id)) / 100))
    expect(dots.includes(raw.get(secret)!.n)).toBe(false)
    expect((await get('words.txt')).toString()).toBe('lake\nkite\n0ing\n01984\n0a')
  }, 60_000)
  it("comes out the same however the library packed it, so it doesn't say what was kept beside what", async () => {
    const files = async (ids: string[]) => { pack(ids); const s = await make({ ...p, library: lib }, { dist, dry: true }); return Promise.all(['search.json', 'pictures.bin'].map(async (f) => sha(await s.files.find((x) => x.address === `lib/search/${f}`)!.bytes()))) }
    // Only `usual` differs, since this test numbers it by where each one was packed.
    const ids = all(), a = await files(ids), b = await files([...ids].reverse())
    expect(b[1]).toBe(a[1])
  }, 60_000)
  it("finds a film at the second something's in it, and never the hidden picture", async () => {
    rmSync(join(lib, 'search'), { recursive: true, force: true }); packUp(lib)
    const raw = JSON.parse(readFileSync(join(lib, 'catalog.json'), 'utf8')) as Catalog, film = raw.items.filter((i) => i.k === 's').sort((a, b) => b.b! - b.a! - (a.b! - a.a!))[0]
    // This family's film is short, so its second look comes sooner.
    const packed = JSON.parse(String(read('search.json'))) as { times: (number | null)[] }; packed.times = packed.times.map((t) => (t === SIGHTS.at ? 9 : t)); writeFileSync(join(lib, 'search/search.json'), JSON.stringify(packed))
    const s = await make({ ...p, library: lib }, { dist }), get = async (f: string) => s.files.find((x) => x.address === `lib/${f}`)!.bytes(), up = JSON.parse(String(await get('catalog.json'))) as Catalog, whole = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer
    const words = String(await get('search/words.txt')).split('\n'), rows = new Map(words.map((w, i) => [w, i + 1])), eyes = (list: Pack, dots: Buffer, ids: string[]): Eyes => { const all = new Pictures(list, whole(model), whole(dots), ids); return { knows: (w) => rows.has(w), look: async (t) => all.look(pieces(split(t), rows, 16)) } }
    const model = await get('search/words.bin'), seen = eyes(JSON.parse(String(await get('search/search.json'))), await get('search/pictures.bin'), up.items.map((i) => i.id)), world = worldOf(up)
    const found = await ask(world, SIGHTS.film, seen)
    expect(found.hits.map((i) => own(up.items[i].id))).toEqual([film.id]); expect(found.at[0][1]).toBe(9); expect(up.items[found.hits[0]].a).toBe(0)
    expect((await ask(world, SIGHTS.hidden, seen)).hits).toEqual([])
    // The same search would find it in the files as they were packed.
    const before = await ask(worldOf(raw), SIGHTS.hidden, eyes(packed as never, read('pictures.bin'), raw.items.map((i) => i.id)))
    expect(before.hits.map((i) => raw.items[i].id)).toEqual([secret])
  }, 60_000)
  it('stops when they no longer fit the library', async () => {
    const go = () => make({ ...p, library: lib }, { dist, dry: true }), ids = all()
    pack(ids.filter((i) => i !== own(cat.items[3].id))); await expect(go()).rejects.toThrow(/1 shown pictures or films aren't in them/)
    pack([...ids, 'pffffffffff']); await expect(go()).rejects.toThrow(/no longer has/)
    pack(ids, (s) => { s.times = s.times.map((t) => t && t + 900) }); await expect(go()).rejects.toThrow(/isn't inside the film/)
    pack(ids, (s) => { (s.shape as { parts: object }).parts = { word: { at: 0, n: 4, byte: 1 } } }); await expect(go()).rejects.toThrow(/isn't in the form/)
    pack(ids, (s) => { s.rows.pop() }); await expect(go()).rejects.toThrow(/don't match each other/)
    pack(ids); rmSync(join(lib, 'search/words.bin')); await expect(go()).rejects.toThrow(/some of the four are missing/)
  }, 60_000)
})

describe('when something is off, nothing goes up', () => {
  it('a line of edits that can\'t be read', () => {
    expect(() => readEdits('{"type":"hide","item":"p0123456789","hidden":true}\n{"type":"hide","item":')).toThrow(/Line 2/)
    expect(() => readEdits('{"type":"conceal","item":"p0123456789"}')).toThrow(/Line 1/)
  })
  it('no edits at all', async () => {
    const library = join(root, 'without'); cpSync(p.library, library, { recursive: true }); rmSync(join(library, 'edits.jsonl'))
    await expect(make({ ...p, library }, { dist })).rejects.toThrow(/edits.jsonl is missing/)
  })
  it('a folder inside the library', async () => {
    await expect(make({ ...p, out: join(p.library, 'media') }, { dist })).rejects.toThrow(/can't be inside/)
    await expect(make({ ...p, out: root }, { dist })).rejects.toThrow(/around them/)
  })
  it('a film that runs into a hidden one, or a hidden picture nobody can find', () => {
    const raw = JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog, film = raw.items.find((i) => i.k === 's')!, over = { ...film, id: film.id.slice(0, -5) + '00020', a: film.a! + 5 }
    raw.items.push(over); raw.moments.at(-1)!.to++
    expect(() => trim(raw, [{ type: 'hide', item: over.id, hidden: true }], () => [])).toThrow(/runs into a hidden/)
    expect(() => trim(raw, [{ type: 'hide', item: 'pffffffffff', hidden: true }], () => [])).toThrow(/isn't in the catalog/)
  })
  it('anything private left in the list', () => {
    const raw = JSON.parse(readFileSync(join(p.library, 'catalog.json'), 'utf8')) as Catalog
    const wrong = (x: object) => audit(JSON.stringify({ items: [x] }), raw, [secret]).length
    expect(wrong({ name: 'A Picnic' })).toBe(0)
    for (const x of [{ id: secret }, { born: '1980' }, { src: 'Album/1.jpg' }, { cap: 'He turns 5.' }, { ev: ['why'] }, { name: 'A stranger by the gate' }]) expect(wrong(x), JSON.stringify(x)).toBeGreaterThan(0)
  })
  it('storage that isn\'t on this Mac, without a lock', () => expect(() => new Store({ endpoint: 'https://example.com', bucket: 'b', id: 'i', secret: 's' }, null)).toThrow(/locked/))
})

describe('a bare picture', () => {
  it('keeps the picture, dot for dot, and the colors it was made for', async () => {
    const b = await sharp({ create: { width: 64, height: 40, channels: 3, background: '#3a7' } }).withIccProfile('p3').withExif({ IFD0: { Make: 'x' } }).jpeg({ progressive: true }).toBuffer()
    const out = bare(Buffer.concat([b, Buffer.from('a video some phones stick on the end')]))
    expect(out.includes('stick')).toBe(false)
    expect(parts(out)).toContain(0xe2)
    expect(parts(out)).not.toContain(0xe1)
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(b).raw().toBuffer())
    expect(() => bare(Buffer.from('not one'))).toThrow()
  })
})

describe('taking turns', () => {
  const dir = join(root, 'turns'), pause = join(dir, 'pause'), resting = join(dir, 'resting'), there = (f: string) => readdirSync(dir).includes(f)
  /** A clock that only moves when someone waits, and things that happen at a time. */
  const start = (at: Record<number, () => void> = {}) => {
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir)
    const s = { t: 1e6, why: '', free: 1e12 }, plan = Object.entries(at).map(([k, f]) => [1e6 + Number(k) * 1000, f] as const)
    return { s, turns: new Turns(dir, () => {}, true, { now: () => s.t, trouble: () => s.why, free: () => s.free, sleep: async (ms) => { s.t += ms; for (const [when, f] of plan) if (when > s.t - ms && when <= s.t) f() } }), secs: () => (s.t - 1e6) / 1000 }
  }
  it('keeps the turn for 20 minutes without resting because of its own file, then leaves it for a while', async () => {
    const { s, turns, secs } = start()
    await turns.ready(); expect([readFileSync(pause, 'utf8'), there('resting')]).toEqual(['conversion', false])
    s.t += 19 * 60_000; await turns.ready(); expect(secs()).toBe(19 * 60)
    s.t += 2 * 60_000; await turns.ready(); expect(secs()).toBe(27 * 60)
    turns.done(); expect([there('pause'), there('resting')]).toEqual([false, true])
  })
  it('lets one waiting chat go first, and goes right after it', async () => {
    const { s, turns, secs } = start({ 1265: () => { expect(there('resting')).toBe(true); writeFileSync(pause, 'doha', { flag: 'wx' }) }, 1500: () => rmSync(pause) })
    await turns.ready(); s.t += 21 * 60_000; await turns.ready()
    expect(secs()).toBe(1500); expect(readFileSync(pause, 'utf8')).toBe('conversion')
  })
  it("never takes or deletes someone else's turn", async () => {
    const { turns, secs } = start({ 300: () => rmSync(pause) })
    writeFileSync(pause, 'thimphu'); turns.done(); expect(readFileSync(pause, 'utf8')).toBe('thimphu')
    await turns.ready(); expect(secs()).toBe(300)
  })
  it('gives the turn back while the Mac is struggling, and looks again after the others had their chance', async () => {
    const { s, turns, secs } = start({ 10: () => { expect(there('pause')).toBe(false); s.why = '' } })
    await turns.ready(); s.why = 'short on memory'; await turns.ready(); expect(secs()).toBe(360)
  })
  it('stops and gives the turn back when the disk is nearly full', async () => {
    const { s, turns } = start()
    await turns.ready(); s.free = 29e9
    await expect(turns.ready()).rejects.toThrow('Less than 30 GB'); expect(there('pause')).toBe(false)
  })
  it('clears its own file after being stopped, and stays out of the way of the turn it runs in', async () => {
    start(); writeFileSync(pause, 'conversion'); new Turns(dir, () => {}, true); expect(there('pause')).toBe(false)
    writeFileSync(pause, 'milan'); process.env.FAMILY_TURN = 'milan'
    try { await new Turns(dir, () => {}, false, { now: () => 0, trouble: () => '', free: () => 6e9, sleep: () => { throw new Error('waited') } }).ready() } finally { delete process.env.FAMILY_TURN }
    expect([readFileSync(pause, 'utf8'), readdirSync(dir).includes('resting')]).toEqual(['milan', false]); void resting
  })
})
