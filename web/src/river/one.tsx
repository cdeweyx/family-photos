// Around one open picture: the ones before and after it, a photo's way to be saved, and a film's own controls. Nothing else.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog, Item } from '../core/types.ts'
import { clock } from '../core/time.ts'
import { clamp } from '../core/spring.ts'
import { live, muted, open, playing } from './store.ts'
import { Save } from './save.tsx'
import * as Icon from './icons.tsx'

export function One({ cat }: { cat: Catalog }) {
  const i = open.value, last = useRef(i)
  if (i >= 0) last.current = i
  const it = cat.items[last.current], s = live.space
  if (!it || !s) return null
  const k = s.order.indexOf(last.current)
  return (
    <div class={'one' + (i >= 0 ? ' on' : '')} inert={i < 0}>
      <button class="turn before" aria-label="Previous picture" disabled={k <= 0} onClick={() => s.step(-1)}><Icon.Left /></button>
      {it.k === 's' && <Player it={it} key={it.id} />}
      <button class="turn after" aria-label="Next picture" disabled={k >= s.order.length - 1} onClick={() => s.step(1)}><Icon.Right /></button>
      {it.k === 'p' && <Save cat={cat} it={it} i={last.current} on={i >= 0} />}
    </div>
  )
}

function Player({ it }: { it: Item }) {
  const bar = useRef<HTMLDivElement>(null)
  const [t, setT] = useState(0)
  const len = it.b! - it.a!
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const v = live.space?.video
      if (v) {
        const now = clamp(v.currentTime - it.a!, 0, len)
        bar.current?.style.setProperty('--p', String(now / len))
        setT((was) => (Math.floor(was) === Math.floor(now) ? was : now))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [it.id])
  const seek = (e: PointerEvent) => {
    const r = bar.current!.getBoundingClientRect()
    live.space?.seekFilm(it.a! + clamp((e.clientX - r.left) / r.width, 0, 0.995) * len)
  }
  const down = useRef(false)
  return (
    <div class="player">
      <button aria-label={playing.value ? 'Pause' : 'Play'} onClick={togglePlay}>{playing.value ? <Icon.Pause /> : <Icon.Play />}</button>
      <div class="track" ref={bar} role="slider" tabIndex={0} aria-label="Place in this film" aria-valuemin={0} aria-valuemax={Math.round(len)} aria-valuenow={Math.round(t)} aria-valuetext={`${clock(t)} of ${clock(len)}`}
        onPointerDown={(e) => { down.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); seek(e) }}
        onPointerMove={(e) => down.current && seek(e)} onPointerUp={() => (down.current = false)}
        onKeyDown={(e) => { const v = live.space?.video; const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (v && d) { e.preventDefault(); e.stopPropagation(); live.space!.seekFilm(clamp(v.currentTime + d, it.a!, it.b! - 0.2)) } }}><i /></div>
      <span class="time">{clock(Math.max(0, len - t))}</span>
      {!it.quiet && <button aria-label={muted.value ? 'Turn sound on' : 'Turn sound off'} onClick={toggleMute}><Icon.Sound off={muted.value} /></button>}
    </div>
  )
}

export function togglePlay() {
  const s = live.space
  if (!s?.video) return
  if (s.filmPaused) s.playFilm()
  else s.pauseFilm()
}
export function toggleMute() {
  muted.value = !muted.value
  localStorage.setItem('muted', muted.value ? '1' : '0')
  live.space!.mute(muted.value)
}
