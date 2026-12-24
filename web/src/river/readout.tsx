// A heading for a chosen set of pictures: a search, or one person.
import { level, live, narrowed, open } from './store.ts'

export function Chosen() {
  const n = narrowed.value
  if (!n || open.value >= 0 || level.value > 0.5) return null
  return <header class="chosen"><h1>{n.label}</h1><p>{`${n.count.toLocaleString()} ${n.count === 1 ? 'picture' : 'pictures'}, ${years()}`}</p></header>
}
/** The years on the boxes, so the heading and the shelves never disagree. */
function years() {
  const s = live.space
  if (!s?.order.length) return ''
  const a = s.yearOf(s.order[0]), b = s.yearOf(s.order[s.order.length - 1])
  return a === b ? a : `${a} to ${b}`
}
