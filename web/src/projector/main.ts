import { loadCatalog } from '../core/catalog.ts'
import { Spring, clamp, lerp, rubber, smooth } from '../core/spring.ts'
import { Textures } from '../core/textures.ts'
import { clock, say } from '../core/time.ts'
import { DeepPictures } from './deep.ts'
import { Films } from './films.ts'
import { Gate, SAFE, type Area } from './gate.ts'
import { Hand, SLIDE, gain } from './hand.ts'
import { buildLife, pickBest } from './model.ts'
import { Opening } from './opening.ts'
import { Renderer, type Layer } from './render.ts'
import { Machine } from './sound.ts'
import { Lens, REST, SWELL, Strip } from './strip.ts'
import { Camera, Table } from './table.ts'

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
const canvas = $<HTMLCanvasElement>('#room')
const params = new URLSearchParams(location.search)
const calm = matchMedia('(prefers-reduced-motion: reduce)')

const cat = await loadCatalog()
const life = buildLife(cat)
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
if (!gl) {
  $('#hint').textContent = "This browser can't draw the room. Open it in Chrome or Safari."
  $('#hint').className = 'on'
  throw new Error('no webgl2')
}
const small = Math.min(innerWidth, innerHeight) < 600
const tx = new Textures(gl, cat, small)
const deep = new DeepPictures(gl, cat.items, small ? 3 : 7)
const films = new Films(gl, cat.items)
const view = new Renderer(gl, tx)
const gate = new Gate(life, tx, deep, films)
const machine = new Machine()
const opening = new Opening(...(await Promise.all([
  pickBest(life, life.n - Math.min(160, life.n >> 2), life.n),
  pickBest(life, 0, Math.min(life.n >> 2, 170)),
])))
const hand = new Hand(life.n, opening.from)
const strip = new Strip(life)
const lens = new Lens(strip)
const camera = new Camera()
let table = new Table(life, 1.8)
await tx.microReady

// ---------------------------------------------------------------- the room's measurements
let W = 1, H = 1
let area: Area = { x: 0, y: 0, w: 1, h: 1 }
const STRIP_FOOT = 28
function measure() {
  W = innerWidth
  H = innerHeight
  const phone = W < 600
  const side = phone ? 0 : 24, top = phone ? 12 : 22
  area = { x: side, y: top, w: W - side * 2, h: H - top - STRIP_FOOT - REST - 42 }
  strip.x0 = phone ? 16 : 32
  strip.x1 = W - strip.x0
  strip.reach = Math.min(135, W * 0.17)
  view.resize(W, H, Math.min(2, devicePixelRatio || 1))
  table = new Table(life, area.w / area.h)
  ticks()
}
addEventListener('resize', measure)

// ---------------------------------------------------------------- leaning in and back
/** 0 is the picture. Above it, log2 of how far in. Below it, -1 is the picture's set and -2 is its year. */
const z = new Spring(0, 0.42)
const qx = new Spring(0, 0.3), qy = new Spring(0, 0.3)
let trail: number[] = []
let pinching = 0
let pinchFrom = 0
const level = () => (z.to > 0.02 ? z.to : Math.round(z.to))
function leanTo(to: number, remember = true) {
  if (remember && Math.abs(z.to - to) > 0.01) trail.push(level())
  z.to = to
  z.response = calm.matches ? 0.001 : to > 0 || z.x > 0 ? 0.4 : 0.55
  if (to < 0 && hand.mode !== 'rest') hand.release()
  if (calm.matches) fade = 0.5
}
function leanBack() {
  if (z.to > 0.02) return leanTo(0)
  if (z.to > -2) leanTo(level() - 1)
}
function leanIn(x = W / 2, y = H / 2) {
  if (z.to < 0) return leanTo(level() + 1)
  const it = life.items[life.at[hand.target]]
  if (!it) return
  const [hw, hh] = gate.window(hand.target, area)
  if (z.to < 0.02) {
    qx.set(clamp((x - area.x - area.w / 2) / (hw * 2), -0.5, 0.5))
    qy.set(clamp((y - area.y - area.h / 2) / (hh * 2), -0.5, 0.5))
  }
  leanTo(Math.min(deepest(), z.to < 0.02 ? 1.4 : z.to + 1.3))
}
/** Far enough in that one picture element is about three points across. */
function deepest() {
  const it = life.items[life.at[hand.target]]
  if (!it) return 1
  const [hw] = gate.window(hand.target, area)
  return Math.max(2, Math.log2((it.w * 3) / (hw * 2)))
}
function back() {
  if (running) return run(false)
  const to = trail.pop()
  if (to !== undefined) leanTo(to, false)
  else if (Math.abs(z.to) > 0.02) leanTo(0, false)
}
function pinch(log2: number, x: number, y: number) {
  const now = performance.now()
  if (now - pinching > 160) pinchFrom = level()
  pinching = now
  let to = z.x
  if (to > 0 || (to === 0 && log2 > 0 && pinchFrom >= 0)) {
    const [hw, hh] = gate.window(hand.target, area)
    const cx = area.x + area.w / 2, cy = area.y + area.h / 2
    const s0 = 2 ** Math.max(0, to)
    const max = deepest()
    to += to > max && log2 > 0 ? log2 * 0.2 : log2
    const s1 = 2 ** Math.max(0, to)
    for (const [q, p, c, size] of [[qx, x, cx, hw * 2], [qy, y, cy, hh * 2]] as const) {
      const n = ((p - c) / size + q.x * (s0 - 1)) / s0
      q.set(s1 > 1.001 ? clamp(s1 < 1.02 && s0 < 1.02 ? n : (n * s1 - (p - c) / size) / (s1 - 1), -0.5, 0.5) : n)
    }
  } else {
    const r = camera.reach[to > -1 ? 0 : 1]
    // One pinch from far away stops at the whole picture.
    to = Math.min(0, to + log2 / r)
    if (to < -2) to = -2 - rubber(-2 - to, 1, 0.3)
  }
  z.x = z.to = to
  z.v = 0
}
function pinchEnd() {
  pinching = 0
  let to = z.x
  if (to > 0.2) to = Math.min(to, deepest())
  else {
    const d = to - pinchFrom
    to = Math.abs(d) > 0.22 && Math.abs(d) < 1 ? pinchFrom + Math.sign(d) : Math.round(to)
    to = clamp(to, -2, 0)
  }
  if (Math.abs(to - pinchFrom) > 0.01) trail.push(pinchFrom)
  z.to = to
  z.response = 0.45
}

