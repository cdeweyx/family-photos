import type { Catalog, Item } from '../core/types.ts'

export interface Library {
  catalog: Catalog
  media: Map<string, { s: string; m: string; l: string; video?: string | Promise<string> }>
  sheets: string[]
}

let source: Library
export function useLibrary(library: Library) { source = library }

// There is no server fallback. Workers need absolute URLs, even at a nested deployment.
function required<T>(url?: T) {
  if (!url) throw new Error('Missing media in this collection')
  return url
}
export const mediaUrl = (it: Item, size: 's' | 'm' | 'l') => required(source.media.get(it.id)?.[size])
export const videoUrl = (it: Item) => required(source.media.get(it.id)?.video)
export const sheetUrl = (page: string) => required(source.sheets[Number(page)])
export const flipUrl = () => null
