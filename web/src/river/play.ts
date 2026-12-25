// Sit back and it plays: one picture, a breath, then on through the years. Films run with their sound.
import { signal } from '@preact/signals'
import { clamp } from '../core/spring.ts'
import { opens } from './layout.ts'
import { PHOTO, type Space } from './space.ts'
import { by, chrome, live, narrowed } from './store.ts'

export const show = signal<{ paused: boolean; dark: boolean; year: string } | null>(null)
const NOTHING = { paused: false, dark: false, year: '' }

const HOLD = 6200
const FILM = 15
let list: number[] = []
let at = 0
let timer = 0
let turn = 0

/** One or two from each moment that's worth stopping for, in time order, spread over the years. */
export function picks(space: Space): number[] {
  const { items } = space
  const worth = (i: number) => items[i].q + (items[i].face ?? 0) * 0.5 + (items[i].loved ? 2 : 0) - (items[i].dmg ? 9 : 0)
  // One marked as weak is never on a cover, and never stops here either.
  const fit = (i: number) => worth(i) > 0.2 && items[i].star !== -1
  const years = new Map<string, number[]>()
  // Where someone chose by eye, that's what plays, along with anything loved since.
  const chosen = new Set(space.groups.filter((g) => g.items.some((i) => items[i].pl)).map((g) => g.band))
  for (const g of space.groups) {
    if (chosen.has(g.band)) { years.set(g.band, [...(years.get(g.band) ?? []), ...g.items.filter((i) => items[i].pl || items[i].loved)]); continue }
    const best = [...g.items].sort((a, b) => worth(b) - worth(a)).filter(fit)
    // The second has to be a different minute, not the same shot again.
    const second = g.items.length > 7 ? best.find((i) => i !== best[0] && Math.abs(g.items.indexOf(i) - g.items.indexOf(best[0])) > 2) : undefined
    const mine = [best[0], second].filter((i): i is number => i !== undefined)
    years.set(g.band, [...(years.get(g.band) ?? []), ...mine])
  }
  const few = space.order.length < 80
  return [...years].flatMap(([band, l]) => (few || chosen.has(band) ? l : [...l].sort((a, b) => worth(b) - worth(a)).slice(0, Math.min(14, Math.max(3, Math.ceil(l.length * 0.6))))).sort((a, b) => space.order.indexOf(a) - space.order.indexOf(b)))
}

/** Every stop, in order, for the books that are out. */
function stops(s: Space): number[] {
  const l = picks(s)
  // Whole years play from January on. A few pictures picked out of them open with the best of those.
  if (by.value === 'year') return narrowed.value ? opens(s.items, l) : l
  return s.stripMarks.flatMap((_, band) => opens(s.items, l.filter((i) => s.bandOfItem[i] === band), s.frontAt(band)))
}

/** The stop to start at from here: this very picture, or the next one along in the same book. */
function nearest(s: Space, i: number): number {
  const band = s.bandOfItem[i], mine = list.filter((j) => s.bandOfItem[j] === band), place = s.order.indexOf(i)
  // With a book just opened, its front is in the middle, and that's its beginning.
  const to = by.value !== 'year' && i === s.frontAt(band) ? mine[0] : mine.includes(i) ? i : mine.find((j) => s.order.indexOf(j) >= place) ?? mine.at(-1)
  return Math.max(0, list.indexOf(to ?? list.find((j) => s.order.indexOf(j) >= place)!))
}

/** Where Play was started from, to go back there. */
let from: { i: number; z: number } | null = null
export function play() {
  const s = live.space!
  list = stops(s)
  if (!list.length) return
  chrome.value = false
  // From where you are. With the whole life in view, from the start.
  at = s.z.to < 0.5 ? 0 : nearest(s, s.centerItem())
  from = { i: s.centerItem(), z: Math.round(s.z.to) }
  show.value = NOTHING
  s.touring = true
  void to(at, true)
}
export function stop(home = false) {
  if (!show.value) return
  clearTimeout(timer)
  turn++
  show.value = null
  const s = live.space!
  s.touring = false
  s.push(0)
  chrome.value = true
  // Closing it goes back to where it started. Reaching for a picture stays with that picture.
  if (home && from && from.z < 3.5) s.go(from.z < 0.5 ? s.centerItem() : from.i, from.z, { remember: false })
  from = null
  s.wake()
}
export function pause() {
  const s = live.space!
  if (!show.value) return
  const paused = !show.value.paused
  show.value = { ...show.value, paused }
  if (paused) { s.pauseFilm(); s.push(null) } else { s.playFilm(); s.push(1) }
  // What was left of this picture is still left when it starts again. A pause in the dark takes hold once the next picture is up.
  if (paused && show.value.dark) return
  if (paused) { clearTimeout(timer); left = until - performance.now() } else run(Math.max(500, left))
}
export const next = (d = 1) => { if (show.value) void to(at + d) }

let done: (() => void) | null = null
let until = 0, left = 0
const run = (ms: number) => { clearTimeout(timer); until = performance.now() + ms; timer = window.setTimeout(() => done?.(), ms) }
const wait = (ms: number) => new Promise<void>((ok) => {
  done = ok
  if (show.value?.paused && !show.value.dark) left = ms
  else run(ms)
})
const set = (x: Partial<NonNullable<typeof show.value>>) => { show.value = { ...NOTHING, ...x, paused: show.value?.paused ?? false } }

/** Films begin at their best frame, or a little before it when there'd be nothing left to see. */
const starts = (it: Space['items'][number]) => it.k === 's' ? Math.min(it.pt ?? it.a!, Math.max(it.a!, it.b! - FILM)) : 0

async function to(n: number, first = false) {
  const s = live.space!
  clearTimeout(timer)
  done = null
  const mine = ++turn
  const was = list[at]
  at = (n + list.length) % list.length
  const i = list[at], it = s.items[i], from = starts(it)
  if (it.k === 's') s.startAt.set(it.id, from)
  show.value = NOTHING
  if (s.video && s.open !== i) s.hush(500)
  s.push(0)
  const near = !first && s.groupOf[i] === s.groupOf[was]
  if (s.reduced || (first && s.open === i)) s.go(i, PHOTO, { remember: false, response: 1.5 })
  else if (near) s.travel(i, 0.9)
  else if (first ? s.open >= 0 || by.value !== 'year' : s.bandOf(was) === s.bandOf(i)) {
    // The same year: the room goes dark for a breath, and it's another day.
    set({ dark: true })
    await wait(430)
    if (mine !== turn) return
    s.cut(i)
    await wait(140)
    if (mine !== turn) return
    set({})
  } else {
    // Another year, or the first: the front of its box comes up over everything, and then lifts away. Flying there from the ledge would pass
    // through every closeness on the way, and the picture would grow, shrink and grow again.
    set({ dark: true, year: s.items[i].d.slice(0, 4) })
    await wait(640)
    if (mine !== turn) return
    s.cut(i)
    await wait(1250)
    if (mine !== turn) return
    set({})
  }
  await wait(near ? 1100 : 1500)
  if (mine !== turn) return
  s.push(1)
  await wait(it.k === 's' ? clamp(it.b! - from, 5, FILM) * 1000 : HOLD)
  if (mine !== turn) return
  void to(at + 1)
}
