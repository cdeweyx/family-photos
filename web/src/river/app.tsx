import { Fragment } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import type { Catalog } from '../core/types.ts'
import { PHOTO, Space, type Frame } from './space.ts'
import { listen } from './input.ts'
import { titleOf, when } from './groups.ts'
import { Labels } from './labels.ts'
import { Shelf } from './shelf.ts'
import { Name } from './mark.tsx'
import { Strip, type StripHandle } from './strip.tsx'
import { wake } from './sound.ts'
import { One, toggleMute, togglePlay } from './one.tsx'
import { WAYS, books, current, everythingBack, unshelve, widen } from './views.ts'
import { Dock, choosing, seek, up, useGlass } from './dock.tsx'
import { Show } from './show.tsx'
import { end, leave, pause, play, show, step, turn } from './play.ts'
import { listenIn } from './said.ts'
import { asked as stillIn } from '../core/shut.ts'
import { address, follow, kept, listenBack } from './back.ts'
import { base, by, cat as shown, center, chrome, full, HOSTED, level, live, muted, narrowed, open, playing, ready, tell, toast } from './store.ts'
import { sink } from '../core/under.ts'
import { SMALL } from './small.ts'
import { narrow } from '../core/size.ts'
import * as Icon from './icons.tsx'

const failed = signal(false)
export function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const strip = useRef<StripHandle | null>(null)
  const words = useRef<Labels | null>(null)
  const edges = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const cat = shown.value!

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const small = Math.min(innerWidth, innerHeight) < 700
    let space: Space
    try { space = new Space(canvas.current!, cat, { held: small ? 'phone' : matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desk', reduced: reduced.matches, made: base.value!.items }) } catch { return void (failed.value = true) }
    // The graphics card was taken away (a long sleep, another app). Coming back, the page opens again on the same picture.
    canvas.current!.addEventListener('webglcontextlost', (e) => { e.preventDefault(); end(); space.lost = true })
    canvas.current!.addEventListener('webglcontextrestored', () => location.reload())
    live.space = space
    space.head = 22
    reduced.addEventListener('change', () => (space.reduced = reduced.matches))
    space.muted = muted.value
    const paint = (t: number) => { space.tick(t); requestAnimationFrame(paint) }
    let later = 0
    const size = () => {
      clearTimeout(later)
      // A phone's address bar comes and goes. That never cuts a move short: the room is measured again once it's over.
      if (small && innerWidth === space.W && space.busy) return void (later = window.setTimeout(size, 120))
      space.size(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, small ? 2.5 : 2), sink())
    }
    const lab = new Labels(labels.current!)
    const shelf = new Shelf()
    space.onNumber = (x, y) => shelf.at(x, y)
    let idle = 0
    const rest = (reach: boolean) => {
      clearTimeout(idle)
      if (show.value) return
      // Moving around inside a picture isn't reaching for a control.
      if (!chrome.value && (reach || level.value <= 4.2)) chrome.value = true
      idle = window.setTimeout(function still() {
        // Not while it's telling you about a photo you're saving, or needs another tap.
        if (document.querySelector('.save.telling')) return void (idle = window.setTimeout(still, 1300))
        // Once your hands are still, there's only the picture.
        if (open.value >= 0 && (!narrow() || level.value > 4.2 || full.value) && !show.value && !document.querySelector('.one :focus-visible, .top :focus-visible') && !(HOVERS && document.querySelector('.one :hover, .top > :hover'))) chrome.value = false
      }, level.value > 4.2 ? 1300 : full.value ? 2600 : 5200)
    }
    space.onAir = (on, ask) => { up.value = on; choosing.value = on && ask }
    space.onLayout = () => strip.current?.layout()
    space.onFrame = (f: Frame) => {
      const was = level.value
      level.value = Math.round(f.z * 4) / 4
      // Up close it's only the picture, until you reach for something.
      if (was <= 4.2 && level.value > 4.2) chrome.value = false
      follow()
      if (f.center !== center.value) center.value = f.center
      shelf.place(f, space)
      lab.draw(f, space)
      strip.current?.draw(f)
      halo(ring.current!, space)
      // What's written over the room goes dark with it.
      const lit = space.reel ? String(1 - Math.min(1, space.reel.dark * 1.6)) : ''
      if (labels.current!.style.opacity !== lit) labels.current!.style.opacity = lit
      const [left, right] = space.more
      edges.current?.classList.toggle('left', left)
      edges.current?.classList.toggle('right', right)
    }
    space.onOpen = (i) => {
      open.value = i
      if (i < 0) full.value = false
      address(i)
      void listenIn(i >= 0 ? space.items[i] : null)
      rest(true)
    }
    space.onVideo = (el) => {
      playing.value = !!el
      if (!el) return
      muted.value = space.muted
      el.onplay = () => (playing.value = true)
      el.onerror = () => { if (live.space?.video !== el) return; playing.value = false; void stillIn(); tell(HOSTED.value ? "This film won't play right now. Try it again in a minute." : "This film won't play. Its file may have moved, or be waiting in iCloud.") }
      el.onpause = () => (playing.value = false)
    }
    space.onPlaying = (on) => (playing.value = on)
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, { capture: true, passive: true })
    space.onSilenced = () => (muted.value = true)
    space.onTapOpen = () => { if (space.items[space.open]?.k === 's') togglePlay(); else full.value = !full.value }
    // The first of the two already paused it, so the second puts that right.
    space.onTapTwice = (mouse) => { togglePlay(); if (mouse) full.value = !full.value }
    words.current = lab
    space.onWords = (x, y) => lab.at(x, y)
    space.onInput = () => {
      rest(false)
    }
    addEventListener('pointerdown', () => { if (chrome.value) rest(true) }, { capture: true, passive: true })
    addEventListener('pointermove', (e: PointerEvent) => { if (!e.buttons && (e.movementX || e.movementY)) rest(true) }, { passive: true })
    addEventListener('keydown', () => rest(true))
    // The keys have a ring that shows what Enter opens. It goes as soon as a hand does something.
    let pressed = 0
    addEventListener('keydown', () => { pressed = performance.now() }, true)
    addEventListener('pointerdown', () => space.letGoOfKeys(), { capture: true, passive: true })
    // What's left of a sweep keeps coming for a moment after the fingers have gone.
    addEventListener('wheel', () => { if (performance.now() - pressed > 700) space.letGoOfKeys() }, { capture: true, passive: true })
    addEventListener('pointermove', (e: PointerEvent) => { if (e.movementX || e.movementY) space.letGoOfKeys() }, { passive: true })
    stage.current!.addEventListener('focus', () => { if (document.body.classList.contains('tabbed')) { space.keyed = true; space.wake() } })
    stage.current!.addEventListener('blur', () => space.wake())
    // The ring around the whole room is for finding your place with Tab, not for every key.
    addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Tab') document.body.classList.add('tabbed') }, true)
    addEventListener('pointerdown', () => document.body.classList.remove('tabbed'), true)
    addEventListener('resize', size)
    size()
    // Every album at once, or the one picture a link asked for. After a reload, wherever you were.
    const find = (id: string) => cat.items.findIndex((it) => it.id === id), asked = find(location.hash.slice(1)), was = kept(), spot = was ? find(was.id) : -1
    let same = was && unshelve(cat, was)
    if (same && asked >= 0 && !same.some((g) => g.items.includes(asked))) { same = null; unshelve(cat, { way: 'year' }) }
    space.show(same ?? books(cat, 'year'), { z: 0, instant: true })
    if (space.groupOf[asked] >= 0) space.cut(asked)
    else {
      if (location.hash) address(-1)
      if (same && space.groupOf[spot] >= 0) space.stay(spot, was!.z, was!.x)
    }
    listenBack(stepOut, (id) => { const i = space.items.findIndex((it) => it.id === id); if (i < 0 || space.groupOf[i] < 0) return false; end(); space.cut(i); return true })
    listen(stage.current!, space, { onKey: keys })
    const stop = effect(() => { space.chrome.to = chrome.value && !full.value ? 1 : 0; space.glass.alone = full.value; space.wake() })
    ready.value = true
    // Nothing waits for a picture. A canvas is black until it's first drawn on, so it only waits for that.
    requestAnimationFrame((t) => { paint(t); canvas.current!.style.visibility = 'visible' })
    ;(window as never as { space: Space }).space = space
    return stop
  }, [])

  // A saved change can move pictures, so the space starts over with the new order and stays where it was.
  useEffect(() => {
    const s = live.space
    // While it plays, the room behind waits.
    if (!s || s.cat === cat || show.value) return
    const id = s.items[s.open >= 0 ? s.open : s.centerItem()]?.id
    const groups = current(cat)
    words.current?.clear()
    s.replace(cat, groups, Math.max(0, cat.items.findIndex((i) => i.id === id)))
  }, [cat, !show.value])

  const o = open.value
  const i = o >= 0 ? cat.items[o] : null
  const quiet = !chrome.value || full.value
  if (failed.value) return <p class="broken">This browser can't draw the pictures. Try the latest Safari or Chrome.</p>
  return (
    <main class={['app', SMALL.value && 'small', narrowed.value && 'sought', o >= 0 && 'opened', o >= 0 && level.value > 4.2 && 'inside', quiet && 'quiet', show.value && 'showing', level.value < 0.5 && 'home', up.value && 'up', full.value && 'full', full.value && chrome.value && 'handy'].filter(Boolean).join(' ')}>
      <div class="stage" ref={stage} inert={!!show.value} role="application" tabIndex={0} aria-label="The timeline. Left and right arrow keys move through time, Enter opens what you're on, up and down move closer and farther, Escape goes back out.">
        <canvas ref={canvas} style={{ visibility: 'hidden' }} />
        <div class="labels" ref={labels} aria-hidden="true" />
        <div class="ring" ref={ring} aria-hidden="true" />
      </div>
      <div class="top" inert={!!show.value}>
        <Name onClick={() => goHome(cat)} />
        <WayBack />
        {HOSTED.value && level.value < 0.5 && (SMALL.value ? choosing.value : !up.value) && <form class="sign-out" method="post" action="/"><input type="hidden" name="out" value="1" /><button>Sign Out</button></form>}
      </div>
      <Dock cat={cat} />
      {full.value && o >= 0 && <Shut />}
      <One cat={cat} />
      <div class="edges" ref={edges} inert={level.value < 1 || level.value > 3 || !!show.value}>
        <button class="earlier" aria-label="Earlier" onClick={() => live.space!.page(-1)}><Icon.Left /></button>
        <button class="later" aria-label="Later" onClick={() => live.space!.page(1)}><Icon.Right /></button>
      </div>
      <Strip cat={cat} handle={strip} />
      <Show />
      {toast.value && <div class="toast" role="status">{toast.value}</div>}
      <div class="sr" aria-live="polite">{i ? spoken(cat, o) : on.value}</div>
    </main>
  )
}

