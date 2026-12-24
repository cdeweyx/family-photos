// The whole life along the bottom. Grab it anywhere to go there.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { mediaUrl } from '../core/catalog.ts'
import { clamp, smooth } from '../core/spring.ts'
import { titleOf, when } from './groups.ts'
import { clothOf } from '../core/look.ts'
import type { Space, Frame } from './space.ts'
import { live } from './store.ts'

interface Mark { id: string; label: string; x: number; w: number }
/** What fits on a tab. A year can be its last two numbers, as people say it. A name is whole or not there. */
const YEAR = /^\d{4}$/
const brief = (m: Mark, tight: boolean) => (YEAR.test(m.label) ? (!tight ? m.label : m.w > 15 ? m.label.slice(2) : '') : m.w >= m.label.length * 7.5 + 6 ? m.label : '')
/** The tab you're at says its whole name, and the others move over to make room for it. */
const wide = (m: Mark, tight: boolean) => (brief(m, tight) === m.label ? m.w : Math.max(m.w, YEAR.test(m.label) ? 38 : Math.min(innerWidth * 0.5, m.label.length * 8 + 16)))

export interface StripHandle { draw(f: Frame): void; layout(): void }

export function Strip({ cat, handle }: { cat: Catalog; handle: { current: StripHandle | null } }) {
  const root = useRef<HTMLDivElement>(null)
  const win = useRef<HTMLDivElement>(null)
  const years = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [marks, setMarks] = useState<{ id: string; label: string; x: number; w: number }[]>([])
  const [at, setAt] = useState<number | null>(null)
  const [here, setHere] = useState(-1), last = useRef(-1)
  const down = useRef(false)
  /** Where the press started, until it turns into a drag. A press that never moves opens that year. */
  const press = useRef<number | null>(null)

  useEffect(() => {
    handle.current = {
      layout() {
        const s = live.space!
        setMarks(s.stripMarks.map((m) => ({ ...m })))
      },
      draw(f) {
        const [x, , w] = f.strip
        const a = x + f.window[0] * w, b = x + f.window[1] * w
        const el = win.current!
        const on = clamp((f.z - 0.4) * 2, 0, 1) * (1 - smooth(3.2, 3.7, f.z))
        root.current!.inert = on < 0.5
        root.current!.style.opacity = String(on * live.space!.chrome.x)
        root.current!.style.pointerEvents = on > 0.5 && live.space!.chrome.x > 0.4 ? 'auto' : 'none'
        const width = Math.max(6, b - a)
        el.style.transform = `translate3d(${((a + b) / 2 - width / 2).toFixed(1)}px,0,0)`
        el.style.width = `${width.toFixed(1)}px`
        el.classList.toggle('thin', width < 9)
        const mid = (a + b) / 2
        const now = live.space!.stripMarks.findIndex((m) => mid >= m.x && mid < m.x + m.w)
        if (now >= 0 && now !== last.current) setHere((last.current = now))
        if (down.current) root.current!.setAttribute('aria-valuenow', String(Math.round(((f.window[0] + f.window[1]) / 2) * 100)))
        root.current!.setAttribute('aria-valuetext', when(titleOf(cat, cat.items[f.center], f.center), cat.items[f.center].d, cat.items[f.center].conf))
      },
    }
  }, [cat])

  const space = () => live.space as Space
  const p = (e: PointerEvent) => {
    const w = innerWidth < 700 ? 16 : 40
    return clamp((e.clientX - w) / (innerWidth - w * 2), 0, 1)
  }
  const show = (e: PointerEvent) => {
    const i = space().stripItem(p(e))
    setAt(i)
    const half = 78
    bubble.current!.style.transform = `translate3d(${clamp(e.clientX, half + 12, innerWidth - half - 12)}px,0,0)`
  }
  const tight = marks.some((m) => m.w < 36)
  const it = at === null ? null : cat.items[at]
  const me = marks[here], grown = me ? wide(me, tight) : 0, first = marks[0]?.x ?? 0, end = marks.length ? marks[marks.length - 1].x + marks[marks.length - 1].w : 0
  const squeeze = me ? (end - first - grown) / Math.max(1, end - first - me.w) : 1
  const shift = (m: Mark, n: number) => (me && n > here ? end - (end - m.x) * squeeze : first + (m.x - first) * squeeze)
  return (
    <div class="strip" ref={root} role="slider" tabIndex={0} aria-label="Move through time" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); press.current = e.clientX; space().onInput(); show(e) }}
      onPointerMove={(e) => {
        show(e)
        if (press.current !== null && Math.abs(e.clientX - press.current) > 4) { press.current = null; down.current = true }
        if (down.current) space().scrub(p(e))
      }}
      onPointerUp={(e) => {
        if (press.current !== null) {
          const s = space(), k = s.stripMarks.reduce((best, m, n) => { const off = (q: typeof m) => Math.max(0, q.x - e.clientX, e.clientX - q.x - q.w); return off(m) < off(s.stripMarks[best]) ? n : best }, 0)
          press.current = null
          setAt(null)
          return s.openYear(k)
        }
        down.current = false
        space().scrubEnd()
      }}
      onPointerCancel={() => { press.current = null; if (down.current) { down.current = false; space().scrubEnd() } }}
      onPointerLeave={() => { if (!down.current) setAt(null) }}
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
      <div class="strip-years" ref={years}>{marks.map((m, n) => { const c = clothOf(m.id), on = n === here; return <span key={m.id + m.x} class={on ? 'here' : ''} style={{ '--x': `${shift(m, n).toFixed(1)}px`, '--w': `${(on ? grown : m.w * squeeze).toFixed(1)}px`, '--cloth': c.base, '--foil': c.foil }}>{on ? m.label : brief(m, tight)}</span> })}</div>
      <div class={'strip-bubble' + (it ? ' on' : '')} ref={bubble}>
        {it && <div><img src={mediaUrl(it, 's')} alt="" style={it.rot ? { transform: `rotate(${it.rot}deg)` } : undefined} /><b>{when(titleOf(cat, it, cat.items.indexOf(it)), it.d, it.conf)}</b></div>}
      </div>
    </div>
  )
}
