import { render } from 'preact'
import { lengthen } from '../core/under.ts'
import { App } from '../river/app.tsx'
import { ART, base } from '../river/store.ts'
import '../river/style.css'
import { useLibrary, type Library } from './media.ts'

export async function showViewer(library: Library) {
  lengthen()
  await Promise.all(['Goudy', 'Hanken'].map((f) => document.fonts.load(`400 20px ${f}`))).catch(() => {})
  useLibrary(library)
  ART.value = true
  base.value = library.catalog
  render(<App />, document.getElementById('app')!)
}
