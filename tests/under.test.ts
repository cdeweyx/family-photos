import { afterEach, expect, test, vi } from 'vitest'

/** The page as an iPhone's Safari, or something else, would load it. */
async function on(o: { iphone?: boolean; tab?: boolean; w?: number; h?: number; side?: boolean; screen?: [number, number]; search?: string }) {
  vi.resetModules()
  vi.stubGlobal('location', { search: o.search ?? '' })
  vi.stubGlobal('innerWidth', o.w ?? 390)
  vi.stubGlobal('innerHeight', o.h ?? 700)
  vi.stubGlobal('screen', { width: o.screen?.[0] ?? 390, height: o.screen?.[1] ?? 844 })
  vi.stubGlobal('CSS', { supports: () => o.iphone ?? true })
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('orientation') ? !o.side : o.tab ?? true }))
  return import('../web/src/core/under.ts')
}
afterEach(() => vi.unstubAllGlobals())

test('an iPhone held upright gets room behind its bar, and loses it on its side', async () => {
  expect((await on({})).sink()).toBe(200)
  expect((await on({ w: 844, h: 390, side: true })).sink()).toBe(0)
  expect((await on({ w: 667, h: 331, side: true })).sink()).toBe(0)
})
test('a keyboard that leaves a wide window changes nothing', async () => {
  expect((await on({ w: 390, h: 340 })).sink()).toBe(200)
})
test('nothing changes on a computer, an iPad, another phone or the Home Screen', async () => {
  for (const o of [{ iphone: false }, { w: 820, h: 1100, screen: [820, 1180] as [number, number] }, { w: 375, h: 1100, screen: [820, 1180] as [number, number] }, { w: 1133, h: 650, side: true, screen: [744, 1133] as [number, number] }, { tab: false }]) {
    const { sink, IPHONE } = await on(o)
    expect([sink(), IPHONE]).toEqual([0, false])
  }
})
/** What the page does about a scroll or a finger, given where it is. */
async function page(o: { scrollY?: number; typing?: boolean; scale?: number; offsetTop?: number }) {
  const { lengthen } = await on({}), heard: Record<string, ((e?: unknown) => void)[]> = {}, scrollTo = vi.fn(), has = new Set<string>()
  const hear = (type: string, f: () => void) => void (heard[type] ??= []).push(f)
  const eye = { scale: o.scale ?? 1, offsetTop: o.offsetTop ?? 0, addEventListener: hear }
  vi.stubGlobal('window', { visualViewport: eye })
  vi.stubGlobal('document', { documentElement: { classList: { add: (c: string) => has.add(c), remove: (c: string) => has.delete(c) }, style: { setProperty() {} } }, activeElement: { matches: () => !!o.typing } })
  vi.stubGlobal('history', {})
  vi.stubGlobal('scrollY', o.scrollY ?? 0)
  vi.stubGlobal('scrollTo', scrollTo)
  vi.stubGlobal('addEventListener', hear)
  lengthen()
  const drag = (on: string, fingers = 1) => { const preventDefault = vi.fn(); heard.touchmove[0]({ cancelable: true, touches: { length: fingers }, target: { closest: () => (on === 'room' ? null : {}) }, preventDefault }); return preventDefault.mock.calls.length > 0 }
  const type = () => heard.focusin[0]({ target: { matches: () => true } })
  return { fire: (type: string) => heard[type].forEach((f) => f()), scrollTo, drag, type, has }
}
test('the page goes back to its top after a scroll, a turn or the keyboard', async () => {
  for (const [type, o] of [['scroll', { scrollY: 40 }], ['resize', { scrollY: 40 }], ['resize', { offsetTop: 120 }]] as const) {
    const p = await page(o)
    p.fire(type)
    expect(p.scrollTo).toHaveBeenCalledWith(0, 0)
  }
})
test("it's left alone while you type or while you're zoomed in", async () => {
  for (const o of [{ scrollY: 40, typing: true }, { scrollY: 40, scale: 2 }, {}]) {
    const p = await page(o)
    p.fire('scroll')
    expect(p.scrollTo).not.toHaveBeenCalled()
  }
})
test('the room stays with the controls while you type, until the page is back at its top', async () => {
  for (const typing of [true, false]) {
    const p = await page({ scrollY: 40, typing })
    p.type()
    p.fire('scroll')
    expect(p.has.has('typing')).toBe(typing)
  }
})
test('a finger never drags the page, except along the small albums or when zoomed in', async () => {
  const p = await page({})
  expect([p.drag('room'), p.drag('little'), p.drag('room', 2), (await page({ scale: 2 })).drag('room')]).toEqual([true, false, false, false])
})
test('the third way leaves the strip to Safari', async () => {
  expect((await on({ search: '?seam=2' })).sink()).toBe(200)
  expect((await on({ search: '?seam=3' })).sink()).toBe(0)
})