// ---------------------------------------------------------------- time under the hand
let source: 'wheel' | 'drag' | 'strip' | 'keys' | '' = ''
let axisTo: [number, number] = [1, 0]
let bias = 0
let woke = performance.now()
let introducing = !params.has('still')
let running = false
let runNext = 0
let fade = 0
const speedAt = () => (z.x < 0 ? Math.pow(3.2, Math.min(2, -z.x)) : 1)

/** Any touch of the controls ends whatever was moving by itself, right where it is. */
function wake(jump = false) {
  woke = performance.now()
  if (running) run(false)
  if (introducing && opening.t > 0.1) {
    introducing = false
    hint('Scroll or drag to move through time', 5200)
    if (jump) hand.go(opening.to, 0.8)
    else if (hand.mode === 'drive') hand.release()
  }
}

let lastWheel = 0, wheelV = 0, lastMag = 0, falling = 0, latched = false, notches: number[] = []
canvas.addEventListener('wheel', (e) => {
  e.preventDefault()
  const now = performance.now(), gap = now - lastWheel
  const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? H : 1
  if (e.ctrlKey) {
    wake()
    return pinch(clamp(-e.deltaY * unit, -60, 60) * 0.0135, e.clientX, e.clientY)
  }
  if (z.x > 0.02) {
    const [hw, hh] = gate.window(hand.target, area), s = 2 ** z.x - 1
    qx.set(clamp(qx.x + (e.deltaX * unit) / (hw * 2 * Math.max(0.2, s)), -0.5, 0.5))
    qy.set(clamp(qy.x + (e.deltaY * unit) / (hh * 2 * Math.max(0.2, s)), -0.5, 0.5))
    return
  }
  const side = Math.abs(e.deltaX) > Math.abs(e.deltaY)
  const d = (side ? e.deltaX : e.deltaY) * unit, mag = Math.abs(d)
  if (!mag) return
  const raw = (e as unknown as { wheelDeltaY: number; wheelDeltaX: number })[side ? 'wheelDeltaX' : 'wheelDeltaY'] ?? 0
  const notched = e.deltaMode === 1 || (raw !== 0 && raw % 120 === 0 && Math.abs(raw + d * 3) > 1)
  lastWheel = now
  if (notched) {
    // A clicky wheel: one click, one picture. Spin it and the clicks are worth more.
    wake()
    axisTo = side ? [1, 0] : [0, 1]
    notches = notches.filter((t) => now - t < 260)
    notches.push(now)
    const worth = Math.round(Math.max(1, Math.pow(notches.length / 2.4, 2.1)) * speedAt())
    hand.step(Math.sign(d) * worth)
    return
  }
  if (latched) {
    // The tail of the last flick is still arriving, but we've landed. Wait for a new push.
    if (gap < 150 && mag <= lastMag * 1.5 + 3) { lastMag = Math.min(lastMag, mag) + 0.02; return }
    latched = false
    wheelV = 0
  }
  if (introducing && opening.t < 0.6) return
  wake()
  if (gap > 150) { wheelV = 0; falling = 0 }
  axisTo = side ? [1, 0] : [0, 1]
  const dt = clamp(gap, 7, 40)
  wheelV += ((d / dt) * 1000 - wheelV) * 0.4
  falling = mag <= lastMag ? falling + 1 : 0
  lastMag = mag
  source = 'wheel'
  bias = Math.sign(d)
  hand.push(d * gain(wheelV) * speedAt())
  if (falling >= 5 && Math.abs(wheelV) < 120) {
    latched = true
    letGo()
  }
}, { passive: false })

function letGo(v = hand.v) {
  source = ''
  // A small push still counts: it goes to the next picture and doesn't fall back.
  if (Math.abs(v) < 1.2) hand.land(Math.round(hand.p + bias * 0.26), v)
  else hand.release(v)
}

interface Touch { x: number; y: number }
const fingers = new Map<number, Touch>()
let press: { x: number; y: number; t: number; on: 'strip' | 'picture' | 'table'; moved: boolean; axis: 0 | 1 | -1; trail: [number, number, number][]; sx: number } | null = null
let pointer: { x: number; y: number; in: boolean } = { x: -1, y: -1, in: false }
let spread = 0
const overStrip = (y: number) => y > H - STRIP_FOOT - REST - (swell.x > 0.5 ? 40 : 10)

