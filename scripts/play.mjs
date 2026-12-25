// Everything Play does, by mouse, trackpad, touch and keyboard. Run it against a scratch library, like walk.mjs:
//   node scripts/play.mjs http://127.0.0.1:1970 [--webkit] [--phone] [--reduced]
import { chromium, webkit } from 'playwright'
const [url, ...rest] = process.argv.slice(2), has = (f) => rest.includes(f), phone = has('--phone'), reduced = has('--reduced')
if (new URL(url).port === '1969') throw new Error('Not on the real library.')
const b = has('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, reducedMotion: reduced ? 'reduce' : 'no-preference' })
const p = await c.newPage()
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : more) }
p.on('pageerror', (e) => { bad++; console.log('FAIL page error', e.message) })
p.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) { bad++; console.log('FAIL outside request', r.url()) } if (r.method() !== 'GET') { bad++; console.log('FAIL tried to save something', r.url()) } })
await p.addInitScript(() => localStorage.setItem('muted', '1'))
const wait = (ms) => p.waitForTimeout(ms), s = (f, x) => p.evaluate(f, x)
const now = () => s(() => { const r = window.space.reel; return r && { k: r.k, want: r.want, n: r.n, last: r.albums[r.k].stops.length - 1, i: r.item, paused: r.paused, open: r.open.x, at: r.at.x, p: r.p.x, count: r.albums.length } })
/** Waits until something's true, and says whether it ever was. */
const until = async (f, ms = 9000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(60)) { const r = await now(); if (f(r)) return r } return null }
const settled = (k, n) => until((r) => r && r.k === k && r.want === k && r.n === n && r.open > 0.97 && Math.abs(r.p - n) < 0.03)
const out = async () => { await until((r) => !r); return !(await now()) }
const W = phone ? 390 : 1440, H = phone ? 844 : 900, tap = (x, y) => (phone ? p.touchscreen.tap(x, y) : p.mouse.click(x, y))
/** A finger or a held mouse, as the browser sends it. */
const swipe = async (x0, y0, x1, y1, ms = 16) => s(async ([x0, y0, x1, y1, type, ms]) => {
  const el = document.querySelector('.show'), send = (t, x, y) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, pointerType: type, button: t === 'pointermove' ? -1 : 0, buttons: 1, clientX: x, clientY: y }))
  el.setPointerCapture = () => {}
  send('pointerdown', x0, y0)
  for (let k = 1; k <= 8; k++) { await new Promise((ok) => setTimeout(ok, ms)); send('pointermove', x0 + ((x1 - x0) * k) / 8, y0 + ((y1 - y0) * k) / 8) }
  send('pointerup', x1, y1)
}, [x0, y0, x1, y1, phone ? 'touch' : 'mouse', ms])

await p.goto(url + '/'); await p.waitForFunction(() => window.space?.frames.length > 5); await wait(1500)
await p.locator(':is(.dock, .corner) .play').click()
check('Play opens the first album on its cover', await settled(0, 0))
await p.keyboard.press('ArrowRight'); check('on by one', await settled(0, 1))
await p.keyboard.press('ArrowLeft'); check('back by one', await settled(0, 0))
await swipe(W * 0.7, H / 2, W * 0.3, H / 2); check('a drag to the left is one picture on', await settled(0, 1))
await swipe(W * 0.3, H / 2, W * 0.7, H / 2); check('and to the right, one back', await settled(0, 0))
await swipe(W * 0.5, H / 2, W * 0.45, H / 2, 60); check('a small slow one stays', await settled(0, 0))
if (!phone && !has('--webkit')) { await p.mouse.move(700, 400); for (const d of [30, 60, 40, 20, 10, 5, 3]) { await p.mouse.wheel(d, 0); await wait(16) } check('one sweep on a trackpad is one picture', await settled(0, 1)); await p.keyboard.press('ArrowLeft'); await settled(0, 0) }

