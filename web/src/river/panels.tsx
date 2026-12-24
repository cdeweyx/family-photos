import { useEffect, useState } from 'preact/hooks'
import type { Catalog, Item } from '../core/types.ts'
import { readDate } from '../core/read-date.ts'
import { clock, say, tapeName } from '../core/time.ts'
import { live, panel, said, save, tell } from './store.ts'
import { openTab } from './views.ts'
import { linesFor, type Line } from './said.ts'
import { titleOf } from './openbar.tsx'
import { NameForm, crop } from './people.tsx'
import * as Icon from './icons.tsx'

const HOW = ['Nothing to go on yet', 'A guess', 'Likely', 'Fairly sure', 'Exact', 'You said so']

export function InfoPanel({ cat, it, n }: { cat: Catalog; it: Item; n: number }) {
  const [date, setDate] = useState('')
  const [title, setTitle] = useState('')
  const [naming, setNaming] = useState<string | null>(null)
  const wants = readDate(date)
  const [lines, setLines] = useState<Line[]>([])
  useEffect(() => { setLines([]); void linesFor(it).then(setLines) }, [it.id])
  const who = cat.people.filter((p) => p.faces.some((f) => f.item === it.id))
  return (
    <aside class="panel" aria-label="Details" key={it.id}>
      <div class="panel-head"><h2>Details</h2><button aria-label="Close" onClick={() => (panel.value = null)}><Icon.Close /></button></div>
      <section>
        <h3>When</h3>
        <p class="big">{say(it.d, it.conf, { time: true })}</p>
        {it.conf >= 4 && it.ev.length > 0 ? <details><summary>{HOW[it.conf]}. How we know</summary><ul>{it.ev.map((e) => <li key={e}>{e}</li>)}</ul></details> : <><p class="how">{HOW[it.conf]}</p><ul>{it.ev.map((e) => <li key={e}>{e}</li>)}</ul></>}
        <form onSubmit={async (e) => {
          e.preventDefault()
          if (!wants) return
          // Undo goes back to the date they gave before, if there was one.
          const was = it.conf === 5 ? it.d : null
          if (await save({ type: 'date', item: it.id, date: wants })) { setDate(''); tell(`Dated ${say(wants)}`, () => void save({ type: 'date', item: it.id, date: was })) }
        }}>
          <label>Know the date?<input value={date} placeholder="July 1969" onInput={(e) => setDate(e.currentTarget.value)} /></label>
          <button disabled={!wants} class="primary">Save date</button>
        </form>
      </section>
      {it.cap && it.k === 'p' && it.ns !== 'you' && <details><summary>What a computer sees in it</summary><p>{it.cap}</p></details>}
      {it.cap && !(it.k === 'p' && it.ns !== 'you') && <section><h3>What's in it</h3><p>{it.cap}</p><p class="how">{it.ns === 'spreadsheet' ? 'From the family spreadsheet' : it.ns === 'you' ? 'You wrote the title' : 'A computer’s guess'}</p></section>}
      {it.story && <section><h3>The story</h3><p class="told">{it.story}</p></section>}
      {who.length > 0 && <section><h3>Who</h3><ul class="faces">{who.map((p) => (
        <li key={p.id}>
          <button class="face-row" onClick={() => setNaming(naming === p.id ? null : p.id)}>
            <img src={crop(p.faces.find((f) => f.item === it.id && p.run?.includes(f.id))?.id ?? p.hero)} alt="" /><span>{p.name ?? p.label ?? 'Not named yet'}{!p.name && <small>Add a name</small>}</span>
          </button>
          {naming === p.id && <NameForm p={p} done={() => setNaming(null)} others={cat.people.filter((o) => o.id !== p.id && o.name)} />}
        </li>
      ))}</ul></section>}
      {lines.length > 0 && <section><h3>What you can hear</h3><p class="how">Written down by a computer, so some words are wrong.</p>
        <ol class="lines">{lines.map((l) => <li key={l[0]} class={said.value === l[2] ? 'now' : ''}><button onClick={() => live.space?.seekFilm(l[0])}><span>{clock(l[0] - it.a!)}</span>{l[2]}</button></li>)}</ol></section>}
      <section>
        <h3>Title</h3>
        <form onSubmit={async (e) => { e.preventDefault(); const was = it.ns === 'you' ? it.name ?? null : null; if (title.trim() && (await save({ type: 'title', item: it.id, title }))) { setTitle(''); tell('Title saved', () => void save({ type: 'title', item: it.id, title: was })) } }}>
          <label>{titleOf(cat, it, n) || 'No title yet'}<input value={title} placeholder="Call it something" onInput={(e) => setTitle(e.currentTarget.value)} /></label>
          <button disabled={!title.trim()} class="primary">Save title</button>
        </form>
      </section>
      <details>
        <summary>Where the file is</summary>
        <p class="path">{it.src}</p>
        {it.k === 's' && <p class="how">{clock(it.a!)} to {clock(it.b!)} on {tapeName(it.src) ? `the tape marked “${tapeName(it.src)}”` : 'the tape'}</p>}
        <button class="textual" onClick={async () => { if (await save({ type: 'hide', item: it.id, hidden: true })) tell('Hidden. The original file is untouched.', () => void save({ type: 'hide', item: it.id, hidden: false })) }}>Hide this from the timeline</button>
      </details>
    </aside>
  )
}

export function AboutPanel({ cat }: { cat: Catalog }) {
  const a = cat.about
  return (
    <aside class="panel" aria-label="About this archive">
      <div class="panel-head"><h2>About this archive</h2><button aria-label="Close" onClick={() => (panel.value = null)}><Icon.Close /></button></div>
      <p class="doors"><button onClick={() => { panel.value = null; openTab(cat, 'people') }}>Put names to faces</button><button onClick={() => { panel.value = null; openTab(cat, 'age') }}>Two people at the same age</button></p>
      {a?.notes.map((n) => <p key={n}>{n}</p>)}
      {!!a?.empty.length && <details><summary>{a.empty.length} folders with nothing in them</summary><p class="how">If these pictures still exist somewhere, this is what's missing.</p><ul>{a.empty.map((e) => <li key={e}>{e}</li>)}</ul></details>}
      {!!a?.notFound.length && <details><summary>In the spreadsheet, not found on tape</summary><ul>{a.notFound.map((e) => <li key={e}>{e}</li>)}</ul></details>}
      {!!a?.unreadable.length && <details><summary>Too damaged or blank to show</summary><ul>{a.unreadable.map((e) => <li key={e.what}>{e.what}: {e.why}</li>)}</ul></details>}
      <section class="by-key"><h3>Keys</h3><dl class="keys">
        <dt>← →</dt><dd>Through time</dd><dt>↑ ↓</dt><dd>Closer, farther</dd><dt>esc</dt><dd>Back out</dd><dt>/</dt><dd>Search</dd><dt>space</dt><dd>Play or pause</dd><dt>o</dt><dd>Restored or as scanned</dd><dt>m</dt><dd>Sound</dd><dt>i</dt><dd>Details</dd><dt>p</dt><dd>Play it all</dd>
      </dl></section>
    </aside>
  )
}
