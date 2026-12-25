// The first few minutes: the page is there before any picture is, and clearing a search brings everyone back. Run it against a scratch library, like walk.mjs:
//   node scripts/first.mjs http://127.0.0.1:1970 [--webkit] [--phone]
import { chromium, webkit } from 'playwright'
const [url, ...rest] = process.argv.slice(2), phone = rest.includes('--phone')
if (new URL(url).port === '1969') throw new Error('Not on the real library.')
const b = rest.includes('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
let bad = 0
const check = (what, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, more) }
p.on('pageerror', (e) => { bad++; console.log('FAIL page error', e.message) })
const s = (f, x) => p.evaluate(f, x), wait = (ms) => p.waitForTimeout(ms), until = (f, ms = 8000) => p.waitForFunction(f, null, { timeout: ms }).then(() => true, () => false)

// Not one picture answers until it's told to.
let go; const held = new Promise((r) => (go = r)); let asked = 0
await p.route(/\/lib\/media\//, async (r) => { asked++; await held; await r.continue().catch(() => {}) })
await p.goto(url + '/')
check('the page is drawn before any picture comes', await until(() => window.space?.frames.length > 5 && document.querySelector('.stage canvas').style.visibility === 'visible'), `${asked} asked for`)
check('with the four words on it', await s(() => [...document.querySelectorAll('.dock [data-word]')].map((e) => e.textContent).join() === 'Year,Person,Place,Occasion'))
check('and every print is a blank', await s(() => window.space.gpu.tex.sheets.slotOf.every((x) => x < 0) && !window.space.gpu.tex.whole))
await s(() => void window.space.openYear(1)); await wait(1800)
check('an album opens without them', await s(() => window.space.z.x > 0.95 && window.space.z.x < 1.05))
await s(() => void window.space.go(window.space.centerItem(), 0)); await wait(1800)
go()
check('the pictures come up when they answer', await until(() => window.space.gpu.tex.whole, 20000))

// Looking for something, and thinking better of it.
const up = () => s(() => window.space.glass.marbles.filter((m) => m.on && m.at[2] > m.r * 0.9).length), all = () => s(() => document.querySelectorAll('.marbles button').length)
await s(() => window.space.throwUp()); await wait(3200)
const many = await all()
check('people, places and occasions are up', many > 3 && (await up()) === many, `${await up()} of ${many}`)
const field = p.locator(':is(.dock, .corner) .find input')
for (const [how, clear] of [['deleted', async () => { for (let i = 0; i < 6; i++) await p.keyboard.press('Backspace') }], ['cleared with Escape', () => p.keyboard.press('Escape')], ['cleared with its button', () => p.locator(':is(.dock, .corner) .find button').click()]]) {
  await field.focus(); await p.keyboard.type('zzqxzz', { delay: 30 }); await wait(1500)
  check(`a word like nobody's name sends them away`, (await up()) === 0)
  await clear(); await wait(1500)
  check(`and they're all back once it's ${how}`, (await up()) === many && (await s(() => [...document.querySelectorAll('.marbles button')].every((e) => Number(e.style.opacity) > 0.9))), `${await up()} of ${many}`)
}
await p.keyboard.press('Escape'); await wait(3500)
check('and none are kept once you leave', await s(() => window.space.glass.marbles.length === 0 && window.space.air.to === 0))

// One sheet of tiny pictures never comes. The rest do, and every print in sight gets a picture some other way.
await p.unroute(/\/lib\/media\//); await p.route(/micro-0\.jpg/, (r) => r.fulfill({ status: 500, body: '' }))
await p.goto('about:blank'); await p.goto(url + '/')
check('without one sheet the others still come', await until(() => { const x = window.space?.gpu.tex.sheets; return x && x.slotOf[0] < 0 && x.slotOf.slice(1).every((n) => n >= 0) }))
check('and so do sharper copies of what was on it, for all but specks', await until(() => { const w = window.space, x = w.gpu.tex; let n = 0, has = 0; for (let i = 0; i < w.items.length; i++) { const [X, Y, W, H] = w.flock.seen.subarray(i * 4, i * 4 + 4); if (w.alpha[i] < 0.5 || X < 0 || X > w.W || Y < 0 || Y > w.H || Math.max(W, H) * w.gpu.dpr < 36 || x.sheetOf(w.gpu.cellOf(i)) !== 0) continue; n++; if (x.mid.slotOf[i] >= 0) has++ } return n > 5 && has / n > 0.95 }))
check('and it only asks again in its own time', await s(async () => { const x = window.space.gpu.tex; await new Promise((r) => setTimeout(r, 300)); return x.sheets.late.length === 1 && !x.develop(new Float64Array(x.sheets.slotOf.length), 3, performance.now() / 1000) }))

// Play, before the pictures are in.
let on; const later = new Promise((r) => (on = r))
await p.unroute(/micro-0\.jpg/); await p.route(/micro-\d+\.jpg/, async (r) => { await later; await r.continue().catch(() => {}) })
await p.goto('about:blank'); await p.goto(url + '/'); await until(() => window.space?.frames.length > 5)
await p.locator(':is(.dock, .corner) .play').click(); await wait(4000)
check('it plays', await s(() => !!window.space.reel?.covers))
on()
check('and the rest keep coming behind it', await until(() => window.space.gpu.tex.sheets.slotOf.every((n) => n >= 0)) && (await s(() => !!window.space.reel)))
await b.close()
console.log(bad ? `${bad} wrong` : 'All of it works.')
process.exit(bad ? 1 : 0)
