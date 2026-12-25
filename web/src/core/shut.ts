// Online there's a password. When a sign-in ends while the page is open, the page opens again, and the server answers with the password page. On this Mac it never happens.
let going = false
export function shut(status?: number) {
  if (status !== 401 || going) return
  // Never round and round, whatever the server says.
  if (Date.now() - Number(sessionStorage.getItem('shut') ?? 0) < 20_000) return
  going = true
  sessionStorage.setItem('shut', String(Date.now()))
  location.reload()
}
/** For a film, which doesn't say why it stopped. */
export const asked = () => fetch('/lib/settings.json', { method: 'HEAD' }).then((r) => shut(r.status), () => {})
/** Whether the sign-in still counts, asked fresh. Only a plain yes is one. A library with no settings (404) has let you in to say so. Throws when nobody answers. */
export const signedIn = async () => { const r = await fetch('/lib/settings.json', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(20_000) }); shut(r.status); return r.ok || r.status === 404 }
