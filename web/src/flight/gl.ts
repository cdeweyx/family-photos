// Draws the space: pictures with soft focus and a little of their own light, their reflections in black water, words and dust.
import type { Catalog } from '../core/types.ts'
import { Textures } from '../core/textures.ts'
import { FLOOR } from './layout.ts'

export const STRIDE = 24
const TEXT_W = 2048, TEXT_H = 512

export interface Camera { x: number; y: number; z: number; yaw: number; pitch: number; tan: number; aspect: number }

const QUAD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 i0; layout(location=1) in vec4 i1; layout(location=2) in vec4 i2;
layout(location=3) in vec4 i3; layout(location=4) in vec4 i4; layout(location=5) in vec4 i5;
uniform vec3 uCam, uR, uU, uF; uniform vec2 uLens; uniform float uMirror, uFloor;
out vec2 vUv; out vec2 vP; out vec3 vW; out float vD;
flat out vec4 f1, f2, f3, f4, f5;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) - .5;
  vec2 size = i1.xy, full = size + 2. * i1.w;
  vec2 p = c * full;
  vec3 w = i0.xyz + vec3(cos(i0.w), 0., -sin(i0.w)) * p.x + vec3(0., p.y, 0.);
  // At speed a picture is drawn out along the path, so it reads as a streak of its own colors.
  w.z += -sign(i0.x) * c.x * i1.z;
  w.y = mix(w.y, 2. * uFloor - w.y, uMirror);
  vec3 r = w - uCam;
  float d = dot(r, uF);
  gl_Position = vec4(dot(r, uR) / uLens.x, dot(r, uU) / uLens.y, d - .1, d);
  vUv = vec2(p.x / size.x + .5, .5 - p.y / size.y);
  vP = p; vW = w; vD = d;
  f1 = i1; f2 = i2; f3 = i3; f4 = i4; f5 = i5;
}`

const QUAD_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 vUv; in vec2 vP; in vec3 vW; in float vD;
flat in vec4 f1, f2, f3, f4, f5;
uniform sampler2DArray tMicro, tMid, tLarge, tFlip, tText; uniform sampler2D tFocus;
uniform vec2 uRes; uniform float uMirror, uFloor, uDeep, uTime, uPage, uFocusLods, uVig;
out vec4 o;
float L;
vec2 keep(vec2 uv, float lod, vec2 cell){ vec2 e = .5 * exp2(lod) / cell; return clamp(uv, e, 1. - e); }
vec3 micro(vec2 uv, float l){
  float per = uPage / 64., lod = clamp(l + 6., 0., 4.), n = f2.x;
  uv = keep(uv, lod, vec2(64.));
  float page = floor(n / (per * per)); n -= page * per * per;
  return textureLod(tMicro, vec3((vec2(mod(n, per), floor(n / per)) + uv) / per, page), lod).rgb;
}
vec3 mid(vec2 uv, float l){
  float lod = clamp(l + 8.32, 0., 3.), n = f2.y;
  uv = keep(uv, lod, vec2(320.));
  float page = floor(n / 36.); n -= page * 36.;
  return textureLod(tMid, vec3((vec2(mod(n, 6.), floor(n / 6.)) + uv) / 6., page), lod).rgb;
}
vec3 flip(vec2 uv, float l){
  float lod = clamp(l + 7.4, 0., 1.), n = f5.w;
  uv = keep(uv, lod, vec2(192., 144.));
  return textureLod(tFlip, vec3((vec2(mod(n, 6.), floor(n / 6.)) + uv) / vec2(6., 4.), f2.w), lod).rgb;
}
vec3 look(vec2 uv, float l){
  vec3 c = f3.x < 1. ? micro(uv, l) : vec3(0.);
  if (f3.x > 0.) c = mix(c, mid(uv, l), f3.x);
  if (f3.y > 0. && l < -7.) c = mix(c, textureLod(tLarge, vec3(uv, f2.z), max(0., l + 10.32)).rgb, f3.y);
  if (f3.z > 0.) c = mix(c, flip(uv, l), f3.z);
  if (f3.w > 0.) c = mix(c, textureLod(tFocus, uv, clamp(l + uFocusLods, 0., 12.)).rgb, f3.w);
  return c;
}
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))) - .5; }
void main(){
  vec2 gx = dFdx(vUv), gy = dFdy(vUv);
  float aa = max(length(dFdx(vP)), length(dFdy(vP)));
  L = log2(max(max(length(gx), length(gy)), 1e-7));
  float light = f4.x, alpha = f4.y, blur = f4.z;
  vec2 uv = vUv, p = vP;
  float under = uFloor - vW.y;
  if (uMirror > .5) {
    if (under < 0.) discard;
    float far = clamp(vD / 40., 0., 1.);
    float amp = (.012 + .05 * min(under, 2.)) * min(1., uDeep * 1.6);
    float a = vW.y * 21. + uTime * 1.3 + vW.z * 2., b = vW.y * 47. - uTime * 1.9 + vW.x * 1.7;
    float r = (sin(a) * .6 + sin(b) * .4) * amp;
    uv.x += r * .5 / max(.3, f1.x); p.x += r * .5;
    blur = max(blur, mix(f1.y * .3, .13 + .13 * under, min(1., uDeep * 1.6)));
    light *= mix(.62, .85, far) * exp(-under * uDeep) * smoothstep(0., .03, under);
  }
  if (f2.x < 0.) {
    // Words. They only have a shape and a brightness.
    float n = -1. - f2.x, lod = max(0., log2(max(length(gx) * 2048. * f5.w, length(gy) * 512.)));
    if (blur > 0.) lod = max(lod, log2(max(1., blur / f1.y * 512.)) - .5);
    vec2 t = vec2((uv.x - .5) * f5.w + .5, uv.y);
    if (abs(uv.x - .5) > .5 || abs(uv.y - .5) > .5) discard;
    float a = textureLod(tText, vec3(t, n), min(lod, 6.)).r * alpha;
    vec3 c = f5.rgb * light * a;
    if (uMirror > .5) c *= min(1., uDeep * 1.7);
    o = vec4(c + grain(gl_FragCoord.xy) / 255. * a, uMirror > .5 ? 0. : a * f4.w);
    return;
  }
  vec2 q = abs(p) - f1.xy * .5 + .012;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .012;
  float soft = max(aa * .75, blur);
  float a = 1. - smoothstep(-soft, soft, d);
  vec3 c = vec3(0.);
  if (a > 0.002) {
    vec2 r = blur / f1.xy;
    float br = max(r.x, r.y), bl = max(L, log2(max(br * .7, 1e-7)));
    if (br < .002) c = look(uv, L);
    else {
      c = look(uv, bl) * .28;
      c += (look(uv + r * vec2(.72, .26), bl) + look(uv + r * vec2(-.26, .72), bl) + look(uv + r * vec2(-.72, -.26), bl) + look(uv + r * vec2(.26, -.72), bl)) * .18;
    }
  }
  vec3 col = c * light * a;
  // The light a picture throws into the dark around it.
  if (f1.w > 0.) {
    float g = clamp(1. - max(d, 0.) / f1.w, 0., 1.);
    col += f5.rgb * light * f4.w * g * g * g * (1. - a);
  }
  vec2 s = gl_FragCoord.xy / uRes - .5;
  col *= 1. - uVig * smoothstep(.12, .62, dot(s, s) * 1.6);
  o = vec4(col * alpha + grain(gl_FragCoord.xy) / 255. * step(.004, col.r + col.g + col.b), a * alpha);
  if (uMirror > .5) o.a *= .8;
}`

