import { ART, NAME, level } from './store.ts'

/** The family's name at the top left, and the way home. With their own drawing it's one still thing that never changes from view to view. In type, it's large on the ledge (dock.tsx) and small everywhere else. */
export function Name({ onClick }: { onClick: () => void }) {
  if (ART.value) return <h1 class="spine"><button aria-label={NAME.value} onClick={onClick}><picture><source media="(max-width: 700px)" srcset="/lib/name-phone.svg" /><img src="/lib/name.svg" alt="" draggable={false} /></picture></button></h1>
  return level.value >= 0.5 ? <button class="home-link" onClick={onClick} aria-label={`${NAME.value}. Every year at once`}><Mark />{NAME.value}</button> : null
}

// The mark: a slide in its mount, with the dot that says which way up it goes.
export function Mark() {
  return (
    <svg class="mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
      <path fill="currentColor" fill-rule="evenodd" d="M3 0h26a3 3 0 0 1 3 3v26a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3ZM13 4a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z" />
      <circle cx="5.500" cy="25" r="3.400" fill="#e5402b" />
    </svg>
  )
}
