// Getting around without a menu. Everything here does one thing: throws the pictures up, and says which books they come down in.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { computed, signal } from '@preact/signals'
import type { Catalog } from '../core/types.ts'
import { NAME, by, intro, level, live, narrowed, open, panel, searching, tab, type Way } from './store.ts'
import { WAYS, bindBy, bindOnly, light, narrow, openTab, widen } from './views.ts'
import { buildIndex, find } from './find.ts'
import { nameOf } from './people.ts'
import { showable } from './groups.ts'
import { play } from './play.ts'
import * as Icon from './icons.tsx'

export type Kind = 'air' | 'say' | 'ribbons'
const asked = new URLSearchParams(location.search).get('nav')
export const NAV: Kind = asked === 'say' || asked === 'ribbons' ? asked : 'air'
/** Looking for something, from the keyboard or anywhere else. */
export function seek() {
  const s = live.space!
  if (NAV === 'ribbons' || s.z.to > 0.5 || tab.value !== 'time') return void (searching.value = true)
  if (NAV === 'say') return document.querySelector<HTMLInputElement>('.say input')?.focus()
  typing.value = true
  if (up.value) document.querySelector<HTMLInputElement>('.eye input')?.focus(); else s.throwUp()
}
/** How much of the wall each one needs over the columns. */
export const HEAD = { air: 22, say: innerWidth < 700 ? 44 : 34, ribbons: innerWidth < 700 ? 96 : 128 }[NAV]
export const up = signal(false)
const atHome = computed(() => level.value < 0.5 && open.value < 0 && tab.value === 'time' && !intro.value)

export function Nav({ cat }: { cat: Catalog }) {
  if (!atHome.value) return null
  return <>{NAV === 'say' ? <Say cat={cat} /> : NAV === 'ribbons' ? <Ribbons cat={cat} /> : <Air cat={cat} />}</>
}

/** People, traditions and places worth offering, in the words the library uses. */
function useWords(cat: Catalog) {
  return useMemo(() => {
    const books = (l: { label: string; items: string[] }[] | undefined, n: number) => [...(l ?? [])].sort((a, b) => b.items.length - a.items.length).slice(0, n).map((x) => ({ text: x.label.replace(/^The /, 'the '), ids: new Set(x.items) }))
    const who = [...cat.people].sort((a, b) => Number(!!b.name) - Number(!!a.name) || b.faces.length - a.faces.length).slice(0, 5).map((p) => ({ text: nameOf(p).replace(/^The /, 'the '), ids: new Set(p.faces.map((f) => f.item)) }))
    return [...who, ...books(cat.traditions, 5), ...books(cat.places, 4)]
  }, [cat])
}

