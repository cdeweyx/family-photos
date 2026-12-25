// The albums themselves, as real things in the room: cloth covers that open, gilt pages, a ledge to stand on.
import { clamp, lerp, smooth } from '../core/spring.ts'
import { clothOf, rgb } from '../core/look.ts'
import { program } from './gpu.ts'
import { EYE } from './air.ts'
import { album, type Body } from './material.ts'
import type { Box } from './layout.ts'

const FLOATS = 12, W = 512, H = 704, LAYERS = 40
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 pos;   // x, y, depth, kind
layout(location=1) in vec4 uv;    // across, down, which cover, light
layout(location=2) in vec4 tint;
uniform vec2 view, eye;
uniform float reach;
out vec3 at; out float light; out vec4 c; flat out int kind;
void main() {
  float w = max(0.02, 1.0 - pos.z / reach);
  vec2 p = pos.xy + (view * 0.5 + eye) * (w - 1.0);
  at = uv.xyz; light = uv.w; c = tint; kind = int(pos.w + 0.5);
  gl_Position = vec4(p.x / view.x * 2.0 - w, w - p.y / view.y * 2.0, 0.0, w);
}`
const FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 at; in float light; in vec4 c; flat in int kind;
uniform sampler2DArray covers;
out vec4 o;
void main() {
  vec4 k = c;
  if (kind == 0) k = vec4(texture(covers, at).rgb, c.a);
  // Pages, gilt on the edge: many thin lines, with the light running along them.
  if (kind == 1) { float l = 0.5 + 0.5 * sin(at.y * at.z * 3.14159); k.rgb = mix(vec3(0.62, 0.48, 0.24), vec3(0.96, 0.87, 0.64), 0.35 + 0.65 * exp(-pow((at.x - light) * 2.6, 2.0))) * (0.86 + 0.14 * l) * c.rgb; o = vec4(k.rgb * k.a, k.a); return; }
  // A soft shadow.
  if (kind == 2) { vec2 d = at.xy * 2.0 - 1.0; k.a *= exp(-dot(d, d) * 3.2) - 0.04; k.a = max(k.a, 0.0); }
  // A page, darker toward the spine.
  if (kind == 3) k.rgb *= 1.0 - 0.2 * exp(-at.x * 9.0);
  // A plain face that fades from top to bottom.
  if (kind == 4) k.a *= 1.0 - at.y;
  if (kind == 6) { k.a *= smoothstep(0.0, 0.1, at.y); k.rgb *= mix(vec3(1.0), vec3(0.885, 0.905, 0.925), smoothstep(0.1, 0.95, at.y)); }
  k.rgb *= light;
  o = vec4(k.rgb * k.a, k.a);
}`
const BACK_VS = `#version 300 es
out vec2 p; void main() { p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`
const BACK_FS = `#version 300 es
precision highp float;
in vec2 p; uniform vec3 ground; uniform vec2 mood; out vec4 o;  // how much light, and how wide the room is
float hash(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 d = (p - vec2(0.5, 0.62)) * vec2(mood.y, 1.0);
  float glow = exp(-dot(d, d) * 2.6);
  vec3 lit = ground + vec3(0.05, 0.045, 0.04) * (glow * 1.5 - 0.5) * mood.x;
  o = vec4(lit + (hash(gl_FragCoord.xy) - 0.5) / 200.0, 1.0);
}`

const LAY_FS = `#version 300 es
precision highp float;
in vec2 p; uniform sampler2D t; out vec4 o; void main() { o = texture(t, p); }`
const NIGHT_FS = `#version 300 es
precision highp float;
uniform vec4 c; out vec4 o; void main() { o = vec4(c.rgb * c.a, c.a); }`
export interface Standing { box: Box; to: Box; u: number; x: number; w: number; top: number; h: number; rise: number; gone: number; opening: boolean; /** Less than 1 in the dark. */ lit?: number }

