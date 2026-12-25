// The browser's own Back button. It goes one step out, like Escape, and only leaves the site from the ledge.
// The browser's history has an entry for every step in, made as you go in and never on the way out: Chrome skips over entries a page adds
// with nobody touching it. Each entry knows how far in it is.
import { full, live, narrowed } from './store.ts'
import { show } from './play.ts'
import { shelved, type Shelved } from './views.ts'

let at = 0, own = false, before = 0
/** How many steps out it is to the ledge. Play is one more than wherever it was started from. */
function depth() {
  if (show.value) return before + 1
  const { z, air } = live.space!
  return (before = Number(!!narrowed.value) + Number(air.to > 0.5 || z.to >= 0.5) + Number(z.to >= 3.5) + Number(z.to > 4.2 || full.value))
}

/** Where you were, kept with the page's own entry in the history: a reload comes back to it, and a new visit starts from the ledge. */
export type Place = Shelved & { id: string; z: number; x: number }
export const kept = (): Place | undefined => history.state?.place
let soon = 0, wrote = ''
function keep() {
  soon = 0
  // The history's still on its way somewhere, so this would go on the wrong entry.
  if (own) return void (soon = window.setTimeout(keep, 300))
  const spot = live.space?.spot(), place = spot && JSON.stringify({ ...shelved(), ...spot })
  if (!place || place === wrote) return
  wrote = place
  // A browser that won't keep that much only loses its place.
  try { history.replaceState({ at, place: JSON.parse(place) }, '') } catch {}
}
/** Adds entries or takes them away. Called every frame, since a hand can turn a move around at any point. */
export function follow() {
  if (own || !live.space) return
  const to = depth()
  if (to < at) { own = true; history.go(to - at); setTimeout(() => (own = false), 600) }
  // A browser that's had too many of these says no for a while. The room goes on without it, and asks again.
  try { while (at < to) { history.pushState({ at: at + 1, place: kept() }, ''); at++; wrote = '' } } catch {}
  // Now and then, since a browser only takes so many of these a minute. The ledge is never quite still.
  soon ||= window.setTimeout(keep, 900)
}
/** `out` goes one step out. `open` goes to the picture an address names, and says whether there is one. */
export function listenBack(out: () => void, open: (id: string) => boolean) {
  at = history.state?.at ?? 0
  if (!history.state) history.replaceState({ at }, '')
  addEventListener('pagehide', keep)
  addEventListener('popstate', (e: PopStateEvent) => {
    wrote = ''
    const was = at, to = (e.state as { at: number } | null)?.at
    if (to === undefined) {
      // Someone typed or followed an address with a picture in it.
      const there = open(location.hash.slice(1))
      history.replaceState({ at: (at = there ? Math.min(was + 1, depth()) : was + 1) }, '')
      if (there) return
    } else {
      at = to
      if (own) own = false
      else if (to < was) out()
      else if (open(location.hash.slice(1))) return
    }
    address(live.space!.open)
  })
}
/** The address follows the open picture, so a reload or a bookmark comes back to it. */
export function address(i: number) {
  try { history.replaceState(history.state, '', i >= 0 ? `#${live.space!.items[i].id}` : location.pathname + location.search) } catch {}
}
