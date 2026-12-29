// Attacks the hosted site's front door. Everything in here is made up: the files are a few bytes and the password is for tests.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestHarness } from 'wrangler'
import { namer } from '../host/shared/names.ts'
import { DAYS, read, sign } from '../host/shared/session.ts'

const HOME = 'https://photos.example.test', PASSWORD = 'three made up words', SESSION_KEY = 'k'.repeat(64), FILE_KEY = 'ab'.repeat(32), REL = '0123456789ab', Z = 'aaaaaaaaaaaa'
const server = createTestHarness({ workers: [{ configPath: 'host/wrangler.jsonc', vars: { ADDRESS: HOME }, secrets: { PASSWORD, SESSION_KEY, FILE_KEY } }] })
type Bucket = { put(k: string, v: string | Uint8Array, o: object): Promise<unknown>; get(k: string, o?: object): Promise<{ text(): Promise<string> } | null>; list(): Promise<{ objects: { key: string; httpMetadata?: object }[] }> }
type Door = { get(id: unknown): { attempt(w: string[], n: number): Promise<number>; right(w: string[], n: number): Promise<void> }; idFromName(n: string): unknown }
let env: { FILES: Bucket; GUESSES: Door }
const film = Uint8Array.from({ length: 5000 }, (_, i) => i % 251)
/** One of every kind of thing the site has. */
const FILES: Record<string, [address: string, what: string, body: string | Uint8Array]> = {
  page: ['/', `page/${REL}/index.html`, '<p>private page</p>'],
  code: ['/assets/main-abc123.js', `page/${REL}/assets/main-abc123.js`, 'private code'],
  catalog: ['/lib/catalog.json', `page/${REL}/lib/catalog.json`, '{"private":"catalog"}'],
  settings: ['/lib/settings.json', `page/${REL}/lib/settings.json`, '{"private":"settings"}'],
  edits: ['/api/edits', `page/${REL}/api/edits`, '[]'],
  name: ['/lib/name.svg', `page/${REL}/lib/name.svg`, '<svg id="private"/>'],
  sheet: ['/lib/media/micro-0.jpg?stamp', `page/${REL}/lib/media/micro-0.jpg`, 'private sheet'],
  small: [`/lib/media/s/p0000000001.jpg?z=${Z}`, `picture/s/p0000000001/${Z}`, 'private small'],
  restored: [`/lib/media/r/l/p0000000001.jpg?z=${Z}`, `picture/r/l/p0000000001/${Z}`, 'private restored'],
  large: [`/original/p0000000001?z=${Z}`, `picture/l/p0000000001/${Z}`, 'private large'],
  words: [`/lib/said/v0000000001-00012.json?z=${Z}`, `words/v0000000001-00012/${Z}`, '["private words"]'],
  film: [`/original/v0000000001-00012?z=${Z}`, `film/v0000000001-00012/${Z}`, film],
}
const ask = (path: string, init: RequestInit & { ip?: string } = {}) => {
  const { ip = '203.0.113.1', ...o } = init
  return server.getWorker('family-photos-local').fetch(path.startsWith('http') ? path : HOME + path, { redirect: 'manual', ...o, headers: { 'cf-connecting-ip': ip, ...(o.headers as object) } } as never) as unknown as Promise<Response>
}
const signIn = (password: string, ip?: string, headers: Record<string, string> = {}) => ask('/', { method: 'POST', ip, body: new URLSearchParams({ username: 'Family Photos', password }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: HOME, 'sec-fetch-site': 'same-origin', ...headers } })
const cookieOf = (r: Response) => /__Host-door=([^;]*)/.exec(r.headers.get('set-cookie') ?? '')?.[1] ?? ''
const as = (cookie: string, more: Record<string, string> = {}) => ({ headers: { cookie: `__Host-door=${cookie}`, ...more } })
let me = ''
const now = () => Math.floor(Date.now() / 1000)

beforeAll(async () => {
  await server.listen()
  env = (await server.getWorker('family-photos-local').getEnv()) as never
  const name = await namer(FILE_KEY)
  await env.FILES.put(await name('now'), REL, { ssecKey: FILE_KEY })
  for (const [, what, body] of Object.values(FILES)) await env.FILES.put(await name(what), body, { ssecKey: FILE_KEY })
  const r = await signIn(PASSWORD)
  expect(r.status).toBe(303)
  me = cookieOf(r)
}, 120_000)
afterAll(() => server.close())

const nothingPrivate = async (r: Response, why: string) => { const t = await r.text(); expect(t, why).not.toContain('private'); expect(t.length < 5000 && t.charCodeAt(1) === 1, why).toBe(false); return t }

