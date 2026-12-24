// Search over titles, descriptions, places, dates, notes and what people said on tape.
import type { Catalog } from '../core/types.ts'
import { dayToDate, yearOf } from '../core/time.ts'
import { tellsAge } from './groups.ts'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s?\b/g, '').match(/[a-z0-9]+/g) ?? []
/** Beaches, beach and beachy all meet at one stem. Crude on purpose. */
export const stem = (w: string) => (w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(sses|shes|ches|xes)$/, (m) => m.slice(0, -2)).replace(/([^s])s$/, '$1').replace(/(ing|ed)$/, '') : w.length > 3 ? w.replace(/([^s])s$/, '$1') : w)

type Words = Map<string, Set<number>>
export interface Index { text: Words; said: Words; years: Map<number, Set<number>> }

export function buildIndex(cat: Catalog): Index {
  const text: Words = new Map(), said: Words = new Map()
  const add = (s: string | undefined, i: number, text_ = text) => { for (const w of words(s ?? '')) { const k = stem(w); let set = text_.get(k); if (!set) text_.set(k, (set = new Set())); set.add(i) } }
  const years = new Map<number, Set<number>>()
  const names = new Map<string, string[]>()
  for (const p of cat.people) if (p.name) for (const f of p.faces) names.set(f.item, [...(names.get(f.item) ?? []), p.name])
  const lanes = new Map<string, string[]>()
  for (const l of [...(cat.traditions ?? []), ...(cat.places ?? [])]) for (const id of l.items) lanes.set(id, [...(lanes.get(id) ?? []), l.label])
  cat.moments.forEach((m) => {
    for (let i = m.from; i < m.to; i++) {
      const it = cat.items[i]
      // A moment's title finds its best picture, not all forty, which may show something else.
      if (!it.name || it.id === m.hero) add(m.title, i)
      add(m.place, i)
      add(it.name, i)
      add(it.cap, i)
      add(it.story, i)
      if (it.loved) add('favorites', i)
      if (it.k === 's') add(it.quiet ? 'films' : 'tapes videos', i)
      add(it.said, i, said)
      it.tags?.forEach((t) => add(t, i))
      it.notes?.forEach((t) => add(t, i))
      names.get(it.id)?.forEach((t) => add(t, i))
      lanes.get(it.id)?.forEach((t) => add(t, i))
      for (let y = yearOf(it.t); y <= yearOf(it.t2); y++) { let s = years.get(y); if (!s) years.set(y, (s = new Set())); s.add(i) }
      if (it.d.length > 4 && it.t2 - it.t < 130) for (let d = dayToDate(it.t), end = dayToDate(it.t2); d <= end; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) add(MONTHS[d.getUTCMonth()], i)
    }
  })
  return { text, said, years }
}

/** Why a picture came up, when its title doesn't already say so. */
export function why(it: Catalog['items'][number], q: string, title = it.name): string {
  const want = words(q).filter((w) => !SKIP.has(w)).map(stem)
  const has = (s: string | undefined) => !!s && want.some((w) => words(s).some((x) => stem(x).startsWith(w)))
  if (!want.length || has(title)) return ''
  if (has(it.story)) return 'In the story you told'
  const said = has(it.said) ? around(it.said!, has) : ''
  const lines = [it.notes?.find((n) => has(n) && !tellsAge(n)), said && `“${said}”`, has(it.cap) && around(it.cap!, has)]
  return lines.find((l): l is string => !!l && !tellsAge(l)) ?? ''
}
/** A few words, starting just before the one that matched, so it's still there when the line is cut short. */
function around(text: string, has: (s: string) => boolean): string {
  const list = text.trim().split(/\s+/)
  const at = list.findIndex(has)
  const from = at < 3 ? 0 : at - 1, to = Math.min(list.length, from + 8)
  return `${from ? '…' : ''}${list.slice(from, to).join(' ')}${to < list.length ? '…' : ''}`
}

const SKIP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'and', 'with', 'to', 'from', 'my', 'our'])

/** Every word has to match somewhere. The last one can be half typed. Without `spoken`, only what a picture shows counts,
 *  not what someone says in it: "snow" is said on plenty of green lawns. */
export function find(ix: Index, q: string, spoken = true): Set<number> {
  const list = words(q).filter((w) => !SKIP.has(w))
  let out: Set<number> | null = null
  const decade = /^(?:19|20)?(\d)0s$/
  list.forEach((w, n) => {
    let hits = new Set<number>()
    const d = decade.exec(w)
    const y = /^(19|20)\d\d$/.exec(w)
    if (d) {
      const start = Number(d[1]) * 10 + (Number(d[1]) < 3 ? 2000 : 1900)
      for (let k = start; k < start + 10; k++) ix.years.get(k)?.forEach((i) => hits.add(i))
    } else if (y) hits = new Set(ix.years.get(Number(w)) ?? [])
    else {
      for (const map of spoken ? [ix.text, ix.said] : [ix.text]) {
        map.get(stem(w))?.forEach((i) => hits.add(i))
        if (w.length > 1 && n === list.length - 1) for (const [t, at] of map) if (t.startsWith(w)) at.forEach((i) => hits.add(i))
      }
    }
    out = out ? new Set([...out].filter((i) => hits.has(i))) : hits
  })
  return out ?? new Set()
}
