// The private storage, from this Mac: puts files there locked with the file key, under names that say nothing, and takes them away again.
import { createHash, createHmac } from 'node:crypto'

export interface Keys { /** https://<account>.r2.cloudflarestorage.com, or a test server on this Mac. */ endpoint: string; bucket: string; id: string; secret: string }
export interface Upload { name: string; size: number; bytes(): Promise<Buffer> }
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
const hmac = (k: Buffer | string, s: string) => createHmac('sha256', k).update(s).digest()
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Store {
  private keys: Keys
  private lock: Record<string, string>
  /** Without a file key the files go in unlocked, which is only for the pretend storage on this Mac. It can't lock them. */
  constructor(keys: Keys, fileKey: string | null) {
    this.keys = keys
    this.lock = {}
    if (fileKey === null) { if (!/^http:\/\/127\.0\.0\.1:/.test(keys.endpoint)) throw new Error('Files only go up locked.'); return }
    const raw = Buffer.from(fileKey, 'hex')
    if (raw.length !== 32) throw new Error('The file key has to be 64 hex digits.')
    this.lock = { 'x-amz-server-side-encryption-customer-algorithm': 'AES256', 'x-amz-server-side-encryption-customer-key': raw.toString('base64'), 'x-amz-server-side-encryption-customer-key-md5': createHash('md5').update(raw).digest('base64') }
  }
  /** One signed request (AWS signature version 4, which this storage speaks). It tries again when the line drops. */
  async ask(method: string, name: string, o: { query?: Record<string, string>; body?: Buffer; headers?: Record<string, string>; ok?: number[] } = {}): Promise<Response> {
    const url = new URL(`${this.keys.endpoint.replace(/\/$/, '')}/${this.keys.bucket}${name ? '/' + name : ''}`)
    const query = Object.entries(o.query ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
    url.search = query
    for (let go = 0; ; go++) {
      const when = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), day = when.slice(0, 8), sum = sha(o.body ?? '')
      const headers: Record<string, string> = { ...o.headers, host: url.host, 'x-amz-content-sha256': sum, 'x-amz-date': when }
      const names = Object.keys(headers).sort(), scope = `${day}/auto/s3/aws4_request`
      const asked = [method, url.pathname, query, ...names.map((n) => `${n}:${headers[n]}`), '', names.join(';'), sum].join('\n')
      const key = ['auto', 's3', 'aws4_request'].reduce((k, s) => hmac(k, s), hmac('AWS4' + this.keys.secret, day))
      headers.authorization = `AWS4-HMAC-SHA256 Credential=${this.keys.id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${hmac(key, ['AWS4-HMAC-SHA256', when, scope, sha(asked)].join('\n')).toString('hex')}`
      delete headers.host
      let said: string
      try {
        const r = await fetch(url, { method, headers, body: o.body as never, signal: AbortSignal.timeout(300_000) })
        if (r.ok || o.ok?.includes(r.status)) return r
        said = `${r.status} ${/<Code>(\w+)/.exec(await r.text())?.[1] ?? ''}`.trim()
        if ((r.status < 500 || r.status === 501) && r.status !== 429 && r.status !== 408) throw Object.assign(new Error(`The storage said no: ${said}.`), { final: true })
      } catch (e) { if ((e as { final?: boolean }).final) throw e; said = (e as Error).message }
      if (go >= 5) throw new Error(`The storage isn't answering: ${said}.`)
      await pause(500 * 2 ** go + Math.random() * 500)
    }
  }
  put(name: string, body: Buffer) { return this.ask('PUT', name, { body, headers: this.lock }) }
  async get(name: string, locked = true): Promise<Buffer | null> { const r = await this.ask('GET', name, { headers: locked ? this.lock : {}, ok: [404] }); return r.status === 404 ? null : Buffer.from(await r.arrayBuffer()) }
  async remove(name: string) { await this.ask('DELETE', name, { ok: [404] }) }
  /** Every file there, by name, with its size. */
  async list(): Promise<Map<string, number>> {
    const out = new Map<string, number>()
    for (let from: string | undefined; ;) {
      const xml = await (await this.ask('GET', '', { query: { 'list-type': '2', 'max-keys': '1000', ...(from ? { 'continuation-token': from } : {}) } })).text()
      for (const [, one] of xml.matchAll(/<Contents>(.*?)<\/Contents>/gs)) out.set(/<Key>(.*?)<\/Key>/.exec(one)![1], Number(/<Size>(\d+)/.exec(one)?.[1] ?? 0))
      from = /<NextContinuationToken>(.*?)<\/NextContinuationToken>/.exec(xml)?.[1]
      if (!from) return out
    }
  }
}
/** Runs a job over a list, a few at a time. The first failure stops it. */
export async function each<T>(list: T[], at: number, job: (t: T, n: number) => Promise<void>) {
  let n = 0, failed = false
  await Promise.all(Array.from({ length: Math.min(at, list.length) }, async () => { while (n < list.length && !failed) { const k = n++; try { await job(list[k], k) } catch (e) { failed = true; throw e } } }))
}
/** Sends what's missing, then switches to it, then clears what's left over. Anyone looking sees the old site or the new one, never half of each. */
export async function release(store: Store, files: Upload[], pointer: { name: string; body: string }, say: (s: string) => void, linger = 15_000) {
  const there = await store.list(), want = new Set([pointer.name, ...files.map((f) => f.name)]), missing = files.filter((f) => there.get(f.name) !== f.size)
  let sent = 0
  await each(missing, 6, async (f) => { await store.put(f.name, await f.bytes()); sent += f.size; say(`Sent ${(sent / 1e6).toFixed(0)} MB`) })
  await store.put(pointer.name, Buffer.from(pointer.body))
  const old = [...there.keys()].filter((n) => !want.has(n))
  // The front door may still be sending the release before this one for a few seconds.
  if (old.length) { await pause(linger); await each(old, 6, (n) => store.remove(n)) }
  return { sent: missing.length, bytes: sent, removed: old.length }
}