for (let n = 0; n < 3; n++) { await p.keyboard.press('ArrowDown'); await wait(120) }
check('three quick presses are three albums on', await settled(3, 0))
await p.keyboard.press('ArrowDown'); await wait(reduced ? 60 : 500); await p.keyboard.press('ArrowLeft')
check('back, in the middle of a change, stays with the album it was leaving', await until((r) => r && r.k === 3 && r.want === 3 && r.open > 0.97))
await p.keyboard.press('ArrowUp'); check('up arrow is the album before', await settled(2, 0))

// The keys brought the controls, and a tap would only send them away again.
if (phone) for (let n = 0; n < 60 && (await s(() => document.querySelector('.show').classList.contains('near'))); n++) await wait(100)
await tap(W / 2, H * 0.4); await wait(350)
if (phone) {
  check('a tap brings the controls', await s(() => document.querySelector('.show').classList.contains('near')))
  await wait(2600); await p.locator('.show .pic.after').tap(); await wait(2600)
  check('and they stay while they\'re being used', await s(() => document.querySelector('.show').classList.contains('near')))
  await p.locator('.show .hold').tap(); await wait(300)
}
check('it pauses', (await now()).paused)
const still = (await now()).i; await wait(6500); check('and stays paused', (await now()).i === still)
check('the controls stay while it is', await s(() => document.querySelector('.show').classList.contains('near')))
await p.keyboard.press(' '); check('space goes on', !(await now()).paused)
await until(() => true, 1); await p.mouse.move(5, 5); await s(() => document.activeElement?.blur()); await wait(4600)
check('the controls leave by themselves', await s(() => !document.querySelector('.show').classList.contains('near')))

// Things that once went wrong.
check('the room behind is out of reach', await s(() => document.querySelector('.stage').inert && document.querySelector('.top').inert))
{ const z = await s(() => window.space.z.to); await p.keyboard.press('Enter'); check('Enter does nothing to it', (await s(() => window.space.z.to)) === z) }
await p.keyboard.press('m'); check('sound on reaches the films that are only waiting', await s(() => [...window.space.reel.shots.values()].every((h) => !h.el || !h.el.muted))); await p.keyboard.press('m')
{ // Held in the second a film is sliding away, it stays held.
  const f = await s(() => { const r = window.space.reel, k = r.albums.findIndex((a) => a.stops.length > 2 && window.space.items[a.stops[0]].k === 's'); r.to(k); return k }); await settled(f, 0); await wait(600)
  await p.keyboard.press('ArrowRight'); await wait(120); await p.keyboard.press(' '); await wait(60); await p.keyboard.press('ArrowLeft'); await wait(1800)
  check('a film that was sliding away stays held', await s(() => { const r = window.space.reel; return r.paused && (!r.video || r.video.paused) })); await p.keyboard.press(' ')
  check('and goes on when it should', await until((r) => r && !r.paused && r.k === f)) ; await wait(500)
  check('a film that is up is running', await s(() => { const r = window.space.reel; return !r.film || !r.video.paused }))
  // Back to an album that's only just shutting.
  await s(() => { const r = window.space.reel, h = [...r.shots.values()].find((x) => x.i === r.item); h.ran = 99; r.to(r.k + 1) }); await wait(150); await p.keyboard.press('ArrowUp'); await wait(3000)
  check('back to one that was shutting, and it stays', (await now()).k === f && (await now()).want === f)
  await s(() => window.space.reel.to(2)); await settled(2, 0)
}

// The end of an album.
const { last } = await now()
await s((n) => { const r = window.space.reel; r.n = n - 1; r.p.set(n - 1); r.step(1) }, last); check('the last picture', await settled(2, last))
await p.keyboard.press('ArrowRight'); check('past it is the next album, from its cover', await settled(3, 0))
await p.keyboard.press('ArrowLeft'); check('and back is the last picture of the one before', await settled(2, last))
await s(() => { const r = window.space.reel; [...r.shots.values()].find((h) => h.i === r.item).long = 0.3 })
const shut = await until((r) => r && r.want === 3, 6000), beat = await until((r) => r && r.k === 3 && Math.abs(r.at - 3) < 0.05 && r.open < 0.03, 6000)
check('at the end it shuts and the next one is there, shut, for a moment', shut && (beat || reduced))
check('then that one opens', await settled(3, 0))

