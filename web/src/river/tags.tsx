// Faces in the open picture, each with a place to put a name. For sitting next to someone who knows.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Catalog, Item, Person } from '../core/types.ts'
import { NameForm } from './people.tsx'
import { asking, level, open } from './store.ts'

export interface TagsHandle { place(rect: [number, number, number, number]): void }
/** Everyone the archive has seen in this picture. */
export const whoIn = (cat: Catalog, it: Item) => cat.people.flatMap((p) => { const f = p.faces.find((f) => f.item === it.id && !f.still); return f ? [{ p, f }] : [] })

export function Tags({ cat, handle }: { cat: Catalog; handle: { current: TagsHandle | null } }) {
  const box = useRef<HTMLDivElement>(null)
  const last = useRef<[number, number, number, number]>([0, 0, 0, 0])
  const [naming, setNaming] = useState<string | null>(null)
  const it = open.value >= 0 ? cat.items[open.value] : null
  const on = asking.value && it?.k === 'p'
  const put = () => {
    const [x, y, w, h] = last.current
    if (box.current) box.current.style.cssText = `left:${(x - w / 2).toFixed(1)}px;top:${(y - h / 2).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px`
  }
  useEffect(() => { handle.current = { place(r) { last.current = r; put() } } }, [])
  useEffect(() => { put(); setNaming(null) }, [on, it?.id])
  if (!on || level.value > 4.2) return null
  const list = whoIn(cat, it)
  // Faces close together get a small mark each, so the words don't pile up.
  const [, , W, H] = last.current
  const tight = list.some((a, i) => list.some((b, j) => j > i && Math.abs(a.f.box[0] + a.f.box[2] / 2 - b.f.box[0] - b.f.box[2] / 2) * W < 122 && Math.abs(a.f.box[1] + a.f.box[3] - b.f.box[1] - b.f.box[3]) * H < 40))
  const others = (p: Person) => cat.people.filter((o) => o.id !== p.id && o.name)
  return (
    <div class="tags" ref={box}>
      {list.map(({ p, f }) => (
        <div class={'tag' + (naming === p.id ? ' on' : '')} key={p.id} style={{ left: `${f.box[0] * 100}%`, top: `${f.box[1] * 100}%`, width: `${f.box[2] * 100}%`, height: `${f.box[3] * 100}%` }}>
          <button aria-label={p.name ?? 'Who is this?'} class={tight && !p.name ? 'mark' : ''} onClick={() => setNaming(naming === p.id ? null : p.id)}>{p.name ? (tight ? p.name.split(' ')[0] : p.name) : tight ? '?' : 'Who is this?'}</button>
          {naming === p.id && <NameForm p={p} done={() => setNaming(null)} others={others(p)} />}
        </div>
      ))}
    </div>
  )
}
