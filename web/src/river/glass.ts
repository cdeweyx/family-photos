// One piece of glass that does every job. It floats over the pictures and bends the real ones behind it,
// and it changes shape for what's needed: a bar on the ledge, a lens on a word, a field to type in, a way back.
import { lying } from '../core/size.ts'
import { clamp, smooth } from '../core/spring.ts'
import { sink } from '../core/under.ts'
import { BLANK, program, type Gpu } from './gpu.ts'

const FULL = `#version 300 es
out vec2 p; void main() { p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`
/** A rectangle in css pixels. */
const QUAD = `#version 300 es
uniform vec2 view; uniform vec4 at; out vec2 q;
void main() { vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0; q = at.xy + c * at.zw; gl_Position = vec4(q.x / view.x * 2.0 - 1.0, 1.0 - q.y / view.y * 2.0, 0.0, 1.0); }`

/** The ledge is polished, so what stands on it shows in it. */
const SHINE = `#version 300 es
precision highp float;
in vec2 p; uniform sampler2D room; uniform vec4 floor_, win; out vec4 o;   // floor from the top, height, how much, how far it goes; the piece of the room that was copied
void main() {
  float y = (1.0 - p.y) * floor_.y, d = y - floor_.x;
  if (d < 0.0) discard;
  float a = exp(-d / floor_.w) * smoothstep(0.0, 3.0, d) * floor_.z;
  vec3 c = vec3(0.0);
  for (int i = -2; i <= 2; i++) c += textureLod(room, vec2(p.x + float(i) * d * 0.000018, 1.0 - (floor_.x - d * 1.05 + float(i) * d * 0.02 - win.y) / win.w), min(0.6 + d * 0.035, 4.6)).rgb;
  o = vec4(c / 5.0 * a, a);
}`