canvas.addEventListener('pointerdown', (e) => {
  if (e.button) return
  const early = introducing
  wake()
  canvas.setPointerCapture(e.pointerId)
  canvas.focus({ preventScroll: true })
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  pointer = { x: e.clientX, y: e.clientY, in: true }
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()]
    spread = Math.hypot(a.x - b.x, a.y - b.y)
    press = null
    if (hand.mode === 'hold') letGo(0)
    return
  }
  const on = overStrip(e.clientY) && z.x < 0.5 ? 'strip' : z.x < -0.5 ? 'table' : 'picture'
  press = { x: e.clientX, y: e.clientY, t: performance.now(), on, moved: early, axis: -1, trail: [[performance.now(), e.clientX, e.clientY]], sx: hand.p }
  if (on === 'strip') {
    source = 'strip'
    axisTo = [1, 0]
    if (swell.x < 0.3) lens.enter(e.clientX, e.timeStamp)
    grab = 0
  } else if (hand.mode !== 'rest') {
    // Catch it mid-flight: it stops under your finger.
    hand.hold()
    source = 'drag'
  }
})
let grab = 1
canvas.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId)
  const inStrip = overStrip(e.clientY)
  if (!pointer.in || (!overStrip(pointer.y) && inStrip && !press)) lens.enter(e.clientX, e.timeStamp)
  pointer = { x: e.clientX, y: e.clientY, in: true }
  if (!introducing) woke = Math.max(woke, performance.now() - 1500)
  if (!was) {
    if (inStrip) lens.move(e.clientX, e.timeStamp)
    return
  }
  const dx = e.clientX - was.x, dy = e.clientY - was.y
  was.x = e.clientX
  was.y = e.clientY
  woke = performance.now()
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()]
    const now = Math.hypot(a.x - b.x, a.y - b.y)
    pinch(Math.log2(now / Math.max(1, spread)), (a.x + b.x) / 2, (a.y + b.y) / 2)
    spread = now
    return
  }
  if (!press) return
  const now = performance.now()
  press.trail.push([now, e.clientX, e.clientY])
  while (press.trail.length > 2 && now - press.trail[0][0] > 90) press.trail.shift()
  if (press.on === 'strip') {
    press.moved = true
    lens.move(e.clientX, e.timeStamp)
    return
  }
  if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) return
  if (z.x > 0.02) {
    press.moved = true
    const [hw, hh] = gate.window(hand.target, area), s = Math.max(0.15, 2 ** z.x - 1)
    qx.set(clamp(qx.x - dx / (hw * 2 * s), -0.5, 0.5))
    qy.set(clamp(qy.x - dy / (hh * 2 * s), -0.5, 0.5))
    return
  }
  if (press.axis < 0) press.axis = Math.abs(e.clientY - press.y) > Math.abs(e.clientX - press.x) * 1.2 ? 1 : 0
  axisTo = press.axis ? [0, 1] : [1, 0]
  source = 'drag'
  const d = press.axis ? -(press.moved ? dy : e.clientY - press.y) : -(press.moved ? dx : e.clientX - press.x)
  press.moved = true
  const [t0, x0, y0] = press.trail[0]
  const v = (Math.hypot(e.clientX - x0, e.clientY - y0) / Math.max(8, now - t0)) * 1000
  bias = Math.sign(d) || bias
  hand.push(d * gain(v) * speedAt())
})
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (e.type === 'pointercancel' || e.pointerType === 'touch') pointer.in = false
  if (pinching && fingers.size < 2) { pinchEnd(); press = null; return }
  const p = press
  press = null
  if (!p) return
  const now = performance.now()
  if (p.on === 'strip') {
    source = ''
    hand.go(Math.round(lens.f), 0.6)
    return
  }
  if (z.x > 0.02 && p.moved) return
  if (p.moved) {
    const [t0, x0, y0] = p.trail[0]
    const still = now - p.trail[p.trail.length - 1][0] > 70
    const px = still ? 0 : (-(p.axis ? e.clientY - y0 : e.clientX - x0) / Math.max(12, now - t0)) * 1000
    letGo(px * gain(px) * speedAt())
    return
  }
  if (hand.mode === 'hold') return letGo(0)
  if (e.type === 'pointercancel') return
  // A plain click.
  if (p.on === 'table') {
    const s = slotUnder(e.clientX, e.clientY)
    if (s >= 0) { hand.jump(s); leanTo(0) }
    return
  }
  const it = life.items[life.at[hand.target]]
  if (it?.k === 's' && z.x < 0.02) { films.paused = !films.paused; return }
  const [hw, hh] = gate.window(hand.target, area)
  if (z.to > 0.02) return leanTo(0)
  if (Math.abs(e.clientX - area.x - area.w / 2) < hw && Math.abs(e.clientY - area.y - area.h / 2) < hh) leanIn(e.clientX, e.clientY)
}
canvas.addEventListener('pointerup', up)
canvas.addEventListener('pointercancel', up)
canvas.addEventListener('pointerleave', () => { if (!press) pointer.in = false })
// Safari sends trackpad pinches this way.
let lastScale = 1
canvas.addEventListener('gesturestart', (e) => { e.preventDefault(); lastScale = 1 })
canvas.addEventListener('gesturechange', (e) => {
  e.preventDefault()
  const g = e as unknown as { scale: number; clientX: number; clientY: number }
  wake()
  pinch(Math.log2(g.scale / lastScale), g.clientX, g.clientY)
  lastScale = g.scale
})
canvas.addEventListener('gestureend', (e) => { e.preventDefault(); if (pinching) pinchEnd() })

let heldKey = 0, heldFor = 0
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey) return
  const onButton = e.target instanceof HTMLButtonElement
  if (onButton && (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab')) return
  if (['Shift', 'Alt', 'Tab'].includes(e.key)) return
  const early = introducing
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const d = e.key === 'ArrowRight' ? 1 : -1
    if (early) return wake(true)
    wake()
    axisTo = [1, 0]
    if (z.to > 0.02) leanTo(0, false)
    if (e.shiftKey || e.altKey) return hop(d, e.altKey)
    if (e.repeat) {
      if (!heldKey) {
        heldKey = d
        heldFor = 0
        source = 'keys'
        const v0 = Math.max(3, Math.abs(hand.v))
        // Held down, it winds up like a jog wheel: a few a second, then years a second.
        hand.drive((dt) => {
          heldFor += dt
          return heldKey * Math.min(420, v0 * Math.exp(heldFor * 1.25)) * Math.sqrt(speedAt())
        })
      }
      return
    }
    return hand.step(d)
  }
  const keys: Record<string, () => void> = {
    Escape: back,
    ArrowUp: leanBack, '-': leanBack, _: leanBack,
    ArrowDown: () => leanIn(), '=': () => leanIn(), '+': () => leanIn(), Enter: () => leanIn(),
    Home: () => hand.go(0), End: () => hand.go(life.n - 1),
    ' ': () => run(!running), s: toggleSound, S: toggleSound,
    ',': () => nudge(-5), '.': () => nudge(5),
    '?': () => hint('Left and right move one picture. Hold to run. Up leans back, down leans in. Space lets it run. S for sound.', 7000),
  }
  if (early) { e.preventDefault(); return wake(true) }
  const f = keys[e.key]
  if (!f) return
  e.preventDefault()
  const was = running
  wake()
  if (e.key === ' ' && was) return
  f()
})
window.addEventListener('keyup', (e) => {
  if (heldKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    bias = heldKey
    heldKey = 0
    source = ''
    hand.release(hand.v * 0.6)
  }
})
document.addEventListener('visibilitychange', () => { if (document.hidden) films.hush() })
addEventListener('blur', () => { if (heldKey) { heldKey = 0; hand.release(0) } })
function nudge(sec: number) {
  const idx = life.at[hand.target], it = life.items[idx]
  if (it?.k === 's') films.seek(idx, films.progress(idx) + sec / (it.b! - it.a!))
}
/** To the next or last moment, or year. */
function hop(d: number, year: boolean) {
  const s = hand.target
  if (year) {
    const i = life.yearAt[s] < 0 ? life.yearAt[clamp(s + (d > 0 ? 1 : -1), 0, life.n - 1)] - (d > 0 ? 1 : -1) : life.yearAt[s]
    return hand.go(life.years[clamp(i + d, 0, life.years.length - 1)].a, 0.8)
  }
  const i = life.blockOf[s] < 0 ? life.blockOf[clamp(s - 1, 0, life.n - 1)] + (d > 0 ? 0 : 1) : life.blockOf[s]
  hand.go(life.blocks[clamp(i + d, 0, life.blocks.length - 1)].a, 0.6)
}