const FULL_VS = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`
const BACK_FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec3 uTint; uniform float uHorizon, uKeep, uSky, uDawnX; uniform vec3 uDawn;
out vec4 o;
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))) - .5; }
void main(){
  vec2 p = gl_FragCoord.xy / uRes;
  float y = p.y - uHorizon;
  float side = 1. - .75 * smoothstep(.1, .62, abs(p.x - .5));
  float up = exp(-abs(y) * (y > 0. ? 7. : 11.));
  vec3 c = vec3(.012, .0125, .0155) + uTint * up * side * uSky;
  // In the empty years, the light of the next pictures shows on the horizon long before they do.
  float w = p.x - uDawnX;
  c += uDawn * exp(-w * w * 9.) * (exp(-abs(y) * 30.) * .8 + .32 * exp(-abs(y) * 6.)) * (y < 0. ? .55 : 1.) + (y < 0. ? uDawn * exp(-w * w * 160.) * exp(y * 5.) * .22 : vec3(0.));
  if (y < 0.) c *= .82;
  c += grain(gl_FragCoord.xy) * 1.6 / 255.;
  o = vec4(max(c, 0.) * uKeep, uKeep);
}`
const DUST_VS = `#version 300 es
precision highp float;
uniform vec3 uCam, uR, uU, uF; uniform vec2 uLens; uniform float uOff, uTime, uPx, uFade, uFloor;
out float vA;
float h(float n){ return fract(sin(n * 127.1) * 43758.5453); }
void main(){
  float n = float(gl_VertexID);
  vec3 b = vec3(h(n + .1), h(n + 7.3), h(n + 3.7));
  vec3 p = vec3((b.x - .5) * 26., uFloor + .1 + b.y * 7., mod(b.z * 64. - uOff, 64.) - 4.);
  p.x += sin(uTime * .12 + n) * .3; p.y += sin(uTime * .09 + n * 2.) * .2;
  vec3 r = p - vec3(uCam.xy, 0.);
  float d = dot(r, uF);
  gl_Position = vec4(dot(r, uR) / uLens.x, dot(r, uU) / uLens.y, d - .1, d);
  gl_PointSize = clamp(uPx * .012 / max(d, .4), 1.2, 7.);
  vA = uFade * smoothstep(.3, 2.5, d) * smoothstep(60., 20., d) * (.15 + .85 * h(n + 11.)) / max(1., gl_PointSize * .6);
}`
const DUST_FS = `#version 300 es
precision highp float; in float vA; uniform vec3 uTint; out vec4 o;
void main(){ float r = length(gl_PointCoord - .5); o = vec4((uTint * .6 + .4) * vA * smoothstep(.5, .1, r), 0.); }`

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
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
  const at: Record<string, WebGLUniformLocation | null> = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < n; i++) {
    const u = gl.getActiveUniform(p, i)!
    at[u.name] = gl.getUniformLocation(p, u.name)
  }
  return { p, at }
}

