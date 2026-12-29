import { showViewer } from '../web/src/static/viewer.tsx'
import { collection } from './catalog.ts'
import scenes from './manifest.json'

void showViewer(collection(scenes, document.baseURI))
