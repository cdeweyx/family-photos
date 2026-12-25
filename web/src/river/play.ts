// Pick an album, and it plays like a reel. Its cover opens, its pictures come one at a time, it shuts, and the next one opens.
// Back and forward are always one picture. Another album is always a different button.
import { signal } from '@preact/signals'
import { showable } from './groups.ts'
import { Reel, type Album } from './reel.ts'
import type { Space } from './space.ts'
import { listenIn } from './said.ts'
import { stopsOf } from './stops.ts'
import { by, chrome, full, live } from './store.ts'

/** `k` is the album it's in, or on its way to. */
export const show = signal<{ paused: boolean; /** It's a film with something to hear. */ sound: boolean; albums: Album[]; k: number; /** The picture that's up, or -1 on the way to another album. */ i: number; leaving: boolean } | null>(null)

/** Every album on the ledge, with what plays in it. */
export function albumsOf(s: Space): Album[] {
  return s.stripMarks.map((m, band) => ({ band, id: m.id, label: m.label, stops: stopsOf(s.items, s.groups.filter((g) => g.band === m.id), s.frontAt(band)!) }))
}
/** The album you were watching last, so Play picks up there while it's still in front of you. */
let last = ''
const seen = (s: Space, x: number, w: number) => x + w > 0 && x < s.W

/** With every album on the ledge in view there's no middle one to mean, so it's the first. */
function middle(s: Space, albums: Album[]): number {
  const at = albums.findIndex((a) => a.id === last), b = at >= 0 ? s.books[albums[at].band] : null
  if (b && seen(s, b.x + b.w * 0.3, b.w * 0.4)) return at
  if (s.layouts[0].width <= s.W || (s.books[0] && seen(s, s.books[0].x, s.books[0].w * 0.6))) return 0
  return s.books.reduce((best, x, k) => (Math.abs(x.x + x.w / 2 - s.W / 2) < Math.abs(s.books[best].x + s.books[best].w / 2 - s.W / 2) ? k : best), 0)
}

export function play() {
  const s = live.space!
  if (s.reel || !s.order.length) return
  if (s.air.to > 0.5) s.settle()
  const albums = albumsOf(s)
  let k: number, n = 0
  const inside = s.z.to >= 0.5
  if (inside) {
    // From a picture, that very one. From an album's page, the one on its cover, or else the one nearest the middle.
    let i = s.centerItem()
    k = s.bandOfItem[i]
    const front = s.frontAt(k)!, o = front * 4, { cur } = s
    if (s.z.to < 3.5 && s.alpha[front] > 0.5 && seen(s, cur[o] - cur[o + 2] / 2, cur[o + 2])) i = front
    const { stops } = albums[k], at = s.order.indexOf(i)
    n = stops.indexOf(i)
    if (n < 0 && showable(s.items[i])) { n = stops.findIndex((j, m) => m > 0 && s.order.indexOf(j) > at); if (n < 0) n = stops.length; stops.splice(n, 0, i) }
  } else k = middle(s, albums)
  const reel = new Reel(s, albums, k, n, inside ? 'page' : 'ledge')
  const tell = () => { show.value = { paused: reel.paused, sound: reel.film && !s.items[reel.item].quiet, albums, k: reel.want, i: reel.want === reel.k ? reel.item : -1, leaving: reel.leaving } }
  reel.onChange = tell
  reel.onCurrent = (i) => { void listenIn(s.items[i]); tell() }
  reel.onDone = () => { last = albums[reel.k].id; end() }
  s.reel = reel
  s.pointer.inside = false
  chrome.value = false
  tell()
  void listenIn(s.items[reel.item])
}
/** Out, back to the album you were watching. */
export const leave = () => live.space?.reel?.leave()
/** Gone at once, for when something else is taking over. */
export function end() {
  const s = live.space
  if (!s?.reel) return
  s.reel.end()
  s.reel = null
  show.value = null
  full.value = false
  chrome.value = true
  void listenIn(s.open >= 0 ? s.items[s.open] : null)
  s.wake()
  // Whoever came with the keyboard is back on the button they left.
  if (document.body.classList.contains('tabbed') && s.z.to < 0.5) requestAnimationFrame(() => document.querySelector<HTMLElement>(':is(.dock, .corner) .play')?.focus({ preventScroll: true }))
}
export const pause = (on?: boolean) => live.space?.reel?.pause(on)
/** One picture on or back. */
export const step = (d: number) => live.space?.reel?.step(d)
/** One album on or back, from the one it's already heading for: press three times and it's three years. */
export const turn = (d: number) => { const r = live.space?.reel; if (r && r.albums[r.want + d]) r.to(r.want + d) }
export const goTo = (k: number) => live.space?.reel?.to(k)
/** Whether the picture leaves room under it for the controls. */
export const room = (on: boolean) => live.space?.reel?.give(on)
/** What the other albums are, in one word. */
export const kind = () => ({ year: 'year', person: 'person', place: 'place', tradition: 'occasion' })[by.value]
