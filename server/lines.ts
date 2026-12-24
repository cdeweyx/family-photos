import { appendFileSync, closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'

/** Adds one row to a file of rows. If the last write was cut off partway, this one doesn't join its broken line. */
export function addLine(file: string, row: unknown) {
  appendFileSync(file, (endsClean(file) ? '' : '\n') + JSON.stringify(row) + '\n')
}
function endsClean(file: string): boolean {
  if (!existsSync(file)) return true
  const { size } = statSync(file)
  if (!size) return true
  const fd = openSync(file, 'r'), last = Buffer.alloc(1)
  try { readSync(fd, last, 0, 1, size - 1) } finally { closeSync(fd) }
  return last[0] === 10
}