// ---------------------------------------------------------------- words
const says = $('#says'), big = $('#says b'), more = $('#says span'), why = $('#says i'), tip = $('#tip')
const tools = $('#tools'), hintEl = $('#hint'), tickBox = $('#ticks')
const hasSound = cat.videos.some((v) => !v.silent)
$('#sound').hidden = cat.videos.length > 0 && !hasSound
let hintUntil = 0
function hint(text: string, ms: number) {
  hintEl.textContent = text
  hintEl.className = 'on'
  hintUntil = performance.now() + ms
}
function toggleSound() {
  films.sound = !films.sound
  machine.on(films.sound)
  $('#sound').textContent = films.sound ? 'Sound on' : 'Sound off'
  $('#sound').setAttribute('aria-pressed', String(films.sound))
}
function run(on: boolean) {
  running = on
  runNext = performance.now() + 2600
  $('#run').textContent = on ? 'Stop' : 'Let it run'
  $('#run').setAttribute('aria-pressed', String(on))
  if (on && Math.abs(z.to) > 0.02) leanTo(0, false)
}
tools.addEventListener('pointerup', () => setTimeout(() => canvas.focus({ preventScroll: true })))
$('#sound').onclick = () => { woke = performance.now(); toggleSound() }
$('#run').onclick = () => { const on = !running; wake(); run(on) }
$('#lean').onclick = () => { wake(); if (z.to <= -2) leanTo(0); else leanBack() }

interface Tick { el: HTMLElement; slot: number; w: number }
let tickList: Tick[] = []
function ticks() {
  tickBox.textContent = ''
  tickList = life.years.map((y) => {
    const el = document.createElement('span')
    el.textContent = String(y.year)
    tickBox.append(el)
    return { el, slot: y.a, w: 26 }
  })
}
const set = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

const tallies = new Map<number, string>()
function tally(a: number, b: number) {
  const key = a * 1e5 + b
  let t = tallies.get(key)
  if (t === undefined) {
    let films = 0
    for (let s = a; s < b; s++) if (life.items[life.at[s]]?.k === 's') films++
    const still = b - a - films
    t = [still ? plural(still, 'picture', 'pictures') : '', films ? plural(films, 'home movie', 'home movies') : ''].filter(Boolean).join(', ')
    tallies.set(key, t)
  }
  return t
}

// A home movie can run for minutes, so it gets a line of its own to scrub along.
const reel = $('#reel'), reelAt = $('#reel b')
let reelHeld = false, reelWant = -1
const reelTo = (e: PointerEvent) => {
  const r = reel.getBoundingClientRect()
  reelWant = clamp((e.clientX - r.left) / r.width, 0, 1)
  woke = performance.now()
}
reel.addEventListener('pointerdown', (e) => { wake(); reelHeld = true; reel.setPointerCapture(e.pointerId); reelTo(e) })
reel.addEventListener('pointermove', (e) => { woke = performance.now(); if (reelHeld) reelTo(e) })
reel.addEventListener('pointerup', () => { reelHeld = false })
reel.addEventListener('pointercancel', () => { reelHeld = false })
let reelW = 0
function showReel(quietly: number) {
  const idx = life.at[hand.target], on = life.items[idx]?.k === 's' && !!films.get(idx) && z.x > -0.02 && z.x < 0.02 && hand.speed < 0.5 && !introducing
  if (reel.hidden === on) reel.hidden = !on
  if (!on) return
  if (reelWant >= 0) { const was = reelWant; films.seek(idx, was); if (!reelHeld) reelWant = -1 }
  const [hw, hh] = gate.window(hand.target, area)
  if (reelW !== hw) {
    reelW = hw
    reel.style.width = `${hw * 2}px`
  }
  reel.style.transform = `translate(${area.x + area.w / 2 - hw}px, ${area.y + area.h / 2 + hh - H + 14}px)`
  reel.style.bottom = '0'
  reelAt.style.transform = `scaleX(${films.progress(idx).toFixed(4)})`
  reel.style.opacity = String(quietly > 0.7 ? 1 : 0)
}

function write(slot: number, film: number) {
  const s = slot, it = life.items[life.at[s]]
  const lv = Math.round(z.x)
  if (!it) {
    const [a, b] = life.gaps.get(s)!
    if (film > 0.25) set(big, String(Math.round(lerp(a, b, clamp(hand.p - s + 0.5, 0, 1)))))
    else set(big, a === b ? `Nothing from ${a}` : `Nothing from ${a} to ${b}`)
    set(more, '')
    set(why, '')
    return
  }
  if (film > 0.25) set(big, String(life.year[s]))
  else if (lv <= -2) set(big, String(life.year[s]))
  else set(big, say(it.d, it.conf, { short: W < 600 }))
  const b = life.blocks[life.blockOf[s]], y = life.years[life.yearAt[s]]
  const n = b.b - b.a
  if (lv <= -2) set(more, tally(y.a, y.b))
  else if (lv === -1) set(more, tally(b.a, b.b))
  else if (it.k === 's') set(more, `Home movie, ${clock(films.progress(life.at[s]) * (it.b! - it.a!))} of ${clock(it.b! - it.a!)}`)
  else set(more, n > 1 ? `${s - b.a + 1} of ${n}` : '')
  set(why, it.ev[0] ?? '')
}

