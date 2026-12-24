// Runs a list of steps in one page and saves a still after each, then tiles them into one sheet.
//   node scripts/frames.mjs <url> <out.png> '<json: [{"do":"js","wait":ms,"wheel":[dx,dy],"move":[x,y],"key":"Escape"}]>' [--size 1440x900] [--cols 3]
import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
const [url, out, stepsArg, ...rest] = process.argv.slice(2)
const opt = (k, d) => { const i = rest.indexOf('--' + k); return i < 0 ? d : rest[i + 1] }
const [width, height] = opt('size', '1440x900').split('x').map(Number)
const steps = JSON.parse(stepsArg)
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const page = await browser.newPage({ viewport: { width, height }, permissions: ["microphone"], deviceScaleFactor: Number(opt('dpr', '1')), hasTouch: rest.includes('--touch'), reducedMotion: rest.includes('--reduced') ? 'reduce' : 'no-preference' })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text()))
page.on('pageerror', (e) => console.log('pageerror', e.message))
page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) console.log('OUTSIDE', r.url()) })
await page.goto(url)
await page.waitForTimeout(Number(opt('first', '1200')))
const dir = join(dirname(out), 'steps-' + basename(out, '.png')); mkdirSync(dir, { recursive: true })
const files = []
for (const [i, s] of steps.entries()) {
  if (s.move) await page.mouse.move(...s.move, { steps: 4 })
  if (s.click) await page.mouse.click(...s.click)
  if (s.wheel) for (let k = 0; k < (s.times ?? 1); k++) { await page.mouse.wheel(...s.wheel); await page.waitForTimeout(16) }
  if (s.key) await page.keyboard.press(s.key)
  if (s.type) await page.keyboard.type(s.type, { delay: 30 })
  if (s.do) { const r = await page.evaluate(s.do); if (r !== undefined && r !== null) console.log(i, JSON.stringify(r)) }
  await page.waitForTimeout(s.wait ?? 700)
  if (s.skip) continue
  const f = join(dir, `${String(i).padStart(2, '0')}.png`)
  writeFileSync(f, await page.screenshot())
  files.push(f)
}
await browser.close()
const cols = Math.min(files.length, Number(opt('cols', '3')))
const cell = Number(opt('cell', '760'))
const rows = Math.ceil(files.length / cols)
if (files.length > 1) execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex',
  files.map((_, i) => `[${i}]scale=${cell}:-2,pad=iw+6:ih+6:3:3:color=0x333333[a${i}]`).join(';') + ';' + files.map((_, i) => `[a${i}]`).join('') + `xstack=inputs=${files.length}:fill=black:layout=` +
  files.map((_, i) => { const c = i % cols, r = Math.floor(i / cols); return (c ? Array(c).fill('w0').join('+') : '0') + '_' + (r ? Array(r).fill('h0').join('+') : '0') }).join('|'), out])
console.log(files.length, 'stills', out)
void rows
