// What people say in the open scene, line by line, in step with the picture.
import type { Item } from '../core/types.ts'
import { version } from '../core/catalog.ts'
import { live, said } from './store.ts'
import { tellsAge, unfit } from './groups.ts'
import { stem } from './find.ts'

export type Line = [start: number, end: number, text: string]
let now: { id: string; lines: Line[] } = { id: '', lines: [] }
const seen = new Map<string, Promise<Line[]>>()

export function linesFor(it: Item): Promise<Line[]> {
  if (it.k !== 's' || !it.said) return Promise.resolve([])
  let p = seen.get(it.id)
  if (!p) seen.set(it.id, (p = fetch(`/lib/said/${it.id}.json${version(it)}`).then((r) => (r.ok ? r.json() : [])).catch(() => [])))
  return p
}
/** When a film matched because of something said in it, it starts at those words. One found by what it shows already starts there. */
export async function cue(items: Item[], q: string) {
  const want = q.toLowerCase().match(/[a-z0-9]+/g)?.map(stem) ?? []
  for (const it of items.filter((it) => it.said && !live.space!.startAt.has(it.id)).slice(0, 80)) {
    const hit = (await linesFor(it)).find((l) => want.every((w) => l[2].toLowerCase().split(/[^a-z0-9]+/).map(stem).some((x) => x.startsWith(w))))
    if (hit) live.space!.startAt.set(it.id, Math.max(0, hit[0] - 0.6))
  }
}
export async function listenIn(it: Item | null) {
  said.value = ''
  now = { id: it?.id ?? '', lines: [] }
  if (!it) return
  const lines = await linesFor(it)
  if (now.id === it.id) now.lines = lines
}
setInterval(() => {
  const v = live.space?.reel ? live.space.reel.video : live.space?.video
  if (!v || !now.lines.length) return
  const t = v.currentTime
  const line = now.lines.find((l) => t >= l[0] - 0.1 && t < Math.max(l[1], l[0] + 1.2))
  const text = line && !tellsAge(line[2]) && !unfit(line[2]) ? line[2] : ''
  if (text !== said.value) said.value = text
}, 120)
