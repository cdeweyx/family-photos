// What people trip over once they've had a look around: a reload, names in Play, silent films, a picture with the whole screen, what the keys are on, and the words under a picture. Run it against a scratch library, like walk.mjs:
//   node scripts/again.mjs http://127.0.0.1:1970 [--webkit] [reload|play|whole|keys|words ...] [shots=<folder>]
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
const [url, ...rest] = process.argv.slice(2), shots = rest.find((x) => x.startsWith('shots='))?.slice(6)
if (new URL(url).port === '1969') throw new Error('Not on the real library.')
if (shots) mkdirSync(shots, { recursive: true })
const b = rest.includes('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const parts = rest.filter((x) => /^(reload|play|whole|keys|words)$/.test(x)), on = (x) => !parts.length || parts.includes(x)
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

// Opening the page again.
await open(1440, 900)
const spot = () => s(() => { const S = window.space; const at = S.spot(); return { ...at, ...(at && !at.z && { id: '', x: Math.round(S.cam.x) }), way: document.querySelector('.way-back')?.textContent, by: document.querySelector('.dock [aria-pressed=true]')?.textContent, of: S.order.length, find: document.querySelector('.find .what')?.textContent, hash: location.hash } })
const again = async (what) => {
  await still(); await wait(1400); const a = await spot(); await p.reload(); await p.waitForFunction(() => window.space?.frames.length > 5); await still(500); const z = await spot()
  check(`a reload ${what} keeps your place`, a.id === z.id && a.z === z.z && Math.abs(a.x - z.x) < 3 && a.way === z.way && a.by === z.by && a.of === z.of && a.find === z.find && a.hash === z.hash, JSON.stringify([a, z].map(({ id, find, ...x }) => x)))
}
if (on('reload')) {
await s(() => window.space.openYear(6)); await still(); await s(() => window.space.page(1)); await again('inside an album')
await p.goBack(); await still(700); check('and Back still goes to the ledge', await s(() => window.space.z.to === 0 && location.pathname === '/'))
await p.locator('.dock [data-way=person]').click(); await wait(2500); await again('with everything by person')
await s(() => window.space.openYear(3)); await again('inside a person'); await shot('reload-person')
await s(() => window.space.go(window.space.order[window.space.order.length >> 1])); await again('at a picture in a person')
// Neither of these is a place of its own, so it's the one you came from.
await s(() => { const S = window.space; S.pinchStart(720, 430); S.pinching = false; S.z.to = 5; S.wake() }); await wait(1500); await p.reload(); await p.waitForFunction(() => window.space?.frames.length > 5); await still(900)
check('a reload from close up in a picture keeps it, and its book', await s(() => window.space.open >= 0 && window.space.order.length < 2000 && /^Back to /.test(document.querySelector('.way-back').textContent) && !/\d{4}/.test(document.querySelector('.way-back').textContent)))
await p.keyboard.press('Escape'); await still(700); await p.keyboard.press('Escape'); await still(700); await wait(700)
await p.keyboard.press('p'); await wait(2200); await p.reload(); await p.waitForFunction(() => window.space?.frames.length > 5); await still(900)
check('and one from Play is back at the same books', await s(() => document.querySelector('.dock [aria-pressed=true]')?.textContent === 'Person' && window.space.z.to === 0))
await p.locator(':is(.dock, .corner) .find').first().click(); await wait(2600); await p.locator('.marbles button').first().click(); await wait(4200); await again('after looking for someone')
await p.goto('about:blank'); await p.goto(url + '/'); await p.waitForFunction(() => window.space?.frames.length > 5); await wait(400)
check('and a new visit starts from every year', await s(() => window.space.z.to === 0 && window.space.cam.x < 5 && document.querySelector('.dock [aria-pressed=true]').textContent === 'Year' && !document.querySelector('.find .what')))
}

// Names under the albums in Play.
if (on('play')) for (const way of ['person', 'place', 'tradition']) {
  await p.locator(`.dock [data-way=${way}]`).click(); await wait(2600); await p.locator(':is(.dock, .corner) .play').click(); await wait(2600); await p.mouse.move(600, 420); await p.mouse.move(640, 430); await wait(600)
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

// What Enter opens has a ring around it, and says what it is.
const ring = () => s(() => { const e = document.querySelector('.ring'), r = e.getBoundingClientRect(), S = window.space, m = S.mark(); return { on: e.classList.contains('on'), in: r.left > 0 && r.right < innerWidth + 1 && r.top > 0 && r.bottom < innerHeight, i: m?.i, band: m?.band, around: m && (() => { const b = S.z.to < 0.5 ? [S.books[m.band].x + S.books[m.band].w / 2, S.books[m.band].w] : [S.cur[m.i * 4], S.cur[m.i * 4 + 2]]; return Math.abs(r.left + r.width / 2 - b[0]) < 6 && r.width >= b[1] })(), say: document.querySelector('.app > .sr').textContent } })
const key = async (k, n = 1, ms = 500) => { for (let j = 0; j < n; j++) { await p.keyboard.press(k); await wait(ms) } }
if (on('keys')) {
  await p.goto('about:blank'); await p.goto(url + '/'); await p.waitForFunction(() => window.space?.frames.length > 5); await wait(600)
  check('nothing has a ring until the keys are used', !(await ring()).on)
  await key('Tab'); const a = await ring(); check('the first book has it, and is named', a.on && a.in && a.around && a.band === 0 && /pictures$/.test(a.say), a.say)
  await key('ArrowRight', 2); const c = await ring(); check('the arrows go book by book', c.on && c.around && c.band === 2 && c.say !== a.say, c.say); await shot('keys-ledge')
  await key('Enter', 1, 400); await still(900); const d = await ring(); check('Enter opens that one', d.band === 2 && (await s(() => window.space.z.to)) === 1 && d.on && d.in && d.around)
  let ok = true, last = d, left = -Infinity; const said = new Set(); for (let j = 0; j < 9; j++) { await key('ArrowRight', 1, 650); const r = await ring(); const at = await s((i) => { const r = window.space.layouts[1].rect; return r[i * 4] - r[i * 4 + 2] / 2 }, r.i); if (!r.on || !r.in || !r.around || r.i === last.i || at < left - 16) ok = false; left = at; last = r; said.add(r.say) }
  check('in an album they go picture by picture, left to right, always in sight', ok && said.size === 9); await shot('keys-album')
  await key('PageDown', 1, 1200); const off = await ring(); check('a page along, the ring is somewhere you can see', off.on && off.in && off.around)
  await p.locator('.edges .earlier').click(); await wait(900); await key('ArrowRight', 1, 900); const btn = await ring(); check('and it comes back after a button was pressed', btn.on && btn.in && btn.around); last = btn
  await key('ArrowLeft', 1, 700); await key('ArrowRight', 1, 700); check('and back', (await ring()).i === last.i)
  await key('Enter', 1, 400); await still(900); check('Enter opens the one with the ring', (await s(() => window.space.open)) === last.i)
  const one = (await ring()).say; await key('ArrowRight', 1, 1100); const two = (await ring()).say; check('an open picture is named, and so is the next', /(photo|film) \d+ of \d+/.test(one) && one !== two && /(photo|film) \d+ of \d+/.test(two))
  await key('Escape', 1, 400); await still(900); check('and going back leaves you on it', (await ring()).on)
  await p.mouse.move(500, 500); await p.mouse.move(520, 510); await wait(300); check('a hand puts the ring away', !(await ring()).on)
  await key('Escape', 1, 400); await still(900); await key('p', 1, 2600); const say = () => p.locator('.show .sr').textContent(), x = await say(); await key('ArrowRight', 1, 1500); await key('ArrowRight', 1, 1500)
  const y = await say(); check('Play says which picture is up', x && y && x !== y); await key('Escape', 1, 2600)
}

// The words under a picture open it.
const words = async (press) => {
  await s(() => window.space.openYear(3)); await still(900); await wait(900)
  const at = await s(() => [...document.querySelectorAll('.label.moment')].map((e) => e.getBoundingClientRect()).filter((r) => r.left > 8 && r.right < innerWidth - 8 && r.bottom < innerHeight - 70).map((r) => [r.left + Math.min(40, r.width / 2), r.bottom - 5]).slice(0, 3))
  let ok = at.length > 0
  for (const [x, y] of at) {
    const want = await s(([x, y]) => window.space.about(x, y), [x, y]), above = await s(([i, x, y]) => { const c = window.space.cur, o = i * 4; return Math.abs(c[o] - x) <= c[o + 2] / 2 + 12 && y > c[o + 1] + c[o + 3] / 2 && y - c[o + 1] - c[o + 3] / 2 < 90 }, [want, x, y])
    await press(x, y); await still(900); const got = await s(() => window.space.open); if (!above || got !== want) { ok = false; console.log('    ', x, y, { want, above, got }) }
    await s(() => window.space.back()); await still(900); await wait(600)
  }
  // Closer in there are several to a moment.
  await s(() => { const S = window.space; S.go(S.groups[S.groupOf[S.centerItem()]].items[0], 3) }); await still(900); await wait(700)
  const deep = await s(() => { const S = window.space, e = [...document.querySelectorAll('.label.moment')].filter((e) => e.style.opacity > 0.9).map((e) => e.getBoundingClientRect()).find((r) => r.left > 0 && r.left < innerWidth - 60); /* A phone leaves out words that run off its side. */ if (!e) return innerWidth < 700; const i = S.about(e.left + 20, e.bottom - 6), o = i * 4; return i >= 0 && Math.abs(S.cur[o] - e.left - 20) < S.cur[o + 2] / 2 + 30 })
  if (!deep) ok = false
  return [ok, `${at.length} of them`]
}
if (on('words')) check('the words under a picture open it', ...(await words((x, y) => p.mouse.click(x, y))))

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
await shut()
if (on('words') || on('play')) {
  await open(390, 844, true)
  if (on('words')) check('and so they do under a thumb', ...(await words((x, y) => p.touchscreen.tap(x, y))))
  // A phone has the room for strips of film only while they're in use. Play needs it more.
  if (on('play')) {
    await s(() => window.space.go(window.space.centerItem(), 0)); await still(900)
    await s(() => { const S = window.space; window.keep = setInterval(() => S.gpu.tex.flip.want([S.items.findIndex((x) => x.flip)], performance.now() / 1000), 50) }); await wait(900); await s(() => clearInterval(window.keep))
    const had = await s(() => !!window.space.gpu.tex.flip.tex); await s(() => document.querySelector(':is(.dock, .corner) .play').click()); await wait(2500)
    check('Play lets go of the strips of film', had && (await s(() => !!window.space.reel && !window.space.gpu.tex.flip.tex && window.space.gpu.gl.getError() === 0)))
  }
}
await b.close()
console.log(bad ? `${bad} wrong` : 'All of it works.')
process.exit(bad ? 1 : 0)
