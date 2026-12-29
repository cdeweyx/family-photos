// Search over titles, descriptions, places, dates, notes and what people said on tape.
import type { Catalog, Item } from '../core/types.ts'
import { dayToDate, yearOf } from '../core/time.ts'

export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
export const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s?\b/g, '').match(/[a-z0-9]+/g) ?? []
/** Beaches, beach and beachy all meet at one stem. Crude on purpose. */
export const stem = (w: string) => (w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(sses|shes|ches|xes)$/, (m) => m.slice(0, -2)).replace(/([^s])s$/, '$1').replace(/([bdgmnprt])\1(ing|ed)$/, '$1').replace(/(ing|ed)$/, '') : w.length > 3 ? w.replace(/([^s])s$/, '$1') : w)

/** One day, written every way people write it: "4th of July", "Xmas", "Bday". They all come out the same, in a title and in a search. */
export const same = (s: string) => s.replace(/['’]/g, "'").replace(/\b(?:(?:the\s+)?(?:4|4th|fourth)\s+(?:of\s+)?july|july\s+(?:the\s+)?(?:4th|fourth|4(?!\d))|independence\s+day)\b/gi, 'july4').replace(/\bx-?mas\b/gi, 'christmas').replace(/\bb-?day(s?)\b/gi, 'birthday$1').replace(/\bst\.? (?:patrick|patty|paddy)(?:'?s)?\b/gi, 'saint patrick')

type Words = Map<string, Set<number>>
/** `text` is everything written about a picture. Of that, `title` is what a person wrote or chose, and the rest is a computer's guess. `near` is the title of the moment it's in, when that was written for another picture. */
export interface Index { text: Words; title: Words; near: Words; said: Words; years: Map<number, Set<number>>; /** Words that are somebody's or something's name: they have a capital in the middle of a sentence. */ names: Set<string>; /** And ones that don't. */ plain: Set<string> }

export function buildIndex(cat: Catalog): Index {
  const text: Words = new Map(), title: Words = new Map(), near: Words = new Map(), said: Words = new Map(), capital = new Map<string, number>()
  const add = (s: string | undefined, i: number, ...to: Words[]) => {
    if (!s) return
    const list: string[] = [...words(s)], day = same(s)
    // The day it is goes in beside the words it was written with.
    if (day !== s) list.push(...words(day))
    for (const w of new Set(list)) { const k = stem(w); for (const map of to.length ? to : [text]) { let set = map.get(k); if (!set) map.set(k, (set = new Set())); set.add(i) } }
  }
  const spell = (s?: string) => { for (const w of s?.match(/(?<=[a-z,] )[A-Za-z]{3,}/g) ?? []) { const k = w.toLowerCase(); capital.set(k, (capital.get(k) ?? 0) + (w[0] === k[0] ? -1 : 1)) } }
  const years = new Map<number, Set<number>>()
  const names = new Map<string, string[]>()
  for (const p of cat.people) if (p.name) for (const f of p.faces) names.set(f.item, [...(names.get(f.item) ?? []), p.name])
  const lanes = new Map<string, string[]>()
  for (const l of [...(cat.traditions ?? []), ...(cat.places ?? [])]) for (const id of l.items) lanes.set(id, [...(lanes.get(id) ?? []), l.label])
  cat.moments.forEach((m) => {
    for (let i = m.from; i < m.to; i++) {
      const it = cat.items[i]
      // A moment's title was written for its best picture. The others are from the same moment, so it finds them too, after that one.
      add(m.title, i, ...(!it.name || it.id === m.hero ? [text, title] : [near]))
      add(m.place, i)
      add(it.name, i, ...(it.ns ? [text, title] : [text]))
      // What the computer saw in a picture too poor for a cover is only a guess: a lamp in the fog was a ship on the moon.
      add(it.cap, i, it.star === -1 ? said : text)
      add(it.story, i, text, title)
      for (const s of [m.title, it.name, it.cap, it.story, it.said]) spell(s)
      if (it.loved) add('favorites', i)
      if (it.k === 's') add(it.quiet ? 'films' : 'tapes videos', i)
      add(it.said, i, said)
      it.tags?.forEach((t) => add(t, i))
      it.notes?.forEach((t) => add(t, i, text, title))
      names.get(it.id)?.forEach((t) => add(t, i))
      lanes.get(it.id)?.forEach((t) => add(t, i))
      if (!it.d) { add('unknown date', i); continue }
      for (let y = yearOf(it.t); y <= yearOf(it.t2); y++) { let s = years.get(y); if (!s) years.set(y, (s = new Set())); s.add(i) }
      if (it.d.length > 4 && it.t2 - it.t < 130) for (let d = dayToDate(it.t), end = dayToDate(it.t2); d <= end; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) add(MONTHS[d.getUTCMonth()], i)
    }
  })
  return { text, title, near, said, years, names: new Set([...capital].flatMap(([w, n]) => (n > 0 ? [w] : []))), plain: new Set([...capital].flatMap(([w, n]) => (n < 0 ? [w] : []))) }
}

/** Whether its own words say so: a cake on the porch isn't a beach, though it was a day there. */
export const says = (it: Item, q: string) => { const own = `${it.name ?? ''} ${it.cap ?? ''}`, has = new Set(words(`${own} ${same(own)}`).map(stem)); return words(same(q)).every((w) => SKIP.has(w) || has.has(stem(w))) }

export const SKIP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'and', 'with', 'to', 'from', 'my', 'our'])

/** Every word has to match somewhere. The last one can be half typed, until it's a word of its own: "car" isn't a card. Without `spoken`, only what a picture shows counts,
 *  not what someone says in it: "snow" is said on plenty of green lawns. */
export function find(ix: Index, q: string, spoken = true): Set<number> {
  const list = words(q).filter((w) => !SKIP.has(w))
  let out: Set<number> | null = null
  const decade = /^(18|19|20)?(\d)0s$/
  list.forEach((w, n) => {
    let hits = new Set<number>()
    const d = decade.exec(w)
    const y = /^(18|19|20)\d\d$/.exec(w)
    if (d) {
      const start = Number(d[2]) * 10 + (d[1] ? Number(d[1]) * 100 : Number(d[2]) < 3 ? 2000 : 1900)
      for (let k = start; k < start + 10; k++) ix.years.get(k)?.forEach((i) => hits.add(i))
    } else if (y) hits = new Set(ix.years.get(Number(w)) ?? [])
    else {
      for (const map of spoken ? [ix.text, ix.said] : [ix.text]) {
        map.get(stem(w))?.forEach((i) => hits.add(i))
        if (w.length > 1 && n === list.length - 1 && !(w.length > 2 && map.get(stem(w))?.size)) for (const [t, at] of map) if (t.startsWith(w)) at.forEach((i) => hits.add(i))
      }
    }
    out = out ? new Set([...out].filter((i) => hits.has(i))) : hits
  })
  return out ?? new Set()
}
