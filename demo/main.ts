import { showViewer } from '../web/src/static/viewer.tsx'
import { collection } from './catalog.ts'
import scenes from './manifest.json'

const library = collection(scenes, document.baseURI)

// Static hosts can ignore Range. Prepare seekable clips in parallel, but only
// wait for a clip when someone actually opens it. Keep its URL as a fallback.
for (const media of library.media.values()) {
  const url = media.video
  if (typeof url !== 'string') continue
  media.video = fetch(url, { signal: AbortSignal.timeout(8000) })
    .then(async response => response.ok ? URL.createObjectURL(await response.blob()) : url)
    .catch(() => url)
}

void showViewer(library)
