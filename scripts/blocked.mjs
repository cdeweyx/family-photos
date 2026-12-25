// What films do when the browser won't have sound before a click. Run it against a scratch library, like walk.mjs:
//   node scripts/blocked.mjs http://127.0.0.1:1970 [--webkit]
// The page presses its own buttons, which a browser doesn't count as a click, and prints what it sees. Asking it anything with evaluate() would count.
import { chromium, webkit } from 'playwright'
const [url, ...rest] = process.argv.slice(2), safari = rest.includes('--webkit')
if (new URL(url).port === '1969') throw new Error('Not on the real library.')
const b = safari ? await webkit.launch() : await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=document-user-activation-required'] })
let bad = 0
const check = (what, ok, more) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(more)) }
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const open = async (at, press) => {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), seen = {}
  p.on('pageerror', (e) => check('no page error', false, e.message))
  p.on('console', (m) => { const [k, name, v] = m.text().split('~'); if (k === 'seen') seen[name] = JSON.parse(v) })
  await p.addInitScript(({ safari, press }) => {
    // Playwright's Safari lets everything play, and older ones can't be asked first. So it says no here the way they do.
    if (safari) {
      Object.defineProperty(navigator, 'userActivation', { value: undefined })
      let clicked = false
      addEventListener('pointerdown', (e) => { if (e.isTrusted) clicked = true }, true)
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () { return clicked || this.muted ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError')) }
    }
    window.look = (name) => {
      const s = window.space, r = s.reel, h = r?.shots.get(r.item), el = r ? h?.el : s.video, sound = r ? h?.sound : s.sound
      console.log(`seen~${name}~${JSON.stringify({ film: !!el, going: !!el && !el.paused, t: el?.currentTime, silent: !!el?.muted, loud: (sound?.target ?? 0) > 0, button: document.querySelector('[aria-label="Turn sound on"], [aria-label="Turn sound off"]')?.getAttribute('aria-label') })}`)
    }
    for (const [ms, what, arg] of press) setTimeout(() => (what === 'look' ? window.look(arg) : document.querySelectorAll(what)[arg ?? 0].click()), ms)
  }, { safari, press })
  await p.goto(url + '/' + at)
  return { p, seen }
}
const quiet = (what, a, z) => { check(`${what}: a film plays with nothing clicked`, a?.film && a.going && z.going && z.t > a.t + 0.8, [a, z]); check(`${what}: it's silent, and the button says so`, a?.silent && a.button === 'Turn sound on', a) }

const cat = await (await fetch(url + '/lib/catalog.json')).json(), film = cat.items.findIndex((x) => x.k === 's' && x.pl && !x.quiet)
{
  const { p, seen } = await open('', [[5000, ':is(.dock, .corner) .play'], [10000, '.little button', 8], [15500, 'look', 'a'], [17500, 'look', 'z']])
  await wait(19500); quiet('Play', seen.a, seen.z)
  const at = async (name) => { await p.evaluate((n) => window.look(n), name); await wait(100); return seen[name] }
  await p.mouse.move(700, 500); await p.mouse.move(760, 520, { steps: 4 }); await wait(700)
  await p.locator('.show .sound').click(); await wait(900)
  const on = await at('on'); await wait(1200); const on2 = await at('on2')
  check('Play: one press brings the sound', on.going && !on.silent && on.loud && on.button === 'Turn sound off', on); check('Play: and the film goes on', on2.going, on2)
  await p.keyboard.press('ArrowRight'); await wait(2500); const next = await at('next')
  check('Play: the next film has its sound', !next.film || (next.going && !next.silent && next.loud), next)
  await p.keyboard.press('m'); await wait(900); const off = await at('off')
  check('Play: sound off, and it keeps playing', (!off.film || off.going) && !off.loud && off.button === 'Turn sound on', off)
  await p.context().close()
}
{
  const { p, seen } = await open('#' + cat.items[film].id, [[8000, 'look', 'a'], [10000, 'look', 'z']])
  await wait(12000); quiet('A film opened from its address', seen.a, seen.z)
  await p.context().close()
}
await b.close()
console.log(bad ? `${bad} failed` : 'All good')
process.exit(bad ? 1 : 0)
