// What the years are made of: cloth covers, enamel frames, or nothing but the picture and its number.
import { clamp, lerp } from '../core/spring.ts'
import { LOOK, clothOf } from '../core/look.ts'

export const FACE = LOOK === 'white' ? 'Ysabeau' : 'Goudy'
export const INKED = LOOK === 'club' ? '#eef3ee' : '#152238'
type C = CanvasRenderingContext2D
export interface Body { w: number; h: number; year: number; text: string; /** The picture's window, from the top left. */ hole: [number, number, number, number]; /** 1 on the shelf, 0 opened. */ far: number; rise: number; turned: number; num: number; pad: number; cap: number }

const tile = (n: number, draw: (c: C, d: ImageData) => void) => { const el = document.createElement('canvas'); el.width = el.height = n; const c = el.getContext('2d')!, d = c.createImageData(n, n); draw(c, d); c.putImageData(d, 0, 0); return el }
/** Book cloth, close up: threads over and under, none of them quite even. */
let weave: HTMLCanvasElement | null = null
const cloth = () => (weave ??= tile(180, (_, d) => {
  const n = 180, rnd = (s: number) => { const v = Math.sin(s * 127.1) * 43758.5453; return v - Math.floor(v) }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const over = ((x >> 1) + (y >> 1)) % 2, slubX = rnd((y >> 1) + 7) - 0.5, slubY = rnd((x >> 1) + 411) - 0.5
    const v = (over ? 0.5 : -0.5) * 0.55 + (over ? slubX : slubY) * 0.5 + (rnd(x * 3.7 + y * 91.3) - 0.5) * 0.5
    const o = (y * n + x) * 4, k = v > 0 ? 255 : 0
    d.data[o] = d.data[o + 1] = d.data[o + 2] = k
    d.data[o + 3] = Math.min(255, Math.abs(v) * (v > 0 ? 34 : 52))
  }
}))
const patterns = new WeakMap<C, CanvasPattern>()
const pattern = (c: C) => { let p = patterns.get(c); if (!p) patterns.set(c, (p = c.createPattern(cloth(), 'repeat')!)); return p }

function round(c: C, x: number, y: number, w: number, h: number, r: number) { c.roundRect(x, y, w, h, r) }
/** A soft shadow on the wall behind, and none inside the shape itself. */
function shadow(c: C, b: Body, r: number, color: string, blur: number, dx: number, dy: number, dpr: number) {
  c.save()
  c.beginPath(); c.rect(-200, -200, b.w + 400, b.h + 400); c.rect(0, 0, b.w, b.h); c.clip('evenodd')
  c.shadowColor = color; c.shadowBlur = blur * dpr; c.shadowOffsetX = dx * dpr; c.shadowOffsetY = dy * dpr
  c.fillStyle = '#000'
  c.beginPath(); round(c, 0, 0, b.w, b.h, r); c.fill()
  c.restore()
}
const CAPS = { Goudy: 0.68, Ysabeau: 0.66 } as const
export function year(c: C, text: string, x: number, base: number, cap: number, align: 'left' | 'center', color: string | CanvasGradient, weight = LOOK === 'white' ? 330 : 400) {
  c.font = `${weight} ${cap / CAPS[FACE]}px ${FACE}, serif`
  c.textBaseline = 'alphabetic'
  c.textAlign = align
  c.fillStyle = color
  c.fillText(text, x, base)
}

