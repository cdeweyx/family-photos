// Takes everything out of a JPEG but the picture: where and when it was taken, the camera, comments, the small preview some cameras hide inside, and anything stuck on the end.
// The picture itself isn't touched, so nothing is lost by it.
/** What a browser needs to show the picture right: Adobe's note about its colors, and a color profile. Everything else in this range goes. */
const kept = (kind: number, b: Buffer) => (kind === 0xe2 ? b.subarray(4, 16).toString('latin1') === 'ICC_PROFILE\0' : kind === 0xee ? b.subarray(4, 9).toString('latin1') === 'Adobe' : !(kind >= 0xe0 && kind <= 0xef) && kind !== 0xfe)

export function bare(file: Buffer): Buffer {
  if (file[0] !== 0xff || file[1] !== 0xd8) throw new Error("That isn't a JPEG.")
  const out = [file.subarray(0, 2)]
  let i = 2
  while (i < file.length) {
    if (file[i] !== 0xff) throw new Error('A JPEG that breaks off.')
    while (file[i + 1] === 0xff) i++
    const kind = file[i + 1]
    if (kind === 0xd9) { out.push(Buffer.from([0xff, 0xd9])); return Buffer.concat(out) }
    if (i + 4 > file.length) break
    const end = i + 2 + file.readUInt16BE(i + 2), part = file.subarray(i, end)
    if (kept(kind, part)) out.push(part)
    i = end
    if (kind !== 0xda) continue
    // The picture's own data runs until the next marker that isn't part of it.
    const from = i
    while (i < file.length && !(file[i] === 0xff && file[i + 1] !== 0 && file[i + 1] !== 0xff && !(file[i + 1] >= 0xd0 && file[i + 1] <= 0xd7))) i++
    out.push(file.subarray(from, i))
  }
  // Some old files never say where they end.
  return Buffer.concat([...out, Buffer.from([0xff, 0xd9])])
}
/** The parts a JPEG has, for checking there's nothing else in it. */
export function parts(file: Buffer): number[] {
  const out: number[] = []
  for (let i = 2; i < file.length && file[i] === 0xff && file[i + 1] !== 0xda; i += 2 + file.readUInt16BE(i + 2)) out.push(file[i + 1])
  return out
}
