// What someone means by what they typed: who, when and where are looked up, and what's left is looked for in the pictures.
// Plain functions with nothing to install, so they run anywhere JavaScript does.
import type { Catalog, Item } from '../web/src/core/types.ts'
import { dayToDate, yearOf } from '../web/src/core/time.ts'
import { showable } from '../web/src/river/groups.ts'
import { MONTHS, SKIP, buildIndex, find, stem, words, type Index } from '../web/src/river/find.ts'

/** Which pictures look like some words: a likeness for each picture, by item number. Null when that part isn't there. */
export type Look = (text: string) => Promise<Float32Array | null>
type Set_ = Set<number>
interface Name { words: string[]; items: Set_; /** Where it's only written, with no face matched: these come after. */ written?: Set_; kind: 'who' | 'where'; /** The year they were born, only for telling when they were small. It never leaves here. */ born?: number }
export interface World {
  cat: Catalog
  ix: Index
  shown: number[]
  names: Name[]
  /** Occasions by their stem, with the pictures in each. */
  lanes: Map<string, Set_>
  /** Every word the archive uses, with how many pictures use it. */
  known: Map<string, number>
}
export interface Meant {
  /** Has to be true of a picture: who's in it, when and where it is, and whether it's a film. */
  must: ((i: number) => boolean)[]
  /** The surest pictures of each person or place named, which come first. */
  sure: Set_[]
  /** What to look for in the picture, in plain words. */
  what: string
  /** The same, as words that count. */
  rest: string[]
  /** Someone's own relative, and nobody has said who that is: only words can answer. */
  own: boolean
  /** What was typed, with misspellings put right. */
  text: string
}

const TIMES: Record<string, [number, number]> = { spring: [3, 5], summer: [6, 8], fall: [9, 11], autumn: [9, 11], winter: [12, 2] }
const DECADES: Record<string, number> = { sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 }
/** Never a misspelling of something else. */
const PLAIN = new Set('that this these those when where what which while with went were have having been they them their there then than some into onto over under near about after before again back down come came goes gone going took take taken made make does doing done time times year years pictures photos show find from your ours hers been being very just only also each other every everyone someone anyone thing things little young small'.split(' '))
/** Words people put around what they're looking for. */
const TALK = /^(?:(?:show me|find|remember|look for)\s+)?(?:all |some )?(?:the |our |my |those |that |a |any )?(?:(?:pictures?|photos?|pics?|images?|shots?|time|times|day|one|ones|part)\s+(?:of|with|from|where|when|that|we|i|they)?\s*)?(?:(?:where|when)\s+)?(?:(?:we|they|i|you|he|she|everyone|the kids)\s+)?(?:(?:all )?(?:went|go|got|took|were|was|had|did|saw)\s+)?/
/** Words for when someone was small, and how many years that lasts. */
const SMALL = /\b(?:as|when|was|were|he|she|they|a|an|\s)*\b(little|young|small|baby|toddler|kid|child|boy|girl)(?: (?:kid|child|boy|girl))?\b/
/** What people call their own relatives. */
const CALLED = /^(?:mom|mommy|mama|mum|mummy|dad|daddy|papa|pop|grandmas?|grandpas?|granny|gran|grandad|granddad|nana|nanna|uncle|uncles|aunt|aunts|auntie|cousins?)$/
/** Words that say how someone's related, and can also describe a stranger. */
const RELATED = /^(?:mother|father|sister|brother|son|daughter|parent|wife|husband|sibling|niece|nephew|(?:grand|step)(?:mother|father|parent|son|daughter|child|children|kid|sister|brother))s?$/
const ANYONE = /^(?:bab(?:y|ies)|child|children|kids?|boys?|girls?|m[ae]n|wom[ae]n|toddlers?|couple|people|person|friends?|dogs?|cats?)$/
/** Is this about someone's own grandma? Only the family knows who that is, and a guess from looks would be a stranger. "A mother and her baby" is anyone. */
function theirs(said: string[], left: (k: number) => boolean) {
  const own = said.flatMap((t, k) => (left(k) && (CALLED.test(t) || RELATED.test(t)) ? [k] : [])), before = (k: number) => said[k - 1] ?? ''
  if (!own.length) return false
  if (own.some((k) => /^(?:my|our)$/.test(before(k)))) return true
  // Two people, and at least one of them could be anybody.
  const anyone = said.filter((t) => ANYONE.test(t) || RELATED.test(t)).length, pair = anyone > 0 && anyone + said.filter((t) => CALLED.test(t)).length > 1 && said.some((t) => /^(?:and|with|holding|her|his)$/.test(t))
  return !pair && !own.every((k) => /^(?:an?|two|three)$/.test(before(k)))
}
const FILMS = /\b(?:home (?:movies?|videos?)|movies?|videos?|films?|tapes?|footage|clips?)\b/

