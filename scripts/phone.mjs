// Goes through every view on a phone, upright and on its side, and says what overlaps, falls off the edge, is too small to press, or would bring back the flat color Safari lays under its own bar.
//   node scripts/phone.mjs http://127.0.0.1:1970 [chromium] [sizes=320,360,375,430,440,568,667,844,932] [shots=<folder>]
import * as pw from 'playwright'
const [url, ...rest] = process.argv.slice(2), opt = (k, d) => rest.find((x) => x.startsWith(`${k}=`))?.slice(k.length + 1) ?? d, engine = rest.includes('chromium') ? 'chromium' : 'webkit', shots = opt('shots')
const SIZES = { 320: [320, 454], 360: [360, 560], 375: [375, 603], 430: [430, 777], 440: [440, 796], 568: [568, 256], 667: [667, 311], 844: [844, 330], 932: [932, 370] }
const b = await (engine === 'chromium' ? pw.chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }) : pw.webkit.launch())
let bad = 0
const go = async (size) => {
  const [w, h] = SIZES[size], side = w > h, say = (ok, what, more = '') => { if (!ok) { bad++; console.log(`✗ ${engine} ${size}: ${what} ${more}`) } }
  const c = await b.newContext({ viewport: { width: w, height: h }, screen: side ? { width: w, height: h + 60 } : { width: w, height: h + 160 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, bypassCSP: true })
  // The page takes itself for an iPhone's Safari, signed in.
  await c.addInitScript(() => { const real = CSS.supports.bind(CSS); CSS.supports = (...a) => a[0] === '-webkit-touch-callout' || real(...a) })
  await c.route('**/lib/settings.json', async (r) => { const x = await r.fetch(); r.fulfill({ json: { ...(await x.json()), hosted: true } }) })
  const p = await c.newPage(), wait = (ms) => p.waitForTimeout(ms), s = (f, a) => p.evaluate(f, a)
  p.on('pageerror', (e) => say(false, 'an error', e.message))
  const look = async (view) => {
    if (shots) await p.screenshot({ path: `${shots}/${engine}-${size}-${view}.png`, fullPage: rest.includes('under') })
    const r = await s(() => {
      const there = (e) => { for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.1 || x.inert) return false } return true }
      const all = [...document.querySelectorAll('button, input')].filter((e) => !e.closest('.edges, .strip, .little') && there(e)).map((e) => { const q = e.getBoundingClientRect(), pad = getComputedStyle(e, '::before'), more = pad.content !== 'none' && pad.position === 'absolute' ? -2 * parseFloat(pad.top) || 0 : 0; return { t: e.getAttribute('aria-label') || e.textContent, l: q.left, r: q.right, a: q.top, b: q.bottom, h: q.height + more, ball: !!e.closest('.marbles') } }).filter((q) => q.r > 0 && q.l < innerWidth && q.b > 0 && q.a < innerHeight)
      const hit = []
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const x = Math.min(all[i].r, all[j].r) - Math.max(all[i].l, all[j].l), y = Math.min(all[i].b, all[j].b) - Math.max(all[i].a, all[j].a); if (x > 1 && y > 1) hit.push(`${all[i].t} / ${all[j].t}`) }
      // Safari looks up from the middle of the bottom edge for something fixed that's nearly as wide as the window. What's much taller than the window it leaves alone.
      const edge = [...document.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e), q = e.getBoundingClientRect(); return /fixed|sticky/.test(s.position) && s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity >= 0.1 && q.width >= innerWidth * 0.88 && q.bottom >= innerHeight - 6 && q.top < innerHeight && q.height <= innerHeight * 1.05 }).map((e) => e.className)
      return { small: all.filter((q) => q.h < 43.5 || q.r - q.l < 43.5).map((q) => `${q.t} ${Math.round(q.r - q.l)}x${Math.round(q.h)}`), off: all.filter((q) => !q.ball && (q.l < 0 || q.r > innerWidth || q.a < 0 || q.b > innerHeight)).map((q) => q.t), hit, edge, y: scrollY, bare: all.filter((q) => !q.t?.trim()).length, top: all.filter((q) => q.a < 60).map((q) => `${q.t} ${Math.round(q.l)}-${Math.round(q.r)} at ${Math.round((q.a + q.b) / 2)}`) }
    })
    say(!r.small.length, `${view}: too small to press`, r.small.join(', ')); say(!r.off.length, `${view}: off the edge`, r.off.join(', ')); say(!r.hit.length, `${view}: on top of each other`, r.hit.join(', ')); say(!r.bare, `${view}: something with no name`); say(!r.y, `${view}: the page has scrolled`)
    say(side || !r.edge.length, `${view}: Safari would lay a flat color`, r.edge.join(', '))
    if (rest.includes('where')) console.log(size, view, r.top.join(' | '))
  }
  const names = () => s(() => [...document.querySelectorAll('.corner button, .corner input')].map((e) => e.getAttribute('aria-label') || e.textContent).join())
  await p.goto(url); await p.waitForFunction(() => window.space?.frames.length > 5, null, { timeout: 30000 }); await wait(3500); await look('home')
  say((await names()) === 'Search,Sit back and let it play', 'home: Search and Play are in the corner', await names())
  say(await s(() => { const k = document.querySelector('.spine, .headline').getBoundingClientRect(), S = window.space; return S.books.every((b) => b.top > k.bottom || b.x > innerWidth) }), 'home: the name is clear of the books')
  await p.tap('.corner .find'); await wait(3300); await look('search')
  say(await s(() => { const o = document.querySelector('.sign-out button').getBoundingClientRect(); return [...document.querySelectorAll('.marbles button, .marbles span')].every((e) => { const q = e.getBoundingClientRect(); return q.bottom <= o.top + 2 || q.top >= o.bottom || q.right <= o.left || q.left >= o.right }) }), 'search: Sign Out is clear of the marbles and their names')
  await p.tap('.corner input'); await p.keyboard.type('19', { delay: 40 }); await wait(1800); await look('typed')
  await p.keyboard.press('Enter'); await wait(4000); await look('found')
  say(!!(await p.$('.corner .set')) && !!(await p.$('.corner .play')), 'found: what you looked for is beside Play')
  await p.tap('.corner .set button:last-child'); await wait(3500); say((await names()) === 'Search,Sit back and let it play', 'cleared: Search is back')
  await s(() => window.space.go(window.space.order[window.space.bandStart[1].from], 1)); await wait(2300); await look('album')
  await s(() => { const S = window.space; S.go(S.order.find((i) => S.items[i].k === 'p'), 4) }); await wait(2600); await look('photo')
  await s(() => { const S = window.space; S.go(S.order.find((i) => S.items[i].k === 's'), 4) }); await wait(2600); await look('film')
  await p.keyboard.press('Escape'); await wait(1500); await p.keyboard.press('Escape'); await wait(2200); await look('back')
  // The longest name an album has, for the way back.
  await p.tap('.dock [data-way=tradition]'); await wait(4500); await s(() => { const S = window.space; window.long = S.order.filter((i) => S.items[i].k === 'p').sort((a, b) => S.bookOf(b).length - S.bookOf(a).length)[0]; S.go(window.long, 1) }); await wait(2600); await s(() => window.space.go(window.long, 4)); await wait(2600); await look('long')
  await s(() => window.space.go(window.long, 0)); await wait(2600)
  await p.tap('.corner .play'); await wait(5000); await p.touchscreen.tap(w / 2, h * 0.4); await wait(700); await look('play')
  await c.close()
}
const list = opt('sizes', '320,360,375,430,440,568,667,844,932').split(',')
for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map((x) => go(x).catch((e) => { bad++; console.log(`✗ ${engine} ${x} stopped: ${e.message.split('\n')[0]}`) })))
await b.close()
console.log(bad ? `${bad} to look at` : `all good in ${engine} at ${list.join(', ')}`)
process.exit(bad ? 1 : 0)