/** A picture in words, for someone who can't see it: what it's called, when it was, and which one of its album. */
function spoken(cat: Catalog, i: number): string {
  const s = live.space!, it = cat.items[i], title = titleOf(cat, it, i), [n, of] = s.placeOf(i)
  return [title, when(title, it.d, it.conf), `${it.k === 's' ? 'film' : 'photo'} ${n} of ${of}`, s.bookOf(i)].filter(Boolean).join(', ')
}
/** What the keys are on, in words. */
const on = signal('')
let onto = ''
/** Around what Enter opens. */
function halo(el: HTMLElement, s: Space) {
  const r = document.activeElement?.closest('button, input, .strip, .one') ? null : s.ring(), m = r && s.mark()
  el.classList.toggle('on', !!r)
  if (r) { const p = 5; el.style.transform = `translate3d(${(r[0] - p).toFixed(1)}px,${(r[1] - p).toFixed(1)}px,0)`; el.style.width = `${(r[2] + p * 2).toFixed(1)}px`; el.style.height = `${(r[3] + p * 2).toFixed(1)}px` }
  const now = m ? `${m.i} ${s.z.to}` : ''
  if (now === onto) return
  onto = now
  on.value = !m ? '' : s.z.to < 0.5 ? `${s.bookOf(m.i)}, album, ${s.placeOf(m.i)[1]} pictures` : spoken(s.cat, m.i)
}

