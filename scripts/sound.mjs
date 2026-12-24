// Records what the app really plays, and checks it: is each scene at the level the catalog asks for, and does the sound
// ever start or stop with a click? Usage: node scripts/sound.mjs <url> [scenes, default 6], or IDS="a b" for particular ones
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const url = process.argv[2], count = Number(process.argv[3] ?? 6)
const base = new URL(url).origin
const cat = await (await fetch(base + '/lib/catalog.json')).json()
const films = cat.items.filter((i) => i.k === 's' && !i.quiet && !i.hidden && !i.bad && i.b - i.a > 14)
// The biggest boosts, the biggest cuts, a one-sided tape, and some in between.
const by = [...films].sort((a, b) => (b.db ?? 0) - (a.db ?? 0))
const ids = (process.env.IDS ?? '').split(' ').filter(Boolean)
const want = ids.length ? films.filter((i) => ids.includes(i.id)) : [...new Set([by[0], by.at(-1), films.find((i) => i.mono), ...Array.from({ length: count }, (_, k) => by[Math.floor(((k + 0.5) * by.length) / count)])])].filter(Boolean).slice(0, count)

const dir = mkdtempSync(join(tmpdir(), 'fp-sound-'))
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const loud = (args) => { const r = execFileSync('/bin/sh', ['-c', 'ffmpeg -hide_banner -nostats "$@" -af ebur128 -f null - 2>&1', 'sh', ...args]).toString(); return Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(r.slice(r.lastIndexOf('Summary')))?.[1]) }

async function one(it) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, bypassCSP: true })
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect, w = window
    w.tape = []
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to === this.context.destination && !this.mine) {
        const c = this.context, tap = (w.tap ??= c.createScriptProcessor(1024, 2, 2))
        if (!tap.mine) {
          tap.mine = true
          tap.onaudioprocess = (e) => w.tape.push([performance.now(), new Float32Array(e.inputBuffer.getChannelData(0)), new Float32Array(e.inputBuffer.getChannelData(1))])
          connect.call(tap, c.destination)
        }
        connect.call(this, tap)
      }
      return connect.call(this, to, ...rest)
    }
  })
  await page.goto(`${base}/?still`)
  await page.waitForFunction('window.space')
  await page.mouse.click(600, 5)
  await page.evaluate((id) => { const s = window.space, i = s.items.findIndex((x) => x.id === id); s.mute(false); s.startAt.set(id, s.items[i].a + 1); s.go(i) }, it.id)
  await page.waitForFunction('window.space.video && !window.space.video.paused && window.space.video.currentTime > 0', null, { timeout: 15000 })
  await page.waitForTimeout(1500)
  const mark = () => page.evaluate(() => [window.tape.length, window.space.video?.currentTime ?? 0])
  const [n0, t0] = await mark()
  await page.waitForTimeout(6000)
  const [n1, t1] = await mark()
  await page.evaluate(() => window.space.pauseFilm())
  await page.waitForTimeout(500)
  await page.evaluate(() => window.space.playFilm())
  await page.waitForTimeout(900)
  // Just before the end, to hear it go round.
  await page.evaluate(() => { const s = window.space, it = s.items[s.open]; s.seekFilm(it.b - 1.2) })
  await page.waitForTimeout(2600)
  await page.evaluate(() => window.space.back())
  await page.waitForTimeout(900)
  const { l, r, rate } = await page.evaluate(() => { const join = (k) => { const a = new Float32Array(window.tape.length * 1024); window.tape.forEach((b, n) => a.set(b[k], n * 1024)); let s = ''; const u = new Uint8Array(a.buffer); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }; return { l: join(1), r: join(2), rate: window.tap.context.sampleRate } })
  await page.close()
  const f = (b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length >> 2) }
  const x = f(l), y = f(r), both = new Float32Array(x.length * 2)
  for (let i = 0; i < x.length; i++) { both[i * 2] = x[i]; both[i * 2 + 1] = y[i] }
  const raw = join(dir, it.id + '.f32')
  writeFileSync(raw, Buffer.from(both.buffer, n0 * 1024 * 8, (n1 - n0) * 1024 * 8))
  const got = loud(['-f', 'f32le', '-ar', String(rate), '-ac', '2', '-i', raw])
  const src = loud(['-ss', String(t0), '-t', String(t1 - t0), '-i', `${base}/original/${it.v}`])
  // Every silence has an edge. How long did the sound take to cross it?
  const step = Math.round(rate * 0.01), env = []
  for (let i = 0; i + step <= x.length; i += step) { let s = 0; for (let j = i; j < i + step; j++) s += x[j] ** 2 + y[j] ** 2; env.push(Math.sqrt(s / step / 2)) }
  const edges = []
  for (let i = 30; i < env.length - 30; i++) {
    const quiet = (a, b) => env.slice(a, b).every((v) => v < 1e-5)
    const mean = (a, b) => Math.sqrt(env.slice(a, b).reduce((s, v) => s + v * v, 0) / (b - a))
    if (quiet(i, i + 5) && env[i - 1] >= 1e-5) { const full = mean(i - 28, i - 14); let k = i - 1; while (k > i - 30 && env[k] < full * 0.5) k--; edges.push(['stop', (i - k) * 10, full]) }
    if (quiet(i - 5, i) && env[i] >= 1e-5) { const full = mean(i + 14, i + 28); let k = i; while (k < i + 30 && env[k] < full * 0.5) k++; edges.push(['start', (k - i) * 10, full]) }
  }
  return { it, got, src, edges: edges.filter((e) => e[2] > 1e-3) }
}
const out = []
for (let k = 0; k < want.length; k += 3) out.push(...(await Promise.all(want.slice(k, k + 3).map((i) => one(i).catch((e) => ({ it: i, error: e.message.split('\n')[0] }))))))
await browser.close()
rmSync(dir, { recursive: true })
let bad = 0
for (const o of out) {
  if (o.error) { bad++; console.log(o.it.id, o.error); continue }
  const aim = o.src + (o.it.db ?? 0) - (o.it.mono ? 3 : 0), off = o.got - aim, hard = o.edges.filter((e) => e[1] < 20)      // a jump inside a film dips in 28 ms
  // One side at half level in both ears is 3 dB less than that side alone.
  const ok = Math.abs(off) < 1.2 && !hard.length
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'BAD ', o.it.id, `file ${o.src} ${(o.it.db ?? 0) >= 0 ? '+' : ''}${o.it.db ?? 0} dB, played ${o.got} (off by ${off.toFixed(1)})${o.it.mono ? ' one-sided' : ''}  edges to half: ${o.edges.map((e) => e[0] + ' ' + e[1]).join(', ')} ms`)
}
process.exit(bad ? 1 : 0)