export function album(c: C, b: Body, dpr: number, loose = false) {
  const { w, h, far, rise } = b, k = clothOf(b.year), r = 2.5, all = c.globalAlpha
  const [hx, hy, hw, hh] = b.hole
  if (!loose) shadow(c, b, r, `rgb(24 40 62 / ${0.34 + rise * 0.06})`, 16 + rise * 14, 3, 7 + rise * 10, dpr)
  // The pages, gilt on the edge, and the back board behind them.
  const deep = 3.5
  c.fillStyle = k.base; c.fillRect(1, -deep - 1.5, w - 2, 3)
  c.fillStyle = 'rgb(0 0 0 / 0.34)'; c.fillRect(1, -deep - 1.5, w - 2, 3)
  const gilt = c.createLinearGradient(0, 0, w, 0), at = clamp(0.25 + rise * 0.5, 0, 1)
  gilt.addColorStop(0, '#b89a5c'); gilt.addColorStop(clamp(at - 0.2, 0.01, 0.98), '#d8c08a'); gilt.addColorStop(at, '#fffbe9'); gilt.addColorStop(clamp(at + 0.2, 0.02, 0.99), '#d3b981'); gilt.addColorStop(1, '#ab8c4e')
  c.fillStyle = gilt; c.fillRect(3, -deep, w - 6, deep)
  c.fillStyle = 'rgb(60 40 0 / 0.16)'; for (const y of [1.2, 2.6]) c.fillRect(3, -deep + y, w - 6, 0.5)
  // A ribbon to keep your place.
  if (!loose || far < 0.5) {
  const rx = w * 0.5 + w * 0.26 * far, rw = clamp(w * 0.05, 6, 11), rl = 15 + rise * 5
  c.fillStyle = k.ribbon
  c.beginPath(); c.moveTo(rx, h - 1); c.lineTo(rx + rw, h - 1); c.lineTo(rx + rw + rise, h + rl); c.lineTo(rx + rw / 2 + rise, h + rl - rw * 0.42); c.lineTo(rx + rise, h + rl); c.closePath(); c.fill()
  const rg = c.createLinearGradient(0, h - 1, 0, h + 7); rg.addColorStop(0, 'rgb(0 0 0 / 0.34)'); rg.addColorStop(1, 'rgb(0 0 0 / 0)')
  c.fillStyle = rg; c.fillRect(rx, h - 1, rw, 8)
  }
  // The cover, with a window pressed into it.
  const cut = () => { c.beginPath(); round(c, 0, 0, w, h, r); if (far > 0.98 && !loose) c.rect(hx, hy, hw, hh) }
  c.save()
  cut(); c.clip('evenodd')
  c.fillStyle = k.base; c.fillRect(0, 0, w, h)
  c.save(); c.scale(1 / dpr, 1 / dpr); c.fillStyle = pattern(c); c.fillRect(0, 0, w * dpr, h * dpr); c.restore()
  const lit = c.createLinearGradient(0, 0, w * 0.6, h)
  lit.addColorStop(0, 'rgb(255 255 255 / 0.15)'); lit.addColorStop(0.45, 'rgb(255 255 255 / 0)'); lit.addColorStop(1, 'rgb(0 0 0 / 0.17)')
  c.fillStyle = lit; c.fillRect(0, 0, w, h)
  // The hinge.
  const g = clamp(w * 0.055, 7, 15), spine = c.createLinearGradient(0, 0, g + 5, 0)
  spine.addColorStop(0, 'rgb(0 0 0 / 0.26)'); spine.addColorStop(0.28, 'rgb(255 255 255 / 0.12)'); spine.addColorStop(0.62, 'rgb(0 0 0 / 0)'); spine.addColorStop(0.74, 'rgb(0 0 0 / 0.3)'); spine.addColorStop(0.9, 'rgb(255 255 255 / 0.14)'); spine.addColorStop(1, 'rgb(255 255 255 / 0)')
  c.fillStyle = spine; c.fillRect(0, 0, g + 5, h)
  if (rise > 0.01) {
    const s = lerp(-0.5, 1.1, rise) * w, sh = c.createLinearGradient(s, 0, s + w * 0.6, h * 0.3)
    sh.addColorStop(0, 'rgb(255 255 255 / 0)'); sh.addColorStop(0.5, `rgb(255 255 255 / ${0.2 * rise})`); sh.addColorStop(1, 'rgb(255 255 255 / 0)')
    c.fillStyle = sh; c.fillRect(0, 0, w, h)
  }
  c.fillStyle = 'rgb(255 255 255 / 0.22)'; c.fillRect(0, 0, w, 0.8)
  c.fillStyle = 'rgb(0 0 0 / 0.22)'; c.fillRect(0, h - 1, w, 1); c.fillRect(w - 1, 0, 1, h)
  c.restore()
  if (far > 0.02) {
    c.globalAlpha = all * far
    // The press left an edge around it, and the picture sits a hair below the cloth.
    c.strokeStyle = 'rgb(0 0 0 / 0.3)'; c.lineWidth = 1; c.strokeRect(hx - 2, hy - 2, hw + 4, hh + 4)
    c.strokeStyle = 'rgb(255 255 255 / 0.2)'; c.strokeRect(hx - 3, hy - 3, hw + 6, hh + 6)
    if (loose) { c.fillStyle = 'rgb(0 0 0 / 0.16)'; c.fillRect(hx, hy, hw, hh) }
    if (far > 0.98) {
      const t = c.createLinearGradient(0, hy, 0, hy + 7); t.addColorStop(0, 'rgb(0 0 0 / 0.42)'); t.addColorStop(1, 'rgb(0 0 0 / 0)')
      c.fillStyle = t; c.fillRect(hx, hy, hw, 7)
      const l = c.createLinearGradient(hx, 0, hx + 5, 0); l.addColorStop(0, 'rgb(0 0 0 / 0.3)'); l.addColorStop(1, 'rgb(0 0 0 / 0)')
      c.fillStyle = l; c.fillRect(hx, hy, 5, hh)
    }
    c.globalAlpha = all
  }
  stamp(c, b, k.foil, !!k.light, hx + hw / 2, hy + hh, g)
}
function stamp(c: C, b: Body, foil: string, light: boolean, mid: number, under: number, g: number) {
  const { h, far } = b, all = c.globalAlpha
  if (b.turned > 0.01) {
    c.save(); c.globalAlpha = all * b.turned
    c.translate(b.w / 2 + g * 0.4, 16); c.rotate(Math.PI / 2)
    year(c, b.text, 0, b.w * 0.2, b.w * 0.42, 'left', foil)
    c.restore()
  }
  if (b.turned > 0.99) return
  c.globalAlpha = all * (1 - b.turned)
  const x = lerp(b.pad + (LOOK === 'club' ? 7 : g * 0.5), mid, far), base = lerp(b.cap + b.pad + b.num, (under + h) / 2 + b.num * 0.42, far)
  c.font = `400 ${b.num / CAPS[FACE]}px ${FACE}, serif`
  const wide = c.measureText(b.text).width, left = lerp(x, x - wide / 2, far)
  if (!light) year(c, b.text, left, base + 0.8, b.num, 'left', 'rgb(0 0 0 / 0.35)')
  const f = c.createLinearGradient(left, base - b.num, left + wide, base), q = clamp(0.35 + b.rise * 0.4, 0, 1)
  f.addColorStop(0, foil); f.addColorStop(q, light ? foil : '#fffdf4'); f.addColorStop(1, foil)
  year(c, b.text, left, base, b.num, 'left', f)
  c.globalAlpha = all
}

