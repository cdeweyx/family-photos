// Search, whole: the words someone typed in, the pictures out. It all happens in the page, so what's typed never leaves the browser.
import { TUNED, answer, type World } from './ask.ts'

/** How like some words each picture is, by number, and for a film, how many seconds into it that is (NaN for a photo). */
export interface Seen { like: Float32Array; at: Float32Array }
export interface Eyes { knows(word: string): boolean; look(text: string): Promise<Seen | null> }
/** Pictures by number, best first, and for a film found by what's in it, how far into it that is. */
export interface Found { hits: number[]; at: [number, number][] }

/** With no `eyes` (their files are missing, or not here yet) it still answers, by words. */
export async function search(w: World, q: string, eyes: Eyes | null): Promise<Found> {
  let seen: Seen | null = null
  const like = new Set<number>(), hits = await answer(w, q, eyes && (async (t) => (seen = await eyes.look(t))?.like ?? null), eyes ? (t) => eyes.knows(t) : undefined, TUNED, like)
  const s = seen as Seen | null
  return { hits, at: s ? hits.flatMap((i): Found['at'] => (like.has(i) && s.at[i] >= 0 ? [[i, s.at[i]]] : [])) : [] }
}
