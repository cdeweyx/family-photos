import { ART, NAME, level } from './store.ts'
import { Spine } from './spine.tsx'

/** The family's name at the top left, and the way home. With their own drawing it's a small album lying on its side, spine out (album.ts), the same at every depth. In type, it's large on the ledge (dock.tsx) and small everywhere else. */
export function Name({ onClick }: { onClick: () => void }) {
  if (ART.value) return <Spine onClick={onClick}>
    <picture>
      <source media="(max-width: 559px), (max-width: 699px) and (min-height: 500px)" srcset="/lib/name-phone.svg" />
      <img src="/lib/name.svg" alt="" draggable={false} />
    </picture>
  </Spine>
  return level.value >= 0.5 ? <button class="home-link" onClick={onClick} aria-label={`${NAME.value}. Every year at once`}>{NAME.value}</button> : null
}
