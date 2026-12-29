// Works out everything the hosted site is made of. It only ever reads the library and the originals: what it makes goes in a folder of its own.
import { createHash, createHmac } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import sharp from 'sharp'
import { build } from 'vite'
import type { Catalog, Item } from '../../web/src/core/types.ts'
import { find } from '../photos/files.ts'
import { bare, parts } from './jpeg.ts'
import { cut, lasts, RECIPE } from './film.ts'
import { audit, readEdits, trim, type Cut, type Line, type Wording } from './trim.ts'
import { search } from './search.ts'
import { each } from './store.ts'
import { Turns } from './turns.ts'

export interface Places { library: string; originals: string; /** Where this keeps its own work. */ out: string; /** What the online ids are made from: the file key. */ key: string; /** Films the family approved individually for sharing with a visible date stamp. All other stamped films stay local. */ dated?: string[]; /** Names of people outside the family, which no title or caption says online. */ others?: string[]; /** The few names that go from the spoken words too. */ unsaid?: string[]; /** What's said another way online, and what can't go up at all. */ swaps?: Wording['swaps']; never?: Wording['never'] }
/** What a picture is called online. The library's own ids come from where a file is kept, and a scene's also says which tape it's on and how far along, so they stay home. */
export const online = (key: string) => (id: string) => `${id[0]}${createHmac('sha256', key).update(`id ${id}`).digest('hex').slice(0, 10)}${id.includes('-') ? '-00000' : ''}`
/** One file that goes up. `what` is its name before it's scrambled, and `own` is the library's id for the picture. */
export interface Made { what: string; own?: string; address: string; kind: Kind; size: number; bytes(): Promise<Buffer>; /** Not made yet, so the size is a guess. */ guess?: boolean; /** Something of the same picture or film isn't made yet, so its name will change. */ early?: boolean }
export type Kind = 'Small and medium pictures' | 'Large pictures' | 'Films' | 'Flipbooks' | 'Tiny-picture sheets' | 'Spoken words' | 'Search' | 'The page and its list'
export interface Site { release: string; files: Made[]; notes: string[]; /** Ids that stay home, for checking they did. */ hidden: string[]; films: { secs: number; todo: number } }
/** The long edge of the largest picture online. */
const LARGE = 2560
/** Tiny pictures go up on small sheets, 64 to each, so the page can ask for the ones in sight first. */
const CELL = 64, PAGE = 512, PER = (PAGE / CELL) ** 2
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')

/** `end` is how long a film really runs. `away` says it was checked in storage and then deleted here to make room, so it isn't missing. */
interface Known { from: string; sha: string; size: number; end?: number; away?: true }
/** What each file came to the last time, so an unchanged one isn't opened again. */
class Notebook {
  private file: string
  private was: Record<string, Known> = {}
  private now: typeof this.was = {}
  constructor(file: string) { this.file = file; try { this.was = JSON.parse(readFileSync(file, 'utf8')) } catch { /* the first time */ } }
  known(what: string, from: string) { const w = this.was[what]; if (w?.from !== from) return null; this.now[what] = w; return w }
  note(what: string, from: string, body: Buffer): Known { return (this.now[what] = { from, sha: sha(body), size: body.length }) }
  /** Partway through, it keeps what it knew about the rest. Only a whole run forgets what's gone. */
  save(whole = false) { write(this.file, JSON.stringify(whole ? this.now : { ...this.was, ...this.now })) }
}
/** Written beside itself and renamed, so a stop halfway never leaves half a file. */
function write(file: string, body: Buffer | string) { mkdirSync(resolve(file, '..'), { recursive: true }); writeFileSync(file + '.part', body); renameSync(file + '.part', file) }
const print = (file: string) => { const s = statSync(file); return `${s.size} ${s.mtimeMs}` }
const within = (a: string, b: string) => { const r = relative(b, a); return r === '' || (!r.startsWith('..' + sep) && r !== '..' && !r.startsWith(sep)) }

