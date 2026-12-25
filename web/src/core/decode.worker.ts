// Fetches and decodes pictures off the main thread, already sized and turned for the graphics card.
export interface Job { n: number; url: string; w: number; h: number; mips: number; rot: number; fit: 'stretch' | 'none'; raw?: boolean }
export interface Pixels { data: Uint8Array; width: number; height: number }
const dead = new Set<number>()
const pixels = (b: ImageBitmap): Pixels => {
  const g = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true })!
  g.drawImage(b, 0, 0)
  const d = g.getImageData(0, 0, b.width, b.height)
  b.close()
  return { data: new Uint8Array(d.data.buffer), width: d.width, height: d.height }
}
self.onmessage = async (e: MessageEvent<Job | { cancel: number }>) => {
  if ('cancel' in e.data) return void dead.add(e.data.cancel)
  const { n, url, w, h, mips, rot, fit, raw } = e.data
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(String(res.status))
    const blob = await res.blob()
    if (dead.delete(n)) return self.postMessage({ n, dead: true })
    let src: ImageBitmap = await createImageBitmap(blob, { colorSpaceConversion: 'default' })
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
    if (fit === 'none') {
      // Whole, and no larger than it's asked for.
      const k = w ? Math.min(1, w / src.width, h / src.height) : 1
      if (k < 0.98) { const b = await createImageBitmap(src, { resizeWidth: Math.round(src.width * k), resizeHeight: Math.round(src.height * k), resizeQuality: 'high' }); src.close(); src = b }
      if (!raw) return self.postMessage({ n, levels: [src] }, { transfer: [src] })
      const p = pixels(src)
      return self.postMessage({ n, levels: [p] }, { transfer: [p.data.buffer] })
    }
    const levels: ImageBitmap[] = []
    let from = src
    for (let i = 0; i < mips; i++) {
      const b = await createImageBitmap(from, { resizeWidth: w >> i, resizeHeight: h >> i, resizeQuality: i ? 'medium' : 'high' })
      levels.push(b)
      from = b
    }
    src.close()
    if (raw) {
      const all = levels.map(pixels)
      return self.postMessage({ n, levels: all }, { transfer: all.map((x) => x.data.buffer) })
    }
    self.postMessage({ n, levels }, { transfer: levels })
  } catch (err) {
    self.postMessage({ n, error: String(err) })
  }
}
