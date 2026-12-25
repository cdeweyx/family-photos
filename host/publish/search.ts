// The four files search reads, cut down to what's shown. The packing step leaves hidden pictures out too, but this doesn't take its word for it.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** `items` are the pictures it knows. Each row of numbers belongs to one of them, and for a film it has how many seconds into that scene it was looked at. */
interface Pack { shape: { space: number; parts: Record<string, { at: number; n: number; bits?: 4 | 8 }>; [k: string]: unknown }; scale: number; items: string[]; rows: number[]; times: (number | null)[]; usual: number[] }
const NAMES = ['search.json', 'pictures.bin', 'words.bin', 'words.txt'] as const, SIZES = ['dim', 'heads', 'layers', 'long', 'letters', 'space'] as const
const old = (why: string) => new Error(`The search files don't fit the library any more: ${why}. Pack them again with \`python -m fp.small pack\`. Nothing was published.`)
const numbers = (list: unknown): list is number[] => Array.isArray(list) && list.every((n) => typeof n === 'number' && Number.isFinite(n))

/** `known` is everything in the library, `shown` is what goes up, and `films` is where each one was cut from its tape. No folder means no search files yet, and the page goes by words. */
export function search(library: string, known: Set<string>, shown: string[], films: Map<string, { from: number; to: number }>, as = (id: string) => id): [string, Buffer][] {
  const dir = join(library, 'search'), there = NAMES.filter((f) => existsSync(join(dir, f)))
  if (!there.length) return []
  if (there.length < NAMES.length) throw old('some of the four are missing')
  const read = (f: (typeof NAMES)[number]) => readFileSync(join(dir, f)), pack = JSON.parse(String(read('search.json'))) as Pack, dots = read('pictures.bin'), words = String(read('words.txt')), model = read('words.bin'), wide = pack.shape?.space
  if (!SIZES.every((k) => Number.isInteger(pack.shape?.[k])) || !Array.isArray(pack.items) || !numbers(pack.rows) || !numbers(pack.usual) || !Number.isFinite(pack.scale) || !Array.isArray(pack.times)) throw old("search.json isn't in the form this knows")
  if (pack.usual.length !== pack.items.length || pack.times.length !== pack.rows.length || dots.length !== pack.rows.length * wide || pack.rows.some((r) => !(r in pack.items))) throw old("the files don't match each other")
  if (!/^[a-z0-9]+(?:\n[a-z0-9]+)*$/.test(words)) throw old('words.txt has something in it besides plain words')
  // A line that starts with 0 is a piece that carries on a word, so that 0 isn't part of any number.
  if (words.split('\n').some((w) => /\d{5}/.test(w.replace(/^0/, '')))) throw old('words.txt has a long number in it')
  if (pack.items.some((id) => !known.has(id))) throw old('they have a picture the library no longer has')
  const has = new Set(pack.items), missing = shown.filter((id) => !has.has(id)).length
  if (missing) throw old(`${missing} shown pictures or films aren't in them`)

  // In the order of the list that goes up. The library packs them by where they're kept, which would say what was taken next to what.
  const from = new Map(pack.items.map((id, i) => [id, i])), to = new Map(shown.map((id, i) => [from.get(id)!, i])), items = shown.map(as), usual = shown.map((id) => pack.usual[from.get(id)!]), rows: number[] = [], times: (number | null)[] = [], kept: Buffer[] = []
  const wanted = pack.rows.flatMap((r, n) => (to.has(r) ? [{ r, n, at: to.get(r)! }] : [])).sort((a, b) => a.at - b.at || (pack.times[a.n] ?? 0) - (pack.times[b.n] ?? 0))
  wanted.forEach(({ r, n, at }) => {
    const t = pack.times[n]
    const film = films.get(pack.items[r]), long = film ? film.to - film.from : 0
    // A second counts from the start of its own scene, which is where the file online starts too. They're rounded to a tenth.
    if (t !== null && (typeof t !== 'number' || !film || t < 0 || t > long + 0.1)) throw old("a film's moment isn't inside the film")
    rows.push(at)
    times.push(t)
    kept.push(dots.subarray(n * wide, (n + 1) * wide))
  })
  // Only what's named here goes, so nothing new in the file goes up by itself.
  const parts = Object.fromEntries(Object.entries(pack.shape.parts).map(([k, p]) => { if (!/^(?:\d\.)?[a-z]+\d?(?:\.[a-z]+){0,2}$/.test(k) || !numbers([p.at, p.n]) || ![undefined, 4, 8].includes(p.bits) || Object.keys(p).some((x) => !['at', 'n', 'bits'].includes(x))) throw old("search.json isn't in the form this knows"); return [k, { at: p.at, n: p.n, ...(p.bits && { bits: p.bits }) }] }))
  const shape = { ...Object.fromEntries(SIZES.map((k) => [k, pack.shape[k]])), parts }
  return [['lib/search/search.json', Buffer.from(JSON.stringify({ shape, scale: pack.scale, items, rows, times, usual }))], ['lib/search/pictures.bin', Buffer.concat(kept)], ['lib/search/words.bin', model], ['lib/search/words.txt', Buffer.from(words)]]
}
