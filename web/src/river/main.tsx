import { render } from 'preact'
import './style.css'
import { App } from './app.tsx'
import { loadCatalog, NONE } from '../core/catalog.ts'
import { titleOf } from '../core/title.ts'
import { lengthen } from '../core/under.ts'
import { warm } from './sound.ts'
import { ART, base, edits, HOSTED, NAME } from './store.ts'

lengthen()
warm()
const root = document.getElementById('app')!
interface Settings { name?: string; hosted?: boolean }
const settings = fetch('/lib/settings.json').then((r): Promise<Settings> | Settings => (r.ok ? r.json() : {})).catch((): Settings => ({}))
const art = fetch('/lib/name.svg').then((r) => r.ok && /svg/.test(r.headers.get('content-type') ?? '')).catch(() => false)
const font = Promise.all(['Goudy', 'Hanken'].map((f) => document.fonts.load(`400 20px ${f}`))).catch(() => {})
Promise.all([loadCatalog(), fetch('/api/edits').then((r) => (r.ok ? r.json() : [])).catch(() => []), settings, art, font]).then(
  ([cat, rows, mine, drawn]) => {
    if (mine.name) {
      const name = (NAME.value = String(mine.name))
      document.title = titleOf(name)
      // A phone's Home Screen has no room for the title, so it's offered the name alone: Apple's word for it, then Android's.
      for (const k of ['apple-mobile-web-app-title', 'application-name']) document.head.append(Object.assign(document.createElement('meta'), { name: k, content: name }))
    }
    ART.value = drawn
    HOSTED.value = !!mine.hosted
    if (drawn) document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = '/lib/name-icon.svg'
    edits.value = rows
    base.value = cat
    render(<App />, root)
  },
  (e: Error) => {
    render(<p class="broken">{e.message === NONE ? NONE : "The pictures aren't answering."} This page will open as soon as they do.</p>, root)
    // Only once the whole of it can be read, so it never opens and breaks again.
    // It asks less and less often, so a tab nobody closed isn't asking all night.
    const again = (wait: number) => void setTimeout(() => (document.hidden ? again(wait) : void loadCatalog().then(() => location.reload(), () => again(Math.min(60000, wait * 1.5)))), wait)
    again(4000)
  },
)
