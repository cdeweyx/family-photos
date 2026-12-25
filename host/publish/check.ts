// Looks at the live site from outside, first as a stranger and then as family. Runs after every publish.
import type { Store } from './store.ts'

export async function check(o: { address: string; password: string; sample: string[]; store?: Store }): Promise<string[]> {
  const wrong: string[] = [], kinds = o.sample.map((s) => s.replace(/[0-9a-f]{10}.*/, '…'))
  const ask = (path: string, init: RequestInit = {}) => fetch(`${o.address}/${path}`, { redirect: 'manual', ...init })
  const stranger = async (why: string, headers: Record<string, string> = {}) => {
    for (const [i, path] of o.sample.entries()) for (const more of [{}, { range: 'bytes=0-99' }] as Record<string, string>[]) {
      const r = await ask(path, { headers: { ...headers, ...more } }), body = await r.text()
      if (path === '' ? !body.includes('type="password"') || body.includes('id="app"') : r.status !== 401) wrong.push(`${why}, ${kinds[i] || 'the page'} answered ${r.status}`)
      if (/HIT|STALE|REVALIDATED|UPDATING/.test(r.headers.get('cf-cache-status') ?? '')) wrong.push(`${why}, ${kinds[i]} came from a shared cache`)
      if (!/no-store/.test(r.headers.get('cache-control') ?? '')) wrong.push(`${why}, ${kinds[i]} could be kept by a cache`)
    }
  }
  await stranger('With no password')
  await stranger('With a made-up sign-in', { cookie: `__Host-door=${'a'.repeat(16)}.${Math.floor(Date.now() / 1000)}.${'b'.repeat(43)}` })
  const form = (body: Record<string, string>, headers: Record<string, string> = {}) => ask('', { method: 'POST', body: new URLSearchParams(body), headers: { origin: new URL(o.address).origin, ...headers } })
  const cookie = /__Host-door=[^;]+/.exec((await form({ password: o.password })).headers.get('set-cookie') ?? '')?.[0]
  if (!cookie) return [...wrong, "The password doesn't open it"]
  for (const [i, path] of o.sample.entries()) {
    const r = await ask(path, { headers: { cookie } })
    if (!r.ok) wrong.push(`Signed in, ${kinds[i] || 'the page'} answered ${r.status}`)
    if (!/^private/.test(r.headers.get('cache-control') ?? '')) wrong.push(`${kinds[i]} isn't marked private`)
    await r.body?.cancel()
  }
  // Now that a signed-in visit has been past every cache on the way, a stranger tries again.
  await stranger('Right after a signed-in visit')
  await form({ out: '1' }, { cookie })
  if (o.store) {
    const [one] = (await o.store.list()).keys()
    if (one) for (const [why, headers] of [['no file key', {}], ['the wrong file key', (await wrongLock())]] as const) { const r = await o.store.ask('GET', one, { headers, ok: [400, 403] }); if (r.ok) wrong.push(`A stored file opened with ${why}`) }
  }
  return [...new Set(wrong)]
}
async function wrongLock() {
  const { createHash } = await import('node:crypto'), k = Buffer.alloc(32, 7)
  return { 'x-amz-server-side-encryption-customer-algorithm': 'AES256', 'x-amz-server-side-encryption-customer-key': k.toString('base64'), 'x-amz-server-side-encryption-customer-key-md5': createHash('md5').update(k).digest('base64') }
}
