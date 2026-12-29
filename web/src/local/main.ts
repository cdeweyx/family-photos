import type { Catalog } from '../core/types.ts'
import { showViewer } from '../static/viewer.tsx'

async function start() {
  const response = await fetch('/collection.json')
  if (!response.ok) throw new Error()
  const catalog: Catalog = await response.json()
  const media = new Map(catalog.items.map(({ id }) => {
    const m = `/${id}.jpg`
    return [id, { s: `/${id}-small.jpg`, m, l: m }]
  }))
  const sheets = Array.from({ length: catalog.micro.pages }, (_, n) => `/sheet-${n}.jpg`)
  await showViewer({ catalog, media, sheets })
}

void start().catch(() => {
  document.getElementById('app')!.textContent = 'Couldn’t open the photos. Check that the local command is still running.'
})
