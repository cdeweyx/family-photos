// Every print, every frame, while the books are shut: in the column over its book, up in the air with all the others, or on its way down to a page.
// A print never appears or goes away here. It only moves.
import { clamp, lerp, smooth } from '../core/spring.ts'
import { EYE, ILLUSTRATED, adrift, inTheAir, rnd, turnOf, type Pose } from './air.ts'
import { RAISE, lift as forward, tilt } from './books.ts'
import { worth } from './layout.ts'
import type { Space } from './space.ts'

/** Numbers kept for each print: depth, three tilts, haze, blur. */
export const EXTRA = 6
const TRIP = 0.95
/** How many slip out of the family's album when it's pressed, and how long each takes to get home. */
export const HAND = 7
const HOME = 1.05
const trip = (t: number) => { const p = clamp(t / TRIP, 0, 1); return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2 }
export class Flock {
  extra: Float32Array
  /** Where each print is on the screen once the room's depth is counted: center and size. */
  seen: Float32Array
  /** How far the hand has opened the pictures around it, and what the air it moved did to each. */
  private open: Float32Array
  private push: Float32Array
  private rank: Float32Array
  /** Front to back, for this frame. */
  list: Int32Array
  n = 0
  /** Time as the pictures feel it: it slows to nothing when nobody has moved for a while. */
  t = 40
  calm = 1
  private still = 0
  private hand = { x: 0, y: 0, vx: 0, vy: 0, on: 0 }
  private depth: Float32Array
  /** Seconds since each one was told to move somewhere else, and where it was last. */
  private since: Float32Array
  private last: Float32Array
  /** While someone's typing: a seat for each picture that matches, from 1. They gather in the middle, large enough to look at, and the rest go quiet. */
  private seat: Int32Array | null = null
  private seats = 0
  private glow: Float32Array
  /** How far each has gone to its seat, and where that is on the screen: when the seats change, nobody jumps. */
  private gone: Float32Array
  private spot: Float32Array
  private side = 0
  /** Which pictures match, or null when nobody's asking. */
  light(lit: Uint8Array | null, order?: number[]) {
    this.seats = 0
    this.seat = lit && Int32Array.from(lit, (v) => (v ? ++this.seats : 0))
    if (lit && order) { let n = 0; for (const i of order) if (lit[i]) this.seat![i] = ++n }
    this.stir()
  }
  /** Someone's looking for something, and this isn't it. */
  quiet(i: number) { return !!this.seat && !this.seat[i] }
  /** Room the pictures leave for words: middle and half its size on the screen. They step around it, so nothing is ever written over a face. */
  hole: [number, number, number, number] | null = null
  private room: [number, number, number, number] = [0, 0, 0, 0]
  private leave = 0
  /** The wheel, turned by hand. */
  spin = 0
  spinV = 0
  constructor(n: number) {
    this.extra = new Float32Array(n * EXTRA)
    this.seen = new Float32Array(n * 4)
    this.open = new Float32Array(n)
    this.push = new Float32Array(n * 4)
    this.rank = Float32Array.from({ length: n }, (_, i) => (i + 0.5) / n)
    this.list = new Int32Array(n)
    this.depth = new Float32Array(n)
    this.since = new Float32Array(n).fill(9)
    this.glow = new Float32Array(n)
    this.gone = new Float32Array(n)
    this.spot = new Float32Array(n * 2)
    this.last = new Float32Array(n * 8)
  }
  /** The books just changed: everyone finds their own way from where they are to where they belong now. */
  shuffle() { for (let i = 0; i < this.since.length; i++) this.since[i] = -0.32 * rnd(i, 22) }
  /** How much a print is under the hand. */
  near(i: number) { return smooth(0.35, 0.8, this.open[i]) }
  /** Someone did something. */
  stir() { this.still = 0 }

  // ---- out of the album with the family's name on it ----

