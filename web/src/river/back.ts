// The browser's own Back button. It goes one step out, like Escape, and only leaves the site from the ledge.
// For as long as there's somewhere to go back out of, the browser's history has an extra entry over the first one. Each entry knows how far up it is.
import { live, narrowed } from './store.ts'
import { show } from './play.ts'

let at = 0, own = false
const inside = () => { const s = live.space!; return s.z.to >= 0.5 || s.air.to > 0.5 || !!narrowed.value || !!show.value }

/** Keeps that entry there or takes it away. Called every frame, since a hand can turn a move around at any point. */
export function follow() {
  if (own || !live.space || inside() === at > 0) return
  if (at) { own = true; history.go(-at); setTimeout(() => (own = false), 600) }
  else history.pushState({ at: (at = 1) }, '')
}
/** `out` goes one step out. `open` goes to the picture an address names, and says whether there is one. */
export function listenBack(out: () => void, open: (id: string) => boolean) {
  at = history.state?.at ?? 0
  if (!history.state) history.replaceState({ at }, '')
  addEventListener('popstate', (e: PopStateEvent) => {
    const was = at, to = (e.state as { at: number } | null)?.at
    if (to === undefined) {
      // Someone typed or followed an address with a picture in it.
      history.replaceState({ at: (at = was + 1) }, '')
      if (open(location.hash.slice(1))) return
    } else {
      at = to
      if (own) own = false
      else if (to < was) out()
    }
    address(live.space!.open)
  })
}
/** The address follows the open picture, so a reload or a bookmark comes back to it. */
export function address(i: number) {
  history.replaceState(history.state, '', i >= 0 ? `#${live.space!.items[i].id}` : location.pathname + location.search)
}
