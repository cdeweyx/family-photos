// ./publish: puts the family's pictures online, changes the password, or takes it all down. README.md says when to use which.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { paths } from '../../server/paths.ts'
import { FILE_KEY, namer, NOW } from '../shared/names.ts'
import { check } from './check.ts'
import { madeUp, packUp } from './madeup.ts'
import { clear, make, rebound, type Places, type Site } from './make.ts'
import { dock } from './dock.ts'
import { send, Store, sweep, type Files } from './store.ts'
import { publishingTo, withConfig } from './settings.ts'

const root = resolve(import.meta.dirname, '../..')
const args = process.argv.slice(2), has = (f: string) => args.includes(f), what = args.find((a) => !a.startsWith('-')) ?? 'publish', fake = has('--made-up'), quiet = !process.stdout.isTTY
const home = process.env.FAMILY_KEYS ?? join(homedir(), '.config/family-photos')
/** Made-up tries never use the real password or the real file key. */
const file = (name: string) => join(home, fake ? `made-up-${name}` : name)
const KEY = 'file-key', PASSWORD = 'site-password', STORAGE = 'storage-key.json', /** Which films may show the date burned into them. It names scenes, so it stays on this Mac. */ DATED = 'shown-with-date.json', /** Names of people outside the family, to leave out of titles and captions (`titles`), and the few to leave out of the spoken words too (`everywhere`), what to say another way (`swaps`, pairs), and what can't go up at all (`never`). Also only on this Mac. */ OTHERS = 'names-left-out.json'
const stop = (s: string): never => { console.error(s); process.exit(1) }
const target = (() => {
  try { return publishingTo(what, fake, has('--dry-run'), process.env.FAMILY_STORAGE) }
  catch (e) { return stop((e as Error).message) }
})()
const remote = () => target ?? stop('This command has no remote destination.')
const save = (f: string, s: string) => { mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600) }

