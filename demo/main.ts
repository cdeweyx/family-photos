import { showViewer } from '../web/src/static/viewer.tsx'
import { collection } from './catalog.ts'
import scenes from './manifest.json'

const library = collection(scenes, document.baseURI)

// Static hosts can ignore Range, leaving Chromium unable to seek. Both players
// read the URL synchronously, so prepare the five tiny clips (1.4 MB total)
// before opening. The browser releases their URLs with this document.
await Promise.allSettled([...library.media.values()].map(async media => {
  if (!media.video) return
  const response = await fetch(media.video, { signal: AbortSignal.timeout(8000) })
  if (response.ok) media.video = URL.createObjectURL(await response.blob())
}))

void showViewer(library)
