// The whole life along the bottom. Grab it anywhere to go there.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { mediaUrl } from '../core/catalog.ts'
import { bend, clamp, meant, smooth } from '../core/spring.ts'
import { titleOf, when } from './groups.ts'
import { clothOf } from '../core/look.ts'
import type { Space, Frame } from './space.ts'
import { live } from './store.ts'
import { narrow } from '../core/size.ts'

interface Mark { id: string; label: string; x: number; w: number }
/** What fits on a tab. A year can be its last two numbers, as people say it. A name is whole or not there, and on a phone only the tab you're at has room for one. */
const YEAR = /^\d{4}$/
const brief = (m: Mark, tight: boolean) => (YEAR.test(m.label) ? (!tight ? m.label : m.w > 15 ? m.label.slice(2) : '') : !narrow() && m.w >= m.label.length * 7.5 + 6 ? m.label : '')
/** The tab you're at says its whole name, and the others move over to make room for it. */
const wide = (m: Mark, tight: boolean) => (brief(m, tight) === m.label ? m.w : Math.max(m.w, YEAR.test(m.label) ? 38 : Math.min(innerWidth * 0.5, m.label.length * 8 + 16)))

/** A tab with no room for its name has its cover picture instead, so you can tell whose it is. The same part of it that's in the cover's window. */
function Face({ cat, n, w }: { cat: Catalog; n: number; w: number }) {
  const s = live.space!, i = s.frontAt(n)
  if (i === undefined || w < 10) return null
  const it = cat.items[i], [l, t, r, b] = s.cropOf(i) ?? [0, 0, 0, 0], a = it.w / it.h, W = w - 4, H = FACE, tall = Math.max(H / (1 - t - b), W / a / (1 - l - r)), wide = tall * a
  const x = l * wide + (wide * (1 - l - r) - W) / 2, y = t * tall + (tall * (1 - t - b) - H) / 2
  return <i class="face-of" style={{ backgroundImage: `url("${mediaUrl(it, 's')}")`, backgroundSize: `${wide.toFixed(1)}px ${tall.toFixed(1)}px`, backgroundPosition: `${(-x).toFixed(1)}px ${(-y).toFixed(1)}px` }} />
}
const FACE = 36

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
  /** A finger covers what it's on, so the tab it's on stands up and its album shows above it, until it lifts. */
  const [aim, setAim] = useState(-1)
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
        if (now >= 0 && !down.current && !press.current) setBig(now)
        if (down.current) root.current!.setAttribute('aria-valuenow', String(Math.round(((f.window[0] + f.window[1]) / 2) * 100)))
        root.current!.setAttribute('aria-valuetext', when(titleOf(cat, cat.items[f.center], f.center), cat.items[f.center].d, cat.items[f.center].conf))
      },
    }
  }, [cat])

  const space = () => live.space as Space
  /** Where that would be if every tab had its own width. */
  const at = (e: PointerEvent) => bend(e.clientX, tabs.current.to, tabs.current.from)
  const p = (e: PointerEvent) => {
    const w = narrow() ? 16 : 40
    return clamp((at(e) - w) / (innerWidth - w * 2), 0, 1)
  }
  const show = (e: PointerEvent) => {
    const i = space().stripItem(p(e))
    setOver(i)
    const half = 78
    bubble.current!.style.transform = `translate3d(${clamp(e.clientX, half + 12, innerWidth - half - 12)}px,0,0)`
  }
  const tight = marks.some((m) => m.w < 36), faces = marks.some((m) => !YEAR.test(m.label) && !brief(m, tight))
  const aimed = aim >= 0 ? live.space?.frontAt(aim) : undefined
  const it = aimed !== undefined ? cat.items[aimed] : over === null ? null : cat.items[over]
  const me = marks[big], grown = me ? wide(me, tight) : 0, first = marks[0]?.x ?? 0, end = marks.length ? marks[marks.length - 1].x + marks[marks.length - 1].w : 0
  const squeeze = me ? (end - first - grown) / Math.max(1, end - first - me.w) : 1
  const shift = (m: Mark, n: number) => (me && n > big ? end - (end - m.x) * squeeze : first + (m.x - first) * squeeze)
  const size = (m: Mark, n: number) => (n === big ? grown : m.w * squeeze)
  tabs.current = { from: marks.flatMap((m) => [m.x, m.x + m.w]), to: marks.flatMap((m, n) => [shift(m, n), shift(m, n) + size(m, n)]) }
  return (
    <div class="strip" ref={root} role="slider" tabIndex={0} aria-label="Move through time" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const tab = meant(e.clientX, tabs.current.to, here); press.current = { x: e.clientX, tab }; space().onInput(); show(e); if (e.pointerType === 'touch') { setAim(tab); setBig(tab) } }}
      onPointerMove={(e) => {
        if (press.current && Math.abs(e.clientX - press.current.x) > (e.pointerType === 'touch' ? SLOP.touch : SLOP.other)) { press.current = null; setAim(-1); down.current = true }
        if (press.current && e.pointerType === 'touch') return
        show(e)
        if (down.current) space().scrub(p(e))
      }}
      onPointerUp={(e) => {
        if (press.current) {
          const k = press.current.tab
          press.current = null
          setAim(-1)
          setOver(null)
          bound.current = { tab: k, until: performance.now() + 1200 }
          return space().openYear(k)
        }
        down.current = false
        space().scrubEnd()
      }}
      onPointerCancel={() => { press.current = null; setAim(-1); setOver(null); if (down.current) { down.current = false; space().scrubEnd() } }}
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
      <div class="strip-window" ref={win} />
      <div class={'strip-years' + (faces ? ' faces' : '')} ref={years}>{marks.map((m, n) => { const c = clothOf(m.id), on = n === (aim >= 0 ? aim : here); return <span key={m.id + m.x} class={on ? 'here' : ''} style={{ '--x': `${shift(m, n).toFixed(1)}px`, '--w': `${size(m, n).toFixed(1)}px`, '--cloth': c.base, '--foil': c.foil }}>{n === big ? m.label : brief(m, tight) || (faces && <Face cat={cat} n={n} w={size(m, n)} />)}</span> })}</div>
      <div class={'strip-bubble' + (it ? ' on' : '')} ref={bubble}>
        {it && <div><img src={mediaUrl(it, 's')} alt="" style={it.rot ? { transform: `rotate(${it.rot}deg)` } : undefined} /><b>{aimed !== undefined ? marks[aim]?.label : when(titleOf(cat, it, cat.items.indexOf(it)), it.d, it.conf)}</b></div>}
      </div>
    </div>
  )
}
