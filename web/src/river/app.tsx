import { useEffect, useRef } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import type { Catalog } from '../core/types.ts'
import { Space, type Frame } from './space.ts'
import { listen } from './input.ts'
import { timeline } from './groups.ts'
import { Labels } from './labels.ts'
import { Shelf } from './shelf.ts'
import { Contents, type ContentsHandle } from './contents.tsx'
import { Mark } from './mark.tsx'
import { Strip, type StripHandle } from './strip.tsx'
import { wake } from './sound.ts'
import { OpenBar, toggleMute, togglePlay, titleOf } from './openbar.tsx'
import { Chosen } from './readout.tsx'
import { Intro, startIntro, skipIntro } from './intro.tsx'
import { SearchBox } from './search.tsx'
import { InfoPanel, AboutPanel } from './panels.tsx'
import { current, openTab, widen } from './views.ts'
import { Show } from './show.tsx'
import { why } from './find.ts'
import { Telling } from './tell.tsx'
import { hush } from './voice.ts'
import { Tags, type TagsHandle } from './tags.tsx'
import { TapeLabel, type TapeLabelHandle } from './tapelabel.tsx'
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
  const front = useRef<HTMLCanvasElement>(null)
  const contents = useRef<ContentsHandle | null>(null)
  const strip = useRef<StripHandle | null>(null)
  const words = useRef<Labels | null>(null)
  const tags = useRef<TagsHandle | null>(null)
  const edges = useRef<HTMLDivElement>(null)
  const written = useRef<TapeLabelHandle | null>(null)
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
    const shelf = new Shelf(front.current!)
    space.onNumber = (x, y) => shelf.at(x, y)
    lab.describe = (i) => { const it = space.items[i]; if (space.z.x > 0.8 && !(narrowed.value && query.value)) return ['', '']; const title = titleOf(space.cat, it, i); return [title, (narrowed.value && query.value && why(it, query.value, title)) || say(it.d.split('T')[0], it.conf)] }
    let idle = 0
    const rest = (reach: boolean) => {
      clearTimeout(idle)
      if (show.value) return
      // Moving around inside a picture isn't reaching for a control.
      if (!chrome.value && (reach || level.value <= 4.2)) chrome.value = true
      idle = window.setTimeout(() => {
        // An open picture gets the whole room once your hands are still.
        if (open.value >= 0 && (innerWidth >= 700 || level.value > 4.2) && !before.value && !show.value && !asking.value && !telling.value && !panel.value && !searching.value && !document.activeElement?.closest('.beside, .strip, .top') && !(HOVERS && document.querySelector('.beside:hover, .strip:hover, .top > :hover'))) chrome.value = false
      }, level.value > 4.2 ? 1300 : 5200)
    }
    space.onLayout = () => { strip.current?.layout(); contents.current?.layout() }
    space.onFrame = (f: Frame) => {
      const was = level.value
      level.value = Math.round(f.z * 4) / 4
      // Up close it's only the picture, until you reach for something.
      if (was <= 4.2 && level.value > 4.2 && !panel.value) chrome.value = false
      // Going into a year from a search puts the search away. What it found stays.
      if (was < 0.75 && level.value >= 0.75) searching.value = false
      if (f.z > 1.5 && !seen.value && !intro.value) { seen.value = true; localStorage.setItem('seen', '1') }
      if (f.z > 2.5) tags.current?.place(f.openRect)
      if (f.center !== center.value) center.value = f.center
      if (f.hover !== hover.value) hover.value = f.hover
      scrubbing.value = f.scrubbing
      shelf.draw(f, space)
      contents.current?.draw(f, shelf.hits)
      lab.draw(f, space)
      strip.current?.draw(f)
      written.current?.draw(f)
      // The words change color as the light goes, not before or after.
      stage.current!.parentElement!.toggleAttribute('data-dusk', space.dusk > 0.5)
      const [left, right] = space.more
      edges.current?.classList.toggle('left', left)
      edges.current?.classList.toggle('right', right)
      // What's being said is written along the bottom of the picture itself.
      if (f.open >= 0) document.documentElement.style.setProperty('--said', `${Math.max(16, innerHeight - f.openRect[1] - f.openRect[3] / 2 + 14).toFixed(0)}px`)
    }
    space.onOpen = (i) => {
      open.value = i
      before.value = false
      // The search did its job once you've opened something it found.
      if (i >= 0) searching.value = false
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
    space.onPlaying = (on) => (playing.value = on)
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, { capture: true, passive: true })
    space.onSilenced = () => (muted.value = true)
    space.onTapOpen = () => { if (asking.value || telling.value) asking.value = telling.value = false; else if (space.video) togglePlay(); else chrome.value = !chrome.value }
    words.current = lab
    space.onInput = () => {
      if (intro.value) skipIntro()
      stopShow()
      rest(false)
    }
    addEventListener('pointerdown', () => { if (chrome.value) rest(true) }, { capture: true, passive: true })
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
    void space.gpu.tex.microReady.then(() => {
      startIntro(space, shown.value!)
      const loop = (t: number) => { space.tick(t); requestAnimationFrame(loop) }
      requestAnimationFrame(loop)
    })
    ;(window as never as { space: Space }).space = space
    return () => { stop(); rests(); named() }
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
        <canvas ref={front} class="front" aria-hidden="true" />
        <div class="labels" ref={labels} aria-hidden="true" />
        <TapeLabel cat={cat} handle={written} />
      </div>
      <Contents cat={cat} handle={contents} />
      <div class="shade" aria-hidden="true" />
      <div class="top">
        <button class="home-link" onClick={() => goHome(cat)} aria-label={`${NAME.value}. Every year at once`}><Mark />{NAME.value}</button>
        <WayBack cat={cat} />
        <Chosen />
        <nav class="ways" aria-label="Ways to look">
          {TABS.map((t) => (
            <button key={t.id} aria-current={tab.value === t.id ? 'page' : undefined} onClick={() => { panel.value = null; openTab(cat, t.id) }}>{t.label}</button>
          ))}
          <button aria-label="Search" onClick={() => (searching.value = true)}><Icon.Search /><span class="long">Search</span></button>
          <button class="go" onClick={play}><Icon.Play />Play all</button>
          <button aria-label="About this archive" aria-pressed={panel.value === 'about'} onClick={() => (panel.value = panel.value === 'about' ? null : 'about')}><Icon.Dots /></button>
        </nav>
      </div>
      {tab.value === 'people' && <People cat={cat} />}
      {tab.value === 'age' && <SameAge cat={cat} />}
      <OpenBar cat={cat} />
      <div class="edges" ref={edges} inert={level.value < 1 || level.value > 3}>
        <button class="earlier" aria-label="Earlier" onClick={() => live.space!.page(-1)}><Icon.Left /></button>
        <button class="later" aria-label="Later" onClick={() => live.space!.page(1)}><Icon.Right /></button>
      </div>
      <Strip cat={cat} handle={strip} />
      {searching.value && <SearchBox cat={cat} />}
      {panel.value === 'info' && i && <InfoPanel key={i.id} cat={cat} it={i} n={o} />}
      {panel.value === 'about' && <AboutPanel cat={cat} />}
      <Tags cat={cat} handle={tags} />
      {telling.value && i && <Telling key={i.id} it={i} title={titleOf(cat, i, o)} />}
      <Show />
      <Intro />
      {toast.value && <div class="toast" role="status">{toast.value.text}{toast.value.undo && <button onClick={() => { toast.value?.undo?.(); toast.value = null }}>Undo</button>}</div>}
      <div class="sr" aria-live="polite">{i ? [titleOf(cat, i, o), say(i.d, i.conf)].filter(Boolean).join(', ') : ''}</div>
    </div>
  )
}

