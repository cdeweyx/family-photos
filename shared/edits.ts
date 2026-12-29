// The family's changes. Each is one line in library/edits.jsonl, newest last, so nothing is ever overwritten.
export type Edit =
  | { type: 'name'; group: string; name: string | null; at?: string }
  | { type: 'born'; group: string; born: string | null; at?: string }
  | { type: 'merge'; group: string; into: string | null; at?: string }
  | { type: 'apart'; group: string; other: string; apart: boolean; at?: string }
  | { type: 'face'; face: string; group: string | null; at?: string }
  | { type: 'date'; item: string; date: string | null; at?: string }
  | { type: 'title'; item: string; title: string | null; at?: string }
  | { type: 'story'; item: string; story: string | null; at?: string }
  | { type: 'voice'; item: string; voice: string; secs: number; keep: boolean; at?: string }
  | { type: 'hide'; item: string; hidden: boolean; at?: string }
  | { type: 'love'; item: string; loved: boolean; at?: string }

const ID = /^[a-z][a-z0-9@-]{1,48}$/
export const PARTIAL_DATE = /^(1[89]\d\d|20\d\d)(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/

/** A recording in library/stories/, named by the server. */
export const VOICE = /^[a-f0-9]{16}\.(webm|m4a)$/

const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v)
const text = (v: unknown, max: number): string | null | undefined => {
  if (v === null) return null
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\s+/g, ' ').trim().slice(0, max)
  return s === '' ? null : s
}

/** The longest story that's kept. The box in the app stops there too. */
export const STORY_MAX = 8000
/** A story keeps its line breaks. */
const lines = (v: string) => v.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, STORY_MAX) || null

/** True for 1969, 1969-12 and 1969-12-25, false for days that don't exist. */
export function isPartialDate(v: unknown): v is string {
  if (typeof v !== 'string' || !PARTIAL_DATE.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  return !d || new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d
}

/** Returns a clean edit with only known fields, or null when it isn't one. */
export function cleanEdit(raw: unknown): Edit | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  switch (e.type) {
    case 'name': {
      const name = text(e.name, 60)
      return id(e.group) && name !== undefined ? { type: 'name', group: e.group, name } : null
    }
    case 'born':
      return id(e.group) && (e.born === null || isPartialDate(e.born)) ? { type: 'born', group: e.group, born: e.born as string | null } : null
    case 'merge':
      return id(e.group) && (e.into === null || (id(e.into) && e.into !== e.group)) ? { type: 'merge', group: e.group, into: e.into as string | null } : null
    case 'apart':
      return id(e.group) && id(e.other) && e.group !== e.other && typeof e.apart === 'boolean' ? { type: 'apart', group: e.group, other: e.other, apart: e.apart } : null
    case 'face':
      return id(e.face) && (e.group === null || id(e.group)) ? { type: 'face', face: e.face, group: e.group as string | null } : null
    case 'date':
      return id(e.item) && (e.date === null || isPartialDate(e.date)) ? { type: 'date', item: e.item, date: e.date as string | null } : null
    case 'title': {
      const title = text(e.title, 120)
      return id(e.item) && title !== undefined ? { type: 'title', item: e.item, title } : null
    }
    case 'story': {
      const story = typeof e.story === 'string' ? lines(e.story) : text(e.story, 0)
      return id(e.item) && story !== undefined ? { type: 'story', item: e.item, story } : null
    }
    case 'voice':
      return id(e.item) && typeof e.voice === 'string' && VOICE.test(e.voice) && typeof e.secs === 'number' && e.secs > 0 && e.secs < 36000 && typeof e.keep === 'boolean'
        ? { type: 'voice', item: e.item, voice: e.voice, secs: Math.round(e.secs * 10) / 10, keep: e.keep } : null
    case 'hide':
      return id(e.item) && typeof e.hidden === 'boolean' ? { type: 'hide', item: e.item, hidden: e.hidden } : null
    case 'love':
      return id(e.item) && typeof e.loved === 'boolean' ? { type: 'love', item: e.item, loved: e.loved } : null
    default:
      return null
  }
}
