// Sends files with the login already on this Mac, when there's no storage key. It puts up a small program that takes files for this one bucket from whoever has a long random word, and takes it down when it's done.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Files } from './store.ts'

const CODE = `const same = async (a, b) => { const k = crypto.getRandomValues(new Uint8Array(32)), key = await crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']), t = new TextEncoder(); return crypto.subtle.verify('HMAC', key, await crypto.subtle.sign('HMAC', key, t.encode(a)), t.encode(b)) }
export default { async fetch(req, env) {
  if (!env.WORD || Date.now() > Number(env.UNTIL) || !(await same(req.headers.get('x-word') ?? '', env.WORD))) return new Response(null, { status: 404 })
  const name = new URL(req.url).pathname.slice(1), ssecKey = req.headers.get('x-lock') || undefined
  try {
    if (req.method === 'GET' && !name) { const out = []; let cursor; do { const l = await env.FILES.list({ cursor }); for (const o of l.objects) out.push([o.key, o.size]); cursor = l.truncated ? l.cursor : undefined } while (cursor); return Response.json(out) }
    if (!/^[0-9a-f]{40}$/.test(name)) return new Response(null, { status: 400 })
    if (req.method === 'PUT') { if (!ssecKey) return new Response(null, { status: 400 }); await env.FILES.put(name, req.body, { ssecKey }); return new Response('ok') }
    if (req.method === 'DELETE') { await env.FILES.delete(name); return new Response('ok') }
    // Only says whether a file opens. It never sends one back.
    if (req.method === 'GET') { try { const o = await env.FILES.get(name, { ssecKey, range: { offset: 0, length: 1 } }); await o?.body.cancel(); return Response.json(!!o) } catch { return Response.json(false) } }
  } catch (e) { return new Response(String(e).slice(0, 200), { status: 500 }) }
  return new Response(null, { status: 405 })
} }`

export interface Dock extends Files { close(): void }
export async function dock(o: { root: string; account: string; bucket: string; fileKey: string }): Promise<Dock> {
  const dir = mkdtempSync(join(tmpdir(), 'dock-')), word = randomBytes(32).toString('hex'), name = `${o.bucket}-dock-${randomBytes(3).toString('hex')}`, config = join(dir, 'wrangler.json')
  const run = (args: string[], input = '') => spawnSync(join(o.root, 'node_modules/.bin/wrangler'), [...args, '--config', config], { cwd: dir, input, encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' } })
  writeFileSync(join(dir, 'dock.js'), CODE)
  // It stops working by itself after twelve hours, even if this Mac dies before it can be taken down.
  writeFileSync(config, JSON.stringify({ name, main: 'dock.js', account_id: o.account, compatibility_date: '2026-12-01', workers_dev: true, preview_urls: false, send_metrics: false, observability: { enabled: false }, vars: { UNTIL: String(Date.now() + 12 * 3600_000) }, r2_buckets: [{ binding: 'FILES', bucket_name: o.bucket }] }))
  let open = true
  const close = () => {
    if (!open) return
    open = false
    const gone = run(['delete', '--force'])
    rmSync(dir, { recursive: true, force: true })
    if (gone.status) console.error(`The upload program ${name} is still there. Delete it: wrangler delete --name ${name}`)
  }
  process.on('exit', close)
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => process.exit(1))
  const up = run(['deploy']), at = /https:\/\/[\w.-]+\.workers\.dev/.exec(up.stdout)?.[0] + '/'
  if (up.status || !at.startsWith('https') || run(['secret', 'put', 'WORD'], word).status) { close(); throw new Error("Couldn't put up the program that takes the files.") }
  const ask = async (method: string, file: string, body?: Buffer, lock: string | null = o.fileKey): Promise<Response> => {
    for (let go = 0; ; go++) {
      let said: string
      try {
        const r = await fetch(at + file, { method, body: body as never, headers: { 'x-word': word, ...(lock && { 'x-lock': lock }) }, signal: AbortSignal.timeout(600_000) })
        if (r.ok) return r
        said = `${r.status} ${(await r.text()).slice(0, 120)}`
      } catch (e) { said = (e as Error).message }
      // New addresses and secrets take a little while to reach everywhere.
      if (go >= 8) throw new Error(`The storage isn't answering: ${said}.`)
      await new Promise((r) => setTimeout(r, Math.min(20_000, 700 * 2 ** go)))
    }
  }
  return {
    put: async (n, b) => void (await ask('PUT', n, b)), remove: async (n) => void (await ask('DELETE', n)),
    list: async () => new Map((await (await ask('GET', '')).json()) as [string, number][]),
    opens: async (n, lock) => (await (await ask('GET', n, undefined, lock)).json()) as boolean,
    close,
  }
}
