// The whole server: static files, the library, originals with range requests, and the edits log.
// It listens on 127.0.0.1 only and never opens a path that came from a request.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { addLine } from './lines.ts'
import { createReadStream, existsSync, statSync, readFileSync, watchFile } from 'node:fs'
import { join, normalize, extname, sep } from 'node:path'
import { paths } from './paths.ts'
import { parseRange } from './range.ts'
import { allowed } from './allowed.ts'
import { cleanEdit } from '../shared/edits.ts'

const PORT = Number(process.env.FAMILY_PORT ?? 1969)
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'audio/webm', '.m4a': 'audio/mp4', '.bin': 'application/octet-stream', '.onnx': 'application/octet-stream',
  '.wasm': 'application/wasm', '.ico': 'image/x-icon',
}
const SECURITY = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

// id -> path inside the originals folder, from the catalog. Requests only ever name an id.
let originals = new Map<string, string>()
function loadOriginals() {
  try {
    const list = JSON.parse(readFileSync(join(paths.library, 'files.json'), 'utf8')) as Record<string, string>
    originals = new Map(Object.entries(list))
  } catch {
    originals = new Map()
  }
}
loadOriginals()
watchFile(join(paths.library, 'files.json'), { interval: 5000 }, loadOriginals)

function inside(root: string, rel: string): string | null {
  const full = normalize(join(root, rel))
  return full === root || full.startsWith(root + sep) ? full : null
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string, cache: string) {
  let st
  try {
    st = statSync(file)
  } catch {
    return fail(res, 404, 'Not here')
  }
  if (!st.isFile()) return fail(res, 404, 'Not here')
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`
  const head: Record<string, string | number> = {
    ...SECURITY,
    'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': cache,
    'Accept-Ranges': 'bytes',
    ETag: etag,
  }
  if (req.headers['if-none-match'] === etag) return void res.writeHead(304, head).end()
  const range = parseRange(req.headers.range, st.size)
  if (range === 'bad') return void res.writeHead(416, { ...head, 'Content-Range': `bytes */${st.size}` }).end()
  const [from, to] = range ?? [0, st.size - 1]
  head['Content-Length'] = st.size === 0 ? 0 : to - from + 1
  if (range) head['Content-Range'] = `bytes ${from}-${to}/${st.size}`
  res.writeHead(range ? 206 : 200, head)
  if (req.method === 'HEAD' || st.size === 0) return void res.end()
  const stream = createReadStream(file, { start: from, end: to, highWaterMark: 1 << 18 })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

function fail(res: ServerResponse, code: number, message: string) {
  res.writeHead(code, { ...SECURITY, 'Content-Type': 'text/plain; charset=utf-8' }).end(message)
}

function json(res: ServerResponse, code: number, data: unknown) {
  res.writeHead(code, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data))
}

async function body(req: IncomingMessage, limit = 200_000): Promise<string> {
  let size = 0
  const parts: Buffer[] = []
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new Error('too big')
    parts.push(chunk as Buffer)
  }
  return Buffer.concat(parts).toString('utf8')
}

const editsFile = join(paths.library, 'edits.jsonl')

const server = createServer(async (req, res) => {
  // Only answer to our own name, so another site can't reach in through DNS.
  const host = (req.headers.host ?? '').replace(/:\d+$/, '')
  if (host !== '127.0.0.1' && host !== 'localhost') return fail(res, 403, 'This only answers on this Mac.')
  const origin = req.headers.origin
  if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return fail(res, 403, 'This only answers on this Mac.')

  let path: string
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
  } catch {
    return fail(res, 400, 'Bad address')
  }

  try {
    if (req.method === 'POST' && path === '/api/edits') {
      if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return fail(res, 415, 'JSON only')
      const edit = cleanEdit(JSON.parse(await body(req)))
      if (!edit) return fail(res, 400, "That change isn't one I know how to save.")
      const row = { ...edit, at: new Date().toISOString() }
      addLine(editsFile, row)
      return json(res, 200, row)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Not allowed')
    if (path === '/api/edits') {
      const text = existsSync(editsFile) ? readFileSync(editsFile, 'utf8') : ''
      const rows = text.split('\n').filter(Boolean).flatMap((l) => {
        try { return [JSON.parse(l)] } catch { return [] }
      })
      return json(res, 200, rows)
    }
    if (path === '/api/health') return json(res, 200, { ok: true, originals: originals.size })
    if (path.startsWith('/original/')) {
      const rel = originals.get(path.slice(10))
      if (!rel) return fail(res, 404, 'Not here')
      const file = inside(paths.originals, rel)
      return file ? sendFile(req, res, file, 'private, max-age=86400') : fail(res, 404, 'Not here')
    }
    if (path.startsWith('/lib/')) {
      const file = allowed(path.slice(5)) ? inside(paths.library, path.slice(5)) : null
      if (!file) return fail(res, 404, 'Not here')
      // The name may not have been drawn. That's an answer, not a mistake.
      if (path === '/lib/name.svg' && !existsSync(file)) { res.writeHead(204, { 'Cache-Control': 'no-cache' }); res.end(); return }
      return sendFile(req, res, file, path.startsWith('/lib/media/') ? 'private, max-age=3600' : 'no-cache')
    }
    const file = inside(paths.dist, path === '/' ? 'index.html' : path.slice(1))
    if (!file) return fail(res, 404, 'Not here')
    if (existsSync(file) && statSync(file).isFile()) return sendFile(req, res, file, path.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-cache')
    if (existsSync(file + '.html')) return sendFile(req, res, file + '.html', 'no-cache')
    return fail(res, 404, 'Not here')
  } catch {
    if (!res.headersSent) fail(res, 500, 'Something went wrong')
    else res.destroy()
  }
})
server.keepAliveTimeout = 30_000
const note = (what: string) => console.log(`${new Date().toISOString()} pid ${process.pid} ${what}`)
server.listen(PORT, '127.0.0.1', () => note(`serving http://127.0.0.1:${PORT}`))
// If something stops it, the log says what and when.
for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]] as const) process.on(signal, () => { note(`stopped by ${signal}`); process.exit(code) })
