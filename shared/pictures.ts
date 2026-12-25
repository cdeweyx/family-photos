// What every picture looks like, as numbers, and how like some words each one is.
import { Small, type Shape } from './small.ts'
import type { Seen } from './finder.ts'

/** `rows` says which item each vector is of: one for a photo, many for a film. `usual` is what an item scores for anything at all. */
export interface Pack { shape: Shape; scale: number; items: string[]; rows: number[]; /** How far into its film each vector is, in seconds. */ times: (number | null)[]; usual: number[] }

/** Keeps only the numbers: the lists it's made from can go once it's built. */
export class Pictures {
  private small: Small
  private v: Int8Array
  private row: Int32Array
  private usual: Float32Array
  private scale: number
  private space: number
  private n: number
  private times: Float32Array
  /** `ids` is the order pictures are numbered in now, which changes with an edit. One this has never seen is left out. */
  constructor(p: Pack, model: ArrayBuffer, vectors: ArrayBuffer, ids: string[]) {
    const at = new Map(ids.map((id, i) => [id, i])), item = p.items.map((id) => at.get(id) ?? -1)
    this.small = new Small(p.shape, model)
    this.v = new Int8Array(vectors)
    this.space = p.shape.space
    if (this.v.length !== p.rows.length * this.space) throw new Error('The vectors and their list are from different days.')
    this.row = Int32Array.from(p.rows, (r) => item[r])
    this.n = ids.length
    this.scale = p.scale
    this.times = Float32Array.from(p.times, (t) => t ?? NaN)
    this.usual = new Float32Array(this.n)
    const typical = p.usual.reduce((a, b) => a + b, 0) / p.usual.length
    p.usual.forEach((u, k) => { if (item[k] >= 0) this.usual[item[k]] = u - typical })
  }
  /** A film is as like as its best moment. -1 for one it has never seen. `known` is each word's row in the model, 0 for a new one. */
  look(words: string[], known: number[]): Seen | null {
    const t = this.small.place(words, known)
    if (!t) return null
    const like = new Float32Array(this.n).fill(-1), at = new Float32Array(this.n).fill(NaN), { v, row, space, scale } = this
    for (let r = 0, o = 0; r < row.length; r++, o += space) {
      const i = row[r]
      if (i < 0) continue
      let s = 0
      for (let k = 0; k < space; k++) s += v[o + k] * t[k]
      if ((s *= scale) > like[i]) { like[i] = s; at[i] = this.times[r] }
    }
    for (let i = 0; i < this.n; i++) if (like[i] > -1) like[i] -= this.usual[i]
    return { like, at }
  }
}
