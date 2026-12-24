/** One byte range, or null for the whole file, or 'bad' when it can't be served. */
export function parseRange(header: string | undefined, size: number): [number, number] | null | 'bad' {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  if (size === 0) return 'bad'
  if (m[1] === '') {
    const n = Number(m[2])
    return n === 0 ? 'bad' : [Math.max(0, size - n), size - 1]
  }
  const from = Number(m[1])
  const to = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  return from >= size || from > to ? 'bad' : [from, to]
}
