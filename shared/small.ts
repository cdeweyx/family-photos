// The small text model (pipeline/fp/small.py), in plain arithmetic: words in, a place among the pictures out.
export interface Shape { dim: number; heads: number; layers: number; long: number; letters: number; space: number; /** Where each part starts in the file, and how many numbers. `bits` when they're small whole numbers with a scale for each row. */ parts: Record<string, { at: number; n: number; bits?: 4 | 8 }> }

/** Has to match `split` in small.py. */
export const split = (text: string) => text.toLowerCase().replace(/['’]s?\b/g, '').match(/[a-z0-9]+/g) ?? []
/** Rows of the longest pieces that make up each word, so one it doesn't know still says something. One that carries on a word has a 0 in front. Has to match `pieces` in small.py. */
export function pieces(words: string[], row: Map<string, number>, long: number): number[] {
  const out: number[] = []
  for (const w of words) for (let a = 0; a < w.length;) {
    let b = w.length, r: number | undefined
    while (b > a && (r = row.get((a ? '0' : '') + w.slice(a, b))) === undefined) b--
    if (r !== undefined) out.push(r)
    a = b > a ? b : a + 1
  }
  return out.slice(0, long - 2)
}

/** Four sums side by side, which the processor can do at once. Every row here is a multiple of four long. */
function dot(x: Float32Array, i: number, W: Int8Array, w: number, n: number): number {
  let a = 0, b = 0, c = 0, d = 0
  for (const end = i + n; i < end; i += 4, w += 4) { a += x[i] * W[w]; b += x[i + 1] * W[w + 1]; c += x[i + 2] * W[w + 2]; d += x[i + 3] * W[w + 3] }
  return a + b + c + d
}

export class Small {
  private f: Record<string, Float32Array> = {}
  private b: Record<string, Int8Array> = {}
  private s: Shape
  constructor(s: Shape, file: ArrayBuffer) {
    this.s = s
    // Four-bit numbers come two to a byte, the first in the low half. The words stay that way, since a search only needs a few of their rows.
    for (const [k, p] of Object.entries(s.parts)) if (p.bits === 4) { const b = new Int8Array(file, p.at, p.n / 2); this.b[k] = k === 'word' ? b : Int8Array.from({ length: p.n }, (_, i) => (i & 1 ? b[i >> 1] >> 4 : (b[i >> 1] << 28) >> 28)) } else if (p.bits) this.b[k] = new Int8Array(file, p.at, p.n); else this.f[k] = new Float32Array(file, p.at, p.n)
  }
  /** y = x W + b, for each of `t` rows. */
  private line(x: Float32Array, t: number, name: string, a: number, z: number): Float32Array {
    const W = this.b[name], S = this.f[name + '.s'], B = this.f[name + '.b'], out = new Float32Array(t * z)
    for (let j = 0; j < z; j++) for (let r = 0; r < t; r++) out[r * z + j] = dot(x, r * a, W, j * a, a) * S[j] + B[j]
    return out
  }
  private norm(x: Float32Array, t: number, name: string): Float32Array<ArrayBuffer> {
    const d = this.s.dim, g = this.f[name + '.w'], b = this.f[name + '.b'], out = new Float32Array(t * d)
    for (let r = 0; r < t; r++) { let m = 0, v = 0; for (let i = 0; i < d; i++) m += x[r * d + i]; m /= d; for (let i = 0; i < d; i++) v += (x[r * d + i] - m) ** 2; v = 1 / Math.sqrt(v / d + 1e-5); for (let i = 0; i < d; i++) out[r * d + i] = (x[r * d + i] - m) * v * g[i] + b[i] }
    return out
  }
  /** Where some words land among the pictures, from the rows of their pieces. Null when there are none. */
  place(ids: number[]): Float32Array | null {
    if (!ids.length) return null
    const { dim: d, heads, layers, space, parts } = this.s, rows = parts.word.n / d, all = [rows - 2, ...ids, rows - 1], t = all.length, B = this.b.word, four = parts.word.bits === 4
    let x = new Float32Array(t * d)
    all.forEach((row, r) => { const k = this.f['word.s'][row], o = row * d; for (let i = 0; i < d; i++) { const v = four ? B[(o + i) >> 1] : B[o + i]; x[r * d + i] = (four ? (i & 1 ? v >> 4 : (v << 28) >> 28) : v) * k + this.f.place[r * d + i] } })
    x = this.norm(x, t, 'first')
    const h = d / heads, near = new Float32Array(t)
    for (let n = 0; n < layers; n++) {
      const q = this.line(x, t, `${n}.qkv`, d, d * 3), y = new Float32Array(t * d)
      for (let k = 0; k < heads; k++) for (let r = 0; r < t; r++) {
        let top = -Infinity, sum = 0
        for (let c = 0; c < t; c++) { let v = 0; for (let i = 0; i < h; i++) v += q[r * d * 3 + k * h + i] * q[c * d * 3 + d + k * h + i]; near[c] = v / Math.sqrt(h); if (near[c] > top) top = near[c] }
        for (let c = 0; c < t; c++) sum += near[c] = Math.exp(near[c] - top)
        for (let c = 0; c < t; c++) { const a = near[c] / sum; for (let i = 0; i < h; i++) y[r * d + k * h + i] += a * q[c * d * 3 + d * 2 + k * h + i] }
      }
      const o = this.line(y, t, `${n}.o`, d, d); for (let i = 0; i < o.length; i++) x[i] += o[i]
      x = this.norm(x, t, `${n}.n1`)
      const a = this.line(x, t, `${n}.a`, d, d * 4); for (let i = 0; i < a.length; i++) a[i] = 0.5 * a[i] * (1 + Math.tanh(0.7978845608 * (a[i] + 0.044715 * a[i] ** 3)))
      const b = this.line(a, t, `${n}.b`, d * 4, d); for (let i = 0; i < b.length; i++) x[i] += b[i]
      x = this.norm(x, t, `${n}.n2`)
    }
    const m = new Float32Array(d); for (let r = 0; r < t; r++) for (let i = 0; i < d; i++) m[i] += x[r * d + i] / t
    const W = this.f.out, out = Float32Array.from(this.f['out.b'])
    for (let j = 0; j < space; j++) for (let i = 0; i < d; i++) out[j] += m[i] * W[j * d + i]
    return out
  }
}
