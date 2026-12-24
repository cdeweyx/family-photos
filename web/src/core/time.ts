const EPOCH = Date.UTC(1900, 0, 1)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const dayToDate = (t: number) => new Date(EPOCH + t * 86400000)
export const yearOf = (t: number) => dayToDate(t).getUTCFullYear()

/** A date in words, as sure as the evidence allows: "About 1969", "July 2002", "July 4, 2002". */
export function say(d: string, conf = 4, opts: { time?: boolean; short?: boolean } = {}): string {
  const about = conf <= 2 ? 'About ' : ''
  if (d.includes('/')) {
    const [a, b] = d.split('/')
    const ya = a.slice(0, 4), yb = b.slice(0, 4)
    if (ya === yb && a.length > 4) return `${about}${month(a, opts.short)} to ${month(b, opts.short)} ${ya}`
    if (ya !== yb) opts = { ...opts, short: true }
    return ya === yb ? `${about}${ya}` : `${conf <= 2 ? 'Between ' : ''}${say(a, 4, opts)} ${conf <= 2 ? 'and' : 'to'} ${say(b, 4, opts)}`
  }
  const [date, clock] = d.split('T')
  const [y, m, day] = date.split('-').map(Number)
  if (!m) return about + y
  if (!day) return `${about}${opts.short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]} ${y}`
  let s = `${about}${opts.short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]} ${day}, ${y}`
  if (opts.time && clock) {
    const [hh, mm] = clock.split(':').map(Number)
    s += `, ${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`
  }
  return s
}
const month = (d: string, short?: boolean) => {
  const n = MONTHS[Number(d.slice(5, 7)) - 1] ?? ''
  return short ? n.slice(0, 3) : n
}
export const clock = (s: number) => {
  const n = Math.max(0, Math.floor(s))
  const h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(n % 60).padStart(2, '0')}`
}

/** What a tape is called, from its file: "Dec1990_Jan1991.mp4" is "Dec 1990 / Jan 1991", and "555-12000.mp4" is "Tape 12". */
export function tapeName(src: string): string {
  const file = src.split('/').pop()!.replace(/\.\w+$/, ''), n = file.match(/^\d+-0*(\d+?)000$/)
  if (n) return `Tape ${n[1]}`
  if (/^\d+-\d+$/.test(file)) return ''
  return file.replace(/([a-z])(\d)/gi, '$1 $2').replace(/(\d)([a-z])/gi, '$1 $2').replace(/_/g, ' / ')
}
