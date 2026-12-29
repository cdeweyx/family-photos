// What the hosted site gets to know. It starts from nothing and copies in only what the page uses, for only what the page shows, so something new in the catalog stays home until it's added here.
import type { Catalog, Item, Moment, Person } from '../../web/src/core/types.ts'
import { ageless, filed, showable, tellsAge as tells, unfit } from '../../web/src/river/groups.ts'
import { applyEdits, spanOf } from '../../shared/apply.ts'
import { cleanEdit, type Edit } from '../../shared/edits.ts'
import { createHash } from 'node:crypto'

export type Line = [start: number, end: number, text: string]
/** A scene to cut from a tape. */
export interface Cut { item: string; tape: string; from: number; to: number; combed: boolean }
export interface Trimmed { cat: Catalog; lines: Map<string, Line[]>; cuts: Cut[]; hidden: string[]; /** Birthdays, which search doesn't get to compare with anything. */ apart: Set<string>; notes: string[] }

const ITEM = ['id', 'k', 'w', 'h', 'd', 't', 't2', 'conf', 'q', 'c', 'r', 'rot', 'face', 'fx', 'fy', 'ns', 'star', 'pl', 'dmg', 'quiet', 'db', 'mono', 'trim', 'flip', 'fs', 'loved', 'v'] as const
const FEW = '(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?)', NTH = '(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|(?:thir|four|fif|six|seven|eigh|nine)teenth|(?:twen|thir)tieth|(?:twenty|thirty)[ -](?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth))', SOON = '(?:only |about |almost |nearly |already |just |now )?'
/** The page's own rule, and the ways of saying it that only matter in a file someone could read through: "53 days old", "I'm three". */
const MORE = new RegExp(`\\b${FEW}(?:[ -]and[ -]a[ -]half)?[ -]?(?:years?|yrs?|months?|weeks?|days?)[ -]?olds?\\b|\\bi(?:['’]?m| am) ${SOON}${FEW}\\b(?! (?:of|or|and|hundred|thousand|minutes?|hours?|miles?|feet))|\\b(?:he|she|who)(?:['’]s| is| was) ${SOON}${FEW}(?: now| today| already| and a half| and three quarters| going on \\w+)?(?=[.,!?]|$)|\\bwas ${SOON}${FEW}(?=[.,!?]|$)|\\b${FEW} (?:going on ${FEW}|years? young)\\b|\\ba (?:year|month|week|day)[ -]old\\b|\\b${FEW} years? (?:older|younger)\\b|\\b(?:girl|boy|kid|man|woman|lady) of ${FEW}\\b|\\b${NTH}[ -]grade(?:rs?)?\\b|\\bgrade ${FEW}\\b|\\b(?:bar|bat|bas) mitzvah|quincea[nñ]era|\\b(?:a|become|becomes|became) teenager\\b|\\bdouble digits\\b|\\b(?:big|the) (?:five|four|three)[ -]oh?\\b|\\bover the hill\\b|\\bclass of (?:19|20|['’])\\d\\d|\\bgraduat\\w+ in (?:19|20)\\d\\d|\\bis (?:almost|nearly|already|now) ${FEW}\\b(?! (?:o['’]?clock|of|feet|miles|hours|minutes))|sweet sixteen|\\bage (?:of )?(?:\\d|${FEW}\\b)|\\b(?:birthday|b-?day) (?:number |no\\.? ?|#) ?${FEW}\\b|\\b(?:will|['’]ll|gonna|going to|about to|to) (?:be|turn) ${SOON}${FEW}\\b(?! (?:o['’]?clock|of|or|and|feet|foot|miles|hours?|minutes?|days?|weeks?|months?|hundred|thousand|more|times))|\\b${FEW} candles?\\b|\\b(?!one\\b)${FEW} today\\b`, 'i')
/** A baby on the way is a birthday to come: "three months to go", from a day we know, is a birth date. */
const COMING = new RegExp(`\\bpregnan\\w+|\\bexpecting (?:a|her|their|our|my|his|another|you|twins|in)\\b|\\b(?:(?:she|we|they)(?:['’]s|['’]re| is| are| was| were)|i['’]?m|when i was) expecting\\b|\\bdue (?:date|in (?:about )?(?:${FEW}|a|january|february|march|april|may|june|july|august|september|october|november|december)\\b)|\\b(?:baby|babies|she|he|you|i)(?:['’]s|['’]re| is| was| are| were)? (?:not )?due\\b|\\b(?:months?|weeks?) (?:along|to go|left|away|from now|(?:un)?til (?:the |our |your |my )?(?:baby|due|birth))\\b|\\b(?:ultrasound|sonogram|trimester|unborn|baby shower|baby bump|maternity)\\b|\\b(?:baby|he|she|it|you|kick\\w*|brother|sister) .{0,24}\\b(?:in|inside) (?:my|her|your|mom(?:my)?['’]?s|the) (?:tummy|belly|stomach|womb)\\b|\\bfuture (?:baby|child|son|daughter|kid|brother|sister|grand\\w+|mom|dad)\\b|\\b(?:baby|brother|sister) (?:is |['’]s )?(?:coming|on the way|to be)\\b|\\b(?:before|(?:un)?til|when) (?:you|he|she|the baby|\\w+)(?:['’]s|['’]re| is| are| was| were|) (?:born|here|comes|arrives)\\b`, 'i')
/** "Fourth grade graduation" is still a school graduation. */
const GRADE = new RegExp(`\\b(?:${NTH}[ -]grade|kindergarten|pre-?school|pre-?k)\\b`, 'gi'), PUPIL = /\b(?:kindergart(?:n|en)er|pre-?schooler)(s?)\b/gi, SMALL = /\b(?:toddler|preteen|pre-teen|tween|teenager)(s?)\b/gi
/** A grade is an age, give or take a year. So "Kindergarten graduation" is a school graduation too. */
const plain = (s: string) => s.replace(GRADE, (w) => (/^[A-Z]/.test(w) ? 'School' : 'school')).replace(PUPIL, (w, many: string) => (/^[A-Z]/.test(w) ? 'Student' : 'student') + many).replace(SMALL, (w, many: string) => (/^[A-Z]/.test(w) ? 'Child' : 'child') + (many && 'ren'))
export const tellsAge = (words: string) => tells(words) || MORE.test(words) || COMING.test(words) || SOMEDAY.test(words)
/** "Mom and future Otis": a name that isn't anyone's yet. */
const SOMEDAY = /\b[Ff]uture [A-Z][a-z]+/
/** Writing inside a picture, like a sign on a stage, that says how old someone in it is. */
const SIGN = new RegExp(`${GRADE.source}|\\b${FEW}[ -]years?[ -]old\\b`, 'i')
/** A question whose answer is an age or a birthday, however it's given. */
const ASKS = /\bhow (?:old|many (?:years|candles))\b|\bwh?at age\b|\bwhen(?:['’]s| is| was| were) (?:\S+ ){0,3}(?:birthday|b-?day|born)\b|\bwhat day (?:\S+ ){0,4}born\b/i, OLDER = /\b(?:birthday|b-?day|candles?|years? old)\b/i
/** Any number at all. "One" is mostly a word for a thing, so it only counts when it stands nearly alone. */
const COUNT = new RegExp(`\\d|\\b(?!one\\b)${FEW}\\b|\\b(?!first\\b|second\\b)${NTH}\\b|^\\W*(?:[\\w'’]+\\W+){0,2}one\\W*$|(?:\\b(?:is|am|are|was|be|turn\\w*)|['’](?:s|m|re)) one\\b(?! of)`, 'i')
/** What tells the time of year: with "Birthday" over the picture, that's most of a birth date. */
const SEASON = /\b(?:january|february|april|june|july|august|september|october|november|december|christmas\w*|xmas|easters?|thanksgiving\w*|hallow[e'’]*en\w*|valentine\w*|hanukkah|kwanzaa|summer\w*|winter\w*|autumn|springtime)\b|\b(?:March|May)\b(?= \d|,| the\b|$)|\b(?:in|of|last|this|next|early|late) (?:March|May|spring|fall|the spring|the fall)\b|\bnew year|\b(?:fourth|4th) of july|\b(?:memorial|labor|mother['’]?s|father['’]?s|independence|patrick['’]?s|groundhog|veterans|columbus|presidents['’]?) day\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b(?:snow\w*|sled\w*|ski(?:s|ing|ed)?|ice[ -]?skat\w*|mittens?|pools?|poolside|swim\w*|beach\w*|sprinklers?|water ?(?:slide|park)s?|sunburn\w*|pumpkins?|jack-o['’]?-?lanterns?|trick(?:s|ed|ing)?[ -]+(?:or|and|['’]?n['’]?)[ -]+treat\w*|turkeys?|cranberr\w*|santa\w*|reindeer|egg hunts?|fireworks|back to school|foliage)\b/i
/** Said out loud, a grade is nearly an age. */
const SCHOOL = /\b(?:kindergart\w*|pre-?school\w*|(?:what|which) grade|in (?:the )?\w+ grade)\b/i
/** Which lines of a scene tell an age or a birthday, read as one conversation: the answer to "How old are you?" can come several lines later, as a number and nothing else.
 *  Once a birthday or an age comes up anywhere, no line with a number or a time of year in it stays. */
export function telling(lines: Line[], party = false): boolean[] {
  const bad = lines.map((l) => tellsAge(l[2]) || ASKS.test(l[2]))
  // One sentence can be spread over two or three lines.
  for (const n of [2, 3]) for (let i = 0; i + n <= lines.length; i++) { const some = bad.slice(i, i + n); if (some.includes(true)) continue; const whole = lines.slice(i, i + n).map((l) => l[2]).join(' '); if (tellsAge(whole) || ASKS.test(whole)) bad.fill(true, i, i + n) }
  if (party || bad.includes(true) || lines.some((l) => OLDER.test(l[2]))) lines.forEach((l, i) => { if (COUNT.test(l[2]) || SEASON.test(l[2])) bad[i] = true })
  return bad
}
const DIGIT = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double)', TENS = '(?:Ten|Eleven|Twelve|[A-Z][a-z]+teen|Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety|One|Two|Three|Four|Five|Six|Seven|Eight|Nine)'
/** The number on an airplane's tail, which leads to its owner's name and address. Only the number goes. */
const TAIL = /,? ?\bN[1-9](?:\d{2,4}[A-Z]{0,2}|\d?[A-Z]{1,2})\b/g
const NUMBERS = [
  new RegExp(TAIL.source),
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
const KIN = '(?:Grand(?:ma|pa|mother|father)|Nana|Papa|Aunt|Uncle|Cousin)', escaped = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]")
const anyOf = (names: readonly string[]) => `(?:${[...names].sort((a, b) => b.length - a.length).map(escaped).join('|')})(?![\\p{L}])`
/** Takes the names of people outside the family out of a title or a sentence and leaves what still reads well: "Otis Fenn's birthday" is "Birthday", and "Dinner with Otis Fenn" is "Dinner".
 *  When there's no way to say it without the name, nothing is left. */
export function without(names: readonly string[], s: string): string | undefined {
  if (!names.length) return s
  const n = anyOf(names), has = new RegExp(`(?<![\\p{L}])${n}`, 'iu')
  if (!has.test(s)) return s
  const t = s.replace(new RegExp(`(?<![\\p{L}])(${KIN}) ${n}`, 'giu'), '$1')
    .replace(new RegExp(`^(?:the )?${n}['’]s? +(?=\\p{L})`, 'iu'), '')
    .replace(new RegExp(`,? (?:with|and|at|from|for|to|by) (?:the )?${n}(?:['’]s?)?(?=[.!?)]*$)`, 'iu'), '')
    .replace(new RegExp(`(?<![\\p{L}])(?:the )?${n}['’]s? +(?=\\p{L})`, 'giu'), 'a ').trim()
  return !t || has.test(t) ? undefined : t.replace(/^./u, (c) => c.toUpperCase())
}
/** Things to say another way online (`swaps`: a school's name becomes "school"), and what can't be in anything that goes up (`never`). Both are matched letter for letter, since a blue heron isn't Blue Heron Elementary. */
export interface Wording { swaps: readonly (readonly [string, string])[]; never: readonly string[] }
const exactly = (s: string) => `(?<![\\p{L}])${escaped(s).replace(/\s+/g, '\\s+')}(?![\\p{L}])`
export const reword = (swaps: Wording['swaps'], s: string) => swaps.reduce((t, [from, to]) => t.replace(new RegExp(exactly(from), 'gu'), () => to), s)
const BODY = '(?:knee|ankle|arm|leg|wrist|elbow|shoulder|hip|back|neck|head|foot|toe|finger|hand|nose|eye|ear|tooth|throat|stomach|tummy|belly|heart|lungs?|chest)', WHO = "(?:my|your|his|her|their|our|the|\\w+['’]s)"
/** Someone's health or medical care: an operation, a hospital stay, an illness, a real injury. */
const CARE = new RegExp(`\\b(?:surg(?:ery|eries|eons?|ical)|an operation|operat(?:ed|ing) on|operating room|hospitali[sz]\\w*|(?:in|into|at|to|from|out of) (?:the |an? )?(?:hospital|emergency(?: room)?|e\\.?r\\.?|clinic|rehab|nursing home|doctor(?:['’]s)?|dentist(?:['’]s)?|orthodontist(?:['’]s)?)|ambulance|diagnos\\w+|cancer|tumou?rs?|chemo\\w*|radiation|biops\\w+|disease|illness|sick(?!le)\\w*|fevers?|flu|chicken ?pox|strep|pneumonia|bronchitis|infections?|infected|allerg\\w+|asthma\\w*|inhaler|diabet\\w+|insulin|seizures?|concussion|heart (?:attack|condition|problems?|trouble)|a stroke|blood (?:pressure|test|sugar)|pacemaker|cholesterol|medicines?|medications?|antibiotics?|prescriptions?|painkillers?|stitches|crutches|wheelchair|x-?rays?|an mri|physical therapy|therapist|(?:in|on) a cast|miscarr\\w+|dementia|alzheimer\\w*|adhd|autis\\w+|vomit\\w*|thr(?:ew|ow(?:ing|s)?) up|injur\\w+|bleeding|hurting|boo-?boos?|(?:good|poor|bad|failing|${WHO}) health|healthy people|passed out|passed away|${WHO} ${BODY}s? (?:is |are |was |were |got |still )?(?:hurts?|broken|sprained|swollen|sore)|(?:hurt|broke|sprained|twisted|fractured|tore) ${WHO} (?:\\w+ )?${BODY}s?|${BODY}s?[,.]? (?:it|they|that)(?:['’]s|['’]re| is| are| was| were) (?:hurt|broken|sprained|swollen)|broken (?:${BODY}|bones?|collar ?bone))\\b`, 'i')
/** Said right around that, these are about it too. */
const HEALING = new RegExp(`\\b(?:better now|feel(?:ing)? better|get well|cried|recover\\w*|heal(?:ed|ing)|(?:those|the|my|your|her|his) doctors?|${WHO} ${BODY})\\b`, 'i')
export const ails = (words: string) => CARE.test(words)
/** Which lines of a scene are about someone's health, read as one conversation. */
export function ailing(lines: Line[]): boolean[] {
  const at = lines.map((l) => ails(l[2]))
  lines.forEach((l, i) => { if (i && !at[i - 1] && !at[i] && ails(`${lines[i - 1][2]} ${l[2]}`)) at[i - 1] = at[i] = true })
  return at.map((b, i) => b || (HEALING.test(lines[i][2]) && at.slice(Math.max(0, i - 4), i + 5).includes(true)))
}
const PARTY = /\b(birthday|bday|cake|candles)\b/i, SUNG = /\b(birthday|bday|candles)\b/i
/** Words that put a picture on or near someone's birthday without saying so. Everything taken around then loses its day too. */
const TURNED = new RegExp(`\\bturn(?:s|ed|ing)? ${FEW}\\b|\\b(?:new|just|was|were) ?-?born\\b|\\b(?:hours?|days?)[ -]old\\b`, 'i')
const said = (it: Item) => [it.name, it.cap, it.story, it.said, ...(it.tags ?? []), ...(it.notes ?? [])].filter((s): s is string => !!s)
/** A picture whose own words tell an age. The words go, and so does the day, since the two together are a birth date. */
const dates = (it: Item) => said(it).some(tellsAge)
const pick = <T extends object>(from: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.filter((k) => from[k] !== undefined && from[k] !== null).map((k) => [k, from[k]])) as Partial<T>
/** A date that's only a year, or a stretch of them. */
const YEAR = /^\d{4}(?:\/\d{4})?$/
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

/** `spoken` is what's said in a scene, `written` the writing a picture has in it, `open` the films the family approved for sharing with their date stamps, `others` the names of people outside the family, `unsaid` the few names that go from the spoken words too, and `swaps` what's said another way. */
export function trim(raw: Catalog, edits: Edit[], spoken: (id: string) => Line[], written: (id: string) => string = () => '', open: ReadonlySet<string> = new Set(), others: readonly string[] = [], unsaid: readonly string[] = [], swaps: Wording['swaps'] = []): Trimmed {
  const say = <T extends string | undefined>(s: T) => (s === undefined ? s : reword(swaps, s)) as T, all = applyEdits(raw, edits), lane = <T extends { label: string }>(l: T) => ({ ...l, label: say(l.label) }), heard = spoken
  const cat: Catalog = !swaps.length ? all : { ...all, items: all.items.map((i) => ({ ...i, ...(i.name && { name: say(i.name) }), ...(i.cap && { cap: say(i.cap) }), ...(i.story && { story: say(i.story) }), ...(i.said && { said: say(i.said) }), ...(i.tags && { tags: i.tags.map(say) }), ...(i.notes && { notes: i.notes.map(say) }) })), moments: all.moments.map((m) => ({ ...m, ...(m.title && { title: say(m.title) }) })), ...(all.traditions && { traditions: all.traditions.map(lane) }), ...(all.places && { places: all.places.map(lane) }) }
  spoken = (id) => heard(id).map(([a, b, s]) => [a, b, say(s)])
  const byId = new Map(cat.items.map((it) => [it.id, it])), notes: string[] = []
  const hidden = new Set(cat.items.filter((it) => it.hidden).map((it) => it.id))
  const count: Record<string, number> = {}, tally = (what: string) => { count[what] = (count[what] ?? 0) + 1 }
  for (const e of edits) if (e.type === 'hide' && e.hidden && !byId.has(e.item)) throw new Error("A hidden picture isn't in the catalog any more. Look at it before publishing.")

  // ---- Words. Nobody's age, and nobody's date of birth.
  const nameless = (s: string) => { const t = without([...others, ...unsaid], s); if (t !== s) tally('titles, captions and notes with a name from outside the family taken out'); return t ?? '' }
  const title = (s?: string, cut = false) => { const t = plain(ageless(nameless(s ?? ''))).replace(TAIL, '').replace(/\s+/g, ' ').trim(); if (tellsAge(t)) { tally('titles that told an age'); return undefined } if (reaches(t)) { tally('titles with an address or a number'); return undefined } if (ails(t)) { tally("titles and sentences about someone's health"); return undefined } if (cut && SEASON.test(t)) { tally('titles that told the time of year where a date was cut'); return undefined } return t || undefined }
  const prose = (s?: string, cut = false) => (s && plain(s))?.replace(TAIL, '').split(/(?<=[.!?])(\s+)/).reduce<string[]>((out, bit, i, all) => { if (i % 2) return out; if (tellsAge(bit) || unfit(bit)) tally('sentences left out'); else if (cut && SEASON.test(bit)) tally('sentences that told the time of year where a date was cut'); else if (reaches(bit)) tally('sentences with an address or a number'); else if (ails(bit)) tally("titles and sentences about someone's health"); else { const t = nameless(bit); if (t) out.push(t, all[i + 1] ?? '') } return out }, []).join('').trim() || undefined
  const clean = (list: Line[], party: boolean) => {
    const bad = telling(list, party).map((b, i) => b || unfit(list[i][2]) || SCHOOL.test(list[i][2]))
    bad.forEach((b) => b && tally('spoken lines left out'))
    ailing(list).forEach((b, i) => { if (b && !bad[i]) { bad[i] = true; tally("spoken lines about someone's health") } })
    list.forEach((l, i) => { if (!bad[i] && (reaches(l[2]) || (i && !bad[i - 1] && reaches(`${list[i - 1][2]} ${l[2]}`)))) { for (const n of reaches(l[2]) ? [i] : [i - 1, i]) { bad[n] = true; tally('spoken lines with an address or a number') } } })
    return list.filter((_, i) => !bad[i]).flatMap((l): Line[] => { const t = without(unsaid, l[2]); if (t === l[2]) return [l]; tally('spoken lines with a name taken out'); return t ? [[l[0], l[1], t]] : [] })
  }

  // ---- Birthdays keep only their year, as they do on the page.
  const parties = new Set((cat.traditions ?? []).filter((l) => SUNG.test(l.label) || SUNG.test(l.key)).flatMap((l) => l.items)), day = (d: string) => (/^\d{4}-\d\d-\d\d(?:T|$)/.test(d) ? d.slice(0, 10) : '')
  const atOne = (it: Item) => said(it).some((s) => TURNED.test(s)) || PARTY.test(it.name ?? '') || parties.has(it.id) || SUNG.test([it.cap, it.story, it.said, ...(it.tags ?? []), ...(it.notes ?? [])].join(' '))
  const partyMoment = new Set(cat.moments.filter((m) => PARTY.test(m.title ?? '') || tellsAge(plain(m.title ?? '')) || TURNED.test(m.title ?? '') || cat.items.slice(m.from, m.to).some(atOne)).map((m) => m.id)), days = new Set<string>()
  // Nor does a picture taken on a birthday we know of, whatever it's of.
  const births = new Set(cat.people.flatMap((p) => [p.born, p.bornGuess]).filter((b): b is string => b?.length === 10).map((b) => b.slice(5)))
  for (const m of cat.moments) if (partyMoment.has(m.id)) for (const it of cat.items.slice(m.from, m.to)) if (day(it.d)) days.add(day(it.d))
  // One year, the one its album has. "2003/2004" would say it was around New Year. A date that was never more than a stretch of years stays as it is.
  const albums = filed(cat.moments), yearOnly = (d: string, m: Moment) => { if (YEAR.test(d)) return d; const [a, b = a] = d.split('/').map((x) => Number(x.slice(0, 4))); return String(Math.min(b, Math.max(a, albums.get(m.id)!))) }

  // One picture without its day beside others with theirs says the day anyway, so a moment keeps every date or none.
  const told = (it: Item) => dates(it) || (it.k === 's' && telling(spoken(it.id)).includes(true)), on = (it: Item) => days.has(day(it.d)) || births.has(day(it.d).slice(5)), of = (m: Moment) => cat.items.slice(m.from, m.to).filter(showable)
  const party = new Set(cat.moments.filter((m) => partyMoment.has(m.id) || of(m).some(on)).map((m) => m.id)), blind = new Set(cat.moments.filter((m) => party.has(m.id) || of(m).some(told)).map((m) => m.id))
  // Any word can say when a birthday was: a hayride, a vacation, "see you next year". So one keeps no words at all, only whose it is.
  const whose = (s?: string) => /(?:[\p{L}]+['’]s )?\b(?:birthday|bday)\b/iu.exec(plain(ageless(nameless(s ?? ''))))?.[0].replace(/^./, (c) => c.toUpperCase())

  // A camcorder can burn the date into the picture itself. With the day left out everywhere else, that scene has to stay home.
  const why = new Map(raw.items.map((it) => [it.id, it.ev])), stamped = (it: Item) => !!why.get(it.id)?.some((e) => /burned into the picture/i.test(e))

  let back = 0
  const parts: { list: Item[]; m: Omit<Moment, 'id' | 'from' | 'to'>; party: boolean }[] = [], lines = new Map<string, Line[]>(), cuts: Cut[] = []
  for (const m of cat.moments) {
    const isCut = blind.has(m.id), split = party.has(m.id), whole = split && [m.title ?? ''].some((s) => PARTY.test(s) || tellsAge(plain(s)) || TURNED.test(s)), all = of(m), kept = all.filter((it) => {
      const reason = isCut && stamped(it) && !open.has(it.id) ? 'films held back, since the date is burned into the picture' : !split && SIGN.test(written(it.id)) ? 'pictures held back, since a sign in them tells an age' : ''
      if (reason) { tally(reason); back++ }
      return !reason
    })
    // A moment can be a whole summer of one tape. Then a birthday in it would sit among the pools and ball games it happened between, so only what's from one known day stays together.
    // The scenes right before and after are most likely the same party, whether or not anyone in them says so.
    const at = kept.flatMap((it, i) => (atOne(it) || on(it) ? [i] : []))
    const units = new Map<string, Item[]>()
    // One that shows its date is a moment of its own, so it doesn't lend that date to anything.
    for (const it of kept) { const k = isCut && open.has(it.id) ? it.id : split ? day(it.d) || it.id : ''; units.set(k, [...(units.get(k) ?? []), it]) }
    for (const list of units.values()) {
    // A film that may show its date is treated as a birthday whatever it's of: talk of treats and ghosts says the day as well as "Halloween" does.
    const isParty = (isCut && open.has(list[0].id)) || split && (whole || list.some((it) => { const i = kept.indexOf(it); return at.some((n) => Math.abs(n - i) <= (it.k === 's' && kept[n].v === it.v ? 2 : 0)) }))
    // Taken on somebody's birthday, with nothing in it that says so. Left bare beside a year of dated pictures it would only make people wonder why, and one like it from the day before would say when. So it stays home.
    if (isParty && !whole && !open.has(list[0].id) && day(list[0].d) && !list.some((it) => (it.k === 's' ? atOne(it) : parties.has(it.id) || said(it).some((w) => /birthday|bday/i.test(w))))) { back += list.length; for (const _ of list) tally("pictures held back, since they're from a birthday and don't show one"); continue }
    const mine: Item[] = [], tapes = new Map<string, { v: string; from: number }>()
    let touched = false
    for (const it of list) {
      // Static on a tape is as good as a date when other scenes with the same static have one, and it's there to see however little is said about it.
      if (isParty && it.dmg && !open.has(it.id)) { back++; tally('damaged birthday films held back, since the damage says which tape they are from'); continue }
      const out = { ...pick(it, ITEM), ev: [], src: '' } as Item
      if (isParty) { out.name = whose(it.name); tally('birthday pictures and films with no words but whose it is') } else {
        out.name = title(it.name, isCut)
        out.cap = prose(it.cap, isCut)
        out.story = prose(it.story, isCut)
        out.tags = it.tags?.map((t) => nameless(plain(t))).filter((t) => t && !tellsAge(t) && !reaches(t) && !ails(t) && !(isCut && SEASON.test(t)))
        out.notes = it.notes?.map((n) => prose(n, isCut)).filter((n): n is string => !!n)
      }
      if (it.d.length > 4 && isCut) { out.d = yearOnly(it.d, m); [out.t, out.t2] = spanOf(out.d); touched = true; tally('dates cut to the year, for birthdays and ages') }
      // How sure the library was of a day says something about the day. One tape's loudness is its own, and so is a stretch of static: a dated scene with the same is from the same tape.
      // A damaged one still isn't one to stop at or put on a cover, which is all the page needs to know.
      if (isCut) { out.conf = 2 as Item['conf']; delete out.db; delete out.mono; if (out.dmg) { delete out.dmg; out.star = -1 } }
      if (it.k === 's') {
        // The film is its own file, so its clock starts at nothing. Which tape it's from and how far along stays home: the scenes on either side would say when it was.
        // `v` and `at` are only for telling two scenes of one minute apart, so they count from the first scene of the moment.
        const at = it.a!, tape = tapes.get(it.v!) ?? { v: `m${tapes.size + 1}`, from: at }
        tapes.set(it.v!, tape)
        Object.assign(out, { v: tape.v, a: 0, b: round(it.b! - at), at: Math.round(at - tape.from), ...(it.pt !== undefined && { pt: round(it.pt - at) }) })
        cuts.push({ item: it.id, tape: it.v!, from: at, to: it.b!, combed: !!it.comb })
        const heard = (isParty ? [] : clean(spoken(it.id), isCut)).map(([a, b, s]): Line => [round(Math.max(0, a - at)), round(b - at), s])
        if (heard.length) { lines.set(it.id, heard); out.said = heard.map((l) => l[2]).join(' ') }
      }
      for (const k of ['tags', 'notes'] as const) if (!out[k]?.length) delete out[k]
      mine.push(out)
    }
    if (!mine.length) continue
    // A moment's title was written for its best picture. If that one's hidden, the words about it go too.
    const words = hidden.has(m.hero) || (units.size > 1 && !mine.some((i) => i.id === m.hero)) ? undefined : isParty ? whose(m.title) : title(m.title, isCut)
    if (hidden.has(m.hero) && m.title) tally('titles written for a hidden picture')
    parts.push({ list: mine, party: isParty, m: { ...pick(m, ['t', 't2', 'conf']), ...(isCut && { conf: 2 }), ...(touched && { t: Math.min(...mine.map((i) => i.t)), t2: Math.max(...mine.map((i) => i.t2)) }), hero: mine.some((i) => i.id === m.hero) ? m.hero : '', ...(words && { title: words }) } as Omit<Moment, 'id' | 'from' | 'to'> })
    }
  }

  // ---- Order. The library keeps a year-only picture in the middle of its year. A cut one goes there too, and among those the order is a shuffle that always comes out the same,
  // so where it sits says the year and nothing else.
  const mid = (p: { m: { t: number; t2: number } }) => (p.m.t + p.m.t2) / 2, vague = (p: (typeof parts)[0]) => p.list.every((i) => YEAR.test(i.d)), key = (p: (typeof parts)[0]) => createHash('sha256').update(`order ${p.list.map((i) => i.id).sort()[0]}`).digest('hex')
  const order = parts.filter((p) => !vague(p)), loose = parts.filter(vague).sort((a, b) => mid(a) - mid(b) || (key(a) < key(b) ? -1 : 1))
  for (const p of loose.reverse()) { const at = order.findIndex((o) => vague(o) ? mid(o) >= mid(p) : mid(o) > mid(p)); order.splice(at < 0 ? order.length : at, 0, p) }
  const items: Item[] = [], moments: Moment[] = [], atParty = new Set<string>()
  for (const p of order) { const from = items.length; items.push(...p.list); if (p.party) for (const i of p.list) atParty.add(i.id); moments.push({ ...p.m, id: `m${moments.length + 1}`, from, to: items.length } as Moment) }
  const place = new Map(items.map((it, i) => [it.id, i]))

  // ---- A scene that runs into a hidden one would show some of it.
  for (const c of cuts) for (const h of hidden) { const it = byId.get(h)!; if (it.k === 's' && it.v === c.tape && it.a! < c.to - 0.05 && it.b! > c.from + 0.05) throw new Error('A film runs into a hidden one. Nothing was published.') }

  const shown = new Set(items.map((it) => it.id)), start = new Map(cuts.map((c) => [c.item, c.from]))
  const people = cat.people.filter((p) => p.name).map((p): Person => {
    // The library names a face after its picture, and after its second on a tape. Here they're only numbered, in the order of the list.
    const mine = p.faces.filter((f) => shown.has(f.item)).sort((a, b) => place.get(a.item)! - place.get(b.item)! || a.box[0] - b.box[0] || (a.t ?? 0) - (b.t ?? 0)), num = new Map(mine.map((f, i) => [f.id, `f${i + 1}`]))
    const faces = mine.map((f) => ({ ...pick(f, ['item', 'box', 'eyes', 'q']), id: num.get(f.id)!, ...(f.t !== undefined && start.has(f.item) && { t: round(f.t - start.get(f.item)!) }) }) as Person['faces'][0])
    return { id: p.id, name: p.name, faces, hero: num.get(p.hero) ?? '', ...(p.front && shown.has(p.front) && { front: p.front }) } as Person
  }).filter((p) => p.faces.length)
  // A book whose name can't be said without an age has no name left to go by, so it stays home.
  // A book of one trip, one house or one holiday would say when a birthday was, so it's only in the book of birthdays.
  const lanes = (all?: NonNullable<Catalog['places']>) => all?.flatMap((l) => {
    const label = title(l.label), own = SUNG.test(l.label) || SUNG.test(l.key)
    const items = l.items.filter((i) => shown.has(i) && (own || !atParty.has(i))).sort((a, b) => place.get(a)! - place.get(b)!)
    return label && items.length && !tellsAge(l.key.replace(/[-_]/g, ' ')) ? [{ key: l.key, label, items, ...(l.front && items.includes(l.front) && { front: l.front }) }] : []
  })
  notes.push(`${items.length} shown, ${hidden.size} hidden, ${cat.items.length - items.length - back - [...hidden].filter((h) => !byId.get(h)!.dup && !byId.get(h)!.bad).length} copies and damaged ones left out`)
  for (const [what, n] of Object.entries(count)) notes.push(`${n} ${what}`)
  return {
    cat: { made: '', micro: cat.micro, items, moments, videos: [], people, gaps: [], traditions: lanes(cat.traditions), places: lanes(cat.places) },
    lines, cuts, hidden: [...hidden], apart: atParty, notes,
  }
}

const KEYS = new Set([...ITEM, 'made', 'micro', 'stamp', 'pages', 'cell', 'page', 'items', 'moments', 'videos', 'people', 'gaps', 'traditions', 'places', 'ev', 'src', 'name', 'cap', 'story', 'tags', 'notes', 'said', 'a', 'b', 'at', 'pt', 'z', 'from', 'to', 'hero', 'title', 'faces', 'front', 'item', 'box', 'eyes', 'key', 'label'])
/** A last look at exactly what's about to go up, by someone who didn't write it. It says what's wrong, never what the words were. */
export function audit(made: string, raw: Catalog, hidden: string[], others: readonly string[] = [], unsaid: readonly string[] = [], banned: readonly string[] = []): string[] {
  const ban = banned.length ? new RegExp(banned.map(exactly).join('|'), 'u') : null
  const never = unsaid.length ? new RegExp(`(?<![\\p{L}])${anyOf(unsaid)}`, 'iu') : null
  const outside = others.length ? new RegExp(`(?<![\\p{L}])${anyOf(others)}`, 'iu') : null
  const wrong = new Set<string>(), names = new Set(raw.people.filter((p) => !p.name).flatMap((p) => [p.label, p.bornGuess, p.bornWhy].filter((s): s is string => !!s && s.length > 3)))
  for (const h of hidden) if (made.includes(h)) wrong.add('a hidden picture is still in it')
  for (const n of names) if (made.includes(JSON.stringify(n))) wrong.add('a guess about a person is in it')
  const walk = (v: unknown, k = ''): void => {
    if (typeof v === 'string') {
      if (k !== 'id' && tellsAge(k === 'key' ? v.replace(/[-_]/g, ' ') : v)) wrong.add(`something in "${k}" tells an age`)
      if (['name', 'cap', 'story', 'tags', 'notes', 'said', 'title', 'label'].includes(k) && reaches(v)) wrong.add(`an address or a number is in "${k}"`)
      if (['name', 'cap', 'story', 'tags', 'notes', 'title', 'label'].includes(k) ? ails(v) : k === 'said' && ails(v)) wrong.add(`someone's health is in "${k}"`)
      if (k !== 'id' && never?.test(v)) wrong.add(`a name that shouldn't be said anywhere is in "${k}"`)
      if (k !== 'id' && ban?.test(v)) wrong.add(`something that's never to go up is in "${k}"`)
      if (outside && ['name', 'cap', 'story', 'tags', 'notes', 'title', 'label'].includes(k) && outside.test(v)) wrong.add(`the name of someone outside the family is in "${k}"`)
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
