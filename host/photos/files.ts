// Every address Family Photos has online, and nothing else. An address that isn't one of these can't reach a file.
import { KEEP, type Found } from '../shared/names.ts'

/** What's stored, by what it is. `z` changes whenever the file does, so nothing is ever written over. */
export const stored = {
  page: (release: string, file: string) => `page/${release}/${file}`,
  picture: (size: string, id: string, z: string) => `picture/${size}/${id}/${z}`,
  film: (id: string, z: string) => `film/${id}/${z}`,
  words: (id: string, z: string) => `words/${id}/${z}`,
}
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', woff2: 'font/woff2', jpg: 'image/jpeg', mp4: 'video/mp4', bin: 'application/octet-stream', txt: 'text/plain; charset=utf-8',
}
const ID = '([a-z][0-9a-f]{10}(?:-\\d{5})?)', Z = /^[0-9a-f]{12}$/
/** The page and what's made fresh for each release. */
export const PAGE = /^(?:assets\/[\w-]+(?:\.[\w-]+)*\.(?:js|css|woff2)|icon\.svg|api\/edits|lib\/(?:catalog|settings)\.json|lib\/name(?:-phone|-icon)?\.svg|lib\/media\/micro-\d{1,3}\.jpg|lib\/search\/(?:search\.json|pictures\.bin|words\.bin|words\.txt))$/
const PICTURE = new RegExp(`^lib/media/(s|m|flip|r/[sml])/${ID}\\.jpg$`), WORDS = new RegExp(`^lib/said/${ID}\\.json$`), WHOLE = new RegExp(`^original/${ID}$`)

export function find(path: string, asked: URLSearchParams, release: string): Found | null {
  if (path === '') return { name: stored.page(release, 'index.html'), type: TYPES.html, cache: KEEP.never }
  // Nothing is edited online, so there are never any edits to add. They were folded in when it was published.
  if (path === 'api/edits') return { name: stored.page(release, path), type: TYPES.json, cache: KEEP.ask }
  if (PAGE.test(path)) return { name: stored.page(release, path), type: TYPES[path.split('.').pop()!], cache: path.startsWith('assets/') ? KEEP.month : KEEP.ask }
  const z = asked.get('z')
  if (!z || !Z.test(z)) return null
  let m = PICTURE.exec(path)
  if (m) return { name: stored.picture(m[1], m[2], z), type: TYPES.jpg, cache: KEEP.month }
  if ((m = WORDS.exec(path))) return { name: stored.words(m[1], z), type: TYPES.json, cache: KEEP.month }
  if ((m = WHOLE.exec(path))) return m[1].includes('-') ? { name: stored.film(m[1], z), type: TYPES.mp4, cache: KEEP.month } : { name: stored.picture('l', m[1], z), type: TYPES.jpg, cache: KEEP.month }
  return null
}
