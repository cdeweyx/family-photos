// ./publish: puts the family's pictures online, changes the password, or takes it all down. README.md says when to use which.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { paths } from '../../server/paths.ts'
import { FILE_KEY, namer, NOW } from '../shared/names.ts'
import { check } from './check.ts'
import { madeUp } from './madeup.ts'
import { make, type Places, type Site } from './make.ts'
import { release, Store } from './store.ts'

const root = resolve(import.meta.dirname, '../..'), config = readFileSync(join(root, 'host/wrangler.jsonc'), 'utf8')
const setting = (k: string) => new RegExp(`"${k}": "([^"]+)"`).exec(config)![1]
const ADDRESS = setting('ADDRESS'), ACCOUNT = setting('account_id'), BUCKET = setting('bucket_name'), PROGRAM = setting('name')
const args = process.argv.slice(2), has = (f: string) => args.includes(f), what = args.find((a) => !a.startsWith('-')) ?? 'publish', fake = has('--made-up'), quiet = !process.stdout.isTTY
const home = process.env.FAMILY_KEYS ?? join(homedir(), '.config/family-photos')
/** Made-up tries never use the real password or the real file key. */
const file = (name: string) => join(home, fake ? `made-up-${name}` : name)
const KEY = 'file-key', PASSWORD = 'site-password', STORAGE = 'storage-key.json'
const stop = (s: string): never => { console.error(s); process.exit(1) }
const save = (f: string, s: string) => { mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600) }

