// Which of the ways to lay out the page this window gets. style.css says the same two things in its own words.
/** A phone on its side: hardly any height, however wide it is. */
export const lying = (w = innerWidth, h = innerHeight) => w >= 480 && h < 500
/** A phone held upright, or a window that small. */
export const narrow = (w = innerWidth, h = innerHeight) => w < 700 && !lying(w, h)
/** The same, for a media query. */
export const NARROW = '(max-width: 479px), (max-width: 700px) and (min-height: 500px)'
