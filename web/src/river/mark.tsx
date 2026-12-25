import { useEffect, useRef } from 'preact/hooks'
import { ART, NAME, level } from './store.ts'
import { Album } from './album.ts'

/** The family's name at the top left, and the way home. With their own drawing it's a small album lying on its side, spine out (album.ts), the same at every depth. In type, it's large on the ledge (dock.tsx) and small everywhere else. */
export function Name({ onClick }: { onClick: () => void }) {
  if (ART.value) return <Spine onClick={onClick} />
  return level.value >= 0.5 ? <button class="home-link" onClick={onClick} aria-label={`${NAME.value}. Every year at once`}>{NAME.value}</button> : null
}
function Spine({ onClick }: { onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null), album = useRef<Album | null>(null)
  useEffect(() => { const a = (album.current = new Album(ref.current!)); return () => a.end() }, [])
  // Home first: whatever the album does, it never makes anyone wait.
  return <h1 class="spine"><button ref={ref} aria-label={NAME.value} onClick={() => { onClick(); album.current!.open() }}>
    <span class="album"><span class="lid" /><span class="face"><picture><source media="(max-width: 559px), (max-width: 699px) and (min-height: 500px)" srcset="/lib/name-phone.svg" /><img src="/lib/name.svg" alt="" draggable={false} /></picture><i /></span></span>
  </button></h1>
}
