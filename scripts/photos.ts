import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { lstat, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import preact from '@preact/preset-vite'
import { build } from 'vite'
import { staticViewer } from '../web/src/static/build.ts'
import { collect } from './photos-library.ts'

const root = resolve(import.meta.dirname, '..')
const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.json': 'application/json',
}

async function viewer(scratch: string, routes: Map<string, string>) {
  const bundle = await build({
    root: join(root, 'web/src/local'), base: './', configFile: false, envDir: false,
    publicDir: false, logLevel: 'silent', plugins: [preact(), staticViewer()],
    build: { outDir: scratch, emptyOutDir: false },
  })
  for (const result of [bundle].flat()) {
    if (!('output' in result)) throw new Error()
    for (const { fileName } of result.output) {
      if (types[extname(fileName)]) routes.set(fileName === 'index.html' ? '/' : '/' + fileName, join(scratch, fileName))
    }
  }
}

export async function serve(routes: Map<string, string>, catalog: string) {
  let host = ''
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
    const { origin, 'sec-fetch-site': site } = req.headers
    if (!host || req.headers.host !== host || (origin && origin !== 'http://' + host) || (site && site !== 'none' && site !== 'same-origin')) {
      res.writeHead(403).end()
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return }
    const url = req.url ?? '', file = routes.get(url)
    try {
      if (!file && url !== '/collection.json') { res.writeHead(404).end(); return }
      const body = file ? await readFile(file) : catalog
      res.writeHead(200, { 'Content-Type': types[extname(file ?? url)] }).end(body)
    } catch { res.writeHead(404).end() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error()
  host = '127.0.0.1:' + address.port
  return {
    url: 'http://' + host + '/',
    close: () => new Promise<void>((done) => {
      server.close(() => done())
      server.closeAllConnections()
    }),
  }
}

function launch(url: string) {
  const command = process.platform === 'darwin' ? '/usr/bin/open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open'
  const child = spawn(command, [url], { stdio: 'ignore', detached: true })
  child.on('error', () => console.log('Open the address above in your browser.'))
  child.unref()
}

export async function withScratch(input: string, run: (folder: string, scratch: string) => Promise<void>) {
  const path = resolve(input)
  if (!(await lstat(path)).isDirectory()) throw new Error()
  const folder = await realpath(path)
  const base = join(root, '.context'), tmp = join(base, 'tmp')
  const rel = relative(folder, tmp)
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) throw new Error()
  for (const dir of [base, tmp]) {
    await mkdir(dir, { recursive: true })
    if (!(await lstat(dir)).isDirectory()) throw new Error()
  }
  const scratch = await mkdtemp(join(tmp, 'photos-'))
  try {
    await run(folder, scratch)
  } finally {
    try { await rm(scratch, { recursive: true, force: true }) } catch {
      console.warn(`Couldn’t remove previews. Delete .context/tmp/${basename(scratch)} to clear them.`)
      process.exitCode = 1
    }
  }
}

async function main(args: string[]) {
  const open = !args.includes('--no-open'), paths = args.filter((arg) => arg !== '--no-open')
  if (paths.length !== 1 || !paths[0]) {
    console.error('Usage: pnpm photos [--no-open] <folder>')
    process.exitCode = 1
    return
  }
  const controller = new AbortController(), { signal } = controller
  const stop = () => controller.abort()
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
  for (const event of signals) process.on(event, stop)
  try {
    await withScratch(paths[0], async (folder, scratch) => {
      console.log('Preparing photos on this computer…')
      const { catalog, routes, skipped, skippedFolders, limited } = await collect(folder, scratch, signal)
      signal.throwIfAborted()
      if (skipped) console.log(`Skipped ${skipped} unreadable or oversized JPEG files.`)
      if (skippedFolders) console.log(`Skipped ${skippedFolders} inaccessible subfolder${skippedFolders === 1 ? '' : 's'}.`)
      if (limited) console.log('Reached the preview limit. Choose a smaller folder to see the rest.')
      if (!catalog.items.length) { console.log('No readable JPEGs in this folder.'); return }
      await viewer(scratch, routes)
      signal.throwIfAborted()
      const session = await serve(routes, JSON.stringify(catalog))
      try {
        signal.throwIfAborted()
        console.log(`Opened ${catalog.items.length} photos at ${session.url}\nPress Ctrl+C to stop and remove previews.`)
        if (open) launch(session.url)
        await once(signal, 'abort')
      } finally { await session.close() }
    })
  } catch {
    if (!signal.aborted) {
      console.error('Couldn’t open these photos. Choose a readable folder outside the preview directory.')
      process.exitCode = 1
    }
  } finally {
    for (const event of signals) process.off(event, stop)
  }
}

if (import.meta.main) await main(process.argv.slice(2))
