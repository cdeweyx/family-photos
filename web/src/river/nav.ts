// Phone navigation being tried out. `?nav=1` to `?nav=5` picks one, and nothing in the address is today's.
import { signal } from '@preact/signals'

const ask = new URLSearchParams(location.search), PICK = Number(ask.get('nav')) || 0
const phone = matchMedia('(max-width: 699px), (max-height: 499px)')
/** 1: search and Play in the top corner, the four words in glass. 2: everything on one bare line. 3: one word that opens into four. 4: the front edge of the shelf. 5: the top corner, and four bare words. */
export const NAV = signal(phone.matches ? PICK : 0)
/** For pictures only: `?under=98` is a window as tall as the whole screen, with this much of it behind Safari's bar. */
const FOOT = NAV.value ? Number(ask.get('under')) || 0 : 0
/** How much more of the page is drawn below the window. An iPhone shows what's in the page there, behind its bar, but only if the page is really that long and nothing fixed covers the edge (nav.css). */
export const SINK = !NAV.value ? 0 : FOOT || (Math.min(innerWidth, innerHeight) === innerWidth ? 160 : 0)
/** How tall the page is down to the browser's bar, and how tall the picture of the room is. */
export const tall = () => innerHeight - FOOT, drawn = () => tall() + SINK
/** Search and Play are in the top corner. */
export const cornered = (n: number) => n === 1 || n === 5
const root = document.documentElement
root.style.setProperty('--foot', `${FOOT}px`)
root.style.setProperty('--sink', `${SINK - FOOT}px`)
root.style.setProperty('--sink-all', `${SINK}px`)
if (NAV.value) {
  root.classList.add('long')
  history.scrollRestoration = 'manual'
  // The page is longer than the window only so there's something to see behind the bar. It never scrolls.
  const top = () => { if (scrollY) scrollTo(0, 0) }
  addEventListener('scroll', top); addEventListener('pageshow', top); addEventListener('focusout', () => setTimeout(top, 60))
  addEventListener('touchmove', (e) => { if (!(e.target as Element).closest?.('.little')) e.preventDefault() }, { passive: false })
}
