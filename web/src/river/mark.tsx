// The mark: the family line, turning up into whatever comes next.
import { arc, beside, STRIPES, THICK, type Pt } from '../core/stripes.ts'

const T = 27
const path: Pt[] = [[0, 50.5], [18, 50.5], ...arc(18, 18, 32.5, 90, 0), [50.5, 0]]
void THICK
export function Mark() {
  return (
    <svg class="mark" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
      {STRIPES.map((c, k) => <polyline key={c} fill="none" stroke={c} stroke-width={T / 5 + 0.3} points={beside(path, (k - 2) * (T / 5)).map((p) => p.map((v) => v.toFixed(2)).join()).join(' ')} />)}
    </svg>
  )
}