const PIECES = 5
const BODY = `#version 300 es
precision highp float;
in vec2 q; out vec4 o;
uniform sampler2D room, words;
uniform vec2 view, light;
uniform vec4 shape[${PIECES}];      // middle and half size of each piece
uniform float ink[${PIECES}];       // 0 frosted, 1 dark
uniform vec4 lens; uniform float lensOn, wordsOn, pull;
uniform vec4 win;                   // the piece of the room behind it: left, top, width, height
uniform vec4 page;                  // where the words sit: left, top, width, height
uniform float dark, busy, solid, dpr, t, rim;   // rim: how far its edge bends what's behind it
float box(vec2 p, vec2 b) { float r = min(b.x, b.y); r = min(r, 34.0); vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
// Two pieces that come close run together, like drops do.
float melt(float a, float b) { float k = 9.0, h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float body(vec2 p) { float d = 1e4; for (int i = 0; i < ${PIECES}; i++) if (shape[i].w > 1.0) d = melt(d, box(p - shape[i].xy, shape[i].zw)); return d; }
// Between two pieces there is no room for the light to land.
float alone(vec2 p) { float a = 1e4, b = 1e4; for (int i = 0; i < ${PIECES}; i++) if (shape[i].w > 1.0) { float d = box(p - shape[i].xy, shape[i].zw); if (d < a) { b = a; a = d; } else b = min(b, d); } return smoothstep(9.0, 22.0, b); }
vec3 see(vec2 p, float soft) {
  vec2 u = vec2((p.x - win.x) / win.z, 1.0 - (p.y - win.y) / win.w), e = exp2(soft) * 0.9 / win.zw;
  vec3 c = textureLod(room, u, soft).rgb * 2.0;
  c += textureLod(room, u + e * vec2(1.0, 0.35), soft).rgb + textureLod(room, u + e * vec2(-0.35, 1.0), soft).rgb + textureLod(room, u + e * vec2(-1.0, -0.35), soft).rgb + textureLod(room, u + e * vec2(0.35, -1.0), soft).rgb;
  return c / 6.0;
}
void main() {
  float d = body(q);
  float lift = mix(0.13, 0.40, dark);
  if (d > 40.0) discard;
  float edge = clamp(0.5 - d * dpr, 0.0, 1.0);
  // The same light as the prints and the books: high on the left. Glass gathers it, so its shadow has a bright line in it on the far side.
  float s = max(body(q - vec2(3.2, 7.5)), 0.0), s2 = max(body(q - vec2(0.7, 1.6)), 0.0);
  vec2 og = vec2(body(q + vec2(0.7, 0.0)) - body(q - vec2(0.7, 0.0)), body(q + vec2(0.0, 0.7)) - body(q - vec2(0.0, 0.7)));
  // On the side the light comes from there's next to no shadow. All round, it would be a gray outline.
  float lee = mix(smoothstep(-0.75, 0.55, dot(og / max(length(og), 1e-4), vec2(0.39, 0.92))), 1.0, dark);
  float shade = (lift * exp(-s * s / mix(95.0, 150.0, dark)) * mix(0.35, 1.0, lee) + mix(0.15, 0.09, dark) * exp(-s2 * s2 / 4.0) * mix(0.1, 1.0, lee)) * (1.0 - edge);
  if (edge <= 0.0) {
    float gather = exp(-pow((d - mix(6.0, 3.4, dark)) / mix(3.4, 1.9, dark), 2.0)) * alone(q) * smoothstep(0.35, 1.0, dot(og / max(length(og), 1e-4), vec2(0.39, 0.92))) * smoothstep(1.0, 1.36, length(og)) * mix(0.42, 0.22, dark);
    shade *= 1.0 - gather;
    o = vec4(vec3(0.03, 0.07, 0.13) * shade + gather * 0.34, shade + gather * 0.34); return;
  }
  vec2 g = normalize(og + 1e-5);
  // How steep the glass is here: flat in the middle, falling away over the last few pixels.
  float w = 1e4, inky = 0.0, sum = 0.0;
  for (int i = 0; i < ${PIECES}; i++) if (shape[i].w > 1.0) { float k = exp(-max(box(q - shape[i].xy, shape[i].zw), -3.0) * 0.6); inky += ink[i] * k; sum += k; }
  inky /= max(sum, 1e-5);
  float bevel = mix(9.0, 15.0, dark), e = clamp(-d / bevel, 0.0, 1.0), steep = pow(1.0 - e, 3.2);
  float L = lensOn > 0.0 ? box(q - lens.xy, lens.zw) : 1e4, inn = clamp(0.5 - L * dpr, 0.0, 1.0) * lensOn;
  vec2 lg = normalize(vec2(box(q - lens.xy + vec2(0.7, 0.0), lens.zw) - box(q - lens.xy - vec2(0.7, 0.0), lens.zw), box(q - lens.xy + vec2(0.0, 0.7), lens.zw) - box(q - lens.xy - vec2(0.0, 0.7), lens.zw)) + 1e-5);
  float ls = pow(1.0 - clamp(-L / 13.0, 0.0, 1.0), 2.2) * inn;
  // Light turns at the edge, blue more than red. On a phone's side the pictures start just under the glass, and it doesn't reach that far.
  vec2 bend = g * steep * mix(rim, 46.0, dark) - lg * ls * 20.0;
  float soft = mix(mix(3.6, 0.6, steep), 2.4, inn * (1.0 - ls));
  vec3 c = vec3(see(q + bend * 0.95, soft).r, see(q + bend, soft).g, see(q + bend * 1.05, soft).b);
  float gray = dot(c, vec3(0.3, 0.59, 0.11));
  c = max(mix(vec3(gray), c, mix(1.3, 1.45, dark)), 0.0);
  // Enough of its own color that words on it always read, whatever's behind.
  vec3 frost = mix(vec3(0.985, 0.992, 1.0), vec3(0.06, 0.105, 0.18), dark);
  vec3 navy = mix(vec3(0.075, 0.13, 0.225), vec3(0.95, 0.97, 1.0), dark);
  // With every picture passing behind it, it's frosted more, so it stays pale and the words stay easy.
  float hold = mix(mix(0.44, 0.74, busy), 0.68, dark);
  hold = mix(hold, 0.94, solid);
  c = mix(c, frost, hold * (1.0 - steep * 0.72));
  float deep = max(inky, inn);
  vec3 deepc = mix(see(q + bend, 3.0), navy, mix(0.80, 0.96, solid) * (1.0 - 0.16 * max(ls, steep * inky)));
  c = mix(c, deepc, deep);
  // The words are under the glass: larger through the lens, and pulled at its rim.
  if (wordsOn > 0.0) {
    vec2 at = mix(q, lens.xy + (q - lens.xy) / 1.07 - lg * ls * pull, inn);
    vec2 u = (at - page.xy) / page.zw;
    if (u.x > 0.0 && u.x < 1.0 && u.y > 0.0 && u.y < 1.0) {
      vec3 a = vec3(texture(words, u - vec2(ls * 0.9 / page.z, 0.0)).a, texture(words, u).a, texture(words, u + vec2(ls * 0.9 / page.z, 0.0)).a);
      vec3 dye = mix(mix(vec3(0.075, 0.13, 0.225), vec3(1.0), dark), mix(vec3(1.0), vec3(0.075, 0.13, 0.225), dark), inn);
      c = mix(c, dye, a);
    }
  }
  // A bright lip where the light comes from, a fainter one across from it, and a little color in between.
  vec2 sun = normalize(vec2(-0.39, -0.92) + light * 0.4);
  float face = dot(g, sun), rim = exp(-pow((d + 0.9) / 0.95, 2.0)), in2 = exp(-pow((d + 2.4) / 1.8, 2.0));
  float a = atan(g.y, g.x);
  vec3 film = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + a * 2.0 + light.x * 1.6 + d * 0.22);
  float glint = pow(max(face, 0.0), 2.0) + 0.55 * pow(max(-face, 0.0), 3.0);
  // On a pale ground glass is drawn by its dark edge, and lit only where the light meets it.
  c *= 1.0 - (1.0 - dark) * (1.0 - deep) * (0.20 * exp(-pow((d + 1.4) / 1.5, 2.0))) * (1.0 - 0.8 * glint);
  c = mix(c, vec3(1.0), rim * clamp(mix(0.02, 0.24, max(dark, deep)) + glint, 0.0, 1.0) * mix(0.95, 0.72, dark));
  c += in2 * glint * mix(0.02, 0.22, dark);
  c = mix(c, c * (0.72 + 0.6 * film), in2 * 0.04 * (1.0 - 0.5 * deep));
  c -= (1.0 - dark) * exp(-pow((d + 0.1) / 0.7, 2.0)) * 0.10 * (1.0 - glint);
  // The lens has a lip of its own.
  float lf = dot(lg, sun), lr = exp(-pow((L + 0.8) / 0.9, 2.0)) * inn;
  c += lr * (0.05 + 0.6 * pow(max(lf, 0.0), 2.0) + 0.42 * pow(max(-lf, 0.0), 3.0)) * mix(vec3(1.0), film * 1.5, 0.12);
  c += inn * 0.10 * smoothstep(0.1, 1.0, dot((q - lens.xy) / lens.zw, sun)) * (1.0 - dark);
  c *= 1.0 - 0.10 * exp(-pow(max(L, 0.0) / 5.0, 2.0)) * (1.0 - inn) * lensOn;
  o = vec4(clamp(c, 0.0, 1.0) * edge + vec3(0.03, 0.07, 0.13) * shade, edge + shade);
}`

