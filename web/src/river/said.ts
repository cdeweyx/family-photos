// What people say in the open scene, line by line, in step with the picture.
import type { Item } from '../core/types.ts'
import { live, said } from './store.ts'
import { tellsAge } from './groups.ts'

export type Line = [start: number, end: number, text: string]
let now: { id: string; lines: Line[] } = { id: '', lines: [] }
const seen = new Map<string, Promise<Line[]>>()

export function linesFor(it: Item): Promise<Line[]> {
  if (it.k !== 's' || !it.said) return Promise.resolve([])
  let p = seen.get(it.id)
  if (!p) seen.set(it.id, (p = fetch(`/lib/said/${it.id}.json`).then((r) => (r.ok ? r.json() : [])).catch(() => [])))
  return p
}
export async function listenIn(it: Item | null) {
  said.value = ''
  now = { id: it?.id ?? '', lines: [] }
  if (!it) return
  const lines = await linesFor(it)
  if (now.id === it.id) now.lines = lines
}
setInterval(() => {
  const v = live.space?.video
  if (!v || !now.lines.length) return
  const t = v.currentTime
  const line = now.lines.find((l) => t >= l[0] - 0.1 && t < Math.max(l[1], l[0] + 1.2))
  const text = line && !tellsAge(line[2]) ? line[2] : ''
  if (text !== said.value) said.value = text
}, 120)
