// A photo to hand to someone: a JPEG with nothing in it but the picture. Where and when it was taken, the camera, its name, comments and hidden previews are all left behind.
// The picture's own data is never opened up and packed again, so it loses nothing.

const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
/** What it takes to draw the picture: its size and tables, Adobe's note about its colors, and a color profile, without which the colors can come out wrong. Anything else goes, known or not. */
const kept = (kind: number, part: Uint8Array) => (kind === 0xe2 ? text(part, 4, 16) === 'ICC_PROFILE\0' : kind === 0xee ? text(part, 4, 9) === 'Adobe' : (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc8) || (kind >= 0xda && kind <= 0xdd))

/** The eight ways a camera can say a picture is lying: flipped left to right first (or not), then turned this many quarters clockwise. */
const WAYS: [flip: boolean, quarters: number][] = [[false, 0], [true, 0], [false, 2], [true, 2], [true, 3], [false, 1], [true, 1], [false, 3]]
/** The way it's lying (1 to 8), out of what the camera wrote. */
function lying(part: Uint8Array): number {
  if (text(part, 4, 10) !== 'Exif\0\0') return 1
  try {
    const v = new DataView(part.buffer, part.byteOffset + 10, part.length - 10), little = v.getUint16(0) === 0x4949
    const at = v.getUint32(4, little)
    for (let n = v.getUint16(at, little), i = 0; i < n; i++) if (v.getUint16(at + 2 + i * 12, little) === 0x112) { const way = v.getUint16(at + 10 + i * 12, little); return way >= 1 && way <= 8 ? way : 1 }
  } catch { /* It breaks off, so it says nothing. */ }
  return 1
}
/** The one thing a saved photo says about itself, and only when it's needed: which way up it goes. */
const upright = (way: number) => new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, way, 0, 0, 0, 0, 0, 0])

export const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
/** `turned` is how far the site turns it, clockwise, on top of what the camera said. Throws when it isn't a JPEG it can follow. One that only stops early still opens, so it's passed on. */
export function onlyPicture(b: Uint8Array<ArrayBuffer>, turned = 0): Uint8Array<ArrayBuffer>[] {
  if (!isJpeg(b)) throw new Error("That isn't a JPEG.")
  if (turned % 90) throw new Error("It can't be turned that far.")
  const out: Uint8Array<ArrayBuffer>[] = []
  let way = 1, told = false, drawn = false
  for (let i = 2; i < b.length; ) {
    if (b[i] !== 0xff) throw new Error('A JPEG that breaks off.')
    while (b[i + 1] === 0xff) i++
    const kind = b[i + 1]
    // Anything after the end isn't the picture: some phones hide a film there.
    if (kind === 0xd9) break
    if (i + 4 > b.length) break
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]), part = b.subarray(i, end)
    if (end > b.length) throw new Error('A JPEG that breaks off.')
    if (kind === 0xe1 && !told && text(part, 4, 8) === 'Exif') { way = lying(part); told = true }
    if (kept(kind, part)) out.push(part)
    i = end
    if (kind !== 0xda) continue
    drawn = true
    // The picture's own data runs until the next marker that isn't part of it.
    const from = i
    for (;;) {
      i = b.indexOf(0xff, i)
      if (i < 0) { i = b.length; break }
      const next = b[i + 1]
      if (next !== undefined && next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break
      i++
    }
    out.push(b.subarray(from, i))
  }
  if (!drawn) throw new Error('A JPEG with no picture in it.')
  const [flip, quarters] = WAYS[way - 1], now = WAYS.findIndex(([f, q]) => f === flip && q === (((quarters + turned / 90) % 4) + 4) % 4) + 1
  return [new Uint8Array([0xff, 0xd8]), ...(now > 1 ? [upright(now)] : []), ...out, new Uint8Array([0xff, 0xd9])]
}
