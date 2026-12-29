// Draws every tile in one go. Each tile picks the sharpest picture that has arrived, and fades it in over the last.
import type { Catalog, Item } from '../core/types.ts'
import { type Held, letGo, Textures } from '../core/textures.ts'
import type { Pixels } from '../core/decode.worker.ts'
import { EYE, ILLUSTRATED } from './air.ts'

const FLOATS = 32
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 rect;    // center x, center y, w, h in css px
layout(location=1) in vec4 pic;     // aspect, focus x, focus y, alpha
layout(location=2) in vec4 tex;     // mid slot, mid mix, large slot, large mix
layout(location=3) in vec4 film;    // flip layer, frame, mix, item number
layout(location=4) in vec4 look;    // corner radius, light, play mark (below 0: too damaged to look at), squash (1 keeps the crop, 0 stretches)
layout(location=5) in vec4 more;    // how much of each edge to leave out: left, top, right, bottom
layout(location=6) in vec4 pose;    // depth toward the eye, and three tilts
layout(location=7) in vec4 air;     // haze, blur, white border in px, shadow
uniform vec2 view;
uniform vec2 eye;                   // how far the eye has moved from the middle
uniform float reach;                // how far the eye is from the page
uniform float grow;
out vec2 q;
flat out vec4 vPic, vTex, vFilm, vLook, vMore, vAir;
flat out vec2 size;
flat out float vScale;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float pad = grow > 0.0 ? grow : 1.0 + air.z + (air.w > 0.0 ? 5.0 + air.w * 26.0 : 0.0) + air.y * 8.0;
  vec2 half_ = rect.zw * 0.5 + pad;
  q = (c * 2.0 - 1.0) * half_;
  size = rect.zw;
  vPic = pic; vTex = tex; vFilm = film; vLook = look; vMore = more; vAir = air;
  vec3 l = vec3(q, 0.0);
  float s = sin(pose.w), k = cos(pose.w);
  l.xy = vec2(l.x * k - l.y * s, l.x * s + l.y * k);
  s = sin(pose.y); k = cos(pose.y);
  l.yz = vec2(l.y * k - l.z * s, l.y * s + l.z * k);
  s = sin(pose.z); k = cos(pose.z);
  l.xz = vec2(l.x * k + l.z * s, -l.x * s + l.z * k);
  vec2 at = view * 0.5 + eye;
  float w = max(0.02, 1.0 - (pose.x + l.z) / reach);
  vScale = 1.0 / max(0.02, 1.0 - pose.x / reach);
  // Straight ahead at depth 0 this is the page itself, pixel for pixel.
  vec2 p = rect.xy + l.xy + (at * (w - 1.0));
  gl_Position = vec4((p.x / view.x * 2.0 - w), (w - p.y / view.y * 2.0), 0.0, w);
}`

/** What a print looks like before its picture comes up: paper with a wash of its color. A picture's average is muddy, so the wash keeps its hue and leaves the mud. */
export const BLANK = '#define BLANK(c) clamp(vec3(0.90, 0.905, 0.905) + ((c) - dot(c, vec3(0.3, 0.59, 0.11))) * 0.8 + (dot(c, vec3(0.3, 0.59, 0.11)) - 0.5) * 0.16, 0.0, 1.0)\n'
const FS = `#version 300 es
${BLANK}precision highp float;
precision highp sampler2DArray;
in vec2 q;
flat in vec4 vPic, vTex, vFilm, vLook, vMore, vAir;
flat in vec2 size;
flat in float vScale;
uniform vec3 ground;
uniform sampler2DArray micro, mid, large, flip;
uniform sampler2D tint;
uniform vec4 microGrid;   // cells across a page, cells a page, cell uv, inset uv
uniform vec4 midGrid;     // cells across, down, inset x, inset y
uniform float dpr;
out vec4 o;