/** `dry` makes nothing: no films, no large pictures. It guesses their sizes and says so. */
export async function make(p: Places, o: { dry?: boolean; say?: (s: string) => void; dist?: string; /** Takes turns with the other heavy jobs on this Mac. */ turns?: boolean; /** Makes films again that were cleared from this Mac. */ again?: boolean } = {}): Promise<Site> {
  const say = o.say ?? (() => {})
  mkdirSync(p.out, { recursive: true })
  sharp.concurrency(2)
  const [lib, orig, out] = [p.library, p.originals, p.out].map((x) => realpathSync(x))
  if (within(out, lib) || within(out, orig) || within(lib, out) || within(orig, out)) throw new Error("The folder this writes to can't be inside the library or the originals, or around them.")
  const json = (f: string) => JSON.parse(readFileSync(join(lib, f), 'utf8'))
  if (!existsSync(join(lib, 'edits.jsonl'))) throw new Error("edits.jsonl is missing, so there's no way to know what's hidden. Nothing was published.")
  const raw: Catalog = json('catalog.json'), originals: Record<string, string> = json('files.json')
  const t = trim(raw, readEdits(readFileSync(join(lib, 'edits.jsonl'), 'utf8')), (id): Line[] => { const f = join(lib, 'said', `${id}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : [] },
    (id) => { const f = join(lib, 'analysis/vision', `${id}.json`); return existsSync(f) ? ((JSON.parse(readFileSync(f, 'utf8')).ocr ?? []) as { text: string }[]).map((x) => x.text).join(' ') : '' }, new Set(p.dated), p.others, p.unsaid, p.swaps)
  const book = new Notebook(join(out, 'notebook.json')), files: Made[] = [], cuts = new Map(t.cuts.map((c) => [c.item, c])), films = { secs: 0, todo: 0, made: 0 }, as = online(p.key)
  const original = (id: string) => { const f = originals[id] && resolve(orig, originals[id]); if (!f || !within(f, orig)) throw new Error("A picture's original isn't where the library says."); return f }
  /** The Worker's own list of addresses decides what each file is called, so nothing goes up that it can't serve. */
  const named = (address: string, z: string) => { const f = find(address, new URLSearchParams({ z }), 'RELEASE'); if (!f) throw new Error(`The site has no address like ${address.replace(/[0-9a-f]{10}/, '…')}.`); return f.name }

  const turns = new Turns(out, say, o.turns), leave = () => turns.done()
  if (o.turns) { process.once('exit', leave); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(s, () => process.exit(1)) }
  let done = 0
  await each(t.cat.items, 4, async (it) => {
    const mine: { address: string; kind: Kind; sum: string; size: number; guess?: boolean; bytes(): Promise<Buffer> }[] = []
    const picture = async (address: string, kind: Kind, source: string, change = async (b: Buffer) => b, how = '') => {
      const from = `${print(source)} ${how}`, bytes = async () => { const b = bare(await change(await readFile(source))); checkBare(b); return b }
      const was = book.known(address, from)
      if (was) mine.push({ address, kind, sum: was.sha, size: was.size, bytes })
      else { const n = book.note(address, from, await bytes()); mine.push({ address, kind, sum: n.sha, size: n.size, bytes }) }
    }
    const media = (f: string) => join(lib, 'media', f), small: Kind = 'Small and medium pictures'
    if (it.r) { for (const size of ['s', 'm']) await picture(`lib/media/r/${size}/${it.id}.jpg`, small, media(`r/${size}/${it.id}.jpg`)); await picture(`lib/media/r/l/${it.id}.jpg`, 'Large pictures', media(`r/l/${it.id}.jpg`)) }
    else await picture(`lib/media/s/${it.id}.jpg`, small, media(`s/${it.id}.jpg`))
    await picture(`lib/media/m/${it.id}.jpg`, small, media(`m/${it.id}.jpg`))
    if (it.flip) await picture(`lib/media/flip/${it.id}.jpg`, 'Flipbooks', media(`flip/${it.id}.jpg`))
    if (it.k === 'p' && !it.r) await large(it.id)
    if (it.k === 'p') await size(it)
    const c = cuts.get(it.id)
    if (c) await film(it, c)
    const heard = t.lines.get(it.id)
    if (heard) { const b = Buffer.from(JSON.stringify(heard)); mine.push({ address: `lib/said/${it.id}.json`, kind: 'Spoken words', sum: sha(b), size: b.length, bytes: async () => b }) }

    it.z = sha(mine.map((m) => m.sum).join()).slice(0, 12)
    const early = mine.some((m) => m.guess)
    for (const m of mine) files.push({ what: named(m.address.replace(it.id, as(it.id)), it.z), own: it.id, address: `${m.address.replace(it.id, as(it.id))}?z=${it.z}`, kind: m.kind, size: m.size, bytes: m.bytes, ...(m.guess && { guess: true }), ...(early && { early }) })
    if (++done % 50 === 0) say(`Went through ${done} of ${t.cat.items.length} pictures and films`)

    /** The page zooms in until a picture has no more to give, so it has to know the size of the file that's here, not the original's. The shape stays exactly as it was: a file is whole dots, so its own can be a hair off. */
    async function size(it: Item) {
      const kept = it.r ? media(`r/l/${it.id}.jpg`) : join(out, 'large', `${it.id}.jpg`), made = existsSync(kept)
      const { width, height } = await sharp(made ? kept : original(it.id)).metadata(), edge = made ? Math.max(width, height) : Math.min(LARGE, Math.max(width, height)), long = Math.max(it.w, it.h)
      if (edge !== long) [it.w, it.h] = it.w >= it.h ? [edge, (edge * it.h) / it.w] : [(edge * it.w) / it.h, edge]
    }
    /** A large picture is the original without its hidden data, and only made smaller when it's very large. */
    async function large(id: string) {
      const source = original(id), at = `original/${id}`, from = `${print(source)} ${LARGE}`, kept = join(out, 'large', `${id}.jpg`)
      const was = book.known(at, from)
      if (was && (existsSync(kept) || o.dry)) return void mine.push({ address: at, kind: 'Large pictures', sum: was.sha, size: was.size, bytes: () => readFile(kept) })
      if (o.dry) return void mine.push({ address: at, kind: 'Large pictures', sum: from, size: Math.min(statSync(source).size, 1_300_000), guess: true, bytes: async () => { throw new Error('dry') } })
      await one(async () => {
        await turns.ready()
        const file = await readFile(source), s = sharp(file), about = await s.metadata()
        const fits = Math.max(about.width, about.height) <= LARGE && about.format === 'jpeg' && (about.orientation ?? 1) === 1
        const b = bare(fits ? file : await s.rotate().resize(LARGE, LARGE, { fit: 'inside', withoutEnlargement: true }).keepIccProfile().jpeg({ quality: 88, mozjpeg: true }).toBuffer())
        checkBare(b)
        write(kept, b)
        const n = book.note(at, from, b)
        mine.push({ address: at, kind: 'Large pictures', sum: n.sha, size: n.size, bytes: () => readFile(kept) })
      })
    }
    /** A film that's only in storage now can't be sent again. Making it again takes minutes, so it never happens by itself. */
    function whole(kept: string) { return async () => { if (!existsSync(kept)) throw new Error('A film that was cleared from this Mac is missing from storage too. Run ./publish convert --again, then publish.'); return readFile(kept) } }
    async function film(it: Item, c: Cut) {
      const source = original(c.tape), at = `original/${it.id}`, from = `${print(source)} ${c.from} ${c.to} ${c.combed} ${RECIPE}`, kept = join(out, 'films', `${it.id}.mp4`), secs = c.to - c.from
      films.secs += secs
      let was: Known | null = book.known(at, from)
      if (!was || (!existsSync(kept) && !o.dry && (o.again || !was.away))) {
        films.todo += secs
        if (o.dry) return void mine.push({ address: at, kind: 'Films', sum: from, size: Math.round((secs * 1.14e6) / 8), guess: true, bytes: async () => { throw new Error('dry') } })
        await one(async () => {
          await turns.ready()
          mkdirSync(join(out, 'films'), { recursive: true })
          await cut(source, c.from, c.to, kept + '.part', c.combed)
          renameSync(kept + '.part', kept)
        })
        was = book.note(at, from, await readFile(kept))
        book.save()
        say(`Made a film, ${Math.round(films.made += secs / 60)} minutes of them so far`)
      }
      // What it really came to, less a hair, so the page starts it over before it runs out.
      if (existsSync(kept)) { delete was.away; was.end = Math.floor((await lasts(kept) - 0.05) * 1000) / 1000 }
      if (was.end) it.b = Math.min(it.b!, was.end)
      else if (was.away) throw new Error("A film was cleared from this Mac before its length was written down.")
      mine.push({ address: at, kind: 'Films', sum: was.sha, size: was.size, bytes: whole(kept) })
    }
  })
  leave()
  files.sort((a, b) => (a.what < b.what ? -1 : 1))

  // ---- The page itself, and what's made fresh for it.
  const page = new Map<string, Buffer>(), sheets = await sheet(t.cat.items, lib)
  sheets.forEach((b, n) => page.set(`lib/media/micro-${n}.jpg`, b))
  t.cat.micro = { stamp: sha(Buffer.concat(sheets)).slice(0, 12), pages: sheets.length, cell: CELL, page: PAGE }
  const wrong = audit(JSON.stringify(t.cat) + [...t.lines.values()].map(() => '').join(''), raw, t.hidden, p.others, p.unsaid, p.never)
  for (const l of t.lines.values()) wrong.push(...audit(JSON.stringify({ said: l.map((x) => x[2]) }), raw, t.hidden, [], p.unsaid, p.never))
  if (wrong.length) throw new Error(`Something private is still in what would go up: ${[...new Set(wrong)].join(', ')}. Nothing was published.`)
  // From here on everything goes by its online id.
  const shown = t.cat.items.map((i) => i.id), renamed = (l: { items: string[]; front?: string }[] = []) => { for (const x of l) { x.items = x.items.map(as); if (x.front) x.front = as(x.front) } }
  if (new Set(raw.items.map((i) => as(i.id))).size !== raw.items.length) throw new Error('Two pictures came out with one name. Nothing was published.')
  for (const i of t.cat.items) i.id = as(i.id)
  for (const m of t.cat.moments) if (m.hero) m.hero = as(m.hero)
  for (const q of t.cat.people) { q.id = as(q.id); if (q.front) q.front = as(q.front); for (const f of q.faces) f.item = as(f.item) }
  renamed(t.cat.traditions); renamed(t.cat.places)
  const list = JSON.stringify(t.cat)
  page.set('lib/catalog.json', Buffer.from(list))
  const { name } = json('settings.json') as { name?: string }
  page.set('lib/settings.json', Buffer.from(JSON.stringify({ name, hosted: true })))
  page.set('api/edits', Buffer.from('[]'))
  // What a picture looks like, in numbers, finds the ones most like it. For a birthday that's what was taken the same week, so those are only found by their words.
  for (const [f, b] of search(lib, new Set(raw.items.map((i) => i.id)), shown.filter((id) => !t.apart.has(id)), new Map(t.cuts.map((c) => [c.item, c])), as)) {
    if (t.hidden.some((h) => b.includes(h))) throw new Error('A hidden picture is still in the search files. Nothing was published.')
    page.set(f, b)
  }
  for (const f of ['name', 'name-phone', 'name-icon']) if (existsSync(join(lib, `${f}.svg`))) page.set(`lib/${f}.svg`, drawing(readFileSync(join(lib, `${f}.svg`), 'utf8')))
  for (const [f, b] of await built(o.dist)) page.set(f, b)
  const home = new Set([...raw.items.flatMap((i) => (i.v ? [i.id, i.v] : [i.id])), ...raw.people.map((q) => q.id)])
  for (const [f, b] of page) if (/^lib\/.*json$/.test(f)) for (const [w] of String(b).matchAll(/[a-z][0-9a-f]{10}(?:-\d{5})?/g)) if (home.has(w) || home.has(w.slice(0, 11))) throw new Error("The library's own name for a picture or a tape is still in what would go up. Nothing was published.")
  const { release, files: fresh } = bound(page)
  files.push(...fresh)
  if (!o.dry) book.save(true)
  return { release, files, notes: t.notes, hidden: [...t.hidden, ...t.hidden.map(as)], films }
}

/** The page's own files under a release of their own, which is worked out from what's in them. */
function bound(page: Map<string, Buffer>): { release: string; files: Made[] } {
  const release = sha([...page].map(([f, b]) => f + sha(b)).sort().join()).slice(0, 12)
  return { release, files: [...page].map(([f, b]): Made => {
    const address = f === 'index.html' ? '' : f, at = find(address, new URLSearchParams(), release)
    if (!at) throw new Error(`The site has no address like ${f}.`)
    return { what: at.name, address, kind: f.includes('micro-') ? 'Tiny-picture sheets' : f.startsWith('lib/search/') ? 'Search' : 'The page and its list', size: b.length, bytes: async () => b }
  }) }
}
/** A new page around the list that's already up. It never looks in the library, so it can go up while that's being worked on. `live` gives a file the site has now, or null when it has none.
 *  Pictures, films and spoken words aren't in it: they stay where they are, and the list still points to them. */
export async function rebound(live: (address: string) => Promise<Buffer | null>, dist?: string): Promise<{ release: string; files: Made[] }> {
  const page = new Map<string, Buffer>(), have = async (f: string) => { const b = await live(f); if (!b) throw new Error(`The site didn't give back ${f}. Nothing was published.`); return b }
  const list = await have('lib/catalog.json'), cat = JSON.parse(String(list)) as Catalog, { micro } = cat
  for (const f of ['lib/settings.json', 'api/edits']) page.set(f, await have(f))
  for (const f of ['search.json', 'pictures.bin', 'words.bin', 'words.txt'].map((f) => `lib/search/${f}`).concat(['name', 'name-phone', 'name-icon'].map((f) => `lib/${f}.svg`))) { const b = await live(f); if (b) page.set(f, b) }
  const search = [...page.keys()].filter((f) => f.startsWith('lib/search/')).length
  if (search && search < 4) throw new Error("The site didn't give back all of search. Nothing was published.")
  let sheets = await Promise.all(Array.from({ length: micro.pages }, (_, n) => have(`lib/media/micro-${n}.jpg`)))
  // The page may want its tiny pictures on sheets of another size. They're cut out of the ones that are up and laid out again.
  if (micro.page !== PAGE || micro.cell !== CELL) {
    if (micro.cell !== CELL) throw new Error('This page needs tiny pictures of another size, which only a whole ./publish can make. Nothing was published.')
    sheets = await lay(await lift(sheets, micro.page, cat.items.length))
    cat.micro = { stamp: sha(Buffer.concat(sheets)).slice(0, 12), pages: sheets.length, cell: CELL, page: PAGE }
    page.set('lib/catalog.json', Buffer.from(JSON.stringify(cat)))
  } else page.set('lib/catalog.json', list)
  sheets.forEach((b, n) => page.set(`lib/media/micro-${n}.jpg`, b))
  for (const [f, b] of await built(dist)) page.set(f, b)
  return bound(page)
}

/** Deletes films from this Mac that are safely in storage, biggest first, until there's enough room. `stored` has to say yes for each one. */
export async function clear(out: string, enough: () => boolean, stored: (id: string) => Promise<boolean>): Promise<{ films: number; size: number }> {
  const file = join(out, 'notebook.json'), book = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Known>, gone = { films: 0, size: 0 }
  const films = Object.entries(book).flatMap(([at, k]) => { const id = at.slice('original/'.length), kept = join(out, 'films', `${id}.mp4`); return at.startsWith('original/') && existsSync(kept) && statSync(kept).size === k.size ? [{ id, k, kept }] : [] }).sort((a, b) => b.k.size - a.k.size)
  for (const { id, k, kept } of films) {
    if (enough()) break
    if (!(await stored(id))) continue
    k.end = Math.floor((await lasts(kept) - 0.05) * 1000) / 1000; k.away = true
    // Written down first: a stop between the two leaves a film that's still here, never one that looks missing.
    write(file, JSON.stringify(book)); rmSync(kept)
    gone.films++; gone.size += k.size
  }
  return gone
}
let turn: Promise<unknown> = Promise.resolve()
/** Films and large pictures are made one at a time, whatever else is going on. */
const one = <T,>(job: () => Promise<T>): Promise<T> => { const p = turn.then(job); turn = p.catch(() => {}); return p }

function checkBare(b: Buffer) { if (parts(b).some((k) => (k >= 0xe1 && k <= 0xef && k !== 0xe2 && k !== 0xee) || k === 0xfe || k === 0xe0)) throw new Error('A picture still has something hidden in it.') }

/** The sheets of tiny pictures, drawn again from what's shown. The library's own have every picture on them, hidden ones too. */
async function sheet(items: Item[], lib: string): Promise<Buffer[]> {
  const cells: Buffer[] = new Array(items.length)
  await each(items, 6, async (it, n) => {
    const tiny = sharp(join(lib, 'media', it.r ? `r/s/${it.id}.jpg` : `s/${it.id}.jpg`)), turned = it.rot ? sharp(await tiny.rotate(it.rot).toBuffer()) : tiny
    cells[n] = await turned.resize(CELL, CELL, { fit: 'fill' }).toColourspace('srgb').removeAlpha().raw().toBuffer()
  })
  return lay(cells)
}
/** The tiny pictures back off the sheets they're on, in order. */
async function lift(sheets: Buffer[], page: number, count: number): Promise<Buffer[]> {
  const across = page / CELL, per = across ** 2, row = CELL * 3, raw = await Promise.all(sheets.map((b) => sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true })))
  if (sheets.length !== Math.ceil(count / per) || raw.some(({ info }) => info.width !== page || info.height !== page || info.channels !== 3)) throw new Error("The sheets of tiny pictures don't match the list. Nothing was published.")
  return Array.from({ length: count }, (_, n) => {
    const k = n % per, { data } = raw[Math.floor(n / per)], cell = Buffer.alloc(CELL * row)
    for (let y = 0; y < CELL; y++) data.copy(cell, y * row, ((Math.floor(k / across) * CELL + y) * page + (k % across) * CELL) * 3, ((Math.floor(k / across) * CELL + y) * page + (k % across) * CELL) * 3 + row)
    return cell
  })
}
async function lay(cells: Buffer[]): Promise<Buffer[]> {
  const out: Buffer[] = [], across = PAGE / CELL, row = CELL * 3
  for (let from = 0; from < cells.length; from += PER) {
    const page = Buffer.alloc(PAGE * PAGE * 3)
    cells.slice(from, from + PER).forEach((c, k) => { for (let y = 0; y < CELL; y++) c.copy(page, ((Math.floor(k / across) * CELL + y) * PAGE + (k % across) * CELL) * 3, y * row, (y + 1) * row) })
    out.push(bare(await sharp(page, { raw: { width: PAGE, height: PAGE, channels: 3 } }).jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toBuffer()))
  }
  return out
}
/** The family's drawing, without the notes a drawing program leaves in it. One that could run something is refused. */
function drawing(svg: string): Buffer {
  if (/<script|<foreignObject|\son\w+=|javascript:|(?:href|src)\s*=\s*["'](?!#|data:image)/i.test(svg)) throw new Error("The drawing of the family's name has something in it besides a drawing.")
  return Buffer.from(svg.replace(/<!--.*?-->/gs, '').replace(/<metadata.*?<\/metadata>/gs, '').replace(/<\?xml.*?\?>/s, '').trim())
}
async function built(dist?: string): Promise<[string, Buffer][]> {
  const { readdirSync } = await import('node:fs')
  const root = resolve(import.meta.dirname, '../..'), dir = dist ?? join(root, 'node_modules/.cache/hosted')
  if (!dist) { rmSync(dir, { recursive: true, force: true }); await build({ configFile: join(root, 'vite.config.ts'), logLevel: 'error', build: { outDir: dir, emptyOutDir: true, sourcemap: false } }) }
  return (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => { const file = join(f.parentPath, f.name); return [relative(dir, file).split(sep).join('/'), readFileSync(file)] })
}
