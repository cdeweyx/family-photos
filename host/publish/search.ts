// The four files search reads, cut down to what's shown. The packing step leaves hidden pictures out too, but this doesn't take its word for it.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** `items` are the pictures it knows. Each row of numbers belongs to one of them, and for a film it has the second it was looked at. */
interface Pack { shape: { space: number; parts: Record<string, { at: number; n: number; byte?: 1 }>; [k: string]: unknown }; scale: number; items: string[]; rows: number[]; times: (number | null)[]; usual: number[] }
const NAMES = ['search.json', 'pictures.bin', 'words.bin', 'words.txt'] as const, SIZES = ['dim', 'heads', 'layers', 'long', 'letters', 'space'] as const
const old = (why: string) => new Error(`The search files don't fit the library any more: ${why}. Pack them again with \`python -m fp.small pack\`. Nothing was published.`)
const numbers = (list: unknown): list is number[] => Array.isArray(list) && list.every((n) => typeof n === 'number' && Number.isFinite(n))

/** `known` is everything in the library, `shown` is what goes up, and `from` is where each film starts on its tape. No folder means no search files yet, and the page goes by words. */
export function search(library: string, known: Set<string>, shown: string[], from: Map<string, { from: number; to: number }>): [string, Buffer][] {
  const dir = join(library, 'search'), there = NAMES.filter((f) => existsSync(join(dir, f)))
  if (!there.length) return []
  if (there.length < NAMES.length) throw old('some of the four are missing')
  const read = (f: (typeof NAMES)[number]) => readFileSync(join(dir, f)), pack = JSON.parse(String(read('search.json'))) as Pack, dots = read('pictures.bin'), words = String(read('words.txt')), model = read('words.bin'), wide = pack.shape?.space
  if (!SIZES.every((k) => Number.isInteger(pack.shape?.[k])) || !Array.isArray(pack.items) || !numbers(pack.rows) || !numbers(pack.usual) || !Number.isFinite(pack.scale) || !Array.isArray(pack.times)) throw old("search.json isn't in the form this knows")
  if (pack.usual.length !== pack.items.length || pack.times.length !== pack.rows.length || dots.length !== pack.rows.length * wide || pack.rows.some((r) => !(r in pack.items))) throw old("the files don't match each other")
  if (!/^[a-z0-9]+(?:\n[a-z0-9]+)*$/.test(words)) throw old('words.txt has something in it besides plain words')
  if (pack.items.some((id) => !known.has(id))) throw old('they have a picture the library no longer has')
  const has = new Set(pack.items), missing = shown.filter((id) => !has.has(id)).length
  if (missing) throw old(`${missing} shown pictures or films aren't in them`)

  const up = new Set(shown), to = new Map<number, number>(), items: string[] = [], usual: number[] = [], rows: number[] = [], times: (number | null)[] = [], kept: Buffer[] = []
  pack.items.forEach((id, i) => { if (up.has(id)) { to.set(i, items.length); items.push(id); usual.push(pack.usual[i]) } })
  pack.rows.forEach((r, n) => {
    const at = to.get(r), t = pack.times[n]
    if (at === undefined) return
    const film = from.get(pack.items[r])
    // Here a film's seconds count from the start of its tape. Online every scene is its own file.
    if (t !== null && (typeof t !== 'number' || !film || t < film.from - 1 || t > film.to + 1)) throw old("a film's moment isn't inside the film")
    rows.push(at)
    times.push(t === null ? null : Math.round(Math.min(film!.to - film!.from, Math.max(0, t - film!.from)) * 10) / 10)
    kept.push(dots.subarray(n * wide, (n + 1) * wide))
  })
  // Only what's named here goes, so nothing new in the file goes up by itself.
  const parts = Object.fromEntries(Object.entries(pack.shape.parts).map(([k, p]) => { if (!/^(?:\d\.)?[a-z]+\d?(?:\.[a-z]+){0,2}$/.test(k) || !numbers([p.at, p.n])) throw old("search.json isn't in the form this knows"); return [k, { at: p.at, n: p.n, ...(p.byte && { byte: 1 }) }] }))
  const shape = { ...Object.fromEntries(SIZES.map((k) => [k, pack.shape[k]])), parts }
  return [['lib/search/search.json', Buffer.from(JSON.stringify({ shape, scale: pack.scale, items, rows, times, usual }))], ['lib/search/pictures.bin', Buffer.concat(kept)], ['lib/search/words.bin', model], ['lib/search/words.txt', Buffer.from(words)]]
}
