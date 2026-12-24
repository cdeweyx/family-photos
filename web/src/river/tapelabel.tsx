// A tape has its name written on its label, the way it did in the drawer.
import { useEffect, useRef } from 'preact/hooks'
import { clamp, smooth } from '../core/spring.ts'
import { tapeName } from '../core/time.ts'
import type { Catalog } from '../core/types.ts'
import { holder, rim } from './layout.ts'
import type { Frame } from './space.ts'
import { live } from './store.ts'

export interface TapeLabelHandle { draw(f: Frame): void }

export function TapeLabel({ cat, handle }: { cat: Catalog; handle: { current: TapeLabelHandle | null } }) {
  const el = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    let said = '', on = false
    handle.current = {
      draw(f) {
        const p = el.current, it = f.open >= 0 ? live.space!.items[f.open] : null
        if (!p) return
        const a = it && holder(it) === 'tape' ? smooth(3.75, 3.98, f.z) : 0
        const [x, y, w, h] = f.openRect
        const g = Math.sqrt(clamp(w / h, 0.5, 2.4)) * h, [l, , r, b] = it ? rim(it) : [0, 0, 0, 0]
        // The same places the shell is drawn from: the label's white part, under its stripe.
        const half = (w + (l + r) * g) / 2, room = b * g, tall = room * 0.27
        const size = tall * (innerWidth < 700 ? 1.12 : 0.92)
        if (a < 0.01 || size < 9) { if (on) p.style.opacity = '0'; on = false; return }
        on = true
        const text = tapeName(cat.videos.find((v) => v.id === it!.v)?.src ?? '')
        if (text !== said) p.textContent = said = text
        p.style.opacity = String(a)
        p.style.fontSize = `${size.toFixed(1)}px`
        p.style.width = `${(half * 1.12 - tall).toFixed(1)}px`
        p.style.transform = `translate(${(x - half * 0.92 + tall * 0.5).toFixed(1)}px, ${(y + h / 2 + room * 0.5 + tall * 0.35).toFixed(1)}px) translateY(-50%)`
      },
    }
  }, [])
  return <p class="tape-label" ref={el} aria-hidden="true" />
}
