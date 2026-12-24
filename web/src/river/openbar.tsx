// Under an open picture: what it is, when, how sure we are, and what you can do with it.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog, Item } from '../core/types.ts'
import { clock } from '../core/time.ts'
import { clamp } from '../core/spring.ts'
import { asking, before, live, muted, open, panel, playing, save, said, telling } from './store.ts'
import { whoIn } from './tags.tsx'
import { hear, hearing, hush, lengthOf } from './voice.ts'
import * as Icon from './icons.tsx'

/** What to call a picture. Someone looked at each moment and gave it a title, which beats what a computer calls one photo in it.
 *  Scenes, and anything named here, keep their own. */
export function titleOf(cat: Catalog, it: Item, i: number): string {
  if (it.name && it.ns) return it.name
  const m = cat.moments.find((m) => i >= m.from && i < m.to)
  return m?.title ?? it.name ?? ''
}

export function OpenBar({ cat }: { cat: Catalog }) {
  const i = open.value
  const last = useRef(i)
  if (i >= 0) last.current = i
  const n = last.current
  if (n < 0 || n >= cat.items.length) return null
  const it = cat.items[n]
  const who = it.k === 'p' ? whoIn(cat, it).map((x) => x.p) : cat.people.filter((p) => p.faces.some((f) => f.item === it.id))
  const later = (sel: string) => setTimeout(() => { const el = document.querySelector<HTMLElement>('.panel ' + sel); el?.focus(); el?.scrollIntoView({ block: 'center' }) }, 60)
  const heard = hearing.value === it.id
  return (
    <div class={'openbar' + (i >= 0 ? ' on' : '') + (it.k === 's' ? ' film' : '')} inert={i < 0}>
      {it.k === 's' && <Player it={it} key={it.id} />}
      <div class="open-actions">
        {it.r && <button class={'textual' + (before.value ? ' on' : '')} onClick={() => { live.space!.toggleBefore(); before.value = live.space!.showBefore }}>
          <Icon.Compare /><span class="long">{before.value ? 'See it restored' : 'See the original'}</span><span class="short">{before.value ? 'Restored' : 'Original'}</span>
        </button>}
        {who.length > 0 && <button class={'textual plain' + (asking.value ? ' on' : '')} aria-pressed={asking.value} onClick={() => { telling.value = false; if (it.k === 's') { panel.value = 'info'; later('.faces button') } else asking.value = !asking.value }}>{asking.value ? 'Done' : who.some((p) => !p.name) ? 'Who is this?' : 'Who’s here'}</button>}
        {!!it.voices?.length && <button class="textual" onClick={() => (heard ? hush() : hear(it))}>{heard ? <Icon.Pause /> : <Icon.Play />}Hear the story<em>{clock(lengthOf(it))}</em></button>}
        <button class={'textual plain' + (telling.value ? ' on' : '')} aria-pressed={telling.value} onClick={() => { asking.value = false; telling.value = !telling.value }}>{it.story && !it.voices?.length ? 'The story' : 'Tell the story'}</button>
        <button class={it.loved ? 'loved' : ''} title={it.loved ? 'Remove from favorites' : 'Add to favorites'} aria-label={it.loved ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={!!it.loved} onClick={() => save({ type: 'love', item: it.id, loved: !it.loved })}><Icon.Heart on={!!it.loved} /></button>
        <button aria-label="Details" aria-pressed={panel.value === 'info'} class={'textual plain' + (panel.value === 'info' ? ' on' : '')} onClick={() => (panel.value = panel.value === 'info' ? null : 'info')}><span class="long">Details</span><span class="short"><Icon.Info /></span></button>
      </div>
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
    const v = live.space?.video
    if (v) v.currentTime = it.a! + clamp((e.clientX - r.left) / r.width, 0, 0.995) * len
  }
  const down = useRef(false)
  return (
    <div class="player">
      <button aria-label={playing.value ? 'Pause' : 'Play'} onClick={togglePlay}>{playing.value ? <Icon.Pause /> : <Icon.Play />}</button>
      <div class="track" ref={bar} role="slider" tabIndex={0} aria-label="Place in this scene" aria-valuemin={0} aria-valuemax={Math.round(len)} aria-valuenow={Math.round(t)} aria-valuetext={clock(t)}
        onPointerDown={(e) => { down.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); seek(e) }}
        onPointerMove={(e) => down.current && seek(e)} onPointerUp={() => (down.current = false)}
        onKeyDown={(e) => { const v = live.space?.video; const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (v && d) { e.preventDefault(); e.stopPropagation(); v.currentTime = clamp(v.currentTime + d, it.a!, it.b! - 0.2) } }}><i /></div>
      <span class="time">{clock(t)} <em>of {clock(len)}</em></span>
      {!cat_silent(it) && <button aria-label={muted.value ? 'Turn sound on' : 'Turn sound off'} onClick={toggleMute}><Icon.Sound off={muted.value} /></button>}
      {said.value && <p class="said">{said.value}</p>}
    </div>
  )
}
const cat_silent = (it: Item) => !!(it as Item & { quiet?: 1 }).quiet

export function togglePlay() {
  const v = live.space?.video
  if (!v) return
  if (v.paused) void v.play()
  else v.pause()
}
export function toggleMute() {
  muted.value = !muted.value
  localStorage.setItem('muted', muted.value ? '1' : '0')
  const s = live.space!
  s.muted = muted.value
  if (s.video) {
    s.video.muted = muted.value
    s.video.volume = 1
  }
}
