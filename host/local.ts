// Runs the hosted site on this Mac with the made-up family: the same program, the same upload, a pretend storage. Nothing leaves the Mac.
//   node host/local.ts            then open http://127.0.0.1:8787, password "paper boats"
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { template } from './publish/settings.ts'

const root = resolve(import.meta.dirname, '..'), port = process.env.PORT ?? '8787', address = `http://127.0.0.1:${port}`, tmp = resolve(process.env.FAMILY_TMP ?? join(root, '.context/tmp/local'))
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error('Choose a local port between 1 and 65535.')
mkdirSync(join(tmp, 'keys'), { recursive: true })
const PASSWORD = 'paper boats', FILE_KEY = 'ab'.repeat(32), S3 = { accessKeyId: 'a'.repeat(32), secretAccessKey: 'b'.repeat(64) }
writeFileSync(join(tmp, 'keys/made-up-file-key'), FILE_KEY)
const config = template(join(root, 'host/wrangler.jsonc'))
delete config.$schema; delete config.routes
config.main = join(root, 'host/photos/worker.ts')
config.vars = { ADDRESS: address, PASSWORD, FILE_KEY, SESSION_KEY: 'local'.repeat(10) }
config.r2_buckets[0].local_dev = { experimental_s3_credentials: S3 }
writeFileSync(join(tmp, 'wrangler.json'), JSON.stringify(config))
const dev = spawn(join(root, 'node_modules/.bin/wrangler'), ['dev', '--config', join(tmp, 'wrangler.json'), '--port', port, '--ip', '127.0.0.1', '--persist-to', join(tmp, 'state'), '--show-interactive-dev-session=false'], { cwd: root, stdio: ['ignore', process.env.LOUD ? 'inherit' : 'ignore', 'inherit'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } })
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { dev.kill(); process.exit() })
for (let i = 0; ; i++) { try { await fetch(address, { redirect: 'manual' }); break } catch { if (i > 120) throw new Error("It didn't start."); await new Promise((r) => setTimeout(r, 500)) } }
const sent = spawnSync(process.execPath, [join(root, 'host/publish/command.ts'), 'publish', '--made-up'], { stdio: 'inherit', env: { ...process.env, FAMILY_KEYS: join(tmp, 'keys'), FAMILY_STORAGE: `${address}/cdn-cgi/local/r2/s3 ${config.r2_buckets[0].bucket_name} ${S3.accessKeyId} ${S3.secretAccessKey}` } })
if (sent.status) { dev.kill(); process.exit(1) }
console.log(`Open ${address} and use the password "${PASSWORD}"`)
