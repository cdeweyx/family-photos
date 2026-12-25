// Which of the ways to lay out the page this window gets. style.css says the same two things in its own words.
/** A phone on its side, a small one too: hardly any height, however wide it is. It's wide enough not to be an upright phone with its keyboard open. */
export const lying = (w = innerWidth, h = innerHeight) => w >= 560 && h < 500
/** A phone held upright, or a window that small. */
export const narrow = (w = innerWidth, h = innerHeight) => w < 700 && !lying(w, h)
