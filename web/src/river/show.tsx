// What's in your hands while it plays: what's being said in a film, and controls when you reach for them.
import { useEffect, useRef, useState } from 'preact/hooks'
import { goTo, kind, leave, pause, show, step, turn } from './play.ts'
import type { Album } from './reel.ts'
import { toggleMute } from './one.tsx'
import { live, muted, said } from './store.ts'
import { clothOf } from '../core/look.ts'
import { mediaUrl } from '../core/catalog.ts'
import { album } from './material.ts'
import * as Icon from './icons.tsx'

const LOOK = new URLSearchParams(location.search).get('look') ?? 'a'

/** A small album, the same one that's on the ledge. */
function Mini({ of: a, w }: { of: Album; w: number }) {
  const el = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const s = live.space!, b = s.layouts[0].boxes![a.band], i = s.frontAt(a.band)!, it = s.items[i], tall = b.y + b.h - b.lid, dpr = Math.min(2, devicePixelRatio || 1), k = (w / b.w) * dpr, c = el.current!.getContext('2d')!
    el.current!.width = Math.round(b.w * k); el.current!.height = Math.round(tall * k)
    const inset = b.w * 0.055, hole: [number, number, number, number] = [b.pad + inset, b.cap, b.w - b.pad * 2 - inset, b.y - b.lid - b.cap]
    const paint = (img?: HTMLImageElement) => {
      c.setTransform(k, 0, 0, k, 0, 0)
      c.clearRect(0, 0, b.w, tall)
      album(c, { w: b.w, h: tall, id: b.id, text: b.text, far: 1, rise: 0, turned: 0, num: b.num, pad: b.pad, cap: b.cap, hole }, k, true)
      if (!img) return
      const [l, t, r, m] = s.cropOf(i) ?? [0, 0, 0, 0], sw = img.naturalWidth * (1 - l - r), sh = img.naturalHeight * (1 - t - m), ra = hole[2] / hole[3], cw = Math.min(sw, sh * ra), ch = cw / ra
      c.drawImage(img, img.naturalWidth * l + (sw - cw) / 2, img.naturalHeight * t + (sh - ch) / 2, cw, ch, ...hole)
    }
    paint()
    const img = new Image()
    img.onload = () => paint(img)
    img.src = mediaUrl(it, 's')
    return () => { img.onload = null }
  }, [a.id, w])
  return <canvas ref={el} class="mini" style={{ width: `${w}px` }} aria-hidden="true" />
}
const cloth = (a: Album) => { const c = clothOf(a.id); return { '--cloth': c.base, '--foil': c.foil } }

function Spines({ albums, k, few }: { albums: Album[]; k: number; few?: boolean }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => { const r = row.current!, t = r.children[k] as HTMLElement | undefined; if (t && !few) r.scrollTo({ left: t.offsetLeft - r.clientWidth / 2 + t.offsetWidth / 2, behavior: 'smooth' }) }, [k])
  return (
    <div class={'spines' + (few ? ' few' : '')} ref={row} role="group" aria-label={`Go to another ${kind()}`}>
      {albums.map((a, n) => (few && Math.abs(n - k) > 1 ? null : (
        <button key={a.id} class={n === k ? 'here' : ''} style={cloth(a)} aria-current={n === k ? 'true' : undefined} aria-label={n === k ? `${a.label}, playing now. Start it again` : `Go to ${a.label}`} onClick={() => goTo(n)}><span>{a.label}</span>{n === k && <i class="far" />}</button>
      )))}
    </div>
  )
}
const Before = () => <button class="pic" aria-label="Previous picture" onClick={() => step(-1)}><Icon.Back /></button>
const After = () => <button class="pic flip" aria-label="Next picture" onClick={() => step(1)}><Icon.Back /></button>
const Hold = ({ paused }: { paused: boolean }) => <button class="hold" aria-label={paused ? 'Keep playing' : 'Pause'} onClick={() => pause()}>{paused ? <Icon.Play /> : <Icon.Pause />}</button>
const Sound = () => <button class="sound" aria-label={muted.value ? 'Turn sound on' : 'Turn sound off'} onClick={toggleMute}><Icon.Sound off={muted.value} /></button>
/** The album before or after this one: its cover, and where it goes. */
function Other({ a, d }: { a?: Album; d: number }) {
  return <button class={'other ' + (d < 0 ? 'prev' : 'next')} disabled={!a} aria-label={a ? `${d < 0 ? 'Back' : 'On'} to ${a.label}` : undefined} onClick={() => turn(d)}>{a && <Mini key={a.id} of={a} w={innerWidth < 700 ? 46 : 62} />}</button>
}

