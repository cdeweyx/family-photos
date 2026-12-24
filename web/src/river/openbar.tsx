// Beside an open picture: what it is, when, how sure we are, and what you can do with it.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog, Item } from '../core/types.ts'
import type { ComponentChildren } from 'preact'
import { mediaUrl } from '../core/catalog.ts'
import { clock, say } from '../core/time.ts'
import { clamp } from '../core/spring.ts'
import { asking, before, live, muted, open, panel, playing, save, said, telling } from './store.ts'
import { cover } from './layout.ts'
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
  const it = cat.items[n], s = live.space!
  const who = it.k === 'p' ? whoIn(cat, it).map((x) => x.p) : cat.people.filter((p) => p.faces.some((f) => f.item === it.id))
  const later = (sel: string) => setTimeout(() => { const el = document.querySelector<HTMLElement>('.panel ' + sel); el?.focus(); el?.scrollIntoView({ block: 'center' }) }, 60)
  const heard = hearing.value === it.id
  const m = cat.moments.find((m) => n >= m.from && n < m.to)
  const known = it.conf >= 4
  const date = say(it.d, it.conf, { time: it.conf === 4 && it.k === 'p' })
  const own = titleOf(cat, it, n)
  const year = s.yearOf(n), mine = Array.from(s.order).filter((j) => s.yearOf(j) === year)
  // The picture that stands for a moment is called what the moment was called where you clicked it.
  const g = s.groups[s.groupOf[n]], front = !!m?.title && it.ns !== 'you' && (g?.hero === n || (!!g?.items.includes(n) && cover(cat.items, mine) === n))
  const title = front ? m!.title! : own
  const k = s.order.indexOf(n), was = s.order[k - 1], next = s.order[k + 1]
  const film = it.k === 's'
  return (
    <div class={'beside' + (i >= 0 ? ' on' : '') + (film ? ' film' : '')} inert={i < 0}>
      <p class="count">{m?.title && m.title !== title ? <><b>{m.title}</b> · </> : ''}{(mine.indexOf(n) + 1).toLocaleString()} of {mine.length.toLocaleString()} in {year}</p>
      <h1 class={title.length > 26 ? 'long-title' : ''}>{title || date}</h1>
      {own && own !== title && <p class="also">{own}</p>}
      <p class="facts">
        {title && <button class={known ? 'date known' : 'date'} aria-label={`${date}. How we know`} onClick={() => (panel.value = panel.value === 'info' ? null : 'info')}>{date}</button>}
        {m?.place && <span>{m.place}</span>}
        {it.dmg && <span>Damaged tape. The sound survives.</span>}
      </p>
      {film && <Player it={it} key={it.id} />}
      {it.story && <p class="told">{it.story}</p>}
      <div class="do">
        {!!it.voices?.length && <Do icon={heard ? <Icon.Pause /> : <Icon.Play />} label="Hear the story" more={clock(lengthOf(it))} main onClick={() => (heard ? hush() : hear(it))} />}
        <Do icon={<Icon.Tell />} label={it.story && !it.voices?.length ? 'Change the story' : 'Tell the story'} more={it.story ? 'Say it out loud, or add to it' : 'Say it, or write it down'} main={!it.voices?.length} on={telling.value} onClick={() => { asking.value = false; telling.value = !telling.value }} />
        {who.length > 0 && <Do icon={<Icon.Who />} label={asking.value ? 'Done with names' : who.some((p) => !p.name) ? 'Who is this?' : 'Who’s here'} short={asking.value ? 'Done' : 'Who'} more={who.every((p) => p.name) ? who.map((p) => p.name).join(', ') : 'Put a name to a face'} on={asking.value} onClick={() => { telling.value = false; if (film) { panel.value = 'info'; later('.faces button') } else asking.value = !asking.value }} />}
        {it.r && <Do icon={<Icon.Compare />} label={before.value ? 'See it restored' : 'See the original'} short={before.value ? 'Restored' : 'Original'} more={before.value ? 'With its color brought back' : 'As it was scanned'} on={before.value} onClick={() => { s.toggleBefore(); before.value = s.showBefore }} />}
        <Do icon={<Icon.Heart on={!!it.loved} />} label={it.loved ? 'A favorite' : 'Favorite'} short="Favorite" more={it.loved ? 'Press to take it off' : 'Keep it with the best'} loved={!!it.loved} onClick={() => save({ type: 'love', item: it.id, loved: !it.loved })} />
        <Do icon={<Icon.List />} label="Details" more={known ? 'Date, people, the file' : 'How we guessed the date'} on={panel.value === 'info'} onClick={() => (panel.value = panel.value === 'info' ? null : 'info')} />
      </div>
      <div class="turns">
        <Turn it={was === undefined ? null : cat.items[was]} label="Previous" onClick={() => s.step(-1)} />
        <Turn it={next === undefined ? null : cat.items[next]} label="Next" onClick={() => s.step(1)} />
      </div>
    </div>
  )
}
function Do({ icon, label, short, more, main, on, loved, onClick }: { icon: ComponentChildren; label: string; short?: string; more: string; main?: boolean; on?: boolean; loved?: boolean; onClick: () => void }) {
  return <button class={[main && 'main', on && 'on', loved && 'loved'].filter(Boolean).join(' ')} aria-pressed={on ?? loved} onClick={onClick}>{icon}<b>{short ? <><span class="long">{label}</span><span class="short">{short}</span></> : label}</b><small>{more}</small></button>
}
function Turn({ it, label, onClick }: { it: Item | null; label: string; onClick: () => void }) {
  if (!it) return <span />
  return <button class={'turn ' + label.toLowerCase()} onClick={onClick}><img src={mediaUrl(it, 's')} alt="" style={{ objectPosition: `${(it.fx ?? 0.5) * 100}% ${(it.fy ?? 0.4) * 100}%`, ...(it.rot ? { transform: `rotate(${it.rot}deg)` } : {}) }} /><span>{label === 'Previous' && <Icon.Left />}{label}{label === 'Next' && <Icon.Right />}</span></button>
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
      <div class="track" ref={bar} role="slider" tabIndex={0} aria-label="Place in this scene" aria-valuemin={0} aria-valuemax={Math.round(len)} aria-valuenow={Math.round(t)} aria-valuetext={clock(t)}
        onPointerDown={(e) => { down.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); seek(e) }}
        onPointerMove={(e) => down.current && seek(e)} onPointerUp={() => (down.current = false)}
        onKeyDown={(e) => { const v = live.space?.video; const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (v && d) { e.preventDefault(); e.stopPropagation(); live.space!.seekFilm(clamp(v.currentTime + d, it.a!, it.b! - 0.2)) } }}><i /></div>
      <span class="time">{clock(t)} <em>of {clock(len)}</em></span>
      {!cat_silent(it) && <button aria-label={muted.value ? 'Turn sound on' : 'Turn sound off'} onClick={toggleMute}><Icon.Sound off={muted.value} /></button>}
      {said.value && <p class="said">{said.value}</p>}
    </div>
  )
}
const cat_silent = (it: Item) => !!(it as Item & { quiet?: 1 }).quiet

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