/** The pictures whose own words have all of these. */
const written = (ix: Index, of: string[]) => { const [a, ...more] = of.map((v) => ix.text.get(stem(v)) ?? new Set<number>()); return [...(a ?? [])].filter((i) => more.every((s) => s.has(i))) }

/** `family` says who the family's own words mean, like "dad", once the family has said so: a word and the ids of the people it could be. */
export function worldOf(cat: Catalog, family: Record<string, string[]> = {}, ix: Index = buildIndex(cat)): World {
  const at = new Map(cat.items.map((it, i) => [it.id, i])), names: Name[] = [], lanes = new Map<string, Set_>()
  const seen = (ids: Iterable<string>) => { const out = new Set<number>(); for (const id of ids) { const i = at.get(id); if (i !== undefined && showable(cat.items[i])) out.add(i) } return out }
  for (const p of cat.people) if (p.name) names.push({ words: words(p.name), items: seen(p.faces.map((f) => f.item)), kind: 'who', born: Number(p.born?.slice(0, 4)) || undefined })
  for (const [word, ids] of Object.entries(family)) {
    const of = cat.people.filter((p) => p.name && ids.some((id) => id === p.id || p.also?.includes(id)))
    if (of.length) names.push({ words: words(word), items: seen(of.flatMap((p) => p.faces.map((f) => f.item))), kind: 'who', born: of.length === 1 ? Number(of[0].born?.slice(0, 4)) || undefined : undefined })
  }
  // "Pelican Road, Fogland National Park, Farland" answers to each of its parts, and a park to its own name.
  const where = new Map<string, Set_>()
  const place = (label: string, items: Iterable<number>) => {
    for (const part of label.replace(/\(likely\)/g, '').split(',')) for (const name of [part, part.replace(/ (National Park|City)\s*$/, '')]) {
      const k = words(name).join(' ')
      if (!k) continue
      const s = where.get(k) ?? where.set(k, new Set()).get(k)!
      for (const i of items) s.add(i)
    }
  }
  for (const l of cat.places ?? []) place(l.label, seen(l.items))
  for (const m of cat.moments) if (m.place) place(m.place, Array.from({ length: m.to - m.from }, (_, k) => m.from + k).filter((i) => showable(cat.items[i])))
  for (const [k, items] of where) names.push({ words: k.split(' '), items, kind: 'where' })
  for (const l of cat.traditions ?? []) for (const w of words(l.label)) if (!SKIP.has(w)) lanes.set(stem(w), seen(l.items))
  const known = new Map<string, number>()
  // A name counts wherever it's written, a title or a note on a picture, not only where a face was matched.
  for (const n of names) n.written = new Set(written(ix, n.words).filter((i) => showable(cat.items[i]) && !n.items.has(i)))
  for (const [w, s] of ix.text) known.set(w, s.size)
  return { cat, ix, shown: cat.items.flatMap((it, i) => (showable(it) ? [i] : [])), names, lanes, known }
}

/** How many letters are wrong, counting two that swapped places as one. Stops counting past `most`. */
export function apart(a: string, b: string, most = 2): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1)
    }
    two = one; one = row
  }
  return one[b.length]
}
/** Slips allowed in a word this long. */
const slips = (n: number) => (n < 4 ? 0 : n < 8 ? 1 : 2)

/** "Snow man" is a snowman, when the archive has a word for it. */
const joined = (w: World, toks: string[]) => toks.reduce<string[]>((out, t) => { const a = out.at(-1), one = a + t; if (a && one.length > 5 && ![a, t].some((x) => SKIP.has(x) || PLAIN.has(x)) && w.known.has(stem(one))) out[out.length - 1] = one; else out.push(t); return out }, [])

