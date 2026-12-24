import { signal, computed } from '@preact/signals'
import type { Catalog } from '../core/types.ts'
import type { Edit } from '../../../shared/edits.ts'
import { applyEdits } from '../../../shared/apply.ts'
import type { Space } from './space.ts'
import type { Way } from './binding.ts'

export type { Way }
export const base = signal<Catalog | null>(null)
export const edits = signal<Edit[]>([])
export const cat = computed(() => (base.value ? applyEdits(base.value, edits.value) : null))

/** What the family calls itself, from library/settings.json. It's private, so it's never written in the code. */
export const NAME = signal('Family Photos')
/** The library has the family's own drawing of their name (docs/library.md). Without one, the name is set in type. */
export const ART = signal(false)
export const by = signal<Way>('year')
export const level = signal(0)
export const center = signal(0)
export const open = signal(-1)
export const chrome = signal(true)
/** The whole picture, the whole screen, and nothing else but a way out. */
export const full = signal(false)
export const searching = signal(false)
export const query = signal('')
/** What the timeline is narrowed to, in words, with its number of pictures. */
export const narrowed = signal<{ label: string; count: number } | null>(null)
export const muted = signal(localStorage.getItem('muted') === '1')
export const playing = signal(false)
/** The scan as it is today, instead of the restored picture. */
export const before = signal(false)
export const said = signal('')
export const toast = signal('')

/** The room is there to be drawn in. */
export const ready = signal(false)
export const live: { space: Space | null } = { space: null }

let toastTimer = 0
export function tell(text: string) {
  toast.value = text
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = ''), 5000)
}
