import type { Textures } from '../core/textures.ts'
import * as S from './shaders.ts'

type GL = WebGL2RenderingContext
interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation> }

function program(gl: GL, vs: string, fs: string): Prog {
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
  const u: Prog['u'] = {}
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i)!.name.replace('[0]', '')
    u[name] = gl.getUniformLocation(p, name)!
  }
  return { p, u }
}

/** Which copy of a picture to read, and how. src: 0 micro, 1 mid, 2 large, 3 flipbook, 4 its own texture, -1 bare lamp. */
export interface Copy { src: number; cell: [number, number, number, number]; layer: number; lod: number; w: number; h: number; tex: WebGLTexture | null; tape?: boolean }
export interface Layer { copy: Copy; win: [number, number, number, number]; move: [number, number, number, number]; crop: [number, number, number, number]; weight: number; gain: number }
export interface Frame {
  layers: Layer[]
  gate: [number, number, number, number]
  /** How much of the light reaches the room. */
  spill: number
  radius: number
  lamp: number
  /** How long light lingers, in seconds. 0 is crisp. */
  linger: number
  lightLinger: number
  table: { data: Float32Array; n: number; tex: WebGLTexture | null } | null
  strip: { cols: Float32Array; w: number; x0: number; x1: number; bottom: number; head: number; headH: number; lit: number; show: number } | null
  dust: Float32Array
  foot: number
  /** 0 to 1: puts back the depth that mixing many pictures washes out. */
  punch: number
  dt: number
  time: number
}
interface Target { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }
const LW = 192

