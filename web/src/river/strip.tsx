// The whole life along the bottom. Grab it anywhere to go there.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { mediaUrl } from '../core/catalog.ts'
import { bend, clamp, lerp, meant, smooth, Spring } from '../core/spring.ts'
import { among, swell } from './swell.ts'
import { titleOf, when } from './groups.ts'
import { clothOf } from '../core/look.ts'
import type { Space, Frame } from './space.ts'
import { live } from './store.ts'

interface Mark { id: string; label: string; x: number; w: number }
/** What fits on a tab. A year can be its last two numbers, as people say it. A name is whole or not there, and on a phone only the tab you're at has room for one. */
const YEAR = /^\d{4}$/
const brief = (m: Mark, tight: boolean) => (YEAR.test(m.label) ? (!tight ? m.label : m.w > 15 ? m.label.slice(2) : '') : innerWidth >= 700 && m.w >= m.label.length * 7.5 + 6 ? m.label : '')
/** The tab you're at says its whole name, and the others move over to make room for it. */
const wide = (m: Mark, tight: boolean) => (brief(m, tight) === m.label ? m.w : Math.max(m.w, YEAR.test(m.label) ? 38 : Math.min(innerWidth * 0.5, m.label.length * 8 + 16)))

/** How far a press can wander and still be a press. A fingertip rolls as it lifts, a mouse doesn't. */
const SLOP = { touch: 14, other: 4 }

export interface StripHandle { draw(f: Frame): void; layout(): void }

