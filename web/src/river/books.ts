// The albums themselves, as real things in the room: cloth over board, gilt pages, a stamp pressed into the cover, a ledge to stand on.
// Shut or open, near or far, they're all drawn here, so a cover never changes into something else on the way.
import { clamp, lerp, smooth } from '../core/spring.ts'
import { clothOf, rgb } from '../core/look.ts'
import { IPHONE } from '../core/under.ts'

/** 1 where the room has to end on one color (core/under.ts). Nothing but an iPhone has it at all. */
const EVEN = IPHONE ? ' uniform float even;' : ''
import { program } from './gpu.ts'
import { EYE } from './air.ts'
import type { Box } from './layout.ts'

const FLOATS = 12
const EYEWARD = `
uniform vec2 view, eye; uniform float reach;
vec4 seen(vec3 p) { float w = max(0.02, 1.0 - p.z / reach); vec2 s = p.xy + (view * 0.5 + eye) * (w - 1.0); return vec4(s.x / view.x * 2.0 - w, w - s.y / view.y * 2.0, 0.0, w); }`
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 pos;   // x, y, depth, kind
layout(location=1) in vec4 uv;    // across, down, a number of its own, light
layout(location=2) in vec4 tint;
${EYEWARD}
out vec3 at; out float light; out vec4 c; flat out int kind;
void main() { at = uv.xyz; light = uv.w; c = tint; kind = int(pos.w + 0.5); gl_Position = seen(pos.xyz); }`
/** Everything about a book that isn't its cover. */
const FS = `#version 300 es
precision highp float;
in vec3 at; in float light; in vec4 c; flat in int kind;${EVEN}
out vec4 o;
void main() {
  vec4 k = c;
  // Page edges, gilt: many thin leaves pressed between the boards, darker where they go in under them.
  if (kind == 1) {
    float n = at.y * at.z, fine = 1.0 - smoothstep(0.25, 0.6, fwidth(n)), leaf = mix(0.5, abs(fract(n) - 0.5) * 2.0, fine);
    float sheen = exp(-pow((at.x - light) * 2.4, 2.0));
    k.rgb = mix(vec3(0.60, 0.46, 0.24), vec3(0.98, 0.90, 0.69), 0.22 + 0.62 * sheen + 0.16 * leaf) * (0.76 + 0.24 * smoothstep(0.0, 0.16, at.y) * smoothstep(1.0, 0.84, at.y));
    o = vec4(k.rgb * k.a, k.a); return;
  }
  // A soft shadow.
  if (kind == 2) { vec2 d = at.xy * 2.0 - 1.0; k.a = max(k.a * (exp(-dot(d, d) * 3.2) - 0.04), 0.0); }
  // A page, darker down in the fold.
  if (kind == 3) k.rgb *= 1.0 - 0.26 * exp(-at.x * 8.0);
  // Cloth round the spine: it turns away from the light.
  if (kind == 4) k.rgb *= 0.50 + 0.42 * smoothstep(-0.1, 1.0, at.x) + 0.16 * exp(-pow((at.x - 0.72) * 4.5, 2.0));
  // The ledge. Its front edge is in sight behind an iPhone's bar, so there it runs out into the wall and leaves no line.
  if (kind == 6) { k.a *= smoothstep(0.0, 0.1, at.y)${IPHONE ? ' * (1.0 - even * smoothstep(0.35, 0.95, at.y))' : ''}; k.rgb *= mix(vec3(1.0), ${IPHONE ? 'mix(vec3(0.885, 0.905, 0.925), vec3(0.944, 0.952, 0.960), even), mix(smoothstep(0.1, 0.95, at.y), smoothstep(0.02, 0.4, at.y), even)' : 'vec3(0.885, 0.905, 0.925), smoothstep(0.1, 0.95, at.y)'}); }
  // Satin ribbon, with its end cut on the slant.
  if (kind == 7) {
    float end = at.y, cut = 1.0 - 0.55 * at.x, w = max(fwidth(end), 1e-4);
    k.a *= clamp((cut - end) / w + 0.5, 0.0, 1.0);
    float ex = max(fwidth(at.x), 1e-4); k.a *= clamp(min(at.x, 1.0 - at.x) / ex + 0.5, 0.0, 1.0);
    k.rgb *= 0.80 + 0.34 * exp(-pow((at.x - 0.36) * 2.6, 2.0)) - 0.16 * smoothstep(0.75, 1.0, at.x);
  }
  k.rgb *= light;
  o = vec4(k.rgb * k.a, k.a);
}`

/** A cover: cloth glued over board. All of it is worked out here, so it's as sharp close up as it is far away. */
const COVER_VS = `#version 300 es
precision highp float;
uniform vec3 corner[4]; uniform vec2 size; uniform float pad;
${EYEWARD}
out vec2 q;
void main() {
  vec2 k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  q = k * size + (k * 2.0 - 1.0) * pad;
  vec2 u = q / size;
  gl_Position = seen(mix(mix(corner[0], corner[1], u.x), mix(corner[2], corner[3], u.x), u.y));
}`
const COVER_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 q; out vec4 o;
uniform vec2 size;
uniform float pad;
uniform vec4 hole;     // the window: left, top, right, bottom
uniform vec4 word;     // where the stamp is: left, top, width, height
uniform vec4 how;      // which stamp, window (1) or none (0), how metal the stamp is, thread width
uniform vec4 lit;      // light on the whole face, where the sheen is, how far the shadow falls, alpha
uniform vec3 fold;     // where the hinge is, how wide, and how round the corners are
uniform vec3 base, foil;
uniform float part;
uniform sampler2DArray stamps;
const vec2 SUN = vec2(-0.39, -0.92);
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
vec2 side(vec2 p, vec2 b) { vec2 a = abs(p) - b; return a.x > a.y ? vec2(sign(p.x), 0.0) : vec2(0.0, sign(p.y)); }
void main() {
  vec2 mid = size * 0.5, p = q - mid;
  vec2 fw = vec2(length(vec2(dFdx(q.x), dFdy(q.x))), length(vec2(dFdx(q.y), dFdy(q.y))));
  float px = max(fw.x, fw.y), d = box(p, mid, fold.z), on = clamp(0.5 - d / px, 0.0, 1.0);
  float shade = 0.0;
  if (lit.z > 0.0) {
    float s = box(p - vec2(3.0, 8.0), mid, 6.0), t = box(p - vec2(0.8, 1.8), mid, 2.0);
    shade = lit.z * (0.26 * exp(-pow(max(s + 7.0, 0.0) / 17.0, 2.0)) + 0.22 * exp(-pow(max(t + 0.8, 0.0) / 2.6, 2.0))) * (1.0 - on);
  }
  if (on <= 0.0) { o = vec4(vec3(0.05, 0.10, 0.17) * shade, shade) * lit.w; return; }

  // The weave. Every thread goes over one and under the next, no two are quite as thick, and it melts into plain color when it's too small to see.
  vec2 th = q / how.w, id = floor(th), f = fract(th) - 0.5;
  float fine = 1.0 - smoothstep(0.30, 0.62, px / how.w), over = mod(id.x + id.y, 2.0);
  float weft = noise(vec2(th.x / 17.0, id.y * 7.13)), warp = noise(vec2(id.x * 5.37, th.y / 17.0));
  vec2 dome = over > 0.5 ? f * vec2(1.0, 0.42) : f * vec2(0.42, 1.0);
  float thread = dot(dome, SUN) * 0.23 - dot(f, f) * 0.15 + 0.025 + ((over > 0.5 ? warp : weft) - 0.5) * 0.17;
  // Too far off to count threads, what's left is the grain: long ones running up the board, short ones across.
  float runs = ((noise(vec2(q.x / 0.72 + 40.0, q.y / 21.0)) - 0.5) * 1.3 + (noise(vec2(q.x / 4.0, q.y / 0.72)) - 0.5) * 0.8) * (1.0 - smoothstep(0.5, 1.2, px));
  float cloud = noise(q / 31.0) + 0.5 * noise(q / 11.0 + 9.0) - 0.75;
  vec3 c = base * (1.0 + thread * fine + runs * 0.085 * (1.0 - fine * 0.65) + cloud * 0.03);
  // Cloth is matte: broad light from high on the left, and a faint sheen that slides when the book tilts.
  vec2 u = q / size;
  c *= 1.045 - 0.17 * (u.x * 0.45 + u.y * 0.75);
  c += (0.012 + 0.075 * base) * exp(-pow((u.x * 0.9 + u.y * 0.35 - lit.y) * 2.3, 2.0));
  // The hinge: a groove pressed beside the spine, dark on the side away from the light.
  float e = (q.x - fold.x) / fold.y, g = exp(-e * e);
  c *= (1.0 - 0.20 * g) * (1.0 + 0.44 * e * g);
  // The board's edge, where the cloth goes round it.
  float turn = clamp(size.x * 0.011, 0.7, 2.0), lip = smoothstep(-turn, 0.0, d); vec2 n = side(p, mid);
  c *= 1.0 + lip * (dot(n, SUN) * 0.17 - 0.05);
  if (how.y > 0.0) {
    // A window pressed into the board. The cloth goes down into it all the way round.
    vec2 hc = (hole.xy + hole.zw) * 0.5, hs = (hole.zw - hole.xy) * 0.5, hp = q - hc, hn = -side(hp, hs);
    float w = box(hp, hs + max(2.0, size.x * 0.034), 1.2), ring = exp(-pow((w - 0.3) / max(0.7, px * 0.7), 2.0));
    c *= 1.0 + how.y * ring * (dot(hn, SUN) * 0.42 - 0.06);
    float in_ = clamp(0.5 - w / px, 0.0, 1.0);
    c *= 1.0 - how.y * in_ * (0.16 + 0.34 * exp(-max(hp.y + hs.y, 0.0) / 2.6) + 0.22 * exp(-max(hp.x + hs.x, 0.0) / 2.2));
  } else {
    // A plain frame, pressed in with no foil.
    float inset = min(size.x * 0.066, 15.0), gutter = size.x - fold.x;
    vec2 fm = vec2((size.x - gutter) * 0.5, mid.y), fb = vec2((size.x - gutter) * 0.5, mid.y) - inset; n = side(q - fm, fb);
    float a = box(q - fm, fb, 0.0);
    float down = exp(-pow(a / 0.7, 2.0)), up = exp(-pow((a - dot(n, SUN) * 1.3) / 0.75, 2.0));
    c *= 1.0 - 0.24 * down; c *= 1.0 + 0.13 * up * (1.0 - down);
  }
  // The stamp goes in deeper than the cloth around it, so one side of every stroke is in shadow and the other catches the light.
  vec2 at = (q - word.xy) / word.zw;
  if (how.x >= 0.0 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) {
    float deep = max(0.55, px * 0.8), m = texture(stamps, vec3(at * part, how.x)).r, m2 = texture(stamps, vec3(clamp((q + SUN * deep - word.xy) / word.zw, 0.0, 1.0) * part, how.x)).r;
    float glare = exp(-pow((u.x * 0.8 + at.y * 0.30 - lit.y) * 2.1, 2.0));
    vec3 gold = mix(foil * vec3(0.86, 0.80, 0.66), mix(foil, vec3(1.0, 0.99, 0.94), 0.72), 0.25 + 0.75 * glare);
    vec3 dye = mix(foil, gold, how.z) * (1.0 + thread * fine * 0.55) * (1.0 - 0.30 * clamp(m - m2, 0.0, 1.0));
    c *= 1.0 + 0.20 * clamp(m2 - m, 0.0, 1.0);
    c = mix(c, dye, m);
  }
  c *= lit.x;
  o = vec4(clamp(c, 0.0, 1.0) * on + vec3(0.05, 0.10, 0.17) * shade, on + shade) * lit.w;
}`
const BACK_VS = `#version 300 es
out vec2 p; void main() { p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`
const BACK_FS = `#version 300 es
precision highp float;
in vec2 p; uniform vec3 ground; uniform vec2 mood;${EVEN} out vec4 o;  // how much light, and how wide the room is
float hash(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 d = (p - vec2(0.5, 0.62)) * vec2(mood.y, 1.0);
  float glow = exp(-dot(d, d) * 2.6);
  vec3 lit = ground + vec3(0.05, 0.045, 0.04) * (glow * 1.5 - 0.5) * mood.x${IPHONE ? ' * mix(1.0, smoothstep(0.0, 0.12, 1.0 - p.y) * smoothstep(0.0, 0.3, p.y), even)' : ''};
  o = vec4(lit + (hash(gl_FragCoord.xy) - 0.5) / 200.0, 1.0);
}`
const LAY_FS = `#version 300 es
precision highp float;
in vec2 p; uniform sampler2D t; out vec4 o; void main() { o = texture(t, p); }`
const NIGHT_FS = `#version 300 es
precision highp float;
uniform vec4 c; out vec4 o; void main() { o = vec4(c.rgb * c.a, c.a); }`

