// What you steer with: one bar of glass on the ledge. Slide the lens and the pictures go into other books.
// Look for something and they all go up, with the people, places and traditions in marbles in the middle.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { computed, signal } from '@preact/signals'
import type { Catalog, Item } from '../core/types.ts'
import { held, type Marble, type Slot } from './glass.ts'
import { NAME, by, intro, level, live, narrowed, open, searching, tab } from './store.ts'
import { WAYS, bindBy, bindOnly, instead, light, openTab, widen } from './views.ts'
import { placeName, portrait } from './binding.ts'
import { buildIndex, find } from './find.ts'
import { nameOf } from './people.ts'
import { showable } from './groups.ts'
import { cover } from './layout.ts'
import { play } from './play.ts'
import * as Icon from './icons.tsx'

export const up = signal(false)
/** Everything's in the air and waiting for a word from you. */
export const choosing = signal(false)
const atHome = computed(() => level.value < 0.5 && open.value < 0 && tab.value === 'time' && !intro.value)

/** This element is made of the glass: where it goes, the glass goes. */
export function useGlass(slot: Slot) {
  const ref = useRef<HTMLElement>(null), was = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (ref.current === was.current) return
    if (held[slot] === was.current) held[slot] = null
    was.current = ref.current
    if (ref.current) held[slot] = ref.current
    live.space?.wake()
  })
  useLayoutEffect(() => () => { if (held[slot] === was.current) held[slot] = null; live.space?.wake() }, [])
  return ref
}

let typed = false
/** The family's name is never behind a picture. */
const clear = (): [number, number, number, number] | null => { const r = document.querySelector('.headline .family')?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2 - 20, r.width / 2 + 6, r.height / 2 + 16] : null }
/** Looking for something, from the keyboard or anywhere else. */
export function seek() {
  const s = live.space!
  if (s.z.to > 0.5 || tab.value !== 'time') return void (searching.value = true)
  typed = true
  if (choosing.value) document.querySelector<HTMLInputElement>('.find input')?.focus(); else s.throwUp()
}

export function Dock({ cat }: { cat: Catalog }) {
  if (!atHome.value) return null
  return <><h1 class="headline"><span class="family">{NAME.value}</span></h1><Bar cat={cat} /><Ledge cat={cat} /></>
}

interface Word { text: string; ids: Set<string>; item: number; crop: number[]; kind: number }
/** The people, traditions and places worth offering, each with the picture that goes in its marble. */
function wordsOf(cat: Catalog, small: boolean): Word[] {
  const index = new Map(cat.items.map((it, i) => [it.id, i]))
  const used = new Set<number>(), none = [0, 0, 0, 0]
  /** The best picture nobody else's marble has. A place shows the place, when there's a good one without a face in it. */
  const best = (list: number[], place = false) => { const free = list.filter((i) => !used.has(i)), bare = free.filter((i) => !cat.items[i].face && cat.items[i].k === 'p' && !cat.items[i].dmg); const i = place && bare.length > 2 ? cover(cat.items, bare) : free.length ? cover(cat.items, free) : -1; if (i >= 0) used.add(i); return i }
  const seen = (l: Iterable<string>) => [...l].map((id) => index.get(id)).filter((i): i is number => i !== undefined && showable(cat.items[i]))
  /** A tradition's picture shows what it is, when one does: a bat for baseball, not whoever was there. */
  const shows = (list: number[], label: string, kind: number) => { const word = label.toLowerCase().replace(/^(the|on) /, '').replace(/s$/, ''), of = list.filter((i) => cat.items[i].k === 'p' && (cat.items[i].cap ?? '').toLowerCase().replace(/baseball (cap|hat)/g, '').includes(word)); return kind === 1 && of.length > 2 ? of : list }
  const book = (l: { label: string; items: string[] }[] | undefined, n: number, kind: number): Word[] => [...(l ?? [])].sort((a, b) => b.items.length - a.items.length).slice(0, n).map((x) => ({ text: (kind === 2 ? placeName(cat, x.label) : x.label).replace(/ National Park$/, ''), ids: new Set(x.items), item: best(shows(seen(x.items), x.label, kind), kind === 2), crop: none, kind }))
  const people = [...cat.people].sort((a, b) => Number(!!b.name) - Number(!!a.name) || b.faces.length - a.faces.length)
  const named = people.filter((p) => p.name).length, who = people.slice(0, small ? 3 : Math.max(4, Math.min(6, named))).map((p): Word => {
    const mine = new Set(p.faces.map((f) => f.item)), at = portrait(cat, p, mine), i = at.front ? index.get(at.front)! : best(seen(mine))
    if (at.front) used.add(i)
    return { text: nameOf(p), ids: mine, item: i, crop: at.round ?? none, kind: 0 }
  })
  return [...who, ...book(cat.places, small ? 3 : 4, 2), ...book(cat.traditions, small ? 6 : 6, 1)].filter((w) => w.item >= 0).sort((a, b) => a.kind - b.kind)
}
/** Rows that fill the middle of the wheel: people, then what everyone does every year, then where. */
function seats(words: Word[], W: number, H: number) {
  const small = W < 700, r = small ? Math.min(39, W * 0.1) : Math.min(68, Math.max(38, Math.min(W * 0.036, H * 0.06))), dx = r * 2 + (small ? 27 : 46), dy = r * 2 + (small ? 40 : 54)
  const kinds = [0, 1, 2].map((k) => words.filter((w) => w.kind === k).length), rows = small ? kinds.flatMap((n) => (n > 3 ? [3, n - 3] : [n])) : kinds, out: { x: number; y: number; r: number }[] = []
  const use = rows.filter(Boolean)
  use.forEach((k, j) => { for (let i = 0; i < k; i++) out.push({ x: W / 2 + (i - (k - 1) / 2) * dx, y: H * (small ? 0.41 : 0.435) + (j - (use.length - 1) / 2) * dy - 8, r }) })
  return out
}

