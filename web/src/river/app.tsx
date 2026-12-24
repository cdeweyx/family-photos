import { useEffect, useRef } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import type { Catalog } from '../core/types.ts'
import { Space, type Frame } from './space.ts'
import { listen } from './input.ts'
import { timeline } from './groups.ts'
import { Labels } from './labels.ts'
import { Line } from './line.ts'
import { Mark } from './mark.tsx'
import { Strip, type StripHandle } from './strip.tsx'
import { OpenBar, toggleMute, togglePlay, titleOf } from './openbar.tsx'
import { Readout } from './readout.tsx'
import { Intro, startIntro, skipIntro } from './intro.tsx'
import { SearchBox } from './search.tsx'
import { InfoPanel, AboutPanel } from './panels.tsx'
import { current, openTab, widen } from './views.ts'
import { Show } from './show.tsx'
import { why } from './find.ts'
import { Telling } from './tell.tsx'
import { hush } from './voice.ts'
import { Tags, type TagsHandle } from './tags.tsx'
import { next, pause, play, show, stop as stopShow } from './play.ts'
import { listenIn } from './said.ts'
import { People } from './people.tsx'
import { SameAge } from './age.tsx'
import { say } from '../core/time.ts'
import { asking, base, before, cat as shown, center, chrome, edits, hover, intro, level, live, muted, narrowed, open, panel, playing, query, scrubbing, searching, seen, tab, tell, telling, toast, type Tab } from './store.ts'
import { NAME } from './store.ts'
import * as Icon from './icons.tsx'

const TABS: { id: Tab; label: string }[] = [
  { id: 'people', label: 'People' },
  { id: 'places', label: 'Places' },
  { id: 'traditions', label: 'Traditions' },
  { id: 'age', label: 'Same age' },
]