export class Books {
  private gl: WebGL2RenderingContext
  private prog; private back; private lay; private night
  private vao; private none; private buf; private tex
  private data = new Float32Array(FLOATS * 6 * 24 * 64)
  private n = 0
  private pen: CanvasRenderingContext2D
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.prog = program(gl, VS, FS)
    this.back = program(gl, BACK_VS, BACK_FS)
    this.lay = program(gl, BACK_VS, LAY_FS)
    this.night = program(gl, BACK_VS, NIGHT_FS)
    this.none = gl.createVertexArray()!
    this.vao = gl.createVertexArray()!
    this.buf = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16) }
    this.tex = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 6, gl.RGBA8, W, H, LAYERS)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    const any = (gl.getExtension('EXT_texture_filter_anisotropic'))
    if (any) gl.texParameterf(gl.TEXTURE_2D_ARRAY, any.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    this.pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    this.pen.canvas.width = W; this.pen.canvas.height = H
  }
  private layer = new Map<string, number>()
  private stale = false
  /** Covers made so far. */
  private made = 0
  private nameOf(b: Box, far: number) { return `${far}/${b.id}/${(b.w / (b.y + b.h - b.lid)).toFixed(2)}/${clothOf(b.id).base}` }
  /** Forget every cover, when the cloths change. */
  reset() { this.layer.clear() }
  /** The printed cover of a book, or the inside of it. Made once, and kept until there's no room. */
  private printed(b: Box, far: number): number {
    const { gl, pen } = this, h = b.y + b.h - b.lid, key = this.nameOf(b, far)
    let n = this.layer.get(key)
    if (n !== undefined) { this.layer.delete(key); this.layer.set(key, n); return n }
    n = this.layer.size
    if (n >= LAYERS) { const [old, at] = this.layer.entries().next().value!; this.layer.delete(old); n = at }
    this.layer.set(key, n)
    pen.setTransform(W / b.w, 0, 0, H / h, 0, 0)
    pen.clearRect(0, 0, b.w, h)
    const inset = far ? b.w * 0.055 : 0
    const body: Body = { w: b.w, h, id: b.id, text: b.text, far, rise: 0, turned: 0, num: b.num, pad: b.pad, cap: b.cap, hole: [b.pad + inset, b.cap, b.w - b.pad * 2 - inset, b.y - b.lid - b.cap] }
    album(pen, body, W / b.w, true)
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, n, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas)
    this.stale = true
    this.made++
    return n
  }
  private lit = 1
  private quad(p: number[], uv: number[], kind: number, layer: number, light: number, c: number[]) {
    const d = this.data, { lit } = this, dye = kind === 1 ? lit : 1
    for (const k of [0, 1, 2, 2, 1, 3]) {
      const o = this.n++ * FLOATS
      d[o] = p[k * 3]; d[o + 1] = p[k * 3 + 1]; d[o + 2] = p[k * 3 + 2]; d[o + 3] = kind
      d[o + 4] = uv[k * 2]; d[o + 5] = uv[k * 2 + 1]; d[o + 6] = layer; d[o + 7] = kind === 1 ? light : light * lit
      d[o + 8] = c[0] * dye; d[o + 9] = c[1] * dye; d[o + 10] = c[2] * dye; d[o + 11] = c[3]
    }
  }
  private smoothed: { w: number; h: number; many: WebGLFramebuffer; one: WebGLFramebuffer; rb: WebGLRenderbuffer; tex: WebGLTexture } | null = null
  /** The wall and the books are drawn on their own first, with smooth edges, then laid down under the pictures. */
  begin() {
    const { gl } = this, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
    if (!this.smoothed || this.smoothed.w !== w || this.smoothed.h !== h) {
      const s = this.smoothed ?? { w, h, many: gl.createFramebuffer()!, one: gl.createFramebuffer()!, rb: gl.createRenderbuffer()!, tex: gl.createTexture()! }
      s.w = w; s.h = h
      gl.bindRenderbuffer(gl.RENDERBUFFER, s.rb)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gl.RGBA8, w, h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.many)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, s.rb)
      gl.activeTexture(gl.TEXTURE5)
      gl.bindTexture(gl.TEXTURE_2D, s.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.one)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.tex, 0)
      this.smoothed = s
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smoothed.many)
  }
  end() {
    const { gl } = this, s = this.smoothed!
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.many)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.one)
    gl.blitFramebuffer(0, 0, s.w, s.h, 0, 0, s.w, s.h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0])
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, s.tex)
    gl.useProgram(this.lay.p)
    gl.uniform1i(this.lay.u('t'), 5)
    gl.bindVertexArray(this.none)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  /** The wall, with a little light on it. */
  wall(ground: [number, number, number], how: number, wide: number) {
    const { gl, back } = this
    gl.useProgram(back.p)
    gl.bindVertexArray(this.none)
    gl.uniform3f(back.u('ground'), ...ground)
    gl.uniform2f(back.u('mood'), how, wide)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  /** The lights going down over everything drawn so far. */
  dim(c: [number, number, number], a: number) {
    if (a < 0.004) return
    const { gl, night } = this
    gl.useProgram(night.p)
    gl.uniform4f(night.u('c'), ...c, a)
    gl.bindVertexArray(this.none)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  /** Has a cover and the inside of it printed before they're needed. One at a time: true when it had something to do. */
  ready(b: Box, to: Box) {
    for (const [box, far] of [[b, 1], [to, 0]] as const) if (!this.layer.has(this.nameOf(box, far))) { this.printed(box, far); return true }
    return false
  }
  draw(list: Standing[], view: [number, number], eye: [number, number], floor: number, air: number) {
    this.n = 0
    this.lit = 1
    const U = [0, 0, 1, 0, 0, 1, 1, 1], ledge = clamp(1 - Math.max(...list.map((s) => s.u), 0) * 2.4, 0, 1) * (1 - air)
    if (ledge > 0.01) {
      const y = floor, x0 = -400, x1 = view[0] + 400, w = [0.968, 0.98, 0.988]
      // One polished surface that comes all the way to you. It starts softly out of the wall and is brightest where the books stand.
      this.quad([x0, y, -90, x1, y, -90, x0, y, 1100, x1, y, 1100], U, 6, 0, 1, [...w, ledge])
    }
    const order = [...list.keys()].sort((a, b) => Number(list[a].opening) - Number(list[b].opening) || Math.abs(list[b].x + list[b].w / 2 - view[0] / 2) - Math.abs(list[a].x + list[a].w / 2 - view[0] / 2))
    const from = this.made
    for (const k of order) {
      const s = list[k]
      if (s.x > view[0] + 300 || s.x + s.w < -300 || s.gone > 0.99) continue
      // New covers are made one a frame while the books are still coming up, so nothing waits for them.
      if (s.gone > 0.25 && this.made > from && !this.layer.has(this.nameOf(s.box, 1))) continue
      this.one(s, U)
    }
    const { gl, prog } = this
    if (!this.n) return
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * FLOATS)
    gl.useProgram(prog.p)
    gl.uniform2f(prog.u('view'), ...view)
    gl.uniform2f(prog.u('eye'), ...eye)
    gl.uniform1f(prog.u('reach'), EYE)
    gl.uniform1i(prog.u('covers'), 4)
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
    if (this.stale) { gl.generateMipmap(gl.TEXTURE_2D_ARRAY); this.stale = false }
    gl.drawArrays(gl.TRIANGLES, 0, this.n)
  }
  private one(s: Standing, U: number[]) {
    this.lit = s.lit ?? 1
    const { u, w, h, rise } = s, turn = s.opening ? smooth(0.03, 0.95, u) : 0, a = 1 - s.gone
    const t = (s.box.thick ?? 14) * (1 - smooth(0.4, 1, u)), z = lift(rise) * (1 - u), y0 = s.top - RAISE * rise, y1 = y0 + h
    const yaw = tilt(rise) * (1 - turn), cs = Math.cos(yaw), sn = Math.sin(yaw), cx = s.x + w / 2 + (w / 2) * turn * 2
    const P = (x: number, y: number, d: number): [number, number, number] => [cx + x * cs + d * sn, y, z + d * cs - x * sn]
    const cloth = rgb(clothOf(s.box.id).base), l = -w / 2, r = w / 2, f = t / 2, b = -t / 2, over = Math.max(1.2, w * 0.018), wh = [1, 1, 1, a]
    // Where it stands, and what it throws on the ledge and the wall.
    if (u < 0.6) this.quad([...P(l - w * 0.22, y1 - w * 0.2 + (RAISE - 1) * rise, b - 6), ...P(r + w * 0.3, y1 - w * 0.2 + (RAISE - 1) * rise, b - 6), ...P(l - w * 0.22, y1 + w * 0.17 + (RAISE - 1) * rise, f), ...P(r + w * 0.3, y1 + w * 0.17 + (RAISE - 1) * rise, f)], U, 2, 0, 1, [0.05, 0.1, 0.17, 0.5 * a * (1 - u / 0.6) * (1 - 0.35 * rise)])
    // Right where it touches, a thin dark line.
    if (u < 0.6) this.quad([...P(l - w * 0.05, y1 - 3, f + 1), ...P(r + w * 0.07, y1 - 3, f + 1), ...P(l - w * 0.05, y1 + 4.5, f + 1), ...P(r + w * 0.07, y1 + 4.5, f + 1)], U, 2, 0, 1, [0.03, 0.06, 0.11, 0.62 * a * (1 - u / 0.6) * (1 - rise)])
    this.quad([...P(l - w * 0.1, y0 - h * 0.03, b - 8), ...P(r + w * 0.3, y0 - h * 0.03, b - 8), ...P(l - w * 0.1, y1 + h * 0.1, b - 8), ...P(r + w * 0.3, y1 + h * 0.1, b - 8)], U, 2, 0, 1, [0.05, 0.1, 0.17, 0.34 * a * (1 - 0.7 * u)])
    const dark = cloth.map((v) => v * 0.62)
    // The back board, then the pages, then whichever side faces us.
    this.quad([...P(l, y0, b), ...P(r, y0, b), ...P(l, y1, b), ...P(r, y1, b)], U, 5, 0, 1, [...dark, a * (1 - smooth(0.55, 0.95, turn))])
    if (t > 0.5) {
      const lines = Math.max(6, t * 0.9), sheen = 0.3 + rise * 0.5
      this.quad([...P(l + over, y0 + over, b), ...P(r - over, y0 + over, b), ...P(l + over, y0 + over, f), ...P(r - over, y0 + over, f)], U, 1, lines, sheen, [1, 1, 1, a * (1 - turn)])
      this.quad([...P(r - over, y0 + over, f), ...P(r - over, y0 + over, b), ...P(r - over, y1 - over, f), ...P(r - over, y1 - over, b)], [0, 0, 0, 1, 1, 0, 1, 1], 1, lines, sheen, [1, 1, 1, a * (1 - turn)])
      this.quad([...P(l, y0, b), ...P(l, y0, f), ...P(l, y1, b), ...P(l, y1, f)], U, 5, 0, 1, [...cloth.map((v) => v * 0.8), a * (1 - turn)])
    }
    if (turn > 0.001) {
      // The first page, and a few that lift with the cover and lie down again.
      const show = a * (1 - smooth(0.6, 0.97, u)) 
      this.quad([...P(l, y0 + over, f - 0.5), ...P(r - over, y0 + over, f - 0.5), ...P(l, y1 - over, f - 0.5), ...P(r - over, y1 - over, f - 0.5)], U, 3, 0, 1, [0.985, 0.988, 0.99, show])
      for (let j = 0; j < 5; j++) {
        const q = Math.sin(Math.PI * clamp(turn * 1.25 - j * 0.07, 0, 1)) * (2.1 - j * 0.34), len = w - over * 2
        if (q < 0.02) continue
        const X = l + Math.cos(q) * len, D = f + Math.sin(q) * len
        this.quad([...P(l, y0 + over, f), ...P(X, y0 + over, D), ...P(l, y1 - over, f), ...P(X, y1 - over, D)], U, 3, 0, 0.99 - 0.13 * Math.sin(q), [0.985, 0.985, 0.98, show * 0.96])
      }
    }
    // The cover, on its hinge.
    const q = turn * Math.PI, X = l + Math.cos(q) * w, D = f + Math.sin(q) * w, back = q > Math.PI / 2
    const light = (1 - 0.3 * Math.sin(q)) * (1 + 0.06 * rise)
    this.quad([...P(l, y0, f), ...P(X, y0, D), ...P(l, y1, f), ...P(X, y1, D)], back ? [1, 0, 0, 0, 1, 1, 0, 1] : U, 0, back ? this.printed(s.to, 0) : this.printed(s.box, 1), light, wh)
    // A ribbon to keep your place.
    const rb = rgb(clothOf(s.box.id).ribbon), rx = lerp(r - w * 0.26, l - w * 0.5, turn), rw = clamp(w * 0.07, 4, 11), rl = clamp(w * 0.14, 9, 20) + 4 * rise
    this.quad([...P(rx, y1 - 0.5, f + 0.5), ...P(rx + rw, y1 - 0.5, f + 0.5), ...P(rx, y1 + rl, f + 2 + 6 * (1 - u)), ...P(rx + rw, y1 + rl - rw * 0.7, f + 2 + 6 * (1 - u))], U, 5, 0, 1, [...rb, a])
  }
}
/** A book that's pointed at comes forward and turns a little, so you see how thick it is. */
export const lift = (rise: number) => 70 * rise
export const RAISE = 24
export const tilt = (rise: number) => 0.2 + 0.16 * rise
