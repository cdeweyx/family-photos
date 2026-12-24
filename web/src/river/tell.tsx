// The story behind a picture: say it out loud, or write it down.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Item } from '../core/types.ts'
import { STORY_MAX } from '../../../shared/edits.ts'
import { clock } from '../core/time.ts'
import { live, save, tell, telling } from './store.ts'
import { hear, hearing, hush, record, type Take } from './voice.ts'
import * as Icon from './icons.tsx'

export function Telling({ it, title }: { it: Item; title: string }) {
  const [text, setText] = useState(it.story ?? '')
  const [take, setTake] = useState<Take | null>(null)
  const [busy, setBusy] = useState(false)
  const [no, setNo] = useState('')
  const running = useRef<Take | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector<HTMLElement>('.record')?.focus() }, [])
  const draft = useRef(it.story ?? '')
  const gone = useRef(false), starting = useRef(false)
  // Walking away saves what was said or written, it never throws it out.
  useEffect(() => () => {
    gone.current = true
    if (running.current) void finish(it, running.current)
    const left = draft.current.trim()
    if (left && left !== (it.story ?? '')) void keep(left)
    hush()
  }, [])
  const keep = async (words: string) => {
    const was = it.story ?? null
    draft.current = was ?? ''
    if (await save({ type: 'story', item: it.id, story: words || null })) { tell(words ? 'Story saved' : 'Story removed', () => void save({ type: 'story', item: it.id, story: was })); return true }
    draft.current = words
    return false
  }

  const start = async () => {
    if (starting.current || running.current) return
    starting.current = true
    setNo('')
    hush()
    live.space?.video?.pause()
    try {
      const t = await record()
      // Allowed only after the card was closed: let go of the microphone.
      if (gone.current) return void t.stop()
      running.current = t
      setTake(t)
      // The microphone was unplugged or switched off: keep what there is.
      void t.over.then(() => { if (running.current === t) void stop() })
    } catch {
      setNo('The microphone isn’t on for this page. Allow it in the address bar, or write the story below.')
    } finally { starting.current = false }
  }
  const stop = async () => {
    const t = running.current
    if (!t) return
    running.current = null
    setBusy(true)
    await finish(it, t)
    setTake(null)
    setBusy(false)
  }
  const write = async (e: Event) => {
    e.preventDefault()
    if (await keep(text.trim())) telling.value = false
  }
  return (
    <div class="telling" ref={box} role="dialog" aria-label="Tell the story" onKeyDown={(e) => {
      if (e.key === 'Escape') { e.stopPropagation(); telling.value = false; document.querySelector<HTMLElement>('.stage')?.focus() }
      else if (e.key === ' ' || e.key.startsWith('Arrow')) e.stopPropagation()
    }}>
      <header><div><h2>Tell the story</h2>{title && <p>{title}</p>}</div><button aria-label="Close" onClick={() => (telling.value = false)}><Icon.Close /></button></header>
      {take ? <Meter take={take} stop={stop} /> : (
        <button class="record" disabled={busy} onClick={() => void start()}><i /><span>{busy ? 'Saving' : it.voices?.length ? 'Record another' : 'Say it out loud'}</span></button>
      )}
      {no && <p role="alert">{no}</p>}
      {!!it.voices?.length && <ul class="voices">{it.voices.map((v, k) => (
        <li key={v.file}>
          <button onClick={() => (hearing.value === it.id ? hush() : hear({ ...it, voices: [v] }))} aria-label={`Hear recording ${k + 1}`}>{hearing.value === it.id ? <Icon.Pause /> : <Icon.Play />}<span>{clock(v.secs)}</span></button>
          <small>{v.at ? new Date(v.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : ''}</small>
          <button class="textual" onClick={async () => { hush(); if (await save({ type: 'voice', item: it.id, voice: v.file, secs: v.secs, keep: false })) tell('Recording removed', () => void save({ type: 'voice', item: it.id, voice: v.file, secs: v.secs, keep: true })) }}>Remove</button>
        </li>
      ))}</ul>}
      <form onSubmit={(e) => void write(e)}>
        <label>Or write it down<textarea id="story" rows={text.length > 160 ? 7 : 2} maxLength={STORY_MAX} value={text} placeholder="What was happening, who was there" onInput={(e) => { draft.current = e.currentTarget.value; setText(e.currentTarget.value) }} /></label>
        {text.trim() !== (it.story ?? '') && <button class="primary">Save story</button>}
      </form>
    </div>
  )
}

/** Sends the sound to the library and ties it to the picture. */
async function finish(it: Item, take: Take) {
  const got = await take.stop()
  if (!got) return tell('That was too short to keep')
  try {
    const res = await fetch('/api/voice', { method: 'POST', headers: { 'Content-Type': got.sound.type }, body: got.sound })
    if (!res.ok) throw new Error(await res.text())
    const { voice } = await res.json() as { voice: string }
    if (await save({ type: 'voice', item: it.id, voice, secs: got.secs, keep: true })) tell(`Saved, ${clock(got.secs)}. Play will tell it.`, () => void save({ type: 'voice', item: it.id, voice, secs: got.secs, keep: false }))
  } catch {
    // The server is gone, so keep the recording where it can still be saved by hand.
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(got.sound), download: `story-${it.id}.${got.sound.type.endsWith('mp4') ? 'm4a' : 'webm'}` })
    a.click()
    tell('The library couldn’t be reached, so the recording went to your downloads.')
  }
}

function Meter({ take, stop }: { take: Take; stop: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [t, setT] = useState(0)
  useEffect(() => {
    let raf = 0, last = 0
    const bars: number[] = []
    const c = canvas.current!, g = c.getContext('2d')!
    const dpr = Math.min(2, devicePixelRatio)
    c.width = c.clientWidth * dpr
    c.height = c.clientHeight * dpr
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - last < 50) return
      last = now
      bars.push(take.level())
      const step = 4 * dpr, n = Math.floor(c.width / step)
      if (bars.length > n) bars.shift()
      g.clearRect(0, 0, c.width, c.height)
      g.fillStyle = '#f4f2ee'
      bars.forEach((v, i) => { const h = Math.max(2 * dpr, v * c.height); g.fillRect(c.width - (bars.length - i) * step, (c.height - h) / 2, 2 * dpr, h) })
      setT((was) => (Math.floor(was) === Math.floor(take.secs()) ? was : take.secs()))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [take])
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => { button.current?.focus() }, [])
  return <div class="taking"><button class="record on" ref={button} onClick={stop}><i /><span>Stop</span></button><canvas ref={canvas} aria-hidden="true" /><time role="timer">{clock(t)}</time></div>
}
