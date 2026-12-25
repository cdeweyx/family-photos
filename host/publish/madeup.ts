// A made-up family, for trying the hosted site without any real picture, film or name. Everything here is drawn by the computer.
// The pictures carry the things a real one might: a place, a camera, comments. One is hidden, and it's the only magenta one, so any trace of it shows.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import type { Catalog, Item, Moment, Person } from '../../web/src/core/types.ts'
import { spanOf } from '../../shared/apply.ts'
import type { Places } from './make.ts'

const TITLES = ['Picnic by the Pond', 'Kites on the Hill', 'The Blue Canoe', 'Snow Fort', 'Lemonade Stand', "Juniper's 4th Birthday", 'Pumpkins on the Porch', 'First Day at the Lake', 'The Big Parade', 'Garden in Bloom', 'Train Ride North', 'Rainy Day Puzzles']
const DAYS = ['1971-06-12', '1974-10', '1979-08-03', '1983-12-24', '1986-07', '1990-05-19', '1994-10-30', '1999-06-06', '2003-07-04', '2006-04-15', '2008-09-20', '2009-11-08']
const PEOPLE = ['Juniper Vale', 'Otis Vale', 'Marigold Vale', 'Basil Vale']
const id = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10)
const svg = (w: number, h: number, n: number, words: string, hue: number, face: boolean) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 300 ${(300 * h) / w}">
<defs><linearGradient id="g" x2=".4" y2="1"><stop stop-color="hsl(${hue} 45% 78%)"/><stop offset="1" stop-color="hsl(${hue + 40} 40% 42%)"/></linearGradient></defs>
<rect width="300" height="400" fill="url(#g)"/><circle cx="${40 + ((n * 53) % 210)}" cy="48" r="20" fill="#fff" opacity=".75"/>
<path d="M0 ${150 + (n % 30)} Q80 ${105 + (n % 40)} 160 150 T300 140 V400 H0Z" fill="hsl(${hue + 80} 30% 38%)"/>
${face ? '<circle cx="150" cy="105" r="30" fill="#f2cda8"/><circle cx="140" cy="101" r="3"/><circle cx="160" cy="101" r="3"/><path d="M138 115 Q150 125 162 115" fill="none" stroke="#000" stroke-width="2"/>' : ''}
<text x="14" y="${(300 * h) / w - 16}" font-family="Helvetica" font-size="15" fill="#fff">Made up, ${words} ${n}</text></svg>`)

export async function madeUp(root: string, o: { each?: number; films?: number } = {}): Promise<Places> {
  const p = { library: join(root, 'library'), originals: join(root, 'originals'), out: join(root, 'site'), key: 'ab'.repeat(32) }, done = join(p.library, 'catalog.json')
  if (existsSync(done)) return p
  rmSync(root, { recursive: true, force: true })
  for (const d of ['media/s', 'media/m', 'media/r/s', 'media/r/m', 'media/r/l', 'media/flip', 'said']) mkdirSync(join(p.library, d), { recursive: true })
  mkdirSync(join(p.originals, 'Album (1)'), { recursive: true })
  mkdirSync(p.out, { recursive: true })
  const items: Item[] = [], moments: Moment[] = [], files: Record<string, string> = {}, put = (f: string, v: unknown) => writeFileSync(join(p.library, f), JSON.stringify(v))
  const size = async (from: Buffer | string, edge: number, to: string) => { await sharp(from).resize(edge, edge, { fit: 'inside' }).withExif({ IFD0: { Copyright: 'made-up secret comment' } }).jpeg({ quality: 82 }).toFile(join(p.library, 'media', to)) }
  const add = async (n: number, k: number, d: string, more: Partial<Item> = {}, hue = (n * 47) % 260, shape: [number, number] = n % 3 ? [1500, 1000] : [1000, 1500]) => {
    const key = 'p' + id(`photo ${n}`), file = `Album (1)/made up ${n}.jpg`, [w, h] = n % 17 === 0 || n === 14 ? [4000, 2667] : shape, [t, t2] = spanOf(d)
    const big = await sharp(svg(w, h, n, 'picture', hue, n % 4 === 1)).withExif({ IFD0: { Make: 'Made-up Camera', Artist: 'Juniper Vale' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '45/1 30/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '122/1 30/1 0/1' } }).jpeg({ quality: 88 }).toBuffer()
    writeFileSync(join(p.originals, file), big)
    files[key] = file
    await size(big, 320, `s/${key}.jpg`); await size(big, 1280, `m/${key}.jpg`)
    if (more.r) for (const [e, s] of [[320, 's'], [1280, 'm'], [2880, 'l']] as const) await size(await sharp(big).modulate({ saturation: 1.5 }).toBuffer(), e, `r/${s}/${key}.jpg`)
    const [r, g, b] = (await sharp(big).resize(1, 1).raw().toBuffer()) as unknown as number[]
    items.push({ id: key, k: 'p', w, h, d, t, t2, conf: 4, ev: ['A made-up reason.'], q: ((n * 37) % 100) / 100, c: [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join(''), src: file, name: TITLES[k], cap: n % 4 === 1 ? 'A smiling face on a hill. She is four years old.' : 'A sun over green hills.', ...(n % 4 === 1 && { face: 0.8, fx: 0.5, fy: 0.5 }), ...more })
    return key
  }
  let n = 0
  const FILMS = Math.min(o.films ?? 3, 6)
  for (const [k, title] of TITLES.entries()) {
    const from = items.length, count = o.each ?? 9
    for (let i = 0; i < count; i++, n++) await add(n, k, DAYS[k], n % 11 === 3 ? { r: 1, scan: 'slide' } : {})
    if (k < FILMS) {
      const v = 'v' + id(`tape ${k}`), tape = `Album (1)/made up tape ${k}.mp4`, long = 40 + k * 30
      execFileSync('nice', ['-n', '15', 'ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=720x480:rate=30000/1001:duration=${long}`, '-f', 'lavfi', '-i', `sine=frequency=${220 + k * 60}:beep_factor=4:duration=${long}`, '-metadata', 'title=made-up secret title', '-metadata', 'location=+45.5-122.5/', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', join(p.originals, tape)])
      files[v] = tape
      for (const [a, b] of [[4.2, long - 12], [long - 11, long - 1]]) {
        const key = `${v}-${String(Math.floor(a)).padStart(5, '0')}`, pt = a + 3, [t, t2] = spanOf(DAYS[k])
        const still = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(pt), '-i', join(p.originals, tape), '-frames:v', '1', '-f', 'image2', '-c:v', 'png', '-'], { maxBuffer: 1 << 26 })
        const flip = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(pt), '-t', '3', '-i', join(p.originals, tape), '-vf', 'fps=8,scale=192:144,tile=6x4', '-frames:v', '1', '-f', 'image2', '-c:v', 'png', '-'], { maxBuffer: 1 << 26 })
        await size(still, 320, `s/${key}.jpg`); await size(still, 1280, `m/${key}.jpg`); await size(flip, 1152, `flip/${key}.jpg`)
        const heard = [[a + 1, a + 3, 'Look at the pond, everybody.'], [a + 4, a + 6, 'Our girl here is four'], [a + 6, a + 8, 'years old today.'], [a + 8.5, a + 9.5, 'Wave to the camera!']]
        put(`said/${key}.json`, heard)
        items.push({ id: key, k: 's', w: 720, h: 480, d: DAYS[k], t, t2, conf: 3, ev: ['Made up.'], q: 0.6, c: '7788aa', src: tape, v, a, b, pt, flip: 1, fs: 0, name: `${title} on Tape`, ns: 'looking', cap: 'Colored bars move across the screen.', said: heard.map((l) => l[2]).join(' '), notes: ['A made-up note.'], trim: [0, 0, 0, 0] })
      }
    }
    const [t, t2] = spanOf(DAYS[k])
    moments.push({ id: `Album (1)|secret folder ${k}`, from, to: items.length, hero: items[from + 1].id, t, t2, conf: 4, title, place: k % 2 ? 'Fernhill, Oregon' : 'Lake Wren' })
  }
  // A moment with nothing worth showing large. It waits behind its year's cover, and going back from it once lost every album.
  { const from = items.length, [t, t2] = spanOf('2009-12-05'); for (let i = 0; i < 2; i++, n++) await add(n, 11, '2009-12-05', { star: -1, name: 'Blurry Boots' }); moments.push({ id: 'Album (1)|secret folder blurry', from, to: items.length, hero: items[from].id, t, t2, conf: 4, title: 'Blurry Boots' }) }
  // The hidden one, magenta, in the middle of the third moment, with a title written for it.
  const secret = await add(9999, 2, DAYS[2], { name: 'A Secret Nobody Sees' }, 300), it = items.pop()!
  writeFileSync(join(p.originals, files[secret]), await sharp({ create: { width: 1500, height: 1000, channels: 3, background: '#ff00ff' } }).jpeg().toBuffer())
  for (const s of ['s', 'm']) await sharp({ create: { width: 320, height: 213, channels: 3, background: '#ff00ff' } }).jpeg().toFile(join(p.library, 'media', s, `${secret}.jpg`))
  const at = moments[2].from + 4
  items.splice(at, 0, it)
  moments[2].to++; for (const m of moments.slice(3)) { m.from++; m.to++ }
  moments[2].hero = secret; moments[2].title = 'The Secret Afternoon'
  const faced = items.filter((i) => i.face), people = PEOPLE.map((name, k): Person => {
    const mine = faced.filter((_, j) => j % PEOPLE.length === k)
    return { id: `g${k}`, era: 'camera', bornGuess: '1970-01', bornWhy: 'A made-up guess.', hero: `${mine[0].id}-1`, faces: mine.map((f) => { const wide = f.w / f.h, tall = 60 / (300 / wide); return { id: `${f.id}-1`, item: f.id, box: [0.4, 105 / (300 / wide) - tall / 2, 0.2, tall], q: 0.8 } }), run: [] }
  })
  people.push({ id: 'g9', label: 'A stranger by the gate', era: 'tapes', faces: [{ id: `${items[0].id}-9`, item: items[0].id, box: [0.1, 0.1, 0.1, 0.1] }], hero: '' })
  const lane = (key: string, label: string, ks: number[]) => ({ key, label, items: items.filter((_, i) => ks.some((k) => i >= moments[k].from && i < moments[k].to)).map((i) => i.id) })
  const cat: Catalog = { made: '', micro: { stamp: 'x', pages: 1, cell: 64, page: 2048 }, items, moments, videos: [], people, gaps: [{ year: 1977, folders: 2 }], traditions: [lane('birthday', 'Birthdays', [5]), lane('lake', 'At the Lake', [2, 7]), lane('porch', 'On the Porch', [4, 6])], places: [lane('wren', 'Lake Wren', [0, 2, 4]), lane('fernhill', 'Fernhill, Oregon', [1, 3, 5])], about: { counts: {}, empty: ['secret folder'], unreadable: [], notFound: [], notes: [] } }
  writeFileSync(join(p.library, 'edits.jsonl'), [...PEOPLE.map((name, k) => ({ type: 'name', group: `g${k}`, name })), { type: 'born', group: 'g0', born: '1986-05-19' }, { type: 'hide', item: secret, hidden: true }, { type: 'love', item: items[1].id, loved: true }].map((e) => JSON.stringify(e)).join('\n') + '\n')
  for (const [f, w, h, x] of [['name', 236, 75, 208], ['name-phone', 203, 68.2, 175], ['name-icon', 32, 32, 32]] as const) writeFileSync(join(p.library, `${f}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><!-- made-up secret comment --><rect x="${(w - x) / 2}" y="${(w - x) / 2}" width="${x}" height="${h - (w - x)}" rx="2" fill="#1d3251"/>${w > 40 ? `<text x="${w / 2}" y="${h / 2 + 7}" text-anchor="middle" font-family="Georgia" font-size="20" fill="#eedcb8">The Vales</text>` : ''}</svg>`)
  put('files.json', files)
  put('settings.json', { name: 'The Made-Up Vales', madeUp: true })
  put('catalog.json', cat)
  return p
}

