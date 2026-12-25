import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addLine } from '../server/lines.ts'
import { allowed } from '../server/allowed.ts'
import { parseRange } from '../server/range.ts'
import { cleanEdit, isPartialDate } from '../shared/edits.ts'

describe('byte ranges', () => {
  it('serves the parts video players ask for', () => {
    expect(parseRange(undefined, 100)).toBeNull()
    expect(parseRange('bytes=0-', 100)).toEqual([0, 99])
    expect(parseRange('bytes=10-19', 100)).toEqual([10, 19])
    expect(parseRange('bytes=90-500', 100)).toEqual([90, 99])
    expect(parseRange('bytes=-10', 100)).toEqual([90, 99])
  })
  it('refuses what it cannot serve', () => {
    expect(parseRange('bytes=100-', 100)).toBe('bad')
    expect(parseRange('bytes=20-10', 100)).toBe('bad')
    expect(parseRange('bytes=-0', 100)).toBe('bad')
    expect(parseRange('bytes=0-0', 0)).toBe('bad')
  })
})

describe('edits', () => {
  it('knows real dates from impossible ones', () => {
    for (const d of ['1969', '1969-07', '1969-07-20', '2004-02-29']) expect(isPartialDate(d)).toBe(true)
    for (const d of ['69', '1969-13', '1969-02-30', '2003-02-29', '1969-7', '', 1969, null]) expect(isPartialDate(d)).toBe(false)
  })
  it('keeps known fields and drops the rest', () => {
    expect(cleanEdit({ type: 'date', item: 'p0123456789', date: '1969', path: '/etc/passwd' })).toEqual({ type: 'date', item: 'p0123456789', date: '1969' })
    expect(cleanEdit({ type: 'name', group: 'f12', name: '  Someone   New ' })).toEqual({ type: 'name', group: 'f12', name: 'Someone New' })
    expect(cleanEdit({ type: 'story', item: 'p1', story: ' It rained all day. ' })).toEqual({ type: 'story', item: 'p1', story: 'It rained all day.' })
    expect(cleanEdit({ type: 'story', item: 'p1', story: 'One.\r\n\r\n\r\nTwo  more. ' })).toEqual({ type: 'story', item: 'p1', story: 'One.\n\nTwo more.' })
    expect(cleanEdit({ type: 'name', group: 'f12', name: ' ' })).toEqual({ type: 'name', group: 'f12', name: null })
  })
  it('takes a recording only by the name the server gave it', () => {
    const v = { type: 'voice', item: 'p1', voice: '0123456789abcdef.webm', secs: 12.345, keep: true }
    expect(cleanEdit(v)).toEqual({ ...v, secs: 12.3 })
    for (const voice of ['../x.webm', '0123456789abcdef.mp3', '', null]) expect(cleanEdit({ ...v, voice })).toBeNull()
    expect(cleanEdit({ ...v, secs: -1 })).toBeNull()
  })
  it('refuses anything else', () => {
    for (const e of [null, 'x', {}, { type: 'nope' }, { type: 'date', item: '../x', date: '1969' }, { type: 'date', item: 'p1', date: 'soon' }, { type: 'merge', group: 'f1', into: 'f1' }, { type: 'hide', item: 'p1', hidden: 'yes' }]) expect(cleanEdit(e)).toBeNull()
  })
})

describe('the list of changes', () => {
  it('starts a new line after a write that was cut off', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fp-')), 'edits.jsonl')
    addLine(file, { a: 1 })
    addLine(file, { a: 2 })
    writeFileSync(file, readFileSync(file, 'utf8') + '{"a":')
    addLine(file, { a: 3 })
    expect(readFileSync(file, 'utf8').split('\n')).toEqual(['{"a":1}', '{"a":2}', '{"a":', '{"a":3}', ''])
  })
})

describe('what the library gives out', () => {
  it('gives what the page shows', () => {
    for (const f of ['catalog.json', 'settings.json', 'name.svg', 'name-phone.svg', 'media/micro-0.jpg', 'media/s/p0123456789.jpg', 'media/r/l/p0123456789.jpg', 'media/flip/v0123456789-00412.jpg', 'said/v0123456789-00412.json', 'search/search.json', 'search/words.bin']) expect(allowed(f), f).toBe(true)
  })
  it('and nothing else, by any name', () => {
    for (const f of ['', 'edits.jsonl', 'edits-backup-2026-01-01.jsonl', 'files.json', 'search/x.json', 'search-test/queries.json', 'analysis/faces/people.json', 'media/who/f1.jpg', 'media/s/../../edits.jsonl', '../x', 'media/s/', 'said/../catalog.json', 'catalog.json/../edits.jsonl', '/etc/passwd', 'catalog.json\n']) expect(allowed(f), f).toBe(false)
  })
})
