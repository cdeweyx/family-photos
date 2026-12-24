// What an album is made of: woven cloth, gilt pages, a window pressed into the cover, and a stamp.
import { clamp, lerp } from '../core/spring.ts'
import { clothOf } from '../core/look.ts'

export const INKED = '#152238'
type C = CanvasRenderingContext2D
export interface Body { w: number; h: number; id: string; text: string; /** The picture's window, from the top left. */ hole: [number, number, number, number]; /** 1 on the shelf, 0 opened. */ far: number; rise: number; turned: number; num: number; pad: number; cap: number }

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
const CAP = 0.68
export function year(c: C, text: string, x: number, base: number, cap: number, align: 'left' | 'center', color: string | CanvasGradient, weight = 400) {
  c.font = `${weight} ${cap / CAP}px Goudy, serif`
  c.textBaseline = 'alphabetic'
  c.textAlign = align
  c.fillStyle = color
  c.fillText(text, x, base)
}

export function album(c: C, b: Body, dpr: number, loose = false) {
  const { w, h, far, rise } = b, k = clothOf(b.id), r = loose ? 0 : 2.5, all = c.globalAlpha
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
  if (!/^\d{4}$/.test(b.text)) { named(c, b, foil, light, mid, under, g); c.globalAlpha = all; return }
  const x = lerp(b.pad + g * 0.5, mid, far), base = lerp(b.cap + b.pad + b.num, (under + h) / 2 + b.num * 0.42, far)
  c.font = `400 ${b.num / CAP}px Goudy, serif`
  const wide = c.measureText(b.text).width, left = lerp(x, x - wide / 2, far)
  if (!light) year(c, b.text, left, base + 0.8, b.num, 'left', 'rgb(0 0 0 / 0.35)')
  const f = c.createLinearGradient(left, base - b.num, left + wide, base), q = clamp(0.35 + b.rise * 0.4, 0, 1)
  f.addColorStop(0, foil); f.addColorStop(q, light ? foil : '#fffdf4'); f.addColorStop(1, foil)
  year(c, b.text, left, base, b.num, 'left', f)
  c.globalAlpha = all
}

/** A name takes as many lines as it needs, as large as it can be. */
/** How big a name can be on its cover, and where its lines break. */
export function fitName(c: C, text: string, room: number, start: number, most: number, high = 200) {
  const words = text.split(' ')
  let size = start, lines: string[] = []
  for (; size > 6; size *= 0.94) {
    c.font = `400 ${size}px Goudy, serif`
    lines = ['']
    for (const w of words) { const l = lines.length - 1, t = lines[l] ? `${lines[l]} ${w}` : w; if (c.measureText(t).width > room && lines[l]) lines.push(w); else lines[l] = t }
    if (lines.length <= most && lines.every((l) => c.measureText(l).width <= room) && lines.length * size * 1.02 <= high) break
  }
  return { size, lines }
}
const hinge = (w: number) => clamp(w * 0.055, 7, 15)
/** Where the name on an open cover ends, from the top of the cover. */
export function nameEnds(c: C, f: { w: number; pad: number; num: number; cap: number }, text: string) {
  const { size, lines } = fitName(c, text, f.w - f.pad * 2 - hinge(f.w), Math.min(f.num * 0.92, 60), 3)
  return f.cap + f.pad + size * 0.8 + (lines.length - 1) * size * 1.02 + size * 0.3
}
function named(c: C, b: Body, foil: string, light: boolean, mid: number, under: number, g: number) {
  const { far, h } = b, shut = far > 0.5
  const { size, lines } = fitName(c, b.text, shut ? b.w * 0.8 : b.w - b.pad * 2 - g, shut ? (h - under) * 0.5 : Math.min(b.num * 0.92, 60), shut && b.text.length < 24 ? 2 : 3, shut ? (h - under) * 0.8 : 200)
  // On a shut cover a full name is always first over last, so a shelf of people matches.
  if (shut && lines.length === 1 && b.text.length > 9) { const w = b.text.split(' '); if (w.length === 2) lines.splice(0, 1, ...w) }
  const step = size * 1.02, first = far > 0.5 ? (under + h) / 2 - ((lines.length - 1) * step) / 2 + size * 0.36 : b.cap + b.pad + size * 0.8
  c.textBaseline = 'alphabetic'
  c.textAlign = far > 0.5 ? 'center' : 'left'
  lines.forEach((l, k) => {
    const x = far > 0.5 ? mid : b.pad + g * 0.5, y = first + k * step
    if (!light) { c.fillStyle = 'rgb(0 0 0 / 0.35)'; c.fillText(l, x, y + 0.8) }
    c.fillStyle = foil; c.fillText(l, x, y)
  })
}
