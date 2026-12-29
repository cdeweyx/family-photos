import { randomUUID } from 'node:crypto'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readOwner, type Owner } from '../../server/paths.ts'

export function template(file: string) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''))
}

type Destination = Required<Pick<Owner, 'address' | 'account' | 'bucket' | 'program'>>
export function destination({ address, account, bucket, program }: Owner): Destination {
  if (typeof address !== 'string' || address.length > 261 || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(address)
    || typeof account !== 'string' || !/^[a-f0-9]{32}$/.test(account)
    || typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)
    || typeof program !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(program)) {
    throw new Error('Set address, account, bucket and program in the main checkout’s .env.owner.json. See docs/hosting.md.')
  }
  return { address, account, bucket, program }
}

// A dry run of "page" still signs in remotely. Only a made-up publish can use local storage.
export function publishingTo(job: string, fake: boolean, dry: boolean, storage?: string, checkout?: string): Destination | null {
  if (storage && (!fake || job !== 'publish' || !/^http:\/\/127\.0\.0\.1:\d+\//.test(storage))) {
    throw new Error('FAMILY_STORAGE is only for a local publish with --made-up.')
  }
  if (job === 'convert' || job === 'key' || (job === 'publish' && (dry || storage))) return null
  return destination(readOwner(checkout))
}

// Keep relative imports, build commands and the Worker entry point beside the original config.
export function withConfig<T>(file: string, to: Destination, run: (path: string) => T): T {
  const config = template(file)
  config.name = to.program
  config.account_id = to.account
  config.vars.ADDRESS = to.address
  config.routes = [{ pattern: new URL(to.address).hostname, custom_domain: true }]
  config.r2_buckets[0].bucket_name = to.bucket
  const path = join(dirname(file), '.env.publish-' + randomUUID() + '.json')
  writeFileSync(path, JSON.stringify(config), { flag: 'wx', mode: 0o600 })
  try { return run(path) } finally { unlinkSync(path) }
}
