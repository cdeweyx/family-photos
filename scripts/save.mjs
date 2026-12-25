// Saves a photo the way a person would, and reads what's inside the file. Only with the made-up family.
//   node scripts/save.mjs <url> [password] [webkit] [phone|tablet|android] [shots=<folder>]
import * as pw from 'playwright'
import sharp from 'sharp'
import { mkdirSync, readFileSync } from 'node:fs'
import { parts } from '../host/publish/jpeg.ts'
const [url, ...rest] = process.argv.slice(2), has = (x) => rest.includes(x), KNOWN = ['webkit', 'phone', 'tablet', 'android'], password = rest.find((x) => !KNOWN.includes(x) && !x.startsWith('shots=')), shots = rest.find((x) => x.startsWith('shots='))?.slice(6)
if (!/^http:\/\/127\.0\.0\.1:/.test(url) || new URL(url).port === '1969') throw new Error('Only on this Mac, and not on the real library.')
if (shots) mkdirSync(shots, { recursive: true })
const engine = has('webkit') ? 'webkit' : 'chromium', android = has('android'), touch = android || has('phone') || has('tablet'), sheet = touch && !android
const b = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {})
const c = await b.newContext({ ...(has('phone') || android ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 } : has('tablet') ? { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }), ...(touch && { hasTouch: true, isMobile: true, userAgent: android ? pw.devices['Pixel 7'].userAgent : has('phone') ? pw.devices['iPhone 15'].userAgent : pw.devices['Desktop Safari'].userAgent }), acceptDownloads: true })
let bad = 0, quiet = false
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, more) }
const p = await c.newPage(), s = (f, x) => p.evaluate(f, x), wait = (ms) => p.waitForTimeout(ms), shot = (n) => shots && p.screenshot({ path: `${shots}/${n}.png` })
p.on('pageerror', (e) => check('no page errors', false, e.message)); p.on('console', (m) => m.type() === 'error' && !quiet && !(shots && engine === 'webkit' && /stylesheet/.test(m.text())) && check('no errors in the console', false, m.text()))
p.on('request', (r) => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) check('nothing asked for outside', false, r.url()) })
// A pretend share sheet, since a browser run by a script has none. `sheet` says what the person does with it.
// The tablet is an iPad, which says it's a Mac. The Android has a sheet too, and it's never to be opened.
if (touch) await c.addInitScript((says) => { for (const [k, v] of Object.entries(says)) Object.defineProperty(Navigator.prototype, k, { get: () => v }) }, { maxTouchPoints: 5, platform: android ? 'Linux armv81' : has('phone') ? 'iPhone' : 'MacIntel' })
if (touch) await c.addInitScript(() => { window.sheet = 'keeps'; window.given = []; navigator.canShare = (x) => !!x?.files?.length; navigator.share = async (x) => { if (window.sheet === 'late') { window.sheet = 'keeps'; throw new DOMException('', 'NotAllowedError') } window.active = navigator.userActivation?.isActive; if (window.sheet === 'closes') throw new DOMException('', 'AbortError'); window.given.push(x.files[0]) } })
await p.goto(url)
if (password) { await p.fill('#password', password); await p.keyboard.press('Enter') }
await p.waitForFunction(() => window.space?.frames.length > 5, null, { timeout: 60000 }); await wait(800)
const open = async (i) => { await s((i) => window.space.go(i, 4), i); await p.waitForFunction((i) => window.space.open === i, i); await wait(1500) }
const button = p.locator('.save'), press = () => (touch ? button.tap() : button.click()), says = () => button.innerText(), hears = () => p.innerText('.one [role=status]')
const all = await s(() => { const shown = new Set(window.space.order); return window.space.items.map((it, i) => ({ i, k: it.k, r: it.r, w: it.w, h: it.h, id: it.id, name: it.name ?? '', year: (it.conf <= 2 ? 'About ' : '') + it.d.slice(0, 4), just: it.d.slice(0, 4), shown: shown.has(i) })).filter((x) => x.shown) })
const plain = all.find((x) => x.k === 'p' && !x.r && !/birthday/i.test(x.name) && x.w > x.h), restored = all.find((x) => x.r && !/birthday/i.test(x.name)), party = all.find((x) => x.k === 'p' && /birthday/i.test(x.name)), film = all.find((x) => x.k === 's')
/** Presses it, and gives back the file that came. */
const save = async () => {
  if (sheet) { const n = await s(() => window.given.length); await press(); await p.waitForFunction((n) => window.given.length > n, n); return { name: await s(() => window.given.at(-1).name), body: Buffer.from(await s(async () => [...new Uint8Array(await window.given.at(-1).arrayBuffer())])) } }
  const [d] = await Promise.all([p.waitForEvent('download'), press()]); return { name: d.suggestedFilename(), body: readFileSync(await d.path()) }
}
const inside = async (what, x, name) => {
  const f = await save(), m = await sharp(f.body).metadata(), served = Buffer.from(await s(async (id) => { const it = window.space.items.find((i) => i.id === id), z = it.z ? `?z=${it.z}` : ''; return [...new Uint8Array(await (await fetch(it.r ? `/lib/media/r/l/${id}.jpg${z}` : `/original/${id}${z}`)).arrayBuffer())] }, x.id))
  check(`${what}: it's called ${name}`, f.name === name, f.name)
  check(`${what}: a JPEG with no details in it`, m.format === 'jpeg' && !m.exif && !m.xmp && !m.iptc && !parts(f.body).some((k) => k === 0xfe || (k >= 0xe0 && k <= 0xef && k !== 0xe2 && k !== 0xee)) && !/Made-up|Juniper|SERIAL|secret|GPS|Exif/.test(f.body.toString('latin1')), `parts ${parts(f.body).map((k) => k.toString(16)).join(' ')}`)
  check(`${what}: the very same picture, at its full size`, (await sharp(f.body).raw().toBuffer()).equals(await sharp(served).autoOrient().raw().toBuffer()), `${m.width} by ${m.height}`)
  console.log(`     the site's own file ${/Juniper|Made-up Camera/.test(served.toString('latin1')) ? 'has' : 'has no'} details in it`)
}
await open(plain.i); await wait(700)
check('it says Save photo', (await says()) === 'Save photo'); await shot('rest')
await inside('a photo', plain, `${plain.year} ${plain.name}.jpg`)
const landed = sheet ? 'All done' : 'Photo saved'
await p.waitForFunction((t) => document.querySelector('.save').innerText === t, landed); check('and says it worked, aloud too', (await hears()) === landed, landed); await wait(500); await shot('landed')
if (sheet) check('the sheet opened straight from the tap', (await s(() => window.active)) !== false)
await p.waitForFunction(() => document.querySelector('.save').innerText === 'Save photo', null, { timeout: 5000 }); check('then goes back to how it was', true)
await open(restored.i); await inside('a restored one', restored, `${restored.year} ${restored.name}.jpg`)
await open(party.i); await inside('a birthday', party, `${party.just}.jpg`); await wait(2600)
// It follows the picture.
await open(plain.i); const before = await s(() => window.space.open); await s(() => window.space.step(1)); await p.waitForFunction((b) => window.space.open >= 0 && window.space.open !== b, before); await wait(1200)
{ const now = await s(() => { const it = window.space.items[window.space.open]; return { k: it.k, year: (it.conf <= 2 ? 'About ' : '') + it.d.slice(0, 4) } }); if (now.k === 'p') check('after the next one, it saves that one', (await save()).name.startsWith(now.year)) }
await wait(2600)
await open(plain.i)
if (sheet) {
  await s(() => (window.sheet = 'closes')); await press(); await wait(400); check('closing the sheet says nothing', (await says()) === 'Save photo' )
  await s(() => (window.sheet = 'late')); await press(); await wait(400); check('too late, it asks for one more tap', (await says()) === 'Tap to save' && (await hears()) === 'Tap to save'); await shot('again'); await save(); check('and that one works', true); await wait(2600)
  await s(() => { window.takes = navigator.canShare; navigator.canShare = undefined }); { const [d] = await Promise.all([p.waitForEvent('download'), press()]); check("where there's no sheet, it downloads", /\.jpg$/.test(d.suggestedFilename())) } await s(() => { navigator.canShare = window.takes }); await wait(2600)
} else {
  let n = 0; const count = () => n++; p.on('download', count); await button.dblclick(); await wait(1200); check('a double press saves once', n === 1, String(n)); p.off('download', count); await wait(2000)
  await s(() => document.querySelector('.save').focus()); const [d] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Enter')]); check('Enter saves it too', !!d); check('and it keeps the focus', await s(() => document.activeElement.className.startsWith('save'))); await wait(2600)
}
// Slow, then broken.
quiet = true
await s(() => document.activeElement?.blur()); const other = all.filter((x) => x.k === 'p' && !x.r && x.id !== plain.id && !/birthday/i.test(x.name)).at(-1)
await p.route('**/original/**', async (r) => { await new Promise((f) => setTimeout(f, 2500)); await r.continue().catch(() => {}) })
await open(other.i); await press(); await wait(600); check('while it waits, it says so', (await says()) === 'One moment' && (await hears()) === 'One moment'); await shot('waiting'); await p.waitForFunction((t) => document.querySelector('.save').innerText === t, landed, { timeout: 15000 }); check('and it still comes', true); await wait(2600)
await p.unroute('**/original/**'); await p.route('**/lib/settings.json', (r) => r.abort()); await press(); await wait(900); check('when nothing answers, it says so plainly', (await says()) === "Didn't save" && (await hears()) === "Didn't save. Try again in a minute.", await hears()); await shot('failed'); await wait(2300); check('then offers another try', (await says()) === 'Try again'); await p.unroute('**/lib/settings.json'); await save(); check('and that one works', true); await wait(2600)
// A tap, and then on to a film before it's answered: no sheet for a photo that's gone.
if (sheet) {
  await open(plain.i); await wait(900); const had = await s(() => window.given.length)
  await p.route('**/lib/settings.json', async (r) => { await new Promise((f) => setTimeout(f, 1200)); await r.continue().catch(() => {}) }); await press(); await s((i) => window.space.go(i, 4), film.i); await wait(3000)
  check("on to a film before it's answered, no sheet opens", (await s(() => window.given.length)) === had); await p.unroute('**/lib/settings.json')
  await open(plain.i); await p.route('**/lib/settings.json', async (r) => { await new Promise((f) => setTimeout(f, 6500)); await r.continue().catch(() => {}) }); await s(() => (window.sheet = 'late')); await press(); await wait(7500)
  check('after a long wait, the second tap is still there to be made', (await says()) === 'Tap to save' && await button.evaluate((e) => e.checkVisibility({ opacityProperty: true }) && !e.closest('.quiet'))); await p.unroute('**/lib/settings.json'); await save(); await wait(2600)
}
// Films, the whole screen and Play go without.
await open(film.i); check('a film has none', !(await button.count())); await open(plain.i); await s(() => window.space.onTapOpen()); await wait(700); check('nor does a picture with the whole screen', !(await button.count())); await s(() => window.space.onTapOpen()); await wait(700); check('and it comes back after', await button.isVisible())
await s(() => { window.space.z.to = 5; window.space.wake() }); await wait(1200); check('nor does one you are close up to', !(await button.count())); await s(() => window.space.back()); await wait(1200); check('and going back out brings it again', await button.count() === 1 && (await says()) === 'Save photo')
await s(() => window.space.back()); await wait(1500); check('back in the album, nothing of it is left', !(await s(() => window.space.glass.pieces.save.seen)) && !(await button.count() && (await button.evaluate((e) => e.checkVisibility({ opacityProperty: true })))))
if (android) check('an Android never opened its sheet', !(await s(() => window.given.length)))
if (password) {
  // Signed out in another tab, with a photo open and ready here.
  await open(plain.i); let came = 0; p.on('download', () => came++); const had = sheet ? await s(() => window.given.length) : 0
  const q = await c.newPage(); await q.goto(url); await q.waitForSelector('.sign-out button'); await q.click('.sign-out button'); await q.waitForSelector('#password'); await q.close(); await p.mouse.move(300, 60); await p.mouse.move(310, 64); await wait(500)
  await press(); await p.waitForSelector('#password', { timeout: 15000 }); check('once signed out, it gives the password page and no file', came === 0 && !(await s((had) => (window.given?.length ?? had) > had, had)))
}
await b.close()
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)