function fileKey(make = false): string {
  if (!existsSync(file(KEY))) { if (!make) stop('There is no file key yet. Run ./publish setup first.'); save(file(KEY), randomBytes(32).toString('hex')) }
  const k = readFileSync(file(KEY), 'utf8').trim()
  return FILE_KEY.test(k) ? k : stop(`The file key at ${file(KEY)} isn't one.`)
}
function store(): Store {
  if (process.env.FAMILY_STORAGE) { const [endpoint, bucket, id, secret] = process.env.FAMILY_STORAGE.split(' '); return new Store({ endpoint, bucket, id, secret }, null) }
  const f = join(home, STORAGE)
  if (!existsSync(f)) stop('This Mac has no key to the storage yet. Run ./publish key.')
  const { id, secret } = JSON.parse(readFileSync(f, 'utf8')) as { id: string; secret: string }
  return new Store({ endpoint: `https://${ACCOUNT}.r2.cloudflarestorage.com`, bucket: BUCKET, id, secret }, fileKey())
}
/** Cloudflare's own tool, with nothing private on the command line. */
function wrangler(list: string[], input?: string, may = false): string {
  const r = spawnSync(join(root, 'node_modules/.bin/wrangler'), [...list, '--config', 'host/wrangler.jsonc'], { cwd: root, input: input ?? '', encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' } })
  if (r.status !== 0 && !may) stop(`Cloudflare's tool said no:\n${(r.stderr || r.stdout).trim().slice(-1500)}`)
  return r.status === 0 ? r.stdout : ''
}
const secrets = (o: Record<string, string>) => void wrangler(['secret', 'bulk'], JSON.stringify(o))
function password(): string {
  if (fake && !existsSync(file(PASSWORD))) save(file(PASSWORD), `paper boats ${randomBytes(4).toString('hex')}`)
  if (!existsSync(file(PASSWORD))) stop(`Put the password in ${file(PASSWORD)} first.`)
  const p = readFileSync(file(PASSWORD), 'utf8').trim()
  return p.length >= 8 ? p : stop('The password is too short. Use at least 8 letters, and three or four words is better.')
}
const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(1)} MB`)
const say = (s: string) => { if (!quiet) process.stdout.write(`\r\x1b[K${s}`); else if (/00 of|Made a film/.test(s)) console.log(s) }
const real: Places = { library: paths.library, originals: paths.originals, out: resolve(process.env.FAMILY_SITE ?? join(dirname(paths.library), 'site')) }
const places = async (): Promise<Places> => (fake ? madeUp(resolve(process.env.FAMILY_MADE_UP ?? join(root, '.context/tmp/made-up'))) : (mkdirSync(real.out, { recursive: true }), real))

function table(s: Site) {
  const by = new Map<string, [n: number, size: number, guess: number]>()
  for (const f of s.files) { const r = by.get(f.kind) ?? [0, 0, 0]; by.set(f.kind, [r[0] + 1, r[1] + f.size, r[2] + (f.guess ? 1 : 0)]) }
  const row = (a: string, b: string, c: string, d = '') => console.log(`${a.padEnd(28)}${b.padStart(8)}${c.padStart(12)}  ${d}`)
  if (!quiet) process.stdout.write('\r\x1b[K')
  row('What goes up', 'Files', 'Size')
  for (const [k, [n, size, guess]] of [...by].sort((a, b) => b[1][1] - a[1][1])) row(k, n.toLocaleString(), mb(size), guess ? `${guess === n ? 'all' : guess} not made yet, so the size is a guess` : '')
  row('Total', s.files.length.toLocaleString(), mb(s.files.reduce((a, f) => a + f.size, 0)))
  for (const n of s.notes) console.log(`- ${n}`)
  console.log(`- ${(s.films.secs / 3600).toFixed(1)} hours of film${s.films.todo ? `, ${(s.films.todo / 3600).toFixed(1)} of them still to make` : ''}`)
}

const jobs: Record<string, () => Promise<void>> = {
  async publish() {
    const p = await places(), dry = has('--dry-run')
    if (!fake && !dry && !has('--real') && !existsSync(join(p.out, 'live'))) stop("This would put the family's real pictures online for the first time. If that's a yes, run ./publish --real. To see what would go up, run ./publish --dry-run.")
    if (!dry) store()
    const s = await make(p, { dry, say })
    table(s)
    if (dry) return console.log('Nothing was sent.')
    const name = await namer(fileKey()), files = await Promise.all(s.files.map(async (f) => ({ name: await name(f.what), size: f.size, bytes: f.bytes })))
    const r = await release(store(), files, { name: await name(NOW), body: s.release }, say, process.env.FAMILY_STORAGE ? 0 : undefined)
    // One address of each kind, for ./publish check.
    const sample = [...new Map(s.files.map((f) => [f.kind + f.address.replace(/[0-9a-f]{10}.*/, ''), f.address])).values()]
    writeFileSync(join(p.out, 'last.json'), JSON.stringify({ sample }))
    if (!fake) writeFileSync(join(p.out, 'live'), '')
    if (!quiet) process.stdout.write('\r\x1b[K')
    console.log(`Sent ${r.sent.toLocaleString()} files, ${mb(r.bytes)}. Took away ${r.removed.toLocaleString()} old ones.${process.env.FAMILY_STORAGE ? "" : ` It's at ${ADDRESS}`}`)
    if (!process.env.FAMILY_STORAGE) await jobs.check()
  },
  /** Makes the program, the storage and the keys. Safe to run again. */
  async setup() {
    fileKey(true)
    const pass = password()
    if (!wrangler(['r2', 'bucket', 'info', BUCKET], undefined, true)) wrangler(['r2', 'bucket', 'create', BUCKET])
    wrangler(['deploy'])
    secrets({ PASSWORD: pass, FILE_KEY: fileKey(), SESSION_KEY: randomBytes(32).toString('hex') })
    console.log(`The front door is up at ${ADDRESS}. Next: ./publish key, then ./publish.`)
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
    wrangler(['secret', 'delete', 'PASSWORD'], 'y\n', true)
    console.log(`The door is shut: ${ADDRESS} answers nobody, signed in or not.`)
    const s = store(), name = await namer(fileKey())
    await s.remove(await name(NOW))
    if (!has('--erase')) return console.log('The pictures are still in storage, locked. ./publish up opens it again. ./publish down --erase takes them away for good.')
    const all = [...(await s.list()).keys()]
    for (let i = 0; i < all.length; i += 8) { await Promise.all(all.slice(i, i + 8).map((n) => s.remove(n))); say(`Took away ${i} of ${all.length}`) }
    if (!quiet) process.stdout.write('\r\x1b[K')
    console.log(`Took away all ${all.length.toLocaleString()} files. The ones on this Mac are untouched.`)
  },
  async up() { secrets({ PASSWORD: password() }); await jobs.publish() },
  async check() {
    const p = await places(), last = join(p.out, 'last.json')
    if (!existsSync(last)) stop('Nothing has been published yet.')
    const wrong = await check({ address: ADDRESS, password: password(), sample: JSON.parse(readFileSync(last, 'utf8')).sample, store: store() })
    const open = wrangler(['r2', 'bucket', 'dev-url', 'get', BUCKET], undefined, true)
    if (/enabled/i.test(open) && !/disabled|not enabled/i.test(open)) wrong.push('The storage has a public address. Turn it off now.')
    if (wrong.length) stop(`Something's wrong. Take it down with ./publish down.\n${wrong.map((w) => `- ${w}`).join('\n')}`)
    console.log('Checked from outside: nothing opens without the password, and everything opens with it.')
  },
}
if (!(what in jobs)) stop('Use ./publish, or ./publish with one of: --dry-run, setup, key, password, deploy, check, down, up.')
try { await jobs[what]() } catch (e) { stop((e as Error).message) }
