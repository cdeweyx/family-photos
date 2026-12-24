// What's in the box: a list of everything that happened that year, written on the open box itself.
import { useRef } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { LOOK, clothOf } from '../core/look.ts'
import { smooth } from '../core/spring.ts'
import type { Face } from './shelf.ts'
import type { Frame, Space } from './space.ts'
import { live } from './store.ts'
import { bandsOf, listed } from './layout.ts'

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
  const b = bandsOf(s.groups)[k], cloth = clothOf(Number(b.band.split('|').pop()) || 0)
  const el = document.createElement('div')
  el.className = 'inside-lid'
  el.style.color = LOOK === 'white' ? '#152238' : LOOK === 'club' ? '#1a3b32' : cloth.foil
  const n = b.items.length
  const good = b.groups.filter((g) => g.items.some((i) => s.items[i].star !== -1 && !s.items[i].dmg))
  const lid = document.createElement('p')
  lid.className = 'lid'
  const films = b.items.filter((i) => s.items[i].k === 's').length, some1 = (k: number, a: string, z: string) => (k ? `${k.toLocaleString()} ${k === 1 ? a : z}` : '')
  lid.textContent = [some1(n - films, 'picture', 'pictures'), some1(films, 'home movie', 'home movies')].filter(Boolean).join(', ')
  const list = document.createElement('ul')
  const rows = listed({ w: s.W, h: s.stageH, pad: 0 }), two = b.groups.length > rows
  // Two columns have a taller number above them.
  const room = two ? (rows - 3) * 2 : rows
  // When everything can't fit, the fullest moments are listed.
  const biggest = new Set([...good].sort((x, y) => y.items.length - x.items.length).slice(0, room - 1))
  const some = good.length <= room ? good : good.filter((g) => biggest.has(g))
  list.className = (two ? 'two' : '') + (some.length <= room * 0.8 ? ' airy' : '')
  const face = s.layouts[1].boxes![k], airy = some.length <= room * 0.8 && s.H >= 700 && s.W < 1800
  el.dataset.size = airy ? '18' : '16.5'
  const room1 = (face.w - face.pad * 2 - (two ? 12 : 0)) / (two ? 2 : 1) - (two ? 14 : 12)
  for (const g of some) {
    const li = document.createElement('li'), a = document.createElement('button')
    a.textContent = g.label || g.sub || ''
    // A long name gets a little smaller before it gets cut.
    const size = el.dataset.size ? Number(el.dataset.size) : 16.5
    const over = measure(a.textContent, size) / room1
    if (over > 1 && size / over >= 12.4) a.style.fontSize = `${((size * 1.09) / over).toFixed(1)}px`
    a.title = over * 12.4 > size ? a.textContent : ''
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
