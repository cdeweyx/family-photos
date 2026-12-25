// What the hosted site gets to know. It starts from nothing and copies in only what the page uses, for only what the page shows, so something new in the catalog stays home until it's added here.
import type { Catalog, Item, Moment, Person } from '../../web/src/core/types.ts'
import { ageless, showable, tellsAge as tells, unfit } from '../../web/src/river/groups.ts'
import { applyEdits, spanOf } from '../../shared/apply.ts'
import { cleanEdit, type Edit } from '../../shared/edits.ts'

export type Line = [start: number, end: number, text: string]
/** A scene to cut from a tape. */
export interface Cut { item: string; tape: string; from: number; to: number; combed: boolean }
export interface Trimmed { cat: Catalog; lines: Map<string, Line[]>; cuts: Cut[]; hidden: string[]; notes: string[] }

const ITEM = ['id', 'k', 'w', 'h', 'd', 't', 't2', 'conf', 'q', 'c', 'r', 'rot', 'face', 'fx', 'fy', 'ns', 'star', 'pl', 'dmg', 'quiet', 'db', 'mono', 'trim', 'flip', 'fs', 'loved', 'v'] as const
const FEW = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?)', NTH = '(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)', SOON = '(?:only |about |almost |nearly |already |just |now )?'
/** The page's own rule, and the ways of saying it that only matter in a file someone could read through: "53 days old", "I'm three". */
const MORE = new RegExp(`\\b${FEW}(?:[ -]and[ -]a[ -]half)?[ -]?(?:years?|yrs?|months?|weeks?|days?)[ -]?olds?\\b|\\bi(?:['’]?m| am) ${SOON}${FEW}\\b(?! (?:of|or|and|hundred|thousand|minutes?|hours?|miles?|feet))|\\b(?:he|she|who)(?:['’]s| is| was) ${SOON}${FEW}(?: now| today| already| and a half| and three quarters| going on \\w+)?(?=[.,!?]|$)|\\bwas ${SOON}${FEW}(?=[.,!?]|$)|\\b${FEW} (?:going on ${FEW}|years? young)\\b|\\ba (?:year|month|week|day)[ -]old\\b|\\b${FEW} years? (?:older|younger)\\b|\\b(?:girl|boy|kid|man|woman|lady) of ${FEW}\\b|\\b${NTH}[ -]grade(?:rs?)?\\b|\\bgrade ${FEW}\\b|\\b(?:bar|bat|bas) mitzvah|quincea[nñ]era|\\b(?:a|become|becomes|became) teenager\\b|\\bdouble digits\\b|\\b(?:big|the) (?:five|four|three)[ -]oh?\\b|\\bover the hill\\b|\\bclass of (?:19|20|['’])\\d\\d|\\bgraduat\\w+ in (?:19|20)\\d\\d|\\bis (?:almost|nearly|already|now) ${FEW}\\b(?! (?:o['’]?clock|of|feet|miles|hours|minutes))|sweet sixteen|\\bage (?:of )?\\d`, 'i')
/** "Fourth grade graduation" is still a school graduation. */
const GRADE = new RegExp(`\\b${NTH}[ -]grade\\b`, 'gi')
export const tellsAge = (words: string) => tells(words) || MORE.test(words)
const DIGIT = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double)', TENS = '(?:Ten|Eleven|Twelve|[A-Z][a-z]+teen|Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety|One|Two|Three|Four|Five|Six|Seven|Eight|Nine)'
const NUMBERS = [
  // A street address: "12 Elm Street", "Fourteen North Maple Drive", "we live at 12".
  new RegExp(`\\b(?:\\d{1,5}|${TENS}(?:[ -][A-Za-z]+)?),? (?:(?:North|South|East|West|[NSEW]\\.?) )?(?:[A-Z][\\w'’.]+ ){1,3}(?:[Ss]t(?:reet)?|[Aa]ve(?:nue)?|[Rr](?:oa)?d|[Dd]r(?:ive)?|[Ll](?:ane|n)|[Cc](?:our)?t|[Bb](?:oulevard|lvd)|[Ww]ay|[Cc]ircle|[Pp]lace|[Tt]errace|[Pp]arkway|[Pp]ike)\\b`),
  new RegExp(`\\b(?:address is|lives? (?:at|on)) (?:number )?(?:\\d|${TENS}\\b)|\\bp\\.? ?o\\.? box\\b|\\b(?:apartment|apt\\.?|suite|unit) (?:number )?#?\\d|\\b[A-Z]{2},? \\d{5}\\b`, 'i'),
  // Phone, card, account and social security numbers, in figures or said one digit at a time.
  /(?:\(\d{3}\)|\b\d{3})[-. ]*\d{3}[-. ]+\d{4}\b|\b\d{3}[-. ]\d{4}\b|\b\d{2,4}-\d{2}-\d{2,4}\b|(?<![$\d,.])(?!(?:19|20)\d\d[ -](?:19|20)\d\d(?!\d))\d(?:[ -]?\d){5,}/,
  new RegExp(`(?:\\b(?:${DIGIT}|\\d)\\b[ ,.-]*){7,}`, 'i'),
  /[\w.+-]+@[\w-]+\.\w+|\bat \w+ dot (?:com|net|org|edu)\b/i,
  /\b(?:social security|(?:account|card|pin|routing|policy|phone|telephone) number|password|passcode|(?:alarm|security) code)\b.{0,40}\d/i,
]
/** An address, a phone number, an email address, or a number from a card or an account. Someone may have read one out on a tape. */
export const reaches = (words: string) => NUMBERS.some((r) => r.test(words))
const PARTY = /\b(birthday|bday|cake|candles)\b/i, SUNG = /\b(birthday|bday|candles)\b/i
/** Words that put a picture on or near someone's birthday without saying so. Everything taken around then loses its day too. */
const TURNED = new RegExp(`\\bturn(?:s|ed|ing)? ${FEW}\\b|\\b(?:new|just|was|were) ?-?born\\b|\\b(?:hours?|days?)[ -]old\\b`, 'i')
const said = (it: Item) => [it.name, it.cap, it.story, it.said, ...(it.tags ?? []), ...(it.notes ?? [])].filter((s): s is string => !!s)
/** A picture whose own words tell an age. The words go, and so does the day, since the two together are a birth date. */
const dates = (it: Item) => said(it).some(tellsAge)
const pick = <T extends object>(from: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.filter((k) => from[k] !== undefined && from[k] !== null).map((k) => [k, from[k]])) as Partial<T>
const round = (n: number) => Math.round(n * 1000) / 1000

