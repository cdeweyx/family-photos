import { resolve } from 'node:path'
import { normalizePath, type Plugin } from 'vite'

/** Only static builds swap the viewer's server dependencies. Keep the private entry unchanged. */
export function staticViewer(): Plugin {
  return {
    name: 'static-viewer',
    enforce: 'pre',
    resolveId(id, importer) {
      if (!importer || !/\/web\/src\/(river|core)\/[^/]+$/.test(normalizePath(importer))) return
      if (id === './catalog.ts' || id === '../core/catalog.ts') return resolve(import.meta.dirname, 'media.ts')
      if (['./shut.ts', '../core/shut.ts', './ask.ts', './said.ts', './mark.tsx'].includes(id)) return resolve(import.meta.dirname, 'services.tsx')
    },
    generateBundle(_, output) {
      for (const file of Object.values(output)) {
        if (file.type === 'chunk' && /\/(lib|api|original)\//.test(file.code)) this.error('Private route in static viewer')
      }
    },
  }
}
