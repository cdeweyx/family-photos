// The password page: one form that works without any script, for phones, password managers and screen readers. How it looks is the site's own.
export interface Look {
  title: string
  /** Above the field, and on the button. */
  label: string
  open: string
  note: string
  /** The color around the page on a phone. */
  wall: string
  /** Styles with the fonts in them, and the script that draws the picture around the form. Nothing here loads from anywhere else. */
  css: string
  art: string
  icon: string
}
const safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const SHOW = `const f=document.getElementById('password'),b=document.getElementById('show');b.hidden=false;b.onclick=()=>{const on=f.type==='password';f.type=on?'text':'password';b.setAttribute('aria-pressed',on);b.textContent=on?'Hide':'Show';f.focus()};f.form.onsubmit=()=>{f.type='password'}`

export const doorOf = (look: Look) => ({ status, say, wait }: { status: number; say?: string; wait?: number }): Response => {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
<meta name="theme-color" content="${safe(look.wall)}">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no">
<title>${safe(look.title)}</title>
<link rel="icon" href="${safe(look.icon)}">
<style nonce="${nonce}">${look.css}</style>
</head>
<body>
<main>
<h1>${safe(look.title)}</h1>
<form method="post" autocomplete="on">
<input class="away" type="text" name="username" value="${safe(look.title)}" autocomplete="username" readonly tabindex="-1" aria-hidden="true">
<label for="password">${safe(look.label)}</label>
<div class="field"><input id="password" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="200" enterkeyhint="go" required autofocus aria-describedby="note"${say ? ' aria-invalid="true"' : ''}><button id="show" type="button" aria-label="Show password" aria-pressed="false" hidden>Show</button></div>
<p id="note"${say ? ' class="wrong" role="alert"' : ''}>${safe(say ?? look.note)}</p>
<button class="open">${safe(look.open)}</button>
</form>
</main>
<script nonce="${nonce}">${SHOW}</script>
<script nonce="${nonce}">${look.art.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>`
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'private, no-store, no-transform',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; font-src data:; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      ...(wait ? { 'retry-after': String(wait) } : {}),
    },
  })
}