// ---------------------------------------------------------------- the light table
const inst = new Float32Array((life.n + 4) * 12)
let hover = -1
function slotUnder(x: number, y: number): number {
  const X = camera.x + (x - area.x - area.w / 2) * camera.unit, Y = camera.y + (y - area.y - area.h / 2) * camera.unit
  for (let s = 0; s < life.n; s++) {
    const i = s * 4, q = table.at
    if (life.at[s] >= 0 && X >= q[i] - 0.05 && X <= q[i] + q[i + 2] + 0.05 && Y >= q[i + 1] - 0.05 && Y <= q[i + 1] + q[i + 3] + 0.05) return s
  }
  return -1
}
const glow = new Float32Array(life.n)
const seen: { s: number; px: number; d: number }[] = []
function layTable(cur: number, now: number, dt: number): { data: Float32Array; n: number; tex: WebGLTexture | null } {
  const back = smooth(0.02, 0.5, -z.x)
  const cx = area.x + area.w / 2, cy = area.y + area.h / 2, k = 1 / camera.unit
  let n = 0, tex: WebGLTexture | null = null
  seen.length = 0
  const put = (x: number, y: number, w: number, h: number, c: { src: number; cell: number[]; lod: number; layer: number }, lit: number) => {
    inst.set([x, y, w, h, c.cell[0], c.cell[1], c.cell[2], c.cell[3], c.src, c.lod, lit, c.layer], n * 12)
    n++
  }
  const bi = life.blockOf[cur]
  if (bi >= 0) {
    const b = table.sets[bi], y = table.years[life.yearAt[cur]]
    const near = smooth(-1.9, -1, z.x)
    for (const [q, a, m] of [[b, 0.0075 * near, 34], [y, 0.004 * (1 - near), 40]] as const) {
      if (a > 0) put(cx + (q.x - camera.x) * k - m - 20, cy + (q.y - camera.y) * k - m - 20, q.w * k + m * 2 + 40, q.h * k + m * 2 + 40, { src: 9, cell: [0, 0, 0, 0], lod: 0, layer: 0 }, a * back)
    }
  }
  const at = table.at
  const loupe = table.box(cur).h * k
  const L = smooth(125, 70, loupe)
  const drawOne = (s: number, x: number, y: number, w: number, h: number, lit: number) => {
    const idx = life.at[s], it = life.items[idx]
    const long = Math.max(w, h) * view.dpr
    let c
    const f = it.flip && w > 26 ? tx.flip.slotOf[idx] : -1
    const reel = s === cur && it.k === 's' ? films.get(idx) : undefined
    if (reel) { tex = reel.tex; c = { src: 4, cell: [0, 0, 1, 1], lod: 0, layer: 0 } }
    else if (f >= 0) {
      const fr = Math.floor(now * 8 + (idx % 24)) % 24
      c = { src: 3, cell: [(fr % 6) / 6, Math.floor(fr / 6) / 4, 1 / 6, 1 / 4], lod: 0, layer: f }
    } else {
      const settled = s === cur ? gate.focus[idx] : 0
      const at = tx.mid.slotOf[idx] >= 0 ? lerp(6, 8.32, smooth(0, 0.25, now - tx.mid.since[idx])) : 6
      const top = tx.large.slotOf[idx] >= 0 ? lerp(8.32, 10.32, smooth(0, 0.25, now - tx.large.since[idx])) : 0
      c = gate.copy(idx, Math.min(Math.max(at, top, settled), Math.log2(long) + 0.15, 10.32))
      if (c.src === 4) tex = c.tex
    }
    if (it.k === 's') c = { ...c, cell: [c.cell[0] + SAFE[0] * c.cell[2], c.cell[1] + SAFE[1] * c.cell[3], c.cell[2] * SAFE[2], c.cell[3] * SAFE[3]] }
    put(x, y, w, h, c, lit)
  }
  for (let s = 0; s < life.n; s++) {
    if (life.at[s] < 0) continue
    const w = at[s * 4 + 2] * k, h = at[s * 4 + 3] * k
    const x = cx + (at[s * 4] - camera.x) * k, y = cy + (at[s * 4 + 1] - camera.y) * k
    const on = s === hover ? 1 : s === cur ? 1 : 0
    glow[s] += (on - glow[s]) * (1 - Math.exp(-dt / (on ? 0.05 : 0.18)))
    if (x + w < -4 || y + h < -4 || x > W + 4 || y > H + 4) continue
    seen.push({ s, px: Math.max(w, h) * view.dpr, d: Math.abs(s - cur) })
    if (s === cur && L === 0) continue
    const own = life.blockOf[s] === bi ? 0.72 : lerp(0.5, 0.2, smooth(-1.9, -1, z.x))
    drawOne(s, x, y, w, h, lerp(own, 1, glow[s]) * back)
  }
  if (life.at[cur] >= 0) {
    const a = table.box(cur)
    let bx = cx + (a.x + a.w / 2 - camera.x) * k, by = cy + (a.y + a.h / 2 - camera.y) * k
    const grow = lerp(1, Math.max(1.12, 118 / loupe), L) * (L === 0 ? lerp(1, 1.03, back) : 1)
    if (L > 0) {
      // The loupe glides over the table while the pictures under it change.
      const o = clamp(hand.p > cur ? cur + 1 : cur - 1, 0, life.n - 1), f = Math.abs(hand.p - cur) * L
      if (life.at[o] >= 0 && life.yearAt[o] === life.yearAt[cur]) {
        const b = table.box(o)
        bx = lerp(bx, cx + (b.x + b.w / 2 - camera.x) * k, f)
        by = lerp(by, cy + (b.y + b.h / 2 - camera.y) * k, f)
      }
      bx = clamp(bx, (a.w * k * grow) / 2 + 8, W - (a.w * k * grow) / 2 - 8)
    }
    drawOne(cur, bx - (a.w * k * grow) / 2, by - (a.h * k * grow) / 2, a.w * k * grow, a.h * k * grow, 1)
  }
  return { data: inst, n, tex }
}

// ---------------------------------------------------------------- dust in the beam
const MOTES = small ? 40 : 110
const motes = new Float32Array(MOTES * 4), moteWay = new Float32Array(MOTES * 3)
for (let i = 0; i < MOTES; i++) {
  const near = Math.random()
  motes.set([Math.random() * innerWidth, Math.random() * innerHeight, 1.6 + near * near * 5, 0.05 + 0.16 * Math.random() * (1.2 - near)], i * 4)
  moteWay.set([(Math.random() - 0.5) * 7, (Math.random() - 0.6) * 6, 0.3 + near], i * 3)
}
function dust(dt: number, v: number) {
  if (calm.matches) return
  const push = clamp(v, -60, 60) * 5
  for (let i = 0; i < MOTES; i++) {
    const d = moteWay[i * 3 + 2]
    let x = motes[i * 4] + (moteWay[i * 3] - push * gate.ax * d) * dt, y = motes[i * 4 + 1] + (moteWay[i * 3 + 1] - push * gate.ay * d) * dt
    x = ((x % W) + W) % W
    y = ((y % H) + H) % H
    motes[i * 4] = x
    motes[i * 4 + 1] = y
  }
}

