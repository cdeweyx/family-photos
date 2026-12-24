// What you see while it plays by itself: a few words, and controls when you reach for them.
import { useEffect, useRef, useState } from 'preact/hooks'
import { next, pause, show, stop } from './play.ts'
import { toggleMute } from './openbar.tsx'
import { muted, said } from './store.ts'
import { LOOK, clothOf } from '../core/look.ts'
import { FACE, album, frame, year as numeral, type Body } from './material.ts'
import * as Icon from './icons.tsx'

/** The front of a year's box, as big as the room. */
function Card({ year }: { year: string }) {
  const el = useRef<HTMLCanvasElement>(null), last = useRef(year)
  if (year) last.current = year
  useEffect(() => {
    if (!year) return
    const c = el.current!.getContext('2d')!, W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio)
    el.current!.width = W * dpr
    el.current!.height = H * dpr
    c.scale(dpr, dpr)
    const h = Math.min(H * 0.34, W * 0.2)
    c.font = `400 ${h / 0.68}px ${FACE}`
    const body: Body = { w: W + 40, h: H + 40, year: Number(year), text: '', far: 0, rise: 0, turned: 0, num: h, pad: 0, cap: 0, hole: [0, 0, 0, 0] }
    c.save(); c.translate(-14, -10)
    if (LOOK === 'white') { c.fillStyle = '#fff'; c.fillRect(0, 0, W + 40, H + 40) } else (LOOK === 'albums' ? album : frame)(c, body, dpr)
    c.restore()
    numeral(c, year, W / 2, H / 2 + h * 0.42, h, 'center', LOOK === 'white' ? '#152238' : LOOK === 'club' ? '#1a3b32' : clothOf(Number(year)).foil)
  }, [year])
  return <canvas ref={el} class={'card' + (year ? ' on' : last.current ? ' gone' : '')} aria-hidden="true" />
}

export function Show() {
  const now = show.value
  const [near, setNear] = useState(false)
  const last = useRef({ title: '', date: '', story: '', left: 0 })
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
      <div class={'show-words' + (now.date ? ' on' : '')} aria-live="polite" style={innerWidth < 700 ? undefined : w.left > 330 ? { paddingRight: `calc(100% - ${w.left - 36}px)` } : { paddingLeft: `${Math.max(48, w.left + 38)}px` }}>
        <h2>{w.title || w.date}</h2>
        {w.title && <p>{w.date}</p>}
        {w.story && <p class="story">{w.story}</p>}
      </div>
      {said.value && <p class="show-said">{said.value}</p>}
      <div class={'veil' + (now.dark ? ' on' : '')} />
      <Card year={now.year} />
      <div class="show-keys" style={innerWidth < 700 || w.left > 330 ? undefined : { right: `${Math.max(40, w.left + 24)}px` }}>
        <button aria-label="Back one" onClick={() => next(-1)}><Icon.Back /></button>
        <button aria-label={now.paused ? 'Keep playing' : 'Pause'} onClick={pause}>{now.paused ? <Icon.Play /> : <Icon.Pause />}</button>
        <button class="flip" aria-label="Next" onClick={() => next(1)}><Icon.Back /></button>
        <button aria-label={muted.value ? 'Turn sound on' : 'Turn sound off'} onClick={toggleMute}><Icon.Sound off={muted.value} /></button>
        <button class="stop" aria-label="Stop playing" onClick={() => stop(true)}><Icon.Close />Stop</button>
      </div>
    </div>
  )
}