/** The way out of a picture that has the whole screen. It's always there. */
function Shut() {
  const ref = useGlass('more')
  return <button class="shut" ref={ref as never} aria-label="Close" onClick={() => { if (level.value > 4.2) live.space!.back(); full.value = false; chrome.value = true }}><Icon.Close /></button>
}

/** One plain way back, always in the same place, that says where it goes. */
function WayBack() {
  const ref = useGlass('more'), z = level.value, at = open.value >= 0 ? open.value : center.value, s = live.space
  if (!s || full.value || z < 0.5) return null
  const all = narrowed.value ? 'All of These' : WAYS.find((w) => w.id === by.value)!.all, book = s.bookOf(at)
  const [say, go] = z > 4.2 ? ['Zoom Out', () => s.back()]
    : z >= PHOTO - 0.25 && s.backTo() > 0.5 ? [innerWidth >= 700 ? `Back to ${book}` : book.length <= 10 ? book : innerWidth < 360 ? 'Album' : 'The Album', () => s.back()]
    // The narrowest phones have the name and one short word.
    : [innerWidth < 360 ? 'All' : all, () => (z >= PHOTO - 0.25 ? s.back() : s.go(s.centerItem(), 0, { remember: false }))] as const
  return <button class="way-back" ref={ref as never} onClick={go} aria-label={say === 'All' ? all : /^(Back|All|Every|Zoom)/.test(say) ? undefined : `Back to ${book}`}><Fragment key={say}><Icon.Left /><span class="say">{say}</span></Fragment></button>
}

