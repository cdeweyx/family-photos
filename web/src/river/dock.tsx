// What you steer with: one bar of glass on the ledge. Slide the lens and the pictures go into other books.
// Look for something and they all go up, with the people, places and occasions in marbles in the middle.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { computed, signal } from '@preact/signals'
import type { Catalog, Item } from '../core/types.ts'
import { held, type Marble, type Slot } from './glass.ts'
import { ART, NAME, by, level, live, narrowed, open, ready } from './store.ts'
import { WAYS, bindBy, bindOnly, light, widen } from './views.ts'
import { named, pictured, placeName, portrait } from './binding.ts'
import { buildIndex, says } from './find.ts'
import { asker } from './ask.ts'
import { showable } from './groups.ts'
import { cover } from './layout.ts'
import { end, play } from './play.ts'
import { cue } from './said.ts'
import { NAV, cornered, tall } from './nav.ts'
import * as Icon from './icons.tsx'

export const up = signal(false)
/** Everything's in the air and waiting for a word from you. */
export const choosing = signal(false)
const atHome = computed(() => ready.value && level.value < 1 && open.value < 0)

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
const clear = (): [number, number, number, number] | null => { const r = document.querySelector('.headline .family, .spine')?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2 - 20, r.width / 2 + 6, r.height / 2 + 16] : null }
/** Looking for something, from the keyboard or anywhere else. */
export function seek() {
  const s = live.space!
  end()
  typed = true
  if (choosing.value) document.querySelector<HTMLInputElement>('.find input')?.focus(); else s.throwUp()
}

export function Dock({ cat }: { cat: Catalog }) {
  if (!atHome.value) return null
  return <>{!ART.value && <h1 class="headline"><span class="family">{NAME.value}</span></h1>}<Bar cat={cat} /></>
}

interface Word { text: string; ids: Set<string>; /** The ones that plainly show it. */ first?: Set<string>; item: number; crop: number[]; kind: number }
/** The people, occasions and places worth offering, each with the picture that goes in its marble. */
function wordsOf(cat: Catalog, small: boolean, low: boolean): Word[] {
  const index = new Map(cat.items.map((it, i) => [it.id, i]))
  const used = new Set<number>(), none = [0, 0, 0, 0]
  /** The best picture nobody else's marble has. A place shows the place, when there's a good one without a face in it. */
  const best = (list: number[], place = false) => { const free = list.filter((i) => !used.has(i)), bare = free.filter((i) => !cat.items[i].face && cat.items[i].k === 'p' && !cat.items[i].dmg); const i = place && bare.length > 2 ? cover(cat.items, bare) : free.length ? cover(cat.items, free) : -1; if (i >= 0) used.add(i); return i }
  const seen = (l: Iterable<string>) => [...l].map((id) => index.get(id)).filter((i): i is number => i !== undefined && showable(cat.items[i]))
  /** An occasion's picture shows what it is, when one does: a bat for baseball, not whoever was there. */
  const shows = (list: number[], label: string, kind: number) => { const of = kind === 1 ? pictured(cat, label, list) : []; return of.length > 2 ? of : list }
  const front = (id?: string) => { const i = id === undefined ? undefined : index.get(id); if (i === undefined || used.has(i) || !showable(cat.items[i])) return; used.add(i); return i }
  const book = (l: { label: string; items: string[]; front?: string }[] | undefined, n: number, kind: number): Word[] => [...(l ?? [])].sort((a, b) => b.items.length - a.items.length).slice(0, n).map((x) => ({ text: kind === 2 ? placeName(cat, x.label) : x.label, ids: new Set(x.items), first: kind === 1 ? new Set(shows(seen(x.items), x.label, kind).map((i) => cat.items[i].id)) : undefined, item: front(x.front) ?? best(shows(seen(x.items), x.label, kind), kind === 2), crop: none, kind }))
  const people = named(cat).sort((a, b) => b.faces.length - a.faces.length)
  const who = people.slice(0, 8).map((p): Word => {
    const mine = new Set(p.faces.map((f) => f.item)), at = portrait(cat, p, mine), i = at.front ? index.get(at.front)! : best(seen(mine))
    if (at.front) used.add(i)
    return { text: p.name, ids: mine, first: new Set(p.faces.filter((f) => f.box[3] > 0.14).map((f) => f.item)), item: i, crop: at.round ?? none, kind: 0 }
  })
  return [...who, ...book(cat.places, low ? 0 : 4, 2), ...book(cat.traditions, small ? 4 : 6, 1)].filter((w) => w.item >= 0).sort((a, b) => a.kind - b.kind)
}
/** Rows that fill the middle of the wheel: people, then what everyone does every year, then where. */
/** A phone on its side has room for two rows: people, and what everyone does every year. */
const isLow = () => innerWidth >= 700 && innerHeight < 500
const shapeOf = () => `${innerWidth < 700}${isLow()}`
/** Whether one of its words begins with what's typed: "car" is Carlos, and isn't Oscar. */
const starts = (name: string, typed: string) => ` ${name.toLowerCase()}`.includes(` ${typed.toLowerCase()}`)
function seats(words: Word[], W: number, H: number) {
  const small = W < 700, kinds = [0, 1, 2].map((k) => words.filter((w) => w.kind === k).length), rows = small ? kinds.flatMap((n) => (n > 4 ? [4, n - 4] : [n])) : kinds
  const r = small ? Math.min(35, W * 0.088) : Math.min(68, Math.max(38, Math.min(W * 0.036, H * 0.06))), dx = small ? Math.min(r * 2 + 27, (W - 26) / 4) : r * 2 + (Math.max(...rows) > 6 ? 42 : 60), dy = r * 2 + (small ? Math.min(56, H * 0.082) : H < 820 ? 58 : 66), out: { x: number; y: number; r: number }[] = []
  const use = rows.filter(Boolean), half = ((use.length - 1) / 2) * dy
  // On a short phone the last names still clear the search glass.
  const mid = NAV.value && small ? Math.max(74 + r + half, H * 0.47 - 12) : small ? Math.min(H * 0.41 - 4, H - 186 - r - half) : H * 0.458
  if (isLow()) { rows.forEach((k, j) => { for (let i = 0; i < k; i++) out.push({ x: W / 2 + (i - (k - 1) / 2) * Math.min(104, (W - 40) / Math.max(...rows)), y: 88 + j * 128, r: 31 }) }); return out }
  // People's names take two lines, so what's under them starts a little lower.
  const names = rows === kinds ? 1 : kinds[0] > 4 ? 2 : 1, low = small ? Math.min(12, H * 0.014) : 16
  use.forEach((k, j) => { for (let i = 0; i < k; i++) out.push({ x: W / 2 + (i - (k - 1) / 2) * dx, y: mid - half + j * dy + (j < names ? -low / 2 : low / 2), r }) })
  return out
}