/** A picture sealed inside a glass marble. */
const MARBLE = `#version 300 es
${BLANK}precision highp float;
precision highp sampler2DArray;
in vec2 q; out vec4 o;
uniform sampler2D room;
uniform sampler2DArray micro, mid;
uniform sampler2D tint;
uniform vec4 microGrid, midGrid, ball, pic, slot, more;   // ball: middle, radius, how much; pic: aspect, focus; slot: number, mid slot, mid mix, lit
uniform vec2 view, light; uniform float dpr, dark;
vec3 face(vec2 st, float soft) {
  vec2 left = more.xy, span = 1.0 - more.xy - more.zw;
  float ia = pic.x * span.x / span.y;
  vec2 vis = ia > 1.0 ? vec2(1.0 / ia, 1.0) : vec2(1.0, ia), at = clamp(pic.yz - vis * 0.5, vec2(0.0), 1.0 - vis);
  vec2 uv = left + span * (at + clamp(st, 0.0, 1.0) * vis);
  float n = slot.x, page = floor(n / microGrid.y), k = n - page * microGrid.y;
  vec2 cell = vec2(mod(k, microGrid.x), floor(k / microGrid.x));
  vec4 blank = texelFetch(tint, ivec2(int(n) & 63, int(n) >> 6), 0);
  vec3 c = BLANK(blank.rgb);
  if (blank.a > 0.0) c = mix(c, textureLod(micro, vec3((cell + mix(vec2(microGrid.w), vec2(1.0 - microGrid.w), uv)) * microGrid.z, page), soft).rgb, blank.a);
  if (slot.y >= 0.0) {
    float per = midGrid.x * midGrid.y, layer = floor(slot.y / per), s = slot.y - layer * per;
    vec2 mc = vec2(mod(s, midGrid.x), floor(s / midGrid.x));
    c = mix(c, textureLod(mid, vec3((mc + mix(midGrid.zw, 1.0 - midGrid.zw, uv)) / midGrid.xy, layer), soft).rgb, slot.z);
  }
  return c;
}
void main() {
  float R = ball.z; vec2 p = (q - ball.xy) / R; float r = length(p), px = 1.0 / (R * dpr);
  float edge = clamp(0.5 + (1.0 - r) / px, 0.0, 1.0);
  // Light that's been through it lands around it in its own color.
  vec3 own = face(vec2(0.5, 0.62), 3.0); own = max(mix(vec3(dot(own, vec3(0.3, 0.59, 0.11))), own, 1.15), 0.0);
  vec2 dn = p - vec2(0.09, 0.2); float out_ = max(length(dn) - 0.8, 0.0);
  float glow = exp(-out_ * out_ * 9.0) * mix(0.30, 0.20, dark) * (0.75 + 0.6 * slot.w) * (1.0 - edge) * smoothstep(1.62, 1.1, r);
  if (edge <= 0.0) { float a = glow * ball.w; o = vec4(mix(own * 0.72, own * 1.15 + 0.05, dark) * a, a * mix(1.0, 0.55, dark)); return; }
  float z = sqrt(max(0.0, 1.0 - r * r)); vec3 n = vec3(p, z);
  vec2 dir = p / max(r, 1e-4);
  // Looking into a ball: the middle comes close, the sides wrap round.
  float wrap = mix(0.90, 1.04, r * r * r * r);
  vec2 st = p * wrap * 0.5 + 0.5 + light * 0.035 * z, ab = dir * pow(r, 6.0) * 0.018;
  vec3 c = vec3(face(st - ab, 0.0).r, face(st, 0.0).g, face(st + ab, 0.0).b);
  // The rim is thick: darker above, and below it gathers light.
  float rim = smoothstep(0.70, 1.0, r);
  c *= 1.0 - (0.34 + 0.30 * (0.5 - 0.5 * dir.y)) * smoothstep(0.74, 1.0, r) * smoothstep(1.02, 0.9, r * (0.5 + 0.5 * dir.y));
  vec3 lip = mix(own, vec3(1.0), 0.45);
  c += lip * smoothstep(0.80, 0.97, r) * (1.0 - smoothstep(0.965, 1.0, r)) * pow(max(dot(dir, normalize(vec2(0.25, 1.0) - light * 0.4)), 0.0), 2.6) * 0.75;
  // The room, all of it, folded into the edge.
  vec2 far = ball.xy + dir * R * (1.0 + 3.4 * pow(r, 3.0)), fu = vec2(far.x / view.x, 1.0 - far.y / view.y);
  c = mix(c, textureLod(room, clamp(fu, 0.0, 1.0), 2.0).rgb, 0.42 * pow(1.0 - z, 1.7));
  // One window, high on the left. It moves when you do.
  vec2 sun = normalize(vec2(-0.39, -0.92) + light * 0.4);
  float to = dot(dir, sun), arc = smoothstep(0.0, 0.22, length(p + sun * 0.30) - 1.02) * (1.0 - smoothstep(0.93, 0.95, r)) * smoothstep(0.35, 0.95, to);
  c = mix(c, vec3(1.0), arc * 0.92);
  vec2 hp = p - sun * 0.60; float sheen = exp(-dot(hp, hp) * 5.5); c += sheen * 0.10;
  float back = smoothstep(0.80, 0.93, r) * (1.0 - smoothstep(0.94, 0.965, r)) * smoothstep(0.90, 0.99, -to); c = mix(c, vec3(1.0), back * 0.62);
  float line = exp(-pow((r - 0.985) / 0.012, 2.0)); vec3 film = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + atan(p.y, p.x) * 2.0 + light.x * 2.0);
  c = mix(c, mix(vec3(1.0), film, 0.2), line * (0.25 + 0.55 * max(to, 0.0)));
  float a = edge * ball.w; vec3 gl = own * glow * ball.w;
  o = vec4(clamp(c, 0.0, 1.0) * a + gl, a);
}`

