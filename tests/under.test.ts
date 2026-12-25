import { afterEach, expect, test, vi } from 'vitest'

/** The page as an iPhone's Safari, or something else, would load it. */
async function on(o: { iphone?: boolean; tab?: boolean; w?: number; h?: number; search?: string }) {
  vi.resetModules()
  vi.stubGlobal('location', { search: o.search ?? '' })
  vi.stubGlobal('innerWidth', o.w ?? 390)
  vi.stubGlobal('innerHeight', o.h ?? 700)
  vi.stubGlobal('CSS', { supports: () => o.iphone ?? true })
  vi.stubGlobal('matchMedia', () => ({ matches: o.tab ?? true }))
  return import('../web/src/core/under.ts')
}
afterEach(() => vi.unstubAllGlobals())

test('an iPhone held upright gets room behind its bar, and loses it on its side', async () => {
  const { sink } = await on({})
  expect(sink()).toBe(200)
  expect(sink(844, 390)).toBe(0)
  expect(sink(390, 700)).toBe(200)
})
test('nothing changes on a computer, an iPad, another phone or the Home Screen', async () => {
  for (const o of [{ iphone: false }, { w: 820, h: 1100 }, { tab: false }]) {
    const { sink, IPHONE } = await on(o)
    expect([sink(), sink(390, 700), IPHONE]).toEqual([0, 0, false])
  }
})
test('the third way leaves the strip to Safari', async () => {
  expect((await on({ search: '?seam=2' })).sink()).toBe(200)
  expect((await on({ search: '?seam=3' })).sink()).toBe(0)
})