/** A picture in a white mat and a thin gilt frame, with a little light on the wall around it. */
export function frame(c: C, b: Body, dpr: number) {
  const { w, h, far, rise } = b, all = c.globalAlpha, [hx, hy, hw, hh] = b.hole, rim = 4.5
  shadow(c, b, 1, 'rgb(0 14 10 / 0.62)', 16 + rise * 12, 2, 8 + rise * 8, dpr)
  const open = far > 0.98
  c.save()
  c.beginPath(); c.rect(0, 0, w, h); if (open) c.rect(hx, hy, hw, hh); c.clip('evenodd')
  // Four mitered lengths, each catching the light its own way.
  const side = (pts: number[], from: string, to: string, x0: number, y0: number, x1: number, y1: number) => { const g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, from); g.addColorStop(0.45, to); g.addColorStop(1, from); c.fillStyle = g; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.fill() }
  side([0, 0, w, 0, w - rim, rim, rim, rim], '#c9a45a', '#fbe9b8', 0, 0, w, 0)
  side([0, 0, rim, rim, rim, h - rim, 0, h], '#b48d44', '#e6cb8a', 0, 0, 0, h)
  side([w, 0, w, h, w - rim, h - rim, w - rim, rim], '#8a6a2c', '#c4a052', 0, 0, 0, h)
  side([0, h, rim, h - rim, w - rim, h - rim, w, h], '#7d5f26', '#b8944a', 0, 0, w, 0)
  c.fillStyle = '#fbfcfb'; c.fillRect(rim, rim, w - rim * 2, h - rim * 2)
  const t = c.createLinearGradient(0, rim, 0, rim + 9); t.addColorStop(0, 'rgb(20 40 34 / 0.24)'); t.addColorStop(1, 'rgb(20 40 34 / 0)')
  c.fillStyle = t; c.fillRect(rim, rim, w - rim * 2, 9)
  c.restore()
  if (far > 0.02) { c.globalAlpha = all * far; c.strokeStyle = 'rgb(20 40 34 / 0.28)'; c.lineWidth = 0.8; c.strokeRect(hx - 2, hy - 2, hw + 4, hh + 4); c.globalAlpha = all }
  stamp(c, b, '#1a3b32', true, hx + hw / 2, hy + hh - 1, 0)
}

