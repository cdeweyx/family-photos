// Sit back and it plays: one picture, a breath, then on through the years. Films run with their sound.
import { signal } from '@preact/signals'
import { clamp } from '../core/spring.ts'
import { say } from '../core/time.ts'
import { titleOf } from './openbar.tsx'
import { PHOTO, type Space } from './space.ts'
import { asking, cat, chrome, live, narrowed, muted, panel, searching, tab, telling } from './store.ts'
import { hear, hold, hush, lengthOf } from './voice.ts'
import { openTab } from './views.ts'

export const show = signal<{ paused: boolean; dark: boolean; title: string; date: string; story: string; year: string; left: number } | null>(null)
const NOTHING = { paused: false, dark: false, title: '', date: '', story: '', year: '', left: 0 }

const HOLD = 6200
const FILM = 15
let list: number[] = []
let at = 0
let timer = 0
let turn = 0

/** One or two from each moment that's worth stopping for, in time order, spread over the years. */
export function picks(space: Space): number[] {
  const { items } = space
  const worth = (i: number) => items[i].q + (items[i].face ?? 0) * 0.5 + (items[i].loved ? 2 : 0) + (items[i].story ? 1 : 0) + (items[i].voices?.length ? 3 : 0) - (items[i].dmg ? 9 : 0)
  const years = new Map<string, number[]>()
  // Where someone chose by eye, that's what plays, along with anything loved or told since.
  const told = (i: number) => items[i].loved || items[i].story || items[i].voices?.length
  const chosen = new Set(space.groups.filter((g) => g.items.some((i) => items[i].pl)).map((g) => g.band))
  for (const g of space.groups) {
    if (chosen.has(g.band)) { years.set(g.band, [...(years.get(g.band) ?? []), ...g.items.filter((i) => items[i].pl || told(i))]); continue }
    const best = [...g.items].sort((a, b) => worth(b) - worth(a)).filter((i) => worth(i) > 0.2)
    // The second has to be a different minute, not the same shot again.
    const second = g.items.length > 7 ? best.find((i) => i !== best[0] && Math.abs(g.items.indexOf(i) - g.items.indexOf(best[0])) > 2) : undefined
    const mine = [best[0], second].filter((i): i is number => i !== undefined)
    years.set(g.band, [...(years.get(g.band) ?? []), ...mine])
  }
  const few = space.order.length < 80
  return [...years].flatMap(([band, l]) => (few || chosen.has(band) ? l : [...l].sort((a, b) => worth(b) - worth(a)).slice(0, Math.min(14, Math.max(3, Math.ceil(l.length * 0.6))))).sort((a, b) => space.order.indexOf(a) - space.order.indexOf(b)))
}

/** The time of year decides what comes first: Christmases in December, Halloweens at the end of October. */
export function inSeason(day = new Date()): string | null {
  const m = day.getMonth(), d = day.getDate()
  return m === 11 || (m === 0 && d === 1) ? 'christmas' : m === 9 && d > 20 ? 'halloween' : null
}
function seasonFirst(s: Space, l: number[]): number[] {
  const mine = new Set(cat.value?.traditions?.find((t) => t.key === inSeason())?.items)
  if (!mine.size) return l
  // Two from each year of it, then the whole life from the beginning.
  const by = new Map<string, number[]>()
  for (const i of s.order) if (mine.has(s.items[i].id) && !s.items[i].dmg && s.items[i].star !== -1) { const y = s.items[i].d.slice(0, 4); by.set(y, [...(by.get(y) ?? []), i]) }
  const best = (i: number) => (s.items[i].pl ? 3 : 0) + (s.items[i].star ?? 0) / 3 + s.items[i].q + (s.items[i].face ?? 0) + (s.items[i].voices?.length ? 3 : 0) + (s.items[i].said ? 0.3 : 0)
  const first = [...by.values()].flatMap((g) => g.sort((a, b) => best(b) - best(a)).slice(0, 2)).sort((a, b) => s.items[a].t - s.items[b].t)
  const taken = new Set(first)
  return [...first, ...l.filter((i) => !taken.has(i))]
}

/** Where Play was started from, to go back there. */
let from: { i: number; z: number } | null = null
export function play() {
  const s = live.space!
  if (tab.value === 'people' || tab.value === 'age') openTab(cat.value!, 'time')
  list = picks(s)
  if (!list.length) return
  panel.value = null
  searching.value = telling.value = asking.value = false
  chrome.value = false
  // From where you are. With the whole life in view, from the start.
  const here = s.order.indexOf(s.centerItem())
  if (s.z.to < 0.5 && !narrowed.value && tab.value === 'time') list = seasonFirst(s, list)
  at = s.z.to < 0.5 ? 0 : Math.max(0, list.findIndex((i) => s.order.indexOf(i) >= here))
  hush()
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
  hush()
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
  hold(paused)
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

/** Where the picture starts on the left, so the words sit inside it or beside it and never across its edge. */
const edgeOf = (s: Space) => Math.round((s.W - s.widthAlone(s.pin.i)) / 2)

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
  hush()
  if (s.video && !first) s.hush(500)
  s.push(0)
  const near = !first && s.groupOf[i] === s.groupOf[was]
  if (first || s.reduced) s.go(i, PHOTO, { remember: false, response: 1.5 })
  else if (near) s.travel(i, 0.9)
  else if (s.bandOf(was) === s.bandOf(i)) {
    // The same year: the room goes dark for a breath, and it's another day.
    set({ dark: true })
    await wait(430)
    if (mine !== turn) return
    s.cut(i)
    await wait(140)
    if (mine !== turn) return
    set({})
  } else {
    // Another year: the front of its box comes up over everything, and then lifts away.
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
  set({ title: titleOf(s.cat, it, i), date: say(it.d.split('T')[0], it.conf), story: it.story ?? '', left: edgeOf(s) })
  s.push(1)
  if (it.voices?.length && !muted.value) {
    // Someone told this one out loud, so let them finish.
    await wait(700)
    if (mine !== turn) return
    hear(it)
    await wait(lengthOf(it) * 1000 + 1600)
    if (mine !== turn) return
    return void to(at + 1)
  }
  if (!it.story) window.setTimeout(() => { if (mine === turn && show.value && !show.value.paused) show.value = NOTHING }, 5200)
  await wait(it.k === 's' ? clamp(it.b! - from, 5, FILM) * 1000 : HOLD + Math.min(9000, (it.story?.length ?? 0) * 55))
  if (mine !== turn) return
  void to(at + 1)
}
