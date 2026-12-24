import { signal, computed } from '@preact/signals'
import type { Catalog } from '../core/types.ts'
import type { Edit } from '../../../shared/edits.ts'
import { applyEdits } from '../../../shared/apply.ts'
import type { Space } from './space.ts'
import type { Way } from './binding.ts'

export type Tab = 'time' | 'people' | 'age'
export type { Way }
export const base = signal<Catalog | null>(null)
export const edits = signal<Edit[]>([])
export const cat = computed(() => (base.value ? applyEdits(base.value, edits.value) : null))

/** What the family calls itself, from library/settings.json. It's private, so it's never written in the code. */
export const NAME = signal('Family Photos')
export const tab = signal<Tab>('time')
export const by = signal<Way>('year')
export const level = signal(0)
export const center = signal(0)
export const open = signal(-1)
export const hover = signal(-1)
export const chrome = signal(true)
/** The whole picture, the whole screen, and nothing else but a way out. */
export const full = signal(false)
export const intro = signal(true)
export const panel = signal<null | 'info' | 'about' | 'keys'>(null)
export const searching = signal(false)
export const query = signal('')
/** What the timeline is narrowed to, in words, with its number of pictures. */
export const narrowed = signal<{ label: string; count: number } | null>(null)
export const muted = signal(localStorage.getItem('muted') === '1')
export const playing = signal(false)
export const before = signal(false)
/** They've been inside a year at least once. */
export const seen = signal(localStorage.getItem('seen') === '1')
export const scrubbing = signal(false)
/** Faces in the open picture show where to put a name. */
export const asking = signal(false)
/** The card for telling a picture's story. */
export const telling = signal(false)
export const said = signal('')
export const toast = signal<{ text: string; undo?: () => void } | null>(null)

export const live: { space: Space | null } = { space: null }

let toastTimer = 0
export function tell(text: string, undo?: () => void) {
  toast.value = { text, undo }
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = null), 5000)
}

const going = new Map<string, Promise<boolean>>()
/** Saves a change to the library, then shows it. If saving fails, nothing changes on screen either. Pressing twice saves once. */
export function save(e: Edit): Promise<boolean> {
  const key = JSON.stringify(e)
  const job = going.get(key) ?? send(e).finally(() => going.delete(key))
  going.set(key, job)
  return job
}
async function send(e: Edit): Promise<boolean> {
  try {
    const res = await fetch('/api/edits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(e) })
    if (!res.ok) throw new Error(await res.text())
    // The answer first, then the list as it is by then, so two saves at once both show.
    const row = await res.json() as Edit
    edits.value = [...edits.value, row]
    return true
  } catch {
    tell("That didn't save. Is the Family Photos server still running?")
    return false
  }
}
