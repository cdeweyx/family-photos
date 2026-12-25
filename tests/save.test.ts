// Saving a photo: what the file is called, what's inside it, and how it gets to you. Everything here is made up.
import { afterEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import type { Catalog, Item } from '../web/src/core/types.ts'
import { onlyPicture } from '../web/src/core/jpeg.ts'
import { download, fetchPhoto, letIn, nameOf, Ready, share, shares } from '../web/src/river/keep.ts'
import { bare, parts } from '../host/publish/jpeg.ts'
import { spanOf } from '../shared/apply.ts'

const photo = (more: Partial<Item> = {}): Item => { const d = more.d ?? '1974-10', [t, t2] = spanOf(d); return { id: 'p0123456789', k: 'p', w: 60, h: 40, d, t, t2, conf: 4, ev: [], q: 0.5, c: '888888', src: 'Secret Folder/IMG_0042.jpg', ...more } }
const named = (title: string | undefined, more: Partial<Item> = {}) => {
  const it = photo(more), cat = { items: [it], moments: [{ id: 'Secret Folder|x', from: 0, to: 1, hero: it.id, t: it.t, t2: it.t2, conf: it.conf, title }], people: [] } as unknown as Catalog
  return nameOf(cat, it, 0)
}
/** Some of what a camera, a phone or a program might write into a photo. The left half is red and the right half is blue. */
const camera = (orientation = 1, w = 60, h = 40) => sharp({ create: { width: w, height: h, channels: 3, background: '#0000ff' } })
  .composite([{ input: { create: { width: w / 2, height: h, channels: 3, background: '#ff0000' } }, left: 0, top: 0 }])
  .withMetadata({ orientation }).withExifMerge({ IFD0: { Make: 'Madeup Camera', Artist: 'Juniper Vale', DateTime: '1974:10:09 08:07:06' }, IFD2: { BodySerialNumber: 'SERIAL-12345', DateTimeOriginal: '1974:10:09 08:07:06' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '45/1 30/1 0/1' } })
  .jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer()
const part = (kind: number, s: string) => Buffer.concat([Buffer.from([0xff, kind, 0, s.length + 2]), Buffer.from(s)])
/** A comment, a second set of details, and a film stuck on the end. */
const stuffed = (f: Buffer) => Buffer.concat([f.subarray(0, 2), part(0xfe, 'IMG_0042.jpg'), part(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x>IMG_0042</x>'), part(0xed, 'Photoshop 3.0\0Juniper Vale'), f.subarray(2), Buffer.from('hidden film')])
const cleaned = (f: Buffer, turned = 0) => Buffer.concat(onlyPicture(new Uint8Array(f), turned))
const SECRETS = /SERIAL|Juniper|Madeup|1974|IMG_0042|adobe\.com|Photoshop|hidden film/

describe('what a saved photo is called', () => {
  it('is its year and its title', () => expect(named('Kites on the Hill')).toBe('1974 Kites on the Hill.jpg'))
  it('is only its year when it has no title', () => expect(named(undefined)).toBe('1974.jpg'))
  it('never says the day or the month', () => expect(named('Kites', { d: '1974-10-09T08:07:06' })).toBe('1974 Kites.jpg'))
  it('says only the year for a birthday, or anything that tells an age', () => { for (const t of ["Juniper's 4th Birthday", 'Blowing Out 4 Candles', 'Juniper Turns Four', 'The Cake']) expect(named(t, { d: '1990-05-19', conf: 5 })).toBe('1990.jpg') })
  it('says when the year is a guess', () => { expect(named('Kites', { conf: 1 })).toBe('About 1974 Kites.jpg'); expect(named('Kites', { d: '1971/1976', conf: 3 })).toMatch(/^About 197\d Kites\.jpg$/) })
  it('has nothing in it a phone or a computer would refuse', () => {
    expect(named('Us / Them: "Who?" <The> *Big* | Game.')).toBe('1974 Us-Them - Who The Big-Game.jpg')
    expect(named('../../etc/passwd')).toBe('1974 ..-..-etc-passwd.jpg')
    expect(named('Two\nLines\u202e\u0000 Here')).toBe('1974 Two Lines Here.jpg')
  })
  it('keeps accents, and stops at a whole word when a title is very long', () => {
    expect(named('Café in Québec')).toBe('1974 Café in Québec.jpg')
    const long = named('A very long afternoon '.repeat(12))
    expect(long.length).toBeLessThan(92); expect(long).toMatch(/ (A|very|long|afternoon)\.jpg$/)
    expect(named('x'.repeat(300)).length).toBeLessThan(92)
  })
  it("never has the site's own id, its folder or its first name", () => expect(named('Kites')).not.toMatch(/p0123|Secret|IMG/))
})

describe("what's inside it", () => {
  it('is only the picture, and exactly the same one', async () => {
    const from = stuffed(await camera()), to = cleaned(from), m = await sharp(to).metadata()
    for (const s of ['SERIAL', 'Juniper', 'Madeup', '1974', 'IMG_0042', 'hidden film']) expect(from.toString('latin1')).toContain(s)
    expect(to.toString('latin1')).not.toMatch(SECRETS)
    expect([m.format, m.exif, m.xmp, m.iptc]).toEqual(['jpeg', undefined, undefined, undefined])
    expect((await sharp(to).raw().toBuffer()).equals(await sharp(from).raw().toBuffer())).toBe(true)
  })
  it('is what the publisher makes of the same file', async () => { const f = stuffed(await camera()); expect(cleaned(f).equals(bare(f))).toBe(true) })
  it('keeps the color profile', async () => {
    const f = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#e04020' } }).withIccProfile('p3').jpeg().toBuffer(), icc = (await sharp(f).metadata()).icc!
    expect(icc.length).toBeGreaterThan(100); expect((await sharp(cleaned(f)).metadata()).icc!.equals(icc)).toBe(true)
  })
  it('works for one that loads in steps', async () => { const f = await sharp(await camera()).jpeg({ progressive: true }).toBuffer(); expect((await sharp(cleaned(f)).raw().toBuffer()).equals(await sharp(f).raw().toBuffer())).toBe(true) })
  it('is the right way up, however the camera was held and however the site turns it', async () => {
    for (let way = 1; way <= 8; way++) for (const turned of [0, 90, 180, 270]) {
      const f = await camera(way), say = `lying ${way}, turned ${turned}`
      expect((await sharp(f).metadata()).orientation, say).toBe(way)
      const shown = await sharp(await sharp(f).autoOrient().png().toBuffer()).rotate(turned).raw().toBuffer({ resolveWithObject: true })
      const saved = cleaned(f, turned), got = await sharp(saved).autoOrient().raw().toBuffer({ resolveWithObject: true })
      expect([got.info.width, got.info.height], say).toEqual([shown.info.width, shown.info.height])
      expect(got.data.every((v, i) => Math.abs(v - shown.data[i]) < 3), say).toBe(true)
      expect(saved.toString('latin1'), say).not.toMatch(SECRETS)
      // Which way up it goes is all it says, and only when it has to.
      const said = (await sharp(saved).metadata()).exif
      expect(parts(saved).filter((p) => p === 0xe1).length, say).toBe(said ? 1 : 0)
      if (said) expect(said.length, say).toBe(32)
    }
  })
  it('reads which way up it goes from either kind of camera, and from one that breaks off', async () => {
    const f = await camera(), exif = (b: number[]) => Buffer.concat([f.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, b.length + 8]), Buffer.from('Exif\0\0'), Buffer.from(b), f.subarray(2)])
    const little = exif([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0])
    expect((await sharp(cleaned(little)).metadata()).orientation).toBe(6)
    for (const b of [[], [0x49], [0x4d, 0x4d, 0, 0x2a, 0, 0, 9, 9]]) expect((await sharp(cleaned(exif(b))).metadata()).exif).toBeUndefined()
  })
  it("won't take anything it doesn't know along", async () => { const f = await camera(), odd = Buffer.concat([f.subarray(0, 2), part(0xf5, 'Juniper Vale'), part(0x50, 'SERIAL-12345'), f.subarray(2)]); expect(cleaned(odd).equals(cleaned(f))).toBe(true) })
  it("won't take one with no picture in it, or something else", async () => {
    const f = await camera()
    for (const bad of [Buffer.from('<html>'), f.subarray(0, 200), f.subarray(0, 2)]) expect(() => cleaned(bad)).toThrow()
  })
})

const answer = (body: BodyInit | null, type = 'image/jpeg', status = 200) => new Response(body, { status, headers: { 'content-type': type } })
afterEach(() => vi.unstubAllGlobals())

describe('getting the file', () => {
  it('asks for the largest the site has: the restored one when there is one', async () => {
    const asked: string[] = [], f = new Uint8Array(await camera())
    vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return answer(f) })
    await fetchPhoto(photo({ r: 1, z: 'abcdef012345' }), 'a.jpg'); const file = await fetchPhoto(photo(), '1974 Kites.jpg')
    expect(asked).toEqual(['/lib/media/r/l/p0123456789.jpg?z=abcdef012345', '/original/p0123456789'])
    expect([file.name, file.type]).toEqual(['1974 Kites.jpg', 'image/jpeg'])
    expect(Buffer.from(await file.arrayBuffer()).toString('latin1')).not.toMatch(SECRETS)
  })
  it('makes a JPEG of any other kind, turned the way it shows', async () => {
    const made = new Uint8Array(await camera()), calls: unknown[] = []
    const pen = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? ((...a: unknown[]) => calls.push([k, ...a])), set: (o, k: string, v) => { o[k] = v; return true } })
    vi.stubGlobal('matchMedia', () => ({ matches: false })); vi.stubGlobal('navigator', { userAgent: '', platform: 'MacIntel', maxTouchPoints: 0 })
    vi.stubGlobal('fetch', async () => answer(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png'))
    vi.stubGlobal('createImageBitmap', async () => ({ width: 60, height: 40, close() {} }))
    vi.stubGlobal('OffscreenCanvas', class { width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; calls.push(['size', w, h]) } getContext() { return pen } async convertToBlob(o: unknown) { calls.push(['as', o]); return new Blob([made], { type: 'image/jpeg' }) } })
    const file = await fetchPhoto(photo({ rot: 90 }), 'a.jpg'), b = Buffer.from(await file.arrayBuffer())
    expect(calls).toContainEqual(['size', 40, 60]); expect(calls).toContainEqual(['rotate', Math.PI / 2]); expect(calls).toContainEqual(['as', { type: 'image/jpeg', quality: 0.95 }])
    expect((await sharp(b).metadata()).format).toBe('jpeg'); expect(b.toString('latin1')).not.toMatch(SECRETS)
  })
  it("keeps a phone's or a tablet's canvas under 16 megapixels", async () => {
    const made = new Uint8Array(await camera()); let size = 0
    vi.stubGlobal('fetch', async () => answer(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png'))
    vi.stubGlobal('createImageBitmap', async () => ({ width: 8000, height: 6000, close() {} }))
    vi.stubGlobal('OffscreenCanvas', class { constructor(w: number, h: number) { size = w * h } getContext() { return new Proxy({}, { get: () => () => {}, set: () => true }) } async convertToBlob() { return new Blob([made], { type: 'image/jpeg' }) } })
    const on = async (platform: string, maxTouchPoints: number, coarse: boolean) => { vi.stubGlobal('navigator', { userAgent: '', platform, maxTouchPoints }); vi.stubGlobal('matchMedia', () => ({ matches: coarse })); await fetchPhoto(photo(), 'a.jpg'); return size }
    expect(await on('Linux armv81', 5, true), 'an Android').toBeLessThanOrEqual(16.01e6)
    expect(await on('MacIntel', 5, false), 'an iPad with a mouse, saying it is a Mac').toBeLessThanOrEqual(16.01e6)
    expect(await on('MacIntel', 0, false), 'a Mac').toBe(48e6)
  })
  it('gives nothing when it was refused, or the sign-in has ended', async () => {
    vi.stubGlobal('location', { reload: vi.fn() }); vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {} })
    vi.stubGlobal('fetch', async () => answer('Not here', 'text/plain', 404)); await expect(fetchPhoto(photo(), 'a.jpg')).rejects.toThrow()
    // Even one that was ready beforehand.
    vi.stubGlobal('fetch', async () => answer(null, 'text/plain', 401)); await expect(letIn(Promise.resolve('a file'))).rejects.toThrow('401')
    for (const status of [403, 429, 500, 502, 503]) { vi.stubGlobal('fetch', async () => answer(null, 'text/plain', status)); await expect(letIn(Promise.resolve('a file')), String(status)).rejects.toThrow() }
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline') }); await expect(letIn(Promise.resolve('a file'))).rejects.toThrow()
    vi.stubGlobal('fetch', async () => answer(null)); await expect(letIn(Promise.resolve('a file'))).resolves.toBe('a file')
  })
  it("asks about the sign-in once the file is here, since a slow one can outlast it", async () => {
    let come = (_: string) => {}, asked = 0
    vi.stubGlobal('fetch', async () => { asked++; return answer(null) })
    const got = letIn(new Promise<string>((r) => (come = r))); await Promise.resolve(); expect(asked).toBe(0)
    come('a file'); expect(await got).toBe('a file'); expect(asked).toBe(1)
  })
  it('keeps one ready, asks for it once, and lets it go', async () => {
    const f = new Uint8Array(await camera()); let n = 0, stopped = 0, broken = false
    vi.stubGlobal('fetch', async (_: string, o: RequestInit) => { n++; o.signal!.addEventListener('abort', () => stopped++); if (broken) throw new TypeError('offline'); return answer(f) })
    const r = new Ready(), a = r.get(photo(), 'a.jpg')
    expect(r.get(photo(), 'a.jpg')).toBe(a); await a; expect(n).toBe(1)
    await r.get(photo({ id: 'p1111111111' }), 'b.jpg'); expect([n, stopped]).toEqual([2, 1])
    r.drop(); expect(stopped).toBe(2)
    broken = true; await expect(r.get(photo(), 'a.jpg')).rejects.toThrow()
    broken = false; await expect(r.get(photo(), 'a.jpg')).resolves.toBeInstanceOf(File)
  })
})

