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
