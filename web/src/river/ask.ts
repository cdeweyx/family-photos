// Asking for pictures. Words answer the moment the field opens. What the pictures show joins in once its files are here, about eight megabytes, read once.
import type { Catalog } from '../core/types.ts'
import { worldOf, type World } from '../../../shared/ask.ts'
import { search, type Eyes, type Seen } from '../../../shared/finder.ts'
import { pieces, split } from '../../../shared/small.ts'
import { find, type Index } from './find.ts'
import { showable } from './groups.ts'
import { live } from './store.ts'

/** How long the pictures wait before going by words, once everything's here. Nearly always it's far quicker, so they only move once. */
const PATIENCE = 250

/** What a picture shows comes first. Only when nothing shows it, films where someone says it. */
export function byWords(cat: Catalog, ix: Index, q: string): Set<number> {
  const of = (spoken: boolean) => new Set([...find(ix, q, spoken)].filter((i) => showable(cat.items[i]))), seen = of(false)
  return seen.size ? seen : of(true)
}

/** Reads the files into a worker. Null if they're missing or broken, and it's words from then on. */
const open = (ids: string[]) => new Promise<Eyes | null>((done) => {
  const w = new Worker(new URL('./find.worker.ts', import.meta.url), { type: 'module' }), waiting = new Map<number, (s: Seen | null) => void>()
  let rows: Map<string, number>, long = 0, n = 0
  w.onerror = () => { done(null); for (const f of waiting.values()) f(null); waiting.clear() }
  w.onmessage = ({ data }: MessageEvent<{ words: string | null; long: number } | { n: number; seen: Seen | null }>) => {
    if ('n' in data) { waiting.get(data.n)?.(data.seen); waiting.delete(data.n); return }
    if (data.words === null) return done(null)
    long = data.long
    rows = new Map(data.words.split('\n').map((t, i) => [t, i + 1]))
    done({ knows: (t) => rows.has(t), look: (text) => new Promise((f) => { waiting.set(++n, f); w.postMessage({ n, look: pieces(split(text), rows, long) }) }) })
  }
  w.postMessage({ ids })
})

/** `wake` starts reading, the first time someone goes looking. `ask` gives the pictures for some words, by number, best first. `now` hears them as soon as there are any to show.
 *  Should better ones come after that, they join behind the ones already there, so nothing moves from under a finger. */
export function asker(cat: Catalog, index: () => Index) {
  let eyes: Eyes | null = null, opening: Promise<unknown> | null = null, world: World | null = null, last: { q: string; hits: Promise<Set<number>> } | null = null
  const wake = () => (opening ??= Promise.all([open(cat.items.map((it) => it.id)), fetch('/lib/settings.json').then((r) => r.json()).then((s) => s.family).catch(() => undefined)]).then(([e, family]) => { world = worldOf(cat, family, index()); eyes = e }))
  const look = (q: string) => {
    if (last?.q === q) return last.hits
    const hits = wake().then(() => search(world!, q, eyes)).then((f) => {
      // A film found by what's in it starts there.
      if (last?.q === q) { live.space?.startAt.clear(); for (const [i, t] of f.at) live.space?.startAt.set(cat.items[i].id, cat.items[i].a! + Math.max(0, t - 1.5)) }
      return new Set(f.hits)
    })
    last = { q, hits }
    return hits
  }
  const ask = async (typed: string, now?: (hits: Set<number>) => void): Promise<Set<number>> => {
    const q = typed.trim(), better = look(q), slow = new Promise<null>((r) => setTimeout(() => r(null), eyes ? PATIENCE : 0)), first = await Promise.race([better, slow])
    if (first) { now?.(first); return first }
    const words = byWords(cat, index(), q)
    now?.(words)
    if (now) void better.then((h) => { if ([...h].some((i) => !words.has(i))) now(new Set([...words, ...h])) })
    // Nothing written about it. Whoever pressed Enter would rather wait than be told there's nothing.
    return words.size || now ? words : better
  }
  return { wake, ask }
}
