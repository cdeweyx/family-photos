import { execFileSync } from 'node:child_process'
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

export const paths = {
  dist: process.env.FAMILY_DIST ?? join(root, 'dist'),
  library: resolve(home(process.env.FAMILY_LIBRARY ?? join(mainCheckout(), 'library'))),
  originals: resolve(home(process.env.FAMILY_ORIGINALS ?? '~/Documents/personal/family-photos')),
}
