import { find, type Index } from '../river/find.ts'
import { level, NAME } from '../river/store.ts'

// No account, speech tracks, picture index or custom family artwork in a static viewer.
export function shut() {}
export async function asked() {}
export async function signedIn() { return true }
export async function linesFor() { return [] }
export async function listenIn() {}
export async function cue() {}

export function asker(_catalog: unknown, index: () => Index) {
  return {
    wake: index,
    async ask(query: string, now?: (hits: Set<number>) => void) {
      const hits = find(index(), query)
      now?.(hits)
      return hits
    },
  }
}

export function Name({ onClick }: { onClick: () => void }) {
  return level.value >= 0.5 ? <button class="home-link" onClick={onClick} aria-label={`${NAME.value}. Every year at once`}>{NAME.value}</button> : null
}
