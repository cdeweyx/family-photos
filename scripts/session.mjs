// Plays one scripted visit, the same hand on every direction, and saves it as sheets of frames in time order.
//   node scripts/session.mjs <url> <out dir> [--size 1440x900]
// Only a mouse, a wheel and keys, the way a person would try it, so directions can be compared fairly.
import { chromium } from 'playwright'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
const [url, dir, ...rest] = process.argv.slice(2)
const opt = (k, d) => { const i = rest.indexOf('--' + k); return i < 0 ? d : rest[i + 1] }
const [width, height] = opt('size', '1440x900').split('x').map(Number)
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 1, recordVideo: { dir, size: { width, height } } })
const p = await ctx.newPage()
const t0 = Date.now(), marks = []
const mark = (name) => marks.push([name, (Date.now() - t0) / 1000])
const wait = (ms) => p.waitForTimeout(ms)
const wheel = async (dx, dy, n, gap = 16) => { for (let i = 0; i < n; i++) { await p.mouse.wheel(dx, dy); await wait(gap) } }
await p.goto(url)
await p.mouse.move(width / 2, height / 2)
mark('opening'); await wait(9500)
mark('hover'); for (let i = 0; i <= 40; i++) { await p.mouse.move(width * (0.2 + 0.6 * i / 40), height * 0.5); await wait(30) }
await p.mouse.move(width / 2, height / 2); await wait(500)
mark('scroll through time'); await wheel(60, 0, 50); await wait(900); await wheel(-140, 0, 40); await wait(1200)
mark('zoom in'); await p.keyboard.down('Control'); await wheel(0, -14, 26); await p.keyboard.up('Control'); await wait(900); await p.keyboard.down('Control'); await wheel(0, -14, 26); await p.keyboard.up('Control'); await wait(1400)
mark('click a picture'); await p.mouse.click(width / 2, height / 2); await wait(2400)
mark('next, next, next'); for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(900) }
mark('back out'); for (let i = 0; i < 3; i++) { await p.keyboard.press('Escape'); await wait(900) }
mark('end')
await ctx.close(); await b.close()
const film = readdirSync(dir).find((f) => f.endsWith('.webm'))
for (let i = 0; i < marks.length - 1; i++) {
  const [name, a] = marks[i], z = marks[i + 1][1]
  const every = (z - a) / 9
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(a), '-t', String(z - a), '-i', join(dir, film), '-vf', `fps=${(1 / every).toFixed(4)},scale=800:-2,tile=3x3:padding=6:color=0x303030`, '-frames:v', '1', join(dir, `${i + 1}-${name.replace(/[ ,]+/g, '-')}.jpg`)])
}
rmSync(join(dir, film))
console.log(marks.map(([n, t]) => `${n} ${t.toFixed(1)}s`).join(', '))