export class Renderer {
  w = 1
  h = 1
  dpr = 1
  readonly gl: GL
  private tx: Textures
  private gate: Prog
  private table: Prog
  private blur: Prog
  private room: Prog
  private copy: Prog
  private raw: Prog
  private strip: Prog
  private dust: Prog
  private none: WebGLVertexArrayObject
  private inst: WebGLVertexArrayObject
  private instBuf: WebGLBuffer
  private dustVao: WebGLVertexArrayObject
  private dustBuf: WebGLBuffer
  private cols: WebGLTexture
  private colW = 0
  private blank: WebGLTexture
  private scene!: Target
  private held!: Target
  private light: Target[] = []
  private fresh = true
  constructor(gl: GL, tx: Textures) {
    this.gl = gl
    this.tx = tx
    gl.getExtension('EXT_color_buffer_float')
    gl.getExtension('EXT_color_buffer_half_float')
    this.gate = program(gl, S.QUAD, S.GATE)
    this.table = program(gl, S.TABLE_V, S.TABLE_F)
    this.blur = program(gl, S.QUAD, S.BLUR)
    this.room = program(gl, S.QUAD, S.ROOM)
    this.copy = program(gl, S.QUAD, S.COPY)
    this.raw = program(gl, S.QUAD, S.RAW)
    this.strip = program(gl, S.QUAD, S.STRIP)
    this.dust = program(gl, S.DUST_V, S.DUST_F)
    this.none = gl.createVertexArray()!
    this.inst = gl.createVertexArray()!
    this.instBuf = gl.createBuffer()!
    gl.bindVertexArray(this.inst)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    this.dustVao = gl.createVertexArray()!
    this.dustBuf = gl.createBuffer()!
    gl.bindVertexArray(this.dustVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuf)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
    gl.bindVertexArray(null)
    this.cols = gl.createTexture()!
    this.blank = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.blank)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  }
  private target(w: number, h: number): Target {
    const { gl } = this
    const tex = gl.createTexture()!, fb = gl.createFramebuffer()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return { tex, fb, w, h }
  }
  resize(w: number, h: number, dpr: number) {
    const { gl } = this
    this.w = w
    this.h = h
    this.dpr = dpr
    const canvas = gl.canvas as HTMLCanvasElement
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    for (const t of [this.scene, this.held, ...this.light]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb) }
    this.scene = this.target(canvas.width, canvas.height)
    this.held = this.target(canvas.width, canvas.height)
    const lh = Math.round((LW * h) / w)
    this.light = [0, 1, 2, 3, 4].map(() => this.target(LW, lh))
    this.fresh = true
  }
  private into(t: Target | null, scale = 1) {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null)
    const c = gl.canvas as HTMLCanvasElement
    gl.viewport(0, 0, Math.round((t ? t.w : c.width) * scale), Math.round((t ? t.h : c.height) * scale))
  }
  private use(p: Prog, box?: [number, number, number, number]) {
    const { gl } = this
    gl.useProgram(p.p)
    gl.uniform2f(p.u.uView, this.w, this.h)
    if (box) gl.uniform4f(p.u.uBox, ...box)
  }
  private bind(unit: number, target: number, tex: WebGLTexture, loc: WebGLUniformLocation | undefined) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, tex)
    if (loc) gl.uniform1i(loc, unit)
  }
  private pictures(p: Prog) {
    const { gl, tx } = this
    this.bind(0, gl.TEXTURE_2D_ARRAY, tx.micro, p.u.uMicro)
    this.bind(1, gl.TEXTURE_2D_ARRAY, tx.mid.tex, p.u.uMid)
    this.bind(2, gl.TEXTURE_2D_ARRAY, tx.large.tex, p.u.uLarge)
    this.bind(3, gl.TEXTURE_2D_ARRAY, tx.flip.tex, p.u.uFlip)
  }
  private quad() {
    this.gl.bindVertexArray(this.none)
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4)
  }
  private drawGate(f: Frame, dot: number) {
    if (!f.layers.length) return
    const { gl } = this, p = this.gate
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
    for (const l of f.layers) {
      x0 = Math.min(x0, l.win[0] - l.win[2] - 3)
      x1 = Math.max(x1, l.win[0] + l.win[2] + 3)
      y0 = Math.min(y0, l.win[1] - l.win[3] - 3)
      y1 = Math.max(y1, l.win[1] + l.win[3] + 3)
    }
    this.use(p, [x0, y0, x1 - x0, y1 - y0])
    this.pictures(p)
    const own = f.layers.map((l) => l.copy.tex ?? this.blank)
    this.bind(4, gl.TEXTURE_2D, own[0], p.u.uOwn0)
    this.bind(5, gl.TEXTURE_2D, own[1] ?? this.blank, p.u.uOwn1)
    const two = (g: (l: Layer) => number[], size: number) => {
      const a = new Float32Array(size * 2)
      f.layers.forEach((l, i) => a.set(g(l), i * size))
      return a
    }
    gl.uniform1f(p.u.uDot, dot)
    gl.uniform1f(p.u.uRadius, f.radius)
    gl.uniform1f(p.u.uLamp, f.lamp)
    gl.uniform4fv(p.u.uWin, two((l) => l.win, 4))
    gl.uniform4fv(p.u.uMove, two((l) => l.move, 4))
    gl.uniform4fv(p.u.uCrop, two((l) => l.crop, 4))
    gl.uniform4fv(p.u.uCell, two((l) => l.copy.cell, 4))
    gl.uniform4fv(p.u.uHow, two((l) => [l.copy.layer, l.copy.lod, l.weight, l.gain], 4))
    gl.uniform2fv(p.u.uSize, two((l) => [l.copy.w, l.copy.h], 2))
    gl.uniform1iv(p.u.uSrc, [f.layers[0].copy.src, f.layers[1]?.copy.src ?? 0])
    gl.uniform1iv(p.u.uTape, [f.layers[0].copy.tape ? 1 : 0, f.layers[1]?.copy.tape ? 1 : 0])
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.quad()
    gl.disable(gl.BLEND)
  }
  private drawTable(f: Frame, dot: number) {
    const t = f.table
    if (!t || !t.n) return
    const { gl } = this, p = this.table
    this.use(p)
    this.pictures(p)
    this.bind(4, gl.TEXTURE_2D, t.tex ?? this.blank, p.u.uOwn0)
    gl.uniform1f(p.u.uDot, dot)
    gl.uniform1f(p.u.uRadius, f.radius)
    gl.uniform1f(p.u.uLamp, f.lamp)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(this.inst)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, t.n)
    gl.disable(gl.BLEND)
  }
  draw(f: Frame) {
    const { gl } = this
    const full: [number, number, number, number] = [0, 0, this.w, this.h]
    if (f.table) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
      gl.bufferData(gl.ARRAY_BUFFER, f.table.data.subarray(0, f.table.n * 12), gl.DYNAMIC_DRAW)
    }
    // 1. What the picture throws into the room: a tiny copy, spread twice.
    const [raw, soft, a, near, far] = this.light
    this.into(raw)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.drawTable(f, this.w / LW)
    this.drawGate(f, this.w / LW)
    this.into(soft)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
    gl.blendColor(0, 0, 0, this.fresh ? 1 : 1 - Math.exp(-f.dt / Math.max(0.001, f.lightLinger)))
    this.use(this.raw, full)
    gl.uniform1f(this.raw.u.uScale, 1)
    this.bind(0, gl.TEXTURE_2D, raw.tex, this.raw.u.uIn)
    this.quad()
    gl.disable(gl.BLEND)
    const spread = (from: Target, to: Target, sigma: number) => {
      this.use(this.blur, full)
      gl.uniform1f(this.blur.u.uSigma, sigma)
      for (const [x, y] of [[from, a], [a, to]]) {
        this.into(y)
        this.bind(0, gl.TEXTURE_2D, x.tex, this.blur.u.uIn)
        gl.uniform2f(this.blur.u.uStep, x === from ? 1 / LW : 0, x === from ? 0 : 1 / from.h)
        this.quad()
      }
    }
    spread(soft, near, 9)
    spread(near, far, 30)
    // 2. The room, then the picture on its wall.
    this.into(this.scene)
    this.use(this.room, full)
    this.bind(0, gl.TEXTURE_2D, near.tex, this.room.u.uNear)
    this.bind(1, gl.TEXTURE_2D, far.tex, this.room.u.uFar)
    gl.uniform4f(this.room.u.uGate, ...f.gate)
    gl.uniform1f(this.room.u.uSpill, f.spill)
    this.quad()
    this.drawTable(f, 1 / this.dpr)
    this.drawGate(f, 1 / this.dpr)
    // 3. The eye holds on to light for a moment.
    let out = this.scene
    if (f.linger > 0.002 && !this.fresh) {
      this.into(this.held)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
      gl.blendColor(0, 0, 0, 1 - Math.exp(-f.dt / f.linger))
      this.use(this.raw, full)
      gl.uniform1f(this.raw.u.uScale, 1)
      this.bind(0, gl.TEXTURE_2D, this.scene.tex, this.raw.u.uIn)
      this.quad()
      gl.disable(gl.BLEND)
      out = this.held
    } else {
      // Nothing lingers, so this frame is what the next one starts from.
      const t = this.scene
      this.scene = this.held
      this.held = t
      out = t
    }
    this.fresh = false
    this.into(null)
    this.use(this.copy, full)
    this.bind(0, gl.TEXTURE_2D, out.tex, this.copy.u.uIn)
    gl.uniform1f(this.copy.u.uFoot, f.foot)
    gl.uniform1f(this.copy.u.uScale, 1)
    gl.uniform1f(this.copy.u.uTime, f.time)
    gl.uniform1f(this.copy.u.uPunch, f.punch)
    this.quad()
    // 4. Dust in the beam, then the strip.
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    this.use(this.dust)
    this.bind(0, gl.TEXTURE_2D, near.tex, this.dust.u.uNear)
    gl.uniform1f(this.dust.u.uDpr, this.dpr)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuf)
    gl.bufferData(gl.ARRAY_BUFFER, f.dust, gl.DYNAMIC_DRAW)
    gl.bindVertexArray(this.dustVao)
    gl.drawArrays(gl.POINTS, 0, f.dust.length / 4)
    const s = f.strip
    if (s && s.show > 0.003) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      this.use(this.strip, [s.x0 - 4, s.bottom - 100, s.x1 - s.x0 + 8, 108])
      this.pictures(this.strip)
      gl.activeTexture(gl.TEXTURE4)
      gl.bindTexture(gl.TEXTURE_2D, this.cols)
      if (this.colW !== s.w) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, s.w, 2, 0, gl.RGBA, gl.FLOAT, s.cols)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        this.colW = s.w
      } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, s.w, 2, gl.RGBA, gl.FLOAT, s.cols)
      gl.uniform1i(this.strip.u.uCols, 4)
      gl.uniform4f(this.strip.u.uAt, s.x0, s.x1, s.bottom, this.dpr)
      gl.uniform3f(this.strip.u.uHead, s.head, s.headH, s.lit)
      gl.uniform1f(this.strip.u.uShow, s.show)
      this.quad()
    }
    gl.disable(gl.BLEND)
  }
}