/** Every line has to be one this code understands. A hidden picture whose line can't be read would go up. */
export function readEdits(file: string): Edit[] {
  return file.split('\n').filter((l) => l.trim()).map((l, n) => {
    let e: Edit | null = null
    try { e = cleanEdit(JSON.parse(l)) } catch { /* said below */ }
    if (!e) throw new Error(`Line ${n + 1} of edits.jsonl can't be read, so it isn't safe to say what's hidden. Nothing was published.`)
    return e
  })
}

export function trim(raw: Catalog, edits: Edit[], spoken: (id: string) => Line[]): Trimmed {
  const cat = applyEdits(raw, edits), byId = new Map(cat.items.map((it) => [it.id, it])), notes: string[] = []
  const hidden = new Set(cat.items.filter((it) => it.hidden).map((it) => it.id))
  const count: Record<string, number> = {}, tally = (what: string) => { count[what] = (count[what] ?? 0) + 1 }
  for (const e of edits) if (e.type === 'hide' && e.hidden && !byId.has(e.item)) throw new Error("A hidden picture isn't in the catalog any more. Look at it before publishing.")

  // ---- Words. Nobody's age, and nobody's date of birth.
  const title = (s?: string) => { const t = ageless(s ?? '').replace(GRADE, (_, at: number) => (at ? 'school' : 'School')).replace(/\s+/g, ' ').trim(); if (tellsAge(t)) { tally('titles that told an age'); return undefined } if (reaches(t)) { tally('titles with an address or a number'); return undefined } return t || undefined }
  const prose = (s?: string) => s?.split(/(?<=[.!?])(\s+)/).reduce<string[]>((out, bit, i, all) => { if (i % 2) return out; if (tellsAge(bit) || unfit(bit)) tally('sentences left out'); else if (reaches(bit)) tally('sentences with an address or a number'); else out.push(bit, all[i + 1] ?? ''); return out }, []).join('').trim() || undefined
  const clean = (list: Line[]) => {
    const bad = list.map((l) => tellsAge(l[2]) || unfit(l[2]))
    // "He's three" and "years old" can be two lines.
    for (let i = 1; i < list.length; i++) if (!bad[i] && !bad[i - 1] && tellsAge(`${list[i - 1][2]} ${list[i][2]}`)) bad[i] = bad[i - 1] = true
    bad.forEach((b) => b && tally('spoken lines left out'))
    list.forEach((l, i) => { if (!bad[i] && (reaches(l[2]) || (i && !bad[i - 1] && reaches(`${list[i - 1][2]} ${l[2]}`)))) { for (const n of reaches(l[2]) ? [i] : [i - 1, i]) { bad[n] = true; tally('spoken lines with an address or a number') } } })
    return list.filter((_, i) => !bad[i])
  }

  // ---- Birthdays keep only their year, as they do on the page.
  const parties = new Set((cat.traditions ?? []).filter((l) => SUNG.test(l.label) || SUNG.test(l.key)).flatMap((l) => l.items)), day = (d: string) => (/^\d{4}-\d\d-\d\d(?:T|$)/.test(d) ? d.slice(0, 10) : '')
  const isParty = (it: Item) => said(it).some((s) => TURNED.test(s)) || PARTY.test(it.name ?? '') || parties.has(it.id) || SUNG.test([it.cap, it.story, it.said, ...(it.tags ?? []), ...(it.notes ?? [])].join(' '))
  const partyMoment = new Set(cat.moments.filter((m) => PARTY.test(m.title ?? '') || tellsAge(m.title ?? '') || TURNED.test(m.title ?? '') || cat.items.slice(m.from, m.to).some(isParty)).map((m) => m.id)), days = new Set<string>()
  // Nor does a picture taken on a birthday we know of, whatever it's of.
  const births = new Set(cat.people.flatMap((p) => [p.born, p.bornGuess]).filter((b): b is string => b?.length === 10).map((b) => b.slice(5)))
  for (const m of cat.moments) if (partyMoment.has(m.id)) for (const it of cat.items.slice(m.from, m.to)) if (day(it.d)) days.add(day(it.d))
  const yearOnly = (d: string) => { const [a, b = a] = d.split('/'), [x, y] = [a.slice(0, 4), b.slice(0, 4)]; return x === y ? x : `${x}/${y}` }

  const items: Item[] = [], moments: Moment[] = [], lines = new Map<string, Line[]>(), cuts: Cut[] = []
  for (const m of cat.moments) {
    const list = cat.items.slice(m.from, m.to).filter(showable), from = items.length
    if (!list.length) continue
    let touched = false
    for (const it of list) {
      const out = { ...pick(it, ITEM), ev: [], src: '' } as Item
      out.name = title(it.name)
      out.cap = prose(it.cap)
      out.story = prose(it.story)
      out.tags = it.tags?.filter((t) => !tellsAge(t) && !reaches(t))
      out.notes = it.notes?.map(prose).filter((n): n is string => !!n)
      if (it.d.length > 4 && (partyMoment.has(m.id) || days.has(day(it.d)) || births.has(day(it.d).slice(5)) || dates(it) || (it.k === 's' && spoken(it.id).some((l) => tellsAge(l[2]))))) { out.d = yearOnly(it.d); [out.t, out.t2] = spanOf(out.d); touched = true; tally('dates cut to the year, for birthdays and ages') }
      if (it.k === 's') {
        // The film is its own file, so its clock starts at nothing. `at` is only for telling two scenes of one minute apart.
        const at = it.a!
        Object.assign(out, { a: 0, b: round(it.b! - at), at: Math.round(at), ...(it.pt !== undefined && { pt: round(it.pt - at) }) })
        cuts.push({ item: it.id, tape: it.v!, from: at, to: it.b!, combed: !!it.comb })
        const heard = clean(spoken(it.id)).map(([a, b, s]): Line => [round(Math.max(0, a - at)), round(b - at), s])
        if (heard.length) { lines.set(it.id, heard); out.said = heard.map((l) => l[2]).join(' ') }
      }
      for (const k of ['tags', 'notes'] as const) if (!out[k]?.length) delete out[k]
      items.push(out)
    }
    const hero = byId.get(m.hero), mine = items.slice(from)
    // A moment's title was written for its best picture. If that one's hidden, the words about it go too.
    const words = hidden.has(m.hero) ? undefined : title(m.title)
    if (hidden.has(m.hero) && m.title) tally('titles written for a hidden picture')
    moments.push({ ...pick(m, ['t', 't2', 'conf']), ...(touched && { t: Math.min(...mine.map((i) => i.t)), t2: Math.max(...mine.map((i) => i.t2)) }), id: `m${moments.length + 1}`, from, to: items.length, hero: hero && showable(hero) ? m.hero : '', ...(words && { title: words }) } as Moment)
  }

  // ---- A scene that runs into a hidden one would show some of it.
  for (const c of cuts) for (const h of hidden) { const it = byId.get(h)!; if (it.k === 's' && it.v === c.tape && it.a! < c.to - 0.05 && it.b! > c.from + 0.05) throw new Error('A film runs into a hidden one. Nothing was published.') }

  const shown = new Set(items.map((it) => it.id)), start = new Map(cuts.map((c) => [c.item, c.from]))
  const people = cat.people.filter((p) => p.name).map((p): Person => {
    const faces = p.faces.filter((f) => shown.has(f.item)).map((f) => ({ ...pick(f, ['id', 'item', 'box', 'eyes', 'q']), ...(f.t !== undefined && start.has(f.item) && { t: round(f.t - start.get(f.item)!) }) }) as Person['faces'][0])
    return { id: p.id, name: p.name, faces, hero: faces.some((f) => f.id === p.hero) ? p.hero : '', ...(p.front && shown.has(p.front) && { front: p.front }) } as Person
  }).filter((p) => p.faces.length)
  // A book whose name can't be said without an age has no name left to go by, so it stays home.
  const lanes = (all?: NonNullable<Catalog['places']>) => all?.flatMap((l) => {
    const label = title(l.label), items = l.items.filter((i) => shown.has(i))
    return label && items.length && !tellsAge(l.key.replace(/[-_]/g, ' ')) ? [{ key: l.key, label, items, ...(l.front && shown.has(l.front) && { front: l.front }) }] : []
  })
  notes.push(`${items.length} shown, ${hidden.size} hidden, ${cat.items.length - items.length - [...hidden].filter((h) => !byId.get(h)!.dup && !byId.get(h)!.bad).length} copies and damaged ones left out`)
  for (const [what, n] of Object.entries(count)) notes.push(`${n} ${what}`)
  return {
    cat: { made: '', micro: cat.micro, items, moments, videos: [], people, gaps: [], traditions: lanes(cat.traditions), places: lanes(cat.places) },
    lines, cuts, hidden: [...hidden], notes,
  }
}

