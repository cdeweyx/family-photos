import { isPartialDate } from '../../../shared/edits.ts'

/** "July 4 1969", "7/1969", "summer 1969" or "1969" into a partial date. */
export function readDate(s: string): string | null {
  const t = s.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1')
  if (isPartialDate(t as unknown)) return t
  const y = /\b(1[89]\d\d|20\d\d)\b/.exec(t)?.[1]
  if (!y) return null
  const p2 = (n: number) => String(n).padStart(2, '0')
  const slash = /^(\d{1,2})\/(?:(\d{1,2})\/)?(\d{4})$/.exec(t)
  let out = y
  if (slash) out = slash[2] ? `${y}-${p2(+slash[1])}-${p2(+slash[2])}` : `${y}-${p2(+slash[1])}`
  else {
    const m = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].findIndex((n) => new RegExp(`\\b${n}`).test(t))
    if (m >= 0) {
      const day = /\b(\d{1,2})\b/.exec(t.replace(y, ''))?.[1]
      out = `${y}-${p2(m + 1)}` + (day ? `-${p2(+day)}` : '')
    }
  }
  return isPartialDate(out) ? out : null
}
