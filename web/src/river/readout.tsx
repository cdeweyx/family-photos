// Top left: always says where you are in time, and what you're looking at.
import type { Catalog } from '../core/types.ts'
import { dayToDate, say, yearOf } from '../core/time.ts'
import { before, center, level, live, narrowed, open, panel, seen, tab } from './store.ts'
import { filed } from './groups.ts'
import { titleOf } from './openbar.tsx'
import * as Icon from './icons.tsx'

const HEADS = { places: 'Places', traditions: 'Traditions', people: 'People', age: 'Same age', time: '' } as const

export function Readout({ cat }: { cat: Catalog }) {
  const l = level.value
  const at = open.value >= 0 ? open.value : center.value
  const it = cat.items[at]
  if (!it) return null
  const items = live.space ? live.space.order : []
  const n = narrowed.value
  const m = cat.moments.find((m) => at >= m.from && at < m.to)
  if (tab.value === 'people' || tab.value === 'age') return <Head h={HEADS[tab.value]} p="" />
  if (l < 0.5) {
    const span = years(cat, items)
    if (n) return <Head h={n.label} p={`${n.count.toLocaleString()} ${n.count === 1 ? 'picture' : 'pictures'}, ${span}`} />
    return <Head h={HEADS[tab.value] || span} p={innerWidth < 700 && !seen.value && tab.value === 'time' ? 'Tap any year to go in' : counts(cat, items)} />
  }
  if (l < 1.5) {
    const lane = live.space?.lanes && live.space.groups[live.space.groupOf[at]]?.band.split('|')[0]
    const name = lane ? [...(cat.traditions ?? []), ...(cat.places ?? [])].find((x) => x.key === lane)?.label : n?.label
    const year = String(m ? filed(cat.moments).get(m.id) : yearOf((it.t + it.t2) / 2))
    const month = it.d.length <= 4 ? '' : it.d.includes('/') ? say(it.d, it.conf, { short: true }) : dayToDate(it.t).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
    return <Head h={year} p={name ?? (month && it.conf <= 2 && !it.d.includes('/') ? `About ${month}` : month)} />
  }
  const date = say(open.value >= 0 ? it.d : it.d.split('T')[0], it.conf, { time: open.value >= 0 && it.conf === 4 && it.k === 'p' })
  if (open.value < 0) return <Head h={date} p={m?.title ?? ''} />
  const title = titleOf(cat, it, at)
  return (
    <header class="readout opened">
      <button class="out" aria-label="Back out" onClick={() => live.space!.back()}><Icon.Back /></button>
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
const Head = ({ h, p }: { h: string; p: string }) => <header class="readout"><h1>{h}</h1><p>{p || '\u00a0'}</p></header>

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
let memo: { key: ArrayLike<number>; text: string } | null = null
function counts(cat: Catalog, items: ArrayLike<number>) {
  if (memo?.key === items) return memo.text
  let p = 0, s = 0
  for (let i = 0; i < items.length; i++) {
    const it = cat.items[items[i]]
    if (it.k === 'p') p++
    else s += it.b! - it.a!
  }
  const h = s / 3600
  const small = innerWidth < 860
  const long = h >= 1 ? `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}` : s ? `${Math.max(1, Math.round(s / 60))} minutes` : ''
  const film = long && !(small && p) ? `${long} of film and tape` : ''
  const text = [p ? `${p.toLocaleString()} pictures` : '', film].filter(Boolean).join(' and ')
  memo = { key: items, text }
  return text
}
