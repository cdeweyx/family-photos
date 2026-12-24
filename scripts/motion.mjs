// Replays real hand movements and logs every frame: how soon it answers, and whether anything jumps or stalls.
//   node scripts/motion.mjs <url> [only] [--csv dir]
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const [url, ...rest] = process.argv.slice(2)
const csv = rest.includes('--csv') ? rest[rest.indexOf('--csv') + 1] : null
const only = rest[0] && !rest[0].startsWith('--') ? rest[0] : null
// --part 1/3 runs a third of them, so three can go side by side.
const [part, of] = rest.includes('--part') ? rest[rest.indexOf('--part') + 1].split('/').map(Number) : [1, 1]
if (csv) mkdirSync(csv, { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, bypassCSP: true })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(url.replace(/\/$/, '') + '/?still')
await page.waitForFunction(() => window.space?.order?.length > 20)
await page.waitForTimeout(1500)
const cdp = await page.context().newCDPSession(page)
await page.evaluate(() => {
  // One row per frame, in screen pixels: the picture being followed, closeness, and the camera.
  window.__rows = []
  window.__follow = -1
  const s = window.space, real = s.tick
  addEventListener('wheel', () => { window.__in ??= performance.now() }, { capture: true, passive: true })
  for (const k of ['pointerdown', 'keydown', 'pointerup']) addEventListener(k, () => { window.__in ??= performance.now() }, true)
  const loop = (t) => {
    requestAnimationFrame(loop)
    if (!window.__on) return
    s.place()
    const i = window.__follow, o = i * 4
    window.__rows.push([t, s.cur[o], s.cur[o + 1], s.cur[o + 2], s.z.x, s.cam.x])
  }
  requestAnimationFrame(loop)
  void real
})
const wheel = (dx, dy, x, y, ctrl) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, modifiers: ctrl ? 2 : 0 })
const wait = (ms) => page.waitForTimeout(ms)
// A trackpad flick: fingers for about 110 ms, then the system's own glide, one event a frame.
const flick = async (peak, { x = 720, y = 450, dir = 1, vert = false } = {}) => {
  const d = []
  for (const k of [0.15, 0.45, 0.8, 1, 1, 0.92]) d.push(peak * k)
  for (let v = peak * 0.9; v > 0.6; v *= 0.945) d.push(v)
  const t0 = Date.now()
  for (let i = 0; i < d.length; i++) { await wheel(vert ? 0 : d[i] * dir, vert ? d[i] * dir : 0, x, y); const due = t0 + (i + 1) * 16.7 - Date.now(); if (due > 0) await wait(due) }
}
const pinch = async (n, each, x = 720, y = 420) => { for (let i = 0; i < n; i++) { await wheel(0, each, x, y, true); await wait(14) } }
const at = (level, pick = 'i.d.startsWith("2003")&&i.face>0.3') => page.evaluate(([level, pick]) => {
  const s = window.space, f = new Function('i', 'return ' + pick)
  const n = s.items.findIndex((i, k) => s.groupOf[k] >= 0 && f(i))
  s.setPointer(-1e4, -1e4, false); s.go(n, level, { remember: false }); window.__follow = n; return n
}, [level, pick])
const CASES = {
  'scroll a year': [async () => { await at(1) }, async () => flick(38)],
  'scroll a year, turn back midway': [async () => { await at(1) }, async () => { const a = flick(38); await wait(330); await a.catch(() => {}); }, 0],
  'swipe one picture': [async () => { await at(4) }, async () => flick(30)],
  'small swipe on a picture': [async () => { await at(4) }, async () => flick(9)],
  'arrow key on a picture': [async () => { await at(4) }, async () => page.keyboard.press('ArrowRight')],
  'arrow key pressed three times': [async () => { await at(4) }, async () => { for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await wait(130) } }],
  'click into a year': [async () => { await at(0) }, async () => { await page.evaluate(() => space.go(window.__follow, 1)) }],
  'dive from everything to one picture': [async () => { await at(0) }, async () => { await page.evaluate(() => space.go(window.__follow, 4)) }],
  'back out, then change your mind': [async () => { await at(4) }, async () => { await page.keyboard.press('Escape'); await wait(260); await page.keyboard.press('ArrowUp') }],
  'arrow in the middle of a dive': [async () => { await at(1) }, async () => { await page.evaluate(() => space.go(window.__follow, 4)); await wait(280); await page.keyboard.press('ArrowRight') }],
  'scrub in the middle of a dive': [async () => { await at(1) }, async () => { await page.evaluate(() => space.go(window.__follow, 2)); await wait(220); await page.evaluate(() => { const s = window.space; const p = (s.stripL.rect[window.__follow * 4] - (s.stripL.width - s.W) / 2 - s.stripX0()) / s.stripW(); s.scrub(p + 0.002) }); await wait(200); await page.evaluate(() => space.scrubEnd()) }],
  'pinch in slowly': [async () => { await at(1) }, async () => pinch(60, -4)],
  'pinch out from a picture': [async () => { await at(4) }, async () => pinch(24, 8)],
  'flick into the end': [async () => { await at(1, 'i.d.startsWith("2009")&&i.face>0.3'); await page.evaluate(() => { const s = window.space; s.step(1); s.cam.set(s.layouts[1].width - s.W + s.W * 0.06 - 420) }) }, async () => { await page.mouse.move(900, 450); await page.mouse.down(); for (let i = 1; i <= 7; i++) { await page.mouse.move(900 - i * 55, 450); await wait(12) } await page.mouse.up() }],
}
let bad = 0
for (const [n, [name, [setup, act]]] of Object.entries(CASES).entries()) {
  if (n % of !== part - 1) continue
  if (only && !name.includes(only)) continue
  await setup(); await wait(1500)
  await page.evaluate(() => { window.__rows = []; window.__in = null; window.__on = true; window.__act = performance.now() })
  await wait(60)
  await act(); await wait(1500)
  const { rows, t0 } = await page.evaluate(() => { window.__on = false; return { rows: window.__rows, t0: window.__in ?? window.__act + 60 } })
  // Position on screen as one number per frame: where, and how big (log), so a zoom counts too.
  const v = [], P = rows.map((r) => [r[1], r[2], Math.log(Math.max(1, r[3])) * 400])
  for (let i = 1; i < rows.length; i++) { const dt = Math.max(8, rows[i][0] - rows[i - 1][0]) / 16.667; v.push(P[i].map((x, k) => (x - P[i - 1][k]) / dt)) }
  // A jolt is a change of speed from one frame to the next, in pixels per frame.
  const jolt = v.map((a, i) => (i ? Math.hypot(...a.map((x, k) => x - v[i - 1][k])) : 0))
  const speed = v.map((a) => Math.hypot(...a))
  const peak = Math.max(...speed), worst = Math.max(...jolt), wi = jolt.indexOf(worst)
  const first = rows.findIndex((r, i) => i && r[0] >= t0 - 1 && speed[i - 1] > 0.05)
  let stall = 0
  const live = speed.findLastIndex((s) => s > 1)
  for (let i = speed.findIndex((s) => s > 1), run = 0; i >= 0 && i < live; i++) { run = speed[i] < 0.15 ? run + 1 : 0; stall = Math.max(stall, run) }
  const settle = live > 0 ? rows[live + 1][0] - t0 : 0
  const r = { answer: first < 0 ? NaN : rows[first][0] - t0, peak, jolt: worst, share: worst / Math.max(1, peak), when: rows[wi + 1]?.[0] - t0, stall, settle, over20: rows.filter((r, i) => i && r[0] - rows[i - 1][0] > 20).length }
  if (r.share > 0.5) bad++
  console.log(name.padEnd(38), `answers ${r.answer.toFixed(0).padStart(3)} ms`, ` peak ${peak.toFixed(0).padStart(4)} px/f`, ` jolt ${worst.toFixed(1).padStart(6)} (${(r.share * 100).toFixed(0).padStart(3)}%) at ${r.when.toFixed(0).padStart(4)} ms`, ` stall ${stall}f`, ` settles ${settle.toFixed(0).padStart(4)} ms`, ` late ${r.over20}`)
  if (csv) writeFileSync(`${csv}/${name.replace(/\W+/g, '-')}.csv`, 't,x,y,w,z,cam\n' + rows.map((r) => [(r[0] - t0).toFixed(1), ...r.slice(1).map((x) => x.toFixed(4))].join()).join('\n'))
}
await browser.close()
