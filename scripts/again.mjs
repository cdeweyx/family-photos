// What people trip over once they've had a look around: a reload, a phone on its side, names in Play, silent films, and a picture with the whole screen. Run it against a scratch library, like walk.mjs:
//   node scripts/again.mjs http://127.0.0.1:1970 [--webkit] [side|reload|play|whole ...] [shots=<folder>]
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
const [url, ...rest] = process.argv.slice(2), shots = rest.find((x) => x.startsWith('shots='))?.slice(6)
if (new URL(url).port === '1969') throw new Error('Not on the real library.')
if (shots) mkdirSync(shots, { recursive: true })
const b = rest.includes('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const parts = rest.filter((x) => /^(side|reload|play|whole)$/.test(x)), on = (x) => !parts.length || parts.includes(x)
let bad = 0, p
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, more) }
const s = (f, x) => p.evaluate(f, x), wait = (ms) => p.waitForTimeout(ms), shot = (n) => shots && p.screenshot({ path: `${shots}/${n}.png` })
const still = async (ms = 250) => { await wait(ms); await p.waitForFunction(() => !window.space.busy && Math.abs(window.space.cam.x - window.space.cam.to) < 1, null, { timeout: 9000 }) }
const open = async (width, height, touch = false) => {
  const c = await b.newContext({ viewport: { width, height }, ...(touch && { hasTouch: true, deviceScaleFactor: 2 }) })
  p = await c.newPage(); p.on('pageerror', (e) => check('no page errors', false, e.message))
  await p.goto(url + '/'); await p.waitForFunction(() => window.space?.frames.length > 5); await wait(500)
}
const shut = () => p.context().close()

// A phone on its side, large and small.
if (on('side')) for (const [w, h] of [[667, 375], [568, 320], [844, 390]]) {
  await open(w, h, true)
  const at = await s(() => { const d = document.querySelector('.dock').getBoundingClientRect(), n = document.querySelector('.spine, .headline').getBoundingClientRect(), S = window.space, B = S.books[0]; let high = 1e9; S.items.forEach((_, i) => { if (S.layouts[0].lead[i]) high = Math.min(high, S.layouts[0].rect[i * 4 + 1] + S.midY - S.layouts[0].rect[i * 4 + 3] / 2) }); return { dock: d.height / innerHeight, wide: d.left >= 0 && d.right <= innerWidth, name: n.bottom, book: B.top, air: B.top - n.bottom, leads: S.layouts[0].lead.reduce((a, v) => a + v, 0), under: d.top - (B.top + B.h) } })
  check(`${w} x ${h}: one row of controls, inside the page`, at.dock < 0.16 && at.wide, `${(at.dock * 100).toFixed(0)}% of the height`)
  check('  with room for the pictures over the books', at.air > h * 0.2 && at.leads > 5 && at.under > -4, `${Math.round(at.air)} px, ${at.leads} large, books end ${Math.round(at.under)} px over the controls`)
  await shot(`side-${w}`)
  await s(() => window.space.openYear(2)); await still(); await shot(`side-${w}-album`)
  check('  an album is one row of whole pictures', await s(() => { const S = window.space, L = S.layouts[1], [a, z] = [0, S.H]; let n = 0, ok = true; for (let i = 0; i < S.n; i++) if (L.alpha[i] > 0) { const y = L.rect[i * 4 + 1] + S.midY, h = L.rect[i * 4 + 3] / 2; n++; if (y - h < a || y + h > z) ok = false } return n > 3 && ok }))
  await s(() => window.space.go(window.space.order.find((i) => window.space.items[i].k === 'p'))); await still(700); await shot(`side-${w}-one`)
  check('  nothing around a picture touches anything else', await s(() => { const r = [...document.querySelectorAll('.spine, .way-back, .save, .turn:not(:disabled)')].map((e) => e.getBoundingClientRect()); return r.length > 2 && r.every((a, i) => a.left >= 0 && a.right <= innerWidth && r.every((c, j) => i === j || a.right <= c.left || c.right <= a.left || a.bottom <= c.top || c.bottom <= a.top)) }))
  await s(() => window.space.go(window.space.centerItem(), 0)); await still(700); await s(() => window.space.throwUp()); await wait(2600); await shot(`side-${w}-search`)
  check('  looking for someone, every name is on the screen', await s(() => { const r = [...document.querySelectorAll('.marbles button')].flatMap((e) => [e, e.querySelector('span')]).map((e) => e.getBoundingClientRect()), d = document.querySelector('.dock').getBoundingClientRect(); return r.length > 2 && r.every((a) => a.left >= 0 && a.right <= innerWidth && a.top >= 0 && a.bottom <= d.top + 2) && d.left >= 0 && d.right <= innerWidth && [...document.querySelectorAll('.dock > *')].every((e) => e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().right <= innerWidth) }))
  check('  and none runs into the next', await s(() => { const r = [...document.querySelectorAll('.marbles span')].map((e) => { const q = document.createRange(); q.selectNodeContents(e); return q.getBoundingClientRect() }); return r.every((a, i) => r.every((c, j) => i === j || a.right + 3 <= c.left || c.right + 3 <= a.left || a.bottom <= c.top || c.bottom <= a.top)) }))
  await shut()
}

