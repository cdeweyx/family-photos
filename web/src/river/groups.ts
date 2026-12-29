import type { Catalog, Item, Moment } from '../core/types.ts'
import { say, yearOf } from '../core/time.ts'
import type { Group } from './layout.ts'

export const showable = (it: Item) => !it.dup && !it.bad && !it.hidden

const NUM = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)'
const NTH = '(?:\\d{1,3}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth)'
const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december)'
const PARTY = new RegExp(`\\b${NTH}[ -](?=(?:birthday|bday)\\b)`, 'gi')
const COUNTED = new RegExp(`\\b(birthday) (?:number |no\\. ?|#)?${NUM}\\b`, 'gi')
const AGE = new RegExp(`\\b(?:${NTH}[ -](?:birthday|bday)|(?:turn(?:s|ed|ing)?|aged?) ${NUM}\\b|${NUM}[ -](?:years?|months?)[ -]old|born)\\b|birthday.*\\b${MONTH}\\b|\\b${MONTH}\\b.*birthday`, 'i')
const CAKE = new RegExp(`\\b${NUM} candles\\b`, 'gi')
/** Hide ages in titles. "4th birthday party" becomes "birthday party". */
export const ageless = (title: string) => title.replace(PARTY, '').replace(COUNTED, '$1').replace(CAKE, (_, at: number) => (at ? 'candles' : 'Candles'))
/** Words that would give away how old someone is, or when they were born. They still work in a search. */
export const tellsAge = (words: string) => AGE.test(words)
/** Written down by a computer from old tape, a swear is more often a word it got wrong. Neither belongs under a family's film. */
export const unfit = (words: string) => /\b(f+u+c+k\w*|shit\w*|piss\w*|bitch\w*|asshole|crotch\w*|sex\w*|goddamn\w*)\b/i.test(words)
/** Its day would be somebody's birth date. */
export const onlyYear = (title: string) => /\b(birthday|bday|cake|candles)\b/i.test(title)
/** A picture's date in words. One of a birthday says only its year, since the day would be somebody's birth date. */
const UNKNOWN = 'Unknown date'
export const when = (title: string, d: string, conf?: number) => (!d ? UNKNOWN : onlyYear(title) ? d.slice(0, 4) : say(d.split('T')[0], conf))

const placed = new WeakMap<Moment[], Map<string, number>>()
/** The one year each moment is filed under. When a date could be several years, it stays with its neighbors. The date itself still says it's a guess. */
export function filed(ms: Moment[]): Map<string, number> {
  let out = placed.get(ms)
  if (out) return out
  out = new Map()
  let was = -Infinity
  for (const m of ms) {
    if (m.conf === 0 && m.t === 0 && m.t2 === 0) continue
    const a = yearOf(m.t), b = yearOf(m.t2)
    let y = yearOf((m.t + m.t2) / 2)
    if (a !== b && was >= a && was <= b) y = was
    y = Math.min(b, Math.max(y, was))
    out.set(m.id, y)
    was = y
  }
  placed.set(ms, out)
  return out
}
/** Years between two headings, when nothing in the whole archive falls in them. */
export function gapBetween(cat: Catalog, a: number, b: number): Group['gap'] {
  if (b - a < 5) return
  for (const y of filed(cat.moments).values()) if (y > a && y < b) return
  return { label: a + 1 === b - 1 ? String(a + 1) : `${a + 1} to ${b - 1}`, sub: 'No pictures yet', wide: b - a > 5 ? 1 : 0.5 }
}

/** What goes under a picture that stands for its moment. The title was written for the moment's best one, so another keeps the name someone gave it. */
export const captionOf = (it: Item, m: Moment) => ageless((it.id !== m.hero && it.ns && it.name) || (m.title ?? it.name ?? ''))

/** The whole archive, moment by moment. */
export function timeline(cat: Catalog, only?: (it: Item, i: number) => boolean): Group[] {
  const out: Group[] = []
  const years = filed(cat.moments)
  let last = 0
  cat.moments.forEach((m) => {
    const list: number[] = []
    for (let i = m.from; i < m.to; i++) if (showable(cat.items[i]) && (!only || only(cat.items[i], i))) list.push(i)
    if (!list.length) return
    let hero = list.find((i) => cat.items[i].id === m.hero) ?? -1
    if (hero < 0) hero = list.reduce((a, b) => (cat.items[b].q > cat.items[a].q ? b : a))
    const y = years.get(m.id)
    const gap = last && y && y !== last ? gapBetween(cat, last, y) : undefined
    last = y ?? 0
    out.push({ key: m.id, items: list, hero, label: captionOf(cat.items[hero], m), band: y === undefined ? UNKNOWN : String(y), ...(gap && { gap }) })
  })
  return out
}

/** What to call a picture. Someone looked at each moment and gave it a title, which beats what a computer calls one photo in it.
 *  Scenes, and anything named by the family, keep their own. */
export function titleOf(cat: Catalog, it: Item, i: number): string {
  if (it.name && it.ns) return ageless(it.name)
  const m = cat.moments.find((m) => i >= m.from && i < m.to)
  return ageless(m?.title ?? it.name ?? '')
}