export class Painter {
  readonly gl: WebGL2RenderingContext
  readonly tex: Textures
  readonly data: Float32Array
  readonly max: number
  /** How wide each line of words is, as a share of its layer. */
  readonly textWide: number[] = []
  focus: WebGLTexture
  readonly none: WebGLTexture
  focusLods = 0
  private quad; private back; private dust
  private buf: WebGLBuffer; private vao: WebGLVertexArrayObject; private bare: WebGLVertexArrayObject
  private text: WebGLTexture | null = null
  private page: number
  constructor(canvas: HTMLCanvasElement, cat: Catalog, max: number, small: boolean) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    if (!gl) throw new Error('This browser can’t draw in 3D. Try Chrome or Safari.')
    this.gl = gl
    this.max = max
    this.page = cat.micro.page
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    this.tex = new Textures(gl, cat, small)
    // The first write to each size of a big texture makes the graphics card clear all of it, which can take a quarter second.
    // Touch them all now, while the screen is still black.
    for (const pool of [this.tex.mid, this.tex.large, this.tex.flip]) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, pool.tex)
      for (let m = 0; m < pool.spec.mips; m++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, m, 0, 0, 0, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    }
    this.quad = program(gl, QUAD_VS, QUAD_FS)
    this.back = program(gl, FULL_VS, BACK_FS)
    this.dust = program(gl, DUST_VS, DUST_FS)
    this.data = new Float32Array(max * STRIDE)
    this.buf = gl.createBuffer()!
    this.vao = gl.createVertexArray()!
    this.bare = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 6; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
    this.focus = this.none = this.blank()
    gl.useProgram(this.quad.p)
    ;['tMicro', 'tMid', 'tLarge', 'tFlip', 'tText', 'tFocus'].forEach((n, i) => gl.uniform1i(this.quad.at[n], i))
  }
  blank() {
    const gl = this.gl
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return t
  }
  /** One layer per line of words, drawn once with the system's own type. */
  setText(lines: { text: string; year: boolean }[]) {
    const gl = this.gl
    this.text = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.text)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 7, gl.R8, TEXT_W, TEXT_H, Math.max(1, lines.length))
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const c = new OffscreenCanvas(TEXT_W, TEXT_H)
    const g = c.getContext('2d', { willReadFrequently: true })!
    lines.forEach((l, i) => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, TEXT_W, TEXT_H)
      g.fillStyle = '#fff'
      g.textAlign = 'center'
      g.textBaseline = 'alphabetic'
      const px = l.year ? 560 : 150
      g.letterSpacing = l.year ? '-20px' : '-3px'
      g.font = `${l.year ? 500 : 400} ${px}px -apple-system, system-ui, sans-serif`
      g.fillText(l.text, TEXT_W / 2, l.year ? 455 : 300, TEXT_W - 40)
      this.textWide[i] = Math.min(1, (g.measureText(l.text).width + 60) / TEXT_W)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, TEXT_W, TEXT_H, 1, gl.RED, gl.UNSIGNED_BYTE, c)
    })
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
  }
  draw(cam: Camera, count: number, o: { time: number; tint: number[]; sky: number; keep: number; off: number; dust: number; vig: number; deep: number; dawn: number[]; dawnX: number }) {
    const gl = this.gl
    const { width, height } = gl.canvas
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch)
    const R = [cy, 0, -sy], F = [sy * cp, -sp, cy * cp], U = [sy * sp, cp, cy * sp]
    const lens = [cam.tan * cam.aspect, cam.tan]
    gl.viewport(0, 0, width, height)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    gl.bindVertexArray(this.bare)
    gl.useProgram(this.back.p)
    gl.uniform2f(this.back.at.uRes, width, height)
    gl.uniform3fv(this.back.at.uTint, o.tint)
    gl.uniform1f(this.back.at.uHorizon, 0.5 + Math.tan(cam.pitch) / cam.tan / 2)
    gl.uniform1f(this.back.at.uKeep, o.keep)
    gl.uniform1f(this.back.at.uSky, o.sky)
    gl.uniform3fv(this.back.at.uDawn, o.dawn)
    gl.uniform1f(this.back.at.uDawnX, o.dawnX)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, count * STRIDE)
    const bind = (n: number, t: WebGLTexture | null, k: number = gl.TEXTURE_2D_ARRAY) => {
      gl.activeTexture(gl.TEXTURE0 + n)
      gl.bindTexture(k, t)
    }
    bind(0, this.tex.micro)
    bind(1, this.tex.mid.tex)
    bind(2, this.tex.large.tex)
    bind(3, this.tex.flip.tex)
    bind(4, this.text)
    bind(5, this.focus, gl.TEXTURE_2D)
    gl.activeTexture(gl.TEXTURE0 + 7)
    const { p, at } = this.quad
    gl.useProgram(p)
    gl.uniform3f(at.uCam, cam.x, cam.y, cam.z)
    gl.uniform3fv(at.uR, R)
    gl.uniform3fv(at.uU, U)
    gl.uniform3fv(at.uF, F)
    gl.uniform2fv(at.uLens, lens)
    gl.uniform2f(at.uRes, width, height)
    gl.uniform1f(at.uFloor, FLOOR)
    gl.uniform1f(at.uTime, o.time)
    gl.uniform1f(at.uPage, this.page)
    gl.uniform1f(at.uVig, o.vig)
    gl.uniform1f(at.uDeep, o.deep)
    gl.uniform1f(at.uFocusLods, this.focusLods)
    gl.bindVertexArray(this.vao)
    for (const mirror of [1, 0]) {
      gl.uniform1f(at.uMirror, mirror)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
    }

    if (o.dust > 0.01) {
      const d = this.dust
      gl.useProgram(d.p)
      gl.bindVertexArray(this.bare)
      gl.uniform3f(d.at.uCam, cam.x, cam.y, cam.z)
      gl.uniform3fv(d.at.uR, R)
      gl.uniform3fv(d.at.uU, U)
      gl.uniform3fv(d.at.uF, F)
      gl.uniform2fv(d.at.uLens, lens)
      gl.uniform1f(d.at.uOff, o.off % 64)
      gl.uniform1f(d.at.uTime, o.time)
      gl.uniform1f(d.at.uPx, height)
      gl.uniform1f(d.at.uFade, o.dust)
      gl.uniform1f(d.at.uFloor, FLOOR)
      gl.uniform3fv(d.at.uTint, o.tint)
      gl.drawArrays(gl.POINTS, 0, 260)
    }
    gl.bindVertexArray(null)
  }
}
