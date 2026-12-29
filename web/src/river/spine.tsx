import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { NAME } from './store.ts'
import { Album } from './album.ts'

export function Spine({ children, onClick }: { children: ComponentChildren; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null), album = useRef<Album | null>(null)
  useLayoutEffect(() => { const a = (album.current = new Album(ref.current!)); return () => a.end() }, [])
  // Home first: whatever the album does, it never makes anyone wait.
  return <h1 class="spine"><button ref={ref} aria-label={NAME.value} onClick={() => { onClick(); album.current!.open() }}>
    <span class="album"><span class="lid" /><span class="face">{children}<i /></span></span>
  </button></h1>
}