// ---------------------------------------------------------------- what to fetch
const wide: number[] = []
let mids: number[] = [], larges: number[] = [], flips: number[] = []
function fetchAhead(cur: number, tabled: boolean) {
  const n = life.n, push = (l: number[], s: number) => { const i = s >= 0 && s < n ? life.at[s] : -1; if (i >= 0 && !l.includes(i)) l.push(i) }
  const dir = Math.sign(hand.v) || bias || 1, t = hand.target
  mids = []
  larges = []
  flips = []
  const lands = hand.mode !== 'drive' && (hand.mode !== 'hold' || hand.speed < 4)
  if (lands) { push(larges, t); push(mids, t) }
  if (hand.mode === 'hold' ? hand.speed < 4 : hand.speed < 14) { push(larges, cur); push(larges, cur + dir); push(larges, cur - dir) }
  // At speed, the stand-ins coming up. This is what keeps a fast scrub made of pictures.
  const row = life.best[Math.min(gate.level, life.best.length - 1)], q = Math.floor(hand.p / 2 ** gate.level)
  for (let j = -1; j < 16; j++) push(mids, row[q + j * dir] ?? -1)
  if (gate.level > 0) {
    const under = life.best[gate.level - 1], q1 = Math.floor(hand.p / 2 ** (gate.level - 1))
    for (let j = 0; j < 10; j++) push(mids, under[q1 + j * dir] ?? -1)
    const over = life.best[gate.level + 1]
    if (over) for (let j = 0; j < 8; j++) push(mids, over[(q >> 1) + j * dir] ?? -1)
  }
  if (lands) for (let j = 1; j < 14; j++) push(mids, t - dir * j)
  for (const i of wide) if (!mids.includes(i)) mids.push(i)
  if (tabled) {
    seen.sort((a, b) => a.d - b.d)
    for (const v of seen) {
      if (v.px > 70 && mids.length < 480) mids.push(life.at[v.s])
      if (v.px > 420 && larges.length < 26) push(larges, v.s)
      if (life.items[life.at[v.s]].flip && v.px > 60 && flips.length < 40) flips.push(life.at[v.s])
    }
    mids = [...new Set(mids)]
  } else if (gate.level === 0) {
    for (let j = 1; j <= 5; j++) { push(larges, t + j * dir); push(larges, t - j * dir) }
    for (let j = 1; j <= 40; j++) { push(mids, t + j); push(mids, t - j) }
  }
}

// ---------------------------------------------------------------- every frame
const swell = new Spring(0, 0.34), lensX = new Spring(0, 0.22), reveal = new Spring(introducing ? 1 : 0, 0.6), quiet = new Spring(1, 0.5)
let lastSlot = -1, last = performance.now(), idle = 0
const times: number[] = [], works: number[] = []
let frameNo = 0

