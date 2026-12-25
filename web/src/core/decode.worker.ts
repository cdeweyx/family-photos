// Fetches and decodes pictures off the main thread, already sized and turned for the graphics card.
export interface Job { n: number; url: string; w: number; h: number; mips: number; rot: number; fit: 'stretch' | 'none'; }
export interface Pixels { data: Uint8Array; width: number; height: number }
const dead = new Set<number>()
const plain = (b: ImageBitmap): Pixels => {
  const g = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true })!
  g.drawImage(b, 0, 0)
  const d = g.getImageData(0, 0, b.width, b.height)
  b.close()
  return { data: new Uint8Array(d.data.buffer), width: d.width, height: d.height }
}
self.onmessage = async (e: MessageEvent<Job | { cancel: number }>) => {
  if ('cancel' in e.data) return void dead.add(e.data.cancel)
  const { n, url, w, h, mips, rot, fit } = e.data
  try {
    const res = await fetch(url)
    if (!res.ok) { dead.delete(n); return self.postMessage({ n, status: res.status }) }
    const blob = await res.blob()
    if (dead.delete(n)) return self.postMessage({ n, dead: true })
    let src: ImageBitmap = await createImageBitmap(blob, { colorSpaceConversion: 'default' })
    // Whole, and no larger than it's asked for. Made smaller before it's turned: a phone's canvas comes out empty past 16 megapixels.
    if (fit === 'none' && w) {
      const side = rot % 180 !== 0, k = Math.min(1, w / (side ? src.height : src.width), h / (side ? src.width : src.height))
      if (k < 0.98) { const b = await createImageBitmap(src, { resizeWidth: Math.round(src.width * k), resizeHeight: Math.round(src.height * k), resizeQuality: 'high' }); src.close(); src = b }
    }
    if (rot) {
      const swap = rot % 180 !== 0
      const c = new OffscreenCanvas(swap ? src.height : src.width, swap ? src.width : src.height)
      const g = c.getContext('2d')!
      g.translate(c.width / 2, c.height / 2)
      g.rotate((rot * Math.PI) / 180)
      g.drawImage(src, -src.width / 2, -src.height / 2)
      src.close()
      src = c.transferToImageBitmap()
    }
    // Plain pixels, not bitmaps: they can go to the graphics card a strip at a time, and Safari takes them far faster.
    if (fit === 'none') { const one = plain(src); return self.postMessage({ n, levels: [one] }, { transfer: [one.data.buffer] }) }
    const levels: ImageBitmap[] = []
    let from = src
    for (let i = 0; i < mips; i++) {
      const b = await createImageBitmap(from, { resizeWidth: w >> i, resizeHeight: h >> i, resizeQuality: i ? 'medium' : 'high' })
      levels.push(b)
      from = b
    }
    src.close()
    const pixels = levels.map(plain)
    self.postMessage({ n, levels: pixels }, { transfer: pixels.map((x) => x.data.buffer) })
  } catch (err) {
    self.postMessage({ n, error: String(err) })
  }
}
