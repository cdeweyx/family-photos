// A heading for a chosen set of pictures: a search, or one person.
import type { Catalog } from '../core/types.ts'
import { yearOf } from '../core/time.ts'
import { level, live, narrowed, open } from './store.ts'

export function Chosen({ cat }: { cat: Catalog }) {
  const n = narrowed.value
  if (!n || open.value >= 0 || level.value > 0.5) return null
  return <header class="chosen"><h1>{n.label}</h1><p>{`${n.count.toLocaleString()} ${n.count === 1 ? 'picture' : 'pictures'}, ${years(cat, live.space ? live.space.order : [])}`}</p></header>
}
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
