// What you see while it plays by itself: a few words, and controls when you reach for them.
import { useEffect, useRef, useState } from 'preact/hooks'
import { next, pause, show, stop } from './play.ts'
import { toggleMute } from './openbar.tsx'
import { muted, said } from './store.ts'
import * as Icon from './icons.tsx'

export function Show() {
  const now = show.value
  const [near, setNear] = useState(false)
  const last = useRef({ title: '', date: '', story: '' })
  const on = !!now
  useEffect(() => {
    if (!on) return
    let t = 0
    const move = () => { setNear(true); clearTimeout(t); t = window.setTimeout(() => setNear(false), 2400) }
    move()
    addEventListener('pointermove', move, { passive: true })
    addEventListener('keydown', move)
    // A screen left on the table stays awake while it plays.
    let lock: { release(): Promise<void> } | null = null
    void (navigator as Navigator & { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then((l) => (lock = l), () => {})
    return () => { clearTimeout(t); removeEventListener('pointermove', move); removeEventListener('keydown', move); void lock?.release() }
  }, [on])
  if (!now) return null
  if (now.date) last.current = now
  const w = last.current
  return (
    <div class={'show' + (near || now.paused ? ' near' : '')}>
      <div class={'show-words' + (now.date ? ' on' : '')} aria-live="polite">
        <h2>{w.title || w.date}</h2>
        {w.title && <p>{w.date}</p>}
        {w.story && <p class="story">{w.story}</p>}
      </div>
      {said.value && <p class="show-said">{said.value}</p>}
      <div class={'veil' + (now.dark ? ' on' : '')} />
      <div class="show-keys">
        <button aria-label="Back one" onClick={() => next(-1)}><Icon.Back /></button>
        <button aria-label={now.paused ? 'Keep playing' : 'Pause'} onClick={pause}>{now.paused ? <Icon.Play /> : <Icon.Pause />}</button>
        <button class="flip" aria-label="Next" onClick={() => next(1)}><Icon.Back /></button>
        <button aria-label={muted.value ? 'Turn sound on' : 'Turn sound off'} onClick={toggleMute}><Icon.Sound off={muted.value} /></button>
        <button aria-label="Stop playing" onClick={stop}><Icon.Close /></button>
      </div>
    </div>
  )
}
