import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { originals, readOwner } from '../server/paths.ts'
import { destination, publishingTo, template, withConfig } from '../host/publish/settings.ts'

const madeUp = { address: 'https://album.example.test', account: 'a'.repeat(32), bucket: 'demo-files', program: 'demo-viewer' }
let dir: string, file: string
beforeEach(() => {
  const scratch = resolve(import.meta.dirname, '../.context/tmp')
  mkdirSync(scratch, { recursive: true })
  dir = mkdtempSync(join(scratch, 'settings-'))
  file = join(dir, '.env.owner.json')
  return () => rmSync(dir, { recursive: true, force: true })
})

it('uses the checkout’s originals folder unless the environment overrides it', () => {
  expect(originals(dir)).toBe(join(homedir(), 'Pictures/Family Photos/Originals'))
  writeFileSync(file, '{}')
  expect(originals(dir)).toBe(join(homedir(), 'Pictures/Family Photos/Originals'))
  writeFileSync(file, JSON.stringify({ originals: null }))
  expect(() => originals(dir)).toThrow(/FAMILY_ORIGINALS/)
  writeFileSync(file, JSON.stringify({ originals: '~/example' }))
  expect(originals(dir)).toBe(join(homedir(), 'example'))
  writeFileSync(file, '{')
  expect(originals(dir, dir)).toBe(dir)
  expect(() => readOwner(dir)).toThrow(/JSON/)
})

it('keeps local jobs independent of any owner settings', () => {
  writeFileSync(file, '{')
  const local = 'http://127.0.0.1:8787/store demo id key'
  expect(publishingTo('publish', true, false, local, dir)).toBeNull()
  expect(publishingTo('publish', true, true, undefined, dir)).toBeNull()
  expect(publishingTo('convert', true, false, undefined, dir)).toBeNull()
  expect(() => publishingTo('publish', false, false, local, dir)).toThrow(/local/)
  expect(() => publishingTo('publish', true, false, 'http://127.0.0.1:80@example.test/store', dir)).toThrow(/local/)
})

it('requires a complete destination before any remote job, including a page preview', () => {
  for (const job of ['publish', 'setup', 'deploy', 'password', 'page', 'down', 'up', 'check', 'clear']) {
    expect(() => publishingTo(job, true, job === 'page', undefined, dir)).toThrow(/owner/)
  }
  for (const key of Object.keys(madeUp)) expect(() => destination({ ...madeUp, [key]: '' })).toThrow(/owner/)
  for (const bad of [{ address: 'http://example.test' }, { address: madeUp.address + '/path' }, { account: 'x'.repeat(32) }, { bucket: 'wrong/' }, { program: '--help' }]) {
    expect(() => destination({ ...madeUp, ...bad })).toThrow(/owner/)
  }
})

it('keeps the template’s relative paths and removes the private config even on failure', () => {
  writeFileSync(file, JSON.stringify(madeUp))
  const to = publishingTo('publish', false, false, undefined, dir)!
  expect(to).toEqual(madeUp)
  const src = join(dir, 'wrangler.jsonc')
  copyFileSync(resolve(import.meta.dirname, '../host/wrangler.jsonc'), src)
  const base = template(src)
  expect(base.account_id).toBeUndefined()
  expect(base.routes).toBeUndefined()
  let temp = ''
  expect(() => withConfig(src, to, (path) => {
    temp = path
    expect(dirname(path)).toBe(dir)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      ...base, account_id: madeUp.account, name: madeUp.program, vars: { ADDRESS: madeUp.address },
      routes: [{ custom_domain: true, pattern: 'album.example.test' }],
      r2_buckets: [{ binding: 'FILES', bucket_name: madeUp.bucket }],
    })
    throw new Error('test failure')
  })).toThrow('test failure')
  expect(existsSync(temp)).toBe(false)
  expect(template(src)).toEqual(base)
})
