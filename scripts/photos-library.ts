import { constants } from 'node:fs'
import { open, opendir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { spanOf } from '../shared/apply.ts'
import type { Catalog, Item, Moment } from '../web/src/core/types.ts'

// Only the camera's DateTimeOriginal tag counts. A malformed EXIF directory
// is cause to omit the date, not to lose the photo.
function captured(exif?: Buffer) {
  if (!exif || exif.toString('latin1', 0, 6) !== 'Exif\0\0') return ''
  const tiff = new DataView(exif.buffer, exif.byteOffset + 6, exif.byteLength - 6)
  const little = tiff.getUint16(0) === 0x4949
  if (!little && tiff.getUint16(0) !== 0x4d4d) return ''
  const short = (at: number) => tiff.getUint16(at, little)
  const long = (at: number) => tiff.getUint32(at, little)
  if (short(2) !== 42) return ''
  const field = (dir: number, tag: number, type: number, count: number) => {
    if (dir < 8) return
    const n = short(dir)
    if (dir + 2 + 12 * n > tiff.byteLength) return
    for (let i = 0; i < n; i++) {
      const at = dir + 2 + 12 * i
      if (short(at) === tag && short(at + 2) === type && long(at + 4) === count) return at + 8
    }
  }
  const sub = field(long(4), 0x8769, 4, 1)
  const date = sub && field(long(sub), 0x9003, 2, 20) // DateTimeOriginal, never DateTime (last edit)
  const at = date && long(date)
  let d = ''
  if (at && at + 20 <= tiff.byteLength && tiff.getUint8(at + 19) === 0) {
    const s = String.fromCharCode(...new Uint8Array(tiff.buffer, tiff.byteOffset + at, 19))
    const parts = /^(\d{4}):(\d\d):(\d\d) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.exec(s)
    if (parts) {
      const [, y, m, day] = parts, ms = Date.UTC(+y, +m - 1, +day)
      const iso = `${y}-${m}-${day}`
      if (+y >= 1826 && ms <= Date.now() + 86400000 && new Date(ms).toISOString().startsWith(iso)) d = iso
    }
  }
  return d
}

async function* jpegs(dir: string, signal: AbortSignal, skip: () => void): AsyncGenerator<string> {
  signal.throwIfAborted()
  for await (const entry of await opendir(dir)) {
    signal.throwIfAborted()
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      try { yield* jpegs(path, signal, skip) } catch (error) {
        signal.throwIfAborted()
        if (!['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'ESTALE'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
        skip()
      }
    } else if (entry.isFile() && /\.jpe?g$/i.test(entry.name)) yield path
  }
}

const MiB = 1024 * 1024, cell = 64, page = 1024, across = page / cell, perPage = across ** 2

async function preview(path: string) {
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  let input: Buffer
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 64 * MiB) return
    input = await file.readFile()
  } finally { await file.close() }
  if (input.length < 3 || input.readUInt16BE(0) !== 0xffd8) return
  const source = sharp(input, { limitInputPixels: 52e6, failOn: 'warning' })
  const meta = await source.metadata()
  if (meta.format !== 'jpeg' || Math.max(meta.width, meta.height) > 16384) return
  let d = ''
  try { d = captured(meta.exif) } catch { /* Truncated EXIF. */ }
  const fit = { fit: 'inside', withoutEnlargement: true } as const
  const { data: large, info } = await source.autoOrient().resize(1920, 1920, fit).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true })
  const small = await sharp(large).resize(320, 320, fit).jpeg().toBuffer()
  const tile = await sharp(small).resize(cell, cell, { fit: 'fill' }).png().toBuffer()
  return { d, w: info.width, h: info.height, large, small, tile }
}

/** Process one file at a time, keeping only the 64px tiles in memory for sorting. */
export async function collect(folder: string, scratch: string, signal: AbortSignal) {
  const photos: { item: Item; tile: Buffer }[] = []
  const routes = new Map<string, string>()
  const save = async (name: string, bytes: Buffer) => {
    const path = join(scratch, name)
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    routes.set('/' + name, path)
  }
  let skipped = 0, skippedFolders = 0, limited = false, written = 0
  for await (const file of jpegs(folder, signal, () => skippedFolders++)) {
    if (photos.length >= 1024 || skipped >= 4096) { limited = true; break }
    const photo = await preview(file).catch(() => undefined)
    signal.throwIfAborted()
    if (!photo) { skipped++; continue }
    const { d, w, h, small, large, tile } = photo, id = `p${photos.length}`
    written += small.length + large.length
    if (written > 256 * MiB) { limited = true; break }
    await save(id + '.jpg', large)
    await save(id + '-small.jpg', small)
    const [t, t2] = d ? spanOf(d) : [0, 0]
    photos.push({ tile, item: { id, k: 'p', w, h, d, t, t2, conf: d ? 4 : 0, ev: d ? ['EXIF DateTimeOriginal'] : [], q: 1, c: '', src: '' } })
  }

  // Empty dates come before every ISO date, including those before the 1900 epoch.
  photos.sort((a, b) => a.item.d.localeCompare(b.item.d))
  const items = photos.map((p) => p.item), moments: Moment[] = []
  items.forEach(({ id, d, t, t2, conf }, i) => {
    if (i && items[i - 1].d === d) moments[moments.length - 1].to++
    else moments.push({ id: 'm' + i, from: i, to: i + 1, hero: id, t, t2, conf })
  })
  const pages = Math.ceil(items.length / perPage)
  for (let n = 0; n < pages; n++) {
    signal.throwIfAborted()
    const tiles = photos.slice(n * perPage, (n + 1) * perPage).map(({ tile }, i) => ({
      input: tile, left: i % across * cell, top: Math.floor(i / across) * cell,
    }))
    const sheet = sharp({ create: { width: page, height: page, channels: 3, background: '#000' } })
    await save(`sheet-${n}.jpg`, await sheet.composite(tiles).jpeg({ quality: 92 }).toBuffer())
  }
  const catalog: Catalog = { made: '', items, moments, micro: { page, cell, pages, stamp: '' }, videos: [], people: [], gaps: [] }
  signal.throwIfAborted()
  return { catalog, routes, skipped, skippedFolders, limited }
}
