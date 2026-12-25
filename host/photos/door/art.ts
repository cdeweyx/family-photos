// Draws the cloth album around the password, with the same hand that draws the ones on the shelf. The page works without it, on plain navy.
import { album } from '../../../web/src/river/material.ts'

const cover = document.querySelector('main')!, hole = document.querySelector('form')!
const el = cover.insertBefore(document.createElement('canvas'), cover.firstChild), c = el.getContext('2d')!, ROOM = 60
el.setAttribute('aria-hidden', 'true')
function draw() {
  const dpr = Math.min(3, window.devicePixelRatio || 1), w = cover.offsetWidth, h = cover.offsetHeight
  el.width = (w + ROOM * 2) * dpr; el.height = (h + ROOM * 2) * dpr
  c.setTransform(dpr, 0, 0, dpr, ROOM * dpr, ROOM * dpr)
  // Navy is the third cloth, "2" on the shelf. The title is real text in the page, so none is stamped here.
  album(c, { w, h, id: '2', text: '', hole: [hole.offsetLeft, hole.offsetTop, hole.offsetWidth, hole.offsetHeight], far: 1, rise: 0, turned: 0, num: 20, pad: 20, cap: 0 }, dpr)
  document.documentElement.classList.add('drawn')
}
new ResizeObserver(draw).observe(cover)