/** Reads a search. `real` says whether something is a word at all, so a real one the archive never uses isn't "corrected" into one it does. */
export function understand(w: World, typed: string, real: (word: string) => boolean = () => false): Meant {
  const toks = joined(w, words(typed)), used = toks.map(() => false), who = toks.map(() => false), must: Meant['must'] = [], sure: Set_[] = [], items = w.cat.items
  let born: number | undefined
  const take = (a: number, n: number) => { for (let k = a; k < a + n; k++) used[k] = true }
  const free = (a: number, n: number) => used.slice(a, a + n).every((u) => !u)
  const near = (word: string, want: string) => word === want || (word.length > 3 && !PLAIN.has(word) && word[0] === want[0] && !real(word) && apart(word, want, slips(want.length)) <= slips(want.length))
  // Whole names first: people, then places, the longest that fits. One slip in a long name is still that name.
  for (let n = Math.min(6, toks.length); n > 0; n--) for (let a = 0; a + n <= toks.length; a++) {
    if (!free(a, n)) continue
    const span = toks.slice(a, a + n), text = span.join(' ')
    const exact = w.names.filter((x) => x.words.length === n && x.words.every((v, k) => v === span[k]))
    const found = exact.length ? exact : w.names.filter((x) => x.words.length === n && text.length > 7 && n > 1 && x.words.every((v, k) => v[0] === span[k][0]) && apart(text, x.words.join(' '), 1) <= 1)
    if (!found.length) continue
    // Someone's name beats a town's.
    const kind = found.some((x) => x.kind === 'who') ? 'who' : 'where', of = found.filter((x) => x.kind === kind), own = new Set(of.flatMap((x) => [...x.items])), all = new Set([...own, ...of.flatMap((x) => [...x.written ?? []])])
    must.push((i) => all.has(i)); sure.push(own)
    if (kind === 'who') born = found.length === 1 ? found[0].born : undefined
    take(a, n); if (kind === 'who') who[a] = true
  }
  // One word of someone's name, or the start of it.
  toks.forEach((t, a) => {
    if (used[a] || SKIP.has(t)) return
    const people = w.names.filter((x) => x.kind === 'who' && x.words.length > 1), half = a === toks.length - 1 && t.length > 2 && !real(t) && !w.known.has(stem(t))
    const by = (ok: (v: string) => boolean) => people.filter((x) => x.words.some(ok))
    let hit = by((v) => v === t)
    if (!hit.length && half) hit = by((v) => v.startsWith(t))
    if (!hit.length && t.length > 4 && !w.known.has(stem(t))) hit = by((v) => near(t, v))
    if (!hit.length && t.length > 4 && !w.known.has(stem(t))) hit = w.names.filter((x) => x.kind === 'where' && x.words.length === 1 && near(t, x.words[0]))
    if (!hit.length) return
    const own = new Set(hit.flatMap((x) => [...x.items])), all = new Set([...own, ...hit.flatMap((x) => [...x.written ?? []]), ...written(w.ix, [t])])
    must.push((i) => all.has(i)); sure.push(own)
    if (hit[0].kind === 'who' && hit.length === 1) born = hit[0].born
    used[a] = true; who[a] = hit[0].kind === 'who'
  })
  // "Aunt Ann" is Ann.
  toks.forEach((t, a) => { if (!used[a] && (CALLED.test(t) || RELATED.test(t)) && who[a + 1]) used[a] = true })
  const own = theirs(toks, (k) => !used[k])
  // When.
  const years: [number, number][] = [], months: [number, number][] = []
  toks.forEach((t, a) => {
    if (used[a]) return
    const y = /^(?:19|20)\d\d$/.exec(t), d = /^(?:19|20)?(\d)0s$/.exec(t)
    if (y) years.push([+t, +t])
    else if (d) { const s = +d[1] * 10 + (+d[1] < 3 ? 2000 : 1900); years.push([s, s + 9]) }
    else if (DECADES[t]) years.push([DECADES[t], DECADES[t] + 9])
    else return
    used[a] = true
  })
  toks.forEach((t, a) => {
    if (used[a]) return
    const m = MONTHS.indexOf(t), dated = years.length > 0 || toks.length === 1
    if (m >= 0 && (dated || t !== 'may')) { months.push([m + 1, m + 1]); used[a] = true }
    else if (TIMES[t] && (/^(?:19|20)\d\d$/.test(toks[a + 1] ?? '') || /^(?:19|20)\d\d$/.test(toks[a + 2] ?? '') || /^(?:19|20)\d\d$/.test(toks[a - 1] ?? '') || toks.length === 1)) { months.push(TIMES[t]); used[a] = true }
  })
  if (years.length) must.push((i) => years.some(([a, b]) => yearOf(items[i].t) <= b && yearOf(items[i].t2) >= a))
  if (months.length) must.push((i) => { const it = items[i]; return it.t2 - it.t < 130 && months.some(([a, b]) => { for (let d = it.t; ; d += 14) { const m = dayToDate(Math.min(d, it.t2)).getUTCMonth() + 1; if (a <= b ? m >= a && m <= b : m >= a || m <= b) return true; if (d >= it.t2) return false } }) })
  // What's left is something to look for. A misspelled word becomes the likeliest one the archive uses.
  let left = toks.filter((_, k) => !used[k]).map((t) => {
    if (t.length < 4 || SKIP.has(t) || PLAIN.has(t) || real(t) || w.known.has(stem(t)) || [...w.known.keys()].some((k) => t.length > 2 && k.startsWith(t))) return t
    let best = t, score = 0
    for (const [k, n] of w.known) if (k[0] === t[0] || k[0] === t[1]) { const far = Math.min(apart(t, k), apart(stem(t), k)); if (far <= slips(t.length)) { const s = n / 40 ** far; if (s > score) { score = s; best = k } } }
    return best
  }).join(' ')
  // "Dad as a kid", "when Sam was little", "baby Ann": pictures from those years.
  const small = born && /\b(?:as a|was|were) |^(?:little|young|baby)$/.test(left + ' ') || (born && /^(?:little|young|baby)$/.test(left)) ? SMALL.exec(left) : null
  if (small) { const until = born! + (/baby|toddler/.test(small[1]) ? 3 : 13); must.push((i) => yearOf((items[i].t + items[i].t2) / 2) <= until); left = left.replace(small[0], ' ') }
  if (FILMS.test(left)) { const rest = left.replace(FILMS, ' '); if (words(rest).some((t) => !SKIP.has(t))) { left = rest; must.push((i) => items[i].k === 's') } }
  left = left.replace(/\s+/g, ' ').trim()
  left = left.replace(TALK, '').replace(/^(?:the |a |an |at |in |on |by |with |of |and |from )+/, '').replace(/(?: (?:the|a|an|at|in|on|by|with|of|and|from|his|her|their))+$/, '').trim()
  const rest = words(left).filter((t) => !SKIP.has(t))
  return { must, sure, own, what: rest.length ? left : '', rest, text: toks.join(' ') }
}