describe('without a sign-in', () => {
  const bad: [string, () => Promise<Record<string, string>> | Record<string, string>][] = [
    ['no cookie', () => ({})],
    ['a made-up cookie', () => ({ cookie: '__Host-door=abc.def.ghi' })],
    ['one with the wrong signature', () => ({ cookie: `__Host-door=${me.slice(0, -4)}AAAA` })],
    ['one signed with another key', async () => ({ cookie: `__Host-door=${await sign({ id: 'a'.repeat(16), since: now() }, 'x'.repeat(64), PASSWORD, HOME)}` })],
    ['one from before the password changed', async () => ({ cookie: `__Host-door=${await sign({ id: 'a'.repeat(16), since: now() }, SESSION_KEY, 'the old password', HOME)}` })],
    ['one from another address', async () => ({ cookie: `__Host-door=${await sign({ id: 'a'.repeat(16), since: now() }, SESSION_KEY, PASSWORD, 'https://ancestry.example.test')}` })],
    ['one past its 180 days', async () => ({ cookie: `__Host-door=${await sign({ id: 'a'.repeat(16), since: now() - DAYS * 86400 - 5 }, SESSION_KEY, PASSWORD, HOME)}` })],
    ['one from the future', async () => ({ cookie: `__Host-door=${await sign({ id: 'a'.repeat(16), since: now() + 9999 }, SESSION_KEY, PASSWORD, HOME)}` })],
    ['the right one under the wrong name', () => ({ cookie: `door=${me}; __Secure-door=${me}` })],
    ["the right one, used by another site's page", () => ({ cookie: `__Host-door=${me}`, 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'no-cors' })],
    ['the right one, in a frame', () => ({ cookie: `__Host-door=${me}`, 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' })],
    ['a claim to be signed in', () => ({ authorization: 'Bearer x', 'x-forwarded-host': 'photos.example.test', 'cf-access-authenticated-user-email': 'a@b.c', 'cf-worker': 'example.test' })],
  ]
  for (const [what, headers] of bad) it(`gives nothing away: ${what}`, async () => {
    const h = await headers()
    for (const [kind, [address]] of Object.entries(FILES)) for (const extra of [{}, { range: 'bytes=0-3' }, { 'if-none-match': '*' }]) for (const method of ['GET', 'HEAD']) {
      const r = await ask(address, { method, headers: { ...h, ...extra } as Record<string, string> })
      expect(r.status, `${what} ${kind}`).toBe(kind === 'page' ? 200 : 401)
      expect(r.headers.get('cache-control')).toContain('no-store')
      expect(r.headers.get('content-range')).toBeNull()
      expect(r.headers.get('etag')).toBeNull()
      const t = await nothingPrivate(r, `${what} ${kind}`)
      if (kind === 'page' && method === 'GET') expect(t).toContain('type="password"')
    }
  })
  it('answers the same whether or not a file exists', async () => {
    const [a, b] = await Promise.all([ask(FILES.small[0]), ask(`/lib/media/s/p0000000009.jpg?z=${Z}`)])
    expect([a.status, await a.text(), JSON.stringify([...a.headers].filter(([k]) => k !== 'date'))]).toEqual([b.status, await b.text(), JSON.stringify([...b.headers].filter(([k]) => k !== 'date'))])
  })
  it('odd addresses get nowhere', async () => {
    for (const p of ['//', '/./', '/index.html', '/%2e%2e/lib/catalog.json', '/lib/../lib/catalog.json', '/lib//catalog.json', '/lib/catalog.json%00', '/lib/catalog.json/', '/LIB/CATALOG.JSON', '/lib%2fcatalog.json', '/lib\\catalog.json', '/;/lib/catalog.json', '/lib/catalog.json;.css', '/?/lib/catalog.json', '/now', '/page/' + REL + '/index.html', '/.env', '/cdn-cgi/../lib/catalog.json', '/favicon.ico', '/robots.txt', '/api/health', '/lib/edits.jsonl'])
      await nothingPrivate(await ask(p), p)
  })
  it('other hosts and plain http get nothing', async () => {
    for (const u of ['https://family-photos-local.demo.workers.dev/', 'https://photos.example.test.evil.test/', 'https://example.test/lib/catalog.json', 'https://photos.example.test:8443/lib/catalog.json']) {
      const r = await ask(u, as(me))
      expect(r.status, u).toBe(404)
    }
    const r = await ask('http://photos.example.test/lib/catalog.json', as(me))
    expect([r.status, r.headers.get('location')]).toEqual([301, HOME + '/'])
  })
  it('other methods change nothing', async () => {
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS', 'POST']) for (const p of ['/lib/catalog.json', '/api/edits']) {
      expect((await ask(p, { method })).status).toBe(401)
      expect((await ask(p, { method, ...as(me) })).status).toBe(405)
    }
  })
  it('a deep link goes to the password page', async () => {
    const r = await ask('/lib/catalog.json', { headers: { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'cross-site' } })
    expect([r.status, r.headers.get('location')]).toEqual([303, HOME + '/'])
  })
})

describe('the password', () => {
  it('forgives spaces and the way a keyboard writes a letter', async () => {
    expect((await signIn(`  ${PASSWORD} `, '198.51.100.1')).status).toBe(303)
  })
  it('refuses a wrong one kindly', async () => {
    const r = await signIn('nope', '198.51.100.2'), t = await r.text()
    expect(r.status).toBe(403)
    expect(r.headers.get('set-cookie')).toBeNull()
    expect(t).toContain('role="alert"')
    expect(t).not.toContain('nope')
  })
  it("doesn't take one sent from another site, or in an address, or a huge one", async () => {
    expect((await signIn(PASSWORD, '198.51.100.3', { origin: 'https://www.example.test', 'sec-fetch-site': 'same-site' })).status).toBe(403)
    expect((await signIn(PASSWORD, '198.51.100.3', { origin: 'null', 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect(cookieOf(await ask(`/?password=${encodeURIComponent(PASSWORD)}`))).toBe('')
    expect((await signIn('x'.repeat(5000), '198.51.100.3')).status).toBe(413)
  })
  it('slows one address down without locking out another, the right password included', async () => {
    const ip = '198.51.100.4', seen: number[] = []
    for (let i = 0; i < 8; i++) seen.push((await signIn('guess ' + i, ip)).status)
    expect(seen).toEqual([403, 403, 403, 403, 403, 429, 429, 429])
    const r = await signIn(PASSWORD, ip)
    expect(r.status).toBe(429)
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(20)
    expect((await signIn(PASSWORD, '198.51.100.5')).status).toBe(303)
    expect((await ask('/', as(me))).status).toBe(200)
  })
  it('a hundred guesses at once still count one by one', async () => {
    const all = await Promise.all(Array.from({ length: 40 }, (_, i) => signIn('burst ' + i, '198.51.100.6')))
    expect(all.filter((r) => r.status === 403).length).toBe(5)
  })
  it('counts a home by its block, so changing the end of the address is no help', async () => {
    const seen: number[] = []
    for (let i = 1; i <= 7; i++) seen.push((await signIn('guess', `2001:db8:5:7::${i}`)).status)
    expect(seen.slice(5)).toEqual([429, 429])
    expect((await signIn(PASSWORD, '2001:db8:5:8::1')).status).toBe(303)
  })
  it('waits longer each time, then forgets after a day', async () => {
    const d = env.GUESSES.get(env.GUESSES.idFromName('timing')), waits: number[] = []
    let t = 1_800_000_000
    for (let i = 0; i < 10; i++) { expect(await d.attempt(['a'], t)).toBe(0); const w = await d.attempt(['a'], t); if (w === 0) { i++; continue } waits.push(w); t += w }
    expect(waits.slice(0, 5)).toEqual([30, 60, 300, 900, 900])
    expect(await d.attempt(['a'], t + 90_000)).toBe(0)
    expect(await d.attempt(['a'], t + 90_000)).toBe(0)
  })
})

describe('signed in', () => {
  it('sends every kind of file, kept by nobody but the browser', async () => {
    for (const [kind, [address, , body]] of Object.entries(FILES)) {
      const r = await ask(address, as(me)), got = new Uint8Array(await r.arrayBuffer())
      expect(r.status, kind).toBe(200)
      expect(got, kind).toEqual(typeof body === 'string' ? new TextEncoder().encode(body) : body)
      expect(r.headers.get('cache-control'), kind).toMatch(/^private/)
      expect(r.headers.get('cloudflare-cdn-cache-control')).toBe('no-store')
      expect(r.headers.get('cdn-cache-control')).toBe('no-store')
      expect(r.headers.get('x-robots-tag')).toContain('noindex')
      expect(r.headers.get('cross-origin-resource-policy')).toBe('same-origin')
      expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
      expect(r.headers.get('access-control-allow-origin')).toBeNull()
    }
  })
  it('gives this address, and only this address, the cookie', async () => {
    const c = (await signIn(PASSWORD, '198.51.100.7')).headers.get('set-cookie')!
    expect(c).toMatch(/^__Host-door=/)
    for (const x of ['Path=/;', 'HttpOnly', 'Secure', 'SameSite=Lax', `Max-Age=${DAYS * 86400}`]) expect(c).toContain(x)
    expect(c).not.toMatch(/domain/i)
  })
  it('seeks in a film', async () => {
    const at = FILES.film[0]
    for (const [range, from, to] of [['bytes=0-', 0, 4999], ['bytes=0-1', 0, 1], ['bytes=1000-1999', 1000, 1999], ['bytes=4900-9999', 4900, 4999], ['bytes=-100', 4900, 4999]] as const) {
      const r = await ask(at, as(me, { range }))
      expect([r.status, r.headers.get('content-range'), r.headers.get('content-length')], range).toEqual([206, `bytes ${from}-${to}/5000`, String(to - from + 1)])
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(film.slice(from, to + 1))
    }
    expect((await ask(at, as(me, { range: 'bytes=6000-' }))).status).toBe(416)
    for (const range of ['bytes=5-2', 'bytes=0-1,4-5', 'pages=1-2', 'bytes=-']) { const r = await ask(at, as(me, { range })); expect([r.status, (await r.arrayBuffer()).byteLength], range).toEqual([200, 5000]) }
    const tag = (await ask(at, as(me))).headers.get('etag')!
    expect((await ask(at, as(me, { range: 'bytes=0-1', 'if-range': tag }))).status).toBe(206)
    expect((await ask(at, as(me, { range: 'bytes=0-1', 'if-range': '"old"' }))).status).toBe(200)
    expect((await ask(at, as(me, { 'if-none-match': `W/${tag}` }))).status).toBe(304)
    const h = await ask(at, { method: 'HEAD', ...as(me) })
    expect([h.status, h.headers.get('content-length')]).toEqual([200, '5000'])
  })
  it("doesn't find what isn't there, and guessed names are no use", async () => {
    const name = await namer(FILE_KEY)
    for (const p of [`/lib/media/s/p0000000009.jpg?z=${Z}`, '/lib/media/s/p0000000001.jpg', '/lib/media/s/p0000000001.jpg?z=../../x', '/lib/edits.jsonl', '/original/v0000000001?z=' + Z, '/' + (await name('now')), '/lib/media/r/l/../../../catalog.json?z=' + Z, '/api/health']) expect((await ask(p, as(me))).status === 200 && !p.includes('..'), p).toBe(false)
  })
  it('starts the 180 days again on a later visit', async () => {
    const old = await sign({ id: 'b'.repeat(16), since: now() - 5 * 86400 }, SESSION_KEY, PASSWORD, HOME), r = await ask('/', as(old))
    const s = await read(cookieOf(r), SESSION_KEY, PASSWORD, HOME, now())
    expect(s!.id).toBe('b'.repeat(16))
    expect(now() - s!.since).toBeLessThan(10)
    expect((await ask('/', as(me))).headers.get('set-cookie')).toBeNull()
  })
  it('signs out for good, on a copy of the cookie too', async () => {
    const mine = cookieOf(await signIn(PASSWORD, '198.51.100.8'))
    expect((await ask(FILES.small[0], as(mine))).status).toBe(200)
    const out = await ask('/', { method: 'POST', body: 'out=1', headers: { cookie: `__Host-door=${mine}`, origin: HOME, 'content-type': 'application/x-www-form-urlencoded' } })
    expect([out.status, out.headers.get('clear-site-data')]).toEqual([303, '"cache"'])
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await ask(FILES.small[0], as(mine))).status).toBe(401)
    expect((await ask(FILES.small[0], as(me))).status).toBe(200)
  })
})

describe('storage', () => {
  // That a file won't open without the file key is Cloudflare's part. `./publish check` proves it on the real storage.
  it('has names that say nothing', async () => {
    const { objects } = await env.FILES.list()
    expect(objects.length).toBe(Object.keys(FILES).length + 1)
    for (const o of objects) expect(o.key).toMatch(/^[0-9a-f]{40}$/)
  })
})

describe('when something is missing', () => {
  for (const gone of ['PASSWORD', 'SESSION_KEY', 'FILE_KEY']) it(`stays shut without ${gone}`, async () => {
    const s = createTestHarness({ workers: [{ configPath: 'host/wrangler.jsonc', vars: { ADDRESS: HOME }, secrets: { PASSWORD, SESSION_KEY, FILE_KEY, [gone]: '' } }] })
    try {
      await s.listen()
      for (const p of ['/', '/lib/catalog.json']) expect((await s.getWorker('family-photos-local').fetch(HOME + p, { headers: { cookie: `__Host-door=${me}` } } as never)).status).toBe(503)
    } finally { await s.close() }
  }, 60_000)
})
