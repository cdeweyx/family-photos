// What's behind an iPhone's own bar. Safari floats its bar over the page, and shows the page there only where the page really goes on:
// it clips to the end of the page, and it lays a flat color over that strip as soon as something fixed, as wide as the window, touches the bottom edge.
// So on an iPhone the page is longer than the window, the room is part of the page and not fixed to it, and the page never scrolls. style.css has the other half, under `.long`.

/** How much longer. The bar takes 98px, or 158 for someone who keeps their tabs in it. */
const MORE = 200
/** Three ways to do it, until a real iPhone has said which holds: `?seam=2` fixes a room that's too tall for Safari to color over, and `?seam=3` leaves the strip to Safari and ends the room in its color. */
const TRY = typeof location === 'undefined' ? 1 : Number(new URLSearchParams(location.search).get('seam')) || 1
/** Only an iPhone or iPad says yes to the first. From the Home Screen there's no bar. */
export const IPHONE = typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none') && Math.min(innerWidth, innerHeight) < 700 && matchMedia('(display-mode: browser)').matches
/** How much of the room is below the window: some on an iPhone held upright, and none anywhere else. */
export const sink = (w = innerWidth, h = innerHeight) => (IPHONE && TRY !== 3 && w < 700 && h > w ? MORE : 0)

/** Before anything's drawn, since Safari holds on to the first color it finds at an edge. */
export function lengthen() {
  if (!IPHONE) return
  const root = document.documentElement
  root.classList.add('long')
  if (TRY === 2) root.classList.add('pinned')
  const size = () => root.style.setProperty('--sink', `${sink()}px`)
  size()
  addEventListener('resize', size)
  history.scrollRestoration = 'manual'
  // Safari moves the page to keep the box you type in clear of the keyboard. That's left alone until you've finished.
  const back = () => { if (scrollY && !document.activeElement?.matches('input')) scrollTo(0, 0) }
  addEventListener('scroll', back, { passive: true })
  addEventListener('pageshow', back)
  addEventListener('focusout', () => setTimeout(back, 60))
  // The small albums in Play are the one thing a finger scrolls.
  addEventListener('touchmove', (e) => { if (e.cancelable && !(e.target as Element).closest?.('.little, input')) e.preventDefault() }, { passive: false })
}
