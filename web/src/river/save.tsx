// "Save Photo", beside one open photo. What happens to the file is in keep.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Catalog, Item } from '../core/types.ts'
import { useGlass } from './dock.tsx'
import { download, fetchPhoto, letIn, nameOf, Ready, share, shares } from './keep.ts'
import { full, level, live } from './store.ts'
import * as Icon from './icons.tsx'

const ready = new Ready()
/** On a phone it's between the two arrows, so it's their kind of glass. Anywhere else it's across from the way back, in the glass that's drawn. The same line is in style.css. */
const LOW = matchMedia('(max-width: 479px), (max-width: 860px) and (min-height: 500px)')
/** All about as long as each other, so the control hardly changes size. A share sheet doesn't say what was done with the photo, so after one it's only "All Done". */
type Says = 'Save Photo' | 'One Moment' | 'Tap to Save' | 'Photo Saved' | 'All Done' | "Didn't Save" | 'Try Again'

export function Save({ cat, it, i, on }: { cat: Catalog; it: Item; i: number; on: boolean }) {
  const [says, say] = useState<Says>('Save Photo'), here = useRef(''), busy = useRef(new Set<string>()), back = useRef(0), name = nameOf(cat, it, i), landed = says === 'Photo Saved' || says === 'All Done'
  here.current = on ? it.id : ''
  // Each photo starts over. On a phone its file is made ready once you've stopped on it, and let go when you leave.
  useEffect(() => {
    clearTimeout(back.current)
    say(on && busy.current.has(it.id) ? 'One Moment' : 'Save Photo')
    if (!on || !shares()) return
    const soon = window.setTimeout(() => void ready.get(it, name).catch(() => {}), 700)
    return () => { clearTimeout(soon); ready.drop() }
  }, [it.id, name, on])
  // A film has none of this, so on the way to one there's no photo here any more.
  useEffect(() => () => { here.current = ''; clearTimeout(back.current) }, [])
  const press = async () => {
    if (busy.current.has(it.id) || landed) return
    clearTimeout(back.current)
    const mine = it.id, sheet = shares(), slow = window.setTimeout(() => here.current === mine && say('One Moment'), 250)
    busy.current.add(mine)
    let next: Says = 'Save Photo'
    try {
      const file = await letIn(sheet ? ready.get(it, name) : fetchPhoto(it, name))
      clearTimeout(slow)
      // The sheet is for the photo you're looking at. A download can finish behind you.
      if (sheet && here.current !== mine) return
      const went = sheet ? await share(file, says === 'Tap to Save') : download(file)
      if (went !== 'closed') next = went === 'again' ? 'Tap to Save' : went === 'shared' ? 'All Done' : 'Photo Saved'
    } catch {
      next = "Didn't Save"
    } finally {
      clearTimeout(slow)
      busy.current.delete(mine)
      if (here.current === mine) {
        say(next)
        clearTimeout(back.current)
        if (next !== 'Save Photo' && next !== 'Tap to Save') back.current = window.setTimeout(() => say(next === "Didn't Save" ? 'Try Again' : 'Save Photo'), 2200)
      }
    }
  }
  // Close up, or with the whole screen, a picture runs under everything, and this could land on a face.
  return full.value || level.value > 4.2 ? null : <Glass {...{ says, landed, press, on }} />
}
function Glass({ says, landed, press, on }: { says: Says; landed: boolean; press: () => void; on: boolean }) {
  const drawn = useGlass('save'), el = useRef<HTMLButtonElement | null>(null), wide = useRef(0), [low, setLow] = useState(LOW.matches)
  useEffect(() => { const on = () => setLow(LOW.matches); LOW.addEventListener('change', on); return () => LOW.removeEventListener('change', on) }, [])
  // A longer word makes a little more room for itself, and the glass goes with it.
  useLayoutEffect(() => {
    const b = el.current!, was = wide.current, to = (wide.current = b.offsetWidth)
    if (!was || was === to || live.space?.reduced) return void live.space?.wake()
    const move = b.animate([{ width: `${was}px` }, { width: `${to}px` }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
    const follow = () => { live.space?.wake(); if (move.playState === 'running') requestAnimationFrame(follow) }
    follow()
    return () => move.cancel()
  }, [says])
  return <>
    <button class={['save', landed && 'landed', says !== 'Save Photo' && says !== 'Try Again' && 'telling'].filter(Boolean).join(' ')} ref={(b) => { el.current = b; drawn.current = low || !on ? null : b }} aria-busy={says === 'One Moment'} onClick={press}><Icon.Save /><span class="say" key={says}>{says}</span></button>
    <span class="sr" role="status">{says === 'Photo Saved' ? 'Photo saved' : says === 'All Done' ? 'All done' : says === 'Tap to Save' ? 'The photo is ready.' : says === "Didn't Save" ? "That photo didn't save. Try again in a minute." : ''}</span>
  </>
}