// Opening the page again.
await open(1440, 900)
const spot = () => s(() => { const S = window.space; const at = S.spot(); return { ...at, ...(at && !at.z && { id: '', x: Math.round(S.cam.x) }), way: document.querySelector('.way-back')?.textContent, by: document.querySelector('.dock [aria-pressed=true]')?.textContent, of: S.order.length, find: document.querySelector('.find .what')?.textContent, hash: location.hash } })
const again = async (what) => {
  await still(); await wait(900); const a = await spot(); await p.reload(); await p.waitForFunction(() => window.space?.frames.length > 5); await still(500); const z = await spot()
  check(`a reload ${what} keeps your place`, a.id === z.id && a.z === z.z && Math.abs(a.x - z.x) < 3 && a.way === z.way && a.by === z.by && a.of === z.of && a.find === z.find && a.hash === z.hash, JSON.stringify([a, z].map(({ id, find, ...x }) => x)))
}
if (on('reload')) {
await s(() => window.space.openYear(6)); await still(); await s(() => window.space.page(1)); await again('inside an album')
await p.goBack(); await still(700); check('and Back still goes to the ledge', await s(() => window.space.z.to === 0 && location.pathname === '/'))
await p.locator('.dock [data-way=person]').click(); await wait(2500); await again('with everything by person')
await s(() => window.space.openYear(3)); await again('inside a person'); await shot('reload-person')
await s(() => window.space.go(window.space.order[window.space.order.length >> 1])); await again('at a picture in a person')
await p.keyboard.press('Escape'); await still(700); await p.keyboard.press('Escape'); await still(700)
await p.locator('.dock .find').first().click(); await wait(2600); await p.locator('.marbles button').first().click(); await wait(4200); await again('after looking for someone')
await p.goto('about:blank'); await p.goto(url + '/'); await p.waitForFunction(() => window.space?.frames.length > 5); await wait(400)
check('and a new visit starts from every year', await s(() => window.space.z.to === 0 && window.space.cam.x < 5 && document.querySelector('.dock [aria-pressed=true]').textContent === 'Year' && !document.querySelector('.find .what')))
}

