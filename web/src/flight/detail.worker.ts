// Decodes one picture at full detail and hands it back in thin slices, so putting it on the graphics card never costs a frame.
self.onmessage = async (e: MessageEvent<{ n: number; url: string; long: number; rot: number; slice: number }>) => {
  const { n, url, long, rot, slice } = e.data
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(String(res.status))
    let src = await createImageBitmap(await res.blob())
    const k = Math.min(1, long / Math.max(src.width, src.height))
    if (k < 1 || rot) {
      const w = Math.round(src.width * k), h = Math.round(src.height * k)
      const swap = rot % 180 !== 0
      const c = new OffscreenCanvas(swap ? h : w, swap ? w : h)
      const g = c.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.translate(c.width / 2, c.height / 2)
      g.rotate((rot * Math.PI) / 180)
      g.drawImage(src, -w / 2, -h / 2, w, h)
      src.close()
      src = c.transferToImageBitmap()
    }
    const parts: ImageBitmap[] = []
    for (let y = 0; y < src.height; y += slice) parts.push(await createImageBitmap(src, 0, y, src.width, Math.min(slice, src.height - y)))
    const { width: w, height: h } = src
    src.close()
    self.postMessage({ n, w, h, parts }, { transfer: parts })
  } catch (err) {
    self.postMessage({ n, error: String(err) })
  }
}
