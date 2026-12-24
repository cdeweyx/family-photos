// Draws prints on a pile so that one face never moves. Everything else in the picture turns and scales around the eyes.
import { Decoder } from '../core/textures.ts'

export interface Print { url: string; rot: number; w: number; h: number; eyes: [number, number, number, number] }
interface Loaded { tex: WebGLTexture; used: number }
export interface Panel { x: number; y: number; w: number; h: number; eyeY: number; span: number }
export interface Placed { print: Print; alpha: number; light: number; lift: number }

const VS = `#version 300 es
precision highp float;
uniform vec2 view;
uniform vec4 m;      // scale*cos, scale*sin, x, y: picture pixels to screen
uniform vec4 mid;    // eye middle in picture pixels, picture size
uniform float grow;
out vec2 p;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  p = mix(vec2(-grow), mid.zw + grow, c);
  vec2 d = p - mid.xy;
  vec2 q = vec2(d.x * m.x - d.y * m.y, d.x * m.y + d.y * m.x) + m.zw;
  gl_Position = vec4(q.x / view.x * 2.0 - 1.0, 1.0 - q.y / view.y * 2.0, 0.0, 1.0);
}`
const FS = `#version 300 es
precision highp float;
in vec2 p;
uniform sampler2D pic;
uniform vec4 mid;
uniform vec4 look;   // alpha, light, corner, pixels per css px
uniform float grow;
uniform float soft;  // above 0: a blurred copy that fills the room behind the print
out vec4 o;
float box(vec2 q, vec2 b, float r) { vec2 d = abs(q) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
void main() {
  if (soft > 0.0) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 24; i++) {
      float f = float(i) + 0.5, a = f * 2.39996;
      sum += textureLod(pic, p / mid.zw + sqrt(f / 24.0) * 0.11 * vec2(cos(a), sin(a)), soft).rgb;
    }
    o = vec4(sum / 24.0 * look.y, 1.0) * look.x;
    return;
  }
  // The print melts into its own blurred copy, so a turned picture never shows a crooked edge.
  vec2 h = mid.zw * 0.5;
  float d = box(p - h, h, look.z);
  float edge = smoothstep(0.0, look.z, -d);
  vec3 c = texture(pic, p / mid.zw).rgb * look.y;
  o = vec4(c, 1.0) * edge * look.x;
}`

export class FaceGl {
  private gl: WebGL2RenderingContext
  private p: WebGLProgram
  private u: Record<string, WebGLUniformLocation | null> = {}
  private dec = new Decoder(3)
  private have = new Map<string, Loaded>()
  private coming = new Set<string>()
  private canvas: HTMLCanvasElement
  private n = 0
  private W = 0
  private H = 0
  private dpr = 1
  onLoad: () => void = () => {}
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })!
    this.gl = gl
    const p = gl.createProgram()!
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const s = gl.createShader(t)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? '')
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    this.p = p
    for (const n of ['view', 'm', 'mid', 'grow', 'pic', 'look', 'soft']) this.u[n] = gl.getUniformLocation(p, n)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
  size(w: number, h: number, dpr: number) {
    this.W = w
    this.H = h
    this.dpr = dpr
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
  }
  ready(p: Print) { return this.have.has(p.url) }
  want(list: Print[]) {
    for (const p of list) {
      if (this.have.has(p.url) || this.coming.has(p.url) || this.coming.size > 5) continue
      this.coming.add(p.url)
      this.dec.get({ url: p.url, w: 0, h: 0, mips: 1, rot: p.rot, fit: 'none' }, (b) => {
        this.coming.delete(p.url)
        if (!b) return
        const { gl } = this
        const tex = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, b[0])
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        b[0].close()
        this.have.set(p.url, { tex, used: this.n })
        this.trim()
        this.onLoad()
      })
    }
  }
  private trim() {
    if (this.have.size <= 48) return
    const old = [...this.have].sort((a, b) => a[1].used - b[1].used).slice(0, this.have.size - 48)
    for (const [k, v] of old) { this.gl.deleteTexture(v.tex); this.have.delete(k) }
  }
  begin() {
    const { gl } = this
    this.n++
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.disable(gl.SCISSOR_TEST)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }
  panel(b: Panel, pile: Placed[]) {
    const { gl, u, dpr } = this
    gl.useProgram(this.p)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(Math.round(b.x * dpr), Math.round((this.H - b.y - b.h) * dpr), Math.round(b.w * dpr), Math.round(b.h * dpr))
    gl.uniform2f(u.view, this.W, this.H)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(u.pic, 0)
    // The last two pictures, blurred and dim, so a small print never sits in a black hole.
    gl.uniform1f(u.grow, 0)
    for (const { print: p, alpha, light } of pile.slice(-2)) {
      const t = this.have.get(p.url)
      if (!t || alpha <= 0.002) continue
      const s = Math.max(b.w / p.w, b.h / p.h) * 1.2
      gl.uniform4f(u.m, s, 0, b.x + b.w / 2, b.y + b.h / 2)
      gl.uniform4f(u.mid, p.w / 2, p.h / 2, p.w, p.h)
      gl.uniform1f(u.soft, Math.max(1, Math.log2(Math.max(p.w, p.h)) - 5.2))
      gl.uniform4f(u.look, alpha, 0.82 * Math.min(1, light * 1.6), 0, 1)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    gl.uniform1f(u.soft, 0)
    for (const { print: p, alpha, light, lift } of pile) {
      const t = this.have.get(p.url)
      if (!t || alpha <= 0.002) continue
      t.used = this.n
      const lx = p.eyes[0] * p.w, ly = p.eyes[1] * p.h, rx = p.eyes[2] * p.w, ry = p.eyes[3] * p.h
      const gap = Math.max(1, Math.hypot(rx - lx, ry - ly))
      const a = -Math.atan2(ry - ly, rx - lx)
      const s = (b.span / gap) * lift
      gl.uniform4f(u.m, s * Math.cos(a), s * Math.sin(a), b.x + b.w / 2, b.y + b.eyeY)
      gl.uniform4f(u.mid, (lx + rx) / 2, (ly + ry) / 2, p.w, p.h)
      gl.uniform1f(u.grow, 0)
      gl.uniform4f(u.look, alpha, light, Math.min(110 / s, Math.min(p.w, p.h) * 0.3), s * dpr)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    gl.disable(gl.SCISSOR_TEST)
  }
}
