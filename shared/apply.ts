// Lays the family's edits over the catalog. The catalog and the edits file are both left as they are.
import type { Catalog, Item, Moment, Person } from '../web/src/core/types.ts'
import { isPartialDate, type Edit } from './edits.ts'

const EPOCH = Date.UTC(1900, 0, 1)
/** First and last moment a partial date could mean, in days since 1900. */
export function spanOf(d: string): [number, number] {
  if (d.includes('/')) {
    const [a, b] = d.split('/')
    return [spanOf(a)[0], spanOf(b)[1]]
  }
  const [y, m, day] = d.split('T')[0].split('-').map(Number)
  const at = (ms: number) => (ms - EPOCH) / 86400000
  if (!m) return [at(Date.UTC(y, 0, 1)), at(Date.UTC(y, 11, 31, 23, 59))]
  if (!day) return [at(Date.UTC(y, m - 1, 1)), at(Date.UTC(y, m, 0, 23, 59))]
  return [at(Date.UTC(y, m - 1, day)), at(Date.UTC(y, m - 1, day, 23, 59))]
}

/** Returns a new catalog. Item numbers change when a date does, so nothing may hold on to old ones. */
export function applyEdits(cat: Catalog, edits: Edit[]): Catalog {
  const items = cat.items.map((i) => ({ ...i }))
  const byId = new Map(items.map((i) => [i.id, i]))
  const moments = cat.moments.map((m) => ({ ...m }))
  const momentById = new Map(moments.map((m) => [m.id, m]))
  const people = cat.people.map((p) => ({ ...p, faces: [...p.faces] }))
  const personById = new Map(people.map((p) => [p.id, p]))
  const dated = new Map<string, string | null>()
  const merged = new Map<string, string | null>()
  const faces = new Map<string, string | null>()
  const apart = new Map<string, boolean>()
  for (const e of edits) {
    if (e.type === 'date') dated.set(e.item, e.date)
    else if (e.type === 'merge') merged.set(e.group, e.into)
    else if (e.type === 'face') faces.set(e.face, e.group)
    else if (e.type === 'apart') apart.set([e.group, e.other].sort().join(' '), e.apart)
    else if (e.type === 'title') {
      const m = momentById.get(e.item), it = byId.get(e.item)
      if (m) { m.title = e.title ?? cat.moments.find((x) => x.id === m.id)?.title; m.ts = e.title ? 'you' : undefined }
      else if (it) {
        const was = cat.items.find((x) => x.id === it.id)
        it.name = e.title ?? was?.name
        it.ns = e.title ? 'you' : was?.ns
      }
    } else if (e.type === 'story') { const it = byId.get(e.item); if (it) it.story = e.story ?? undefined }
    else if (e.type === 'voice') {
      const it = byId.get(e.item)
      if (it) it.voices = [...(it.voices ?? []).filter((v) => v.file !== e.voice), ...(e.keep ? [{ file: e.voice, secs: e.secs, at: e.at }] : [])]
    } else if (e.type === 'hide') { const it = byId.get(e.item); if (it) it.hidden = e.hidden }
    else if (e.type === 'love') { const it = byId.get(e.item); if (it) it.loved = e.loved }
    else if (e.type === 'name') { const p = personById.get(e.group); if (p) p.name = e.name ?? undefined }
    else if (e.type === 'born') { const p = personById.get(e.group); if (p) p.born = e.born ?? undefined }
  }
  for (const [id, d] of dated) {
    const it = byId.get(id)
    if (!it || !d || !isPartialDate(d)) continue
    it.d = d
    ;[it.t, it.t2] = spanOf(d)
    it.conf = 5
    it.ev = ['You set this date.']
  }
  return { ...cat, ...regroup(items, moments, dated), people: movePeople(people, merged, faces, apart) }
}

/** Pictures with a new date leave their moment for one of their own, in the right place. */
function regroup(items: Item[], moments: Moment[], dated: Map<string, string | null>): Pick<Catalog, 'items' | 'moments'> {
  if (![...dated.values()].some(Boolean)) return { items, moments }
  const moved = new Map<string, Item[]>()
  const kept = moments.map((m) => {
    const list = items.slice(m.from, m.to)
    const out = list.filter((i) => dated.get(i.id))
    // A whole moment moves together only when it was all given the same date.
    if (out.length === list.length && out.every((i) => i.d === out[0].d)) return { m: { ...m, t: out[0].t, t2: out[0].t2, conf: 5 }, list }
    for (const i of out) moved.set(`${m.id}|${i.d}`, [...(moved.get(`${m.id}|${i.d}`) ?? []), i])
    return { m, list: list.filter((i) => !dated.get(i.id)) }
  })
  for (const [key, list] of moved) {
    const from = moments.find((m) => m.id === key.split('|')[0])!
    const hero = list.reduce((a, b) => (b.q > a.q ? b : a))
    kept.push({ m: { ...from, id: `you-${list[0].id}`, hero: hero.id, t: list[0].t, t2: list[0].t2, conf: 5 }, list })
  }
  kept.sort((a, b) => (a.m.t + a.m.t2) / 2 - (b.m.t + b.m.t2) / 2)
  const outItems: Item[] = [], outMoments: Moment[] = []
  for (const { m, list } of kept) {
    if (!list.length) continue
    outMoments.push({ ...m, from: outItems.length, to: outItems.length + list.length, hero: list.some((i) => i.id === m.hero) ? m.hero : list[0].id })
    outItems.push(...list)
  }
  return { items: outItems, moments: outMoments }
}

function movePeople(people: Person[], merged: Map<string, string | null>, faces: Map<string, string | null>, apart: Map<string, boolean>): Person[] {
  const known = new Set(people.map((p) => p.id))
  /** Follows "same person" to the end. A group that's gone is skipped, and a circle of answers settles on one of them. */
  const root = (id: string) => {
    const path = [id]
    for (let to = merged.get(id); to && known.has(to); to = merged.get(to)) {
      const i = path.indexOf(to)
      if (i >= 0) return path.slice(i).sort()[0]
      path.push(to)
    }
    return path.at(-1)!
  }
  const byId = new Map(people.map((p) => [p.id, { ...p, faces: [] as Person['faces'] }]))
  for (const p of people) for (const f of p.faces) {
    const goes = faces.has(f.id) ? faces.get(f.id) : p.id
    if (goes) byId.get(root(goes))?.faces.push(f)
  }
  return people.map((p) => {
    const to = byId.get(root(p.id))!
    if (to.id !== p.id) {
      if (!to.name && p.name) to.name = p.name
      if (!to.born && p.born) to.born = p.born
      to.kid ??= p.kid
      to.run = [...(to.run ?? []), ...(p.run ?? [])]
      if (!to.bornGuess && p.bornGuess) { to.bornGuess = p.bornGuess; to.bornWhy = p.bornWhy }
      ;(to.also ??= []).push(p.id)
    }
    return byId.get(p.id)!
  }).filter((p) => root(p.id) === p.id && p.faces.length).map((p) => {
    // Someone already joined, or already said to be someone else, isn't worth asking about.
    const ask = [p, ...people.filter((o) => p.also?.includes(o.id))].flatMap((o) => (o.maybe ?? []).filter((id) => !apart.get([o.id, id].sort().join(' '))).map(root))
    return { ...p, maybe: [...new Set(ask)].filter((id) => id !== p.id && byId.get(id)?.faces.length) }
  })
}