/** One plain way back, always in the same place, that says where it goes. */
function WayBack({ cat }: { cat: Catalog }) {
  const z = level.value, t = tab.value, early = intro.value, at = open.value >= 0 ? open.value : center.value, set = narrowed.value
  const s = live.space
  if (!s || early) return null
  const page = t === 'people' || t === 'age'
  if (page || (z < 0.5 && (t !== 'time' || set))) return <button class="way-back" onClick={() => goHome(cat)}><Icon.Left />All years</button>
  if (z < 0.5) return null
  if (z >= 3.75) return <button class="way-back" onClick={() => s.back()}><Icon.Left />{z > 4.2 ? 'Whole picture' : s.backTo() > 0.5 ? `Back to ${s.yearOf(at)}` : t === 'time' ? set ? 'All of these' : 'All years' : 'Back to ' + t}</button>
  return <button class="way-back" onClick={() => s.go(s.centerItem(), 0, { remember: false })}><Icon.Left />{t === 'time' ? set ? 'All of these' : 'All years' : 'All ' + t}</button>
}

/** The name goes back to every year at once, from anywhere. */
function goHome(cat: Catalog) {
  panel.value = null
  const s = live.space!
  if (tab.value !== 'time' || narrowed.value) { openTab(cat, 'time'); s.go(s.centerItem(), 0, { remember: false }) } else if (s.z.to > 0.5) s.go(s.centerItem(), 0, { remember: false })
}

const HOVERS = matchMedia('(hover: hover)').matches
function keys(e: KeyboardEvent): boolean {
  const s = live.space!
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !e.metaKey)) return (searching.value = true)
  if (e.metaKey || e.ctrlKey || e.altKey) return false
  if (show.value) {
    if (e.key === ' ') pause()
    else if (e.key === 'ArrowRight') next(1)
    else if (e.key === 'ArrowLeft') next(-1)
    else if (e.key === 'm') toggleMute()
    else if (e.key === 'Escape' || e.key === 'p') stopShow(true)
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
