import { find, type Index } from '../river/find.ts'
import { Spine } from '../river/spine.tsx'
import drawing from '../../../docs/readme/spine.svg?inline'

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
  return <Spine onClick={onClick}><img class="drawing" src={drawing} alt="" draggable={false} /></Spine>
}
