import { render } from 'preact'
import './style.css'
import './look.css'
import { App } from './app.tsx'
import { loadCatalog } from '../core/catalog.ts'
import { base, edits, NAME } from './store.ts'

const root = document.getElementById('app')!
const settings = fetch('/lib/settings.json').then((r): Promise<{ name?: string }> | { name?: string } => (r.ok ? r.json() : {})).catch((): { name?: string } => ({}))
const font = Promise.all(['Goudy', 'Ysabeau', 'Hanken'].map((f) => document.fonts.load(`400 20px ${f}`))).catch(() => {})
Promise.all([loadCatalog(), fetch('/api/edits').then((r) => (r.ok ? r.json() : [])).catch(() => []), settings, font]).then(
  ([cat, rows, mine]) => {
    if (mine.name) document.title = NAME.value = String(mine.name)
    edits.value = rows
    base.value = cat
    render(<App />, root)
  },
  (e) => render(<p class="broken">{String(e.message ?? e)}</p>, root),
)