export function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLCanvasElement>(null)
  const strip = useRef<StripHandle | null>(null)
  const words = useRef<Labels | null>(null)
  const tags = useRef<TagsHandle | null>(null)
  const asked = useRef(-1)
  const cat = shown.value!

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const small = Math.min(innerWidth, innerHeight) < 700
    const space = new Space(canvas.current!, cat, { small, reduced: reduced.matches })
    live.space = space
    reduced.addEventListener('change', () => (space.reduced = reduced.matches))
    space.muted = muted.value
    const size = () => space.size(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, small ? 2.5 : 2))
    const lab = new Labels(labels.current!)
    const road = new Line(line.current!)
    space.onNumber = (x, y) => road.at(x, y)
    lab.describe = (i) => { const it = space.items[i]; if (space.z.x > 0.8 && !(narrowed.value && query.value)) return ['', '']; const title = titleOf(space.cat, it, i); return [title, (narrowed.value && query.value && why(it, query.value, title)) || say(it.d.split('T')[0], it.conf)] }
    let idle = 0
    const rest = (reach: boolean) => {
      clearTimeout(idle)
      if (show.value) return
      // Moving around inside a picture isn't reaching for a control.
      if (!chrome.value && (reach || level.value <= 4.2)) chrome.value = true
      idle = window.setTimeout(() => {
        // An open picture gets the whole room once your hands are still.
        if (open.value >= 0 && !before.value && !show.value && !asking.value && !telling.value && !panel.value && !searching.value && !document.activeElement?.closest('.openbar, .strip, .top')) chrome.value = false
      }, level.value > 4.2 ? 1300 : 2600)
    }
    space.onLayout = () => strip.current?.layout()
    space.onFrame = (f: Frame) => {
      const was = level.value
      level.value = Math.round(f.z * 4) / 4
      // Up close it's only the picture, until you reach for something.
      if (was <= 4.2 && level.value > 4.2 && !panel.value) chrome.value = false
      if (f.z > 1.5 && !seen.value && !intro.value) { seen.value = true; localStorage.setItem('seen', '1') }
      if (f.z > 2.5) tags.current?.place(f.openRect)
      if (f.center !== center.value) center.value = f.center
      if (f.hover !== hover.value) hover.value = f.hover
      scrubbing.value = f.scrubbing
      road.draw(f, space)
      lab.draw(f, space)
      strip.current?.draw(f)
    }
    space.onOpen = (i) => {
      open.value = i
      before.value = false
      if (i !== asked.current) { asking.value = telling.value = false; if (!show.value) hush() }
      asked.current = i
      if (i < 0 && panel.value === 'info') panel.value = null
      // The address follows the open picture, so a reload or a bookmark comes back to it.
      if (!intro.value) history.replaceState(null, '', i >= 0 ? `#${space.items[i].id}` : location.pathname + location.search)
      void listenIn(i >= 0 ? space.items[i] : null)
      rest(true)
    }
    space.onVideo = (el) => {
      playing.value = !!el
      if (!el) return
      muted.value = space.muted
      el.onplay = () => (playing.value = true)
      el.onerror = () => { if (live.space?.video === el) tell("This film won't play. Its file may have moved, or be waiting in iCloud.") }
      el.onpause = () => (playing.value = false)
    }
    space.onSilenced = () => (muted.value = true)
    space.onTapOpen = () => { if (asking.value || telling.value) asking.value = telling.value = false; else if (space.video) togglePlay(); else chrome.value = !chrome.value }
    words.current = lab
    space.onInput = () => {
      if (intro.value) skipIntro()
      stopShow()
      rest(false)
    }
    addEventListener('pointermove', (e: PointerEvent) => { if (!e.buttons && (e.movementX || e.movementY)) rest(true) }, { passive: true })
    addEventListener('keydown', () => rest(true))
    // The ring around the whole room is for finding your place with Tab, not for every key.
    addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Tab') document.body.classList.add('tabbed') }, true)
    addEventListener('pointerdown', () => document.body.classList.remove('tabbed'), true)
    addEventListener('resize', size)
    size()
    space.show(timeline(cat), { z: 0, instant: true })
    listen(stage.current!, space, { onKey: keys })
    const named = effect(() => { if (asking.value || telling.value || before.value) chrome.value = true })
    const stop = effect(() => { space.chrome.to = chrome.value && !intro.value ? 1 : 0; space.wake() })
    const rests = effect(() => { space.paused = tab.value === 'people' || tab.value === 'age'; space.wake() })
    const shift = effect(() => { space.aside.to = panel.value === 'info' && innerWidth >= 900 ? 340 : 0; space.wake() })
    void space.gpu.tex.microReady.then(() => {
      startIntro(space, shown.value!)
      const loop = (t: number) => { space.tick(t); requestAnimationFrame(loop) }
      requestAnimationFrame(loop)
    })
    ;(window as never as { space: Space }).space = space
    return () => { stop(); shift(); rests(); named() }
  }, [])

  // A saved change can move pictures, so the space starts over with the new order and stays where it was.
  useEffect(() => {
    const s = live.space
    if (!s || s.cat === cat) return
    const id = s.items[s.open >= 0 ? s.open : s.centerItem()]?.id
    const v = current(cat)
    words.current?.clear()
    s.replace(cat, v.groups, Math.max(0, cat.items.findIndex((i) => i.id === id)), v.lanes)
  }, [cat])

  const o = open.value
  const i = o >= 0 ? cat.items[o] : null
  const quiet = !chrome.value || intro.value
  return (
    <div class={['app', o >= 0 && 'opened', o >= 0 && level.value > 4.2 && 'inside', panel.value && 'paneled', quiet && 'quiet', show.value && 'showing', level.value < 0.5 && (tab.value === 'places' || tab.value === 'traditions') && 'shelves', searching.value && 'searching', tab.value].filter(Boolean).join(' ')}>
      <div class="stage" ref={stage} inert={tab.value === 'people' || tab.value === 'age'} role="application" tabIndex={0} aria-label="The timeline. Arrow keys move through time, up and down move closer and farther, Escape goes back out.">
        <canvas ref={canvas} />
        <canvas ref={line} class="line" aria-hidden="true" />
        <div class="labels" ref={labels} aria-hidden="true" />
      </div>
      <div class="shade" aria-hidden="true" />
      <div class="top">
        <button class="home-link" onClick={() => goHome(cat)} aria-label={`${NAME.value}. Every year at once`}><Mark />{NAME.value}</button>
        <nav class="ways" aria-label="Ways to look">
          {narrowed.value && <button onClick={() => widen(cat)}>Show everything</button>}
          {TABS.map((t) => (
            <button key={t.id} aria-current={tab.value === t.id ? 'page' : undefined} onClick={() => { panel.value = null; openTab(cat, t.id) }}>{t.label}</button>
          ))}
          <button class="go" onClick={play}>Play</button>
          <button onClick={() => (searching.value = true)}>Search</button>
          <button aria-label="About this archive" aria-pressed={panel.value === 'about'} onClick={() => (panel.value = panel.value === 'about' ? null : 'about')}><Icon.Dots /></button>
        </nav>
      </div>
      <Readout cat={cat} />
      {tab.value === 'people' && <People cat={cat} />}
      {tab.value === 'age' && <SameAge cat={cat} />}
      <OpenBar cat={cat} />
      <Strip cat={cat} handle={strip} />
      {searching.value && <SearchBox cat={cat} />}
      {panel.value === 'info' && i && <InfoPanel key={i.id} cat={cat} it={i} n={o} />}
      {panel.value === 'about' && <AboutPanel cat={cat} />}
      {o >= 0 && !quiet && level.value < 4.2 && <>
        <button class="turn before" aria-label="Earlier" onClick={() => live.space!.step(-1)}><Icon.Back /></button>
        <button class="turn after" aria-label="Later" onClick={() => live.space!.step(1)}><Icon.Back /></button>
      </>}
      <Tags cat={cat} handle={tags} />
      {telling.value && i && <Telling key={i.id} it={i} title={titleOf(cat, i, o)} />}
      <Show />
      <Intro />
      {toast.value && <div class="toast" role="status">{toast.value.text}{toast.value.undo && <button onClick={() => { toast.value?.undo?.(); toast.value = null }}>Undo</button>}</div>}
      <div class="sr" aria-live="polite">{i ? [titleOf(cat, i, o), say(i.d, i.conf)].filter(Boolean).join(', ') : ''}</div>
    </div>
  )
}

