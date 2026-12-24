// Flight: time is depth. He moves along a path through the dark and the pictures hang around it in order.
import type { Catalog, Item } from '../core/types.ts'
import { loadCatalog } from '../core/catalog.ts'
import { Spring, clamp, lerp, project, smooth } from '../core/spring.ts'
import { say } from '../core/time.ts'
import { Detail } from './detail.ts'
import { Painter, STRIDE, type Camera } from './gl.ts'
import { Hud } from './hud.ts'
import { FLOOR, STAND, build, type Placed } from './layout.ts'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const canvas = document.getElementById('space') as HTMLCanvasElement
const ghost = document.getElementById('ghost') as HTMLCanvasElement

loadCatalog().then(start).catch((e: Error) => {
  const d = document.createElement('div')
  d.className = 'trouble'
  d.textContent = e.message
  document.body.append(d)
})

function start(cat: Catalog) {
  const items: Item[] = cat.items
  const space = build(cat)
  const { placed, stops, words, gaps } = space
  if (!placed.length) throw new Error('There are no pictures here yet.')
  const phone = Math.min(innerWidth, innerHeight) < 600
  const lines = [...new Map(words.map((w) => [w.text, { text: w.text, year: w.year }])).values()]
  const layer = new Map(lines.map((l, i) => [l.text, i]))
  const paint = new Painter(canvas, cat, placed.length + words.length + 8, phone)
  paint.setText(lines)
  const detail = new Detail(paint)
  const silent = new Set(cat.videos.filter((v) => v.silent).map((v) => v.id))

  // ---- The view ----
  let W = 0, H = 0, scale = Math.min(2, devicePixelRatio || 1), tan = 0.384, aspect = 1.6
  let stand = new Float64Array(stops.length)
  function resize() {
    W = innerWidth
    H = innerHeight
    aspect = W / H
    tan = aspect < 0.8 ? 0.62 : 0.384
    canvas.width = Math.round(W * scale)
    canvas.height = Math.round(H * scale)
    stand = stand.map((_, i) => {
      const s = stops[i]
      if (s.main < 0) return Math.max(STAND, 2.5 / (tan * aspect))
      const p = placed[s.main]
      return Math.max(p.h / 2 / 0.66 / tan, p.w / 2 / 0.86 / (tan * aspect))
    }) as Float64Array<ArrayBuffer>
  }
  resize()

  // ---- Where he is on the path. One stop is one step of scrolling, however long the dark between stops. ----
  const at = (k: number) => stops[clamp(k, 0, stops.length - 1)].a - stand[clamp(k, 0, stops.length - 1)]
  const sOf = (u: number) => {
    const n = stops.length - 1
    if (u < 0) return at(0) + u * 9
    if (u > n) return at(n) + (u - n) * 9
    const k = Math.min(n - 1, Math.floor(u))
    return n ? lerp(at(k), at(k + 1), u - k) : at(0)
  }
  const uOf = (s: number) => {
    let a = 0, b = stops.length - 1
    if (s <= at(a)) return 0
    if (s >= at(b)) return b
    while (b - a > 1) {
      const m = (a + b) >> 1
      if (at(m) <= s) a = m
      else b = m
    }
    return a + (s - at(a)) / (at(b) - at(a))
  }
  const lastStop = stops.length - 1
  const s = new Spring(0, 0.3)
  let goal = 0
  let from = 0
  let moving = 0
  let idle = 1e9
  let cruise = 0
  const go = (u: number, response?: number) => {
    goal = u
    s.to = sOf(u)
    const far = Math.abs(s.to - s.x)
    s.response = response ?? clamp(0.55 + 0.16 * Math.log2(1 + far / 25), 0.55, 1.9)
  }
  const stopAt = (x: number) => clamp(Math.round(uOf(x)), 0, lastStop)

  // ---- Landing on one picture ----
  const land = new Spring(0, 0.62)
  let landed = -1
  let shown = -1
  let cameFrom: number | null = null
  const P = { x: new Spring(0, 0.5), y: new Spring(0, 0.5), a: new Spring(0, 0.5), yaw: new Spring(0, 0.5), d: new Spring(3, 0.5), lift: new Spring(0, 0.4), zoom: new Spring(1, 0.32), px: new Spring(0, 0.32), py: new Spring(0, 0.32) }
  let settleOpen = 0
  const fill = (p: Placed) => Math.max(p.h / 2 / tan, p.w / 2 / (tan * aspect))

  // ---- Seeing everything at once ----
  const out = new Spring(1, 1.5)
  let up = false
  const whole = space.length
  const FAR = () => (whole * (aspect < 0.8 ? 0.62 : 0.6)) / Math.max(0.55, Math.min(tan * aspect, 1))
  const rise = new Float32Array(placed.length)
  let intro: { t: number; skip: boolean } | null = { t: 0, skip: false }

  // ---- The way back ----
  const trail: { u: number; landed: number }[] = []
  const remember = () => {
    const top = trail.at(-1)
    if (top && Math.abs(top.u - goal) < 1.5) return
    trail.push({ u: clamp(Math.round(goal), 0, lastStop), landed })
    if (trail.length > 40) trail.shift()
  }

  function cut(change: () => void) {
    // Without motion, one still picture fades into the next.
    ghost.width = canvas.width
    ghost.height = canvas.height
    ghost.getContext('2d')!.drawImage(canvas, 0, 0)
    ghost.style.transition = 'none'
    ghost.style.opacity = '1'
    change()
    settleNow()
    requestAnimationFrame(() => requestAnimationFrame(() => {
      ghost.style.transition = 'opacity .42s ease'
      ghost.style.opacity = '0'
    }))
  }
  function settleNow() {
    s.set(s.to)
    land.set(land.to)
    out.set(out.to)
    if (landed >= 0) aim(true)
    for (const k of Object.values(P)) k.set(k.to)
  }
  const act = (change: () => void) => (reduced.matches ? cut(change) : change())

  function fly(u: number, far = false) {
    act(() => {
      if (far) remember()
      landed = -1
      land.to = 0
      cameFrom = null
      go(clamp(u, 0, lastStop))
    })
  }
  function landOn(p: number, step = false) {
    act(() => {
      if (landed < 0) cameFrom = goal
      else if (step) cameFrom = null
      const fresh = land.x < 0.02
      landed = shown = p
      land.to = 1
      land.response = clamp(0.6 + Math.abs(placed[p].a - s.x) * 0.012, 0.6, 1.1)
      P.zoom.to = 1
      P.px.to = P.py.to = 0
      settleOpen = 0
      if (Math.round(goal) !== placed[p].stop) go(placed[p].stop)
      aim(fresh)
      if (up) {
        up = false
        out.to = 0
        out.response = 2.4
      }
    })
  }
  function liftOff(back = true) {
    act(() => {
      land.to = 0
      land.response = 0.62
      landed = -1
      if (back) go(cameFrom ?? clamp(Math.round(goal), 0, lastStop))
      cameFrom = null
    })
  }
  function everything(on: boolean) {
    act(() => {
      if (landed >= 0) {
        landed = -1
        land.to = 0
      }
      up = on
      out.to = on ? 1 : 0
      out.response = on ? 2 : 2.4
    })
  }
  function escape() {
    if (landed >= 0) {
      if (P.zoom.to > 1.01) {
        P.zoom.to = 1
        P.px.to = P.py.to = 0
      } else liftOff()
    } else if (up) everything(false)
    else if (trail.length) {
      const t = trail.pop()!
      act(() => go(t.u))
      if (t.landed >= 0) landOn(t.landed)
    }
  }
  function stepPhoto(d: number) {
    const now = landed >= 0 ? landed : stops[Math.round(goal)]?.main ?? 0
    let k = placed[now].stop
    const list = stops[k].all
    let n = list.indexOf(now) + d
    if (n >= 0 && n < list.length) return landOn(list[n], true)
    do k += d
    while (stops[k] && !stops[k].all.length)
    if (!stops[k]) return
    landOn(d > 0 ? stops[k].all[0] : stops[k].all.at(-1)!, true)
  }
  function stepMoment(d: number) {
    const k = clamp(Math.round(goal), 0, lastStop)
    let n = k
    const m = stops[k].moment
    if (d < 0 && m >= 0 && stops[k - 1]?.moment === m) while (stops[n - 1]?.moment === m) n--
    else {
      n += d
      while (stops[n] && m >= 0 && stops[n].moment === m) n += d
      if (d < 0) while (stops[n - 1] && stops[n]?.moment >= 0 && stops[n - 1].moment === stops[n].moment) n--
    }
    if (!stops[n]) return
    if (landed >= 0 && stops[n].main >= 0) return landOn(stops[n].main, true)
    fly(n)
  }
  /** Point the landing at its picture. */
  function aim(now = false) {
    if (landed < 0) return
    const p = placed[landed]
    const k = now ? 'set' : 'to'
    const put = (sp: Spring, v: number) => (k === 'set' ? sp.set(v) : (sp.to = v))
    put(P.x, p.x + bend(p.a))
    put(P.y, p.y)
    put(P.a, p.a)
    put(P.yaw, p.yaw)
    put(P.d, fill(p))
    if (now) P.lift.set(0)
  }

  // ---- The path curves gently. It's the world that bends, so the view itself never turns. ----
  const M = (a: number) => 30 * Math.sin(a / 92) + 4.5 * Math.sin(a / 36 + 1)
  const dM = (a: number) => (30 / 92) * Math.cos(a / 92) + (4.5 / 36) * Math.cos(a / 36 + 1)
  let bendK = 1, m0 = 0, m1 = 0, s0 = 0, o0 = 0
  const bend = (a: number) => (M(a) - m0) * lerp(bendK, 1, o0) - m1 * (a - s0) * bendK * (1 - o0)

  // ---- Hands ----
  let pointer = { x: -1, y: -1, on: false }
  const parX = new Spring(0, 1.1), parY = new Spring(0, 1.1)
  let hover = -1
  const glow = new Map<number, number>()
  let touched = 0
  let quiet = 0
  let traveled = 0
  let slide = 0
  let wheelT = 0, peak = 0
  const wake = () => {
    quiet = 0
    if (intro && !intro.skip) {
      intro.skip = true
      return true
    }
    return false
  }
  const maxZoom = () => (shown < 0 ? 1 : clamp(Math.max(items[placed[shown].i].w / (W * scale), items[placed[shown].i].h / (H * scale)) * 2.4, 2.5, 8))
  function zoomAt(k: number, cx: number, cy: number) {
    const z0 = P.zoom.to, z1 = clamp(z0 * k, 1, maxZoom())
    const p = placed[landed]
    const D = fill(p)
    const nx = (cx / W) * 2 - 1, ny = 1 - (cy / H) * 2
    P.px.to += nx * tan * aspect * D * (1 / z0 - 1 / z1)
    P.py.to += ny * tan * D * (1 / z0 - 1 / z1)
    P.zoom.to = z1
    keepIn()
  }
  function keepIn() {
    const p = placed[landed], D = fill(p) / P.zoom.to
    const lx = Math.max(0, p.w / 2 - tan * aspect * D), ly = Math.max(0, p.h / 2 - tan * D)
    P.px.to = clamp(P.px.to, -lx, lx)
    P.py.to = clamp(P.py.to, -ly, ly)
  }
  let owed = 0
  function travel(du: number) {
    if (landed >= 0) {
      landed = -1
      land.to = 0
      land.response = 0.7
      cameFrom = null
    }
    cruise = 0
    traveled += Math.abs(du)
    if (reduced.matches) {
      owed += du
      if (Math.abs(owed) > 0.7) {
        const d = Math.sign(owed)
        owed = 0
        fly(Math.round(goal) + d)
      }
      return
    }
    if (idle > 0.4 || Math.sign(du) !== moving) from = goal
    if (du) moving = Math.sign(du)
    idle = 0
    let u = goal + du
    if (u < 0 || u > lastStop) u = goal + du * 0.25
    go(clamp(u, -0.5, lastStop + 0.5), 0.34)
  }
  /** When his hand is off, drift on to the next stop in the direction he was going. */
  function settle() {
    let u = goal
    if (Math.abs(goal - from) < 0.1) u = Math.round(goal)
    else u = moving > 0 ? Math.ceil(goal - 0.16) : Math.floor(goal + 0.16)
    moving = 0
    u = clamp(u, 0, lastStop)
    if (u !== goal) go(u, 0.85)
  }

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (wake()) return
    if (e.ctrlKey) {
      const k = Math.exp(-e.deltaY * 0.012)
      if (landed >= 0 && !(P.zoom.to <= 1.001 && k < 1)) zoomAt(k, e.clientX, e.clientY)
      else if (k < 0.97 && !up) landed >= 0 ? liftOff() : everything(true)
      else if (k > 1.03 && up) everything(false)
      return
    }
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1
    const dx = e.deltaX * unit, dy = e.deltaY * unit
    if (landed >= 0 && P.zoom.to > 1.01) {
      const D = (fill(placed[landed]) / P.zoom.to) * tan * 2 / H
      P.px.to += dx * D
      P.py.to -= dy * D
      return keepIn()
    }
    const d = Math.abs(dy) > Math.abs(dx) ? dy : dx
    if (up) return void go(clamp(goal + d / 40, 0, lastStop), 0.4)
    if (landed >= 0) {
      slide += d
      if (Math.abs(slide) < 24) return
      slide = 0
    }
    // The long tail of a trackpad's own momentum shouldn't hold up arriving.
    const size = Math.abs(d), rested = e.timeStamp - wheelT > 250
    wheelT = e.timeStamp
    peak = rested || size > peak ? size : peak
    if (size < 8 && peak > size * 3) return
    travel(d / 270)
  }, { passive: false })
  addEventListener('wheel', (e) => e.preventDefault(), { passive: false })

  let drag: { id: number; x: number; y: number; go: boolean; pts: { t: number; x: number; y: number }[]; axis: 'x' | 'y' | '' } | null = null
  const fingers = new Map<number, { x: number; y: number }>()
  let pinch = 0
  let lastTap = 0
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true })
    if (wake()) return
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()]
      pinch = Math.hypot(a.x - b.x, a.y - b.y)
      drag = null
      return
    }
    cruise = 0
    if (e.pointerType === 'touch') hover = -1
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, go: false, axis: '', pts: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }] }
  })
  canvas.addEventListener('pointermove', (e) => {
    quiet = 0
    if (e.pointerType === 'mouse') pointer = { x: e.clientX, y: e.clientY, on: true }
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()]
      const now = Math.hypot(a.x - b.x, a.y - b.y), k = now / Math.max(1, pinch)
      pinch = now
      if (landed >= 0) zoomAt(k, (a.x + b.x) / 2, (a.y + b.y) / 2)
      else if (k < 0.985 && !up) everything(true)
      else if (k > 1.015 && up) everything(false)
      return
    }
    if (!drag || drag.id !== e.pointerId) return
    const p0 = drag.pts.at(-1)!
    const dx = e.clientX - p0.x, dy = e.clientY - p0.y
    if (!drag.go) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return
      drag.go = true
      drag.axis = Math.abs(e.clientX - drag.x) > Math.abs(e.clientY - drag.y) ? 'x' : 'y'
      canvas.classList.add('grab')
    }
    drag.pts.push({ t: e.timeStamp, x: e.clientX, y: e.clientY })
    if (drag.pts.length > 8) drag.pts.shift()
    if (landed >= 0) {
      const D = (fill(placed[landed]) / P.zoom.to) * tan * 2 / H
      if (P.zoom.to > 1.01) {
        P.px.to -= dx * D
        P.py.to += dy * D
        keepIn()
      } else if (drag.axis === 'x') P.px.to -= dx * D
      else P.lift.to = Math.max(0, (e.clientY - drag.y) * 0.012)
      return
    }
    const d = drag.axis === 'x' ? -dx : -dy
    if (up) go(clamp(goal + d / 12, 0, lastStop), 0.3)
    else travel(d / (phone ? 190 : 260))
  })
  const release = (e: PointerEvent) => {
    fingers.delete(e.pointerId)
    canvas.classList.remove('grab')
    const d = drag
    if (!d || d.id !== e.pointerId) return
    drag = null
    if (e.type === 'pointercancel') return settle()
    if (!d.go) return tap(e.clientX, e.clientY)
    const a = d.pts[0], b = d.pts.at(-1)!
    const dt = Math.max(8, e.timeStamp - a.t)
    const held = e.timeStamp - b.t > 90
    const vx = held ? 0 : ((b.x - a.x) / dt) * 1000, vy = held ? 0 : ((b.y - a.y) / dt) * 1000
    if (landed >= 0) {
      if (P.zoom.to > 1.01) return
      const rest = b.x - d.x + project(vx, 0.996)
      const down = b.y - d.y + project(vy, 0.996)
      P.px.to = 0
      if (d.axis === 'x' && Math.abs(rest) > W * 0.28) stepPhoto(rest < 0 ? 1 : -1)
      else if (d.axis === 'y' && down > H * 0.25) liftOff()
      return
    }
    if (up || reduced.matches) return
    const v = d.axis === 'x' ? -vx : -vy
    moving = Math.sign(v) || moving
    const u = clamp(goal + project(v, 0.9975) / (phone ? 190 : 260), 0, lastStop)
    from = Math.abs(v) > 60 ? u - moving : goal
    goal = u
    settle()
    go(goal, clamp(0.7 + Math.abs(goal - uOf(s.x)) * 0.09, 0.7, 1.7))
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('pointerleave', () => { pointer.on = false; hover = -1 })
  function tap(x: number, y: number) {
    const now = performance.now()
    const twice = now - lastTap < 300
    lastTap = now
    if (landed >= 0) {
      if (twice) return zoomAt(P.zoom.to > 1.01 ? 0.01 : 2.6, x, y)
      if (detail.video && detail.item === placed[landed].i) return film()
      return
    }
    const p = pick(x, y)
    if (p < 0) return
    if (up) {
      remember()
      act(() => {
        go(placed[p].stop)
        s.set(s.to)
      })
      return everything(false)
    }
    landOn(p)
  }
  function film() {
    const v = detail.video
    if (v) v.paused ? v.play() : v.pause()
  }
  addEventListener('keydown', (ev) => {
    const e = ev as KeyboardEvent
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const button = (e.target as HTMLElement).tagName === 'BUTTON'
    if (button && (e.key === ' ' || e.key === 'Enter')) return void wake()
    if (e.key === 'Tab' || e.key === 'Shift') return void (quiet = 0)
    if (wake()) return e.preventDefault()
    cruise = e.key === ' ' ? cruise : 0
    const k: Record<string, () => void> = {
      ArrowRight: () => (landed >= 0 ? stepPhoto(1) : fly(Math.floor(goal + 0.01) + 1)),
      ArrowLeft: () => (landed >= 0 ? stepPhoto(-1) : fly(Math.ceil(goal - 0.01) - 1)),
      ArrowDown: () => stepMoment(1),
      ArrowUp: () => stepMoment(-1),
      PageDown: () => stepMoment(1),
      PageUp: () => stepMoment(-1),
      Home: () => fly(0, true),
      End: () => fly(lastStop, true),
      Enter: () => { const m = stops[clamp(Math.round(goal), 0, lastStop)].main; if (up) everything(false); else if (landed < 0 && m >= 0) landOn(m) },
      Escape: escape,
      ' ': () => { if (landed >= 0) detail.video ? film() : stepPhoto(1); else if (reduced.matches) fly(Math.round(goal) + 1); else cruise = cruise ? 0 : 0.36 },
      e: () => everything(!up),
    }
    const f = k[e.key]
    if (!f) return
    e.preventDefault()
    if (up && e.key.startsWith('Arrow')) everything(false)
    f()
  })

  const hud = new Hud(space, items, {
    scrub(a, phase) {
      if (wake()) return
      if (phase === 'down') remember()
      traveled = 1
      cruise = 0
      if (landed >= 0) {
        landed = -1
        land.to = 0
        cameFrom = null
      }
      const u = uOf(a - STAND)
      if (reduced.matches) {
        const k = stopAt(a - STAND)
        if (k !== goal && (phase !== 'move' || performance.now() - touched > 220)) {
          touched = performance.now()
          fly(k)
        }
        return
      }
      moving = 0
      idle = 1e9
      if (phase === 'up') {
        go(Math.round(u))
        const t = trail.at(-1)
        if (t && Math.abs(t.u - goal) < 1.5) trail.pop()
      } else {
        const far = Math.abs(sOf(u) - s.x)
        go(u, phase === 'down' ? undefined : clamp(0.36 + far * 0.0004, Math.min(s.response, 0.36), 1.3))
      }
    },
    all: () => { wake(); everything(!up) },
    back: escape,
    toggleFilm: film,
    toggleSound() {
      if (detail.video) detail.sound = !(detail.video.muted = !detail.video.muted)
    },
  })
  addEventListener('resize', () => { resize(); hud.resize(); aim(true); go(goal) })
  reduced.addEventListener('change', settleNow)

  // ---- Drawing ----
  const cam: Camera = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, tan, aspect }
  const order: { d: number; n: number }[] = Array.from({ length: placed.length + words.length }, () => ({ d: 0, n: 0 }))
  const raw = new Float32Array((placed.length + words.length) * STRIDE)
  /** Where each picture ended up this frame, for finding the one under the pointer. */
  const spot = new Float32Array(placed.length * 7)
  const tint = [0.01, 0.012, 0.02]
  let live = 0
  const { mid, large, flip } = paint.tex
  const slotNow = (i: number) => ({ m: mid.slotOf[i], l: large.slotOf[i] })

  function pick(x: number, y: number): number {
    const nx = ((x / W) * 2 - 1) * tan * aspect, ny = (1 - (y / H) * 2) * tan
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch)
    const dir = [sy * cp + cy * nx + sy * sp * ny, -sp + cp * ny, cy * cp - sy * nx + cy * sp * ny]
    let best = -1, near = Infinity
    for (let n = 0; n < placed.length; n++) {
      const o = n * 7
      if (spot[o + 6] < 0.4) continue
      const px = spot[o], py = spot[o + 1], pz = spot[o + 2], yaw = spot[o + 3]
      const N = [Math.sin(yaw), Math.cos(yaw)]
      const t = ((px - cam.x) * N[0] + (pz - cam.z) * N[1]) / (dir[0] * N[0] + dir[2] * N[1])
      if (!(t > 0.2)) continue
      const hx = cam.x + dir[0] * t - px, hy = cam.y + dir[1] * t - py, hz = cam.z + dir[2] * t - pz
      const lx = Math.abs(hx * Math.cos(yaw) - hz * Math.sin(yaw)) - spot[o + 4] / 2, ly = Math.abs(hy) - spot[o + 5] / 2
      if (up) {
        const miss = Math.max(0, lx) + Math.max(0, ly) + Math.hypot(hx, hy, hz) * 0.1
        if (miss < near && miss < t * 0.02) { near = miss; best = n }
      } else if (lx < 0 && ly < 0 && t < near) { near = t; best = n }
    }
    return best
  }

  let want: number[] = [], wantBig: number[] = [], wantFlip: number[] = []
  let wantT = -1, lastGoal = -9, steadyAt = 0
  function choose(now: number) {
    if (now - wantT < 0.09) return
    wantT = now
    const k = clamp(Math.round(goal), 0, lastStop)
    const near: [number, number][] = []
    const g = sOf(goal)
    const slow = Math.abs(s.v) < 90
    for (const p of placed) {
      const da = p.a - g, db = p.a - s.x
      let c = da > -4 && da < 90 ? Math.abs(da) : da > -40 && da <= -4 ? 40 - da : Infinity
      if (slow && db > -1 && db < 40) c = Math.min(c, db)
      if (c < Infinity) near.push([c, p.i])
    }
    near.sort((a, b) => a[0] - b[0])
    want = near.map((n) => n[1])
    const big: number[] = []
    const add = (n: number) => { if (n >= 0 && !big.includes(placed[n].i)) big.push(placed[n].i) }
    if (shown >= 0 && (landed >= 0 || land.x > 0.1)) {
      add(shown)
      const l = stops[placed[shown].stop].all, n = l.indexOf(shown)
      add(l[n + 1] ?? stops[placed[shown].stop + 1]?.all[0] ?? -1)
      add(l[n - 1] ?? -1)
    }
    for (const d of [0, 1, -1, 2, 3]) add(stops[k + d]?.main ?? -1)
    const list = [...(stops[k]?.all ?? []), ...(stops[k + 1]?.all ?? [])].sort((a, b) => placed[a].stop - placed[b].stop || placed[a].rank - placed[b].rank)
    list.forEach(add)
    add(stops[k + 4]?.main ?? -1)
    wantBig = big.slice(0, large.capacity - 1)
    wantFlip = want.filter((i) => items[i].flip).slice(0, Math.min(flip.capacity - 2, 30))
    // Big pictures are slow to put on the graphics card, so none go up while he's flying hard,
    // except the one he's headed for once it's clear which that is.
    if (Math.abs(goal - lastGoal) > 0.6) steadyAt = now + 0.25
    lastGoal = goal
    if (Math.abs(s.v) > 120 || now < steadyAt) {
      const first = now >= steadyAt ? big[0] : -1
      wantBig = wantBig.filter((i) => i === first || large.slotOf[i] >= 0)
      wantFlip = wantFlip.filter((i) => flip.slotOf[i] >= 0)
    }
  }

  const high = whole * 0.19
  let c0 = 0
  /** How high a picture floats above the water when everything is in view: a slow wave from first to last. */
  const lift = (p: Placed) => whole * 0.016 + (p.cy + 1 + 0.22 * Math.sin((p.a / whole) * 11 + 0.6)) * high * 0.46
  /** The color of the first pictures after each empty stretch. */
  const next = new Map(gaps.map((g) => {
    const after = placed.filter((p) => p.a > g.to && p.a < g.to + 160)
    const sum = [0.02, 0.02, 0.02]
    for (const p of after) for (let c = 0; c < 3; c++) sum[c] += p.c[c] ** 2
    const top = Math.max(...sum)
    return [g, sum.map((v) => (v / top) * [1, 0.82, 0.62][c0++ % 3])] as const
  }))
  const dawn = [0, 0, 0]
  const firstLabel = words.find((w) => w.label), lastLabel = words.findLast((w) => w.label)
  let clockT = 0
  let slowness = 0, frames = 0
  let cpu = 0
  const E = (x: number) => x * x * x * (x * (x * 6 - 15) + 10)

  function frame(dt: number) {
    clockT += dt
    quiet += dt
    idle += dt
    // The opening: lights come up from first to last, then he falls into one of them.
    if (intro) {
      const t = (intro.t += dt)
      for (let n = 0; n < placed.length; n++) {
        const w = intro.skip ? 1 : clamp((t - 0.15 - 2.2 * (placed[n].a / whole) - placed[n].seed * 0.4) / 0.5, 0, 1)
        rise[n] = Math.max(rise[n], w)
      }
      const fall = clamp((t - 3.7) / 5.4, 0, 1)
      if (intro.skip) {
        const was = out.x
        out.set(was)
        out.to = 0
        out.response = reduced.matches ? 0.01 : 1.5
        if (reduced.matches) cut(() => {})
        done()
      } else {
        const x = 1 - E(fall)
        out.v = (x - out.x) / dt
        out.x = x
        out.to = 0
        if (reduced.matches && t > 3.6) {
          cut(() => {})
          done()
        } else if (fall >= 1) done()
      }
      title.classList.toggle('on', !!intro && t > 0.9 && t < 4)
    } else out.step(dt)
    if (cruise) {
      goal = clamp(goal + cruise * dt, 0, lastStop)
      if (goal >= lastStop || goal <= 0) cruise = 0
      traveled += Math.abs(cruise) * dt
      go(goal, 0.5)
    } else if (moving && !drag && !hud.scrubbing && idle > 0.13) settle()
    s.step(dt)
    land.step(dt)
    const sp = Math.abs(s.v)

    s0 = s.x
    m0 = M(s0)
    m1 = dM(s0)
    bendK += (1 / (1 + (sp / 110) ** 2) - bendK) * Math.min(1, dt * 5)

    // Out from the path, and how far.
    const far = FAR()
    const o = clamp(out.x, 0, 1.02)
    const dist = Math.exp(lerp(Math.log(STAND), Math.log(far), o))
    const f = clamp((dist - STAND) / (far - STAND), 0, 1.1)
    const spread = Math.pow(f, 0.82)
    o0 = smooth(0, 0.55, o)

    aim()
    const L = clamp(land.x, 0, 1)
    if (shown >= 0) {
      const rest = Math.hypot(P.x.to - P.x.x, P.y.to - P.y.x, P.a.to - P.a.x)
      if (!drag) P.lift.to = Math.min(5, rest * 0.34)
      for (const k of Object.values(P)) k.step(dt)
      if (landed < 0 && L < 0.004) {
        shown = -1
        P.zoom.set(1)
        P.px.set(0)
        P.py.set(0)
      }
    }
    if (landed >= 0) {
      settleOpen += dt
      if (settleOpen > 0.22) detail.open(placed[landed].i, items[placed[landed].i])
    } else if (L < 0.05 && detail.item >= 0) detail.close()
    detail.step(dt)

    // The camera: on the path, in front of one picture, or far outside looking at all of them.
    const still = reduced.matches ? 0 : 1
    parX.to = pointer.on ? ((pointer.x / W) * 2 - 1) * 0.2 * still : 0
    parY.to = pointer.on ? (1 - (pointer.y / H) * 2) * 0.09 * still : 0
    parX.step(dt)
    parY.step(dt)
    cam.tan = tan
    cam.aspect = aspect
    let cx = parX.x, cy = parY.x - 0.1, cz = 0, yaw = -parX.x * 0.12, pitch = 0
    if (shown >= 0) {
      const D = P.d.x / P.zoom.x + P.lift.x, y = P.yaw.x
      cx = lerp(cx, P.x.x - Math.sin(y) * D + Math.cos(y) * P.px.x, L)
      cy = lerp(cy, P.y.x + P.py.x, L)
      cz = lerp(0, P.a.x - s0 - Math.cos(y) * D - Math.sin(y) * P.px.x, L)
      yaw = lerp(yaw, y, L)
    }
    if (o > 0.0005) {
      const turn = smooth(0.12, 0.95, o)
      const oy = (aspect < 0.8 ? -0.42 : -1.36) * turn, op = (aspect < 0.8 ? 0.42 : 0.1) * turn
      const g = f * smooth(0.45, 1, o)
      // Fall toward the picture he'll arrive at, wherever it's floating on the way.
      const to = stops[stopAt(s0)].main
      const hx = to < 0 ? 0 : bend(placed[to].a) + placed[to].cx * high * 1.5 * spread, hy = to < 0 ? 0 : lift(placed[to]) * spread, hz = to < 0 ? STAND : placed[to].a - s0 + (placed[to].ca - placed[to].a) * f
      const tx = lerp(hx, M(whole / 2) - m0, g), ty = lerp(hy, FLOOR + high * 0.4, g), tz = lerp(hz, whole * 0.5 - s0, g)
      cx = lerp(cx, tx - Math.sin(oy) * Math.cos(op) * dist, smooth(0, 0.05, o))
      cy = lerp(cy, ty + Math.sin(op) * dist, smooth(0, 0.05, o))
      cz = lerp(cz, tz - Math.cos(oy) * Math.cos(op) * dist, smooth(0, 0.05, o))
      yaw = lerp(yaw, oy, smooth(0, 0.05, o))
      pitch = op
    }
    cam.x = cx
    cam.y = cy
    cam.z = cz
    cam.yaw = yaw
    cam.pitch = pitch
    const Fx = Math.sin(yaw) * Math.cos(pitch), Fy = -Math.sin(pitch), Fz = Math.cos(yaw) * Math.cos(pitch)

    const fast = smooth(80, 700, sp)
    const stretch = Math.min(64, Math.max(0, sp - 70) * 0.055)
    const focusAt = shown >= 0 ? lerp(4, P.d.x, L) : 4
    const pxPer = (H * scale) / (2 * tan)
    const S = 1 + spread * (whole / 235) * (aspect < 0.8 ? 1.5 : 1)
    const range = o > 0.02 ? Infinity : 420
    // How alone he is in the empty years, and how close the next pictures are.
    const hole = gaps.find((g) => s0 + STAND > g.from - 4 && s0 < g.to)
    const dark = hole ? smooth(hole.from - 8, hole.from + 14, s0) * smooth(hole.to + 4, hole.to - 30, s0) * (1 - o0) : 0
    const ahead = hole ? clamp((s0 - hole.from) / (hole.to - hole.from), 0, 1) : 0
    if (hole) {
      const k = 0.13 + 0.42 * ahead * ahead
      for (let c = 0; c < 3; c++) dawn[c] += (next.get(hole)![c] * k * dark - dawn[c]) * Math.min(1, dt * 4)
    } else for (let c = 0; c < 3; c++) dawn[c] *= Math.max(0, 1 - dt * 4)
    const hz2 = hole ? hole.to + 40 - s0 : 100
    const dawnX = 0.5 + (bend(s0 + hz2) - cx) / hz2 / (tan * aspect) / 2
    let count = 0
    let tr = 0, tg = 0, tb = 0, tw = 0
    const wantHover = hover
    if (wantHover >= 0) glow.set(wantHover, Math.min(1, (glow.get(wantHover) ?? 0) + dt * 7))
    for (const [k, v] of glow) if (k !== wantHover) (v - dt * 4 <= 0 ? glow.delete(k) : glow.set(k, v - dt * 4))

    for (let n = 0; n < placed.length; n++) {
      const p = placed[n]
      const q = n * 7
      spot[q + 6] = 0
      const da = p.a - s0
      if (da < -70 && o < 0.02 || da > range) continue
      const lit = intro ? rise[n] : 1
      if (lit <= 0) continue
      let x = p.x + bend(p.a) + p.cx * high * 1.5 * spread
      let y = p.y + lift(p) * spread
      let z = da + (p.ca - p.a) * f
      const hot = glow.get(n) ?? 0
      let w = p.w * S, h = p.h * S
      let turn = lerp(p.yaw, cam.yaw, smooth(0, 0.4, o))
      if (up || o > 0.5) {
        w *= 1 + hot * 4
        h *= 1 + hot * 4
      }
      const main = p.rank === 0
      const depth = (x - cx) * Fx + (y - cy) * Fy + (z - cz) * Fz
      if (depth < 0.12 && !stretch) continue
      if (depth < -40) continue
      // A picture on the path opens up as he reaches it, toward the faces in it.
      if (main && n !== shown) {
        const it = items[p.i]
        const k = smooth(2.4, 0.5, depth) * (1 - L) * (o > 0.02 ? 0 : 1)
        x += (0.5 - (it.fx ?? 0.5)) * w * 0.8 * k
        y += ((it.fy ?? 0.5) - 0.5) * h * 0.8 * k
      }
      let alpha = main ? smooth(0.95, 2.45, depth) : smooth(0.35, 1.7, depth)
      if (o > 0.02) alpha = Math.max(alpha, 0)
      const chosen = n === shown
      if (chosen) alpha = lerp(alpha, 1, Math.min(1, L * 2))
      else if (L > 0) alpha *= 1 - L * smooth(focusAt + 0.35, focusAt - 0.2, depth)
      if (main && stretch) alpha *= 1 - smooth(70, 240, sp)
      let light = main ? 1 : 0.8 + 0.2 * hot
      light *= Math.max(0.17 + 0.5 * dark, Math.exp(-Math.max(0, depth - 5) / 27))
      if (o > 0) light = lerp(light, 1, smooth(0.05, 0.4, o))
      if (!chosen) light *= lerp(1, 0.13, L)
      light *= lerp(1, 0.62, fast) * (1 + 0.9 * Math.sin(Math.PI * Math.min(1, lit)) * (intro ? 1 : 0))
      alpha *= lit
      if (alpha < 0.004) continue
      let soft = 0.0062 * Math.abs(depth - focusAt) * (1 + L * 2.2)
      soft = Math.max(0, soft - 0.0035) * (1 - smooth(0.02, 0.3, o))
      if (chosen) soft *= 1 - L
      if (main && depth < 2.2) soft += (2.2 - depth) * 0.035 * (1 - L)
      if (hot) soft *= 1 - hot * 0.6
      const it = p.i
      const big = (h / Math.max(0.5, depth)) * pxPer
      const j = count * STRIDE
      raw[j] = x; raw[j + 1] = y; raw[j + 2] = z; raw[j + 3] = turn
      raw[j + 4] = w; raw[j + 5] = h; raw[j + 6] = stretch
      const halo = lerp((main ? 0.55 : 0.34) * (big > 60 ? 1 : 0), 1.1, o0) * (1 - fast)
      raw[j + 7] = Math.max(halo * h, soft * 1.2)
      const ms = mid.slotOf[it], ls = large.slotOf[it], fs = flip.slotOf[it]
      raw[j + 8] = it; raw[j + 9] = Math.max(0, ms); raw[j + 10] = Math.max(0, ls); raw[j + 11] = Math.max(0, fs)
      raw[j + 12] = ms >= 0 && big > 44 ? smooth(0, 0.22, clockT - mid.since[it]) : 0
      raw[j + 13] = ls >= 0 && big > 260 ? smooth(0, 0.28, clockT - large.since[it]) : 0
      const film = detail.item === it && detail.ready >= 0 ? smooth(0, 0.3, detail.ready) : 0
      raw[j + 14] = fs >= 0 && big > 60 ? smooth(0, 0.4, clockT - flip.since[it]) * smooth(34, 16, depth) : 0
      raw[j + 15] = film
      raw[j + 16] = light; raw[j + 17] = alpha; raw[j + 18] = soft; raw[j + 19] = lerp(main ? 0.2 : 0.13, 0.3, o0)
      raw[j + 20] = p.c[0]; raw[j + 21] = p.c[1]; raw[j + 22] = p.c[2]
      raw[j + 23] = Math.floor(clockT * 8 + p.seed * 24) % 24
      order[count].d = hot && up ? -1 : depth
      order[count].n = count
      count++
      spot[q] = x; spot[q + 1] = y; spot[q + 2] = z; spot[q + 3] = turn; spot[q + 4] = w; spot[q + 5] = h; spot[q + 6] = alpha * (stretch > 4 ? 0 : 1)
      const near = alpha * w * h * Math.exp(-depth / 7)
      tr += p.c[0] * near; tg += p.c[1] * near; tb += p.c[2] * near; tw += near
    }
    for (const t of words) {
      const da = t.a - s0
      if (o < 0.02 && (da < -1 || da > 330)) continue
      const e = smooth(0.35, 0.75, o)
      if (e > 0 && (!t.label || (aspect < 0.8 && t !== firstLabel && t !== lastLabel))) continue
      let x = t.x + bend(t.a), y = t.y, h = t.h, z = da
      if (e > 0) {
        h = (whole * 0.038) * (aspect < 0.8 ? 1.7 : 1)
        y = FLOOR + high * 1.22
        z += whole * 0.022
        if (aspect < 0.8 && t === firstLabel) x += high * 0.8
      }
      const depth = (x - cx) * Fx + (y - cy) * Fy + (z - cz) * Fz
      if (depth < 0.2) continue
      let a = t.gate ? smooth(1.8, 6.5, depth) * smooth(62, 30, depth) : t.year ? smooth(1.2, 4, depth) * smooth(75, 18, depth) : smooth(1.1, 2.9, depth) * smooth(70, 22, depth)
      a *= t.dim * (1 - L) * (1 - fast * (t.gate ? 0.3 : 1))
      if (o > 0.02) a = e * 0.86 * (intro && !intro.skip ? smooth(0.2 + 2.2 * (t.a / whole), 1.1 + 2.2 * (t.a / whole), intro.t) : 1) + a * (1 - smooth(0.02, 0.2, o))
      if (a < 0.004) continue
      const wide = paint.textWide[layer.get(t.text)!]
      const j = count * STRIDE
      raw.fill(0, j, j + STRIDE)
      raw[j] = x; raw[j + 1] = y; raw[j + 2] = z; raw[j + 3] = o > 0.02 ? cam.yaw : t.x ? Math.atan2(t.x, 9) * 0.8 : 0
      raw[j + 4] = h * 4 * wide; raw[j + 5] = h
      raw[j + 8] = -1 - layer.get(t.text)!
      raw[j + 16] = 1; raw[j + 17] = a; raw[j + 18] = t.year && o < 0.02 ? Math.max(0, 0.003 * (depth - 8)) : 0; raw[j + 19] = 1
      raw[j + 20] = 1; raw[j + 21] = 0.985; raw[j + 22] = 0.955
      raw[j + 23] = wide
      order[count].d = depth
      order[count].n = count
      count++
    }
    const vis = order.slice(0, count).sort((a, b) => b.d - a.d)
    for (let k = 0; k < count; k++) paint.data.set(raw.subarray(vis[k].n * STRIDE, vis[k].n * STRIDE + STRIDE), k * STRIDE)
    live = count

    const g = Math.min(1, dt * 3), amount = tw > 0.01 ? 0.085 * Math.min(1, tw / 3) : 0
    tint[0] += ((tw ? (tr / tw) * amount : 0) + 0.006 - tint[0]) * g
    tint[1] += ((tw ? (tg / tw) * amount : 0) + 0.0065 - tint[1]) * g
    tint[2] += ((tw ? (tb / tw) * amount : 0) + 0.01 - tint[2]) * g

    choose(clockT)
    mid.want(want, clockT)
    large.want(wantBig, clockT)
    flip.want(wantFlip, clockT)
    paint.draw(cam, count, { time: clockT, tint, sky: lerp(1, 0.25, L), keep: 1 - 0.5 * fast, off: s0, dust: (1 - o0) * (1 - fast) * (1 - L * 0.8), vig: lerp(0.5, 0, L) * (1 - o0), dawn, dawnX, deep: 0.62 / (1 + f * whole * 0.05) })

    if (pointer.on && !drag && landed < 0 && !intro && sp < 40) {
      hover = pick(pointer.x, pointer.y)
      canvas.classList.toggle('point', hover >= 0)
    } else if (landed >= 0 || sp >= 40) {
      hover = -1
      canvas.classList.remove('point')
    }
    words_(sp, o)
  }

  // ---- Words on the glass ----
  const title = document.createElement('div')
  title.className = 'open'
  {
    const y0 = space.years[0].year, y1 = space.years.at(-1)!.year
    const film = placed.filter((p) => items[p.i].k === 's').length, still = placed.length - film
    title.textContent = `${still.toLocaleString('en-US')} pictures${film ? ` and ${film.toLocaleString('en-US')} video clips` : ''}`
    const small = document.createElement('small')
    small.textContent = y0 === y1 ? String(y0) : `${y0} to ${y1}`
    title.append(small)
    document.body.append(title)
  }
  let told = 0
  const inGap = (a: number) => {
    const g = gaps.find((g) => a > g.from && a < g.to)
    return g ? clamp(Math.round(lerp(g.y0, g.y1, (a - g.from) / (g.to - g.from))), g.y0 + 1, g.y1 - 1) : ''
  }
  function done() {
    intro = null
    title.classList.remove('on')
    hud.root.classList.add('on')
    quiet = 0
    told = 0.001
  }
  function words_(sp: number, o: number) {
    const a = s.x + STAND
    hud.place(a)
    const gap = gaps.find((g) => a > g.from && a < g.to)
    if (landed >= 0) {
      const it = items[placed[landed].i]
      hud.say(it.name ?? say(it.d, it.conf), it.name ? say(it.d, it.conf) : it.cap ?? '', it.conf <= 3 ? it.ev[0] ?? '' : '')
    } else if (gap) hud.say(String(inGap(a)), 'No pictures')
    else {
      const k = stopAt(s.x), st = stops[k]
      if (st.main >= 0) {
        const it = items[placed[st.main].i], m = cat.moments[st.moment]
        const words = say(it.d, it.conf)
        const when = it.conf <= 1 ? `${words} (a guess)` : /\d{4} (and|to) /.test(words) ? words : words.replace(/,? \d{4}$/, '')
        hud.say(String(st.year), sp > 160 ? '' : m.title ?? when, sp > 160 || !m.title ? '' : when)
      }
    }
    if (told && traveled < 0.5) {
      told += 1 / 60
      hud.tell(told > 0.8 && told < 14 && !up && landed < 0 ? (phone ? 'Swipe up to move through time' : 'Scroll to move through time') : null)
    } else if (told) {
      told = 0
      hud.tell(null)
    }
    const t = trail.at(-1)
    const back = landed >= 0 ? 'Back' : up || !t ? null : `Back to ${stops[t.u].year || inGap(stops[t.u].a)}`
    hud.mode({ landed: landed >= 0, up: o > 0.3, still: landed >= 0 && quiet > 2.6 && !(detail.video?.paused), back })
    const v = landed >= 0 && detail.item === placed[landed].i ? detail.video : null
    hud.reel(v, v ? items[detail.item] : null, v ? silent.has(items[detail.item].v ?? '') : true)
  }

  // He falls into the best picture near the beginning.
  {
    const end = gaps.length ? gaps.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a)).from : whole * 0.3
    let best = -1
    stops.forEach((st, k) => {
      if (st.main < 0 || st.a > end - whole * 0.04 || st.a < whole * 0.06) return
      const q = (n: number) => items[placed[stops[n].main].i].q + (stops[n].all.length > 3 ? 0.15 : 0) + (items[placed[stops[n].main].i].k === 'p' ? 0.2 : 0) + ((items[placed[stops[n].main].i].tags ?? []).some((t) => /birthday|child|famil|baby|portrait|christmas|easter|smil/i.test(t)) ? 0.3 : 0)
      if (best < 0 || q(k) > q(best)) best = k
    })
    go(Math.max(0, best))
    s.set(s.to)
  }

  let last = 0
  function tick(now: number) {
    requestAnimationFrame(tick)
    const gone = last ? (now - last) / 1000 : 1 / 60
    last = now
    if (document.hidden) return
    const t0 = performance.now()
    frame(clamp(gone, 0.001, 0.05))
    cpu = performance.now() - t0
    // If this Mac can't keep up at full sharpness, give up a little sharpness rather than smoothness.
    // One long hiccup doesn't count: most of two seconds has to be slow.
    slowness += ((gone > 0.021 ? 1 : 0) - slowness) * 0.012
    if (++frames > 240 && slowness > 0.6 && scale > 1.3) {
      slowness = 0
      scale -= 0.25
      frames = 0
      resize()
    }
  }
  paint.tex.microReady.then(() => requestAnimationFrame(tick))

  Object.assign(window, {
    __flight: {
      /** Land on a picture by its place in the catalog. */
      jump(i: number, stay = false) {
        const n = space.where[i]
        if (n < 0) return false
        wake()
        if (intro) { frame(0.001) }
        if (stay) fly(placed[n].stop, true)
        else landOn(n)
        return true
      },
      /** Steady flight, in stops a second. 0 stops. */
      fly(v: number) {
        wake()
        cruise = v
      },
      everything,
      escape,
      get state() {
        return { s: s.x, goal, speed: s.v, stop: stopAt(s.x), stops: stops.length, landed: landed < 0 ? -1 : placed[landed].i, land: land.x, out: out.x, year: hudYear(), count: live, scale, cpu, intro: !!intro, trail: trail.length, detail: detail.ready, slots: slotNow(landed < 0 ? 0 : placed[landed].i), length: whole }
      },
      stops: () => stops.map((x, k) => ({ k, a: x.a, year: x.year, n: x.all.length, main: x.main < 0 ? -1 : placed[x.main].i, moment: x.moment })),
      gaps,
    },
  })
  const hudYear = () => (document.querySelector('.year') as HTMLElement).textContent
}