export function bare(c: C, b: Body) {
  const all = c.globalAlpha
  if (b.turned > 0.01) { c.save(); c.globalAlpha = all * b.turned; c.translate(b.w * 0.3, 12); c.rotate(Math.PI / 2); year(c, b.text, 0, 0, b.w * 0.5, 'left', INKED); c.restore() }
  c.globalAlpha = all * (1 - b.turned)
  year(c, b.text, lerp(b.pad, 1, b.far), lerp(b.cap + b.pad + b.num, b.hole[1] + b.hole[3] + b.num * 1.5, b.far), b.num, 'left', INKED)
  c.globalAlpha = all
}

let sheet: C | null = null
/** The cover on its way round the spine: `turn` is 0 shut, 1 flat open on the other side. `hinge` is where the spine is. */
export function swing(c: C, front: Body, back: Body, turn: number, hinge: number, top: number, w: number, h: number, dpr: number) {
  const a = turn * Math.PI, cos = Math.cos(a), sin = Math.sin(a), shown = cos >= 0 ? front : back
  sheet ??= document.createElement('canvas').getContext('2d')!
  const m = 24, W = Math.ceil((shown.w + m * 2) * dpr), H = Math.ceil((shown.h + m * 2) * dpr)
  if (sheet.canvas.width < W || sheet.canvas.height < H) { sheet.canvas.width = Math.max(W, sheet.canvas.width); sheet.canvas.height = Math.max(H, sheet.canvas.height) }
  sheet.setTransform(1, 0, 0, 1, 0, 0); sheet.clearRect(0, 0, W, H)
  sheet.setTransform(dpr, 0, 0, dpr, m * dpr, m * dpr)
  LOOK === 'albums' ? album(sheet, shown, dpr, true) : frame(sheet, shown, dpr)
  const all = c.globalAlpha
  // What it throws on the pages as it goes over.
  if (sin > 0.02) {
    const far = hinge + w * Math.max(0.3, cos) + 60 * sin, g = c.createLinearGradient(hinge, 0, far, 0)
    g.addColorStop(0, `rgb(24 40 62 / ${0.2 * sin})`); g.addColorStop(1, 'rgb(24 40 62 / 0)')
    c.fillStyle = g; c.fillRect(hinge, top + 6, far - hinge, h - 6)
  }
  const n = 44, D = 2600, at = (s: number) => { const k = 1 / (1 - (s * w * sin) / D); return [hinge + s * w * cos * k, k] as const }
  for (let i = 0; i < n; i++) {
    const s0 = i / n, s1 = (i + 1) / n, [x0, k0] = at(s0), [x1, k1] = at(s1), k = (k0 + k1) / 2
    // From behind, the far edge of the cover is the left side of what's written inside it.
    const u0 = cos >= 0 ? s0 : 1 - s1, l = Math.min(x0, x1), wide = Math.abs(x1 - x0) + 0.6
    const mid = top + h / 2, tall = (h + (m * 2 * h) / shown.h) * k
    c.drawImage(sheet.canvas, (m + u0 * shown.w) * dpr, 0, (shown.w / n) * dpr, H, l, mid - tall / 2, wide, tall)
  }
  // Edge on, it loses the light.
  c.globalAlpha = all * 0.34 * sin * (cos >= 0 ? 0.6 : 1)
  c.fillStyle = '#0a1424'
  c.beginPath()
  const [ex, ek] = at(1), mid = top + h / 2
  c.moveTo(hinge, top); c.lineTo(ex, mid - (h / 2) * ek); c.lineTo(ex, mid + (h / 2) * ek); c.lineTo(hinge, top + h); c.fill()
  c.globalAlpha = all
}
