// The first ten seconds: one picture in the dark, its color comes back, then you see it was one of thousands.
import { useEffect, useState } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { say } from '../core/time.ts'
import { PHOTO, type Space } from './space.ts'
import { intro, live } from './store.ts'
import { signal } from '@preact/signals'

const words = signal('')
let timers: number[] = []
const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms))

/** One of the listed pictures, a different one each day. In December it's Christmas. */
export function pickOpener(cat: Catalog, order: ArrayLike<number>, today = new Date()): number {
  const list = Array.from(order)
  const here = (cat.openers ?? []).map((o) => ({ ...o, i: cat.items.findIndex((it) => it.id === o.id) })).filter((o) => list.includes(o.i))
  const season = here.filter((o) => o.month === today.getMonth() + 1)
  const from = season.length ? season : here.filter((o) => !o.month)
  const day = Math.floor((today.getTime() - today.getTimezoneOffset() * 60000) / 86400000)
  if (from.length) return from[day % from.length].i
  return list.reduce((a, b) => (cat.items[b].q > cat.items[a].q ? b : a), list[0])
}

export function startIntro(space: Space, cat: Catalog) {
  const q = new URLSearchParams(location.search)
  const linked = cat.items.findIndex((it) => it.id === location.hash.slice(1))
  if (q.has('still') || space.reduced || linked >= 0) {
    if (linked >= 0) space.go(linked, PHOTO, { remember: false })
    intro.value = false
    space.wake()
    return
  }
  const i = pickOpener(cat, space.order)
  const it = cat.items[i]
  space.beginAt(i)
  words.value = say(it.d.split('T')[0], it.conf)
  later(4500, () => (words.value = ''))
  later(5200, () => {
    // Back to the day it was taken, a breath, then the whole life.
    space.go(i, 1, { remember: false, response: 2.2 })
    later(2300, () => space.go(i, 0, { remember: false, response: 2.6 }))
    later(4600, () => (intro.value = false))
  })
}
export function skipIntro() {
  timers.forEach(clearTimeout)
  timers = []
  words.value = ''
  intro.value = false
  const s = live.space!
  s.endFadeIn()
  if (s.z.to >= PHOTO) s.go(s.centerItem(), 0, { remember: false, response: 1.1 })
  else s.z.response = Math.min(s.z.response, 1)
}

export function Intro() {
  const [shown, setShown] = useState('')
  useEffect(() => { if (words.value) setShown(words.value) }, [words.value])
  return <p class={'intro' + (words.value ? ' on' : '')} aria-hidden="true">{shown}</p>
}
