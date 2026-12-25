// Where each cover is on the screen, for pointing at. The covers themselves are drawn in the room (books.ts).
import { smooth } from '../core/spring.ts'
import type { Frame, Space } from './space.ts'

export interface Face { x: number; y: number; w: number; h: number; top: number }

export class Shelf {
  hits: Face[] = []
  /** Which book is at a point, or -1. */
  at(x: number, y: number) { return this.hits.findIndex((h) => h.w > 0 && x >= h.x - 3 && x <= h.x + h.w + 3 && y >= h.top - 4 && y <= h.y + h.h + 30) }
  place(f: Frame, space: Space) {
    const v = f.line
    this.hits = []
    // Once one picture is open its cover is out of the way.
    if (v.on * (1 - smooth(3.05, 3.7, f.z)) < 0.01 || (f.z < 0.9 && space.air.x > 0.8)) return
    for (const { a, b, rise } of v.boxes) this.hits.push({ x: v.x(a.x, b.x), w: v.size(a.w, b.w), top: v.y(a.lid, b.lid) - 8 * rise, y: v.y(a.y, b.y) - 8 * rise, h: v.size(a.h, b.h) })
  }
}
