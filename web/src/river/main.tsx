import { render } from 'preact'
import './style.css'
import { App } from './app.tsx'
import { loadCatalog } from '../core/catalog.ts'
import { base, edits } from './store.ts'

const root = document.getElementById('app')!
Promise.all([loadCatalog(), fetch('/api/edits').then((r) => (r.ok ? r.json() : [])).catch(() => [])]).then(
  ([cat, rows]) => {
    edits.value = rows
    base.value = cat
    render(<App />, root)
  },
  (e) => render(<p class="broken">{String(e.message ?? e)}</p>, root),
)
