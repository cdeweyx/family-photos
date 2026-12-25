// The front door. Every request to a hosted site comes through here, and nothing is read from storage until the password has been checked.
// Nothing in this folder knows what the site is about: a site hands in its name, its addresses and its password page.
import type { Guesses } from './guesses.ts'
import { KEEP, namer, NOW, RELEASE, type Found } from './names.ts'
import { DAYS, fresh, read, RENEW, same, sign, type Session } from './session.ts'
export { Guesses } from './guesses.ts'

export interface Env {
  FILES: R2Bucket
  GUESSES: DurableObjectNamespace<Guesses>
  /** Where the site lives, in full. The one setting to change to move it. */
  ADDRESS: string
  PASSWORD: string
  SESSION_KEY: string
  FILE_KEY: string
}
export interface Site {
  name: string
  /** Every address the site has. `path` is just as it was sent, without the first slash. Null means there's nothing there. */
  find(path: string, asked: URLSearchParams, release: string): Found | null
  /** The password page. It's all a stranger ever sees. */
  door(o: { status: number; say?: string; wait?: number }): Response
}
const seconds = () => Math.floor(Date.now() / 1000)

export const gate = (site: Site): ExportedHandler<Env> => ({
  async fetch(req, env, ctx): Promise<Response> {
    let res: Response
    // Anything unexpected, a missing secret included, shuts the door. It never opens it.
    try { res = await answer(site, req, env, ctx) } catch { res = words(`${site.name} isn't answering right now. Try again in a minute.`, 503) }
    return sealed(res, req.method === 'HEAD')
  },
})

async function answer(site: Site, req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url), at = new URL(env.ADDRESS), path = url.pathname.slice(1)
  if (url.host !== at.host) return words('Nothing here.', 404)
  if (url.protocol !== at.protocol) return go(at.origin + '/', 301)
  if (!env.PASSWORD || !env.SESSION_KEY || !env.FILE_KEY) throw new Error('not set up')

  const look = req.method === 'GET' || req.method === 'HEAD', opening = req.headers.get('sec-fetch-mode') === 'navigate' && req.headers.get('sec-fetch-dest') !== 'iframe'
  // Another site's page, the main website's included, can link here. It can't use someone's sign-in to load anything.
  const from = req.headers.get('sec-fetch-site'), stranger = !!from && from !== 'same-origin' && from !== 'none' && !(look && opening)
  const me = stranger ? null : await signedIn(req, env, at, ctx)
  if (req.method === 'POST' && path === '') return form(site, req, env, at, me)
  if (!me) {
    if (look && path === '') return site.door({ status: 200 })
    if (look && opening) return go(at.origin + '/', 303)
    // The same answer whether or not there's anything there.
    return words('Sign in first.', 401)
  }
  if (!look) return words("This copy can't be changed.", 405, { allow: 'GET, HEAD' })

  const name = await naming(env.FILE_KEY), release = await showing(env, name)
  if (!release) return words(`${site.name} isn't up right now.`, 503)
  const found = site.find(path, url.searchParams, release), res = found ? await send(req, env, found, await name(found.name)) : words('Nothing here.', 404)
  // The page's code gets the page's rules too, since a worker goes by its own file's.
  if (found) res.headers.set('content-security-policy', PAGE)
  if (path === '' && res.ok) {
    if (seconds() - me.since > RENEW) res.headers.append('set-cookie', await cookie({ id: me.id, since: seconds() }, env, at))
  }
  return res
}

// ---- Who's asking

// "__Host-" is a promise browsers keep: only this exact address can set the cookie or be sent it, never the main website or another part of it.
const called = (at: URL) => (at.protocol === 'https:' ? '__Host-door' : 'door')
const label = (at: URL, value: string, age: number) => `${called(at)}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${at.protocol === 'https:' ? '; Secure' : ''}`
const cookie = async (s: Session, env: Env, at: URL) => label(at, await sign(s, env.SESSION_KEY, env.PASSWORD, at.origin), DAYS * 86400)

