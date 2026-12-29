import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { readArtwork } from '../demo/artwork.ts'
import { assets } from '../demo/catalog.ts'
import scenes from '../demo/manifest.json' with { type: 'json' }

// Feed the executable hook raw staged records without changing the developer's index.
mkdirSync('.context/tmp', { recursive: true })
const dir = mkdtempSync('.context/tmp/hook-')
afterAll(() => rmSync(dir, { recursive: true }))
writeFileSync(join(dir, 'git'), `#!/bin/sh
case "$*" in
  *--cached*--raw*--no-renames*--diff-filter=AMT*-z*) cat "$INDEX" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 })

function check(records: string) {
  const index = join(dir, 'index')
  writeFileSync(index, records)
  return spawnSync('.githooks/pre-commit', [], {
    env: { ...process.env, PATH: dir + ':' + process.env.PATH, INDEX: index }, encoding: 'utf8',
  })
}

const zero = '0'.repeat(40)
const record = (path: string, id: string, mode = '100644') =>
  `:000000 ${mode} ${zero} ${id} A\0${path}\0`
const paths = assets(scenes).map(name => 'demo/media/' + name)
const ids = execFileSync('git', ['hash-object', '--no-filters', '--', ...paths], { encoding: 'utf8' }).trim().split('\n')

it('accepts the approved fictional bytes and unrelated source changes', () => {
  expect(scenes.filter(s => !s.duration)).toHaveLength(38)
  expect(scenes.filter(s => s.duration)).toHaveLength(5)
  expect(new Set(ids).size).toBe(paths.length)
  const result = check(paths.map((path, i) => record(path, ids[i])).join('') + record('web/src/index.ts', zero))
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
})

it('allows only the reviewed README images at their exact paths', () => {
  for (const path of ['docs/readme/cover.webp', 'docs/readme/viewer.webp']) {
    const id = execFileSync('git', ['hash-object', '--no-filters', '--', path], { encoding: 'utf8' }).trim()
    expect(check(record(path, id)).status).toBe(0)
    expect(check(record(path, ids[0])).status).toBe(1)
    expect(check(record('docs/readme/other.webp', id)).status).toBe(1)
  }
})

it('checks the bytes the demo will export, even when an approved file was changed locally', async () => {
  const root = realpathSync(dir)
  mkdirSync(join(root, 'media'))
  const original = realpathSync('demo')
  const bytes = await readArtwork(original, 'bath.jpg')
  bytes[bytes.length - 1] ^= 1
  writeFileSync(join(root, 'media/bath.jpg'), bytes)
  await expect(readArtwork(root, 'bath.jpg')).rejects.toThrow('Unapproved demo media bytes')
  await expect(readArtwork(root, '../media/bath.jpg')).rejects.toThrow('Unapproved demo media path')
  symlinkSync(join(original, 'media/band.mp4'), join(root, 'media/band.mp4'))
  await expect(readArtwork(root, 'band.mp4')).rejects.toThrow('Refusing linked')
})

it('checks the index even with clean files on disk and rejects swaps, symlinks and renames', () => {
  const clip = paths.findIndex(path => path.endsWith('.mp4'))
  const result = check(`:100644 100644 ${ids[clip]} ${'f'.repeat(40)} M\0${paths[clip]}\0` +
    record(paths[0], ids[1]) + record(paths[1], ids[1], '120000') +
    record('demo/media/renamed.bin', ids[0]) + record(paths[0].toUpperCase(), ids[0]))
  expect(result.status).toBe(1)
  for (const path of [paths[clip], paths[0], paths[1], 'demo/media/renamed.bin', paths[0].toUpperCase()]) {
    expect(result.stderr).toContain(JSON.stringify(path))
  }
})

it('keeps blocking protected paths with mixed case, tabs and newlines', () => {
  const blocked = ['photo.JpEg', 'film.MOV', 'copy.catalog.JSON', 'a\nb.MP4', 'dir/MeDia/\tfile', 'library/a.txt', 'site/a', 'host/built/b']
  const result = check(blocked.map(path => record(path, ids[0])).join(''))
  expect(result.status).toBe(1)
  for (const path of blocked) expect(result.stderr).toContain(JSON.stringify(path))
})