export type Slot = 'main' | 'find' | 'play' | 'more' | 'save'
interface Piece { at: number[]; v: number[]; ink: number; seen: boolean; /** Whether it was last in a phone's top corner. */ corner: boolean; /** How dark a finger on it makes it. */ down: number }
export interface Marble { el: HTMLElement | null; item: number; crop: number[]; /** Where it rests, and how large. */ x: number; y: number; r: number; at: number[]; v: number[]; wait: number; on: boolean; hot: boolean; lit: boolean; bob: number; bobbed?: number }
const ORDER: Slot[] = ['main', 'find', 'play', 'more', 'save']

/** The element each piece of glass is under, wherever the page put it. */
export const held: Record<Slot, HTMLElement | null> = { main: null, find: null, play: null, more: null, save: null }

export class Glass {
  private gl: WebGL2RenderingContext
  private shine; private body; private ball
  private none
  private rooms = new Map<number, { tex: WebGLTexture; fb: WebGLFramebuffer }>()
  private words; private pen = document.createElement('canvas').getContext('2d')!
  private written = ''
  private pieces: Record<Slot, Piece>
  /** The word the lens is on, and where a hand is holding it. */
  chosen: HTMLElement | null = null
  hold: number | null = null
  private lens = { at: [0, 0, 0, 0], v: [0, 0, 0, 0], on: 0 }
  marbles: Marble[] = []
  /** While someone's looking for something, a word can send every marble away and the next one bring them back. */
  looking = false
  private light: [number, number] = [0, 0]
  /** The glass that stays when everything else has gone quiet. */
  alone = false
  solid = matchMedia('(prefers-reduced-transparency: reduce)').matches
  private gpu: Gpu
  constructor(gpu: Gpu) {
    this.gpu = gpu
    const gl = (this.gl = gpu.gl)
    this.shine = program(gl, FULL, SHINE)
    this.body = program(gl, QUAD, BODY)
    this.ball = program(gl, QUAD, MARBLE)
    this.none = gl.createVertexArray()!
    this.words = gl.createTexture()!
    const piece = (ink = 0): Piece => ({ at: [0, 0, 0, 0], v: [0, 0, 0, 0], ink, seen: false, corner: false, down: 0 })
    this.pieces = { main: piece(), find: piece(), play: piece(1), more: piece(), save: piece() }
  }

