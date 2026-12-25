// Goes through the hosted site as a family member would: the password, a picture, a film, signing out, and coming back the next day.
//   node host/local.ts                                             (the made-up family, on this Mac)
//   node scripts/hosted.mjs http://127.0.0.1:8787 "paper boats" [webkit] [phone] [slow] [find=<word>] [none=<word>] [shots=<folder>]
// The password can be a file, as @<path>, so a real one is never on the command line.
import * as pw from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
const [url, given, ...rest] = process.argv.slice(2), password = given.startsWith('@') ? readFileSync(given.slice(1), 'utf8').trim() : given, word = rest.find((x) => x.startsWith('find='))?.slice(5) ?? 'balloon', none = rest.find((x) => x.startsWith('none='))?.slice(5) ?? 'magenta', has = (x) => rest.includes(x), engine = has('webkit') ? 'webkit' : 'chromium', phone = has('phone'), shots = rest.find((x) => x.startsWith('shots='))?.slice(6)
if (shots) mkdirSync(shots, { recursive: true })
const b = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {})
const look = phone ? { ...pw.devices[engine === 'webkit' ? 'iPhone 15' : 'Pixel 7'] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }
delete look.defaultBrowserType
let bad = 0, expect401 = false
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, more) }
const watch = (p) => {
  p.on('console', (m) => { if (m.type() === 'error' && !(shots && engine === 'webkit' && /stylesheet/.test(m.text())) && !(expect401 && /40[0-9]|429/.test(m.text()))) { bad++; console.log('FAIL console', m.text().slice(0, 300)) } })
  p.on('pageerror', (e) => { bad++; console.log('FAIL page error', e.message) })
  p.on('request', (r) => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) { bad++; console.log('FAIL outside request', r.url()) } })
}
const shot = (p, name) => shots && p.screenshot({ path: `${shots}/${name}-${engine}-${phone ? 'phone' : 'laptop'}.png` })
const c = await b.newContext(look), p = await c.newPage(), s = (f, x) => p.evaluate(f, x)
watch(p)
if (has('slow')) { const d = await c.newCDPSession(p); await d.send('Network.enable'); await d.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 }) }
let t = Date.now()
const since = () => `${((Date.now() - t) / 1000).toFixed(1)} s`
await p.goto(url + '/#nothing-here'); await p.waitForSelector('.drawn'); check('the password page opens', true, since())
await p.evaluate(() => document.fonts.ready)
await shot(p, 'door')
check('one field, labelled, for a password manager', await s(() => { const f = document.querySelector('#password'); return f.labels[0].textContent === 'Password' && f.autocomplete === 'current-password' && !!document.querySelector('[autocomplete=username]') }))
check('nothing in it says who the family is', !/vale|juniper|otis/i.test(await p.content()))
check('it fits the screen', await s(() => document.querySelector('main').getBoundingClientRect().right < innerWidth - 10 && document.querySelector('.open').getBoundingClientRect().bottom < innerHeight))
if (has('door')) { await b.close(); process.exit(bad ? 1 : 0) }
await p.click('#show'); check('Show shows it', (await p.getAttribute('#password', 'type')) === 'text'); await p.click('#show')
expect401 = true
await p.fill('#password', 'not this one'); await p.click('.open'); await p.waitForSelector('.wrong')
check('a wrong one says so, and keeps the focus in the field', await s(() => document.activeElement.id === 'password' && document.querySelector('#note').textContent.startsWith("That isn't"))); await p.evaluate(() => document.fonts.ready); await p.waitForSelector('.drawn'); await shot(p, 'wrong')
await p.fill('#password', ` ${password} `); await p.waitForTimeout(100); t = Date.now(); await p.keyboard.press('Enter')
await p.waitForFunction(() => window.space?.frames.length > 5, null, { timeout: 60000 }); check('the right one opens the albums', true, since())
expect401 = false
await p.waitForTimeout(1500); await shot(p, 'home')
check('Sign Out is there', await p.isVisible('.sign-out button'))
const ids = await s(() => ({ photo: window.space.items.find((i) => i.k === 'p' && !i.r).id, film: window.space.items.filter((i) => i.k === 's').at(-2).id, last: window.space.items.at(-1).id }))
const open = async (id) => { await s((id) => window.space.go(window.space.items.findIndex((i) => i.id === id), 4), id); await p.waitForTimeout(1800) }
await open(ids.photo); await shot(p, 'picture'); check('a picture opens', await s(() => window.space.open >= 0))
t = Date.now(); await s((id) => window.space.go(window.space.items.findIndex((i) => i.id === id), 4), ids.film)
await p.waitForFunction(() => window.space.video && !window.space.video.paused && window.space.video.currentTime > 0 && window.space.video.readyState >= 3, null, { timeout: 40000 }); check('a film plays', true, since())
const starts = () => s(() => { const it = window.space.items[window.space.open], still = it.pt !== undefined && it.b - it.pt > Math.max(8, it.b * 0.4) ? it.pt : 0; return { from: Math.min(still, it.b - 0.5), now: window.space.video.currentTime } })
{ const v = await starts(); check('from its still, on its own clock', v.now >= v.from - 0.3 && v.now < v.from + 6, `${v.now.toFixed(1)} from ${v.from.toFixed(1)}`) }
t = Date.now(); const end = await s(() => { const i = window.space.items[window.space.open]; window.space.seekFilm(i.b - 6); return i.b })
await p.waitForFunction((end) => { const v = window.space.video; return !v.seeking && v.currentTime > end - 6.5 && v.readyState >= 3 }, end, { timeout: 40000 }); check('and jumps near its end', true, since())
await p.waitForTimeout(700); await shot(p, 'film')
check('its length matches the file', await s(() => { const i = window.space.items[window.space.open], d = window.space.video.duration; return i.a === 0 && i.b < d && d - i.b < 0.4 }), await s(() => `${window.space.items[window.space.open].b} of ${window.space.video.duration}`))
await p.waitForFunction(() => window.space.video.currentTime < 4, null, { timeout: 15000 }).then(() => check('then starts over', true), () => check('then starts over', false))
// A picture whose moment isn't drawn from its year, opened from a link. Going back from one once lost every album until a reload.
{ const i = await s(() => { const w = window.space; return w.groups.find((g) => !g.items.some((i) => w.layouts[1].alpha[i] > 0))?.items[0] ?? -1 })
  check('there is a moment that waits behind its year', i >= 0)
  if (i >= 0) for (const way of ['Escape', 'the button', "the browser's Back"]) {
    const l = await c.newPage(); watch(l)
    await l.goto(`${url}/#${await s((i) => window.space.items[i].id, i)}`); await l.waitForFunction(() => window.space?.open >= 0, null, { timeout: 60000 }); await l.waitForTimeout(2000)
    const seen = []
    for (let k = 0; k < 2; k++) {
      if (way === 'Escape') await l.keyboard.press('Escape'); else if (way === 'the button') await l.click('.way-back'); else await l.goBack({ waitUntil: 'commit' }).catch(() => {})
      await l.waitForTimeout(2500)
      seen.push(await l.evaluate(() => { const w = window.space, c = w.cur; return [...w.order].some((i) => !Number.isFinite(c[i * 4])) ? -1 : [...w.order].filter((i) => w.alpha[i] > 0.3 && c[i * 4] > 0 && c[i * 4] < w.W).length }))
    }
    check(`going back from it with ${way} still shows the albums`, seen.every((n) => n > 0), seen.join(', then ')); await l.close()
  } }
