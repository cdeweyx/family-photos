// What's in the box: a list of everything that happened that year, written on the open box itself.
import { useRef } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { clothOf } from '../core/look.ts'
import { smooth } from '../core/spring.ts'
import type { Face } from './shelf.ts'
import { nameEnds } from './material.ts'
import type { Frame, Space } from './space.ts'
import { live } from './store.ts'
import { bandsOf, listed, scale } from './layout.ts'

export interface ContentsHandle { draw(f: Frame, faces: Face[]): void; layout(): void }

/** Written once for each arrangement, then moved with its box by hand. Only the ones on screen exist. */
export function Contents({ cat, handle }: { cat: Catalog; handle: { current: ContentsHandle | null } }) {
  const root = useRef<HTMLElement>(null)
  const made = useRef(new Map<number, HTMLElement>())
  if (!handle.current) handle.current = {
    layout() { for (const el of made.current.values()) el.remove(); made.current.clear() },
    draw(f, faces) {
      const s = live.space!, on = smooth(0.72, 0.98, f.z) * (1 - smooth(2.9, 3.3, f.z))
      const show = new Set<number>()
      if (on > 0.02 && s.W >= 700) faces.forEach((m, k) => { if (m.x < s.W + 10 && m.x + m.w > -10) show.add(k) })
      for (const [k, el] of made.current) if (!show.has(k)) { el.remove(); made.current.delete(k) }
      for (const k of show) {
        const m = faces[k]
        let el = made.current.get(k)
        if (!el) { el = write(s, k); root.current!.append(el); made.current.set(k, el) }
        el.style.transform = `translate3d(${m.x.toFixed(1)}px,${m.top.toFixed(1)}px,0)`
        el.style.width = `${m.w.toFixed(1)}px`
        el.style.height = `${(m.y + m.h - m.top).toFixed(1)}px`
        el.style.opacity = on.toFixed(3)
        el.style.pointerEvents = on > 0.9 ? 'auto' : 'none'
        el.style.setProperty('--cap', `${m.cap.toFixed(1)}px`)
        el.style.setProperty('--head', `${(m.y - m.top + m.pad * 1.7 + m.num * 1.5).toFixed(1)}px`)
        el.style.setProperty('--pad', `${m.pad.toFixed(1)}px`)
      }
    },
  }
  void cat
  return <nav class="contents" ref={root} aria-label="What's in each year" />
}

const pen = document.createElement('canvas').getContext('2d')!
const measure = (text: string, size: number) => { pen.font = `400 ${size * 1.09}px Goudy, sans-serif`; return pen.measureText(text).width }

function write(s: Space, k: number): HTMLElement {
  const b = bandsOf(s.groups)[k], cloth = clothOf(b.band)
  const el = document.createElement('div')
  el.className = 'inside-lid'
  el.style.color = cloth.foil
  const n = b.items.length, face = s.layouts[1].boxes![k], word = b.band.split('|').pop()!, year = /^\d{4}$/.test(word)
  // A long name takes more lines, and the list starts under it.
  const ends = year ? 0 : nameEnds(pen, { ...face, cap: face.cap }, word), tall = Math.min(1.3, scale({ w: s.W, h: s.stageH, pad: 0 })), row = 23 * tall, over1 = year ? 0 : ends + 20 - (face.y - face.lid + face.pad * 1.7 + face.num * 1.5)
  if (over1) el.style.setProperty('--more', `${over1.toFixed(1)}px`)
  const good = b.groups.filter((g) => g.items.some((i) => s.items[i].star !== -1 && !s.items[i].dmg))
  const lid = document.createElement('p')
  lid.className = 'lid'
  const films = b.items.filter((i) => s.items[i].k === 's').length, some1 = (k: number, a: string, z: string) => (k ? `${k.toLocaleString()} ${k === 1 ? a : z}` : '')
  lid.textContent = [some1(n - films, 'picture', 'pictures'), some1(films, 'home movie', 'home movies')].filter(Boolean).join(', ')
  const list = document.createElement('ul')
  const most = listed({ w: s.W, h: s.stageH, pad: 0 }), rows = Math.max(4, most - Math.ceil(over1 / row)), two = b.groups.length > most
  // Two columns have a taller number above them.
  const room = two ? (rows - 3) * 2 : rows, wide = (face.w - face.pad * 2 - (two ? 12 : 0)) / (two ? 2 : 1) - (two ? 14 : 12), size = (17 * Math.max(1, tall)) / 1.09
  // A long title takes two lines. None of them are cut short to fit more in.
  const lines = (g: typeof good[0]) => (measure(g.label || g.sub || '', size) > wide * 0.97 ? 2 : 1), all = good.reduce((n, g) => n + lines(g), 0)
  // When everything can't fit, the fullest moments are listed.
  let left = room - (two ? 3 : 1)
  const biggest = new Set([...good].sort((x, y) => y.items.length - x.items.length).filter((g) => (left -= lines(g)) >= 0))
  const some = all <= room - (two ? 2 : 0) ? good : good.filter((g) => biggest.has(g))
  list.className = (two ? 'two' : '') + (all <= room * 0.8 ? ' airy' : '')
  list.style.setProperty('--line', `${(size * 1.09).toFixed(1)}px`)
  const down = two ? Math.ceil(all / 2) + 1 : all, give = some.length < good.length ? 1 : Math.min(1.34, Math.max(1, ((two ? rows - 3 : rows) * 0.9) / down))
  list.style.setProperty('--row', `${(row * give).toFixed(2)}px`)
  for (const g of some) {
    const li = document.createElement('li'), a = document.createElement('button')
    a.textContent = g.label || g.sub || ''
    if (measure(a.textContent, size) > wide * 1.9) a.title = a.textContent
    a.onclick = () => { s.onInput(); s.go(g.hero, 2) }
    li.append(a)
    list.append(li)
  }
  if (some.length < good.length) {
    const li = document.createElement('li')
    li.textContent = `and ${good.length - some.length} more`
    li.className = 'rest'
    list.append(li)
  }
  el.append(lid, list)
  return el
}
