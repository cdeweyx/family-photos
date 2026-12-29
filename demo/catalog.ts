import type { Catalog, Item, Person } from '../web/src/core/types.ts'
import type { Library } from '../web/src/static/media.ts'

export interface Scene {
  id: string
  date: string
  title: string
  place: string
  occasion: string
  characters: string[]
  alt: string
  duration?: number
  featured?: boolean
}

export const micro = { stamp: 'demo', pages: 1, cell: 64, page: 512 }

/** The manifest describes the art. It can't supply paths or URLs. */
export function assets(scenes: Scene[]) {
  const ids = new Set<string>()
  if (!scenes.length || scenes.length > (micro.page / micro.cell) ** 2) throw new Error('Invalid sheet size')
  return scenes.flatMap(({ id, duration }) => {
    if (!/^[a-z]+$/.test(id) || ids.has(id)) throw new Error('Invalid scene ID')
    ids.add(id)
    return [`${id}.jpg`, ...(duration ? [`${id}.mp4`] : [])]
  })
}

export function collection(scenes: Scene[], base: string): Library {
  assets(scenes)
  const url = (file: string) => new URL(`./media/${file}`, base).href
  const media: Library['media'] = new Map()
  const cast = new Map<string, Person>()
  const catalog: Catalog = { made: 'demo', micro, items: [], moments: [], videos: [], people: [], gaps: [] }
  scenes.forEach(({ id, date, title, place, occasion, characters, alt, duration, featured }, i) => {
    const jpg = url(`${id}.jpg`)
    const t = (Date.parse(date) - Date.UTC(1900, 0, 1)) / 86400000
    // Keep the chosen covers and films up front when earlier photos join the album.
    const q = featured ? 1 : 0.5
    const item: Item = {
      id, k: 'p', w: 1200, h: 900, q, c: '#eadbc4', src: id, name: title, cap: alt,
      d: date, t, t2: t, conf: 4, ev: ['Fictional date from the illustrated album'],
    }
    media.set(id, { s: jpg, m: jpg, l: jpg, ...(duration && { video: url(`${id}.mp4`) }) })
    if (duration) {
      Object.assign(item, { k: 's', w: 800, h: 600, v: id, a: 0, b: duration, quiet: 1 })
      catalog.videos.push({ id, src: id, dur: duration, silent: true })
    }
    catalog.items.push(item)
    catalog.moments.push({ id, from: i, to: i + 1, hero: id, t, t2: t, conf: item.conf, title, place, tradition: occasion })
    // Favor the lead character for both the Person cover and the search thumbnail.
    characters.forEach((name, n) => {
      const ref = `${id}-${n}`
      if (!cast.has(name)) cast.set(name, { id: `c${cast.size}`, name, era: 'camera', faces: [], hero: ref })
      cast.get(name)!.faces.push({ id: ref, item: id, q: n ? 0 : q, box: n ? [0.1, 0.1, 0.8, 0.8] : [0, 0, 1, 1] })
    })
  })
  catalog.people = [...cast.values()]
  const lanes = (field: 'place' | 'occasion') => [...new Set(scenes.map((s) => s[field]))].map((label, n) => ({
    key: field + n, label, items: scenes.filter((s) => s[field] === label).map((s) => s.id),
  }))
  catalog.places = lanes('place')
  catalog.traditions = lanes('occasion')
  return { catalog, media, sheets: [url('sheet.jpg')] }
}
