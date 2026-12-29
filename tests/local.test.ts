import { mkdir, mkdtemp, opendir, readFile, readdir, rm, rmdir, stat, symlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { basename, join, resolve } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { collect } from '../scripts/photos-library.ts'
import { serve, withScratch } from '../scripts/photos.ts'
import { applyEdits } from '../shared/apply.ts'
import { timeline, when } from '../web/src/river/groups.ts'
import { buildIndex, find } from '../web/src/river/find.ts'
import { available } from '../web/src/river/binding.ts'
import { nameOf } from '../web/src/river/keep.ts'

vi.mock('node:fs/promises', async (load) => {
  const fs = await load<typeof import('node:fs/promises')>()
  return { ...fs, opendir: vi.fn(fs.opendir), rm: vi.fn(fs.rm) }
})

const tmp = resolve('.context/tmp')
let dir: string
beforeEach(async () => {
  await mkdir(tmp, { recursive: true })
  dir = await mkdtemp(join(tmp, 'synthetic-'))
})
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

function jpeg(date?: string) {
  const photo = sharp({ create: { width: 32, height: 20, channels: 3, background: '#cc4422' } })
  if (date) photo.withExif({ IFD2: { DateTimeOriginal: date } })
  return photo.jpeg().toBuffer()
}
const signal = () => new AbortController().signal

describe('local photo command', () => {
  it('keeps undated photos together before the earliest year, including 1895 and the epoch', async () => {
    await writeFile(join(dir, 'a.jpg'), await jpeg('1900:01:01 00:00:00'))
    await writeFile(join(dir, 'b.jpg'), await jpeg())
    await writeFile(join(dir, 'c.jpg'), await jpeg('1895:03:01 01:02:03'))
    await writeFile(join(dir, 'd.jpg'), await jpeg())
    await withScratch(dir, async (folder, scratch) => {
      const { catalog } = await collect(folder, scratch, signal())
      const shown = applyEdits(catalog, [])
      expect(shown.items.map((i) => i.d)).toEqual(['', '', '1895-03-01', '1900-01-01'])
      expect(timeline(shown).map((g) => g.band)).toEqual(['Unknown date', '1895', '1900'])
      const ix = buildIndex(shown)
      expect([...find(ix, '1895')]).toEqual([2])
      expect([...find(ix, '1890s')]).toEqual([2])
      expect([...find(ix, '1900')]).toEqual([3])
    })
  })

  it('skips inaccessible and disappearing subfolders but fails on an unreadable root', async () => {
    await mkdir(join(dir, 'one'))
    await mkdir(join(dir, 'two'))
    await writeFile(join(dir, 'photo.jpg'), await jpeg())
    await withScratch(dir, async (folder, scratch) => {
      const denied = Object.assign(new Error(), { code: 'EACCES' })
      vi.mocked(opendir).mockResolvedValueOnce(await opendir(folder))
        .mockRejectedValueOnce(denied).mockRejectedValueOnce(Object.assign(new Error(), { code: 'ENOENT' }))
      const result = await collect(folder, scratch, signal())
      expect(result.catalog.items).toHaveLength(1)
      expect(result.skipped).toBe(0)
      expect(result.skippedFolders).toBe(2)
      vi.mocked(opendir).mockRejectedValueOnce(denied)
      await expect(collect(folder, scratch, signal())).rejects.toBe(denied)
    })
    await withScratch(dir, async (folder, scratch) => {
      const stop = new AbortController()
      vi.mocked(opendir).mockResolvedValueOnce(await opendir(folder)).mockImplementationOnce(async () => {
        stop.abort()
        throw Object.assign(new Error(), { code: 'ENOENT' })
      })
      await expect(collect(folder, scratch, stop.signal)).rejects.toMatchObject({ name: 'AbortError' })
    })
  })

  it('reads nested JPEGs only, preserves originals, strips metadata and never serves names or paths', async () => {
    const photo = await jpeg('2024:02:29 12:00:00')
    await mkdir(join(dir, 'nested'))
    await writeFile(join(dir, 'nested', 'red.JpEg'), photo)
    await writeFile(join(dir, 'red.jPg'), await jpeg())
    await writeFile(join(dir, 'other.jpg'), 'not a JPEG')
    await writeFile(join(dir, 'cut.jpg'), photo.subarray(0, -12))
    await writeFile(join(dir, 'ignored.png'), photo)
    await symlink(join(dir, 'nested'), join(dir, 'alias'), 'dir')
    await symlink(join(dir, 'red.jPg'), join(dir, 'link.jpg'))
    const before = await readdir(dir, { recursive: true })
    let used = ''
    await withScratch(dir, async (folder, scratch) => {
      used = scratch
      const { catalog, routes, skipped } = await collect(folder, scratch, signal())
      expect(skipped).toBe(2)
      expect(catalog.items.map((i) => i.d)).toEqual(['', '2024-02-29'])
      expect(catalog.items[1].ev).toEqual(['EXIF DateTimeOriginal'])
      expect(catalog.items[0]).toMatchObject({ conf: 0, ev: [] })
      expect(JSON.stringify(catalog)).not.toMatch(/red|nested|synthetic|\.jpe?g/i)
      expect(timeline(applyEdits(catalog, [])).map((g) => [g.band, g.gap])).toEqual([['Unknown date', undefined], ['2024', undefined]])
      expect(when('', '')).toBe('Unknown date')
      expect(nameOf(catalog, catalog.items[0], 0)).toBe('Unknown date.jpg')
      expect([...buildIndex(catalog).years.keys()]).toEqual([2024])
      expect(available(catalog)).toEqual({ year: true, person: false, place: false, tradition: false, search: true })
      expect(routes.size).toBe(5)
      for (const path of routes.values()) expect((await sharp(path).metadata()).exif).toBeUndefined()
      const sheet = await sharp(routes.get('/sheet-0.jpg')).metadata()
      expect(sheet).toMatchObject({ width: 1024, height: 1024 })
    })
    await expect(stat(used)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readdir(dir, { recursive: true })).toEqual(before)
    expect(await readFile(join(dir, 'nested', 'red.JpEg'))).toEqual(photo)
  })

  it('does not guess missing dates or accept impossible dates', async () => {
    await withScratch(dir, async (folder, scratch) => {
      expect((await collect(folder, scratch, signal())).catalog.items).toEqual([])
      await writeFile(join(folder, 'a.jpg'), await jpeg('2023:02:29 03:04:05'))
      await writeFile(join(folder, 'b.jpeg'), await jpeg('9999:01:01 01:02:03'))
      const { catalog } = await collect(folder, scratch, signal())
      expect(catalog.items.map((it) => it.d)).toEqual(['', ''])
      expect(catalog.moments).toHaveLength(1)
      expect(available(catalog).search).toBe(false)
    })
  })

  it('reports failed cleanup after cancellation without exposing the source or replacing the abort', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const previous = process.exitCode, stop = AbortSignal.abort()
    let used = ''
    try {
      process.exitCode = 0
      await expect(withScratch(dir, async (folder, scratch) => {
        used = scratch
        vi.mocked(rm).mockRejectedValueOnce(new Error(folder))
        stop.throwIfAborted()
      })).rejects.toBe(stop.reason)
      expect(warn.mock.calls).toEqual([[`Couldn’t remove previews. Delete .context/tmp/${basename(used)} to clear them.`]])
      expect(process.exitCode).toBe(1)
    } finally {
      process.exitCode = previous
      warn.mockRestore()
      if (used) await rmdir(used)
    }
  })

  it('cleans each interrupted run and refuses a folder containing its own scratch', async () => {
    await writeFile(join(dir, 'a.jpg'), await jpeg())
    await expect(withScratch(tmp, async () => {})).rejects.toThrow()
    for (let n = 0; n < 2; n++) {
      let used = ''
      await expect(withScratch(dir, async (folder, scratch) => {
        used = scratch
        await collect(folder, scratch, AbortSignal.abort())
      })).rejects.toMatchObject({ name: 'AbortError' })
      await expect(stat(used)).rejects.toMatchObject({ code: 'ENOENT' })
    }
  })

  it('serves only explicit loopback assets and rejects uploads, other hosts and cross-origin requests', async () => {
    const path = join(dir, 'a.jpg')
    await writeFile(path, await jpeg())
    const session = await serve(new Map([['/p0.jpg', path]]), '{}')
    try {
      const { url } = session
      expect(new URL(url).hostname).toBe('127.0.0.1')
      const index = await fetch(url + 'collection.json')
      expect(await index.json()).toEqual({})
      expect(index.headers.get('cache-control')).toBe('no-store')
      expect((await fetch(url + 'p0.jpg')).status).toBe(200)
      for (const name of ['a.jpg', 'api/edits', 'lib/settings.json', 'p0.jpg?extra', 'original/p0']) {
        expect((await fetch(url + name)).status).toBe(404)
      }
      expect((await fetch(url + 'p0.jpg', { method: 'POST' })).status).toBe(405)
      expect((await fetch(url + 'p0.jpg', { headers: { origin: 'null' } })).status).toBe(403)
      const status = await new Promise((done, fail) => {
        get(url + 'p0.jpg', { headers: { host: 'localhost' } }, (res) => { res.resume(); done(res.statusCode) }).on('error', fail)
      })
      expect(status).toBe(403)
    } finally { await session.close() }
  })
})
