// Trackpad, mouse, touch and keys, all turned into the same few moves on the space.
import { clamp } from '../core/spring.ts'
import { PHOTO, type Space } from './space.ts'

export function listen(el: HTMLElement, space: Space, keys: { onKey: (e: KeyboardEvent) => boolean }) {
  const any = () => space.onInput()
  let pinchTimer = 0
  let pinchV = 0
  const endPinch = () => {
    clearTimeout(pinchTimer)
    pinchTimer = 0
    space.pinchEnd(pinchV)
  }
  el.addEventListener('wheel', (e) => {
    e.preventDefault()
    any()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1
    if (e.ctrlKey || e.metaKey) {
      const mouse = Math.abs(e.deltaY * unit) >= 50 && Number.isInteger(e.deltaY)
      const d = clamp(e.deltaY * unit, -40, 40) * (mouse ? 0.35 : 1)
      if (!pinchTimer) {
        space.pinchStart(e.clientX, e.clientY)
        space.pinchX = e.clientX
        pinchV = 0
      }
      const s = Math.exp(-d * 0.012)
      space.pinch(s, e.clientX)
      pinchV = pinchV * 0.7 + Math.log(s) * 12
      clearTimeout(pinchTimer)
      pinchTimer = window.setTimeout(endPinch, 60)
      return
    }
    if (pinchTimer) return
    const deep = space.z.x > PHOTO + 0.02
    if (deep) return space.scroll(e.deltaX * unit, e.deltaY * unit)
    // Up and down on a wheel also means along time, since there's only one way to go.
    const along = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    space.scroll(along * unit, e.deltaY * unit)
  }, { passive: false })

  // Safari reports trackpad pinches this way.
  let gs = 1
  const g = (type: string, f: (e: Event & { scale: number; clientX: number; clientY: number }) => void) =>
    el.addEventListener(type, (e) => { e.preventDefault(); f(e as never) }, { passive: false })
  g('gesturestart', (e) => { any(); gs = 1; space.pinchStart(e.clientX, e.clientY); space.pinchX = e.clientX })
  g('gesturechange', (e) => { space.pinch(e.scale / gs, e.clientX); gs = e.scale })
  g('gestureend', () => space.pinchEnd())

  const pts = new Map<number, { x: number; y: number }>()
  let start = { x: 0, y: 0, t: 0 }
  let moved = false
  let track: { t: number; x: number; y: number }[] = []
  let two: { d: number; x: number; y: number } | null = null
  let pull = 0
  // A restored picture shows its scan for as long as it's held. Moving or a second finger lets go of it, so it's never in the way of a drag or a pinch.
  let wait = 0, holding = false
  const release = () => { clearTimeout(wait); if (holding) space.original(false); holding = false }
  el.addEventListener('contextmenu', (e) => { if (holding) e.preventDefault() })
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    any()
    el.setPointerCapture(e.pointerId)
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    space.glide = 0
    if (pts.size === 1) {
      start = { x: e.clientX, y: e.clientY, t: performance.now() }
      moved = false
      pull = 0
      track = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }]
      space.pointer.down = true
      space.setPointer(e.clientX, e.clientY, e.pointerType === 'mouse')
      release()
      if (space.restored(space.at(e.clientX, e.clientY))) wait = window.setTimeout(() => { holding = true; space.original(true) }, 260)
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()]
      release()
      two = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      moved = true
      space.pinchStart(two.x, two.y)
      space.pinchX = two.x
    }
  })
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId)
    if (!p) return space.setPointer(e.clientX, e.clientY, e.pointerType === 'mouse')
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    if (two && pts.size >= 2) {
      const [a, b] = [...pts.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2
      space.pinch(d / Math.max(20, two.d), x, y - two.y)
      two = { d, x, y }
      return
    }
    if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return
    if (!moved) {
      moved = true
      release()
      document.body.classList.add('dragging')
    }
    track.push({ t: e.timeStamp, x: e.clientX, y: e.clientY })
    if (track.length > 8) track.shift()
    space.pointer.x = e.clientX
    space.pointer.y = e.clientY
    // On an open picture, pulling down lets go of it.
    if (Math.abs(space.z.x - PHOTO) < 0.6 && (pull || (dy > 0 && Math.abs(e.clientY - start.y) > Math.abs(e.clientX - start.x) * 1.4))) {
      if (!pull) { space.pinchStart(start.x, start.y); space.pinchX = start.x }
      pull = Math.max(0.001, e.clientY - start.y)
      space.pinch(Math.exp(-dy / 420), e.clientX, dy * 0.4)
      return
    }
    space.scroll(-dx, -dy, 'drag')
  })
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return
    const held = holding
    release()
    document.body.classList.remove('dragging')
    if (two) {
      if (pts.size < 2) {
        two = null
        space.pinchEnd()
      }
      return
    }
    space.pointer.down = false
    if (pull) {
      const go = pull > innerHeight * 0.14
      pull = 0
      space.pinchEnd()
      if (go) space.back()
      return
    }
    if (!moved) {
      if (e.type === 'pointerup' && !held) tap(e)
      return
    }
    const a = track[0], b = track[track.length - 1]
    const per = b.t - a.t > 0 && e.timeStamp - b.t < 60 ? 1000 / (b.t - a.t) : 0
    space.fling(clamp((b.x - a.x) * per, -9000, 9000), (b.y - a.y) * per)
  }
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('pointerleave', () => { if (!pts.size) space.setPointer(-1e4, -1e4, false) })

  let lastTap = 0
  /** What's under a finger: a picture, or the words about one, or a picture close by. */
  const at = (x: number, y: number) => { const on = space.at(x, y); if (on >= 0) return on; const said = space.about(x, y); return said >= 0 ? said : space.at(x, y, 24) }
  function tap(e: PointerEvent) {
    const z = space.z.to
    if (z >= PHOTO) {
      const now = performance.now()
      const i = space.at(e.clientX, e.clientY)
      // From inside a picture, one click is the way back to all of it.
      if (z > PHOTO + 0.1) return void space.back()
      if (i >= 0 && i !== space.open) return space.travel(i)
      const mouse = e.pointerType === 'mouse' && i >= 0 && space.items[i].k === 'p', film = i >= 0 && space.items[i].k === 's', twice = now - lastTap < 320
      // Twice on a film gives it the whole screen, or comes a little closer under a finger. Either way it carries on as it was.
      if (film && twice) { space.onTapTwice(e.pointerType === 'mouse'); if (e.pointerType === 'mouse') { lastTap = 0; return } }
      if (mouse && !space.wide) { lastTap = now; return space.onTapOpen() }
      if (mouse || twice) {
        lastTap = 0
        space.pinchStart(e.clientX, e.clientY)
        space.pinching = false
        space.z.response = 0.5
        space.z.to = Math.min(PHOTO + 1, space.deepest(i >= 0 ? i : space.centerItem()))
        space.offY.to = space.offY.x
        return space.wake()
      }
      lastTap = now
      if (i < 0) return void space.back()
      return space.onTapOpen()
    }
    const year = space.onNumber(e.clientX, e.clientY)
    if (year >= 0 && space.air.to < 0.5) return space.enter(year)
    const i = space.hover >= 0 && !space.moved && e.pointerType === 'mouse' ? space.hover : at(e.clientX, e.clientY)
    if (i >= 0) space.go(i)
    else if (space.air.to > 0.5) space.settle()
  }

  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('input, textarea, [contenteditable]')) return
    if (keys.onKey(e)) return e.preventDefault()
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const onControl = !!t.closest('button, a, [role=slider]')
    const k = e.key
    if (onControl && (k === 'Enter' || k === ' ')) return
    if (t.closest('[role=slider]') && k.startsWith('Arrow')) return
    const d = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0
    if (d && e.shiftKey) space.step(d, true)
    else if (d) {
      // From a button that was just pressed, the keys go back to the room, where there's something to see.
      if (space.z.to < PHOTO && document.activeElement !== el) el.focus({ preventScroll: true })
      space.nudge(d)
    }
    else if (k === 'Enter' && (space.keyed || space.hover < 0)) space.openMark()
    else if (k === 'PageDown' || k === 'PageUp') { if (space.z.to < 0.5 || space.z.to >= PHOTO) space.step(k === 'PageDown' ? 1 : -1); else space.page(k === 'PageDown' ? 1 : -1) }
    else if (k === 'ArrowUp' || k === '+' || k === '=' || k === 'Enter') space.stepLevel(1)
    else if (k === 'ArrowDown' || k === '-') space.stepLevel(-1)
    else if (k === 'Escape') { if (!space.back()) return }
    else if (k === 'Home' || k === 'End') space.edge(k === 'End')
    else if (k === '0') space.go(space.centerItem(), 0, { remember: false })
    else return
    any()
    e.preventDefault()
  })
}
