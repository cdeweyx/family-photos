// Works out how like some words every picture is, off to the side, so typing and the pictures never wait for it. It keeps only the packed numbers.
import { Pictures, type Pack } from '../../../shared/pictures.ts'

let pictures: Pictures
const get = async (f: string) => { const r = await fetch(`/lib/search/${f}`); if (!r.ok) throw new Error(f); return r }
onmessage = async ({ data }: MessageEvent<{ ids: string[] } | { n: number; words: string[]; known: number[] }>) => {
  if ('n' in data) return postMessage({ n: data.n, seen: pictures.look(data.words, data.known) })
  const [pack, words, model, vectors] = await Promise.all([get('search.json').then((r) => r.json() as Promise<Pack>), get('words.txt').then((r) => r.text()), get('words.bin').then((r) => r.arrayBuffer()), get('pictures.bin').then((r) => r.arrayBuffer())]).catch(() => [])
  try { pictures = new Pictures(pack!, model!, vectors!, data.ids); postMessage({ words }) } catch { postMessage({ words: null }); close() }
}
