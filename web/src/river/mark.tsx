import { ART, NAME, level } from './store.ts'

/** The family's name at the top left, and the way home. With their own drawing it's one still thing that never changes from view to view. In type, it's large on the ledge (dock.tsx) and small everywhere else. */
export function Name({ onClick }: { onClick: () => void }) {
  if (ART.value) return <h1 class="spine"><button aria-label={NAME.value} onClick={onClick}><picture><source media="(max-width: 700px)" srcset="/lib/name-phone.svg" /><img src="/lib/name.svg" alt="" draggable={false} /></picture></button></h1>
  return level.value >= 0.5 ? <button class="home-link" onClick={onClick} aria-label={`${NAME.value}. Every year at once`}>{NAME.value}</button> : null
}