/** How sure to be before a picture counts. Set on the searches the family's test was tuned on, never by eye. */
export const TUNED = { there: 0.096, show: 0.081, words: 0.05, lane: 0.045, lift: 0.03, near: 0.74 }
type Tuned = typeof TUNED

/** The pictures for a search, best first. With no `look` (that part is missing or still waking up) it goes by words alone. */
export async function answer(w: World, typed: string, look: Look | null, real?: (word: string) => boolean, k: Tuned = TUNED): Promise<number[]> {
  const m = understand(w, typed, real), pool = m.must.length ? w.shown.filter((i) => m.must.every((f) => f(i))) : w.shown
  if (!m.rest.length) { const n = (i: number) => m.sure.reduce((a, s) => a + Number(s.has(i)), 0); return m.must.length ? pool.sort((a, b) => n(b) - n(a) || a - b) : [] }
  // Pictures whose own words say it, with a half-typed last word allowed to become what it could.
  const last = m.rest.length - 1, unfinished = !w.known.has(stem(m.rest[last])) && !real?.(m.rest[last])
  const says = m.rest.map((t, n) => { const s = new Set(w.ix.text.get(stem(t))); if (n === last && unfinished && t.length > 1) for (const [v, of] of w.ix.text) if (v.startsWith(t)) of.forEach((i) => s.add(i)); return s })
  const lanes = m.rest.map((t) => w.lanes.get(stem(t))), about = lanes.every((l) => l) ? lanes as Set_[] : null
  const like = m.own || (unfinished && says[last].size) ? null : await look?.(m.what)
  const out: { i: number; s: number }[] = []
  let top = 0, backed = false
  if (like) for (const i of pool) { top = Math.max(top, like[i]); backed ||= like[i] >= k.words && says.every((s) => s.has(i)) }
  // Everything looks a little like anything. Unless one picture is a clear match, or its words agree, it isn't here.
  const here = backed || top >= k.there
  for (const i of pool) {
    const said = says.every((s) => s.has(i)), lane = !!about?.every((l) => l.has(i)), s = like ? like[i] : -1
    if (!like || s < -0.5) { if (said || lane) out.push({ i, s: k.show }); continue }
    // An occasion was put together with care. A computer's caption is only a hint, so the picture has to back it up.
    if ((here && s >= Math.max(k.show, top * k.near)) || (said && s >= k.words) || lane) out.push({ i, s: s + (said ? k.lift : 0) + (lane ? k.lane : 0) })
  }
  if (out.length) return out.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.i)
  // Nothing shows it. Films where someone says it.
  const films = find(w.ix, m.rest.join(' '), true)
  return pool.filter((i) => films.has(i))
}
