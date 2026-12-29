import type { Catalog, Item } from './types.ts'
import { shut } from './shut.ts'

/** What to say when nothing has been made from the pictures yet. */
export const NONE = 'There are no pictures here yet. The README says how to add them.'
export async function loadCatalog(): Promise<Catalog> {
  const res = await fetch('/lib/catalog.json')
  shut(res.status)
  if (!res.ok) throw new Error(res.status === 404 ? NONE : String(res.status))
  const cat: Catalog = await res.json()
  // The names of albums are titles, whatever they were typed as: "On stage" is "On Stage".
  for (const l of cat.traditions ?? []) l.label = title(l.label)
  return cat
}
export const title = (s: string) => s.replace(/(^|[\s-])(\p{Ll}+)/gu, (m, gap: string, w: string) => (gap && /^(and|of|the|a|an|to|in|at|on|for|with|from)$/.test(w) ? m : gap + w[0].toUpperCase() + w.slice(1)))

/** Online, an address says which version of the file it wants, so a browser can keep it for good. */
export const version = (it: Item) => (it.z ? `?z=${it.z}` : '')
/** Which file shows an item at a size: s 320, m 1280, l 2880 (restored scans) or the original. */
export function mediaUrl(it: Item, size: 's' | 'm' | 'l', restored = true): string {
  const r = restored && it.r
  if (size === 'l') return r ? `/lib/media/r/l/${it.id}.jpg${version(it)}` : it.k === 'p' ? `/original/${it.id}${version(it)}` : `/lib/media/m/${it.id}.jpg${version(it)}`
  return r ? `/lib/media/r/${size}/${it.id}.jpg${version(it)}` : `/lib/media/${size}/${it.id}.jpg${version(it)}`
}
export const sheetUrl = (page: string, stamp: string) => `/lib/media/micro-${page}.jpg?${stamp}`
export const flipUrl = (it: Item) => `/lib/media/flip/${it.id}.jpg${version(it)}`
/** The whole tape on this Mac. Online, a file with only this scene in it. */
export const videoUrl = (it: Item): string | Promise<string> => (it.z ? `/original/${it.id}${version(it)}` : `/original/${it.v}`)
