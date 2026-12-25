import { render } from 'preact'
import './style.css'
import { App } from './app.tsx'
import { loadCatalog, NONE } from '../core/catalog.ts'
import { warm } from './sound.ts'
import { ART, base, edits, NAME } from './store.ts'

warm()
const root = document.getElementById('app')!
const settings = fetch('/lib/settings.json').then((r): Promise<{ name?: string }> | { name?: string } => (r.ok ? r.json() : {})).catch((): { name?: string } => ({}))
const art = fetch('/lib/name.svg').then((r) => r.ok && /svg/.test(r.headers.get('content-type') ?? '')).catch(() => false)
const font = Promise.all(['Goudy', 'Hanken'].map((f) => document.fonts.load(`400 20px ${f}`))).catch(() => {})
Promise.all([loadCatalog(), fetch('/api/edits').then((r) => (r.ok ? r.json() : [])).catch(() => []), settings, art, font]).then(
  ([cat, rows, mine, drawn]) => {
    if (mine.name) document.title = NAME.value = String(mine.name)
    ART.value = drawn
    if (drawn) document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = '/lib/name-icon.svg'
    edits.value = rows
    base.value = cat
    render(<App />, root)
  },
  (e: Error) => {
    render(<p class="broken">{e.message === NONE ? NONE : "The pictures aren't answering."} This page will open as soon as they do.</p>, root)
    // Only once the whole of it can be read, so it never opens and breaks again.
    setInterval(() => void loadCatalog().then(() => location.reload(), () => {}), 4000)
  },
)