if (phone) await swipe(W / 2, H * 0.3, W / 2, H * 0.6); else await p.keyboard.press('Escape')
check(phone ? 'a pull down leaves' : 'Escape leaves', await out()); await wait(400)
check('back on the ledge, at the album it was playing', await s(() => { const s = window.space, b = s.books[3]; return s.z.x === 0 && !s.reel && b.x + b.w > 0 && b.x < s.W && s.alpha[s.frontAt(3)] > 0.9 }))
await p.locator(':is(.dock, .corner) .play').click(); check('Play picks up at that album', await settled(3, 0)); await p.keyboard.press('Escape'); await out()

// Left at a bad moment.
for (const ms of [120, 500, 1300]) { await p.keyboard.press('p'); await wait(ms); await p.keyboard.press('Escape'); check(`left ${ms} ms in, it still gets home`, (await out()) && (await s(() => !window.space.reel && window.space.z.x === 0))); await wait(300) }
await p.keyboard.press('p'); await settled(3, 0); await p.keyboard.press('ArrowDown'); await wait(350); await p.keyboard.press('Escape'); await wait(3500); check('or left in the middle of a change', await s(() => !window.space.reel && window.space.z.x === 0))

// From inside.
await s(() => window.space.openYear(4)); await wait(2200); await p.keyboard.press('p'); check('from an open album, that album', await settled(4, 0))
check('with nothing of the page left over it', await s(() => getComputedStyle(document.querySelector('.edges')).opacity === '0' && document.querySelector('.edges').inert))
await p.keyboard.press('Escape'); await out(); check('and back to its page', await s(() => window.space.z.x === 1 && window.space.bandOfItem[window.space.centerItem()] === 4))
const pic = await s(() => { const s = window.space, i = s.order.find((i) => s.bandOfItem[i] === 4 && s.items[i].k === 'p' && !s.items[i].pl && s.items[i].star !== -1); s.go(i, 4); return i }); await wait(2600)
await p.keyboard.press('p'); check('from an open picture, that very one', await until((r) => r && r.i === pic && r.open > 0.97)); await wait(900)
await p.keyboard.press('Escape'); await out(); await wait(300); check('and back to its album', await s(() => window.space.z.x === 1 && window.space.open < 0))
const film = await s(() => { const s = window.space, i = s.order.find((i) => s.items[i].k === 's' && s.items[i].pl && s.items[i].b - s.items[i].a > 30 && s.bandOfItem[i] > 8); s.go(i, 4); return i }); await wait(3500)
const t = await s(() => window.space.video?.currentTime); await p.keyboard.press('p'); await wait(1500)
check('from a film, it carries on from the same moment', await s(([i, t]) => { const r = window.space.reel, v = r?.video; return r?.item === i && v && !v.paused && v.currentTime > t && v.currentTime < t + 4 }, [film, t]))
await p.goBack(); check("the browser's Back leaves", await out()); await wait(300)
await s(() => window.space.go(window.space.centerItem(), 0)); await wait(2500)

// By person.
await p.locator('.dock [data-way=person]').click(); await wait(6500)
await p.locator(':is(.dock, .corner) .play').click(); const who = await settled(0, 0); check('by person, the first person', who && who.count < 12)
await p.keyboard.press('ArrowDown'); check('then the next', await settled(1, 0)); await p.keyboard.press('Escape'); await out()
// The last one of all.
await p.keyboard.press('p'); await settled(1, 0); await s(() => { const r = window.space.reel; r.to(r.albums.length - 1) }); await until((r) => r && r.k === r.count - 1 && r.open > 0.97)
await s(() => { const r = window.space.reel; r.n = r.albums[r.k].stops.length - 1; r.p.set(r.n); r.step(1) }); check('after the last picture of the last album it goes home', await out())
await b.close()
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)
