// The main paths in WebKit, the engine Safari uses. Reports errors, outside requests and frame times.
//   node scripts/webkit.mjs <url> <out.png>
import { webkit } from 'playwright'
const [url, out] = process.argv.slice(2)
const b = await webkit.launch()
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, bypassCSP: true })
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text()))
p.on('pageerror', (e) => console.log('pageerror', e.message))
p.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) console.log('OUTSIDE', r.url()) })
await p.goto(url)
await p.waitForTimeout(2500)
const stats = (a) => { const s = a.slice().sort((x, y) => x - y); return { frames: s.length, median: s[s.length >> 1]?.toFixed(1), p95: s[Math.floor(s.length * 0.95)]?.toFixed(1), worst: s.at(-1)?.toFixed(1), over20: s.filter((x) => x > 20).length } }
const run = async (name, js, ms) => { await p.evaluate('space.frames.length = 0'); await p.evaluate(js); await p.waitForTimeout(ms); console.log(name, JSON.stringify(stats(await p.evaluate('space.frames.slice()')))) }
await run('zoom in', 'space.go(space.order[900], 2)', 2200)
await run('scrub', '(()=>{let t=0;const f=()=>{t+=1/180;space.scrub(t);if(t<1)requestAnimationFrame(f);else space.scrubEnd()};f()})()', 3600)
await run('open a picture', 'space.go(space.order[400])', 2000)
await p.screenshot({ path: out })
await run('play a scene', 'space.go(space.items.findIndex(i=>i.k==="s"&&i.comb))', 3000)
console.log('video', JSON.stringify(await p.evaluate('space.video && { t: space.video.currentTime, ready: space.video.readyState, paused: space.video.paused }')))
await b.close()
