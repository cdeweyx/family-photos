// The small text model (pipeline/fp/small.py), in plain arithmetic: words in, a place among the pictures out.
export interface Shape { dim: number; heads: number; layers: number; long: number; letters: number; space: number; /** Where each part starts in the file, and how many numbers. `bits` when they're small whole numbers with a scale for each row. */ parts: Record<string, { at: number; n: number; bits?: 4 | 8 }> }

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (s: string) => { let c = 0xffffffff; for (let i = 0; i < s.length; i++) c = CRC[(c ^ s.charCodeAt(i)) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
/** Has to match `split` in small.py. */
export const split = (text: string, long = 16) => (text.toLowerCase().replace(/['’]s?\b/g, '').match(/[a-z0-9]+/g) ?? []).slice(0, long)
/** The buckets of a word's letters, three to five at a time. */
export function letters(word: string, buckets: number): number[] {
  const w = `<${word}>`, out = new Set<number>()
  for (const n of [3, 4, 5]) for (let i = 0; i < Math.max(1, w.length - n + 1); i++) out.add(crc(w.slice(i, i + n)) % buckets)
  return [...out].sort((a, b) => a - b).slice(0, 24)
}

export class Small {
  private f: Record<string, Float32Array> = {}
  private b: Record<string, Int8Array> = {}
  private s: Shape
  constructor(s: Shape, file: ArrayBuffer) {
    this.s = s
    for (const [k, p] of Object.entries(s.parts)) if (p.bits) this.b[k] = new Int8Array(file, p.at, p.bits === 4 ? p.n / 2 : p.n); else this.f[k] = new Float32Array(file, p.at, p.n)
  }
  /** y = x W + b, for each of `t` rows. */
  private line(x: Float32Array, t: number, name: string, a: number, z: number): Float32Array {
    const W = this.b[name] ?? this.f[name], S = this.f[name + '.s'], B = this.f[name + '.b'], out = new Float32Array(t * z)
    for (let r = 0; r < t; r++) for (let j = 0; j < z; j++) { let v = 0; const w = j * a, o = r * a; for (let i = 0; i < a; i++) v += x[o + i] * W[w + i]; out[r * z + j] = v * (S ? S[j] : 1) + B[j] }
    return out
  }
  private norm(x: Float32Array, t: number, name: string): Float32Array {
    const d = this.s.dim, g = this.f[name + '.w'], b = this.f[name + '.b'], out = new Float32Array(t * d)
    for (let r = 0; r < t; r++) { let m = 0, v = 0; for (let i = 0; i < d; i++) m += x[r * d + i]; m /= d; for (let i = 0; i < d; i++) v += (x[r * d + i] - m) ** 2; v = 1 / Math.sqrt(v / d + 1e-5); for (let i = 0; i < d; i++) out[r * d + i] = (x[r * d + i] - m) * v * g[i] + b[i] }
    return out
  }
  /** Where some words land among the pictures. Null when there are none. */
  place(words: string[], known: number[]): Float32Array | null {
    const { dim: d, heads, layers, letters: buckets, space, parts } = this.s, t = words.length
    if (!t) return null
    let x = new Float32Array(t * d)
    // Four-bit numbers come two to a byte, the first in the low half.
    const add = (r: number, table: string, row: number, by: number) => {
      const B = this.b[table], k = this.f[table + '.s'][row] * by, o = row * d, at = r * d
      if (parts[table].bits === 4) for (let i = 0; i < d; i++) { const v = B[(o + i) >> 1]; x[at + i] += (i & 1 ? v >> 4 : (v << 28) >> 28) * k }
      else for (let i = 0; i < d; i++) x[at + i] += B[o + i] * k
    }
    words.forEach((w, r) => {
      const l = letters(w, buckets)
      if (known[r]) add(r, 'word', known[r], 1)
      for (const p of l) add(r, 'part', p, 1 / l.length)
      for (let i = 0; i < d; i++) x[r * d + i] += this.f.place[r * d + i]
    })
    const h = d / heads, near = new Float32Array(t)
    for (let n = 0; n < layers; n++) {
      const q = this.line(this.norm(x, t, `${n}.n1`), t, `${n}.qkv`, d, d * 3), y = new Float32Array(t * d)
      for (let k = 0; k < heads; k++) for (let r = 0; r < t; r++) {
        let top = -Infinity, sum = 0
        for (let c = 0; c < t; c++) { let v = 0; for (let i = 0; i < h; i++) v += q[r * d * 3 + k * h + i] * q[c * d * 3 + d + k * h + i]; near[c] = v / Math.sqrt(h); if (near[c] > top) top = near[c] }
        for (let c = 0; c < t; c++) sum += near[c] = Math.exp(near[c] - top)
        for (let c = 0; c < t; c++) { const a = near[c] / sum; for (let i = 0; i < h; i++) y[r * d + k * h + i] += a * q[c * d * 3 + d * 2 + k * h + i] }
      }
      const o = this.line(y, t, `${n}.o`, d, d); for (let i = 0; i < o.length; i++) x[i] += o[i]
      const a = this.line(this.norm(x, t, `${n}.n2`), t, `${n}.a`, d, d * 3); for (let i = 0; i < a.length; i++) if (a[i] < 0) a[i] = 0
      const b = this.line(a, t, `${n}.b`, d * 3, d); for (let i = 0; i < b.length; i++) x[i] += b[i]
    }
    x = this.norm(x, t, 'norm') as typeof x
    const m = new Float32Array(d); for (let r = 0; r < t; r++) for (let i = 0; i < d; i++) m[i] += x[r * d + i] / t
    return this.line(m, 1, 'out', d, space)
  }
}