function Bar({ cat }: { cat: Catalog }) {
  const set = narrowed.value, asking = choosing.value, index = useMemo(() => buildIndex(cat), [cat]), words = useMemo(() => wordsOf(cat, innerWidth < 700), [cat])
  const main = useGlass('main'), look = useGlass('find'), go = useGlass('play')
  const [q, setQ] = useState(''), [n, setN] = useState(-1), [took, setTook] = useState(-1), [balls, setBalls] = useState<Marble[]>([])
  const input = useRef<HTMLInputElement>(null), later = useRef(0)
  const mouse = useRef(true), asked = useRef(false)
  const s = live.space!

  // The lens sits on the word that's true.
  useLayoutEffect(() => { s.glass.chosen = main.current?.querySelector<HTMLElement>('[aria-pressed=true]') ?? null; s.wake() })
  const place = (list: Marble[], k = -1) => {
    const at = seats(words, innerWidth, innerHeight)
    list.forEach((m, i) => { Object.assign(m, at[i]); if (i === k) { m.x = innerWidth / 2; m.y = innerHeight * 0.43; m.r = at[i].r * 1.9 } })
    const l = Math.min(...at.map((a) => a.x - a.r)), r = Math.max(...at.map((a) => a.x + a.r)), t = Math.min(...at.map((a) => a.y - a.r)), b = Math.max(...at.map((a) => a.y + a.r))
    s.flock.hole = k >= 0 ? [innerWidth / 2, innerHeight * 0.45, at[0].r * 3.2, at[0].r * 3] : [(l + r) / 2, (t + b) / 2 + 40, (r - l) / 2 + 30, (b - t) / 2 + 66]
    document.documentElement.style.setProperty('--also', `${(k >= 0 ? innerHeight * 0.43 + at[0].r * 1.9 + 38 : b + 52).toFixed(0)}px`)
  }
  useEffect(() => {
    if (!asking) {
      s.glass.marbles.forEach((m) => { m.on = m.hot = false })
      s.flock.hole = clear()
      setTook(-1); setQ(''); setN(-1); clearTimeout(later.current)
      s.wake()
      return
    }
    asked.current = true
    light(cat, null)
    const list = words.map((w, i): Marble => ({ el: null, item: w.item, crop: w.crop, x: 0, y: 0, r: 40, at: [0, 0, 0], v: [0, 0, 0], wait: (s.reduced ? 0 : 0.34) + i * 0.034, on: true, hot: false, lit: false, bob: i * 1.7 }))
    place(list)
    s.glass.marbles = list
    setBalls(list)
    s.wake()
    if (typed || (mouse.current && matchMedia('(hover: hover)').matches)) setTimeout(() => input.current?.focus({ preventScroll: true }), 60)
    typed = false
    const size = () => place(list)
    addEventListener('resize', size)
    return () => removeEventListener('resize', size)
  }, [asking, words])
  // The search button, the field and the chip take turns. Whoever was on one is left on the next, not nowhere.
  useEffect(() => {
    if (asking || !asked.current || document.activeElement !== document.body) return
    const b = look.current?.matches('button') ? look.current : look.current?.querySelector<HTMLElement>('button')
    b?.focus({ preventScroll: true })
  }, [asking, set])

  const keepIds = (ids: Set<string>) => (it: Item) => ids.has(it.id)
  const land = (text: string, keep: (it: Item, i: number) => boolean) => bindOnly(cat, by.value, text, keep)
  /** One marble comes to the middle, its pictures light up around it, and then they come down. */
  const pick = (k: number) => {
    if (took >= 0) return
    const w = words[k]
    setTook(k); setQ('')
    setN(light(cat, keepIds(w.ids)))
    s.glass.marbles.forEach((m, i) => { m.on = i === k; m.hot = false; m.lit = i === k })
    place(s.glass.marbles, k)
    s.wake()
    later.current = window.setTimeout(() => land(w.text, keepIds(w.ids)), s.reduced ? 500 : 1250)
  }
  const type = (v: string) => {
    setQ(v)
    clearTimeout(later.current)
    const like = v.trim().toLowerCase()
    s.glass.marbles.forEach((m, i) => { m.on = !like || words[i].text.toLowerCase().includes(like) })
    place(s.glass.marbles)
    if (!s.glass.marbles.some((m) => m.on)) document.documentElement.style.setProperty('--also', `${(innerHeight * 0.38).toFixed(0)}px`)
    s.wake()
    if (!like) { setN(-1); return void light(cat, null) }
    later.current = window.setTimeout(() => { const hits = find(index, v, false); setN(light(cat, (_, i) => hits.has(i))) }, 130)
  }
  const enter = () => {
    if (!q.trim()) return s.settle()
    const hits = find(index, q, false), some = cat.items.some((it, i) => showable(it) && hits.has(i))
    if (some) land(q.trim(), (_, i) => hits.has(i))
  }

  // Take hold of the lens and everything lifts. Let go over a word and that's how it comes down.
  const grab = useRef({ x: 0, on: false, moved: false, id: 0 })
  const under = (x: number) => { const all = [...main.current!.querySelectorAll<HTMLElement>('button')]; let best = all[0], far = 1e9; for (const b of all) { const r = b.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - x); if (d < far) { far = d; best = b } } return best }
  const drop = (e: PointerEvent, take: boolean) => {
    const g = grab.current
    if (!g.on) return
    g.on = false
    s.glass.hold = null
    if (!g.moved) return
    const b = under(e.clientX), w = WAYS.find((x) => x.id === b.dataset.way)!
    if (take && w.id !== by.value) { s.glass.chosen = b; if (!bindBy(cat, w.id)) s.glass.chosen = main.current!.querySelector('[aria-pressed=true]') } else { s.glass.chosen = main.current!.querySelector('[aria-pressed=true]'); s.settle() }
  }
  const [going, setGoing] = useState<string | null>(null)
  useEffect(() => setGoing(null), [by.value])
  const choose = (w: typeof WAYS[number]) => { if (grab.current.moved) return void (grab.current.moved = false); setGoing(bindBy(cat, w.id) && w.id !== by.value ? w.id : null) }
  const at = going ?? by.value
  return (
    <>
      <nav class={'dock' + (asking ? ' asking' : '')} aria-label="Choose what to look at, and which books it's in" onPointerDownCapture={(e) => { mouse.current = e.pointerType === 'mouse' }}>
        {asking
          ? <label class="find" ref={look as never}><Icon.Search /><input ref={input} value={q} placeholder={took >= 0 ? words[took].text : 'Look for anything'} aria-label="Look for anything. A name, a place, a year, or something in the picture" spellcheck={false} autocomplete="off" enterkeyhint="search"
              onInput={(e) => type(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') enter(); if (e.key === 'Escape') { if (q) type(''); else s.settle(); e.stopPropagation() } }} />
              <button aria-label={q ? 'Clear' : 'Put them back'} onClick={(e) => { e.preventDefault(); if (q) { type(''); input.current?.focus() } else s.settle() }}><Icon.Close /></button></label>
          : set
            ? <div class="find set" ref={look as never}><button class="what" onClick={() => s.throwUp()} aria-label={`Showing ${set.label}. Look for something else`}><Icon.Search /><span>{set.label}</span></button><button aria-label="Show everything again" onClick={() => widen(cat)}><Icon.Close /></button></div>
            : <button class="find" ref={look as never} aria-label="Look for someone, somewhere or something" onClick={() => s.throwUp()}><Icon.Search /><span>Look for anything</span></button>}
        <div class="bar" ref={main as never} role="group" aria-label="Books by"
          onPointerDown={(e) => { if (e.button) return; grab.current = { x: e.clientX, on: true, moved: false, id: e.pointerId } }}
          onPointerMove={(e) => {
            const g = grab.current
            if (!g.on) return
            if (!g.moved && Math.abs(e.clientX - g.x) > 5) { g.moved = true; e.currentTarget.setPointerCapture(e.pointerId); if (!asking) s.throwUp(false) }
            if (g.moved) { s.glass.hold = e.clientX; s.glass.chosen = under(e.clientX); s.wake() }
          }}
          onPointerUp={(e) => drop(e, true)} onPointerCancel={(e) => drop(e, false)}>
          <span class="by" data-word="0.84" aria-hidden="true">Books by</span>
          {WAYS.map((w) => <button key={w.id} data-way={w.id} data-word="1" aria-label={`By ${w.one}`} aria-pressed={at === w.id} onClick={() => choose(w)}>{w.one}</button>)}
        </div>
        <button class="play" ref={go as never} aria-label="Sit back and let it play" onClick={() => { if (up.value) s.settle(); play() }}><Icon.Play /></button>
      </nav>
      <div class={'marbles' + (asking ? ' on' : '')} inert={!asking} role="group" aria-label="People, traditions and places">
        {balls.map((m, k) => words[k] && <button key={words[k].text + k} ref={(el) => { m.el = el }} style={{ '--r': `${m.r}px` }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') { m.hot = true; s.wake() } }} onPointerLeave={() => { m.hot = false; s.wake() }} onFocus={() => { m.hot = true; s.wake() }} onBlur={() => { m.hot = false; s.wake() }}
          onClick={() => pick(k)}><span>{words[k].text}</span></button>)}
      </div>
      {asking && <div class="also">
        <p role="status">{n < 0 ? '' : n ? <><b>{n.toLocaleString()}</b> {n === 1 ? 'picture' : 'pictures'}</> : 'Nothing matches that yet'}</p>
        {n > 0 && took < 0 && <button class="bring" onClick={enter}>Show {n === 1 ? 'it' : 'them'}</button>}
        {n < 0 && <div class="pages"><button onClick={() => openTab(cat, 'people')}>Put names to faces</button><button onClick={() => openTab(cat, 'age')}>Two people at the same age</button></div>}
      </div>}
    </>
  )
}

/** What's on the ledge right now, and what isn't. */
function Ledge({ cat }: { cat: Catalog }) {
  const set = narrowed.value, way = by.value
  if (up.value) return null
  const here = Array.from(live.space!.order), all = cat.items.filter((it) => showable(it))
  let n = 0, sec = 0, films = 0
  for (const i of here) { const it = cat.items[i]; if (it.k === 's') { sec += it.b! - it.a!; films++ } else n++ }
  const hours = Math.round(sec / 3600), rest = all.filter((it) => it.k !== 's').length - n, more = `The other ${rest.toLocaleString()} float behind`
  const what = [n && `${n.toLocaleString()} ${n === 1 ? 'picture' : 'pictures'}`, films && (hours > 1 ? `${hours} hours of home movies` : `${films} home ${films === 1 ? 'movie' : 'movies'}`)].filter(Boolean) as string[]
  const gap = way === 'year' && !set ? live.space!.groups.filter((g) => g.gap?.wide === 1).map((g) => g.gap!.label) : []
  const lost = set ? set.count - here.length : 0
  const no = { year: '', person: 'nobody found in them', place: 'no place', tradition: 'no tradition' }
  const why = set ? (instead.value ? 'Shown by year, so you see every one.' : lost > 0 ? `${lost.toLocaleString()} more match, with ${no[way]} yet.` : 'The rest float behind.') : { year: '', person: `${more}, with nobody found in them yet.`, place: `${more}, with no place yet.`, tradition: `${more}, outside any tradition.` }[way]
  return <p class="ledge"><b><i>{what.join(' and ').replace(/ and .*/, what.length > 1 ? ' and' : '')}</i> {what[1] && <i>{what[1]}</i>}</b>{rest > 0 && why && <span>{why}</span>}{gap.length > 0 && <span>Nothing from {gap.join(' or ')} yet.</span>}</p>
}
