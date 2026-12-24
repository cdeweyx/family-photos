// The brand: cloth-bound albums. Every year, person or place has a cover dyed its own color.
export interface Cloth { base: string; foil: string; ribbon: string; light?: boolean }
const c = (base: string, foil: string, ribbon: string, light = false): Cloth => ({ base, foil, ribbon, light })
/** Book cloth, dyed. A year takes its color from its last digit, so it keeps it everywhere. */
const CLOTHS: Cloth[] = [
  c('#6d2430', '#f0dcc0', '#e8a79c'),        // 0 claret
  c('#c49d56', '#0f1a2e', '#6d2430', true),        // 1 straw
  c('#1d3251', '#eedcb8', '#dd5f35'),        // 2 navy
  c('#dfe4e4', '#1b2f4c', '#dd5f35', true),  // 3 chalk
  c('#1f4537', '#eedcb8', '#e8a79c'),        // 4 bottle green
  c('#5b6d64', '#ffffff', '#6d2430'),        // 5 sage
  c('#adc5cf', '#1b2f4c', '#dd5f35', true),  // 6 nile blue
  c('#dcb7ae', '#5a1c2a', '#1f4537', true),  // 7 shell
  c('#3f5d83', '#f7eedb', '#eebf55'),        // 8 slate blue
  c('#375a43', '#f4e6c8', '#eab4a8'),        // 9 lawn
]
const TURN = [2, 0, 6, 4, 1, 8, 7, 9, 3]
const dyed = new Map<string, Cloth>()
/** Books that aren't years are dyed in the order they stand. Each goes by its band, since two can have the same title. */
export function dye(bands: string[]) { dyed.clear(); bands.forEach((n, k) => dyed.set(n, CLOTHS[TURN[k % TURN.length]])) }
export const clothOf = (band: string | number) => dyed.get(String(band)) ?? CLOTHS[(((Number(String(band).split('|').pop()) || 2) % 10) + 10) % 10]
export const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]
/** One pale wall, a shade deeper behind an open picture, and the dark that Play sits in. */
export const ROOM = { wall: '#e9eef2', deep: '#dde5eb', dark: '#07090d' }
