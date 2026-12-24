// Same age, different decade. Two faces stay perfectly still while everything around them changes.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Catalog, Person } from '../core/types.ts'
import { Spring, clamp } from '../core/spring.ts'
import { say } from '../core/time.ts'
import { FaceGl, type Placed } from './facegl.ts'
import { looks, nameOf, thin, type Look } from './people.ts'
import { live, tab } from './store.ts'
import { openTab, within } from './views.ts'
import { NameForm } from './people.tsx'
import * as Icon from './icons.tsx'

const WORDS = ['Newborn', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty']
/** A finger on the 8 lands a hair before it, and means eight. */
export const yearsOld = (a: number) => { const n = Math.floor(a + 0.06); return n < 1 ? 'A baby' : `${WORDS[n] ?? n} years old` }
const REACH = 1.1
/** Days from 1900 to 1980, the end of the slides. */
const SLIDES_END = 29219

export function SameAge({ cat }: { cat: Catalog }) {
  const people = useMemo(() => {
    const all = cat.people.map((p) => ({ p, all: thin(looks(cat, p)) })).filter((x) => x.all.length >= 3)
    const old = all.filter((x) => x.all.filter((l) => l.item.t < SLIDES_END).length >= 3), now = all.filter((x) => !old.includes(x))
    return { old, now, all }
  }, [cat])
  // Start with the two children who overlap the most.
  const first = useMemo(() => {
    let best: [string, string] | null = null, score = 0
    for (const a of people.old) for (const b of people.now) {
      const near = a.all.filter((x) => b.all.some((y) => Math.abs(y.age - x.age) < 0.6)).length + Math.min(a.all.length, b.all.length) * 0.01 + (a.p.kid && b.p.kid && a.p.kid === b.p.kid ? 100 : 0)
      if (near > score) { score = near; best = [a.p.id, b.p.id] }
    }
    return best
  }, [people])
  const [ids, setIds] = useState<[string, string] | null>(first)
  const pair = ids && ([0, 1] as const).map((k) => people.all.find((x) => x.p.id === ids[k])).filter((x) => !!x)
  if (!pair || pair.length < 2) return (
    <section class="age empty"><div><h2>Two childhoods, side by side</h2>
      <p>This fills in once there are faces to match from two different decades. Name the people you know first, and give them birthdays.</p>
      <button class="primary" onClick={() => openTab(cat, 'people')}>Go to people</button></div></section>
  )
  return <Pair cat={cat} pair={pair as Side[]} people={people} pick={(k, id) => setIds(k ? [ids![0], id] : [id, ids![1]])} key={pair.map((x) => x.p.id).join()} />
}
interface Side { p: Person; all: Look[] }
/** How much picture there is around a face, 0 to 1: a face in the corner leaves most of its half empty. */
function room({ print: { eyes: [ax, ay, bx, by], w, h } }: Look): number {
  const cx = ((ax + bx) / 2) * w, cy = ((ay + by) / 2) * h, span = Math.hypot((bx - ax) * w, (by - ay) * h) || 1
  return (clamp(cx / span / 4.2, 0, 1) + clamp((w - cx) / span / 4.2, 0, 1) + clamp((h - cy) / span / 5.5, 0, 1) + clamp(cy / span / 3.5, 0, 1)) / 4
}

function Pair({ cat, pair, people, pick }: { cat: Catalog; pair: Side[]; people: { old: Side[]; now: Side[] }; pick: (k: 0 | 1, id: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const painter = useRef<FaceGl | null>(null)
  const dial = useRef<HTMLDivElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  // The ages they share, and a little past them on either side.
  const starts = pair.map((s) => s.all[0].age), ends = pair.map((s) => s.all[s.all.length - 1].age)
  const lo = Math.max(0, Math.min(...starts), Math.max(...starts) - 3)
  const hi = Math.max(lo + 1, Math.min(Math.max(...ends), Math.min(...ends) + 3))
  const both = useMemo(() => {
    // Open on an age where both have a good picture.
    let best = (lo + hi) / 2, score = -1
    for (const x of pair[0].all) for (const y of pair[1].all) {
      const d = Math.abs(x.age - y.age)
      const s = (x.face.q ?? 0.5) + (y.face.q ?? 0.5) + Math.min(room(x), room(y)) * 2 - d * 2
      if (d < 0.7 && s > score) { score = s; best = (x.age + y.age) / 2 }
    }
    return best
  }, [pair])
  const age = useRef(new Spring(both, 0.28))
  const [shown, setShown] = useState<{ age: number; at: (Look | null)[]; held: (Look | null)[] }>({ age: both, at: [null, null], held: [null, null] })
  const [naming, setNaming] = useState<0 | 1 | null>(null)
  const [growing, setGrowing] = useState(false)
  const run = useRef(false)
  /** Let the years go by on their own, from the first picture they share to the last. */
  const grow = (on: boolean) => {
    run.current = on
    setGrowing(on)
    if (on && age.current.to > hi - 0.15) age.current.to = lo
  }

  useEffect(() => {
    const gl = (painter.current ??= new FaceGl(canvas.current!))
    const piles: { look: Look; since: number }[][] = [[], []]
    let W = 0, H = 0, raf = 0, last = 0, busy = 4
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const size = () => { W = innerWidth; H = innerHeight; gl.size(W, H, Math.min(2, devicePixelRatio || 1)); busy = 4 }
    size()
    addEventListener('resize', size)
    gl.onLoad = () => (busy = 4)
    const nearest = (all: Look[], a: number) => {
      let b = 0
      for (let i = 1; i < all.length; i++) if (Math.abs(all[i].age - a) < Math.abs(all[b].age - a)) b = i
      return b
    }
    const loop = (ms: number) => {
      raf = requestAnimationFrame(loop)
      const dt = clamp((ms - last) / 1000, 0.001, 0.05)
      last = ms
      const now = ms / 1000
      // Slower where there's more to see, and quick across the empty stretches.
      if (run.current && age.current.x > age.current.to - 0.4) {
        const here = pair.reduce((n, s) => n + s.all.filter((l) => l.age > age.current.to && l.age < age.current.to + 0.3).length, 0)
        age.current.to = Math.min(hi, age.current.to + dt * clamp(1.1 / Math.max(1, here), 0.16, 0.9))
        if (age.current.to >= hi) { run.current = false; setGrowing(false) }
      }
      const moving = age.current.step(dt)
      if (moving) busy = 4
      const a = age.current.x
      const at: (Look | null)[] = []
      pair.forEach((side, k) => {
        const n = nearest(side.all, a)
        const look = Math.abs(side.all[n].age - a) <= REACH ? side.all[n] : null
        at.push(look)
        const near: Look[] = []
        for (let d = 0; d < 7; d++) for (const s of d ? [1, -1] : [1]) if (side.all[n + d * s]) near.push(side.all[n + d * s])
        gl.want(near.map((x) => x.print))
        const pile = piles[k]
        const top = pile[pile.length - 1]
        if (look && top?.look !== look && gl.ready(look.print)) {
          const was = pile.findIndex((x) => x.look === look)
          if (was >= 0) pile.splice(was, 1)
          pile.push({ look, since: now })
          if (pile.length > 7) pile.shift()
          busy = 4
        }
      })
      const p = (a - lo) / Math.max(0.01, hi - lo)
      knob.current!.style.left = `${p * 100}%`
      dial.current!.setAttribute('aria-valuenow', a.toFixed(1))
      dial.current!.setAttribute('aria-valuetext', yearsOld(a))
      const held = piles.map((x) => x[x.length - 1]?.look ?? null)
      setShown((s) => (yearsOld(s.age) === yearsOld(a) && s.at[0] === at[0] && s.at[1] === at[1] && s.held[0] === held[0] && s.held[1] === held[1] ? s : { age: a, at, held }))
      // Keep drawing until the newest picture is all the way in. Counting frames left it half lit on a fast screen.
      if (piles.some((x) => x.length && now - x[x.length - 1].since < 0.3)) busy = Math.max(busy, 2)
      if (busy-- <= 0) return
      gl.begin()
      const tall = W < 760, under = foot.current!.offsetHeight + (tall ? 26 : 48), room = H - 96 - under
      canvas.current!.style.setProperty('--under', under + 'px')
      pair.forEach((_, k) => {
        const box = tall
          ? { x: 0, y: 96 + k * (room / 2), w: W, h: room / 2 - 4 }
          : { x: k ? W / 2 + 1 : 0, y: 0, w: W / 2 - 1, h: H }
        const span = tall ? box.h * 0.13 : Math.min(H * 0.1, W * 0.06)
        const placed: Placed[] = piles[k].map((x, i, list) => {
          const depth = list.length - 1 - i
          const t = clamp((now - x.since) / 0.26, 0, 1)
          const e = 1 - Math.pow(1 - t, 3)
          return { print: x.look.print, alpha: reduced ? 1 : e, light: (depth ? 0.62 * Math.pow(0.66, depth) : 1) * (at[k] ? 1 : 0.45), lift: reduced ? 1 : 1 + (1 - e) * 0.035 }
        })
        gl.panel({ ...box, eyeY: tall ? box.h * 0.42 : H * 0.4, span }, placed)
      })
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size) }
  }, [pair])
  // Saving a name starts the loop again on the same canvas, so its memory is only given back on the way out.
  useEffect(() => { const c = canvas.current!; return () => c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext() }, [])

  const open = (l: Look) => { openTab(cat, 'time'); within(cat, l.n); if (l.face.t) live.space!.startAt.set(l.item.id, l.face.t - 0.3); live.space!.go(l.n) }
  const to = (e: PointerEvent) => {
    grow(false)
    const r = dial.current!.getBoundingClientRect()
    age.current.to = clamp(lo + ((e.clientX - r.left) / r.width) * (hi - lo), lo, hi)
  }
  const step = (d: number) => {
    // To the next age where either of them has a picture.
    const all = [...pair[0].all, ...pair[1].all].map((x) => x.age).sort((a, b) => a - b)
    const a = age.current.to
    const next = d > 0 ? all.find((x) => x > a + 0.02) : all.reverse().find((x) => x < a - 0.02)
    if (next !== undefined) age.current.to = next
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input')) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { grow(false); step(e.key === 'ArrowRight' ? 1 : -1); e.preventDefault(); e.stopPropagation() }
      if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { grow(!run.current); e.preventDefault(); e.stopPropagation() }
      if (e.key === 'Escape') { openTab(cat, 'time'); e.stopPropagation() }
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [pair])
  const down = useRef(false)
  const start = useRef({ x: 0, a: 0 })
  return (
    <section class="age" aria-label="Same age, different decade">
      <canvas ref={canvas}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); down.current = true; start.current = { x: e.clientX, a: age.current.to } }}
        onPointerMove={(e) => { if (down.current) age.current.to = clamp(start.current.a + ((e.clientX - start.current.x) / innerWidth) * (hi - lo) * 0.8, lo, hi) }}
        onPointerUp={(e) => {
          down.current = false
          if (Math.abs(e.clientX - start.current.x) > 6) return
          // A click opens the picture on that side.
          const l = shown.at[innerWidth < 760 ? (e.clientY > 96 + (innerHeight - 96 - foot.current!.offsetHeight - 26) / 2 ? 1 : 0) : e.clientX > innerWidth / 2 ? 1 : 0]
          if (l) open(l)
        }} onPointerCancel={() => (down.current = false)}
        onWheel={(e) => { e.preventDefault(); grow(false); const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; age.current.to = clamp(age.current.to + (d / 1600) * (hi - lo), lo, hi) }} />
      <div class="age-foot" ref={foot}>
        {pair.map((s, k) => {
          const l = shown.at[k]
          return (
            <div class={'age-who side' + k} key={s.p.id}>
              <button class="who" onClick={() => setNaming(naming === k ? null : (k as 0 | 1))}>{nameOf(s.p)}<Icon.Down /></button>
              <p>{l ? <button class="when" onClick={() => open(l)} aria-label={`Open the picture from ${say(l.item.d.split('T')[0], l.item.conf)}`}>{say(l.item.d.split('T')[0], l.item.conf)}</button> : shown.held[k] ? <button class="when" onClick={() => open(shown.held[k]!)}>{yearsOld(shown.held[k]!.age)} here</button> : 'No picture yet'}</p>
              {naming === k && <NameForm p={s.p} done={() => setNaming(null)} others={(k ? people.now : people.old).filter((x) => x.p.id !== s.p.id).map((x) => x.p)} pick={(id) => { setNaming(null); pick(k as 0 | 1, id) }} />}
            </div>
          )
        })}
        <div class="age-now">
          <h2 aria-live="polite">{yearsOld(shown.age)}</h2>
          <button class="grow" onClick={() => grow(!growing)}>{growing ? <Icon.Pause /> : <Icon.Play />}{growing ? 'Pause' : <><span class="long">Watch them grow up</span><span class="short">Watch them grow</span></>}</button>
        </div>
        <div class="dial" ref={dial} role="slider" tabIndex={0} aria-label="Age" aria-valuemin={Math.floor(lo)} aria-valuemax={Math.ceil(hi)} aria-valuenow={both}
          onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); down.current = true; to(e) }}
          onPointerMove={(e) => down.current && to(e)} onPointerUp={() => (down.current = false)} onPointerCancel={() => (down.current = false)}>
          {pair.map((s, k) => <div class={'ticks row' + k} key={k}><b aria-hidden="true">{nameOf(s.p)}</b>{s.all.filter((x) => x.age >= lo && x.age <= hi).map((x) => <i key={x.face.id} style={{ left: `${((x.age - lo) / Math.max(0.01, hi - lo)) * 100}%`, background: '#' + x.item.c }} />)}</div>)}
          <div class="knob" ref={knob} />
          <div class="ages"><b aria-hidden="true">Age</b>{Array.from({ length: Math.floor(hi) - Math.ceil(lo) + 1 }, (_, i) => Math.ceil(lo) + i).map((n) => <span key={n} style={{ left: `${((n - lo) / Math.max(0.01, hi - lo)) * 100}%` }}>{n}</span>)}</div>
        </div>
        {pair.some((s) => !s.p.born) && <p class="age-note">Ages are a best guess until you add birthdays.</p>}
      </div>
    </section>
  )
}