/** One: the name of the family is the only thing on the wall. Touch it, or pull back, and everything goes up with the choices in the middle. */
export const typing = signal(false)
function Air({ cat }: { cat: Catalog }) {
  const set = narrowed.value, index = useMemo(() => buildIndex(cat), [cat]), words = useWords(cat)
  const [q, setQ] = useState(''), [n, setN] = useState(-1), input = useRef<HTMLInputElement>(null), later = useRef(0), pick = useRef<Set<string> | null>(null)
  const keep = () => { const ids = pick.current, hits = ids ? null : find(index, q, false); return (it: { id: string }, i: number) => (ids ? ids.has(it.id) : hits!.has(i)) }
  // Every time they go up it starts from what's in the books now.
  useEffect(() => { if (up.value) { setQ(''); setN(-1); pick.current = null; if (typing.value) setTimeout(() => input.current?.focus(), 420) } else { typing.value = false; light(cat, null) } }, [up.value])
  const type = (v: string, ids: Set<string> | null = null) => {
    setQ(v)
    pick.current = ids
    clearTimeout(later.current)
    if (!v.trim()) { setN(-1); return void light(cat, null) }
    later.current = window.setTimeout(() => { const hits = ids ? null : find(index, v, false); setN(light(cat, (it, i) => (ids ? ids.has(it.id) : hits!.has(i)))) }, ids ? 0 : 130)
  }
  const choose = (w: Way) => { input.current?.blur(); if (q.trim() && n > 0) bindOnly(cat, w, q.trim(), keep()); else if (set) bindOnly(cat, w, '', null); else bindBy(cat, w) }
  const [tips, setTips] = useState(false)
  return (
    <>
      <button class="headline" aria-expanded={up.value} onClick={() => (up.value ? live.space!.settle() : live.space!.throwUp())} data-up={up.value ? '' : undefined}>
        <span class="family">{NAME.value}</span>
        <span class="how">{set ? `${set.label}, ` : ''}by {by.value}<i aria-hidden="true" /></span>
      </button>
      {set && !up.value && <button class="headline-all" onClick={() => widen(cat)}>Put everything back</button>}
      <div class={'eye' + (up.value ? ' on' : '') + (tips && !q ? ' tips' : '')} inert={!up.value} role="group" aria-label="Choose what to look at, and which books it comes down in">
        <label class="put">Put <span class="slot"><span class="ghost" aria-hidden="true">{q || 'everything'}</span>
          <input ref={input} value={q} placeholder="everything" spellcheck={false} autocomplete="off" aria-label="What to look at. Type a name, a place, a year or anything in the picture"
            onFocus={() => setTips(true)} onBlur={() => setTimeout(() => setTips(false), 160)}
            onInput={(e) => type(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') choose(by.value); if (e.key === 'Escape') { if (q) type(''); else { e.currentTarget.blur(); live.space!.settle() } e.stopPropagation() } }} /></span> in books by</label>
        <div class="way-list">
          {WAYS.map((w, k) => <button key={w.id} class="big" style={{ '--n': k }} aria-current={by.value === w.id ? 'true' : undefined} onClick={() => choose(w.id)}>{w.one}</button>)}
        </div>
        {tips && !q ? <div class="try">{words.map((w) => <button key={w.text} onPointerDown={(e) => { e.preventDefault(); type(w.text, w.ids) }}>{w.text}</button>)}</div> : null}
        <p class="count" role="status">{q.trim() ? n > 0 ? `${n.toLocaleString()} ${n === 1 ? 'picture' : 'pictures'}` : n === 0 ? 'Nothing matches that yet' : '' : ''}</p>
        <div class="small" style={{ '--n': 4 }}>
          <button onClick={() => { live.space!.settle(); play() }}>Just play</button>
          <button onClick={() => openTab(cat, 'age')}>Same age, side by side</button>
          <button onClick={() => { live.space!.settle(); panel.value = 'about' }}>About these</button>
        </div>
      </div>
    </>
  )
}

/** Two: one sentence, and you change its words. */
function Say({ cat }: { cat: Catalog }) {
  const index = useMemo(() => buildIndex(cat), [cat])
  const [q, setQ] = useState(narrowed.value?.label ?? ''), [on, setOn] = useState<null | 'what' | 'by'>(null), [none, setNone] = useState(false)
  const input = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null), size = useRef<HTMLSpanElement>(null)
  const words = useWords(cat)
  const all = useMemo(() => cat.items.map((it) => showable(it)), [cat])
  const take = (text: string, ids?: Set<string>) => {
    setQ(text)
    if (!text.trim()) { setNone(false); return void (narrowed.value && widen(cat)) }
    const hits = ids ? null : find(index, text, false)
    setNone(!narrow(cat, text.trim(), (it, i) => all[i] && (ids ? ids.has(it.id) : hits!.has(i))))
  }
  const later = useRef(0)
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOn(null) }
    addEventListener('pointerdown', away, true)
    return () => removeEventListener('pointerdown', away, true)
  }, [])
  const like = q.trim().toLowerCase(), offer = on === 'what' ? words.filter((w) => !like || narrowed.value?.label === q || w.text.toLowerCase().includes(like)).slice(0, 14) : []
  return (
    <div class={'say' + (on ? ' on' : '')} ref={root} onKeyDown={(e) => { if (e.key === 'Escape') { setOn(null); input.current?.blur(); e.stopPropagation() } }}>
      <p class="line">
        <span>Show me </span>
        <span class="slot what">
          <span class="ghost" ref={size} aria-hidden="true">{q || 'everything'}</span>
          <input ref={input} value={q} placeholder="everything" aria-label="What to show. Type a name, a place, a year or anything in the picture" spellcheck={false} autocomplete="off"
            onFocus={() => setOn('what')}
            onInput={(e) => { const v = e.currentTarget.value; setQ(v); clearTimeout(later.current); later.current = window.setTimeout(() => take(v), 180) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { take(q); setOn(null); e.currentTarget.blur() } }} />
        </span>
        <span> by </span>
        <button class="slot" aria-expanded={on === 'by'} onClick={() => setOn(on === 'by' ? null : 'by')}>{by.value}</button>
        <button class="then" onClick={() => play()} aria-label="Play"><Icon.Play /></button>
      </p>
      {none && q && <p class="offer"><span>Nothing matches that yet.</span></p>}
      {on === 'what' && !none && <p class="offer">{q && <button onClick={() => { take(''); setOn(null) }}>everything</button>}{offer.map((w) => <button key={w.text} onClick={() => { take(w.text, w.ids); setOn(null) }}>{w.text}</button>)}{!q && <span>or type anything</span>}</p>}
      {on === 'by' && <p class="offer">{WAYS.filter((w) => w.id !== by.value).map((w) => <button key={w.id} onClick={() => { setOn(null); bindBy(cat, w.id) }}>{w.one}</button>)}<button onClick={() => openTab(cat, 'age')}>age, side by side</button></p>}
    </div>
  )
}

