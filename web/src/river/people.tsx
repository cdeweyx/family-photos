// Everyone the archive keeps seeing. Nobody has a name until Conor gives them one.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Catalog, FaceRef, Person } from '../core/types.ts'
import { say, yearOf } from '../core/time.ts'
import { nameOf } from './people.ts'
import { save, tab, tell } from './store.ts'
import { narrow } from './views.ts'
import { readDate } from '../core/read-date.ts'

/** This many faces are shown large in each stretch of years. Everyone else waits under More faces. */
const LARGE = 6

export function People({ cat }: { cat: Catalog }) {
  const [naming, setNaming] = useState<string | null>(null)
  const groups = useMemo(() => {
    const named = cat.people.filter((p) => p.name)
    const when = new Map(cat.items.map((it) => [it.id, it]))
    const eras = (['slides', 'tapes', 'camera'] as const).map((e) => {
      const list = cat.people.filter((p) => !p.name && p.era === e).sort((a, b) => Number(!!b.label) - Number(!!a.label) || pictures(b) - pictures(a))
      const years = list.slice(0, LARGE).flatMap((p) => p.faces.map((f) => when.get(f.item)).filter((x) => !!x).map((it) => yearOf((it.t + it.t2) / 2)))
      const from = Math.min(...years), to = Math.max(...years)
      return { label: from === to ? String(from) : `${from} to ${to}`, big: list.slice(0, LARGE), more: list.slice(LARGE) }
    })
    return [{ label: 'People you know', big: named, more: [] as Person[] }, ...eras].filter((g) => g.big.length)
  }, [cat])
  const [all, setAll] = useState(false)
  const more = groups.flatMap((g) => g.more)
  const [later, setLater] = useState<string[]>([])
  const show = (p: Person) => {
    const mine = new Set(p.faces.map((f) => f.item))
    tab.value = 'time'
    narrow(cat, nameOf(p), (it) => mine.has(it.id), { z: mine.size < 60 ? 2 : 0 })
  }
  const asks = useMemo(() => {
    const by = new Map(cat.people.map((p) => [p.id, p]))
    return [...cat.people].sort((a, b) => (a.askAt ?? 999) - (b.askAt ?? 999)).flatMap((p) => (p.maybe ?? []).map((id) => [p, by.get(id)] as const)).filter((x): x is [Person, Person] => !!x[1]).filter(([a, b]) => !later.includes(a.id + b.id))
  }, [cat, later])
  const card = (p: Person) => (
    <li key={p.id}>
      <Flip cat={cat} p={p} onClick={() => show(p)} />
      <button class={'who' + (p.name ? '' : ' unknown')} onClick={() => setNaming(naming === p.id ? null : p.id)}>{p.name ?? 'Add a name'}</button>
      <span>{count(p)}</span>
      {naming === p.id && <NameForm p={p} done={() => setNaming(null)} others={cat.people.filter((o) => o.id !== p.id && o.name)} />}
    </li>
  )
  return (
    <section class="people" aria-label="People">
      {!cat.people.length && <p class="hint">Faces are still being matched. Come back in a little while.</p>}
      {cat.people.length > 0 && !cat.people.some((p) => p.name) && <p class="hint">Who’s who? Add a name and a birthday, and you can watch them grow up.</p>}
      {groups.map((g, k) => (
        <div key={g.label}>
          <h2>{g.label}</h2>
          <ul class="large">{g.big.map(card)}</ul>
          {k === 0 && asks[0] && <Same cat={cat} key={asks[0].map((p) => p.id).join()} pair={asks[0]} left={asks.length} joined={(id) => setNaming(id)} skip={() => setLater((l) => [...l, asks[0][0].id + asks[0][1].id])} />}
        </div>
      ))}
      {more.length > 0 && <div>
        <button class="more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Fewer faces' : `${more.length} more faces`}</button>
        {all && <ul>{more.map(card)}</ul>}
      </div>}
    </section>
  )
}

const pictures = (p: Person) => new Set(p.faces.map((f) => f.item)).size
const count = (p: Person) => `${pictures(p)} ${pictures(p) === 1 ? 'picture' : 'pictures'}`
export const crop = (id: string) => `/lib/media/who/${encodeURIComponent(id)}.jpg`

/** A face that grows up as you move across it. */
function Flip({ cat, p, onClick }: { cat: Catalog; p: Person; onClick: () => void }) {
  const [at, setAt] = useState(-1)
  const [near, setNear] = useState(false)
  const run = useMemo(() => {
    if (!near) return []
    const when = new Map(cat.items.map((it) => [it.id, (it.t + it.t2) / 2]))
    const face = new Map(p.faces.map((f) => [f.id, f]))
    return (p.run ?? []).map((id) => face.get(id)).filter((f): f is FaceRef => !!f && when.has(f.item)).sort((a, b) => when.get(a.item)! - when.get(b.item)!)
  }, [near, p, cat])
  const f = at >= 0 ? run[at] : null
  const it = f && cat.items.find((x) => x.id === f.item)
  return (
    <button class="face" onClick={onClick} aria-label={`${nameOf(p)}, ${count(p)}`}
      onPointerEnter={() => setNear(true)} onPointerLeave={() => setAt(-1)}
      onPointerMove={(e) => { if (e.pointerType === 'touch' || run.length < 3) return; const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(run.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * run.length)))) }}>
      <img src={crop(p.hero)} alt="" />
      {run.map((x, k) => <img key={x.id} src={crop(x.id)} alt="" class={k === at ? 'on' : 'off'} />)}
      {it && <em>{say(it.d.split('T')[0].slice(0, 4), 4)}</em>}
    </button>
  )
}