  /** Takes a copy of what's on the screen inside a box, half as fine, so glass can bend it. Only as much as is needed: on a large screen the whole room is most of a frame's work.
   *  Gives back the box it really copied. */
  private copy(W: number, x0: number, y0: number, x1: number, y1: number): [number, number, number, number] {
    const { gl } = this, dw = gl.drawingBufferWidth, dh = gl.drawingBufferHeight, half = dw / W >= 1.5 ? 2 : 1, k = dw / W / half, most = Math.floor(dw / half), high = Math.floor(dh / half)
    const w = Math.min(most, Math.ceil(((x1 - x0) * k) / 128) * 128), h = Math.min(high, Math.ceil(((y1 - y0) * k) / 64) * 64)
    const l = clamp(Math.floor(((x0 + x1) / 2) * k - w / 2), 0, most - w), t = clamp(Math.floor(((y0 + y1) / 2) * k - h / 2), 0, high - h), key = w * 1e5 + h
    let room = this.rooms.get(key)
    gl.activeTexture(gl.TEXTURE5)
    if (room) this.rooms.delete(key)
    else {
      if (this.rooms.size > 5) { const [old, r] = this.rooms.entries().next().value!; gl.deleteTexture(r.tex); gl.deleteFramebuffer(r.fb); this.rooms.delete(old) }
      room = { tex: gl.createTexture()!, fb: gl.createFramebuffer()! }
      gl.bindTexture(gl.TEXTURE_2D, room.tex)
      gl.texStorage2D(gl.TEXTURE_2D, Math.min(6, Math.floor(Math.log2(Math.max(w, h))) + 1), gl.RGBA8, w, h)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, room.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, room.tex, 0)
    }
    this.rooms.set(key, room)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, room.fb)
    const top = dh - t * half
    gl.blitFramebuffer(l * half, top - h * half, (l + w) * half, top, 0, 0, w, h, gl.COLOR_BUFFER_BIT, half === 1 ? gl.NEAREST : gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, room.tex)
    gl.generateMipmap(gl.TEXTURE_2D)
    return [l / k, t / k, w / k, h / k]
  }
  /** The ledge shows the books and the pictures over them, upside down and fading. `far` is how quickly: on a phone it carries on past the bar and in behind Safari's. */
  reflect(W: number, H: number, floor: number, far: number, how: number) {
    if (how < 0.01 || floor > H) return
    const { gl, shine } = this, k = gl.drawingBufferWidth / W, deep = Math.min(H - floor, Math.max(280, far * 1.7)), win = this.copy(W, 0, floor - deep * 1.12 - 4, W, floor + 4)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, Math.max(0, Math.floor((H - floor - deep) * k)), gl.drawingBufferWidth, Math.ceil(deep * k))
    gl.useProgram(shine.p)
    gl.bindVertexArray(this.none)
    gl.uniform1i(shine.u('room'), 5)
    gl.uniform4f(shine.u('floor_'), floor, H, how, far)
    gl.uniform4f(shine.u('win'), ...win)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.SCISSOR_TEST)
    gl.activeTexture(gl.TEXTURE0)
  }
  /** Writes the choices once, so the lens has something to bend. */
  private write(el: HTMLElement, r: DOMRect) {
    if (r.width < 1) return
    const all = [...el.querySelectorAll<HTMLElement>('[data-word]')].map((e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return { t: e.textContent!, x: b.left - r.left + b.width / 2, y: b.top - r.top + b.height / 2, f: `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`, o: Number(e.dataset.word) || 1 } })
    const key = JSON.stringify(all.map((a) => [a.t, Math.round(a.x * 2), Math.round(a.y * 2), a.f])) + this.gpu.dpr
    if (key === this.written) return
    this.written = key
    const { pen, gl } = this, k = this.gpu.dpr, c = pen.canvas
    c.width = Math.ceil(r.width * k); c.height = Math.ceil(r.height * k)
    pen.setTransform(k, 0, 0, k, 0, 0)
    pen.fillStyle = '#fff'; pen.textAlign = 'center'; pen.textBaseline = 'alphabetic'
    for (const a of all) { pen.font = a.f; pen.globalAlpha = a.o; const m = pen.measureText('x'); pen.fillText(a.t, a.x, a.y + m.actualBoundingBoxAscent / 2 + 0.5) }
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, this.words)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  private spring(at: number[], v: number[], to: number[], dt: number, k: number, c: number, still: boolean) {
    let going = false
    for (let j = 0; j < at.length; j++) {
      if (still) { at[j] = to[j]; v[j] = 0; continue }
      // Small steps, so a slow frame never throws it.
      for (let n = 0, h = dt / 2; n < 2; n++) { v[j] += ((to[j] - at[j]) * k - v[j] * c) * h; at[j] += v[j] * h }
      if (Math.abs(to[j] - at[j]) > 0.04 || Math.abs(v[j]) > 0.6) going = true; else { at[j] = to[j]; v[j] = 0 }
    }
    return going
  }
  /** Moves every piece toward what the page says now, and draws them. True while anything's still moving. */
  /** The bar's own element. It goes down past the edge of the page as you go into a book and comes up again as you leave, with its words on it. */
  private dock: HTMLElement | null = null
  setDock(el: HTMLElement | null) { this.dock = el; if (el && this.dockAt) el.style.transform = this.dockAt }
  private dockAt = ''
  /** Search and Play in the top corner of a phone, or what you're looking for. It leaves past the top edge, the way the way back comes in. */
  private corner: HTMLElement | null = null
  setCorner(el: HTMLElement | null) { this.corner = el; if (el) el.style.transform = this.cornerAt }
  private cornerAt = ''
  private tall = 0
  private formed = false
  frame(o: { W: number; H: number; z: number; dt: number; now: number; dark: number; busy: number; chrome: number; still: boolean; pointer: { x: number; y: number; inside: boolean } }): boolean {
    const { gl, gpu, pieces, body } = this, { W, H, still } = o, dt = Math.min(0.033, o.dt)
    let going = false
    // The light leans with the hand.
    const lx = o.pointer.inside && !still ? clamp(o.pointer.x / W, 0, 1) * 2 - 1 : 0, ly = o.pointer.inside && !still ? clamp(o.pointer.y / H, 0, 1) * 2 - 1 : 0, le = 1 - Math.exp(-dt * 4)
    if (Math.abs(lx - this.light[0]) + Math.abs(ly - this.light[1]) > 0.004) going = true
    this.light[0] += (lx - this.light[0]) * le; this.light[1] += (ly - this.light[1]) * le
    const shown = this.alone ? 1 : o.chrome, main = pieces.main
    // Both follow how close you are, and nothing else, so they can be turned round at any moment.
    const sunk = smooth(0.03, 0.44, o.z), back = this.alone ? 1 : smooth(0.4, 0.74, o.z)
    if (this.dock && (!this.tall || !sunk)) this.tall = this.dock.offsetHeight + 76
    // Past the end of the room, which on an iPhone is some way below the window.
    const ride = sunk * (this.tall + sink())
    if (this.dock) {
      const at = sunk ? `translate3d(0,${ride.toFixed(1)}px,0)` : ''
      if (at !== this.dockAt) this.dock.style.transform = this.dockAt = at
    }
    const gone = -112 * sunk, off = sunk ? `translate3d(0,${gone.toFixed(1)}px,0)` : ''
    if (this.corner && off !== this.cornerAt) this.corner.style.transform = off
    this.cornerAt = off
    // The way back does the same past the top edge, at its full size.
    const high = (1 - back) * -112, lifted = high ? `translate3d(0,${high.toFixed(1)}px,0)` : ''
    if (held.more) { held.more.style.transform = lifted; held.more.style.opacity = '1'; held.more.style.pointerEvents = back < 0.5 ? 'none' : '' }
    let mr: DOMRect | null = null
    const shape = new Float32Array(PIECES * 4), ink = new Float32Array(PIECES)
    ORDER.forEach((s, n) => {
      const p = pieces[s], r = held[s]?.getBoundingClientRect(), corner = (p.corner = held[s] ? !!this.corner?.contains(held[s]) : p.corner), up = s === 'more' ? high : s === 'save' ? 0 : corner ? gone : ride, on = !!r && r.width > 0 && shown > 0.5 && (s !== 'more' || back > 0.01)
      if (s === 'main' && r) mr = r
      const hit = !!held[s]?.matches(':active, .down') && s !== 'main', press = hit ? 0.93 : 1
      const to = on ? [r!.left + r!.width / 2, r!.top - up + r!.height / 2, (r!.width / 2) * press, (r!.height / 2) * press] : [p.at[0], p.at[1], 0, 0]
      // Glass never crosses the room. When it's needed somewhere else, it forms there. What's there when the page opens is already whole.
      // In a phone's corner that goes for anywhere it isn't already touching.
      const off = Math.abs(to[0] - p.at[0])
      if (on && (!p.seen || off > 320 || (corner && off > to[2] + p.at[2]))) { const k = this.formed ? 0.6 : 1; p.at = [to[0], to[1], to[2] * k, to[3] * k]; p.v = [0, 0, 0, 0]; p.seen = true }
      // Its words change all at once, so the glass is never narrower than they are.
      if (s === 'more' && p.seen && on && press === 1 && to[2] > p.at[2]) { p.at[0] = to[0]; p.at[2] = to[2]; p.v[0] = p.v[2] = 0 }
      if (!p.seen) return
      const goes = this.spring(p.at, p.v, to, dt, on ? 240 : 320, on ? 25 : 34, still || (s === 'more' && !this.alone && back < 1))
      going = goes || going
      if (!on && !goes) p.seen = false
      shape.set([p.at[0], p.at[1] + up, Math.max(0, p.at[2]), Math.max(0, p.at[3])], n * 4)
      // Search is only a picture of a glass there, so it plainly goes dark under a finger.
      const dark = corner && s === 'find' && hit ? 0.9 : 0
      if (p.down !== dark) { p.down = still || Math.abs(dark - p.down) < 0.02 ? dark : p.down + (dark - p.down) * (1 - Math.exp(-dt * 26)); going = true }
      ink[n] = Math.max(p.ink, p.down)
    })
    this.formed = true
    // The lens, on the word that's chosen or wherever a hand has it.
    const L = this.lens, word = this.chosen?.isConnected && mr && held.main?.contains(this.chosen) ? this.chosen.getBoundingClientRect() : null
    L.on = still ? Number(!!word) : clamp(L.on + (word ? dt * 6 : -dt * 9), 0, 1)
    if (word && mr) {
      const b: DOMRect = mr, pad = 5, to = [word.left + word.width / 2 - b.left - b.width / 2, word.top + word.height / 2 - b.top - b.height / 2, word.width / 2, b.height / 2 - pad]
      if (this.hold !== null) { to[0] = clamp(this.hold - b.left - b.width / 2, -b.width / 2 + to[2] + pad, b.width / 2 - to[2] - pad); to[2] *= 1.05; to[3] += 3 }
      if (!L.at[2]) L.at = [...to]
      going = this.spring(L.at, L.v, to, dt, this.hold !== null ? 620 : 210, this.hold !== null ? 42 : 22, still) || going
    }
    if (mr) this.write(held.main!, mr)
    if (L.on > 0 && L.on < 1) going = true
    const fast = Math.min(26, Math.abs(L.v[0]) * 0.022)
    // What's there to be drawn, and how much room it takes.
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
    for (let n = 0; n < PIECES; n++) if (shape[n * 4 + 3] > 1) { x0 = Math.min(x0, shape[n * 4] - shape[n * 4 + 2]); x1 = Math.max(x1, shape[n * 4] + shape[n * 4 + 2]); y0 = Math.min(y0, shape[n * 4 + 1] - shape[n * 4 + 3]); y1 = Math.max(y1, shape[n * 4 + 1] + shape[n * 4 + 3]) }
    const balls = this.roll(o, dt) 
    going = balls.going || going
    if (x1 < x0 && !balls.any) return going
    // A marble has the whole room in its rim. The bar only has what's near it.
    const all = balls.any ? this.copy(W, 0, 0, W, H) : null
    gl.bindVertexArray(this.none)
    if (all) this.drawMarbles(W, H, o.dark, o.now)
    if (x1 >= x0) {
      gl.useProgram(body.p)
      gl.activeTexture(gl.TEXTURE6)
      gl.bindTexture(gl.TEXTURE_2D, this.words)
      gl.uniform1i(body.u('room'), 5)
      gl.uniform1i(body.u('words'), 6)
      gl.uniform2f(body.u('view'), W, H)
      gl.uniform2f(body.u('light'), ...this.light)
      gl.uniform4fv(body.u('shape'), shape)
      gl.uniform1fv(body.u('ink'), ink)
      gl.uniform4f(body.u('lens'), main.at[0] + L.at[0], main.at[1] + ride + L.at[1], L.at[2] + fast, Math.max(4, L.at[3] - fast * 0.2))
      gl.uniform1f(body.u('pull'), W < 700 ? 1.2 : 7)
      gl.uniform1f(body.u('lensOn'), main.at[3] > 14 ? smooth(0, 1, L.on) : 0)
      gl.uniform1f(body.u('wordsOn'), main.at[3] > 14 && (mr || L.on > 0) ? 1 : 0)
      const pw = this.pen.canvas.width / gpu.dpr, ph = this.pen.canvas.height / gpu.dpr
      gl.uniform4f(body.u('page'), main.at[0] - pw / 2, main.at[1] + ride - ph / 2, pw, ph)
      gl.uniform1f(body.u('dark'), o.dark)
      gl.uniform1f(body.u('rim'), lying(W, innerHeight) ? 6 : 26)
      gl.uniform1f(body.u('busy'), o.busy)
      gl.uniform1f(body.u('solid'), this.solid ? 1 : 0)
      gl.uniform1f(body.u('dpr'), gpu.dpr)
      gl.uniform1f(body.u('t'), o.now)
      // The ones in the corner are far from the ones on the ledge, so each group gets a rectangle of its own.
      const groups: number[][] = []
      for (let n = 0; n < PIECES; n++) {
        if (shape[n * 4 + 3] <= 1) continue
        const b = [shape[n * 4] - shape[n * 4 + 2] - 42, shape[n * 4 + 1] - shape[n * 4 + 3] - 34, shape[n * 4] + shape[n * 4 + 2] + 42, shape[n * 4 + 1] + shape[n * 4 + 3] + 52]
        for (let k = groups.length - 1; k >= 0; k--) { const g = groups[k]; if (g[0] < b[2] && g[2] > b[0] && g[1] < b[3] && g[3] > b[1]) { b[0] = Math.min(b[0], g[0]); b[1] = Math.min(b[1], g[1]); b[2] = Math.max(b[2], g[2]); b[3] = Math.max(b[3], g[3]); groups.splice(k, 1) } }
        groups.push(b)
      }
      for (const b of groups) {
        if (b[1] > H || b[3] < 0) continue
        const win = all ?? this.copy(W, b[0] - 30, b[1] - 30, b[2] + 30, b[3] + 30)
        gl.activeTexture(gl.TEXTURE5)
        gl.uniform4f(body.u('win'), ...win)
        gl.uniform4f(body.u('at'), (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, (b[2] - b[0]) / 2, (b[3] - b[1]) / 2); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4) }
    }
    gl.activeTexture(gl.TEXTURE0)
    return going
  }

  /** The marbles ride up out of the search glass, settle, and make room for the one you point at. */
  private roll(o: { W: number; H: number; now: number; still: boolean }, dt: number) {
    let any = false, going = false
    const { at } = this.pieces.find, hot = this.marbles.find((m) => m.hot && m.on)
    for (const m of this.marbles) {
      // Shrunk to nothing, it's done. Until then it sinks a little as it goes.
      if (!m.on && m.at[2] < 0.5) { m.at[2] = 0; m.v = [0, 0, 0]; this.stand(m); continue }
      if (m.on && m.wait > 0) { m.wait -= dt; going = true; if (m.wait > 0 && !o.still) { this.stand(m); continue } if (!m.at[2]) { m.at[0] = at[0]; m.at[1] = at[1] } }
      let x = m.x, y = m.y, r = m.on ? m.r * (m.hot ? 1.16 : m.lit ? 1.1 : 1) : 0
      if (hot && hot !== m) { const dx = m.x - hot.x, dy = m.y - hot.y, d = Math.hypot(dx, dy) || 1, push = m.r * 0.34 * Math.exp(-Math.pow(d / (m.r * 3.4), 2)); x += (dx / d) * push; y += (dy / d) * push; r *= 1 - 0.05 * Math.exp(-Math.pow(d / (m.r * 3), 2)) }
      if (!m.on) { x = m.at[0]; y = m.at[1] + 6 }
      const goes = this.spring(m.at, m.v, [x, y, r], dt, m.on ? 120 : 300, m.on ? 16 : 34, o.still)
      going = goes || going || (m.on && !o.still)
      if (m.at[2] > 0.5) any = true
      this.stand(m, o.still ? 0 : Math.sin(o.now * 0.9 + m.y * 0.012) * 1.8)
    }
    if (this.marbles.length && !this.looking && !going && !any && !this.marbles.some((m) => m.on)) this.marbles = []
    return { any, going }
  }
  private stand(m: Marble, bob = 0) {
    const e = m.el
    if (!e) return
    const k = clamp(m.at[2] / m.r, 0, 1.2)
    // The words under it keep their line. Only the glass bobs.
    e.style.transform = `translate3d(${m.at[0].toFixed(1)}px,${m.at[1].toFixed(1)}px,0) scale(${k.toFixed(3)})`
    e.style.opacity = smooth(0.35, 0.95, k).toFixed(2)
    m.bobbed = bob
  }
  private drawMarbles(W: number, H: number, dark: number, now: number) {
    const { gl, gpu, ball } = this, { tex } = gpu, across = gpu.cat.micro.page / gpu.cat.micro.cell, s = tex.mid.spec
    gl.useProgram(ball.p)
    ;[tex.sheets.tex, tex.mid.tex].forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D_ARRAY, x) })
    gl.uniform1i(ball.u('micro'), 0); gl.uniform1i(ball.u('tint'), 7); gl.uniform1i(ball.u('mid'), 1); gl.uniform1i(ball.u('room'), 5)
    gl.uniform4f(ball.u('microGrid'), across, across * across, 1 / across, 0.75 / gpu.cat.micro.cell)
    gl.uniform4f(ball.u('midGrid'), s.grid[0], s.grid[1], 1 / s.cell[0], 1 / s.cell[1])
    gl.uniform2f(ball.u('view'), W, H); gl.uniform2f(ball.u('light'), ...this.light)
    gl.uniform1f(ball.u('dpr'), gpu.dpr); gl.uniform1f(ball.u('dark'), dark)
    for (const m of [...this.marbles].sort((a, b) => Number(a.hot) - Number(b.hot))) {
      const [x, y0, r] = m.at, y = y0 + (m.bobbed ?? 0)
      if (r < 1) continue
      const it = gpu.cat.items[m.item], sl = tex.mid.slotOf[m.item]
      gl.uniform4f(ball.u('ball'), x, y, r, smooth(0.05, 0.4, r / m.r))
      gl.uniform4f(ball.u('pic'), it.w / it.h, it.fx ?? 0.5, it.fy ?? 0.42, 0)
      gl.uniform4f(ball.u('slot'), gpu.cellOf(m.item), sl, sl >= 0 ? clamp((now - tex.mid.since[m.item]) / 0.18, 0, 1) : 0, m.lit ? 1 : 0)
      gl.uniform4f(ball.u('more'), m.crop[0], m.crop[1], m.crop[2], m.crop[3])
      gl.uniform4f(ball.u('at'), x, y, r * 1.65, r * 1.65)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }
}
