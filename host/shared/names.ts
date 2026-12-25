// What a stored file is called. Someone who can list the storage learns nothing from it: no picture's id, no name, no date.
// The Mac and the Worker each work the name out from the file's address and the same key.
const text = new TextEncoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const mac = (key: Uint8Array<ArrayBuffer> | ArrayBuffer) => crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])

/** The key that locks every stored file: 32 bytes, written as 64 hex digits. */
export const FILE_KEY = /^[0-9a-f]{64}$/

export async function namer(fileKey: string): Promise<(what: string) => Promise<string>> {
  if (!FILE_KEY.test(fileKey)) throw new Error('The file key has to be 64 hex digits.')
  // A key of its own, so a name never says anything about the key that locks the files.
  const own = await crypto.subtle.sign('HMAC', await mac(text.encode(fileKey)), text.encode('names'))
  const key = await mac(own)
  return async (what) => hex(await crypto.subtle.sign('HMAC', key, text.encode(what))).slice(0, 40)
}

/** The one file that's ever replaced: it says which release is showing. */
export const NOW = 'now'
export const RELEASE = /^[0-9a-f]{12}$/
/** Only the viewer's own browser may keep a copy, and never of the page itself. */
export const KEEP = { never: 'private, no-store, no-transform', ask: 'private, no-cache', month: 'private, max-age=2592000, immutable' }
/** One stored file: what it's stored as (names.ts scrambles it), its type, and how long the viewer's own browser may keep it. */
export interface Found { name: string; type: string; cache: string }