/** The name goes back to every year at once, from anywhere. */
function goHome(cat: Catalog) {
  panel.value = null
  const s = live.space!
  if (tab.value !== 'time' || narrowed.value) { openTab(cat, 'time'); s.go(s.centerItem(), 0, { remember: false }) } else if (s.z.to > 0.5) s.go(s.centerItem(), 0, { remember: false })
}

function keys(e: KeyboardEvent): boolean {
  const s = live.space!
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !e.metaKey)) return (searching.value = true)
  if (e.metaKey || e.ctrlKey || e.altKey) return false
  if (show.value) {
    if (e.key === ' ') pause()
    else if (e.key === 'ArrowRight') next(1)
    else if (e.key === 'ArrowLeft') next(-1)
    else if (e.key === 'm') toggleMute()
    else if (e.key === 'Escape' || e.key === 'p') stopShow()
    else return false
    return true
  }
  if (e.key === 'p') { play(); return true }
  if (tab.value === 'people' || tab.value === 'age') {
    if (e.key !== 'Escape') return false
    openTab(shown.value!, 'time')
    return true
  }
  if (e.key === 'Escape' && (asking.value || telling.value)) { asking.value = telling.value = false; return true }
  if (e.key === 'Escape' && panel.value) { panel.value = null; return true }
  if (e.key === 'Escape' && s.z.to < 0.5 && narrowed.value) { widen(shown.value!); return true }
  if (s.open >= 0) {
    if (e.key === ' ' && s.video) { togglePlay(); return true }
    if (e.key === 'm') { toggleMute(); return true }
    if (e.key === 'i') { panel.value = panel.value === 'info' ? null : 'info'; return true }
    if (e.key === 'o') { s.toggleBefore(); before.value = s.showBefore; return true }
  }
  return false
}
void base; void edits
