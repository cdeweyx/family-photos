// Real frame times while the timeline is worked hard. Prints median, 95th, worst, and frames over budget for each run.
import { chromium } from 'playwright'
const url = process.argv[2] ?? 'http://127.0.0.1:5199/'
const only = process.argv[3]
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, bypassCSP: true })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(url)
await page.waitForFunction(() => window.space?.order?.length > 20, null, { timeout: 15000 })
await page.waitForTimeout(1500)
const run = async (name, setup, step, frames = 300) => {
  if (only && !name.includes(only)) return
  const r = await page.evaluate(async ([setup, step, frames]) => {
    const space = window.space
    new Function('space', setup)(space)
    await new Promise((r) => setTimeout(r, 1200))
    const f = new Function('space', 't', step)
    const gaps = [], work = []
    let last = performance.now()
    await new Promise((done) => {
      let n = 0
      const tick = (now) => {
        gaps.push(now - last); last = now
        const t0 = performance.now(); f(space, n / frames); work.push(performance.now() - t0)
        if (++n < frames) requestAnimationFrame(tick); else done()
      }
      requestAnimationFrame(tick)
    })
    gaps.shift()
    const s = [...gaps].sort((a, b) => a - b)
    const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
    return { median: q(0.5), p95: q(0.95), worst: s.at(-1), over20: gaps.filter((g) => g > 20).length, frames: gaps.length, fps: 1000 / (gaps.reduce((a, b) => a + b) / gaps.length) }
  }, [setup, step, frames])
  console.log(name.padEnd(22), Object.entries(r).map(([k, v]) => `${k} ${Number(v).toFixed(1)}`).join('  '))
}
await run('scrub years', 'space.go(space.order[50],1,{remember:false})', 'space.scrub(0.5-0.5*Math.cos(t*Math.PI*4))')
await run('scrub moments', 'space.go(space.order[50],2,{remember:false})', 'space.scrub(0.5-0.5*Math.cos(t*Math.PI*4))')
await run('scrub photos', 'space.go(space.order[50],4,{remember:false})', 'space.scrub(0.5-0.5*Math.cos(t*Math.PI*4))')
await run('zoom in and out', 'space.go(space.order[900],0,{remember:false})', 'if(t===0){space.pinchStart(800,400);space.pinchX=800} space.pinch(Math.exp(Math.sin(t*Math.PI*4)*0.055),800); if(t>0.996) space.pinchEnd()')
await run('magnifier', 'space.go(space.order[900],0,{remember:false})', 'space.setPointer(720+600*Math.sin(t*9),420+120*Math.cos(t*7),true)')
await browser.close()