const KEYS = new Set([...ITEM, 'made', 'micro', 'stamp', 'pages', 'cell', 'page', 'items', 'moments', 'videos', 'people', 'gaps', 'traditions', 'places', 'ev', 'src', 'name', 'cap', 'story', 'tags', 'notes', 'said', 'a', 'b', 'at', 'pt', 'z', 'from', 'to', 'hero', 'title', 'faces', 'front', 'item', 'box', 'eyes', 'key', 'label'])
/** A last look at exactly what's about to go up, by someone who didn't write it. It says what's wrong, never what the words were. */
export function audit(made: string, raw: Catalog, hidden: string[]): string[] {
  const wrong = new Set<string>(), names = new Set(raw.people.filter((p) => !p.name).flatMap((p) => [p.label, p.bornGuess, p.bornWhy].filter((s): s is string => !!s && s.length > 3)))
  for (const h of hidden) if (made.includes(h)) wrong.add('a hidden picture is still in it')
  for (const n of names) if (made.includes(JSON.stringify(n))) wrong.add('a guess about a person is in it')
  const walk = (v: unknown, k = ''): void => {
    if (typeof v === 'string') {
      if (k !== 'id' && tellsAge(k === 'key' ? v.replace(/[-_]/g, ' ') : v)) wrong.add(`something in "${k}" tells an age`)
      if (['name', 'cap', 'story', 'tags', 'notes', 'said', 'title', 'label'].includes(k) && reaches(v)) wrong.add(`an address or a number is in "${k}"`)
      if (/\.(jpe?g|mp4|mov|png)\b|\/Users\//i.test(v)) wrong.add(`a file's name is in "${k}"`)
      if (k === 'src' && v) wrong.add("where a picture is kept is in it")
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, k))
    else if (v && typeof v === 'object') for (const [key, x] of Object.entries(v)) { if (!KEYS.has(key)) wrong.add(`"${key}" isn't on the list of what may go up`); if (key === 'ev' && (x as unknown[]).length) wrong.add('evidence is in it'); walk(x, key) }
  }
  const all = JSON.parse(made) as Partial<Catalog>, was = new Map(raw.items.map((it) => [it.id, it]))
  for (const it of all.items ?? []) if (it.d && !/^\d{4}(\/\d{4})?$/.test(it.d) && was.has(it.id) && dates(was.get(it.id)!)) wrong.add('a picture that told an age still has its day')
  walk(all)
  return [...wrong]
}
