// Puts the password page's styles, fonts and drawing into two files the Worker carries inside it, so the page never asks for anything else.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const here = import.meta.dirname, out = resolve(here, '../../built')
const made = await build({ configFile: false, root: here, logLevel: 'error', build: { write: false, target: 'es2022', lib: { entry: resolve(here, 'art.ts'), formats: ['iife'], name: 'art' } } })
const art = (Array.isArray(made) ? made : [made]).flatMap((m) => ('output' in m ? m.output : [])).find((o) => o.type === 'chunk')!.code
const font = (name: string, weight: string) => `@font-face{font-family:${name};src:url(data:font/woff2;base64,${readFileSync(resolve(here, `../../../web/src/fonts/${name.toLowerCase()}.woff2`)).toString('base64')}) format('woff2');font-weight:${weight};font-display:swap}`
mkdirSync(out, { recursive: true })
writeFileSync(resolve(out, 'art.txt'), art)
writeFileSync(resolve(out, 'css.txt'), font('Goudy', '400') + font('Hanken', '100 900') + readFileSync(resolve(here, 'door.css'), 'utf8').replace(/\/\*.*?\*\//gs, '').replace(/\n\s*/g, ''))