function frame(t: number) {
  requestAnimationFrame(frame)
  const real = t - last
  // When nothing's moving, half the frames are plenty for drifting dust.
  const busy = !hand.still || introducing || running || z.x !== z.to || swell.x > 0.01 || press || fingers.size || films.get(life.at[hand.target]) || t - woke < 1500 || tx.mid.slotOf[life.at[hand.target]] < 0
  idle = busy ? 0 : idle + 1
  if (idle > 40 && idle % 2) return
  last = t
  const began = performance.now()
  const dt = clamp(real / 1000, 0.001, 0.05), now = t / 1000
  frameNo++
  if (idle < 40) { times.push(real); if (times.length > 3000) times.shift() }
  gate.gentle = calm.matches

  // The hand
  if (source === 'wheel' && hand.mode === 'hold' && t - lastWheel > 80) letGo()
  if (press?.on === 'strip') {
    grab = Math.min(1, grab + dt / 0.35)
    // Each picture clicks into place under the finger, and the space between them goes by quickly.
    const whole = Math.round(lens.f), off = lens.f - whole, f = whole + off * Math.pow(Math.abs(off) * 2, 3)
    const far = f - hand.p
    if (Math.abs(far) > 30 && grab < 1) hand.moveTo(hand.p + far * (1 - Math.exp(-dt / 0.05)))
    else hand.moveTo(f)
  }
  if (introducing) {
    const was = opening.t
    opening.t += dt
    if (was < Opening.DROP + 0.3 && opening.t >= Opening.DROP + 0.3) machine.drop()
    if (hand.mode !== 'drive' && opening.t < 4) hand.drive(() => opening.drive(opening.t))
    axisTo = calm.matches ? [1, 0] : [0, 1]
    if (opening.t > Opening.GO + Opening.RUN) {
      introducing = false
      hand.go(opening.to, 0.9)
      woke = t
      setTimeout(() => { if (!hintUntil) hint('Scroll or drag to move through time', 6500) }, 1300)
    }
  }
  if (running && t > runNext && hand.still) {
    const it = life.items[life.at[hand.target]]
    const long = it?.k === 's' ? Math.min(16000, (it.b! - it.a!) * 1000) : 5200
    if (hand.target >= life.n - 1) run(false)
    else {
      hand.land(hand.target + 1, 0, 1.15, 1)
      runNext = t + long + 900
    }
  }
  hand.tick(dt)
  const k = 1 - Math.exp(-dt / 0.06)
  gate.ax += (axisTo[0] - gate.ax) * k
  gate.ay += (axisTo[1] - gate.ay) * k

  // Leaning
  if (pinching && t - pinching > 130 && fingers.size < 2) pinchEnd()
  z.step(dt)
  if (Math.abs(z.x - z.to) < 0.0015 && Math.abs(z.v) < 0.01) z.x = z.to
  qx.step(dt)
  qy.step(dt)
  const cur = clamp(Math.round(hand.p), 0, life.n - 1)
  const tabled = z.x < -0.0005
  const gw = gate.window(life.at[cur] < 0 ? Math.max(0, cur - 1) : cur, area)[0] * 2
  camera.aimAt(table, life, cur, gw, area, z.x > -0.03 || calm.matches)
  camera.tick(dt, z.x)

  // Full-size pictures come and go before the gate picks what to show, so it never holds one that's gone.
  const calmHand = hand.speed < 3 && !tabled
  const wants: { idx: number; cap: number }[] = []
  if (z.x > -0.5 && (calmHand || hand.mode !== 'hold')) {
    const cap = small ? 1600 : 2880
    for (const [s, c] of [[hand.target, z.x > 0.15 ? 6000 : cap], [hand.target + 1, cap], [hand.target - 1, cap], [hand.target + 2, cap], [hand.target - 2, cap]] as const) {
      const i = s >= 0 && s < life.n ? life.at[s] : -1
      if (i >= 0 && (s === hand.target || calmHand)) wants.push({ idx: i, cap: c })
    }
  }
  deep.want(wants, hand.speed < 1.2)

  // The gate
  let layers: Layer[] = gate.tick(hand.p, hand.v, hand.speed, dt, area)
  const zoom = z.x > 0 ? 2 ** z.x : 1
  if (z.x > 0) for (const l of layers) {
    l.win[0] -= qx.x * l.win[2] * 2 * (zoom - 1)
    l.win[1] -= qy.x * l.win[3] * 2 * (zoom - 1)
    l.win[2] *= zoom
    l.win[3] *= zoom
    if (l.copy.src !== 0) l.copy.lod = Math.max(0, l.copy.lod)
  }
  let lamp = 1
  if (introducing && opening.t < Opening.GO) {
    lamp = opening.lamp(opening.t)
    const d = opening.drop(opening.t), first = layers[0]
    if (first && d < 1) {
      const fall = calm.matches ? 0 : (1 - d) ** 2 * -90
      const bare: Layer = { ...first, copy: gate.copy(-1, 6), weight: 1 - smooth(0.05, 0.6, d), gain: 2.4, crop: [0, 0, 1, 1], move: [0, 0, 0, 0] }
      layers = [bare]
      if (d > 0) layers.push({ ...first, copy: gate.copy(life.at[cur], lerp(6.2, 9, d * d)), win: [first.win[0], first.win[1] + fall, first.win[2], first.win[3]], weight: smooth(0.15, 0.75, d) })
      else gate.focus[life.at[cur]] = 6.4
      if (d > 0) gate.focus[life.at[cur]] = lerp(6.2, 8.4, d * d)
    }
  }
  const lead = layers.reduce((a, l) => (l.weight > a.weight ? l : a), layers[0])
  let light: [number, number, number, number] = [...lead.win]
  let tableFrame = null
  if (tabled) {
    hover = pointer.in && !overStrip(pointer.y) && !press && z.x < -0.6 ? slotUnder(pointer.x, pointer.y) : -1
    tableFrame = layTable(cur, now, dt)
    layers = []
    const k = smooth(0, 0.6, -z.x), all = [area.x + area.w / 2, area.y + area.h / 2, area.w / 2, area.h / 2]
    light = light.map((v, i) => lerp(v, all[i], k)) as typeof light
  } else hover = -1

  // The strip
  const inStrip = pointer.in && overStrip(pointer.y) && !fingers.size && z.x < 0.5 && !introducing
  const holding = press?.on === 'strip'
  const away = inStrip || holding
  swell.to = away ? 1 : 0.0
  if (!away && swell.x < 0.02) lensX.set(strip.restX(hand.p))
  else if (away) { if (swell.x < 0.05) lensX.set(lens.x); lensX.to = lens.x; lensX.response = 0.05 }
  swell.step(dt)
  lensX.step(dt)
  strip.layout(away || swell.x > 0.02 ? lens.f : hand.p, lensX.x, swell.x)
  reveal.to = introducing ? 1 : 0
  reveal.step(dt)
  const headX = clamp(strip.xOf(hand.p), strip.x0, strip.x1)
  const from = introducing ? Math.max(headX - 10, strip.x0 - 60) : lerp(strip.x0 - 80, headX - 10, reveal.x)
  const cols = strip.columns(view.dpr, lensX.x, swell.x, hand.p, tx.mid.slotOf, from, wide)

  // Fetching. The lists are rebuilt every frame, which is what lets a change of mind cancel old work.
  fetchAhead(cur, tabled)
  tx.mid.want(mids, now)
  if (tabled || hand.speed < 25) tx.large.want(larges, now)
  if (flips.length || tx.flip.slotOf.length) tx.flip.want(flips, now)
  // Movies
  const near: { idx: number; close: number }[] = []
  if (hand.speed < 9 && z.x > -1.6) for (const s of [hand.target, cur, hand.target + 1, hand.target - 1]) {
    const i = s >= 0 && s < life.n ? life.at[s] : -1
    if (i < 0 || life.items[i].k !== 's' || near.some((q) => q.idx === i)) continue
    const d = Math.abs(s - hand.p)
    near.push({ idx: i, close: s === hand.target ? smooth(1.7, 0.6, d) : s === cur ? smooth(0.6, 0.2, d) : 0 })
  }
  films.tick(near, dt)

  // The machine's own sounds
  const slotNow = cur
  if (slotNow !== lastSlot) {
    if (lastSlot >= 0 && hand.speed < 11) machine.drop()
    if (Math.round(z.x) === 0 && films.paused) films.paused = false
    lastSlot = slotNow
  }
  machine.run(9, gate.film)

  // How lit the controls are
  const resting = hand.still && !press && !inStrip
  const hushed = running ? t - woke > 2200 : t - woke > 4200 && resting
  quiet.to = introducing ? 0 : hushed ? (running ? 0 : 0.45) : 1
  quiet.step(dt)
  const deepIn = 1 - smooth(0.05, 0.5, z.x)
  const showStrip = introducing ? smooth(Opening.GO - 0.2, Opening.GO + 0.6, opening.t) : Math.max(quiet.x, 0) * deepIn

  fade = Math.max(0, fade - dt)
  dust(dt, hand.v)
  view.draw({
    layers, gate: light, spill: lerp(1, 0.45, smooth(0, 0.6, -z.x)), radius: lerp(5, 3, gate.film), lamp,
    linger: calm.matches ? (fade > 0 || hand.speed > 2 ? 0.12 : 0) : gate.film > 0.02 ? 0.024 * gate.film : 0,
    lightLinger: lerp(0.1, 0.18, gate.film),
    table: tableFrame,
    strip: { cols, w: cols.length / 8, x0: strip.x0, x1: strip.x1, bottom: H - STRIP_FOOT, head: headX, headH: strip.height(headX, lensX.x, swell.x), lit: lerp(0.62, 0.82, swell.x), show: showStrip },
    dust: motes, punch: gate.film, foot: smooth(0.02, 0.5, -z.x), dt, time: now,
  })
  showReel(quiet.x)
  words(cur, t, inStrip || holding, deepIn)
  canvas.className = press && press.moved ? 'held' : inStrip ? 'strip' : hover >= 0 ? 'pick' : ''
  works.push(performance.now() - began)
  if (works.length > 3000) works.shift()
}