export interface Standing {
  box: Box
  /** The same book opened, which its stamp is made for. */
  inside: Box
  /** 0 on the ledge, 1 opened. */
  u: number
  x: number; w: number; top: number; h: number; rise: number; gone: number; opening: boolean
  /** How much of it shows. */
  on: number
  /** Less than 1 with the lights down. */
  lit?: number
  /** Its pages lie still while it opens and stay there, for a picture that's coming up off them. */
  still?: boolean
  /** How much of a shadow it has where it stands. None in the dark, with nothing to stand on. */
  foot?: number
}

/** What's stamped on a cover, and where: shares of the cover's width, from its top left. For a shut one, `y` is from the bottom. A small cover needs half the detail, and only fills a quarter of its layer. */
interface Stamp { layer: number; part: number; x: number; y: number; w: number; h: number }
const CAP = 0.68, SW = 1024, SH = 512, LAYERS = 40, LEVELS = 6
type Solid = number[]

export class Books {
  private gl: WebGL2RenderingContext
  private prog; private cover; private back; private lay; private night
  private vao; private none; private buf; private tex
  private data = new Float32Array(FLOATS * 6 * 48 * 64)
  private n = 0
  private pen: CanvasRenderingContext2D
  private phone = false
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.prog = program(gl, VS, FS)
    this.cover = program(gl, COVER_VS, COVER_FS)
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
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LEVELS, gl.R8, SW, SH, LAYERS)
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 4, 1, 1, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const any = gl.getExtension('EXT_texture_filter_anisotropic')
    if (any) gl.texParameterf(gl.TEXTURE_2D_ARRAY, any.TEXTURE_MAX_ANISOTROPY_EXT, 4)
    this.pen = document.createElement('canvas').getContext('2d', { alpha: false, willReadFrequently: true })!
  }

  // ---- the stamps ----

  private stamps = new Map<string, Stamp>()
  /** Stamps cut so far. */
  private made = 0
  private keyOf(b: Box, shut: boolean) { return `${shut}/${this.phone}/${b.text}/${b.w.toFixed(1)}/${(b.y + b.h - b.lid).toFixed(0)}` }
  /** The words on a cover, cut once and kept until there's no room. */
  private stamp(b: Box, shut: boolean): Stamp {
    const key = this.keyOf(b, shut), old = this.stamps.get(key)
    if (old) { this.stamps.delete(key); this.stamps.set(key, old); return old }
    let layer = this.stamps.size
    if (layer >= LAYERS) { const [k, s] = this.stamps.entries().next().value!; this.stamps.delete(k); layer = s.layer }
    const { gl, pen: c } = this, h = b.y + b.h - b.lid, year = /^\d{4}$/.test(b.text), under = b.y - b.lid
    // Where each line goes, and the piece of cover that holds them all.
    let lines: { t: string; x: number; y: number }[], size: number, area: [number, number, number, number], turned = false
    if (shut) {
      const inset = b.w * 0.055, mid = b.pad + inset + (b.w - b.pad * 2 - inset) / 2
      area = [0, under, b.w, h - under]
      if (year) { size = b.num / CAP; lines = [{ t: b.text, x: mid, y: (under + h) / 2 + b.num * 0.42 }] }
      else {
        const fit = fitName(c, b.text, b.w * 0.8, (h - under) * 0.5, b.text.length < 24 ? 2 : 3, (h - under) * 0.8), of = fit.lines
        // A full name is always first over last, so a shelf of people matches.
        if (of.length === 1 && b.text.length > 9) { const w = b.text.split(' '); if (w.length === 2) of.splice(0, 1, ...w) }
        size = fit.size
        lines = of.map((t, k) => ({ t, x: mid, y: (under + h) / 2 + (k - (of.length - 1) / 2) * size * 1.02 + size * 0.36 }))
      }
    } else if (this.phone) {
      // Too narrow to read across, so it's stamped down the cover, the way a spine is.
      turned = true
      size = (b.w * 0.42) / CAP
      c.font = `400 ${size}px Goudy, serif`
      const long = c.measureText(b.text).width, most = h * 0.8
      if (long > most) size *= most / long
      lines = [{ t: b.text, x: 0, y: 0 }]
      area = [0, 0, b.w, Math.min(h, Math.min(long, most) + 44)]
    } else {
      const mid = (b.w - hinge(b.w)) / 2, room = b.w - b.pad * 1.7 - hinge(b.w)
      const fit = year ? { size: b.num / CAP, lines: [b.text] } : fitName(c, b.text, room, Math.min(b.num * 0.92, 60), 3)
      size = fit.size
      const first = b.cap + b.pad + (year ? b.num : size * 0.8)
      lines = fit.lines.map((t, k) => ({ t, x: mid, y: first + k * size * 1.02 }))
      area = [0, first - size, b.w, size * (1.5 + (lines.length - 1) * 1.02)]
    }
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
    // Drawn once and shrunk here. Handing over a canvas for every size costs Safari several milliseconds.
    const part = shut ? 0.5 : 1
    let w = SW * part, k = SH * part
    if (c.canvas.width !== w) { c.canvas.width = w; c.canvas.height = k }
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = '#000'; c.fillRect(0, 0, w, k)
    c.setTransform(w / area[2], 0, 0, k / area[3], (-area[0] * w) / area[2], (-area[1] * k) / area[3])
    c.font = `400 ${size}px Goudy, serif`; c.fillStyle = '#fff'; c.textBaseline = 'alphabetic'
    if (turned) { c.translate(b.w / 2, 18); c.rotate(Math.PI / 2); c.textAlign = 'left'; c.fillText(b.text, 0, size * CAP * 0.47) }
    else { c.textAlign = 'center'; for (const t of lines) c.fillText(t.t, t.x, t.y) }
    const rgba = new Uint32Array(c.getImageData(0, 0, w, k).data.buffer)
    let bits = new Uint8Array(w * k)
    for (let i = 0; i < bits.length; i++) bits[i] = rgba[i] & 255
    for (let l = 0; ; l++) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, w, k, 1, gl.RED, gl.UNSIGNED_BYTE, bits)
      if (l === LEVELS - 1) break
      const half = new Uint8Array((w >> 1) * (k >> 1))
      for (let y = 0, o = 0; y < k >> 1; y++) for (let x = 0, i = y * 2 * w; x < w >> 1; x++, i += 2) half[o++] = (bits[i] + bits[i + 1] + bits[i + w] + bits[i + w + 1] + 2) >> 2
      bits = half; w >>= 1; k >>= 1
    }
    const s = { layer, part, x: area[0] / b.w, y: (shut ? h - area[1] : area[1]) / b.w, w: area[2] / b.w, h: area[3] / b.w }
    this.stamps.set(key, s)
    this.made++
    return s
  }

  /** Cuts one stamp that's likely to be wanted soon, while nothing else is going on. True when there was one to cut. */
  ahead(list: Standing[]) {
    for (const s of list) for (const shut of [true, false]) {
      const b = shut ? s.box : s.inside
      if (this.stamps.size < LAYERS && !this.stamps.has(this.keyOf(b, shut))) { this.stamp(b, shut); return true }
    }
    return false
  }

  // ---- drawing ----

  private lit = 1
  private quad(p: number[], uv: number[], kind: number, own: number, light: number, c: number[]) {
    const d = this.data, { lit } = this
    for (const k of [0, 1, 2, 2, 1, 3]) {
      const o = this.n++ * FLOATS
      d[o] = p[k * 3]; d[o + 1] = p[k * 3 + 1]; d[o + 2] = p[k * 3 + 2]; d[o + 3] = kind
      d[o + 4] = uv[k * 2]; d[o + 5] = uv[k * 2 + 1]; d[o + 6] = own; d[o + 7] = light
      d[o + 8] = c[0] * lit; d[o + 9] = c[1] * lit; d[o + 10] = c[2] * lit; d[o + 11] = c[3]
    }
  }
  private view: [number, number] = [1, 1]
  private eye: [number, number] = [0, 0]
  /** What's to be drawn this frame: some plain pieces, then a cover, and so on, book by book. */
  private todo: { from: number; to: number; cover?: () => void }[] = []
  private flat: (() => void)[] = []
  private under = 0
  /** The part of the screen with books in it, in css pixels. */
  private area: [number, number, number, number] = [0, 0, 0, 0]
  private ready = false
  private smoothed: { w: number; h: number; many: WebGLFramebuffer; one: WebGLFramebuffer; rb: WebGLRenderbuffer; tex: WebGLTexture; spare: number } | null = null

  /** Works out every book, and draws the ones that turn or have thickness on their own with smooth edges. Call before anything's on the screen. */
  prepare(list: Standing[], view: [number, number], eye: [number, number], floor: number, air: number) {
    this.n = 0
    this.todo = []
    this.flat = []
    this.view = view
    this.eye = eye
    if (this.phone !== view[0] < 700) { this.phone = view[0] < 700; this.stamps.clear() }
    const seen = list.filter((s) => s.on > 0.01 && s.gone < 0.99 && s.x < view[0] + (s.u < 1 ? 300 : 40) && s.x + s.w > (s.u < 1 ? -300 : -40))
    const ledge = list.length ? clamp(1 - Math.max(...list.map((s) => s.u)) * 2.4, 0, 1) * (1 - air) : 0
    // One polished surface that comes all the way to you. It starts softly out of the wall and is brightest where the books stand.
    if (ledge > 0.01) this.quad([-400, floor, -90, view[0] + 400, floor, -90, -400, floor, 1100, view[0] + 400, floor, 1100], U, 6, 0, 1, [0.968, 0.98, 0.988, ledge])
    seen.sort((a, b) => Number(a.opening) - Number(b.opening) || Math.abs(b.x + b.w / 2 - view[0] / 2) - Math.abs(a.x + a.w / 2 - view[0] / 2))
    const solid = seen.filter((s) => s.u < 0.95)
    for (const s of solid) if (s.foot !== 0) this.shadows(s)
    this.under = this.n
    const from = this.made
    let late = false
    for (const s of seen) {
      // New stamps are cut one a frame while the books are still coming up, so nothing waits for them.
      if (s.gone > 0.25 && this.made > from && !this.stamps.has(this.keyOf(s.box, true))) { late = true; continue }
      this.lit = s.lit ?? 1
      if (s.u < 0.95) this.one(s); else this.open(s)
    }
    this.lit = 1
    this.ready = this.todo.length > 0
    if (this.ready) this.smooth()
    return late
  }
  private uniforms(p: ReturnType<typeof program>) {
    const { gl } = this
    gl.useProgram(p.p)
    gl.uniform2f(p.u('view'), ...this.view)
    gl.uniform2f(p.u('eye'), ...this.eye)
    gl.uniform1f(p.u('reach'), EYE)
  }
  private smooth() {
    const { gl } = this, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, k = W / this.view[0], d = this.data
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
    for (let i = this.under; i < this.n; i++) {
      const o = i * FLOATS, w = Math.max(0.02, 1 - d[o + 2] / EYE), x = (d[o] + (this.view[0] / 2 + this.eye[0]) * (w - 1)) / w, y = (d[o + 1] + (this.view[1] / 2 + this.eye[1]) * (w - 1)) / w
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
    }
    const a = this.area = [clamp(Math.floor(x0 * k) - 3, 0, W), clamp(Math.floor(y0 * k) - 3, 0, H), clamp(Math.ceil(x1 * k) + 3, 0, W), clamp(Math.ceil(y1 * k) + 3, 0, H)]
    if (a[2] <= a[0] || a[3] <= a[1]) return void (this.ready = false)
    // Two sizes, a strip for a row of shut books and the whole screen for an open one, since making a new one costs a late frame. The big one goes once it's been idle a while.
    const w = W, tall = a[3] - a[1], h = tall > H * 0.45 ? H : Math.ceil(H * 0.45)
    let s = this.smoothed
    if (s) s.spare = s.h > h ? s.spare + 1 : 0
    if (!s || s.w !== w || s.h < h || s.spare > 240) {
      s ??= { w, h, many: gl.createFramebuffer()!, one: gl.createFramebuffer()!, rb: gl.createRenderbuffer()!, tex: gl.createTexture()!, spare: 0 }
      s.w = w; s.h = h; s.spare = 0
      gl.bindRenderbuffer(gl.RENDERBUFFER, s.rb)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gl.RGBA8, s.w, s.h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.many)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, s.rb)
      gl.activeTexture(gl.TEXTURE5)
      gl.bindTexture(gl.TEXTURE_2D, s.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, s.w, s.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.one)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.tex, 0)
      this.smoothed = s
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.many)
    gl.viewport(-a[0], a[3] - H, W, H)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.send()
    for (const t of this.todo) { this.plain(t.from, t.to); t.cover?.() }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.many)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.one)
    gl.blitFramebuffer(0, 0, a[2] - a[0], a[3] - a[1], 0, 0, a[2] - a[0], a[3] - a[1], gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0])
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.sent = true
  }
  private sent = false
  private send() {
    const { gl } = this
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * FLOATS)
  }
  private plain(from: number, to: number) {
    if (to <= from) return
    const { gl } = this
    this.uniforms(this.prog)
    if (IPHONE) gl.uniform1f(this.prog.u('even'), this.even ? 1 : 0)
    gl.bindVertexArray(this.vao)
    gl.drawArrays(gl.TRIANGLES, from, to - from)
  }
  /** The wall, with a little light on it. */
  even = false
  wall(ground: [number, number, number], how: number, wide: number) {
    const { gl, back } = this
    gl.useProgram(back.p)
    gl.bindVertexArray(this.none)
    gl.uniform3f(back.u('ground'), ...ground)
    gl.uniform2f(back.u('mood'), how, wide)
    if (IPHONE) gl.uniform1f(back.u('even'), this.even ? 1 : 0)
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
  /** Lays the ledge, the shadows and the books down on the wall. */
  draw() {
    const { gl, smoothed: s, area: a } = this, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
    if (this.under) { if (!this.sent) this.send(); this.plain(0, this.under) }
    this.sent = false
    if (this.ready && s) {
      // Only the part that was drawn this time. The rest of it is whatever was there before.
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(a[0], H - a[3], a[2] - a[0], a[3] - a[1])
      gl.viewport(a[0], H - a[3], s.w, s.h)
      gl.activeTexture(gl.TEXTURE5)
      gl.bindTexture(gl.TEXTURE_2D, s.tex)
      gl.useProgram(this.lay.p)
      gl.uniform1i(this.lay.u('t'), 5)
      gl.bindVertexArray(this.none)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disable(gl.SCISSOR_TEST)
      gl.viewport(0, 0, W, H)
    }
    for (const f of this.flat) f()
    gl.activeTexture(gl.TEXTURE0)
  }

  /** Where it stands, and what it throws on the ledge and the wall. */
  private shadows(s: Standing) {
    const { P, l, r, f, b, y0, y1 } = frame(s), { u, w, h, rise } = s, a = (1 - s.gone) * s.on * (s.foot ?? 1), down = (RAISE - 1) * rise, off = 1 - clamp(u / 0.6, 0, 1)
    if (off > 0) {
      this.quad([...P(l - w * 0.22, y1 - w * 0.2 + down, b - 6), ...P(r + w * 0.3, y1 - w * 0.2 + down, b - 6), ...P(l - w * 0.22, y1 + w * 0.17 + down, f), ...P(r + w * 0.3, y1 + w * 0.17 + down, f)], U, 2, 0, 1, [0.05, 0.1, 0.17, 0.5 * a * off * (1 - 0.35 * rise)])
      // Right where it touches, a thin dark line.
      this.quad([...P(l - w * 0.05, y1 - 3, f + 1), ...P(r + w * 0.07, y1 - 3, f + 1), ...P(l - w * 0.05, y1 + 4.5, f + 1), ...P(r + w * 0.07, y1 + 4.5, f + 1)], U, 2, 0, 1, [0.03, 0.06, 0.11, 0.62 * a * off * (1 - rise)])
    }
    this.quad([...P(l - w * 0.1, y0 - h * 0.03, b - 8), ...P(r + w * 0.3, y0 - h * 0.03, b - 8), ...P(l - w * 0.1, y1 + h * 0.1, b - 8), ...P(r + w * 0.3, y1 + h * 0.1, b - 8)], U, 2, 0, 1, [0.05, 0.1, 0.17, 0.34 * a * (1 - smooth(0.3, 0.95, u))])
  }
  private one(s: Standing) {
    const { P, turn, t, l, r, f, b, y0, y1 } = frame(s), { u, w, rise } = s, a = (1 - s.gone) * s.on
    const { base, ribbon } = clothOf(s.box.id), cloth = rgb(base), at = this.n, bt = Math.min(t * 0.3, clamp(w * 0.024, 1.1, 3.4)), over = Math.max(1.2, w * 0.02)
    const face = (x0: number, d0: number, x1: number, d1: number, ya: number, yb: number) => [...P(x0, ya, d0), ...P(x1, ya, d1), ...P(x0, yb, d0), ...P(x1, yb, d1)]
    const flat = (y: number, x0: number, x1: number, d0: number, d1: number) => [...P(x0, y, d0), ...P(x1, y, d0), ...P(x0, y, d1), ...P(x1, y, d1)]
    const shade = (k: number): Solid => [...cloth.map((v) => v * k), a]
    const shut = s.still ? a : a * (1 - smooth(0.6, 0.95, turn))
    // The back board, and its edges.
    if (shut > 0.004) {
      const c = [...cloth.map((v) => v * 0.5), shut]
      this.quad(face(l, b + bt, r, b + bt, y0, y1), U, 5, 0, 1, c)
      this.quad(flat(y0, l, r, b, b + bt), U, 5, 0, 1, [...cloth.map((v) => v * 0.92), shut])
      this.quad(face(r, b + bt, r, b, y0, y1), U, 5, 0, 1, [...cloth.map((v) => v * 0.66), shut])
    }
    if (t > 0.5) {
      const lines = Math.max(6, t * 0.8), sheen = 0.3 + rise * 0.5, p = [1, 1, 1, a * (1 - turn)]
      // They stand nearly as high as the boards, so from here there's a line of gold along the top.
      this.quad(flat(y0 + over * 0.3, l + over * 0.4, r - over * 0.6, b + bt, f - bt), U, 1, lines, sheen, p)
      this.quad(face(r - over * 0.6, f - bt, r - over * 0.6, b + bt, y0 + over * 0.3, y1 - over * 0.5), [0, 0, 0, 1, 1, 0, 1, 1], 1, lines, sheen, p)
      this.quad(face(l, b, l, f, y0, y1), U, 4, 0, 1, [...cloth, a * (1 - smooth(0.2, 0.6, turn))])
    }
    if (turn > 0.001) {
      // The first page, and a few that the cover lifts as it goes, bending, before they fall back.
      const show = s.still ? a : a * (1 - smooth(0.62, 0.94, u)), paper = [0.985, 0.986, 0.982]
      this.quad(face(l, f - 0.5, r - over, f - 0.5, y0 + over, y1 - over), U, 3, 0, 1, [...paper, show])
      for (let j = s.still ? -1 : 4; j >= 0; j--) {
        const p = clamp(turn * 1.3 - 0.04 - j * 0.06, 0, 1), up = Math.sin(Math.PI * Math.pow(p, 0.8)), q = up * (1.32 - j * 0.23), bend = up * (0.95 - j * 0.13) * (p < 0.5 ? 1 : 0.4 - p), n = 6, step = (w - over * 2) / n
        if (q < 0.02) continue
        let x = l, d = f
        for (let i = 0; i < n; i++) {
          const th = q - bend * (i / (n - 1) - 0.15), nx = x + Math.cos(th) * step, nd = d + Math.sin(th) * step
          this.quad(face(x, d, nx, nd, y0 + over, y1 - over), [i / n, 0, (i + 1) / n, 0, i / n, 1, (i + 1) / n, 1], 3, 0, 1 - 0.19 * Math.sin(clamp(th, 0, Math.PI)) - (th > Math.PI / 2 ? 0.03 : 0), [...paper, show])
          x = nx; d = nd
        }
      }
    }
    // The cover, on its hinge, as thick as board is.
    const q = turn * Math.PI, cq = Math.cos(q), sq = Math.sin(q), X = l + cq * w, D = f + sq * w, back = q > Math.PI / 2
    const ix = l + sq * bt, id = f - cq * bt, jx = X + sq * bt, jd = D - cq * bt
    this.quad([...P(ix, y0, id), ...P(jx, y0, jd), ...P(l, y0, f), ...P(X, y0, D)], U, 5, 0, 1, shade(1.12))
    this.quad([...P(X, y0, D), ...P(jx, y0, jd), ...P(X, y1, D), ...P(jx, y1, jd)], U, 5, 0, 1, shade(back ? 1.05 : 0.66))
    const light = (1 - 0.3 * sq) * (1 + 0.06 * rise)
    const corners = back ? [...P(jx, y0, jd), ...P(ix, y0, id), ...P(jx, y1, jd), ...P(ix, y1, id)] : [...P(l, y0, f), ...P(X, y0, D), ...P(l, y1, f), ...P(X, y1, D)]
    this.todo.push({ from: at, to: this.n, cover: this.face(s, corners, !back, light, back ? 0.35 - 0.3 * (1 - turn) : 0.28 + rise * 0.5 - this.eye[0] * 0.004, 0, 0, a) })
    this.ribbon(P, s, turn, y1, rgb(ribbon), a, f, l, r)
    this.todo.push({ from: this.todo[this.todo.length - 1].to, to: this.n })
  }
  /** A ribbon to keep your place. It comes out under the pages and curls over the edge of the ledge. */
  private ribbon(P: (x: number, y: number, d: number) => [number, number, number], s: Standing, turn: number, y1: number, c: number[], a: number, f: number, l: number, r: number) {
    const { w, u, rise } = s, x = lerp(r - w * 0.27, l - w * 0.42, turn), wide = clamp(w * 0.062, 3.2, 10), long = clamp(w * 0.15, 9, 26) + 4 * rise, n = 5
    let px = x, py = y1 - 0.6, pd = f - 1.5
    for (let i = 0; i < n; i++) {
      const last = Number(i === n - 1), t = (i + 1) / n, nx = x + Math.sin(t * 1.9) * wide * 0.34, ny = y1 - 0.6 + long * (t * 0.86 + 0.14 * t * t), nd = f - 1.5 + (2.5 + 7 * (1 - u)) * Math.sin(t * 1.7)
      this.quad([...P(px, py, pd), ...P(px + wide, py, pd), ...P(nx, ny, nd), ...P(nx + wide, ny, nd)], [0, 0, 1, 0, 0, last, 1, last], 7, 1, lerp(0.58, 1.02, smooth(0, 0.5, t)), [...c, a])
      px = nx; py = ny; pd = nd
    }
  }
  /** An open cover, lying flat on the page. */
  private open(s: Standing) {
    const a = (1 - s.gone) * s.on, x0 = s.x, x1 = s.x + s.w, y0 = s.top, y1 = s.top + s.h, at = this.n
    this.ribbon((x, y, d) => [x, y, d * 0], s, 1, y1, rgb(clothOf(s.box.id).ribbon), a, 0, x1, x1)
    const to = this.n, cover = this.face(s, [x0, y0, 0, x1, y0, 0, x0, y1, 0, x1, y1, 0], false, 1, 0.35, 36, smooth(0.95, 1, s.u), a)
    this.flat.push(() => { if (!this.sent) { this.send(); this.sent = true } this.plain(at, to); cover() })
  }
  /** One cover, ready to draw: shut with its window and stamp, or the opened side of it. */
  private face(s: Standing, corners: number[], shut: boolean, light: number, sheen: number, pad: number, cast: number, a: number): () => void {
    const { gl, cover: p } = this, b = shut ? s.box : s.inside, { w, h } = s, k = clothOf(s.box.id), st = this.stamp(b, shut), high = b.y + b.h - b.lid, fw = hinge(w)
    const inset = b.w * 0.055, sx = w / b.w, sy = h / high
    return () => {
      this.uniforms(p)
      gl.bindVertexArray(this.none)
      gl.uniform3fv(p.u('corner'), corners)
      gl.uniform2f(p.u('size'), w, h)
      gl.uniform1f(p.u('pad'), pad)
      gl.uniform4f(p.u('hole'), (b.pad + inset) * sx, b.cap * sy, (b.w - b.pad) * sx, (b.y - b.lid) * sy)
      gl.uniform4f(p.u('word'), st.x * w, shut ? h - st.y * w : st.y * w, st.w * w, st.h * w)
      gl.uniform1f(p.u('part'), st.part)
      gl.uniform4f(p.u('how'), st.layer, shut ? 1 : 0, k.light ? 0 : 1, clamp(w * 0.0085, 0.7, 1.7))
      gl.uniform4f(p.u('lit'), light * (s.lit ?? 1), sheen, cast, a)
      gl.uniform3f(p.u('fold'), shut ? fw : w - fw, fw * 0.24, pad ? 1.8 : 0)
      gl.uniform3f(p.u('base'), ...rgb(k.base))
      gl.uniform3f(p.u('foil'), ...rgb(k.foil))
      gl.activeTexture(gl.TEXTURE4)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex)
      gl.uniform1i(p.u('stamps'), 4)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }
}
const U = [0, 0, 1, 0, 0, 1, 1, 1]
/** How far in from the spine the cover folds. */
const hinge = (w: number) => clamp(w * 0.075, 5, 17)
/** Turns a place on a book into a place in the room. */
function frame(s: Standing) {
  const { u, w, h, rise } = s, turn = s.opening ? smooth(0.03, 0.94, u) : smooth(0.7, 0.94, u)
  const t = (s.box.thick ?? 14) * (1 - smooth(0.4, 0.95, u)), z = lift(rise) * (1 - u), y0 = s.top - RAISE * rise
  const yaw = tilt(rise) * (1 - turn), cs = Math.cos(yaw), sn = Math.sin(yaw), cx = s.x + w / 2 + w * turn
  const P = (x: number, y: number, d: number): [number, number, number] => [cx + x * cs + d * sn, y, z + d * cs - x * sn]
  return { P, turn, t, l: -w / 2, r: w / 2, f: t / 2, b: -t / 2, y0, y1: y0 + h }
}
/** How big a name can be on its cover, and where its lines break. */
function fitName(c: CanvasRenderingContext2D, text: string, room: number, start: number, most: number, high = 200) {
  const words = text.split(' ')
  let size = start, lines: string[] = []
  for (; size > 6; size *= 0.94) {
    c.font = `400 ${size}px Goudy, serif`
    lines = ['']
    for (const w of words) { const l = lines.length - 1, t = lines[l] ? `${lines[l]} ${w}` : w; if (c.measureText(t).width > room && lines[l]) lines.push(w); else lines[l] = t }
    if (lines.length <= most && lines.every((l) => c.measureText(l).width <= room) && lines.length * size * 1.02 <= high) break
  }
  return { size, lines }
}
/** A book that's pointed at comes forward and turns a little, so you see how thick it is. */
export const lift = (rise: number) => 70 * rise
export const RAISE = 24
export const tilt = (rise: number) => 0.2 + 0.16 * rise