describe('how it gets to you', () => {
  const file = new File(['x'], '1974 Kites.jpg', { type: 'image/jpeg' }), clicks: { download: string }[] = []
  const page = () => { clicks.length = 0; vi.stubGlobal('document', { body: { append() {} }, createElement: () => { const a = { download: '', href: '', click: () => clicks.push(a), remove() {} }; return a } }) }
  const no = (name: string) => vi.stubGlobal('navigator', { share: async () => { throw new DOMException('', name) } })
  it('goes to the share sheet only on an iPhone or an iPad that takes files', () => {
    const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', takes = { canShare: () => true }
    const on = (userAgent: string, platform: string, maxTouchPoints: number, more: object = takes) => { vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints, ...more }); return shares() }
    const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1', ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'
    expect(on(IPHONE, 'iPhone', 5), 'an iPhone').toBe(true)
    expect(on(IPHONE.replace('Version/26.0', 'CriOS/143.0.0.0'), 'iPhone', 5), 'Chrome on an iPhone').toBe(true)
    expect(on(IPHONE.replace('iPhone;', 'iPad;'), 'iPad', 5), 'an iPad that says so').toBe(true)
    expect(on(MAC, 'MacIntel', 5), 'an iPad that says it is a Mac').toBe(true)
    expect(on(MAC, 'MacIntel', 0), 'a Mac').toBe(false)
    expect(on(ANDROID, 'Linux armv81', 5), 'an Android').toBe(false)
    expect(on('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 'Linux armv81', 5), 'an Android asked for the desktop site').toBe(false)
    expect(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 'Win32', 10), 'a Windows tablet').toBe(false)
    expect(on(IPHONE, 'iPhone', 5, {}), 'one too old to share').toBe(false); expect(on(IPHONE, 'iPhone', 5, { canShare: () => false }), 'one that takes no files').toBe(false)
  })
  it('says it was shared, and that closing the sheet is nothing', async () => {
    const given: unknown[] = []
    vi.stubGlobal('navigator', { share: async (x: unknown) => { given.push(x) } }); expect(await share(file)).toBe('shared'); expect(given).toEqual([{ files: [file] }])
    no('AbortError'); expect(await share(file)).toBe('closed')
    no('InvalidStateError'); expect(await share(file)).toBe('closed')
  })
  it('asks for one more tap when the wait was too long, then downloads', async () => { page(); no('NotAllowedError'); expect(await share(file)).toBe('again'); expect(clicks).toEqual([]); expect(await share(file, true)).toBe('saved'); expect(clicks[0].download).toBe('1974 Kites.jpg') })
  it("downloads when the sheet won't take it", async () => { page(); no('DataError'); expect(await share(file)).toBe('saved'); expect(clicks.length).toBe(1) })
  it('downloads by its friendly name', () => { page(); expect(download(file)).toBe('saved'); expect(clicks[0].download).toBe('1974 Kites.jpg') })
})