/** One question at a time: are these two the same person? */
function Same({ cat, pair, left, joined, skip }: { cat: Catalog; pair: [Person, Person]; left: number; joined: (id: string) => void; skip: () => void }) {
  const [a, b] = pair
  const when = (p: Person) => {
    const mine = new Set(p.faces.map((f) => f.item))
    const ys = cat.items.filter((it) => mine.has(it.id)).map((it) => yearOf((it.t + it.t2) / 2))
    const from = Math.min(...ys), to = Math.max(...ys)
    return from === to ? String(from) : `${from} to ${to}`
  }
  const answer = async (yes: boolean) => {
    // The one with a name, or more pictures, keeps its place.
    const [into, from] = b.name && !a.name ? [b, a] : [a, b]
    if (yes) { if (await save({ type: 'merge', group: from.id, into: into.id })) { if (!into.name) joined(into.id); tell('Joined', () => void save({ type: 'merge', group: from.id, into: null })) } }
    else if (await save({ type: 'apart', group: a.id, other: b.id, apart: true })) tell('Kept apart', () => void save({ type: 'apart', group: a.id, other: b.id, apart: false }))
  }
  return (
    <div class="same">
      {[a, b].map((p) => <figure key={p.id}><img src={crop(p.hero)} alt={nameOf(p)} /><figcaption>{when(p)}</figcaption></figure>)}
      <div><h2>Are these the same person?</h2><p>{left > 1 ? `${left - 1} more like this` : 'The last one'}</p>
        <div class="yes"><button onClick={() => void answer(true)}>Same person</button><button onClick={() => void answer(false)}>Different people</button><button class="textual" onClick={skip}>Not sure</button></div></div>
    </div>
  )
}

export function NameForm({ p, done, others, pick }: { p: Person; done: () => void; others: Person[]; pick?: (id: string) => void }) {
  const [name, setName] = useState(p.name ?? '')
  const [born, setBorn] = useState(p.born ?? '')
  const date = readDate(born)
  const [fix, setFix] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  // Swapping comes before typing where there's someone to swap with.
  useEffect(() => { if (!pick) first.current?.focus() }, [])
  const match = others.find((o) => o.name && o.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <form class="name-form" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done() } }} onSubmit={async (e) => {
      e.preventDefault()
      if (match) {
        if (!(await save({ type: 'merge', group: p.id, into: match.id }))) return
        if (date && date !== match.born && !(await save({ type: 'born', group: match.id, born: date }))) return
        tell(`Joined with ${match.name}`, () => void save({ type: 'merge', group: p.id, into: null }))
        return done()
      }
      if (name.trim() !== (p.name ?? '') && !(await save({ type: 'name', group: p.id, name: name.trim() || null }))) return
      if (born && date && date !== p.born && !(await save({ type: 'born', group: p.id, born: date }))) return
      if (!born.trim() && p.born && !(await save({ type: 'born', group: p.id, born: null }))) return
      if (name.trim()) tell(`Saved ${name.trim()}`)
      done()
    }}>
      {pick && others.length > 0 && <div class="swap"><span>Compare someone else</span><div>{others.slice(0, 6).map((o) => <button type="button" key={o.id} onClick={() => pick(o.id)}><img src={crop(o.hero)} alt="" /><small>{o.name ?? nameOf(o)}</small></button>)}</div></div>}
      {pick && !fix && <button type="button" class="textual fix" onClick={() => setFix(true)}>Change {p.name ?? nameOf(p)}’s name or birthday</button>}
      {(!pick || fix) && <>
      <label>{pick ? 'Name' : 'Who is this?'}<input ref={first} value={name} placeholder="Name" onInput={(e) => setName(e.currentTarget.value)} /></label>
      <label>Birthday<input value={born} placeholder="June 1980" onInput={(e) => setBorn(e.currentTarget.value)} /></label>
      {p.bornGuess && !p.born && <details><summary>Best guess: {say(p.bornGuess, 4)}</summary><p>{p.bornWhy}</p></details>}
      {match && <p>This joins them with the {match.name} you already named.</p>}
      {born && !date && <p>Try a year, or a month and year.</p>}
      <div><button class="primary" disabled={!name.trim() || (!!born && !date)}>Save</button><button type="button" class="textual" onClick={done}>Cancel</button></div>
      </>}
    </form>
  )
}