float box(vec2 p, vec2 b, float r) {
  vec2 d = abs(p) - b + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
void main() {
  vec2 gx = dFdx(q), gy = dFdy(q);
  float r = min(vLook.x, min(size.x, size.y) * 0.5);
  float sharp = dpr * vScale / (1.0 + vAir.y * 9.0 * dpr * vScale);
  float d = box(q, size * 0.5 + vAir.z, r);
  float cover = clamp(0.5 - d * sharp, 0.0, 1.0);
  // One light, high on the left. What it throws falls down and to the right, farther and softer the higher the print is.
  float blur = 2.0 + 13.0 * vAir.w, s = max(box(q - vec2(0.8, 1.7) * (0.8 + 4.4 * vAir.w), size * 0.5 + vAir.z, r + 1.0) + blur * 0.35, 0.0) / blur;
  float soft = vAir.w > 0.0 ? (0.16 + 0.14 * vAir.w) * exp(-s * s * 2.2) * (1.0 - cover) : 0.0;
  if (cover <= 0.0 && soft <= 0.004) discard;
  // Most of what's on the screen is a shadow or lies under something, so nothing's looked up that won't be seen.
  if (cover <= 0.0) { float only = soft * vPic.w * (1.0 - vAir.x); o = vec4(vec3(0.04, 0.08, 0.14) * only, only); return; }
  vec2 st = clamp(q / size + 0.5, 0.0, 1.0);
  // Crop to fill, around the part people look at.
  vec2 span = 1.0 - vMore.xy - vMore.zw;
  float ra = size.x / size.y, ia = vPic.x * span.x / span.y;
  vec2 vis = ra > ia ? vec2(1.0, ia / ra) : vec2(ra / ia, 1.0);
  vec2 at = clamp((vPic.yz - vMore.xy) / span - vis * 0.5, vec2(0.0), 1.0 - vis);
  vec2 uv = mix(vMore.xy, 1.0 - vMore.zw, mix(st, at + st * vis, vLook.w));

  vec2 per_ = mix(vec2(1.0), vis, vLook.w) * span / size;
  vec2 dx = gx * per_ * exp2(vAir.y * 4.5), dy = gy * per_ * exp2(vAir.y * 4.5);
  bool large_ = vTex.z >= 0.0 && vTex.w >= 1.0, mid_ = vTex.x >= 0.0 && vTex.y >= 1.0;
  vec3 c = vec3(0.0);
  if (!large_) {
    if (!mid_) {
      float n = vFilm.w, page = floor(n / microGrid.y), k = n - page * microGrid.y;
      vec2 cell = vec2(mod(k, microGrid.x), floor(k / microGrid.x));
      // A blank print in the picture's own color, and the picture comes up on it.
      vec4 blank = texelFetch(tint, ivec2(int(n) & 63, int(n) >> 6), 0);
      c = BLANK(blank.rgb);
      if (blank.a > 0.0) c = mix(c, textureGrad(micro, vec3((cell + mix(vec2(microGrid.w), vec2(1.0 - microGrid.w), uv)) * microGrid.z, page), dx * microGrid.z, dy * microGrid.z).rgb, blank.a);
    }
    if (vTex.x >= 0.0) {
      float per = midGrid.x * midGrid.y, layer = floor(vTex.x / per), s = vTex.x - layer * per;
      vec2 mc = vec2(mod(s, midGrid.x), floor(s / midGrid.x));
      vec3 m = textureGrad(mid, vec3((mc + mix(midGrid.zw, 1.0 - midGrid.zw, uv)) / midGrid.xy, layer), dx / midGrid.xy, dy / midGrid.xy).rgb;
      c = mid_ ? m : mix(c, m, vTex.y);
    }
  }
  if (vTex.z >= 0.0) { vec3 l = textureGrad(large, vec3(uv, vTex.z), dx, dy).rgb; c = large_ ? l : mix(c, l, vTex.w); }
  if (vFilm.z > 0.0) {
    float f = floor(vFilm.y);
    vec2 fc = vec2(mod(f, 6.0), floor(f / 6.0));
    vec2 fu = mix(vec2(0.006, 0.008), vec2(0.994, 0.992), uv);
    c = mix(c, textureGrad(flip, vec3((fc + fu) / vec2(6.0, 4.0), vFilm.x), dx / vec2(6.0, 4.0), dy / vec2(6.0, 4.0)).rgb, vFilm.z);
  }
  if (vLook.z < 0.0) c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))), 1.0) * 0.2 + 0.05;
  c *= vLook.y;
  if (vLook.z > 0.0) {
    // A play mark in the corner.
    float badge = ${ILLUSTRATED ? '1.0' : '0.0'} * (1.0 - smoothstep(100.0, 160.0, min(size.x, size.y)));
    float big = clamp(min(size.x, size.y) / 170.0, 0.5 + badge * 0.2, 1.0);
    vec2 m = (q - vec2(-size.x, size.y) * 0.5) / big - vec2(16.0, -15.0);
    float tri = max(-m.x - 3.4, abs(m.y) * 0.866 + m.x * 0.5 - 3.4) - 0.8;
    c = mix(c, vec3(0.0), mix(0.30, 0.46, big) * vLook.z * exp(-dot(m, m) / 150.0));
    c = mix(c, vec3(0.04, 0.09, 0.18), badge * vLook.z * 0.62 * clamp(0.5 + (11.0 - length(m)) * dpr * big * vScale, 0.0, 1.0));
    c = mix(c, vec3(0.97, 0.96, 0.94), clamp(0.5 - tri * dpr * big * vScale, 0.0, 1.0) * vLook.z);
  }
  if (vAir.z > 0.0) c = mix(c, vec3(0.985, 0.988, 0.99) * mix(1.0, vLook.y, 0.6), clamp(0.5 + box(q, size * 0.5, 0.0) * sharp, 0.0, 1.0));
  c = mix(c, ground, vAir.x);
  float a = cover * vPic.w;
  o = vec4(c * a + vec3(0.04, 0.08, 0.14) * soft * vPic.w * (1.0 - vAir.x), a + soft * vPic.w * (1.0 - vAir.x));
}`

/** The white border a picture was printed with, and the shadow it throws. */
const MAT_FS = `#version 300 es
precision highp float;
in vec2 q;
flat in vec4 vPic, vLook, vMore;
flat in vec2 size;
uniform float dpr;
out vec4 o;
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
float on(float d) { return clamp(0.5 - d * dpr, 0.0, 1.0); }
void main() {
  float g = vLook.w, r = 0.004 * g;
  vec2 h = size * 0.5;
  float d = box(q, h, r);
  // It lies on the table, so it throws a small soft shadow, down and a little to the right.
  // On top of another print it's a hair off the paper, so its shadow is a hair wide.
  // An open one comes off the wall toward you, so what it throws is far and soft.
  float near = vMore.z, far = vMore.y > 0.5 ? 2.2 : mix(clamp(g * 0.034, 3.0, 15.0), min(46.0, 10.0 + g * 0.045), near);
  float s = box(q - vec2(far * 0.25, far * 0.6), h, r);
  float shade = mix(0.17, 0.20, near) * exp(-pow(max(s + far * 0.4, 0.0) / far, 2.0)) + (vMore.y > 0.5 ? 0.10 : 0.07) * on(d - 0.5);
  // And a tighter one right under its edge, so it still has weight.
  if (near > 0.0) { float t = box(q - vec2(2.0, 6.0), h, r); shade += near * 0.10 * exp(-pow(max(t + 3.0, 0.0) / 11.0, 2.0)); }
  vec2 w = q - vPic.xy, wh = vPic.zw * 0.5;
  // The picture is cut square.
  float hole = box(w, wh, 0.0), solid = on(d);
  vec3 c = vec3(0.988, 0.992, 0.994);
  c = mix(c, vec3(0.03), on(hole));
  c *= mix(1.0, vLook.y, 0.55);
  float a = max(solid, shade * (1.0 - solid));
  // Shadows here are the wall in less light, so they're blue, never gray.
  vec3 col = c * solid + vec3(0.07, 0.13, 0.22) * (a - solid);
  o = vec4(col, a) * vLook.z;
}`

export function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
  const at = new Map<string, WebGLUniformLocation | null>()
  const u = (name: string) => { let l = at.get(name); if (l === undefined) at.set(name, (l = gl.getUniformLocation(p, name))); return l }
  return { p, u }
}

/** One picture drawn alone, for the open photo at full size, its original, or a playing video. */
export interface Solo { tex: WebGLTexture; w: number; h: number }

const SOLO_FS = `#version 300 es
precision highp float;
in vec2 q;
flat in vec4 vPic, vTex, vFilm, vLook, vMore;
flat in vec2 size;
uniform sampler2D now, before;
uniform vec3 mixes;  // now's mix, how much of the scan as it was, lines in the frame when it needs combing out
uniform float dpr;
out vec4 o;
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
vec3 row(float x, float n) { return textureLod(now, vec2(x, (n + 0.5) / mixes.z), 0.0).rgb; }
// Old tape draws odd and even lines at different moments, so movement looks like a comb. Where a line disagrees with both neighbors, use the neighbors.
vec3 calm(vec3 up, vec3 c, vec3 down, float n) {
  if (mod(n, 2.0) < 0.5) return c;
  vec3 a = c - up, b = c - down;
  float comb = dot(a, b) - 0.35 * dot(up - down, up - down);
  return mix(c, (up + down) * 0.5, smoothstep(0.0015, 0.008, comb));
}
vec3 film(vec2 uv) {
  if (mixes.z < 1.0) return texture(now, uv).rgb;
  float y = uv.y * mixes.z - 0.5, n = floor(y);
  vec3 a = row(uv.x, n - 1.0), b = row(uv.x, n), c = row(uv.x, n + 1.0), d = row(uv.x, n + 2.0);
  return mix(calm(a, b, c, n), calm(b, c, d, n + 1.0), y - n);
}
void main() {
  float r = min(vLook.x, min(size.x, size.y) * 0.5);
  float cover = clamp(0.5 - box(q, size * 0.5, r) * dpr, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec2 uv = mix(vMore.xy, 1.0 - vMore.zw, clamp(q / size + 0.5, 0.0, 1.0));
  vec4 c = vec4(film(uv), 1.0) * mixes.x;
  if (mixes.y > 0.0) c = mix(c, vec4(texture(before, uv).rgb, 1.0), mixes.y);
  c.rgb *= vLook.y;
  o = c * cover * vPic.w;
}`

/** Where each picture is on the sheets, when they aren't in the same order. */
export function cellsOf(items: { id: string }[], made: { id: string }[]): Float32Array | null {
  if (items === made || items.every((it, i) => it.id === made[i]?.id)) return null
  const at = new Map(made.map((it, i) => [it.id, i]))
  return Float32Array.from(items, (it, i) => at.get(it.id) ?? i)
}

export class Gpu {
  readonly gl: WebGL2RenderingContext
  readonly tex: Textures
  private canvas: HTMLCanvasElement
  cat: Catalog
  private tile
  private matte
  private solo
  private vao: WebGLVertexArrayObject
  private buf: WebGLBuffer
  /** Where the eye is, off the middle of the room. */
  eye: [number, number] = [0, 0]
  ground: [number, number, number] = [1, 1, 1]
  data: Float32Array
  count = 0
  cssW = 0
  cssH = 0
  dpr = 1
  constructor(canvas: HTMLCanvasElement, cat: Catalog, held: Held, made: Item[] = cat.items) {
    this.canvas = canvas
    this.cat = cat
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', desynchronized: false })
    if (!gl) throw new Error("This browser can't draw the timeline (it needs WebGL 2).")
    this.gl = gl
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    this.tex = new Textures(gl, cat, held, made)
    // A saved change may already have moved some, and the sheets were made before it.
    this.cell = cellsOf(cat.items, made)
    this.tile = program(gl, VS, FS)
    this.solo = program(gl, VS, SOLO_FS)
    this.matte = program(gl, VS, MAT_FS)
    this.data = new Float32Array(FLOATS * (cat.items.length * 4 + 256))
    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    this.buf = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 8; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    const m = cat.micro
    const across = m.page / m.cell
    for (const p of [this.tile]) {
      gl.useProgram(p.p)
      gl.uniform4f(p.u('microGrid'), across, across * across, 1 / across, 0.75 / m.cell)
      gl.uniform1i(p.u('micro'), 0)
      gl.uniform1i(p.u('tint'), 7)
    }
    gl.useProgram(this.tile.p)
    const s = this.tex.mid.spec
    gl.uniform4f(this.tile.u('midGrid'), s.grid[0], s.grid[1], 1 / s.cell[0], 1 / s.cell[1])
    gl.uniform1i(this.tile.u('mid'), 1)
    gl.uniform1i(this.tile.u('large'), 2)
    gl.uniform1i(this.tile.u('flip'), 3)
    gl.useProgram(this.solo.p)
    gl.uniform1i(this.solo.u('now'), 0)
    gl.uniform1i(this.solo.u('before'), 1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
  /** was[i] is where item i used to be. The pictures already on the card stay, only their numbers change. */
  private cell: Float32Array | null = null
  /** Where a picture's smallest copy is. */
  cellOf(n: number) { return this.cell ? this.cell[n] : n }
  reorder(cat: Catalog, was: number[]) {
    const old = this.cell
    this.cell = Float32Array.from(was, (j) => (old ? old[j] : j))
    this.cat = cat
    this.tex.reorder(cat.items, was)
  }
  resize(w: number, h: number, dpr: number) {
    this.cssW = w
    this.cssH = h
    this.dpr = dpr
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr)
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw
      this.canvas.height = ph
    }
  }
  begin(ground: [number, number, number]) {
    const { gl } = this
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    this.ground = ground
    gl.clearColor(...ground, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.count = 0
  }
  /** Adds a tile to the list and returns where its numbers start. */
  push(n: number, x: number, y: number, w: number, h: number, alpha: number): number {
    const it = this.cat.items[n]
    const o = this.count++ * FLOATS
    const d = this.data
    d[o] = x; d[o + 1] = y; d[o + 2] = w; d[o + 3] = h
    d[o + 4] = it.w / it.h; d[o + 5] = it.fx ?? 0.5; d[o + 6] = it.fy ?? 0.42; d[o + 7] = alpha
    d[o + 8] = -1; d[o + 9] = 0; d[o + 10] = -1; d[o + 11] = 0
    d[o + 12] = 0; d[o + 13] = 0; d[o + 14] = 0; d[o + 15] = this.cell ? this.cell[n] : n
    d[o + 16] = 3; d[o + 17] = 1; d[o + 18] = 0; d[o + 19] = 1
    for (let k = 20; k < 32; k++) d[o + k] = 0
    return o
  }
  private send(from: number, to: number) {
    const { gl } = this
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferSubData(gl.ARRAY_BUFFER, from * FLOATS * 4, this.data, from * FLOATS, (to - from) * FLOATS)
  }
  private point(first: number) {
    const { gl } = this
    for (let i = 0; i < 8; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, first * FLOATS * 4 + i * 16)
  }
  tiles(from = 0, to = this.count) {
    if (to <= from) return
    const { gl, tile, tex } = this
    this.send(from, to)
    this.point(from)
    gl.useProgram(tile.p)
    gl.uniform2f(tile.u('view'), this.cssW, this.cssH)
    gl.uniform2f(tile.u('eye'), this.eye[0], this.eye[1])
    gl.uniform1f(tile.u('reach'), EYE)
    gl.uniform1f(tile.u('grow'), 0)
    gl.uniform1f(tile.u('dpr'), this.dpr)
    gl.uniform3f(tile.u('ground'), ...this.ground)
    ;[tex.sheets.tex, tex.mid.tex, tex.large.tex, tex.flip.tex ?? tex.sheets.tex].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t)
    })
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from)
  }
  /** Adds a print's white paper to the list. `win` is where the picture's middle is from its own, and how large. */
  mat(x: number, y: number, w: number, h: number, win: [number, number, number, number], g: number, alpha: number, light: number, lies = false, near = 0, turn = 0) {
    const o = this.count++ * FLOATS, d = this.data
    d[o] = x; d[o + 1] = y; d[o + 2] = w; d[o + 3] = h
    d[o + 4] = win[0]; d[o + 5] = win[1]; d[o + 6] = win[2]; d[o + 7] = win[3]
    for (let k = 8; k < 16; k++) d[o + k] = 0
    d[o + 16] = 0; d[o + 17] = light; d[o + 18] = alpha; d[o + 19] = g
    d[o + 20] = 0; d[o + 21] = lies ? 1 : 0; d[o + 22] = near; d[o + 23] = 0
    for (let k = 24; k < 32; k++) d[o + k] = 0
    d[o + 27] = turn
  }
  mats(from: number, to: number) {
    if (to <= from) return
    const { gl, matte } = this
    this.send(from, to)
    this.point(from)
    gl.useProgram(matte.p)
    gl.uniform2f(matte.u('view'), this.cssW, this.cssH)
    gl.uniform2f(matte.u('eye'), this.eye[0], this.eye[1])
    gl.uniform1f(matte.u('reach'), EYE)
    gl.uniform1f(matte.u('grow'), 120)
    gl.uniform1f(matte.u('dpr'), this.dpr)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from)
  }
  one(index: number, now: Solo, nowMix: number, before: Solo | null = null, beforeMix = 0, lines = 0) {
    const { gl, solo } = this
    this.send(index, index + 1)
    this.point(index)
    gl.useProgram(solo.p)
    gl.uniform2f(solo.u('view'), this.cssW, this.cssH)
    gl.uniform2f(solo.u('eye'), this.eye[0], this.eye[1])
    gl.uniform1f(solo.u('reach'), EYE)
    gl.uniform1f(solo.u('grow'), 0)
    gl.uniform1f(solo.u('dpr'), this.dpr)
    gl.uniform3f(solo.u('mixes'), nowMix, before ? beforeMix : 0, lines)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, (before ?? now).tex)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, now.tex)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1)
  }
  /** One big picture, with mips so it stays clean while it shrinks. It goes over a strip at a time, and `done` has it once it's whole. Call what it gives back to stop halfway. */
  picture(src: Pixels, done: (s: Solo) => void): () => void {
    const { gl } = this, { width: w, height: h } = src
    const tex = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const f = { src, row: 0, solo: { tex, w, h }, done }
    this.filling.push(f)
    return () => { const at = this.filling.indexOf(f); if (at >= 0) { this.filling.splice(at, 1); gl.deleteTexture(tex); letGo(src) } }
  }
  private filling: { src: Pixels; row: number; solo: Solo; done: (s: Solo) => void }[] = []
  /** The next strips of whichever big pictures are on their way. True while there's more to come. */
  fill() {
    const { gl } = this, f = this.filling[0]
    if (!f) return false
    const { data, width, height } = f.src, n = this.tex.can.rows(width, height - f.row)
    if (n > 0) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, f.solo.tex)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, f.row, width, n, gl.RGBA, gl.UNSIGNED_BYTE, data, f.row * width * 4)
      if ((f.row += n) >= height) {
        gl.generateMipmap(gl.TEXTURE_2D)
        this.filling.shift()
        letGo(f.src)
        f.done(f.solo)
      }
    }
    return true
  }
  video(old: Solo | null, el: HTMLVideoElement): Solo {
    const { gl } = this
    const tex = old?.tex ?? gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, el)
    if (!old) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    return { tex, w: el.videoWidth, h: el.videoHeight }
  }
  drop(s: Solo | null) {
    if (s) this.gl.deleteTexture(s.tex)
  }
}
