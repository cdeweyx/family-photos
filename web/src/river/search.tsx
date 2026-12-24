import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Catalog } from '../core/types.ts'
import { live, narrowed, query, searching, tab } from './store.ts'
import { narrow, widen } from './views.ts'
import { buildIndex, find, stem } from './find.ts'
import { linesFor } from './said.ts'
import { showable } from './groups.ts'

export function SearchBox({ cat }: { cat: Catalog }) {
  const input = useRef<HTMLInputElement>(null)
  const index = useMemo(() => buildIndex(cat), [cat])
  // Coming back to a search carries on with it. Anything else starts fresh.
  const [q, setQ] = useState(narrowed.value && narrowed.value.label === query.value.trim() ? query.value : '')
  const did = useRef(false)
  const [count, setCount] = useState<number | null>(null)
  /** Pictures where it's only something someone says. Offered, not mixed in. */
  const [heard, setHeard] = useState(0)
  const [listen, setListen] = useState(false)
  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  useEffect(() => {
    query.value = q
    const t = setTimeout(() => {
      if (!q.trim()) { setCount(null); setHeard(0); return }
      const shown = (spoken: boolean) => new Set([...find(index, q, spoken)].filter((i) => showable(cat.items[i])))
      const all = shown(true), seen = shown(false)
      const told = new Set([...all].filter((i) => !seen.has(i)))
      const hits = !seen.size ? all : listen && told.size ? told : seen
      setHeard(seen.size ? all.size - hits.size : 0)
      setCount(hits.size)
      if (!hits.size) return
      did.current = true
      tab.value = 'time'
      narrow(cat, q.trim(), (_, i) => hits.has(i))
      void cue()
    }, 160)
    return () => clearTimeout(t)
  }, [q, index, listen])
  /** When a scene matched because of something said, start it at those words. */
  const cue = async () => {
    const s = live.space!
    const want = q.toLowerCase().match(/[a-z0-9]+/g)?.map(stem) ?? []
    for (const i of [...find(index, q)].slice(0, 80)) {
      const it = cat.items[i]
      if (!it.said) continue
      const hit = (await linesFor(it)).find((l) => want.every((w) => l[2].toLowerCase().split(/[^a-z0-9]+/).map(stem).some((x) => x.startsWith(w))))
      if (hit) s.startAt.set(it.id, hit[0] - 0.6)
    }
  }
  const close = () => {
    searching.value = false
    if ((!q.trim() || !count) && did.current) widen(cat)
    live.space!.wake()
    document.querySelector<HTMLElement>('.stage')?.focus()
  }
  const chips = useMemo(() => {
    const has = (f: (it: Catalog['items'][0]) => boolean) => cat.items.some((it) => showable(it) && f(it))
    return [has((it) => !!it.loved) && 'Favorites', has((it) => it.k === 's' && !!it.quiet) && 'Films', has((it) => it.k === 's' && !it.quiet) && 'Tapes', ...(cat.traditions ?? []).slice(0, 3).map((t) => t.label), ...(cat.places ?? []).slice(0, 2).map((p) => p.label.split(',')[0])].filter((x): x is string => !!x)
  }, [cat])
  return (
    <div class="search" role="search">
      <input ref={input} value={q} placeholder={hint(cat)} aria-label="Search the archive" spellcheck={false} autocomplete="off"
        onInput={(e) => { setListen(false); setQ(e.currentTarget.value) }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { if (q) setQ(''); else close() }
          if (e.key === 'Enter') close()
        }} />
      {!q && <div class="chips">{chips.map((c) => <button key={c} onClick={() => { setQ(c); input.current?.focus() }}>{c}</button>)}</div>}
      <p role="status">{count === null ? 'Search what happened, where, a year, or something someone said' : count ? `${count.toLocaleString()} ${listen ? (count === 1 ? 'film where someone says it' : 'films where someone says it') : 'found'}` : 'Nothing matches that yet'}{heard > 0 && <button class="textual" onClick={() => setListen(!listen)}>{listen ? `Back to the ${heard} you can see it in` : `${heard} more where someone says it`}</button>}</p>
      <button class="textual" onClick={close}>Done</button>
    </div>
  )
}

/** Examples from what's really here. */
const hint = (cat: Catalog) => ['Birthday cake', innerWidth > 600 && cat.places?.[0]?.label.split(',')[0], '1969'].filter(Boolean).join(', ')
