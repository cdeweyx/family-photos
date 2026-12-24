// The whole life along the bottom. Grab it anywhere to go there.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { mediaUrl } from '../core/catalog.ts'
import { say } from '../core/time.ts'
import { clamp } from '../core/spring.ts'
import type { Space, Frame } from './space.ts'
import { live } from './store.ts'

export interface StripHandle { draw(f: Frame): void; layout(): void }

export function Strip({ cat, handle }: { cat: Catalog; handle: { current: StripHandle | null } }) {
  const root = useRef<HTMLDivElement>(null)
  const win = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [marks, setMarks] = useState<{ label: string; x: number }[]>([])
  const [at, setAt] = useState<number | null>(null)
  const down = useRef(false)

  useEffect(() => {
    handle.current = {
      layout() {
        const s = live.space!
        // The fullest years get their label first, and the rest go wherever there's room.
        const all = s.stripMarks.map((m, k) => ({ ...m, w: (s.stripMarks[k + 1]?.x ?? innerWidth - 48) - m.x, need: m.label.length > 4 ? 66 : 38 }))
        const out: typeof all = []
        for (const m of [...all].sort((a, b) => b.w - a.w)) if (out.every((o) => (m.x < o.x ? o.x - m.x > m.need : m.x - o.x > o.need))) out.push(m)
        setMarks(out.sort((a, b) => a.x - b.x))
      },
      draw(f) {
        const [x, , w] = f.strip
        const a = x + f.window[0] * w, b = x + f.window[1] * w
        const el = win.current!
        const on = live.space!.slides ? 1 : clamp((f.z - 0.4) * 2, 0, 1)
        root.current!.style.opacity = String(on * live.space!.chrome.x)
        root.current!.style.pointerEvents = on > 0.5 && live.space!.chrome.x > 0.4 ? 'auto' : 'none'
        const width = Math.max(6, b - a)
        el.style.transform = `translate3d(${((a + b) / 2 - width / 2).toFixed(1)}px,0,0)`
        el.style.width = `${width.toFixed(1)}px`
        el.classList.toggle('thin', width < 9)
        if (down.current) root.current!.setAttribute('aria-valuenow', String(Math.round(((f.window[0] + f.window[1]) / 2) * 100)))
        root.current!.setAttribute('aria-valuetext', say(cat.items[f.center].d.split('T')[0], cat.items[f.center].conf))
      },
    }
  }, [cat])

  const space = () => live.space as Space
  const p = (e: PointerEvent) => {
    const w = innerWidth < 700 ? 16 : 48
    return clamp((e.clientX - w) / (innerWidth - w * 2), 0, 1)
  }
  const show = (e: PointerEvent) => {
    const i = space().stripItem(p(e))
    setAt(i)
    const half = 78
    bubble.current!.style.transform = `translate3d(${clamp(e.clientX, half + 12, innerWidth - half - 12)}px,0,0)`
  }
  const it = at === null ? null : cat.items[at]
  return (
    <div class="strip" ref={root} role="slider" tabIndex={0} aria-label="Move through time" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); down.current = true; space().onInput(); show(e); space().scrub(p(e)) }}
      onPointerMove={(e) => { show(e); if (down.current) space().scrub(p(e)) }}
      onPointerUp={() => { down.current = false; space().scrubEnd() }}
      onPointerCancel={() => { down.current = false; space().scrubEnd() }}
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
      <div class="strip-years">{marks.map((m) => <span key={m.label + m.x} style={{ transform: `translateX(${m.x}px)` }}>{m.label}</span>)}</div>
      <div class={'strip-bubble' + (it ? ' on' : '')} ref={bubble}>
        {it && <div><img src={mediaUrl(it, 's')} alt="" style={it.rot ? { transform: `rotate(${it.rot}deg)` } : undefined} /><b>{say(it.d.split('T')[0], it.conf)}</b></div>}
      </div>
    </div>
  )
}