async function signedIn(req: Request, env: Env, at: URL, ctx: ExecutionContext): Promise<Session | null> {
  const mine = (req.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).filter((c) => c.startsWith(called(at) + '=')).slice(0, 5)
  for (const c of mine) {
    const s = await read(c.slice(called(at).length + 1), env.SESSION_KEY, env.PASSWORD, at.origin, seconds())
    if (s && !(await signedOut(env, ctx)).has(s.id)) return s
  }
  return null
}
/** Who has signed out, so a copied cookie stops working too. It's an extra: if the list can't be read, a properly signed cookie still counts. */
let gone = { ids: new Set<string>(), at: 0 }
async function signedOut(env: Env, ctx: ExecutionContext): Promise<Set<string>> {
  if (Date.now() - gone.at < 60_000) return gone.ids
  const first = !gone.at
  gone = { ids: gone.ids, at: Date.now() }
  const load = counter(env).signedOut().then((ids) => { gone = { ids: new Set([...gone.ids, ...ids]), at: Date.now() } }, () => {})
  if (first) await Promise.race([load, new Promise((r) => setTimeout(r, 1000))])
  else ctx.waitUntil(load)
  return gone.ids
}
const counter = (env: Env) => env.GUESSES.get(env.GUESSES.idFromName('door'))

/** The visitor's address, scrambled, so no list of who visited is ever kept. A newer address (IPv6) counts by the household's block. */
async function visitor(req: Request, env: Env): Promise<string[]> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  let parts = [ip]
  if (ip.includes(':')) {
    const [head, tail] = ip.split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : []
    const full = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].map((x) => x.toLowerCase().replace(/^0+(?=.)/, ''))
    parts = [full.slice(0, 4).join(':'), full.slice(0, 3).join(':') + '/48']
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`visitor\n${env.SESSION_KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return Promise.all(parts.map(async (p) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(p))).slice(0, 15)))))
}

/** Signing in, and signing out. */
async function form(site: Site, req: Request, env: Env, at: URL, me: Session | null): Promise<Response> {
  const asked = req.headers.get('sec-fetch-site'), from = req.headers.get('origin')
  if ((asked && asked !== 'same-origin') || (from && from !== at.origin)) return words(`Sign in from the ${site.name} page.`, 403)
  const sent = await body(req)
  if (sent === null) return words('That was too long.', 413)
  const home = at.origin + '/'
  if (sent.has('out')) {
    if (me) {
      gone.ids.add(me.id)
      await counter(env).signOut(me.id, seconds() + DAYS * 86400).catch(() => {})
    }
    const res = go(home, 303)
    res.headers.append('set-cookie', label(at, '', 0))
    res.headers.set('clear-site-data', '"cache"')
    return res
  }
  const password = sent.get('password') ?? ''
  if (!password.trim()) return site.door({ status: 400, say: 'Type the password first.' })
  const who = await visitor(req, env)
  let wait: number
  try { wait = await counter(env).attempt(who, seconds()) } catch { return site.door({ status: 503, say: "Signing in isn't working right now. Try again in a minute." }) }
  if (wait > 0) return site.door({ status: 429, say: `That's a lot of tries. You can try again in ${wait < 60 ? 'less than a minute' : wait < 120 ? 'a minute or two' : `${Math.ceil(wait / 60)} minutes`}.`, wait })
  if (!(await same(password, env.PASSWORD))) return site.door({ status: 403, say: "That isn't the password. Check it and try again." })
  await counter(env).right(who, seconds()).catch(() => {})
  const res = go(home, 303)
  res.headers.append('set-cookie', await cookie(fresh(seconds()), env, at))
  return res
}
/** What a form sent, unless it's far too much for a password. */
async function body(req: Request): Promise<URLSearchParams | null> {
  const parts: Uint8Array[] = []
  let size = 0
  if (req.body) for await (const part of req.body as ReadableStream<Uint8Array>) {
    if ((size += part.byteLength) > 4096) return null
    parts.push(part)
  }
  return new URLSearchParams(await new Blob(parts as Uint8Array<ArrayBuffer>[]).text())
}

// ---- The files