/** Reading every word takes a while, so it's done once for a catalog, and the first time while nobody's doing anything. */
const once = <T,>(make: (cat: Catalog, key: string) => T) => { const had = new WeakMap<Catalog, Map<string, T>>(); return (cat: Catalog, key = '') => { let m = had.get(cat); if (!m) had.set(cat, (m = new Map())); let v = m.get(key); if (v === undefined) m.set(key, (v = make(cat, key))); return v } }
const indexOf = once((cat) => buildIndex(cat)), askOf = once((cat) => asker(cat, () => indexOf(cat))), offered = once((cat, _shape) => wordsOf(cat, innerWidth < 700, isLow()))

function Bar({ cat }: { cat: Catalog }) {
  const set = narrowed.value, asking = choosing.value, [shape, setShape] = useState(shapeOf), words = offered(cat, shape)
  const main = useGlass('main'), look = useGlass('find'), go = useGlass('play')
  const [text, setText] = useState(''), q = useRef(''), [n, setN] = useState(-1), [took, setTook] = useState(-1), [balls, setBalls] = useState<Marble[]>([])
  const setQ = (v: string) => { q.current = v; setText(v) }
  const input = useRef<HTMLInputElement>(null), later = useRef(0)
  const mouse = useRef(true), asked = useRef(false)
  const s = live.space!

  useEffect(() => { const t = setTimeout(() => indexOf(cat), 1200); return () => clearTimeout(t) }, [cat])
  useEffect(() => { const turn = () => setShape(shapeOf()); addEventListener('resize', turn); return () => removeEventListener('resize', turn) }, [])
  const [going, setGoing] = useState<string | null>(null)
  // The lens sits on the word that's true. While everything's in the air and you're looking for something, none of them is.
  useLayoutEffect(() => { s.glass.chosen = asking && !going ? null : main.current?.querySelector<HTMLElement>('[aria-pressed=true]') ?? null; s.wake() })
  const place = (list: Marble[], k = -1) => {
    const at = seats(words, innerWidth, tall())
    const left = q.current.trim() ? list.filter((m) => m.on) : []
    if (q.current.trim() && k < 0) {
      // What you're typing: any names it could be in one row, and under them the way to what's been found.
      const r = Math.min(at[0]?.r ?? 40, innerWidth / Math.max(3, left.length) / 2.9), dx = r * 2 + (innerWidth < 700 ? 22 : 56), y = tall() * 0.44 - 52
      left.forEach((m, i) => Object.assign(m, { x: innerWidth / 2 + (i - (left.length - 1) / 2) * dx, y, r }))
      s.flock.hole = [innerWidth / 2, tall() * 0.44 + 6, Math.max(innerWidth < 700 ? 118 : 160, (left.length * dx) / 2), left.length ? r + 84 : 40]
      return document.documentElement.style.setProperty('--also', `${(left.length ? y + r + 62 : tall() * 0.44 - 24).toFixed(0)}px`)
    }
    list.forEach((m, i) => { Object.assign(m, at[i]); if (i === k) { m.x = innerWidth / 2; m.y = tall() * 0.43; m.r = at[i].r * 1.9 } })
    const l = Math.min(...at.map((a) => a.x - a.r)), r = Math.max(...at.map((a) => a.x + a.r)), t = Math.min(...at.map((a) => a.y - a.r)), b = Math.max(...at.map((a) => a.y + a.r))
    s.flock.hole = k >= 0 ? [innerWidth / 2, tall() * 0.45, at[0].r * 3.2, at[0].r * 3] : [(l + r) / 2, (t + b) / 2 + 40, (r - l) / 2 + 30, (b - t) / 2 + 66]
    document.documentElement.style.setProperty('--also', `${(k >= 0 ? tall() * 0.43 + at[0].r * 1.9 + 38 : b + 52).toFixed(0)}px`)
  }
  useEffect(() => {
    s.glass.looking = asking
    if (!asking) {
      s.glass.marbles.forEach((m) => { m.on = m.hot = false })
      s.flock.hole = clear()
      setTook(-1); setQ(''); setN(-1); clearTimeout(later.current)
      s.wake()
      return
    }
    asked.current = true
    // It reads what it needs while the pictures are still on their way up.
    wake()
    light(cat, null)
    const list = words.map((w, i): Marble => ({ el: null, item: w.item, crop: w.crop, x: 0, y: 0, r: 40, at: [0, 0, 0], v: [0, 0, 0], wait: (s.reduced ? 0 : 0.34) + i * 0.034, on: true, hot: false, lit: false, bob: i * 1.7 }))
    place(list)
    s.glass.marbles = list
    setBalls(list)
    s.wake()
    if (typed || (mouse.current && matchMedia('(hover: hover)').matches)) setTimeout(() => input.current?.focus({ preventScroll: true }), 60)
    typed = false
    // The window changed shape in the middle of a word.
    if (q.current) type(q.current)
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
  const land = (text: string, keep: (it: Item, i: number) => boolean, first?: Set<string>) => bindOnly(cat, by.value, text, keep, first)
  /** One marble comes to the middle, its pictures light up around it, and then they come down. */
  const pick = (k: number) => {
    if (took >= 0) return
    const w = words[k]
    setTook(k); setQ('')
    setN(light(cat, keepIds(w.ids)))
    s.glass.marbles.forEach((m, i) => { m.on = i === k; m.hot = false; m.lit = i === k })
    place(s.glass.marbles, k)
    s.wake()
    later.current = window.setTimeout(() => land(w.text, keepIds(w.ids), w.first), s.reduced ? 500 : 1250)
  }
  const { ask, wake } = askOf(cat)
  const type = (v: string) => {
    setQ(v)
    clearTimeout(later.current)
    const like = v.trim().toLowerCase()
    s.glass.marbles.forEach((m, i) => { m.on = !like || starts(words[i].text, like) })
    place(s.glass.marbles)
    s.wake()
    if (!like) { setN(-1); return void light(cat, null) }
    later.current = window.setTimeout(() => void ask(v, (hits) => { if (q.current === v && choosing.value) setN(light(cat, (_, i) => hits.has(i), [...hits])) }), 130)
  }
  const enter = async () => {
    const typed = q.current, want = typed.trim()
    if (!want) return s.settle()
    clearTimeout(later.current)
    const hits = await ask(typed)
    if (!hits.size || q.current !== typed || !choosing.value) return
    void cue([...hits].map((i) => cat.items[i]), want)
    // A name that most of these belong to knows best which ones plainly show it.
    const name = words.find((w) => starts(w.text, want) && [...hits].filter((i) => w.ids.has(cat.items[i].id)).length > hits.size / 2)
    land(want, (_, i) => hits.has(i), name?.first ?? new Set([...hits].filter((i, k) => k < hits.size / 3 || says(cat.items[i], want)).map((i) => cat.items[i].id)))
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
  useEffect(() => setGoing(null), [by.value])
  const choose = (w: typeof WAYS[number]) => { if (grab.current.moved) return void (grab.current.moved = false); setGoing(bindBy(cat, w.id) && w.id !== by.value ? w.id : null) }
  const at = going ?? by.value
  const nav = NAV.value, corner = cornered(nav), [ways, setWays] = useState(false), dock = useRef<HTMLElement | null>(null)
  // Only words on the page have no glass under them. What you type in always does.
  s.glass.bare = new Set(nav ? [...(nav > 1 ? ['main' as const] : []), ...(nav !== 1 && !asking && !set ? ['find' as const] : []), ...(nav !== 1 ? ['play' as const] : [])] : [])
  useEffect(() => {
    if (!ways) return
    const off = (e: PointerEvent) => { if (!dock.current?.contains(e.target as Node)) setWays(false) }
    addEventListener('pointerdown', off, true)
    return () => removeEventListener('pointerdown', off, true)
  }, [ways])
  const field = <label class="find" ref={look as never}><Icon.Search /><input ref={input} value={text} placeholder={words[took]?.text ?? 'Search'} aria-label="Search for a name, a place, a year, or something in the picture" spellcheck={false} autocomplete="off" enterkeyhint="search"
    onInput={(e) => type(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') enter(); if (e.key === 'Escape') { if (text) type(''); else s.settle(); e.stopPropagation() } }} />
    <button aria-label={text ? 'Clear' : 'Put them back'} onClick={(e) => { e.preventDefault(); if (text) { type(''); input.current?.focus() } else s.settle() }}><Icon.Close /></button></label>
  const chip = set && <div class="find set" ref={look as never}><button class="what" onClick={() => s.throwUp()} aria-label={`Showing ${set.label}. Search for something else`}><span>{set.label}</span></button><button aria-label="Show everything again" onClick={() => widen(cat)}><Icon.Close /></button></div>
  const search = <button class="find" ref={(corner ? look : undefined) as never} onClick={() => s.throwUp()} aria-label="Search"><Icon.Search /><span>Search</span></button>
  const four = <div class="bar" ref={main as never} role="group" aria-label="Books by"
    onPointerDown={(e) => { if (e.button || nav === 3) return; grab.current = { x: e.clientX, on: true, moved: false, id: e.pointerId } }}
    onPointerMove={(e) => {
      const g = grab.current
      if (!g.on) return
      if (!g.moved && Math.abs(e.clientX - g.x) > 5) { g.moved = true; e.currentTarget.setPointerCapture(e.pointerId); if (!asking) s.throwUp(false) }
      if (g.moved) { s.glass.hold = e.clientX; s.glass.chosen = under(e.clientX); s.wake() }
    }}
    onPointerUp={(e) => drop(e, true)} onPointerCancel={(e) => drop(e, false)}>
    {WAYS.map((w) => <button key={w.id} data-way={w.id} data-word="1" aria-pressed={at === w.id} onClick={() => { choose(w); setWays(false) }}>{w.one}</button>)}
  </div>
  const start = <button class="play" ref={go as never} aria-label="Sit back and let it play" onClick={() => play()}><Icon.Play /><span>Play</span></button>
  const shut = level.value >= 0.5 && !asking
  const marbles = <>
      <div class={'marbles' + (asking ? ' on' : '')} inert={!asking} role="group" aria-label="People, occasions and places">
        {balls.map((m, k) => words[k] && <button key={words[k].text + k} ref={(el) => { m.el = el }} style={{ '--r': `${m.r}px` }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') { m.hot = true; s.wake() } }} onPointerLeave={() => { m.hot = false; s.wake() }} onFocus={() => { m.hot = true; s.wake() }} onBlur={() => { m.hot = false; s.wake() }}
          onClick={() => pick(k)}><span class={words[k].kind ? '' : 'who'}>{words[k].text.replace(/^(New|San|St\.?) /, '$1\u00a0')}</span></button>)}
      </div>
      {asking && <div class="also">
        <p role="status" class={n > 0 ? 'sr' : ''}>{n < 0 ? '' : n ? `${n.toLocaleString()} ${n === 1 ? 'picture' : 'pictures'}` : 'Nothing matches that yet'}</p>
        {n > 0 && took < 0 && <button class="bring" onClick={enter}>{n === 1 ? 'Show This Picture' : `Show These ${n.toLocaleString()} Pictures`}</button>}
      </div>}
  </>
  if (nav) return (
    <>
      {(corner || asking || set) && <div class={'corner' + (asking ? ' asking' : '')} ref={(el) => s.glass.setCorner(el)} inert={shut} onPointerDownCapture={(e) => { mouse.current = e.pointerType === 'mouse' }}>
        {asking ? field : <>{chip || search}{corner && start}</>}
      </div>}
      {!asking && <nav ref={(el) => { dock.current = el; s.glass.setDock(el) }} inert={shut} class={'dock' + (ways ? ' ways' : '')} aria-label="Choose what to look at, and which books it's in" onPointerDownCapture={(e) => { mouse.current = e.pointerType === 'mouse' }}>
        {corner ? four : nav === 3
          ? <>{search}{ways && four}<button class="way" aria-expanded={ways} aria-label={`By ${WAYS.find((w) => w.id === at)!.one}. Choose another way`} onClick={() => setWays(!ways)}><span>{WAYS.find((w) => w.id === at)!.one}</span><Icon.Open /></button>{start}</>
          : <>{search}{four}{start}</>}
      </nav>}
      {marbles}
    </>
  )
  return (
    <>
      <nav ref={(el) => s.glass.setDock(el)} inert={level.value >= 0.5 && !asking} class={'dock' + (asking ? ' asking' : '')} aria-label="Choose what to look at, and which books it's in" onPointerDownCapture={(e) => { mouse.current = e.pointerType === 'mouse' }}>
        {asking
          ? <label class="find" ref={look as never}><Icon.Search /><input ref={input} value={text} placeholder={words[took]?.text ?? 'Search'} aria-label="Search for a name, a place, a year, or something in the picture" spellcheck={false} autocomplete="off" enterkeyhint="search"
              onInput={(e) => type(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') enter(); if (e.key === 'Escape') { if (text) type(''); else s.settle(); e.stopPropagation() } }} />
              <button aria-label={text ? 'Clear' : 'Put them back'} onClick={(e) => { e.preventDefault(); if (text) { type(''); input.current?.focus() } else s.settle() }}><Icon.Close /></button></label>
          : set
            ? <div class="find set" ref={look as never}><button class="what" onClick={() => s.throwUp()} aria-label={`Showing ${set.label}. Search for something else`}><Icon.Search /><span>{set.label}</span></button><button aria-label="Show everything again" onClick={() => widen(cat)}><Icon.Close /></button></div>
            : <button class="find" ref={look as never} onClick={() => s.throwUp()} aria-label="Search"><Icon.Search /><span>Search</span></button>}
        <div class="bar" ref={main as never} role="group" aria-label="Books by"
          onPointerDown={(e) => { if (e.button) return; grab.current = { x: e.clientX, on: true, moved: false, id: e.pointerId } }}
          onPointerMove={(e) => {
            const g = grab.current
            if (!g.on) return
            if (!g.moved && Math.abs(e.clientX - g.x) > 5) { g.moved = true; e.currentTarget.setPointerCapture(e.pointerId); if (!asking) s.throwUp(false) }
            if (g.moved) { s.glass.hold = e.clientX; s.glass.chosen = under(e.clientX); s.wake() }
          }}
          onPointerUp={(e) => drop(e, true)} onPointerCancel={(e) => drop(e, false)}>
          {WAYS.map((w) => <button key={w.id} data-way={w.id} data-word="1" aria-pressed={at === w.id} onClick={() => choose(w)}>{w.one}</button>)}
        </div>
        <button class="play" ref={go as never} aria-label="Sit back and let it play" onClick={() => play()}><Icon.Play /><span>Play</span></button>
      </nav>
      {marbles}
    </>
  )
}
