// Fetches a full picture and hands it back in tiles, so the graphics card never swallows it whole in one frame.
export interface DeepJob { n: number; url: string; rot: number; cap: number }
export const TILE_W = 2048
export const TILE_H = 512
const dead = new Set<number>()
self.onmessage = async (e: MessageEvent<DeepJob | { cancel: number }>) => {
  if ('cancel' in e.data) return void dead.add(e.data.cancel)
  const { n, url, rot, cap } = e.data
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(String(res.status))
    const blob = await res.blob()
    if (dead.delete(n)) return self.postMessage({ n, dead: true })
    const src = await createImageBitmap(blob)
    const swap = rot % 180 !== 0
    const W = swap ? src.height : src.width, H = swap ? src.width : src.height
    const k = Math.min(1, cap / Math.max(W, H))
    const w = Math.round(W * k), h = Math.round(H * k)
    let from: ImageBitmap | OffscreenCanvas = src
    if (rot) {
      const c = new OffscreenCanvas(w, h)
      const g = c.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.translate(w / 2, h / 2)
      g.rotate((rot * Math.PI) / 180)
      g.scale(k, k)
      g.drawImage(src, -src.width / 2, -src.height / 2)
      from = c
    } else if (k < 1) from = await createImageBitmap(src, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
    const tiles: { x: number; y: number; b: ImageBitmap }[] = []
    for (let y = 0; y < h; y += TILE_H) for (let x = 0; x < w; x += TILE_W) {
      tiles.push({ x, y, b: await createImageBitmap(from, x, y, Math.min(TILE_W, w - x), Math.min(TILE_H, h - y)) })
    }
    src.close()
    if (from instanceof ImageBitmap && from !== src) from.close()
    self.postMessage({ n, w, h, tiles }, { transfer: tiles.map((t) => t.b) })
  } catch (err) {
    self.postMessage({ n, error: String(err) })
  }
}
