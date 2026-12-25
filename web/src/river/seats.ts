// Where the marbles sit while you're looking for something. Pure functions, so they can be tested without a screen.

import { lying } from '../core/size.ts'

/** On a phone on its side: where the search field ends, and what two lines of a name take under a marble. */
export const TOP = 58
const NAME = 45

/** Upright: the room between two rows, and how large a marble can be for `n` rows and their names to fit between the search field and Sign Out. */
const between = (H: number) => Math.min(56, Math.max(46, H * 0.082))
const fit = (n: number, H: number) => (H - 184 - (n - 1) * between(H)) / (n * 2)
/** How many people, places and occasions there's room for. On its side a phone has two rows: people, and what everyone does every year. A very short one held upright leaves out the places too. */
export const offer = (W: number, H: number) => (lying(W, H) ? [Math.min(8, Math.floor((W - 40) / 74)), 0, Math.min(6, Math.floor((W - 40) / 104))] : W >= 700 ? [8, 4, 6] : [8, fit(4, H) < 22 ? 0 : 4, 4])

/** Rows that fill the middle of the wheel: people, then what everyone does every year, then where. `kinds` is how many there are of each. */
export function seats(kinds: number[], W: number, H: number) {
  if (lying(W, H)) {
    // Both rows and their names go between the search field and the bottom edge. A shorter phone has smaller marbles, still large enough to touch.
    const use = kinds.filter(Boolean), n = use.length, room = H - TOP - 6, r = Math.min(31, Math.max(22, (room - n * NAME - 8) / (n * 2)))
    const spare = Math.max(0, room - n * (r * 2 + NAME)), gap = Math.min(26, spare / 2), top = TOP + (spare - gap * (n - 1)) / 2 + r
    return use.flatMap((k, j) => Array.from({ length: k }, (_, i) => ({ x: W / 2 + (i - (k - 1) / 2) * Math.min(104, (W - 40) / k), y: top + j * (r * 2 + NAME + gap), r })))
  }
  const small = W < 700, rows = small ? kinds.flatMap((n) => (n > 4 ? [4, n - 4] : [n])) : kinds
  const r = small ? Math.min(35, W * 0.088, Math.max(22, fit(rows.filter(Boolean).length || 1, H))) : Math.min(68, Math.max(38, Math.min(W * 0.036, H * 0.06))), dx = small ? Math.min(r * 2 + 27, (W - 26) / 4) : r * 2 + (Math.max(...rows) > 6 ? 42 : 60), dy = r * 2 + (small ? between(H) : H < 820 ? 58 : 66), out: { x: number; y: number; r: number }[] = []
  const use = rows.filter(Boolean), half = ((use.length - 1) / 2) * dy
  // On a short phone the first names still clear the search glass over them.
  const mid = small ? Math.max(74 + r + half, H * 0.47 - 12) : H * 0.458
  // People's names take two lines, so what's under them starts a little lower.
  const names = rows === kinds ? 1 : kinds[0] > 4 ? 2 : 1, low = small ? Math.min(12, H * 0.014) : 16
  use.forEach((k, j) => { for (let i = 0; i < k; i++) out.push({ x: W / 2 + (i - (k - 1) / 2) * dx, y: mid - half + j * dy + (j < names ? -low / 2 : low / 2), r }) })
  return out
}
