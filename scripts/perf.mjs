// How fast it is for someone using it, against limits. Run it when nothing else is busy, on a scratch library (see walk.mjs):
//   node scripts/perf.mjs http://127.0.0.1:1970 [--phone] [--webkit] [--slow 4] [--only sort,album] [--json out.json]
// --phone is a 390 x 844 screen at 3x with a processor four times slower. Safari's engine can't be slowed or asked about memory, so those lines are left out there.
import os from 'node:os'
import { writeFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
const [url, ...rest] = process.argv.slice(2), has = (k) => rest.includes('--' + k), opt = (k, d) => (has(k) ? rest[rest.indexOf('--' + k) + 1] : d)
const phone = has('phone'), safari = has('webkit'), slow = safari ? 1 : Number(opt('slow', phone ? 4 : 1)), only = opt('only', '').split(',').filter(Boolean)
/** What's allowed. A slower processor gets more time to load, and nothing else. */
const LIMIT = { first: phone ? 2500 : 1200, sharp: phone ? 5000 : 2500, press: 34, late: 1, script: phone ? 16 : 8, megabytes: 16, rest: 2, heap: 25, card: phone ? 380 : 1000, picture: 20, film: 40 }
let bad = 0
const out = {}, r1 = (n) => Math.round(n * 10) / 10
const line = (what, n, unit, limit, more = '') => { const ok = limit === undefined || n <= limit; if (!ok) bad++; out[what] = r1(n); console.log(ok ? 'ok  ' : 'OVER', what.padEnd(34), `${r1(n)} ${unit}`.padEnd(12), limit === undefined ? '' : `limit ${limit}`.padEnd(12), more) }
const b = safari ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] })
const p = await b.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 2, hasTouch: phone, isMobile: phone && !safari, bypassCSP: true })
p.on('pageerror', (e) => { bad++; console.log('FAIL', e.message) })
let bytes = 0
p.on('response', (r) => { bytes += Number(r.headers()['content-length'] ?? 0) })
const cdp = safari ? null : await p.context().newCDPSession(p)
if (cdp && slow > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
const wait = (ms) => p.waitForTimeout(ms), ev = (f, x) => p.evaluate(f, x)
console.log(`${safari ? "Safari's engine" : 'Chromium'}, ${phone ? 'phone' : 'laptop'}${slow > 1 ? `, processor ${slow}x slower` : ''}, load ${os.loadavg()[0].toFixed(1)}`)

// Opening it cold.
await p.addInitScript(() => {
  const t = (window.__t = {})
  const look = () => {
    const s = window.space
    if (s?.frames.length && !t.first) t.first = performance.now()
    if (t.first) { const on = [...s.order].filter((i) => s.front[i] && s.cur[i * 4] > 0 && s.cur[i * 4] < s.W); if (on.length && on.every((i) => s.gpu.tex.mid.slotOf[i] >= 0)) return void (t.sharp = performance.now()) }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})
await p.goto(url); await p.waitForFunction(() => window.__t.sharp, null, { timeout: 60000 })
const t = await ev(() => window.__t)
line('first picture', t.first, 'ms', LIMIT.first); line('every cover sharp', t.sharp, 'ms', LIMIT.sharp); await wait(1500)
line('downloaded by then', bytes / 1e6, 'MB', LIMIT.megabytes)

await ev(() => {
  const s = space, m = (window.__m = { gaps: [], work: [], on: false, pressed: 0, answer: 0 }), real = s.tick
  let last = 0
  s.tick = (t) => { const t0 = performance.now(); real(t); if (m.on) { m.work.push(performance.now() - t0); if (last) m.gaps.push(t - last) } last = m.on ? t : 0; if (m.pressed && !m.answer) m.answer = performance.now() - m.pressed }
  addEventListener('click', () => { m.pressed = performance.now(); m.answer = 0 }, true)
})
const heap = async () => { if (!cdp) return 0; await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6 }
const start = await heap()
// Every move. Late is a frame that took over 25 ms to come.
const move = async (name, act, ms) => {
  if (only.length && !only.some((o) => name.includes(o))) return void (await act(), await wait(ms))
  await ev(() => { const m = window.__m; m.gaps = []; m.work = []; m.on = true; m.pressed = m.answer = 0 })
  await act(); await wait(ms)
  const m = await ev(() => { window.__m.on = false; return window.__m })
  const work = m.work.sort((x, y) => x - y)
  line(name, m.gaps.filter((g) => g > 25).length, 'late', LIMIT.late, `of ${m.gaps.length}, worst ${r1(Math.max(0, ...m.gaps))} ms, script ${r1(work[work.length >> 1] ?? 0)} ms, worst ${r1(work.at(-1) ?? 0)}`)
  out[name + ' worst'] = r1(Math.max(0, ...m.gaps)); out[name + ' script'] = r1(work[work.length >> 1] ?? 0)
  if (m.answer) line('  answers in', m.answer, 'ms', LIMIT.press)
  return m
}
await move('sort by person', () => p.click('[data-way=person]'), 3000)
await move('sort by year', () => p.click('[data-way=year]'), 3000)
await move('open an album', () => ev(() => space.enter(2)), 1400)
await move('scroll it', async () => { for (let i = 0; i < 40; i++) { await ev(() => space.scroll(50)); await wait(14) } }, 400)
await move('album far along', () => ev(() => space.openYear(9)), 1200)
await move('open a picture', () => ev(() => space.go(space.frontAt(9), 4)), 1300)
await move('next picture', () => ev(() => space.step(1)), 800)
await move('fill the screen', () => ev(() => space.onTapOpen()), 900); await ev(() => space.onTapOpen()); await wait(700)
await move('zoom into it', () => ev(() => { const s = space; s.pinchStart(s.W / 2, s.H / 2); s.pinching = false; s.z.response = 0.5; s.z.to = 4.8 }), 900)
await ev(() => space.back()); await wait(700)
await move('back to the album', () => ev(() => space.go(space.centerItem(), 1)), 1200)
await move('a film starts', () => ev(() => space.go([...space.order].find((i) => space.items[i].k === 's' && space.layouts[1].alpha[i] && space.items[i].b - space.items[i].a > 10), 4)), 2600)
await move('close the album', () => ev(() => space.go(space.centerItem(), 0)), 1500)
await move('everything goes up', () => ev(() => space.throwUp()), 2200)
await move('and comes down', () => ev(() => space.settle()), 2200)

// A long visit, quickly: every album, a picture in each, and back.
const n = await ev(() => space.books.length)
if (!only.length) for (let k = 0; k < n; k++) { await ev((k) => space.openYear(k), k); await wait(260); await ev((k) => space.go(space.frontAt(k), 4), k); await wait(260); await ev(() => space.step(1)); await wait(160); await ev(() => space.go(space.centerItem(), 0)); await wait(260) }
await wait(1200)
if (cdp) line('memory kept after a long visit', (await heap()) - start, 'MB', LIMIT.heap)
line('on the graphics card', await ev(() => {
  // From what was asked for: every pool, every size of it, and the screen.
  const x = space.gpu.tex, pool = (q) => q.spec.cell[0] * q.spec.grid[0] * q.spec.cell[1] * q.spec.grid[1] * q.spec.layers * 4 * (q.spec.mips > 1 ? 1.33 : 1), c = space.cat.micro
  return (pool(x.mid) + pool(x.large) + pool(x.flip) + c.page * c.page * c.pages * 4 * 1.33 + space.W * space.H * space.gpu.dpr ** 2 * 4 * 3) / 1e6
}), 'MB', LIMIT.card)

// Left alone.
await ev(() => { space.setPointer(-1e4, -1e4, false); space.flock.still = 1e3; space.flock.calm = Math.min(space.flock.calm, 0.01) }); await wait(4000)
const rest0 = cdp && (await cdp.send('Performance.enable'), (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value)
const drawn = await ev(async () => { const c = space.gpu.gl, real = c.drawArraysInstanced.bind(c), one = c.drawArrays.bind(c); let n = 0; c.drawArraysInstanced = (...a) => { n++; real(...a) }; c.drawArrays = (...a) => { n++; one(...a) }; await new Promise((r) => setTimeout(r, 3000)); c.drawArraysInstanced = real; c.drawArrays = one; return n })
line('pieces drawn while left alone', drawn, '', 0)
if (cdp) line('processor while left alone', (((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value - rest0) / 3) * 100, '%', LIMIT.rest * slow)

// The server on its own.
const ids = await ev(() => [...space.order].filter((_, k) => k % 97 === 0).slice(0, 20).map((i) => space.items[i].id)), films = await ev(() => [...new Set(space.items.filter((i) => i.v).map((i) => i.v))].slice(0, 6))
const time = async (f) => { const l = []; for (const x of f) { const t0 = performance.now(); const r = await fetch(...x); await r.arrayBuffer(); if (!r.ok) throw new Error(String(r.status)); l.push(performance.now() - t0) } return Math.max(...l.slice(1)) }
line('server: slowest picture', await time(ids.map((i) => [new URL(`/lib/media/m/${i}.jpg`, url)])), 'ms', LIMIT.picture)
line('server: slowest piece of film', await time(films.map((v) => [new URL(`/original/${v}`, url), { headers: { range: 'bytes=5000000-6000000' } }])), 'ms', LIMIT.film)
console.log(`load after ${os.loadavg()[0].toFixed(1)}`, bad ? `${bad} over` : 'all within limits')
if (opt('json')) writeFileSync(opt('json'), JSON.stringify(out, null, 1))
await b.close(); process.exit(bad ? 1 : 0)