/** The name goes back to every year at once, from anywhere. */
function goHome(cat: Catalog) {
  const s = live.space!
  if (by.value !== 'year' || narrowed.value) everythingBack(cat)
  else if (s.z.to > 0.5) s.go(s.centerItem(), 0, { remember: false })
  else if (up.value) s.settle()
}

/** One step out from wherever this is: Escape, and the browser's Back. False when there's nowhere further out. */
function stepOut(): boolean {
  const s = live.space!
  if (show.value) leave()
  else if (full.value && s.z.to < 4.2) { full.value = false; chrome.value = true }
  else if (up.value) s.settle()
  else if (s.z.to >= 0.5) { s.back(); s.onInput() }
  else if (narrowed.value) widen(shown.value!)
  else return false
  return true
}

const HOVERS = matchMedia('(hover: hover)').matches
function keys(e: KeyboardEvent): boolean {
  const s = live.space!
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !e.metaKey)) { seek(); return true }
  if (e.metaKey || e.ctrlKey || e.altKey) return false
  if (show.value) {
    if (e.key === ' ') { if ((e.target as Element).closest?.('.show button')) return false; pause() }
    else if (e.key === 'ArrowRight') step(1)
    else if (e.key === 'ArrowLeft') step(-1)
    else if (e.key === 'ArrowDown' || e.key === 'PageDown') turn(1)
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') turn(-1)
    else if (e.key === 'm') toggleMute()
    else if (e.key === 'p' || e.key === 'Escape') leave()
    // Everything behind it is out of reach until it's over.
    else return e.key !== 'Tab' && !(e.key === 'Enter' && (e.target as Element).closest?.('.show button'))
    return true
  }
  if (e.key === 'p') { play(); return true }
  if (e.key === 'Escape') return stepOut()
  if (s.open >= 0) {
    if (e.key === ' ' && s.video) { togglePlay(); return true }
    if (e.key === 'm') { toggleMute(); return true }
    if (e.key === 'o') { s.original(true); for (const e of ['keyup', 'blur']) addEventListener(e, () => s.original(false), { once: true }); return true }
  }
  return false
}
