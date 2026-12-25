// Whether this is a phone, either way up, or a window as small as one. What's on it is laid out differently: see `.small` in style.css.
import { signal } from '@preact/signals'

const phone = typeof matchMedia === 'undefined' ? null : matchMedia('(max-width: 699px), (max-height: 499px)')
export const SMALL = signal(!!phone?.matches)
const look = () => (SMALL.value = !!phone?.matches)
// A tablet's keyboard can leave the window as short as a phone's. The box you're typing in stays where it is until you've finished.
phone?.addEventListener('change', () => { if (SMALL.value || !document.activeElement?.matches('input')) look(); else document.activeElement.addEventListener('blur', () => setTimeout(look, 400), { once: true }) })
/** How far the ledge stands over the foot of the stage, upright and on its side: just clear of what you steer with. */
export const LIFT = [44, 16]