export function Show() {
  const now = show.value, on = !!now
  const [near, setNear] = useState(false), rest = useRef(0), root = useRef<HTMLDivElement>(null)
  /** Here for a little while, unless something's under the hand. */
  const reach = (ms = 2600) => {
    setNear(true)
    clearTimeout(rest.current)
    rest.current = window.setTimeout(() => { if (root.current?.querySelector('button:hover, :focus-visible') && matchMedia('(hover: hover)').matches) reach(); else setNear(false) }, ms)
  }
  useEffect(() => {
    if (!on) return
    setNear(false)
    const el = root.current!
    // A screen left on the table stays awake while it plays.
    let lock: { release(): Promise<void> } | null = null
    const awake = () => void (navigator as Navigator & { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then((l) => (lock = l), () => {})
    awake()
    // Nobody's watching another tab.
    let mine = false
    const hide = () => { if (document.hidden) { mine = !show.value!.paused; if (mine) pause(true) } else { if (mine) pause(false); mine = false; awake() } }
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') reach() }
    // The hand that pressed Play is still moving. That isn't reaching for anything.
    const born = performance.now(), move = (e: PointerEvent) => { if (e.pointerType === 'mouse' && performance.now() - born > 900 && (e.movementX || e.movementY)) reach() }
    addEventListener('pointermove', move, { passive: true })
    addEventListener('keydown', key)
    document.addEventListener('visibilitychange', hide)
    let raf = 0
    const tick = () => { el.style.setProperty('--p', String(live.space?.reel?.progress ?? 0)); raf = requestAnimationFrame(tick) }
    tick()

    // One sweep of two fingers, or one drag, is one picture.
    let from: { x: number; y: number; id: number } | null = null, way: 'x' | 'y' | null = null, track: { t: number; x: number }[] = []
    const down = (e: PointerEvent) => { if (e.button || (e.target as Element).closest('button')) return; from = { x: e.clientX, y: e.clientY, id: e.pointerId }; way = null; track = []; el.setPointerCapture(e.pointerId) }
    const drag = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x, dy = e.clientY - from.y
      if (!way && Math.hypot(dx, dy) > 9) way = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      track.push({ t: e.timeStamp, x: e.clientX }); if (track.length > 6) track.shift()
      if (way === 'x') live.space?.reel?.drag(dx)
    }
    const up = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x, dy = e.clientY - from.y, a = track[0], b = track.at(-1), v = a && b && b.t > a.t && e.timeStamp - b.t < 80 ? (b.x - a.x) / (b.t - a.t) : 0
      from = null
      if (way === 'x') return live.space?.reel?.drop(dx, v)
      if (e.type === 'pointercancel') return
      if (way === 'y') { if (dy > innerHeight * 0.12) leave(); return }
      if (e.pointerType === 'mouse') { pause(); reach() }
      else if (el.classList.contains('near')) { clearTimeout(rest.current); setNear(false) }
      else reach(4200)
    }
    const s = { t: 0, sum: 0, done: false, max: 0, low: 0, at: 0 }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey) return
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, t = performance.now(), size = Math.abs(d)
      // What's left of a sweep keeps coming after the fingers have gone. Only a new push is a new picture.
      if (t - s.t > 90 || (s.done && size > s.low * 1.8 + 6)) { s.sum = 0; s.done = false; s.low = Infinity }
      s.t = t; s.low = Math.min(s.low, size); s.sum += d
      if (!s.done && Math.abs(s.sum) > 60 && t - s.at > 220) { s.done = true; s.low = size; s.at = t; step(Math.sign(s.sum)) }
    }
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', drag); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { cancelAnimationFrame(raf); clearTimeout(rest.current); removeEventListener('pointermove', move); removeEventListener('keydown', key); document.removeEventListener('visibilitychange', hide); void lock?.release() }
  }, [on])
  if (!now) return null
  const { albums, k, paused, film } = now
  return (
    <div class={`show look-${LOOK}` + (near || paused ? ' near' : '')} ref={root}>
      {said.value && <p class="show-said">{said.value}</p>}
      <button class="show-out" aria-label="Stop playing" onClick={leave}><Icon.Close /></button>
      {LOOK === 'a' && <div class="show-keys"><div class="pics"><Before /><Hold paused={paused} /><After />{film && <Sound />}</div><Spines albums={albums} k={k} /></div>}
      {LOOK === 'b' && <div class="show-keys"><Other a={albums[k - 1]} d={-1} /><div class="pics"><Before /><Hold paused={paused} /><After />{film && <Sound />}</div><Other a={albums[k + 1]} d={1} /></div>}
      {LOOK === 'c' && <><Spines albums={albums} k={k} few /><Before /><After /><div class="show-keys"><div class="pics"><Hold paused={paused} />{film && <Sound />}</div></div></>}
      <div class="sr" aria-live="polite">{albums[k].label}</div>
    </div>
  )
}