let yearSize = 0
function words(cur: number, t: number, stripped: boolean, deepIn: number) {
  const film = gate.film
  const { a, b, u } = gate.pair(hand.p)
  const slot = film > 0.25 ? (u < 0.5 ? a : b) : hover >= 0 ? hover : cur
  write(slot, film)
  yearSize += (smooth(0.25, 0.9, film) - yearSize) * 0.2
  if (yearSize < 0.002) yearSize = 0
  const lensOver = 1 - swell.x * (W < 600 ? 1 : smooth(620, 460, lensX.x))
  const intro = introducing ? smooth(Opening.GO + 0.2, Opening.GO + 0.9, opening.t) : 1
  const phone = W < 600
  big.style.transform = `scale(${1 + yearSize * (phone ? 1.6 : 2.6)})`
  big.style.textShadow = yearSize > 0.05 ? '0 0 12px rgba(0,0,0,.55)' : ''
  more.style.opacity = why.style.visibility = ''
  more.style.opacity = String(1 - smooth(0, 0.15, film))
  says.style.opacity = String(intro * deepIn * (phone ? lensOver : Math.max(yearSize, lensOver)) * (running ? Math.max(0.0, quiet.x) : Math.max(0.75, introducing ? 1 : quiet.x)))
  const show = quiet.x * deepIn
  tools.style.opacity = String(introducing ? 0 : (hushedTools() ? 0 : show) * (1 - swell.x * smooth(W - 620, W - 460, lensX.x)))
  tools.style.pointerEvents = introducing || z.x > 0.3 || (swell.x > 0.4 && lensX.x > W - 540) ? 'none' : ''
  set($('#lean'), z.to <= -2 ? 'Lean in' : 'Lean back')
  // Year marks, dropping any that would touch
  let right = -99
  for (const k of tickList) {
    const x = clamp(strip.edge[k.slot], strip.x0, strip.x1 - k.w)
    const ok = x > right + 14
    k.el.style.transform = `translateX(${x.toFixed(1)}px)`
    k.el.style.opacity = ok ? '1' : '0'
    if (ok) right = x + k.w
  }
  tickBox.style.opacity = String((introducing ? 0 : quiet.x) * deepIn)
  // What's under the pointer on the strip
  if (stripped && swell.x > 0.3) {
    const s = clamp(Math.round(lens.f), 0, life.n - 1), it = life.items[life.at[s]]
    set(tip, it ? say(it.d, it.conf, { short: true }) : `No pictures until ${life.gaps.get(s)![1] + 1}`)
    const w = tip.offsetWidth
    tip.style.transform = `translateX(${clamp(lensX.x - w / 2, 16, W - w - 16)}px)`
    tip.style.opacity = String(smooth(0.3, 0.9, swell.x))
  } else tip.style.opacity = '0'
  if (hintUntil && (t > hintUntil || film > 0.6)) { hintEl.className = ''; hintUntil = 1 }
  if (frameNo % 6 === 0) {
    canvas.setAttribute('aria-valuemax', String(life.n - 1))
    canvas.setAttribute('aria-valuenow', String(cur))
    canvas.setAttribute('aria-valuetext', big.textContent + (more.textContent ? `, ${more.textContent}` : ''))
  }
}
const hushedTools = () => running && quiet.x < 0.05

measure()
if (!introducing) hand.jump(params.has('at') ? Number(params.get('at')) : opening.to)
requestAnimationFrame((t) => { last = t; frame(t) })

// ---------------------------------------------------------------- for recording and measuring
const summary = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y), q = (f: number) => +(s[Math.min(s.length - 1, Math.floor(s.length * f))] ?? 0).toFixed(2)
  return { n: s.length, median: q(0.5), p95: q(0.95), worst: q(1) }
}
const api = {
  count: life.n,
  jump(i: number) { introducing = false; hand.jump(i); wake() },
  go(i: number) { introducing = false; hand.go(i); wake() },
  /** Pictures a second, until you call scrub(0). */
  scrub(speed: number, axis: 'x' | 'y' = 'x') {
    introducing = false
    axisTo = axis === 'x' ? [1, 0] : [0, 1]
    woke = performance.now()
    if (!speed) return hand.release()
    let v = hand.v
    hand.drive((dt) => (v += (speed - v) * (1 - Math.exp(-dt / 0.15))))
  },
  lean(to: number) { leanTo(to) },
  skip() { wake(true) },
  run,
  get state() {
    const i = life.at[clamp(Math.round(hand.p), 0, life.n - 1)]
    return { p: hand.p, v: hand.v, mode: hand.mode, target: hand.target, still: hand.still, level: z.x, film: gate.film, stride: 2 ** gate.level, opening: introducing ? opening.t : null, sharp: i >= 0 ? gate.focus[i] : 0, copy: i >= 0 ? gate.best(i) : 0, caption: `${big.textContent} | ${more.textContent}`, mid: mids.filter((m) => tx.mid.slotOf[m] >= 0).length + '/' + mids.length, sound: films.sound }
  },
  frames(reset = false) {
    const r = { between: summary(times), work: summary(works) }
    if (reset) { times.length = 0; works.length = 0 }
    return r
  },
  sharpest: (idx: number) => gate.best(idx),
  life, strip, hand, films, SLIDE, SWELL,
}
declare global { interface Window { __projector: typeof api } }
window.__projector = api
