// What's behind an iPhone's own bar. Safari floats its bar over the page, and shows the page there only where the page really goes on:
// it clips to the end of the page, and it lays a flat color over that strip as soon as something fixed, as wide as the window, touches the bottom edge.
// So on an iPhone the page is longer than the window, the room is part of the page and not fixed to it, and the page never scrolls. style.css has the other half, under `.long`.

/** How much longer. The bar takes 98px, or 158 for someone who keeps their tabs in it. */
const MORE = 200
/** Three ways to do it, until a real iPhone has said which holds: `?seam=2` fixes a room that's too tall for Safari to color over, and `?seam=3` leaves the strip to Safari and ends the room in its color. */
const TRY = typeof location === 'undefined' ? 1 : Number(new URLSearchParams(location.search).get('seam')) || 1
/** Only an iPhone or iPad says yes to the first. From the Home Screen there's no bar. */
export const IPHONE = typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none') && Math.min(innerWidth, innerHeight) < 700 && matchMedia('(display-mode: browser)').matches
/** How much of the room is below the window: some on an iPhone held upright, and none anywhere else. A keyboard can leave a window wider than it's tall, so it asks which way up the phone is. */
export const sink = () => (IPHONE && TRY !== 3 && innerWidth < 700 && matchMedia('(orientation: portrait)').matches ? MORE : 0)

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
  // The page is longer than the window only for Safari's sake, so it always sits at its top.
  const eye = window.visualViewport, near = () => (eye?.scale ?? 1) > 1.01
  // Safari moves the page to keep the box you type in clear of the keyboard, and you may have zoomed in to read. Neither is touched until you've finished.
  const back = () => { if ((scrollY || (eye?.offsetTop ?? 0) > 0.5) && !near() && !document.activeElement?.matches('input')) scrollTo(0, 0) }
  addEventListener('scroll', back, { passive: true })
  addEventListener('pageshow', back)
  addEventListener('resize', back)
  // The keyboard takes a moment to go, and the window's only its full size again after it.
  eye?.addEventListener('resize', back)
  addEventListener('focusout', () => { for (const t of [60, 400]) setTimeout(back, t) })
  // Nothing a finger does moves or bounces it. The small albums in Play are the one thing that scrolls, and they only go sideways.
  addEventListener('touchmove', (e) => { if (e.cancelable && !near() && !(e.target as Element).closest?.('.little, input')) e.preventDefault() }, { passive: false })
}