/** What the made-up family's pictures show, by the one word that finds each. The hidden one is packed too, as if it was hidden afterwards. */
export const SIGHTS = { film: 'balloon', at: 40, other: 'umbrella', hidden: 'magenta', nothing: 'lantern' }
/** Search files in the real form, with a text model that only knows a few made-up words. */
export function packUp(library: string) {
  const dir = join(library, 'search')
  if (existsSync(join(dir, 'search.json'))) return
  const cat = JSON.parse(readFileSync(join(library, 'catalog.json'), 'utf8')) as Catalog, secret = (JSON.parse(readFileSync(join(library, 'edits.jsonl'), 'utf8').split('\n').find((l) => l.includes('"hide"'))!) as { item: string }).item
  const words = [SIGHTS.film, SIGHTS.other, SIGHTS.hidden, SIGHTS.nothing, 'meadow', '0s'], D = 128, count = words.length + 3
  // Every word points its own way. The first row is for nothing, and the last two mark where a search begins and ends.
  const way = (w: string) => { const h = createHash('sha512').update(w).digest(), v = Array.from({ length: D }, (_, i) => ((h[(i >> 3) % 64] >> (i & 7)) & 1 ? 1 : -1)), mean = v.reduce((a, b) => a + b, 0) / D, off = Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / D); return { v, even: v.map((x) => (x - mean) / off) } }
  const floats: Record<string, number[]> = { 'word.s': Array(count).fill(0.01), place: Array(16 * D).fill(0), 'first.w': Array(D).fill(1), 'first.b': Array(D).fill(0), out: Array.from({ length: D * D }, (_, i) => Number(i % (D + 1) === 0)), 'out.b': Array(D).fill(0) }
  const parts: Record<string, { at: number; n: number; bits?: 8 }> = {}, blob: Buffer[] = []
  let at = 0
  for (const [k, list] of Object.entries(floats)) { parts[k] = { at, n: list.length }; const b = Buffer.from(Float32Array.from(list).buffer); blob.push(b); at += b.length }
  parts.word = { at, n: count * D, bits: 8 }
  blob.push(Buffer.from(Int8Array.from([...Array(D).fill(0), ...words.flatMap((w) => way(w).v.map((x) => x * 100)), ...Array(2 * D).fill(0)]).buffer))
  const items = cat.items.map((i) => i.id), rows: number[] = [], times: (number | null)[] = [], dots: Buffer[] = [], film = cat.items.filter((i) => i.k === 's').sort((a, b) => b.b! - b.a! - (a.b! - a.a!))[0]
  const add = (n: number, t: number | null, w: string) => { rows.push(n); times.push(t); dots.push(Buffer.from(Int8Array.from(way(w).even, (x) => Math.round(x * 12)).buffer)) }
  cat.items.forEach((it, n) => {
    if (it.k === 'p') return add(n, null, it.id === secret ? SIGHTS.hidden : 'meadow')
    add(n, 2, it === film ? SIGHTS.other : 'meadow')
    if (it === film) add(n, SIGHTS.at, SIGHTS.film)
  })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'pictures.bin'), Buffer.concat(dots)); writeFileSync(join(dir, 'words.bin'), Buffer.concat(blob)); writeFileSync(join(dir, 'words.txt'), words.join('\n'))
  writeFileSync(join(dir, 'search.json'), JSON.stringify({ shape: { dim: D, heads: 4, layers: 0, long: 16, letters: 0, space: D, parts }, scale: 0.2 / ((12 * D) / 3), items, rows, times, usual: items.map(() => 0) }))
}