let names: { key: string; name: Promise<(what: string) => Promise<string>> } | null = null
const naming = (key: string) => (names?.key === key ? names : (names = { key, name: namer(key) })).name
let now: { key: string; release: string; until: number } | null = null
/** Which release is showing. Asked for at most every ten seconds, so a page never costs more than two reads from storage. */
async function showing(env: Env, name: (what: string) => Promise<string>): Promise<string | null> {
  if (now && now.key === env.FILE_KEY && now.until > Date.now()) return now.release
  const o = await env.FILES.get(await name(NOW), { ssecKey: env.FILE_KEY })
  const release = o ? (await o.text()).trim() : ''
  if (!RELEASE.test(release)) return (now = null)
  now = { key: env.FILE_KEY, release, until: Date.now() + 10_000 }
  return release
}

async function send(req: Request, env: Env, f: Found, name: string): Promise<Response> {
  const tag = `"${name.slice(0, 16)}"`, headers = new Headers({ 'content-type': f.type, 'cache-control': f.cache, etag: tag, 'accept-ranges': 'bytes' })
  // A name is only ever one version of a file, so the browser's copy is still good.
  if (f.cache !== KEEP.never && (req.headers.get('if-none-match') ?? '').split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) return new Response(null, { status: 304, headers })
  if (req.method === 'HEAD') {
    // Asking only for a file's details can't carry the key, so this asks for its first byte.
    const o = await env.FILES.get(name, { ssecKey: env.FILE_KEY, range: { offset: 0, length: 1 } })
    if (!o) return words('Nothing here.', 404)
    await o.body.cancel()
    headers.set('content-length', String(o.size))
    return new Response(null, { headers })
  }
  const mine = req.headers.get('if-range'), range = mine && mine !== tag ? null : part(req.headers.get('range'))
  let o: R2ObjectBody | null
  try { o = await env.FILES.get(name, { ssecKey: env.FILE_KEY, ...(range ? { range } : {}) }) }
  catch (e) {
    if (range && /\(10039\)|range/i.test(String(e))) return words("That part of the file isn't there.", 416)
    throw e
  }
  if (!o) return words('Nothing here.', 404)
  if (!range) { headers.set('content-length', String(o.size)); return new Response(o.body, { headers }) }
  const got = o.range as { offset?: number; length?: number } | undefined, from = got?.offset ?? 0, length = got?.length ?? o.size - from
  headers.set('content-length', String(length))
  headers.set('content-range', `bytes ${from}-${from + length - 1}/${o.size}`)
  return new Response(o.body, { status: 206, headers })
}
/** One part of a file. Anything odd means the whole file, which is what the rules for this say to do. */
function part(header: string | null): R2Range | null {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header?.trim() ?? '')
  if (!m || (!m[1] && !m[2])) return null
  if (!m[1]) return { suffix: Number(m[2]) }
  const offset = Number(m[1])
  if (!m[2]) return { offset }
  return Number(m[2]) < offset ? null : { offset, length: Number(m[2]) - offset + 1 }
}

// ---- What every answer carries

const go = (to: string, status: number) => new Response(null, { status, headers: { location: to, 'cache-control': 'private, no-store' } })
const words = (say: string, status: number, more: Record<string, string> = {}) => new Response(say, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-store', ...more } })
/** The page may only load its own files, and nobody may put it in a frame. */
const PAGE = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
function sealed(res: Response, bare: boolean): Response {
  const h = new Headers(res.headers)
  h.set('x-content-type-options', 'nosniff')
  h.set('x-robots-tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex')
  h.set('referrer-policy', 'same-origin')
  h.set('cross-origin-resource-policy', 'same-origin')
  h.set('cross-origin-opener-policy', 'same-origin')
  h.set('x-frame-options', 'DENY')
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  h.set('strict-transport-security', 'max-age=31536000')
  // Whatever the browser may keep, nothing between here and there may.
  h.set('cdn-cache-control', 'no-store')
  h.set('cloudflare-cdn-cache-control', 'no-store')
  if (!h.has('cache-control')) h.set('cache-control', 'private, no-store')
  if (!h.has('content-security-policy')) h.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  return new Response(bare ? null : res.body, { status: res.status, headers: h })
}
