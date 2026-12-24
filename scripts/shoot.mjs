// Drives the running app in a real browser: stills, frame sheets and frame timing.
//   node scripts/shoot.mjs <url> <out.png> [--size 1440x900] [--wait 2500] [--do "<js run in page>"]
import { chromium } from 'playwright'
const [url, out, ...rest] = process.argv.slice(2)
const opt = (k, d) => { const i = rest.indexOf('--' + k); return i < 0 ? d : rest[i + 1] }
const [width, height] = opt('size', '1440x900').split('x').map(Number)
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(opt('dpr', '2')), hasTouch: rest.includes('--touch'), reducedMotion: rest.includes('--reduced') ? 'reduce' : 'no-preference' })
const outside = []
page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) outside.push(r.url()) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text()))
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(url)
await page.waitForTimeout(Number(opt('wait', '2500')))
const act = opt('do', null)
if (act) console.log(JSON.stringify(await page.evaluate(act)))
await page.waitForTimeout(Number(opt('after', act ? '800' : '0')))
await page.screenshot({ path: out })
if (outside.length) console.log('OUTSIDE REQUESTS', outside)
await browser.close()
