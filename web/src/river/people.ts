import type { Catalog, FaceRef, Item, Person } from '../core/types.ts'
import { dayToDate } from '../core/time.ts'
import { spanOf } from '../../../shared/apply.ts'
import { mediaUrl } from '../core/catalog.ts'
import type { Print } from './facegl.ts'

/** Someone nobody has named is a question, never a label that sounds like an answer. */
export const nameOf = (p: Person) => p.name ?? (/^The (girl|boy|woman|man) /.test(p.label ?? '') ? `Who’s this ${p.label!.split(' ')[1]}?` : p.label ?? 'Who’s this?')

export interface Look { face: FaceRef; item: Item; n: number; age: number; sure: boolean; print: Print }

/** Birthday from Conor first, then the best evidence. */
export function bornDay(p: Person): number | null {
  const b = p.born ?? p.bornGuess
  if (!b) return null
  const [a, z] = spanOf(b)
  return (a + z) / 2
}

/** Every picture of someone's face, by how old they are in it. */
export function looks(cat: Catalog, p: Person, min = 0.02): Look[] {
  const index = new Map(cat.items.map((it, i) => [it.id, i]))
  const born = bornDay(p)
  const out: Look[] = []
  for (const face of p.faces) {
    const n = index.get(face.item)
    if (n === undefined || !face.eyes) continue
    const item = cat.items[n]
    if (item.dup || item.bad || item.hidden) continue
    if (Math.hypot(face.eyes[2] - face.eyes[0], ((face.eyes[3] - face.eyes[1]) * item.h) / item.w) < min) continue
    const t = (item.t + item.t2) / 2
    const age = born !== null ? (t - born) / 365.25 : face.at
    if (age === undefined || age < -0.1 || age > 110) continue
    const long = Math.max(item.w, item.h), k = Math.min(1, 1280 / long)
    const url = face.still ? `/lib/media/${face.still}` : mediaUrl(item, 'm')
    out.push({ face, item, n, age, sure: item.conf >= 3 && !!p.born, print: { url, rot: item.rot ?? 0, w: Math.round(item.w * k), h: Math.round(item.h * k), eyes: face.eyes } })
  }
  return out.sort((a, b) => a.age - b.age || a.item.t - b.item.t)
}

/** A few looks for each stretch of age, the best ones, so scrubbing moves at an even pace. When many come from one day and
 *  nothing follows for a while, a few share the wait: each is still within three months of the age it's shown at. */
export function thin(list: Look[], perYear = 14): Look[] {
  const slots: Look[][] = []
  const step = 1 / perYear
  for (const l of list) {
    const last = slots[slots.length - 1]
    if (last && Math.floor(last[0].age / step) === Math.floor(l.age / step)) last.push(l)
    else slots.push([l])
  }
  return slots.flatMap((all, k) => {
    const next = slots[k + 1]?.[0].age ?? all[0].age + 0.25
    const room = Math.min(0.25, next - all[0].age)
    const n = Math.min(all.length, Math.max(1, Math.floor(room / step)))
    const best = [...all].sort((a, b) => (b.face.q ?? 0) - (a.face.q ?? 0)).slice(0, n).sort((a, b) => a.item.t - b.item.t || (a.face.t ?? 0) - (b.face.t ?? 0))
    return best.map((l, i) => ({ ...l, age: n > 1 ? all[0].age + (i / n) * room : l.age }))
  })
}
export const ageWords = (a: number) => (a < 1 ? 'Under one' : String(Math.floor(a + 0.001)))
export const yearsBetween = (t: number, born: number) => dayToDate(t).getUTCFullYear() - dayToDate(born).getUTCFullYear()
