import { lstatSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { build } from 'vite'
import preact from '@preact/preset-vite'
import sharp from 'sharp'
import { staticViewer } from '../web/src/static/build.ts'
import { readArtwork } from './artwork.ts'
import { assets, micro } from './catalog.ts'
import scenes from './manifest.json' with { type: 'json' }

const root = import.meta.dirname
const output = resolve(root, 'dist')
if (lstatSync(output, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Refusing linked demo output')

// Only named files from this folder. No public directory, private build config or environment files.
const files = new Map<string, Buffer>()
for (const file of assets(scenes)) files.set(file, await readArtwork(root, file))
const { page, cell } = micro
const cells = await Promise.all(scenes.map(async ({ id }, i) => ({
  input: await sharp(files.get(`${id}.jpg`)).resize(cell, cell, { fit: 'fill' }).png().toBuffer(),
  left: i * cell % page, top: Math.floor(i * cell / page) * cell,
})))
files.set('sheet.jpg', await sharp({ create: { width: page, height: page, channels: 3, background: '#eadbc4' } }).composite(cells).jpeg({ quality: 93 }).toBuffer())

const license = await readFile(resolve(root, '../LICENSE'), 'utf8')
const artwork = await readFile(resolve(root, 'ARTWORK.md'), 'utf8')
const runtime = createRequire(import.meta.resolve('@preact/signals'))
const notices = [
  'Family Photos\nOriginal fictional cut-paper artwork created for Family Photos.',
  "The MIT license (LICENSE) covers the project's original code and the Family Photos wordmark. The capybara artwork has separate terms in ARTWORK.md. Third-party materials keep their own licenses.",
]
for (const pkg of ['preact', '@preact/signals', '@preact/signals-core']) {
  notices.push(pkg, await readFile(resolve(dirname(runtime.resolve(pkg)), '../LICENSE'), 'utf8'))
}
for (const font of ['goudy', 'hanken']) notices.push(await readFile(resolve(root, '../web/src/fonts/LICENSE-' + font), 'utf8'))

await build({
  root, configFile: false, envDir: false, publicDir: false, base: './',
  build: { outDir: output, target: 'es2023' },
  plugins: [preact(), staticViewer(), {
    name: 'fictional-album',
    buildStart() {
      for (const [file, source] of files) this.emitFile({ type: 'asset', fileName: 'media/' + file, source })
      this.emitFile({ type: 'asset', fileName: 'LICENSE', source: license })
      this.emitFile({ type: 'asset', fileName: 'ARTWORK.md', source: artwork.replace('](../LICENSE)', '](LICENSE)') })
      this.emitFile({ type: 'asset', fileName: 'NOTICE.txt', source: notices.join('\n\n') })
    },
  }],
})
