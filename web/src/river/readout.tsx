// What you're looking at, in words, by the line at the bottom.
import type { Catalog } from '../core/types.ts'
import { say, yearOf } from '../core/time.ts'
import { before, center, level, live, narrowed, open, panel } from './store.ts'
import { titleOf } from './openbar.tsx'

export function Readout({ cat }: { cat: Catalog }) {
  const l = level.value
  const at = open.value >= 0 ? open.value : center.value
  const it = cat.items[at]
  if (!it) return null
  const items = live.space ? live.space.order : []
  const n = narrowed.value
  const m = cat.moments.find((m) => at >= m.from && at < m.to)
  // Further out, the years and moments say what they are themselves. Only a chosen set needs a heading.
  if (open.value < 0) {
    if (!n || l > 0.5) return null
    return <Head h={n.label} p={`${n.count.toLocaleString()} ${n.count === 1 ? 'picture' : 'pictures'}, ${years(cat, items)}`} />
  }
  const date = say(open.value >= 0 ? it.d : it.d.split('T')[0], it.conf, { time: open.value >= 0 && it.conf === 4 && it.k === 'p' })
  const title = titleOf(cat, it, at)
  return (
    <header class="caption">
      <h1>{title || date}</h1>
      <p>
        {before.value && <span class="scan">As scanned</span>}
        {title && <span>{date}</span>}
        {m?.place && <span>{m.place}</span>}
        {it.dmg && <span>Damaged tape, the sound survives</span>}
        {it.conf < 4 && <button class="sure" onClick={() => (panel.value = panel.value === 'info' ? null : 'info')}>{it.conf <= 1 ? 'A guess. See why' : 'How we know'}</button>}
      </p>
    </header>
  )
}
const Head = ({ h, p }: { h: string; p: string }) => <header class="caption set"><h1>{h}</h1><p>{p || '\u00a0'}</p></header>

function years(cat: Catalog, items: ArrayLike<number>) {
  let a = Infinity, b = -Infinity
  for (let i = 0; i < items.length; i++) {
    const it = cat.items[items[i]]
    const mid = (it.t + it.t2) / 2
    if (mid < a) a = mid
    if (mid > b) b = mid
  }
  if (a > b) return ''
  return yearOf(a) === yearOf(b) ? String(yearOf(a)) : `${yearOf(a)} to ${yearOf(b)}`
}