export function Strip({ cat, handle }: { cat: Catalog; handle: { current: StripHandle | null } }) {
  const root = useRef<HTMLDivElement>(null)
  const win = useRef<HTMLDivElement>(null)
  const years = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [marks, setMarks] = useState<{ id: string; label: string; x: number; w: number }[]>([])
  const [over, setOver] = useState<number | null>(null)
  const [here, setHere] = useState(-1), last = useRef(-1)
  /** The tab that has room for its whole name. While you drag, it stays the one it was, so nothing slides about under your finger. */
  const [big, setBig] = useState(-1), tabs = useRef<{ from: number[]; to: number[] }>({ from: [], to: [] })
  const down = useRef(false)
  /** Where the press started and the tab it's on, until it turns into a drag. A press that never moves opens that tab. */
  const press = useRef<{ x: number; tab: number } | null>(null)
  /** The tab a finger's on. A finger covers what it's on, so its cover and its name show large above it, until it lifts. */
  const [aim, setAim] = useState(-1), aimed = useRef(0)
  if (aim >= 0) aimed.current = aim
  /** The row grows under a finger and settles when it lifts. `slip` is how far the growth is from the finger, for a press that was meant for the tab next door. */
  const row = useRef({ grown: new Spring(0, 0.3), x: 0, tab: -1, slip: 0, rest: -1, frame: 0, t: 0, drawn: [] as number[], full: null as ReturnType<typeof swell> | null })
  const cover = useRef<HTMLDivElement>(null), name = useRef<HTMLElement>(null), half = useRef(0)
  /** Every cover is fetched as soon as there's a row to slide along, so none is ever waited for. */
  const [covers, setCovers] = useState(false)
  /** The tab that was opened, until it's reached. It stays up the whole way, so the row holds still for the next press. */
  const bound = useRef({ tab: -1, until: 0 })

  useEffect(() => {
    handle.current = {
      layout() {
        const s = live.space!
        setMarks(s.stripMarks.map((m) => ({ ...m })))
      },
      draw(f) {
        const [x, , w] = f.strip
        const mid = x + ((f.window[0] + f.window[1]) / 2) * w, drawn = (v: number) => bend(x + v * w, tabs.current.from, tabs.current.to), a = drawn(f.window[0]), b = drawn(f.window[1])
        const el = win.current!
        const on = clamp((f.z - 0.4) * 2, 0, 1) * (1 - smooth(3.2, 3.7, f.z))
        root.current!.inert = on < 0.5
        if (on > 0.5 && navigator.maxTouchPoints > 0) setCovers(true)
        root.current!.style.opacity = String(on * live.space!.chrome.x)
        root.current!.style.pointerEvents = on > 0.5 && live.space!.chrome.x > 0.4 ? 'auto' : 'none'
        const width = Math.max(6, b - a)
        el.style.transform = `translate3d(${((a + b) / 2 - width / 2).toFixed(1)}px,0,0)`
        el.style.width = `${width.toFixed(1)}px`
        el.classList.toggle('thin', width < 9)
        const under = live.space!.stripMarks.findIndex((m) => mid >= m.x && mid < m.x + m.w), to = bound.current
        if (to.tab === under || performance.now() > to.until || down.current) to.tab = -1
        const now = to.tab >= 0 ? to.tab : under
        if (now >= 0 && now !== last.current) setHere((last.current = now))
        if (now >= 0 && !down.current && !press.current && !row.current.frame) setBig(now)
        if (down.current) root.current!.setAttribute('aria-valuenow', String(Math.round(((f.window[0] + f.window[1]) / 2) * 100)))
        root.current!.setAttribute('aria-valuetext', when(titleOf(cat, cat.items[f.center], f.center), cat.items[f.center].d, cat.items[f.center].conf))
      },
    }
  }, [cat])

  const space = () => live.space as Space
  /** Where that would be if every tab had its own width. */
  const at = (e: PointerEvent) => bend(e.clientX, tabs.current.to, tabs.current.from)
  const p = (e: PointerEvent) => {
    const w = innerWidth < 700 ? 16 : 40
    return clamp((at(e) - w) / (innerWidth - w * 2), 0, 1)
  }
  const show = (e: PointerEvent) => {
    const i = space().stripItem(p(e))
    setOver(i)
    const half = 78
    bubble.current!.style.transform = `translate3d(${clamp(e.clientX, half + 12, innerWidth - half - 12)}px,0,0)`
  }
  /** One frame of the row, straight from where the finger is now. */
  const paint = (t: number) => {
    const r = row.current, { to } = tabs.current, el = years.current, dt = Math.min(0.05, (t - r.t) / 1000), held = r.tab >= 0
    r.t = t
    const moving = r.grown.step(dt), g = r.grown.x
    if (!el || el.children.length * 2 !== to.length) return void (r.frame = 0)
    if (held || moving) {
      if (!press.current) r.slip = Math.abs(r.slip) < 0.004 ? 0 : r.slip * Math.exp(-dt * 24)
      // Once it has lifted, the row settles from exactly how it was, whatever the row does next.
      const s = held || !r.full ? swell(to, r.x, among(to, r.x) + r.slip) : r.full
      r.full = s
      r.drawn = to.map((v, n) => lerp(v, s.spans[n], g))
      el.classList.add('grown')
      for (let n = 0; n < s.near.length; n++) {
        const { style } = el.children[n] as HTMLElement, up = n === r.rest ? 1 : 0
        style.setProperty('--x', `${r.drawn[n * 2].toFixed(2)}px`)
        style.setProperty('--w', `${(r.drawn[n * 2 + 1] - r.drawn[n * 2]).toFixed(2)}px`)
        // Squeezed, a year is written smaller, so both its numbers still fit.
        style.setProperty('--s', `${clamp(r.drawn[n * 2 + 1] - r.drawn[n * 2] - 4, 10, 17).toFixed(1)}px`)
        style.setProperty('--h', `${lerp(32 + 4 * up, 32 + 30 * s.near[n], g).toFixed(2)}px`)
        style.setProperty('--up', `${(-4 * up * (1 - g)).toFixed(2)}px`)
      }
      return void (r.frame = requestAnimationFrame(paint))
    }
    // Settled: the same places the page would give them, so the next change starts from there.
    r.frame = 0
    r.drawn = []
    r.full = null
    for (let n = 0; n * 2 < to.length; n++) { const { style } = el.children[n] as HTMLElement; style.setProperty('--x', `${to[n * 2].toFixed(1)}px`); style.setProperty('--w', `${(to[n * 2 + 1] - to[n * 2]).toFixed(1)}px`) }
    el.classList.remove('grown')
    if (last.current >= 0) setBig(last.current)
  }
  const follow = (x: number) => {
    const r = row.current
    r.x = x
    cover.current!.style.transform = `translate3d(${clamp(x, 80, innerWidth - 80)}px,0,0)`
    place()
  }
  const place = () => { const x = Math.min(half.current + 14, innerWidth / 2); name.current!.style.transform = `translate3d(${clamp(row.current.x, x, innerWidth - x)}px,0,0) translateX(-50%)` }
  // A long name takes more room, so it stops sooner at the edge.
  useLayoutEffect(() => { if (aim >= 0) { half.current = name.current!.offsetWidth / 2; place() } }, [aim])
  useEffect(() => () => cancelAnimationFrame(row.current.frame), [])
  const touch = (x: number, tab: number) => {
    const r = row.current, at = among(tabs.current.to, x)
    r.tab = tab
    r.slip = clamp(at, tab, tab + 0.999) - at
    follow(x)
    setAim(tab)
    if (space().reduced) return
    if (!r.frame) { r.rest = here; r.t = performance.now(); r.frame = requestAnimationFrame(paint) }
    r.grown.response = 0.3
    r.grown.to = 1
  }
  const lift = (tab: number) => {
    const r = row.current
    if (r.tab < 0) return
    r.tab = -1
    r.grown.response = 0.46
    r.grown.to = 0
    // It's all the way up, or nearly, so what it settles into can change without a jump.
    if (tab >= 0 && r.grown.x > 0.97) { r.rest = tab; setBig(tab) }
    setAim(-1)
  }
  const tight = marks.some((m) => m.w < 36)
  const it = over === null ? null : cat.items[over]
  const me = marks[big], grown = me ? wide(me, tight) : 0, first = marks[0]?.x ?? 0, end = marks.length ? marks[marks.length - 1].x + marks[marks.length - 1].w : 0
  const squeeze = me ? (end - first - grown) / Math.max(1, end - first - me.w) : 1
  const shift = (m: Mark, n: number) => (me && n > big ? end - (end - m.x) * squeeze : first + (m.x - first) * squeeze)
  const size = (m: Mark, n: number) => (n === big ? grown : m.w * squeeze)
  tabs.current = { from: marks.flatMap((m) => [m.x, m.x + m.w]), to: marks.flatMap((m, n) => [shift(m, n), shift(m, n) + size(m, n)]) }
  return (
    <div class="strip" ref={root} role="slider" tabIndex={0} aria-label="Move through time" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const finger = e.pointerType === 'touch', tab = meant(e.clientX, row.current.drawn.length ? row.current.drawn : tabs.current.to, here); press.current = { x: e.clientX, tab }; space().onInput(); if (finger) touch(e.clientX, tab); else show(e) }}
      onPointerMove={(e) => {
        if (press.current && Math.abs(e.clientX - press.current.x) > (e.pointerType === 'touch' ? SLOP.touch : SLOP.other)) { press.current = null; down.current = true }
        if (e.pointerType !== 'touch') show(e)
        else if (row.current.tab < 0) return
        else {
          // While it could still be a tap, it's on the tab that was touched. After that it's on whatever's under it.
          if (press.current) { const at = among(tabs.current.to, e.clientX); row.current.slip = clamp(at, press.current.tab, press.current.tab + 0.999) - at } else setAim((row.current.tab = Math.floor(among(tabs.current.to, e.clientX))))
          follow(e.clientX)
        }
        if (down.current) space().scrub(p(e))
      }}
      onPointerUp={(e) => {
        if (press.current) {
          const k = press.current.tab
          press.current = null
          lift(k)
          setOver(null)
          bound.current = { tab: k, until: performance.now() + 1200 }
          return space().openYear(k)
        }
        lift(row.current.tab)
        down.current = false
        space().scrubEnd()
      }}
      onPointerCancel={() => { press.current = null; lift(-1); setOver(null); if (down.current) { down.current = false; space().scrubEnd() } }}
      onPointerLeave={() => { if (!down.current) setOver(null) }}
      onKeyDown={(e) => {
        const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 12, PageDown: -12 }[e.key]
        if (!d) return
        e.preventDefault()
        e.stopPropagation()
        const s = space()
        const g = clamp(s.groupOf[s.centerItem()] + d, 0, s.groups.length - 1)
        s.travel(s.groups[g].hero)
      }}>
      <div class={'strip-veil' + (aim >= 0 ? ' on' : '')} />
      <div class="strip-window" ref={win} />
      <div class="strip-years" ref={years}>{marks.map((m, n) => { const c = clothOf(m.id), on = n === (aim >= 0 ? aim : here); return <span key={m.id + m.x} class={on ? 'here' : ''} style={{ '--x': `${shift(m, n).toFixed(1)}px`, '--w': `${size(m, n).toFixed(1)}px`, '--cloth': c.base, '--foil': c.foil }}>{aim >= 0 ? (YEAR.test(m.label) ? (n === aim && !live.space?.reduced ? m.label : brief(m, tight)) : '') : n === big ? m.label : brief(m, tight)}</span> })}</div>
      <div class={'strip-bubble' + (it ? ' on' : '')} ref={bubble}>
        {it && <div><img src={mediaUrl(it, 's')} alt="" style={it.rot ? { transform: `rotate(${it.rot}deg)` } : undefined} /><b>{when(titleOf(cat, it, cat.items.indexOf(it)), it.d, it.conf)}</b></div>}
      </div>
      <div class={'strip-over' + (aim >= 0 ? ' on' : '')} aria-hidden="true">
        <div class="strip-covers" ref={cover}>{covers && marks.map((m, n) => {
          const i = live.space?.frontAt(n), front = i === undefined ? null : cat.items[i]
          // Its cloth is there from the start, so even a picture that's late has a cover to land on.
          return front && <span key={m.id} class={n === aimed.current ? 'on' : ''} style={{ background: clothOf(m.id).base }}><img src={mediaUrl(front, 's')} alt="" decoding="sync" class={(front.rot ?? 0) % 180 ? 'side' : ''} style={front.rot ? { transform: `rotate(${front.rot}deg)` } : { objectPosition: `${(front.fx ?? 0.5) * 100}% ${(front.fy ?? 0.5) * 100}%` }} onLoad={(e) => void e.currentTarget.decode().catch(() => {})} /></span>
        })}</div>
        <b ref={name}>{marks[aimed.current]?.label}</b>
      </div>
    </div>
  )
}