function fileKey(make = false): string {
  if (!existsSync(file(KEY))) { if (!make) stop('There is no file key yet. Run ./publish setup first.'); save(file(KEY), randomBytes(32).toString('hex')) }
  const k = readFileSync(file(KEY), 'utf8').trim()
  return FILE_KEY.test(k) ? k : stop(`The file key at ${file(KEY)} isn't one.`)
}
let opened: Files | null = null
async function store(): Promise<Files> {
  if (opened) return opened
  if (process.env.FAMILY_STORAGE) { const [endpoint, bucket, id, secret] = process.env.FAMILY_STORAGE.split(' '); return (opened = new Store({ endpoint, bucket, id, secret }, null)) }
  const { account: ACCOUNT, bucket: BUCKET } = remote()
  const f = join(home, STORAGE)
  if (!existsSync(f)) return (opened = await dock({ root, account: ACCOUNT, bucket: BUCKET, fileKey: fileKey() }))
  const { id, secret } = JSON.parse(readFileSync(f, 'utf8')) as { id: string; secret: string }
  return (opened = new Store({ endpoint: `https://${ACCOUNT}.r2.cloudflarestorage.com`, bucket: BUCKET, id, secret }, fileKey()))
}
/** Cloudflare's own tool, with nothing private on the command line. */
function wrangler(list: string[], input?: string, may = false): string {
  const r = withConfig(join(root, 'host/wrangler.jsonc'), remote(), (config) => spawnSync(join(root, 'node_modules/.bin/wrangler'), [...list, '--config', config], { cwd: root, input: input ?? '', encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' } }))
  if (r.status !== 0 && !may) stop(`Cloudflare's tool said no:\n${(r.stderr || r.stdout).trim().slice(-1500)}`)
  return r.status === 0 ? r.stdout : ''
}
/** Whether the site answers nobody. It takes Cloudflare a few seconds to tell every door, so it has to say so five times running. */
async function closed(): Promise<boolean> {
  const { address: ADDRESS } = remote()
  for (let n = 0, until = Date.now() + 45_000; Date.now() < until; await new Promise((r) => setTimeout(r, 500))) { n = (await fetch(ADDRESS, { signal: AbortSignal.timeout(5000) }).then((r) => r.status, () => 0)) === 503 ? n + 1 : 0; if (n >= 5) return true }
  return false
}
const secrets = (o: Record<string, string>) => void wrangler(['secret', 'bulk'], JSON.stringify(o))
function password(): string {
  if (fake && !existsSync(file(PASSWORD))) save(file(PASSWORD), `paper boats ${randomBytes(4).toString('hex')}`)
  if (!existsSync(file(PASSWORD))) stop(`Put the password in ${file(PASSWORD)} first.`)
  const p = readFileSync(file(PASSWORD), 'utf8').trim()
  return p.length >= 8 ? p : stop('The password is too short. Use at least 8 letters, and three or four words is better.')
}
const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`)
const say = (s: string) => { if (!quiet) process.stdout.write(`\r\x1b[K${s}`); else if (/00 of|Made a film|Waiting|Took/.test(s)) console.log(s) }
const real: Omit<Places, 'key'> = { library: paths.library, originals: fake ? '' : paths.originals, out: resolve(process.env.FAMILY_SITE ?? join(dirname(paths.library), 'site')) }
const open = !!target && existsSync(join(real.out, 'live')), madeUpAt = resolve(process.env.FAMILY_MADE_UP ?? join(root, '.context/tmp/made-up'))
const places = async (): Promise<Places> => {
  const key = fileKey(true)
  if (!fake) { mkdirSync(real.out, { recursive: true }); const list = file(DATED); if (!existsSync(file(OTHERS))) stop(`${file(OTHERS)} is missing, so there's no way to know which names stay home. Nothing was published.`); const left = JSON.parse(readFileSync(file(OTHERS), 'utf8')) as { titles: string[]; everywhere: string[]; swaps: [string, string][]; never: string[] }; if (![left.titles, left.everywhere, left.swaps, left.never].every(Array.isArray) || left.swaps.some((w) => w.length !== 2)) stop(`${file(OTHERS)} needs four lists, "titles", "everywhere", "swaps" and "never". Nothing was published.`); return { ...real, key, others: left.titles, unsaid: left.everywhere, swaps: left.swaps, never: left.never, dated: existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) as string[] : [] } }
  const p = await madeUp(madeUpAt)
  packUp(p.library)
  return { ...p, key }
}

function table(s: Site) {
  const by = new Map<string, [n: number, size: number, guess: number]>()
  for (const f of s.files) { const r = by.get(f.kind) ?? [0, 0, 0]; by.set(f.kind, [r[0] + 1, r[1] + f.size, r[2] + (f.guess ? 1 : 0)]) }
  const row = (a: string, b: string, c: string, d = '') => console.log(`${a.padEnd(28)}${b.padStart(8)}${c.padStart(12)}  ${d}`)
  if (!quiet) process.stdout.write('\r\x1b[K')
  row('What goes up', 'Files', 'Size')
  for (const [k, [n, size, guess]] of [...by].sort((a, b) => b[1][1] - a[1][1])) row(k, n.toLocaleString(), mb(size), guess ? `${guess === n ? 'all' : guess} not made yet, so the size is a guess` : '')
  row('Total', s.files.length.toLocaleString(), mb(s.files.reduce((a, f) => a + f.size, 0)))
  const total = s.files.reduce((a, f) => a + f.size, 0)
  if (total > 10e9) console.log(`- Over the 10 GB that's free. It would cost about $${((total / 1e9 - 10) * 0.015).toFixed(2)} a month.`)
  for (const n of s.notes) console.log(`- ${n}`)
  console.log(`- ${(s.films.secs / 3600).toFixed(1)} hours of film${s.films.todo ? `, ${(s.films.todo / 3600).toFixed(1)} of them still to make` : ''}`)
}

const jobs: Record<string, () => Promise<void>> = {
  async publish() {
    const p = await places(), dry = has('--dry-run'), ahead = has('--ahead'), live = join(p.out, 'live'), /** Only once: it makes a new sign-in key, which signs everyone out. */ first = !fake && has('--real') && !existsSync(live), sentBefore = join(p.out, 'sent.json')
    if (!fake && !dry && !first && !ahead && !existsSync(live)) stop("This would put the family's real pictures online for the first time. If that's a yes, run ./publish --real. To see what would go up, run ./publish --dry-run.")
    if (!dry) fileKey(true)
    // Sending ahead makes nothing, so it can run beside ./publish convert. It sends what's finished, and the next run sends the rest.
    const s = await make(p, { dry: dry || ahead, say, ...(ahead && { dist: join(root, 'web/public') }) })
    table(s)
    if (dry) return console.log('Nothing was sent.')
    const name = await namer(fileKey()), files = await Promise.all(s.files.map(async (f) => ({ name: await name(f.what), size: f.size, bytes: f.bytes }))), to = await store(), pointer = await name(NOW)
    const before: string[] = existsSync(sentBefore) ? JSON.parse(readFileSync(sentBefore, 'utf8')) : []
    writeFileSync(sentBefore, JSON.stringify([...new Set([...before, ...files.map((f) => f.name), pointer])]))
    // Ahead of time, only pictures and films go: no list, no page and no spoken words. Without the list and the pointer they're nothing but locked files with scrambled names.
    const r = await send(to, ahead ? files.filter((_, i) => /^(?:picture|film)\//.test(s.files[i].what) && !s.files[i].early) : files, say, ahead ? 2.5e6 : undefined)
    if (!quiet) process.stdout.write('\r\x1b[K')
    console.log(`Sent ${r.sent.toLocaleString()} files, ${mb(r.bytes)}.`)
    if (ahead) return console.log(`${s.files.filter((f) => f.early).length.toLocaleString()} files are waiting for a film or a large picture that isn't made yet. The site hasn't changed. Nobody can see any of it, signed in or not.`)
    await to.put(pointer, Buffer.from(s.release))
    // The real password, file key and sign-in key go in together, so there's no moment with one and not the others.
    if (first) { secrets({ PASSWORD: password(), FILE_KEY: fileKey(), SESSION_KEY: randomBytes(32).toString('hex') }); writeFileSync(live, '') }
    // The front door may still be sending the release before this one for a few seconds.
    if (!process.env.FAMILY_STORAGE) await new Promise((r) => setTimeout(r, first ? 45_000 : 15_000))
    const keep = new Set([pointer, ...files.map((f) => f.name)]), gone = await sweep(to, keep, fake ? new Set(before) : undefined)
    writeFileSync(sentBefore, JSON.stringify([...keep]))
    // One address of each kind, for ./publish check.
    writeFileSync(join(p.out, 'last.json'), JSON.stringify({ sample: [...new Map(s.files.map((f) => [f.kind + f.address.replace(/[0-9a-f]{10}.*/, ''), f.address])).values()], hidden: s.hidden }))
    console.log(`Took away ${gone.toLocaleString()} old files. The new ones are showing.`)
    if (!process.env.FAMILY_STORAGE) await jobs.check()
  },
  /** Puts up a new page around the list that's already up. The library isn't read, so it doesn't matter what state it's in. Nothing is taken away: the page before this one stays in storage, where nobody can reach it, until the next ./publish. */
  async page() {
    const { address: ADDRESS } = remote()
    if (!fake && !open) stop('The site has nothing up yet. Run ./publish first.')
    const door = await fetch(`${ADDRESS}/`, { method: 'POST', redirect: 'manual', headers: { origin: ADDRESS }, body: new URLSearchParams({ password: password() }) }), cookie = /(?:__Host-)?door=[^;]+/.exec(door.headers.get('set-cookie') ?? '')?.[0]
    if (!cookie) stop("The site didn't take the password, so there's no reading what's up. Nothing was published.")
    try {
      const live = async (f: string) => { const r = await fetch(`${ADDRESS}/${f}`, { redirect: 'manual', headers: { cookie: cookie! } }), b = Buffer.from(await r.arrayBuffer()); if (r.status === 404) return null; if (!r.ok) throw new Error(`The site answered ${r.status}. Nothing was published.`); return b }
      const s = await rebound(live), size = s.files.reduce((a, f) => a + f.size, 0)
      console.log(`The page and its list: ${s.files.length} files, ${mb(size)}. Pictures, films and words stay as they are.`)
      if (has('--dry-run')) return console.log('Nothing was sent.')
      const out = fake ? join(madeUpAt, 'site') : real.out, name = await namer(fileKey()), to = await store(), pointer = await name(NOW), files = await Promise.all(s.files.map(async (f) => ({ name: await name(f.what), size: f.size, bytes: f.bytes })))
      const sentBefore = join(out, 'sent.json'), last = join(out, 'last.json')
      if (existsSync(sentBefore)) writeFileSync(sentBefore, JSON.stringify([...new Set([...JSON.parse(readFileSync(sentBefore, 'utf8')) as string[], ...files.map((f) => f.name)])]))
      const r = await send(to, files, say)
      if (!quiet) process.stdout.write('\r\x1b[K')
      await to.put(pointer, Buffer.from(s.release))
      if (!process.env.FAMILY_STORAGE) await new Promise((r) => setTimeout(r, 15_000))
      const was = JSON.parse(readFileSync(last, 'utf8')) as { sample: string[]; hidden: string[] }
      writeFileSync(last, JSON.stringify({ ...was, sample: [...was.sample.filter((a) => /[?&]z=/.test(a)), ...s.files.map((f) => f.address)] }))
      console.log(`Sent ${r.sent} files, ${mb(r.bytes)}. The new page is showing.`)
    } finally { await fetch(`${ADDRESS}/`, { method: 'POST', redirect: 'manual', headers: { origin: ADDRESS, cookie: cookie! }, body: new URLSearchParams({ out: '1' }) }).catch(() => {}) }
    if (!process.env.FAMILY_STORAGE) await jobs.check()
  },
  /** Makes the films and large pictures ahead of time. It takes hours, sends nothing, and carries on where it stopped. */
  async convert() {
    const p = await places()
    spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).unref()
    table(await make(p, { say, dist: join(root, 'web/public'), turns: true, again: has('--again') }))
    console.log('Everything is made. Nothing was sent.')
  },
  /** Makes room on this Mac: deletes films it made, once each is found in storage at its full size and opens with the file key. Nothing changes online. */
  async clear() {
    const p = await places(), s = await make(p, { dry: true, say, dist: join(root, 'web/public') }), to = await store(), there = await to.list(), name = await namer(fileKey()), key = fileKey()
    const films = new Map(s.files.filter((f) => f.kind === 'Films' && !f.guess).map((f) => [f.own!, f])), free = () => { const d = statfsSync(p.out); return d.bavail * d.bsize }
    const gone = await clear(p.out, () => free() > 35e9, async (id) => { const f = films.get(id); if (!f) return false; const n = await name(f.what); return there.get(n) === f.size && (await to.opens(n, key)) && !(await to.opens(n, null)) })
    if (!quiet) process.stdout.write('\r\x1b[K')
    console.log(`Cleared ${gone.films} films from this Mac, ${mb(gone.size)}. They're still in storage. ${mb(free())} is free.`)
  },
  /** Makes the program, the storage and the keys. Safe to run again. */
  async setup() {
    const { address: ADDRESS, bucket: BUCKET } = remote()
    fileKey(true)
    const pass = password()
    if (!wrangler(['r2', 'bucket', 'info', BUCKET], undefined, true)) wrangler(['r2', 'bucket', 'create', BUCKET])
    wrangler(['deploy'])
    // A new sign-in key signs everyone out, so a site that's already open keeps its own.
    secrets({ PASSWORD: pass, FILE_KEY: fileKey(), ...(!open && { SESSION_KEY: randomBytes(32).toString('hex') }) })
    console.log(`The front door is up at ${ADDRESS}. Next: ./publish.`)
  },
  /** Puts new code up, and leaves the pictures alone. */
  async deploy() { wrangler(['deploy']); console.log('The program is up to date.') },
  async password() { secrets({ PASSWORD: password() }); console.log('The password is changed, and everyone is signed out.') },
  /** Keeps the storage key on this Mac. Typed in, never on the command line. */
  async key() {
    const ask = createInterface({ input: process.stdin, output: process.stdout }), id = (await ask.question('Access Key ID: ')).trim(), secret = (await ask.question('Secret Access Key: ')).trim()
    ask.close()
    if (!/^[0-9a-f]{32}$/.test(id) || !/^[0-9a-f]{64}$/.test(secret)) stop("Those don't look like the two keys. The first has 32 letters and numbers, the second has 64.")
    save(join(home, STORAGE), JSON.stringify({ id, secret }))
    console.log('Saved on this Mac, where only you can read it.')
  },
  /** Shuts the door first, since that takes seconds. Then the pictures. */
  async down() {
    const { address: ADDRESS } = remote()
    wrangler(['secret', 'delete', 'PASSWORD'], 'y\n', true)
    // Cloudflare's tool also says no when the password is already gone, so the site itself has the last word.
    const shut = await closed()
    console.log(shut ? `The door is shut: ${ADDRESS} answers nobody, signed in or not.` : "The door hasn't shut yet. Taking the pictures off it now.")
    const s = await store(), name = await namer(fileKey())
    await s.remove(await name(NOW))
    if (!shut && !(await closed())) stop(`${ADDRESS} still shows its password page. Nobody can see a picture past it, but the password is still set. Run ./publish down again, or take the address away in the Cloudflare dashboard (docs/hosting.md says where).`)
    if (!has('--erase')) return console.log('The pictures are still in storage, locked. ./publish up opens it again. ./publish down --erase takes them away for good.')
    const all = [...(await s.list()).keys()]
    for (let i = 0; i < all.length; i += 8) { await Promise.all(all.slice(i, i + 8).map((n) => s.remove(n))); say(`Took away ${i} of ${all.length}`) }
    if (!quiet) process.stdout.write('\r\x1b[K')
    console.log(`Took away all ${all.length.toLocaleString()} files. The ones on this Mac are untouched.`)
  },
  async up() { secrets({ PASSWORD: password() }); await jobs.publish() },
  async check() {
    const { address: ADDRESS, bucket: BUCKET } = remote()
    const p = await places(), last = join(p.out, 'last.json')
    if (!existsSync(last)) stop('Nothing has been published yet.')
    const wrong = await check({ address: ADDRESS, password: password(), sample: JSON.parse(readFileSync(last, 'utf8')).sample, hidden: JSON.parse(readFileSync(last, 'utf8')).hidden, store: await store() })
    const url = wrangler(['r2', 'bucket', 'dev-url', 'get', BUCKET], undefined, true)
    if (/enabled/i.test(url) && !/disabled|not enabled/i.test(url)) wrong.push('The storage has a public address. Turn it off now.')
    if (wrong.length) stop(`Something's wrong. Take it down with ./publish down.\n${wrong.map((w) => `- ${w}`).join('\n')}`)
    console.log('Checked from outside: nothing opens without the password, and everything opens with it.')
  },
}
/** The family's own site is up. There's one address, so trying things with the made-up family there would swap the real password for the throwaway one. */
if (fake && open) stop('The real site is up, so the made-up family has to stay on this Mac: node host/local.ts.')
if (!(what in jobs)) stop('Use ./publish, or ./publish with one of: --dry-run, page, convert, clear, setup, key, password, deploy, check, down, up.')
try { await jobs[what]() } catch (e) { stop((e as Error).message) } finally { (opened as Files | null)?.close() }
