// Saving the photo you're looking at: the file, what it's called, and how it gets to you.
import type { Catalog, Item } from '../core/types.ts'
import { mediaUrl } from '../core/catalog.ts'
import { yearOf } from '../core/time.ts'
import { shut, signedIn } from '../core/shut.ts'
import { isJpeg, onlyPicture } from '../core/jpeg.ts'
import { filed, onlyYear, tellsAge, titleOf } from './groups.ts'

/** Only what the site already shows: the year of its album, and its title. A birthday says only its year, and a guess says it's one. */
export function nameOf(cat: Catalog, it: Item, i: number): string {
  if (!it.d) return 'Unknown date.jpg'
  const m = cat.moments.find((m) => i >= m.from && i < m.to), year = (m && filed(cat.moments).get(m.id)) ?? yearOf((it.t + it.t2) / 2), title = titleOf(cat, it, i)
  if (onlyYear(title) || tellsAge(title)) return `${year}.jpg`
  const about = it.conf <= 2 || yearOf(it.t) !== yearOf(it.t2) ? 'About ' : ''
  // What a phone or a computer won't have in a file's name, and nothing so long that it's cut for us.
  let words = title.normalize('NFC').replace(/\s+/g, ' ').replace(/\s*[/\\|]\s*/g, '-').replace(/\s*:\s*/g, ' - ').replace(/["*?<>]|\p{C}/gu, '').replace(/\s+/g, ' ').trim()
  if (words.length > 80) words = words.slice(0, 81).replace(/\s+\S*$/, '').slice(0, 80)
  return `${`${about}${year} ${words}`.replace(/[\s.]+$/, '')}.jpg`
}

/** An iPhone or an iPad, whichever browser it's in. An iPad says it's a Mac, and so does an iPhone asked for the desktop site, but no Mac has a touch screen. */
const byApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)
/** Only those hand the photo to their share sheet, where Save Image is. Everything else downloads: an Android's sheet often has no way to save to the phone. */
export const shares = () => byApple() && !!navigator.canShare?.({ files: [new File([new Uint8Array(1)], 'photo.jpg', { type: 'image/jpeg' })] })

/** The photo as it's shown, in the best this copy of the site has, with nothing in it but the picture. */
export async function fetchPhoto(it: Item, name: string, stop = new AbortController()): Promise<File> {
  const late = setTimeout(() => stop.abort(), 90_000)
  try { return await cleaned(it, name, await fetch(mediaUrl(it, 'l'), { signal: stop.signal })) } finally { clearTimeout(late) }
}
async function cleaned(it: Item, name: string, res: Response): Promise<File> {
  shut(res.status)
  if (!res.ok) throw new Error(String(res.status))
  const bytes = new Uint8Array(await res.arrayBuffer()), turned = it.rot ?? 0
  let parts: BlobPart[] | null = null
  if (isJpeg(bytes)) try { parts = onlyPicture(bytes, turned) } catch { /* An odd one the browser can still show, so it's drawn again. */ }
  return new File(parts ?? [await drawn(new Blob([bytes], { type: res.headers.get('content-type') ?? '' }), turned)], name, { type: 'image/jpeg' })
}
/** Anything else becomes a JPEG, turned the way it's shown. */
async function drawn(file: Blob, turned: number): Promise<Blob> {
  const src = await createImageBitmap(file), side = turned % 180 !== 0
  // A phone's canvas comes out empty past 16 megapixels.
  const k = Math.min(1, Math.sqrt((byApple() || matchMedia('(pointer: coarse)').matches ? 16e6 : 200e6) / (src.width * src.height))), w = Math.round(src.width * k), h = Math.round(src.height * k)
  const c = new OffscreenCanvas(side ? h : w, side ? w : h), g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.translate(c.width / 2, c.height / 2)
  g.rotate((turned * Math.PI) / 180)
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, -w / 2, -h / 2, w, h)
  src.close()
  const made = await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })
  c.width = c.height = 1
  return new Blob(onlyPicture(new Uint8Array(await made.arrayBuffer())), { type: 'image/jpeg' })
}

/** An iPhone opens its share sheet only right after a tap, so the open photo's file is made ready before one. It's let go as soon as another opens or this one closes. */
export class Ready {
  private now: { key: string; file: Promise<File>; stop: AbortController } | null = null
  get(it: Item, name: string): Promise<File> {
    const key = `${it.id} ${name}`
    if (this.now?.key === key) return this.now.file
    this.drop()
    const stop = new AbortController(), mine = { key, stop, file: fetchPhoto(it, name, stop) }
    // One that didn't come is asked for again by the next tap.
    mine.file.catch(() => { if (this.now === mine) this.now = null })
    this.now = mine
    return mine.file
  }
  drop() { this.now?.stop.abort(); this.now = null }
}

/** saved: it's in Downloads. shared: the sheet did something with it. closed: they changed their mind. again: too long after the tap, so it needs another. */
export type Went = 'saved' | 'shared' | 'closed' | 'again'
export function download(file: File): Went {
  const a = document.createElement('a'), url = URL.createObjectURL(file)
  a.href = url
  a.download = file.name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'saved'
}
/** `asked` is a tap that already came too late once. Told no twice, it isn't the wait: this phone won't share, so it downloads. */
export async function share(file: File, asked = false): Promise<Went> {
  try { await navigator.share({ files: [file] }); return 'shared' } catch (e) {
    const why = (e as DOMException).name
    if (why === 'AbortError' || why === 'InvalidStateError') return 'closed'
    if (why === 'NotAllowedError' && !asked) return 'again'
    return download(file)
  }
}
/** Nobody gets a file, not even one that's ready, once their sign-in has ended. */
export async function letIn<T>(file: Promise<T>): Promise<T> {
  // The file first, since a slow one can outlast a sign-in.
  const f = await file
  if (!(await signedIn())) throw new Error('401')
  return f
}
