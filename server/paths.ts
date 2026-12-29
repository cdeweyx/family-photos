import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

function mainCheckout(): string {
  try {
    return dirname(execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim())
  } catch {
    return root
  }
}
const home = (p: string) => (p.startsWith('~') ? join(homedir(), p.slice(1)) : p)

export type Owner = Partial<Record<'originals' | 'address' | 'account' | 'bucket' | 'program', string>>
export function readOwner(checkout = mainCheckout()): Owner {
  try {
    const data = JSON.parse(readFileSync(join(checkout, '.env.owner.json'), 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error()
    return data
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error("Can't read the main checkout's .env.owner.json. Check its permissions and JSON.")
  }
}

export function originals(checkout: string, override?: string): string {
  const configured = override ?? readOwner(checkout).originals
  const path = configured === undefined ? '~/Pictures/Family Photos/Originals' : configured
  if (typeof path !== 'string' || !path.trim()) throw new Error('Set FAMILY_ORIGINALS to the source folder.')
  return resolve(home(path))
}

let source: string

export const paths = {
  dist: process.env.FAMILY_DIST ?? join(root, 'dist'),
  library: resolve(home(process.env.FAMILY_LIBRARY ?? join(mainCheckout(), 'library'))),
  get originals() { return source ??= originals(mainCheckout(), process.env.FAMILY_ORIGINALS) },
}