// Back home, then Play and the search.
await s(() => window.space.go(window.space.centerItem(), 0)); await p.waitForTimeout(2500)
await p.click(':is(.dock, .corner) .play')
await p.waitForFunction(() => window.space.reel?.open.x > 0.97, null, { timeout: 15000 }).then(() => check('Play opens an album', true), () => check('Play opens an album', false))
await p.keyboard.press('ArrowRight'); await p.waitForFunction(() => window.space.reel?.n === 1, null, { timeout: 15000 }).then(() => check('and goes on to the next picture', true), () => check('and goes on to the next picture', false))
await p.waitForTimeout(1500); await shot(p, 'play'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !window.space.reel, null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1500)
const every = await s(() => window.space.order.length), sent = [], note = (r) => sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`)
p.on('request', note); p.on('framenavigated', (f) => sent.push(f.url()))
/** Types a search and waits for its files, since the first one has eight megabytes to read. */
const hunt = async (w) => {
  if (await p.$(':is(.dock, .corner) .find.set')) await p.click(':is(.dock, .corner) .find.set .what'); else if (await p.$(':is(.dock, .corner) button.find')) await p.click(':is(.dock, .corner) button.find')
  await p.waitForSelector(':is(.dock, .corner) .find input', { timeout: 15000 }); await p.waitForTimeout(3600); await p.click(':is(.dock, .corner) .find input'); await p.fill(':is(.dock, .corner) .find input', ''); await p.keyboard.type(w, { delay: 40 }); await p.waitForTimeout(has('slow') ? 45000 : 4000); await p.keyboard.press('Enter'); await p.waitForTimeout(4000)
  return s(() => ({ set: !!document.querySelector('.find.set'), n: window.space.order.length, starts: [...window.space.startAt] }))
}
{ const f = await hunt(word); check('a search brings its pictures down', f.set && f.n > 0 && f.n < every, `${f.n} of ${every}`)
  check('it read the search files', ['search.json', 'pictures.bin', 'words.bin', 'words.txt'].every((n) => sent.some((x) => x.includes(`/lib/search/${n}`))))
  // Only films found by what's in them have a second to start at.
  const film = f.starts.find(([id]) => id)
  if (!film) check('a film is found by what is in it', false)
  else {
    await s((id) => window.space.go(window.space.items.findIndex((i) => i.id === id), 4), film[0])
    await p.waitForFunction(() => window.space.video && !window.space.video.paused && window.space.video.currentTime > 0 && window.space.video.readyState >= 3 && !window.space.video.seeking, null, { timeout: 40000 }).catch(() => {})
    const v = await s((id) => { const x = window.space, i = x.items.findIndex((it) => it.id === id); return { now: x.video?.currentTime ?? -1, long: x.items[i].b, where: `open ${x.open} of ${i}, group ${x.groupOf[i]}, zoom ${x.z.x.toFixed(2)}, film ${x.video ? `ready ${x.video.readyState}, ${x.video.paused ? 'paused' : 'playing'}` : 'none'}` } }, film[0])
    check('a film found that way opens at that second', film[1] <= v.long && v.now >= Math.min(film[1], v.long - 0.5) - 0.3 && v.now < film[1] + 6, `${v.now.toFixed(1)} from ${film[1].toFixed(1)} of ${v.long.toFixed(1)}, ${v.where}`)
    await shot(p, 'found'); await s(() => window.space.go(window.space.centerItem(), 0)); await p.waitForTimeout(2500)
  }
}
{ const f = await hunt(none); check('what is hidden never comes up', !f.set || f.n === every, `${f.n}`); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(2500)
  // The one before is still set, since nothing was found instead of it.
  if (await p.$(':is(.dock, .corner) .find.set')) await p.click(':is(.dock, .corner) .find.set button:last-child'); await p.waitForTimeout(3000)
  check('Show Everything Again brings them all back', await s((n) => window.space.order.length === n, every)) }
{ const typed = [word, none].filter((w) => sent.some((x) => decodeURIComponent(x).toLowerCase().includes(w.toLowerCase()))); check('nothing typed is in an address or leaves the browser', !typed.length && !(await p.evaluate((w) => location.href.includes(w), word))) }
p.off('request', note)
await p.waitForTimeout(2500); await shot(p, 'search')
// The next day: a closed browser that kept its cookies, and a link someone sent.
const kept = await c.storageState(), next = await b.newContext({ ...look, storageState: kept }), q = await next.newPage(); watch(q)
await q.goto(`${url}/#${ids.last}`); await q.waitForFunction(() => window.space?.open >= 0, null, { timeout: 60000 }).catch(() => {})
check('the next day it opens without asking, on the picture in the link', (await q.evaluate(() => window.space?.items[window.space.open]?.id)) === ids.last)
await next.close()
// The sign-in ends while a picture is open. (From the albums it comes back to the albums.)
await s(() => window.space.go(window.space.order[1], 4)); await p.waitForFunction(() => window.space.open >= 0 && location.hash.length > 1, null, { timeout: 15000 }).catch(() => {})
expect401 = true
await c.clearCookies(); await s(() => sessionStorage.clear())
// What's already on the screen stays. The first picture it doesn't have yet is what finds out.
for (let i = 3; i < 110 && !(await p.$('#password')); i += 8) { await s((i) => window.space?.go(window.space.order[i % window.space.order.length], 4), i).catch(() => {}); await p.waitForTimeout(700) }
await p.waitForSelector('#password', { timeout: 5000 }).then(() => check('a sign-in that ended goes to the password page', true), () => check('a sign-in that ended goes to the password page', false))
const at = p.url().split('#')[1]
await p.fill('#password', password); await p.click('.open'); await p.waitForFunction(() => window.space?.open >= 0, null, { timeout: 60000 }).catch(() => {})
check('and signing in again goes back to the same picture', !!at && (await s(() => window.space?.items[window.space.open]?.id)) === at, `${at} then ${await s(() => window.space?.items[window.space.open]?.id)}`)
await s(() => window.space.go(window.space.centerItem(), 0)); await p.waitForTimeout(1800)
await p.click('.sign-out button'); await p.waitForSelector('#password'); check('Sign Out goes to the password page', true)
await p.goBack().catch(() => {}); await p.waitForTimeout(1500); check('and Back shows nothing', !!(await p.$('#password')) && !(await p.$('main.app')))
check('and a picture asked for by address is refused', (await c.request.get(`${url}/lib/catalog.json`)).status() === 401)
await b.close()
console.log(bad ? `${bad} went wrong` : 'All fine')
process.exit(bad ? 1 : 0)