  /** Prints on their way out of it: how long ago each left, its place in the fan, when it lets go, and where it came from. */
  private flights = new Map<number, { t: number; from: [number, number]; at: [number, number, number]; size: number; go: number; top: number }>()
  /** Who goes next. They're chosen before they're needed, so they're sharp by the time they're seen. */
  handful: number[] = []
  /** A few good ones that nobody can see right now: off the side, or right behind a larger one. So none of them is seen to go. */
  gather(s: Space, n: number) {
    const { seen } = this, W = s.W, H = s.H, best: number[][] = [], alone: number[] = [], big: number[][] = s.books.map(() => [])
    if (s.home) for (let i = 0; i < s.n; i++) if (s.shown[i] && s.groupOf[i] >= 0 && s.layouts[0].lead![i]) big[s.bandOfItem[i]]?.push(i)
    const under = (i: number) => big[s.bandOfItem[i]]?.some((j) => j !== i && Math.abs(seen[i * 4] - seen[j * 4]) + seen[i * 4 + 2] / 2 < seen[j * 4 + 2] / 2 && Math.abs(seen[i * 4 + 1] - seen[j * 4 + 1]) + seen[i * 4 + 3] / 2 < seen[j * 4 + 3] / 2 && this.extra[i * EXTRA] < this.extra[j * EXTRA])
    for (let i = 0; i < s.n; i++) {
      const it = s.items[i], k = i * 4
      if (!s.shown[i] || s.groupOf[i] < 0 || s.front[i] || it.k !== 'p' || it.dmg || (it.star ?? 0) < 0 || this.flights.has(i)) continue
      const outside = seen[k] + seen[k + 2] < 0 || seen[k] - seen[k + 2] > W || seen[k + 1] - seen[k + 3] > H
      // On a phone almost every illustrated print is a lead. Borrow the ones offscreen.
      if (s.layouts[0].lead![i] && !(ILLUSTRATED && W < 700 && outside)) continue
      const off = !s.home || outside
      // Bright ones, with someone in them.
      const c = parseInt(it.c?.slice(1) ?? '', 16) || 0x808080, bright = (0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255)) / 255
      const like = Math.random() * 0.8 + worth(it) * 0.5 + (it.face ?? 0) * 0.7 - (bright < 0.3 ? 1.2 : 0)
      if (off || under(i)) best.push([i, like + (off ? 0 : 0.6)]); else alone.push(i)
    }
    best.sort((a, b) => b[1] - a[1])
    const books = new Set<number>(), out: number[] = []
    for (const [i] of best) { if (out.length >= n) break; const b = s.bandOfItem[i]; if (books.has(b) && best.length > n * 4) continue; books.add(b); out.push(i) }
    // Everyone's in plain sight. Then it's the smallest, from the back.
    if (out.length < n) out.push(...alone.sort((a, b) => this.extra[a * EXTRA] - this.extra[b * EXTRA]).slice(0, n - out.length))
    this.handful = out
  }
  /** Deals them out from under the cover into a fan, like a hand of cards. They hang there long enough to be seen, and then each one drifts home. `box` is the album on the screen. */
  toss(s: Space, box: { x: number; y: number; w: number; h: number }) {
    // The books may have changed since they were chosen.
    if (!this.handful.length || !this.handful.every((i) => s.shown[i])) this.gather(s, HAND)
    // Pressed again already: the ones still hanging there make room.
    for (const f of this.flights.values()) f.go = Math.min(f.go, Math.max(0.2, f.t))
    const { W } = s, small = W < 700, n = this.handful.length, mid = (n - 1) / 2
    const size = small ? 62 : clamp(W * 0.066, 74, 128), start = box.x + box.w + size * 0.95, step = small ? (W - size - 40) / Math.max(1, n - 1) : Math.min(size * 0.95, (W - start - size) / Math.max(1, n - 1))
    this.handful.forEach((i, k) => {
      // The first one out goes farthest.
      const seat = n - 1 - k, off = (seat - mid) / Math.max(1, mid)
      const x = small ? 20 + size / 2 + seat * step : start + seat * step, y = (small ? box.y + box.h + size * 0.78 : box.y + box.h * 0.5 + size * 0.2) + off * off * size * 0.2
      this.flights.set(i, { t: -k * 0.042, from: [box.x + box.w * (small ? 0.6 : 0.8), box.y + box.h * 0.5], at: [x, y, off * 0.15 + (rnd(i, 42) - 0.5) * 0.05], size, go: 0.98 + seat * 0.012 + k * 0.004, top: k })
    })
    this.handful = []
    this.stir()
  }
  /** Works out everyone's place and writes it into `cur` and `alpha`, on top of what the page layouts say. */
  step(s: Space, dt: number) {
    const { W, H, cur, alpha, items, eye } = s, u = clamp(s.z.x, 0, 1), loose = 1 - smooth(0.12, 0.96, u)
    const pose = s.layouts[0].pose!, lead = s.layouts[0].lead!, boxes = s.books, air = s.air.x, page = s.layouts[1].alpha
    this.still += dt
    const want = s.reduced ? 0 : this.still < 45 ? 1 : 0
    this.calm += (want - this.calm) * (1 - Math.exp(-dt * (want ? 5 : 0.7)))
    if (this.calm < 0.004) this.calm = 0
    const t = (this.t += dt * this.calm), calm = s.reduced ? 0 : 1
    // The hand, and how fast it's going.
    const p = s.pointer, h = this.hand, on = p.inside && !p.down && !s.pinching && u < 0.6 ? 1 : 0
    if (on && h.on > 0.02) { h.vx = lerp(h.vx, clamp((p.x - h.x) / dt, -2600, 2600), 0.35); h.vy = lerp(h.vy, clamp((p.y - h.y) / dt, -2600, 2600), 0.35) } else h.vx = h.vy = 0
    if (on) { h.x = p.x; h.y = p.y }
    h.on += (on - h.on) * (1 - Math.exp(-dt * 7))
    const reach = W < 700 ? 90 : 150, ex = W / 2 + eye[0], ey = H / 2 + eye[1]
    const o: Pose = [0, 0, 0, 0, 0, 0, 0], ease = 1 - Math.exp(-dt * 9)
    this.spin += this.spinV * dt
    this.spinV *= Math.exp(-dt * 1.5)
    const K = this.last
    const up0 = air > 0.0005, theta = t * 0.11
    const R = this.room, give = 1 - Math.exp(-dt * 6)
    if (this.hole) for (let j = 0; j < 4; j++) R[j] = this.leave < 0.02 ? this.hole[j] : R[j] + (this.hole[j] - R[j]) * give
    this.leave += ((this.hole ? 1 : 0) - this.leave) * (s.reduced ? 1 : give)
    const leave = this.leave * loose
    // The room for the ones that match: a ring around whatever's written in the middle. With too many to fit, they stay in the wheel and light up there.
    const many = this.seats, ox = W * (W < 700 ? 0.46 : 0.4), oy = s.R * (W < 700 ? 0.3 : 0.34), ix = Math.min(ox * 0.7, R[2] + 24), iy = Math.min(oy * 0.7, R[3] + 18)
    const side = clamp(Math.sqrt((Math.PI * (ox * oy - ix * iy)) / Math.max(1, many)) * 0.74, 22, s.R * 0.2), fits = 1 - smooth(220, 420, many), hollow = (ix / ox + iy / oy) / 2
    if (many) this.side = this.side ? lerp(this.side, side, give) : side
    if (!up0) { this.glow.fill(0); this.gone.fill(0); this.side = 0 }
    this.n = 0
    for (let i = 0; i < s.n; i++) {
      if (!s.shown[i]) continue
      const k = i * 4, e = i * EXTRA, m = i * 8, home = s.groupOf[i] >= 0, g = Math.sqrt(clamp(items[i].w / items[i].h, 0.5, 2.4))
      let x: number, y: number, w: number, hh: number, d: number, rx: number, ry: number, rz: number, haze = 0, soft = 0
      if (home) {
        const b = boxes[s.bandOfItem[i]]
        x = cur[k]; y = cur[k + 1]; w = cur[k + 2]; hh = cur[k + 3]
        d = pose[k] * loose; rx = pose[k + 1] * loose; ry = pose[k + 2] * loose; rz = pose[k + 3] * loose
        if (s.front[i]) {
          // In the window of its cover: it moves as the book does, until the book opens and it comes out first.
          if (b) {
            const inn = 1 - smooth(0.02, 0.22, u), a = tilt(b.rise), cx = b.x + b.w / 2, X = x - cx, Z = pose[k] + 0.4, ca = Math.cos(a), sa = Math.sin(a)
            x = lerp(x, cx + X * ca + Z * sa, inn)
            d = lerp(d, forward(b.rise) * (1 - u) + Z * ca - X * sa, inn)
            ry = a * inn
            y -= RAISE * b.rise * inn
          }
        } else if (b) {
          const cx = b.x + b.w / 2
          if (!lead[i]) {
            // The column turns, slowly, each a little differently.
            const q = theta * (0.7 + 0.6 * rnd(s.bandOfItem[i], 3)) , c = Math.cos(q), n = Math.sin(q), X = x - cx, Z = pose[k] / 1.5
            x = lerp(x, cx + X * c - Z * n, loose)
            d = lerp(d, (X * n + Z * c) * 1.5, loose)
            haze = clamp(-d / 420, 0, 0.45) * loose
          }
          const f = (2 + w * 0.05) * loose * calm
          // The column bends like smoke, more the higher it goes.
          const high = (b.top - y) / 260
          if (high > 0) x += (Math.sin(high * 2.1 - t * 0.34 + s.bandOfItem[i] * 1.9) * 9 * Math.min(1, high)) * loose * calm
          x += Math.sin(t * 0.52 + i * 1.3) * f
          y += Math.sin(t * 0.61 + i * 2.7) * f - b.rise * 7 * loose
          d += b.rise * 34 * loose
          rx += Math.sin(t * 0.4 + i) * 0.09 * loose * calm
          rz += Math.sin(t * 0.47 + i * 0.7) * 0.05 * loose * calm
        }
      } else {
        adrift(o, i, W, H)
        x = W / 2 + o[0]; y = s.R * 0.5 + o[1]; w = o[3] * g; hh = o[3] / g; d = o[2]; rx = o[4]; ry = o[5]; rz = o[6]
        haze = 0.5; soft = 0.3
        alpha[i] = 1 - smooth(0.15, 0.7, u)
      }
      // The books changed under it: from the place it had to the place it has, up and over.
      if (this.since[i] < TRIP) {
        const was = trip(this.since[i]), at = s.reduced ? 1 : trip(this.since[i] += dt), left = (1 - at) / Math.max(1e-5, 1 - was)
        x = lerp(x, K[m], left); y = lerp(y, K[m + 1], left); w = lerp(w, K[m + 2], left); hh = lerp(hh, K[m + 3], left)
        d = lerp(d, K[m + 4], left); rx = lerp(rx, K[m + 5], left); ry = lerp(ry, K[m + 6], left); rz = lerp(rz, K[m + 7], left)
        haze = lerp(haze, this.extra[e + 4], left)
        if (s.reduced) this.since[i] = TRIP
      }
      K[m] = x; K[m + 1] = y; K[m + 2] = w; K[m + 3] = hh; K[m + 4] = d; K[m + 5] = rx; K[m + 6] = ry; K[m + 7] = rz
      // Up in the air, or on the way there or back.
      const up = up0 ? turnOf(air, i, this.rank[i], !!s.front[i]) * loose : 0
      if (up > 0) {
        inTheAir(o, i, this.rank[i], t, W, H, this.spin)
        const arc = Math.sin(Math.PI * up), way = rnd(i, 12) - 0.5
        const ax = W / 2 + o[0], ay = s.R * 0.49 + o[1]
        x = lerp(x, ax, up) + arc * way * W * 0.16
        y = lerp(y, ay, up) - arc * H * (0.05 + 0.07 * rnd(i, 13))
        w = lerp(w, o[3] * g, up); hh = lerp(hh, o[3] / g, up)
        d = lerp(d, o[2], up) + arc * (90 + 260 * rnd(i, 14))
        rx = lerp(rx, o[4], up) + arc * way * 1.5; ry = lerp(ry, o[5], up) + arc * (rnd(i, 15) - 0.5) * 2.2; rz = lerp(rz, o[6], up) + arc * (rnd(i, 16) - 0.5) * 0.9
        haze = lerp(haze, clamp((-d - 120) / 760, 0, 0.62), up)
        alpha[i] = Math.max(alpha[i], up)
        // 1 comes forward, -1 goes quiet.
        const seat = this.seat ? this.seat[i] : 0, want = this.seat ? (seat ? 1 : -1) : 0, gl = (this.glow[i] += (want - this.glow[i]) * (1 - Math.exp(-dt * (4 + 4 * rnd(i, 24)))))
        const go = (this.gone[i] += ((seat ? fits : 0) - this.gone[i]) * give), S = this.spot
        if (seat && fits > 0) {
          const far = Math.sqrt(hollow * hollow + (1 - hollow * hollow) * ((seat - 0.5) / many)), out = (far - hollow) / (1 - hollow), a = seat * 2.399963 + t * 0.03, X = W / 2 + Math.cos(a) * lerp(ix, ox, out), Y = s.R * 0.44 + Math.sin(a) * lerp(iy, oy, out), e = go < 0.1 ? 1 : give
          S[i * 2] += (X - S[i * 2]) * e; S[i * 2 + 1] += (Y - S[i * 2 + 1]) * e
        }
        if (gl > 0) { d += gl * up * (150 + 200 * rnd(i, 25)); w *= 1 + 0.34 * gl * up; hh *= 1 + 0.34 * gl * up; haze *= 1 - gl; ry *= 1 - 0.7 * gl }
        if (go * up > 0.002) {
          const by = go * up, z = this.side
          x = lerp(x, S[i * 2], by); y = lerp(y, S[i * 2 + 1], by)
          w = lerp(w, z * g, by); hh = lerp(hh, z / g, by); d = lerp(d, 40 * rnd(i, 25), by); rx *= 1 - by; ry *= 1 - by; rz = lerp(rz, (rnd(i, 26) - 0.5) * 0.16, by)
        }
        if (gl < 0) { d = lerp(d, Math.min(d - 260, -120), -gl * up); haze = lerp(haze, 0.9, -gl * up) }
      }
      // On the way down to the page they come past you a little.
      if (home && u > 0 && u < 1 && calm) { const by = Math.sin(Math.PI * u) * (1 - up); d += by * (s.front[i] ? 150 : 30 + 210 * rnd(i, 17)); rz += by * (rnd(i, 18) - 0.5) * 0.5; ry += by * (rnd(i, 19) - 0.5) * 0.8 }
      // On the way to its seat or from it, one goes straight across.
      if (leave > 0.004 && (!s.front[i] || up > 0.3)) {
        const z = Math.max(0.05, 1 - d / EYE), X = ex + (x - ex) / z - R[0], Y = ey + (y - ey) / z - R[1], a = Math.abs(X) / (R[2] + w / z / 2), b = Math.abs(Y) / (R[3] + hh / z / 2), far = Math.cbrt(a * a * a + b * b * b)
        if (far < 1.25) { const k = lerp(1, (1 + 0.2 * far) / Math.max(0.05, far), leave * (home || up > 0.3 ? 1 - Math.sin(Math.PI * this.gone[i]) : 0)); x = ex + (X * k + R[0] - ex) * z; y = ey + (Y * k + R[1] - ey) * z
          // One that's headed for the very middle can't step around it, and would dart across the words. It fades out on one side and back in on the other. Only a phone on its side is so small that it matters.
          if (up > 0.3 && s.lying) alpha[i] *= lerp(1, smooth(0.06, 0.2, far), leave * (1 - Math.sin(Math.PI * this.gone[i]))) }
      }
      // What the hand does: they open out around it, face you, and are carried a little by the air it moves.
      let q = Math.max(0.05, 1 - d / EYE), X = ex + (x - ex) / q, Y = ey + (y - ey) / q
      const P = this.push, near = h.on > 0.01 ? Math.exp(-(((X - h.x) ** 2 + (Y - h.y) ** 2) / (reach * reach))) * h.on : 0
      this.open[i] += ((this.quiet(i) ? 0 : near * loose) - this.open[i]) * ease
      const bloom = this.open[i]
      if (calm && (near > 0.02 || Math.abs(P[k]) + Math.abs(P[k + 1]) + Math.abs(P[k + 2]) + Math.abs(P[k + 3]) > 0.05)) {
        const light = (0.5 + rnd(i, 20)) * near
        P[k + 2] += (h.vx * light * 1.5 - P[k] * 34 - P[k + 2] * 6.5) * dt
        P[k + 3] += (h.vy * light * 1.5 - P[k + 1] * 34 - P[k + 3] * 6.5) * dt
        P[k] += P[k + 2] * dt; P[k + 1] += P[k + 3] * dt
        if (!s.front[i]) { x += P[k]; y += P[k + 1]; rz += clamp(P[k + 2] * 0.0012, -0.5, 0.5); ry += clamp(P[k + 2] * 0.0016, -0.7, 0.7) }
      }
      if (bloom > 0.004 && !s.front[i]) {
        const dx = X - h.x, dy = Y - h.y, far = Math.hypot(dx, dy) + 1, out = bloom * smooth(14, 80, far) * (W < 700 ? 18 : 34)
        x += (dx / far) * out; y += (dy / far) * out
        d += bloom * (lead[i] ? 60 : 130)
        rx *= 1 - bloom * 0.8; ry *= 1 - bloom * 0.8; rz *= 1 - bloom * 0.7
        haze *= 1 - bloom
      }
      const out = this.flights.get(i)
      if (out) {
        const p = (out.t += dt), l = (p - out.go) / HOME
        if (l >= 1 || s.reduced) this.flights.delete(i)
        else {
          // Out quickly and to a soft stop. Then it lets go, and comes down as paper does, side to side.
          const deal = 1 - Math.pow(1 - clamp(p / 0.46, 0, 1), 3), home = l > 0 ? l * l * (3 - 2 * l) : 0, sway = l > 0 ? Math.sin(l * 7.5 + rnd(i, 43) * 1.2) * Math.sin(Math.PI * l) : 0, [ax, ay, turn] = out.at
          q = Math.max(0.05, 1 - d / EYE)
          const sx = lerp(lerp(out.from[0], ax, deal), ex + (x - ex) / q, home) + sway * 34, sy = lerp(lerp(out.from[1], ay, deal), ey + (y - ey) / q, home) + Math.abs(sway) * 12
          const wide = lerp(lerp(34, out.size, deal), Math.sqrt(w * hh) / q, home)
          d = lerp(380 + out.top, d, smooth(0.5, 1, home)); rx = lerp(sway * 0.5, rx, home); ry = lerp((1 - deal) * 0.9 + sway * 0.9, ry, home); rz = lerp(turn * deal + sway * 0.25, rz, home); haze *= home
          q = Math.max(0.05, 1 - d / EYE)
          x = ex + (sx - ex) * q; y = ey + (sy - ey) * q; w = wide * g * q; hh = (wide / g) * q
          alpha[i] = Math.max(alpha[i], 1 - u)
        }
      }
      q = Math.max(0.05, 1 - d / EYE); X = ex + (x - ex) / q; Y = ey + (y - ey) / q
      cur[k] = x; cur[k + 1] = y; cur[k + 2] = w; cur[k + 3] = hh
      this.extra[e] = d; this.extra[e + 1] = rx; this.extra[e + 2] = ry; this.extra[e + 3] = rz
      this.extra[e + 4] = haze; this.extra[e + 5] = out ? 0 : Math.max(soft * (1 - up), clamp((d - 420) / 460, 0, 1))
      const S = this.seen
      S[k] = X; S[k + 1] = Y; S[k + 2] = w / q; S[k + 3] = hh / q
      // Ones that will lie under another picture on the page go in under it.
      this.depth[i] = u > 0 && home && page[i] < 0.5 ? d - 700 * smooth(0.25, 0.6, u) : d
      this.list[this.n++] = i
    }
    const { depth } = this
    this.list.subarray(0, this.n).sort((a, b) => depth[a] - depth[b])
  }
}
