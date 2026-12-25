// Staying signed in: a cookie signed with a secret only this program has. There's no list of who's signed in to steal or lose.
const text = new TextEncoder()
export const DAYS = 180
/** A visit after this long starts the 180 days again. */
export const RENEW = 86400
const mac = (key: Uint8Array<ArrayBuffer> | ArrayBuffer, use: 'sign' | 'verify') => crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [use])
const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const from64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export interface Session { id: string; since: number }

/** Phones add a space after a word, and one keyboard's é isn't another's. */
export const plain = (password: string) => password.normalize('NFKC').trim()

/** The password is part of the key, so changing it signs everyone out. It can't be worked out from a cookie without the secret as well. */
async function keyFor(secret: string, password: string, address: string, use: 'sign' | 'verify') {
  if (secret.length < 32 || !plain(password)) throw new Error('not set up')
  const own = await crypto.subtle.sign('HMAC', await mac(text.encode(secret), 'sign'), text.encode(`session\n${address}\n${plain(password)}`))
  return mac(own, use)
}

export async function sign(s: Session, secret: string, password: string, address: string): Promise<string> {
  const body = `${s.id}.${s.since}`
  return `${body}.${url64(new Uint8Array(await crypto.subtle.sign('HMAC', await keyFor(secret, password, address, 'sign'), text.encode(body))))}`
}
export async function read(cookie: string, secret: string, password: string, address: string, now: number): Promise<Session | null> {
  const m = /^([\w-]{16})\.(\d{10})\.([\w-]{43})$/.exec(cookie)
  if (!m) return null
  const since = Number(m[2])
  if (since > now + 60 || now - since >= DAYS * 86400) return null
  const ok = await crypto.subtle.verify('HMAC', await keyFor(secret, password, address, 'verify'), from64(m[3]), text.encode(`${m[1]}.${m[2]}`))
  return ok ? { id: m[1], since } : null
}
export const fresh = (now: number): Session => ({ id: url64(crypto.getRandomValues(new Uint8Array(12))), since: now })

/** Compares without giving away how much of it was right. */
export async function same(a: string, b: string): Promise<boolean> {
  const key = crypto.getRandomValues(new Uint8Array(32))
  const left = await crypto.subtle.sign('HMAC', await mac(key, 'sign'), text.encode(plain(a)))
  return crypto.subtle.verify('HMAC', await mac(key, 'verify'), left, text.encode(plain(b)))
}
