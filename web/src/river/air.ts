// Pictures off the page. Every one is a loose print with a depth and a tilt: over its book, or in the air with all the others.
// The plane at depth 0 is the page itself, pixel for pixel, so a print that lands is exactly where the page wants it.
import { clamp, lerp, smooth } from '../core/spring.ts'

/** How far the eye is from the page, in pixels. */
export const EYE = 1500
/** Only the illustrated album opts into larger small prints and clearer play marks. */
export const ILLUSTRATED = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-illustrated')
export const rnd = (i: number, k = 0) => { const v = Math.sin(i * 12.9898 + k * 78.233 + 4.13) * 43758.5453; return v - Math.floor(v) }
const wide = (i: number, k: number) => (rnd(i, k) + rnd(i, k + 11) + rnd(i, k + 23)) / 1.5 - 1

/** x, y from the middle of the room, depth, size, tilts. Written into `o`. */
export type Pose = [number, number, number, number, number, number, number]

/** Everyone in the air at once: a slow wheel of pictures in time order, near ones passing close by. */
export function inTheAir(o: Pose, i: number, rank: number, t: number, W: number, H: number, spin = 0) {
  const small = W < 700, stray = rnd(i, 5) > 0.955
  const a = rank * Math.PI * 2 + spin + t * 0.045 + wide(i, 1) * 0.09
  const swell = 1 + 0.24 * Math.sin(a * 3 - t * 0.21) + 0.12 * Math.sin(a * 5 + t * 0.13)
  const tube = (small ? 70 : 104) * swell * (stray ? 1.9 : 1)
  const roll = rnd(i, 2) * Math.PI * 2 + t * (0.1 + rnd(i, 3) * 0.12), far = Math.sqrt(rnd(i, 4)) * tube
  const rx = (small ? W * 0.56 : W * 0.37) + Math.cos(roll) * far, up = Math.sin(roll) * far
  const near = Math.sin(a)
  o[0] = Math.cos(a) * rx
  // The far side stands a little higher, so there's a clear middle to write in.
  o[1] = near * H * (small ? 0.31 : 0.335) * (near < 0 ? 1.16 : 1) - Math.cos(a) * H * 0.09 + up
  o[2] = near * 560 - 60 + Math.cos(roll * 1.3) * far * 0.8 + (stray ? 260 : 0)
  o[3] = (small ? 25 : 33) * (0.72 + rnd(i, 6) * 0.75)
  o[4] = Math.sin(t * 0.5 + i) * 0.24
  o[5] = -Math.cos(a) * 0.62 + Math.sin(t * 0.37 + i * 2.1) * 0.24
  o[6] = Math.sin(t * 0.29 + i * 1.7) * 0.16 + Math.cos(a) * 0.1
  return o
}
/** Not in any of these books: up past the top of the room, where nobody sees it, until it's wanted again. */
export function adrift(o: Pose, i: number, W: number, H: number) {
  o[0] = (rnd(i, 51) - 0.5) * W * 2.3
  o[1] = -H * (1.35 + 0.4 * rnd(i, 52))
  o[2] = -1500
  o[3] = (W < 700 ? 29 : 38) * (0.72 + rnd(i, 6) * 0.75)
  o[4] = 0; o[5] = (rnd(i, 53) - 0.5) * 0.8; o[6] = (rnd(i, 54) - 0.5) * 0.5
  return o
}
/** A print's share of a move everyone is making, so they leave in a stream and not all at once. */
/** The picture on a cover leaves last and is the first one home, so a book is hardly ever without its face. */
export const turnOf = (all: number, i: number, rank: number, front = false) => { const late = front ? 0.54 : rank * 0.34 + rnd(i, 8) * 0.2; const p = clamp(all * 1.54 - late, 0, 1); return p * p * (3 - 2 * p) }

/** The shape a book's pictures rise in: close together where they leave it, wider and looser as they climb, a few strays at the top. */
export function plume(k: number, n: number, sw: number, tall: number) {
  // Close together at the bottom, and fewer and fewer toward the top, so it ends like smoke and not like a wall.
  const f = (k + 0.5) / n, y = 0.035 + 0.965 * (1 - Math.pow(1 - f, 0.66))
  const r = sw * 0.5 * (0.32 + 0.72 * smooth(0, 0.4, y) - 0.34 * smooth(0.55, 1, y)), a = k * 2.399963
  // Most of them near the middle, a few well out: no straight edge down either side.
  const out = Math.sqrt(-Math.log(1 - rnd(k, 31) * 0.955)) * 0.72
  // The whole column leans one way and then the other as it goes up.
  return { x: Math.cos(a) * r * out, y: -tall * (y + (rnd(k, 32) - 0.5) * 0.03), z: Math.sin(a) * r * 1.5 * Math.min(1, out), r }
}
export const mix = lerp
export { smooth }