/** Three: silk ribbons hang from the top of the room, like the ones in the books. Pull one. */
const PULL = 84
function Ribbons({ cat }: { cat: Catalog }) {
  const inks: Record<string, [string, string]> = { year: ['#22395a', '#fff'], person: ['#6d2430', '#fbeadb'], place: ['#1f4537', '#f3e6c6'], tradition: ['#b98f4a', '#1c2b42'], find: ['#adc5cf', '#1b2f4c'], play: ['#dcb7ae', '#5a1c2a'] }
  return (
    <>
      <h1 class="headline still"><span class="family">{NAME.value}</span></h1>
      <div class="ribbons" role="group" aria-label="Pull a ribbon to put the pictures in other books">
        {WAYS.map((w, k) => <Ribbon key={w.id} text={`by ${w.one}`} ink={inks[w.id]} on={by.value === w.id} n={k} pull={() => bindBy(cat, w.id)} />)}
        <Ribbon text="find" ink={inks.find} on={searching.value} n={4} slim pull={() => (searching.value = true)} />
        <Ribbon text="play" ink={inks.play} on={false} n={5} slim pull={() => play()} />
      </div>
    </>
  )
}
function Ribbon({ text, ink, on, n, slim, pull }: { text: string; ink: [string, string]; on: boolean; n: number; slim?: boolean; pull: () => void }) {
  const path = useRef<SVGPathElement>(null), shine = useRef<SVGPathElement>(null), label = useRef<HTMLSpanElement>(null), st = useRef({ len: 0, v: 0, x: 0, xv: 0, held: false, y0: 0, x0: 0, dy: 0, dx: 0, raf: 0, over: false, done: false })
  const W = slim ? 34 : 42, rest = (slim ? 92 : 136) + (on ? 46 : 0)
  const goal = useRef(rest); goal.current = rest
  useEffect(() => {
    const s = st.current
    if (!s.len) s.len = rest - 60
    let last = performance.now()
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches
    const step = (t: number) => {
      const dt = Math.min(0.033, (t - last) / 1000); last = t
      const to = s.held ? goal.current + Math.max(-20, s.dy * (s.dy > PULL ? 0.55 : 0.92) + (s.dy > PULL ? PULL * 0.37 : 0)) : goal.current + (s.over ? 14 : 0)
      const bend = s.held ? s.dx * 0.5 : quiet ? 0 : Math.sin(t / 1300 + n * 1.7) * 2.6
      if (quiet && !s.held) { s.len = to; s.x = 0 } else {
        s.v += ((to - s.len) * (s.held ? 900 : 190) - s.v * (s.held ? 52 : 15)) * dt; s.len += s.v * dt
        s.xv += ((bend - s.x) * 70 - s.xv * 7) * dt; s.x += s.xv * dt
      }
      const L = s.len, x = s.x, c = `C0 ${L * 0.34} ${x * 1.4} ${L * 0.6} ${x} ${L}`, back = `C${W + x * 1.4} ${L * 0.6} ${W} ${L * 0.34} ${W} 0`
      path.current?.setAttribute('d', `M0 0${c}L${x + W / 2} ${L - W * 0.36}L${x + W} ${L}${back}Z`)
      shine.current?.setAttribute('d', `M${W * 0.16} 0C${W * 0.16} ${L * 0.34} ${W * 0.16 + x * 1.4} ${L * 0.6} ${W * 0.16 + x} ${L - 6}L${W * 0.42 + x} ${L - W * 0.3}C${W * 0.42 + x * 1.4} ${L * 0.6} ${W * 0.42} ${L * 0.34} ${W * 0.42} 0Z`)
      if (label.current) label.current.style.transform = `translate(${(x * 0.9).toFixed(1)}px,${(L - W * 0.5).toFixed(1)}px) rotate(-90deg)`
      s.raf = requestAnimationFrame(step)
    }
    s.raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(s.raf)
  }, [])
  const s = st.current
  return (
    <button class={'ribbon' + (on ? ' on' : '')} style={{ width: `${W}px`, color: ink[1] }} aria-pressed={on}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); Object.assign(s, { held: true, done: false, y0: e.clientY, x0: e.clientX, dx: 0, dy: 0 }) }}
      onPointerMove={(e) => { if (s.held) { s.dy = e.clientY - s.y0; s.dx = e.clientX - s.x0 } }}
      onPointerEnter={(e) => { s.over = e.pointerType === 'mouse' }} onPointerLeave={() => { s.over = false }}
      onPointerUp={() => { if (!s.held) return; s.held = false; s.done = s.dy > 8; if (s.dy > PULL * 0.6) pull() }}
      onPointerCancel={() => { s.held = false }}
      onClick={() => { if (s.done) return void (s.done = false); s.v += 900; pull() }}>
      <svg width={W} height="420" aria-hidden="true"><path ref={path} fill={ink[0]} /><path ref={shine} fill="#fff" opacity="0.13" /></svg>
      <span ref={label}>{text}</span>
    </button>
  )
}