// Names under the albums in Play.
if (on('play')) for (const way of ['person', 'place', 'tradition']) {
  await p.locator(`.dock [data-way=${way}]`).click(); await wait(2600); await p.locator('.dock .play').click(); await wait(2600); await p.mouse.move(600, 420); await p.mouse.move(640, 430); await wait(600)
  const row = await s(() => { const r = document.querySelector('.little'), a = r.getBoundingClientRect(); return { all: r.scrollWidth <= r.clientWidth, wide: a.width, most: innerWidth - 292, cut: [...r.querySelectorAll('span')].filter((e) => e.scrollWidth > e.clientWidth + 1).length, faded: r.classList.contains('right') || r.classList.contains('left') } })
  check(`Play by ${way}: every name is whole, or the row fills the page and fades out`, (row.all && !row.cut) || (row.wide > row.most - 2 && row.faded), JSON.stringify(row))
  await shot(`play-${way}`); await p.keyboard.press('Escape'); await wait(2600)
}

// A film with nothing to hear has nothing to turn on.
const film = (quiet) => s((q) => window.space.order.find((i) => { const it = window.space.items[i]; return it.k === 's' && !!it.quiet === q }), quiet)
if (on('play')) for (const quiet of [true, false]) {
  const i = await film(quiet); if (i === undefined) { console.log('     no film like that here'); continue }
  await s((i) => window.space.go(i), i); await still(700); await p.keyboard.press('p'); await wait(1800); await p.mouse.move(600, 420); await p.mouse.move(640, 430); await wait(500)
  check(quiet ? 'Play: a silent film has no sound button' : 'and one with sound does', (await p.locator('.show .sound').isVisible()) === !quiet)
  await p.keyboard.press('Escape'); await wait(2200); if (await s(() => window.space.z.to > 0.5)) { await s(() => window.space.go(window.space.centerItem(), 0)); await still(700) }
}

// The whole screen.
const near = () => s(() => [...document.querySelectorAll('.one .turn:not(:disabled), .one .player')].map((e) => getComputedStyle(e).opacity > 0.9 && getComputedStyle(e.parentElement).opacity > 0.9 && getComputedStyle(e).pointerEvents === 'auto'))
if (on('whole')) {
const photo = await s(() => { const S = window.space, o = S.order; return o.find((i, k) => k > 3 && S.items[i].k === 'p' && S.items[o[k + 1]]?.k === 'p') })
await s((i) => window.space.go(i), photo); await still(800); await p.mouse.click(720, 430); await wait(900); await p.mouse.move(700, 440); await wait(600); await shot('whole-photo')
const up = await near(); check('a picture with the whole screen still has its arrows', (await p.locator('.app.full').count()) === 1 && up.length === 2 && up.every(Boolean))
await p.locator('.turn.after').click(); await still(700)
check('and they go to the next one, still the whole screen', await s((i) => window.space.open === window.space.order[window.space.order.indexOf(i) + 1] && !!document.querySelector('.app.full'), photo))
await p.mouse.move(720, 300); await wait(4200); check('and leave once the hand is still', !(await near()).some(Boolean))
await p.keyboard.press('Escape'); await wait(700)
const f = (await film(false)) ?? (await film(true))
await s((i) => window.space.go(i), f); await p.waitForFunction(() => window.space.video && !window.space.filmPaused, null, { timeout: 15000 }); await wait(700)
await p.mouse.dblclick(720, 430); await wait(1100); await p.mouse.move(700, 440); await wait(600); await shot('whole-film')
check('twice on a film: the whole screen, and it carries on', await s(() => !!document.querySelector('.app.full') && !window.space.filmPaused && Math.abs(window.space.z.to - 4) < 0.01))
check('with everything that works it', (await near()).every(Boolean) && (await p.locator('.player').count()) === 1)
await p.mouse.dblclick(720, 430); await wait(900); check('and twice more puts it back, still playing', await s(() => !document.querySelector('.app.full') && !window.space.filmPaused))
await p.mouse.click(720, 430); await wait(700); check('once only pauses it', await s(() => window.space.filmPaused && !document.querySelector('.app.full')))
}
await b.close()
console.log(bad ? `${bad} wrong` : 'All of it works.')
process.exit(bad ? 1 : 0)
