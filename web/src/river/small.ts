// Whether this is a phone, either way up, or a window as small as one. What's on it is laid out differently: see `.small` in style.css.
import { signal } from '@preact/signals'

const phone = typeof matchMedia === 'undefined' ? null : matchMedia('(max-width: 699px), (max-height: 499px)')
export const SMALL = signal(!!phone?.matches)
phone?.addEventListener('change', () => (SMALL.value = phone.matches))
/** How far the ledge stands over the foot of the stage, upright and on its side: just clear of what you steer with. */
export const LIFT = [76, 22]
