export const QUAD = `#version 300 es
uniform vec2 uView;
uniform vec4 uBox;
out vec2 px;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  px = uBox.xy + q * uBox.zw;
  gl_Position = vec4(px / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DArray;
`

/** Reading a picture from wherever its best copy is, at any softness. */
const PICTURES = `
uniform sampler2DArray uMicro, uMid, uLarge, uFlip;
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 tapA(int src, vec4 cell, float layer, vec2 uv, float lod) {
  vec3 q = vec3(cell.xy + uv * cell.zw, layer);
  if (src == 0) return textureLod(uMicro, q, lod).rgb;
  if (src == 1) return textureLod(uMid, q, lod).rgb;
  if (src == 2) return textureLod(uLarge, q, lod).rgb;
  return textureLod(uFlip, q, lod).rgb;
}
vec3 tapO(sampler2D own, int src, vec4 cell, float layer, vec2 uv, float lod) {
  return src == 4 ? textureLod(own, uv, lod).rgb : tapA(src, cell, layer, uv, lod);
}
/** Cubic B-spline in four taps: a soft lens instead of blurry squares. */
vec3 soft(sampler2D own, int src, vec4 cell, float layer, vec2 uv, float lod, vec2 size) {
  vec2 sz = max(size * exp2(-lod), vec2(2.));
  vec2 p = uv * sz - .5, f = fract(p), i = p - f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6.;
  vec2 w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = clamp((i - .5 + w1 / g0) / sz, .5 / sz, 1. - .5 / sz), b = clamp((i + 1.5 + w3 / g1) / sz, .5 / sz, 1. - .5 / sz);
  return (tapO(own, src, cell, layer, vec2(a.x, a.y), lod) * g0.x + tapO(own, src, cell, layer, vec2(b.x, a.y), lod) * g1.x) * g0.y
       + (tapO(own, src, cell, layer, vec2(a.x, b.y), lod) * g0.x + tapO(own, src, cell, layer, vec2(b.x, b.y), lod) * g1.x) * g1.y;
}
/** Catmull-Rom, for looking closely: smooth grain where plain filtering shows a grid. */
vec3 close_(sampler2D t, vec2 uv, vec2 sz) {
  vec2 p = uv * sz - .5, f = fract(p), i = p - f + .5;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
  vec2 w12 = w1 + w2, a = (i - 1.) / sz, b = (i + w2 / w12) / sz, c = (i + 2.) / sz;
  vec3 s = textureLod(t, vec2(b.x, a.y), 0.).rgb * w12.x * w0.y + textureLod(t, vec2(a.x, b.y), 0.).rgb * w0.x * w12.y
    + textureLod(t, b, 0.).rgb * w12.x * w12.y + textureLod(t, vec2(c.x, b.y), 0.).rgb * w3.x * w12.y + textureLod(t, vec2(b.x, c.y), 0.).rgb * w12.x * w3.y;
  float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(s / w, 0.);
}
/** One line of a tape. Where two moments are woven together line by line, keep the first and fill in between. */
vec3 line_(sampler2D t, float x, float n, float h) {
  vec3 c = textureLod(t, vec2(x, (n + .5) / h), 0.).rgb;
  if (mod(n, 2.) < 1.) return c;
  vec3 a = textureLod(t, vec2(x, (n - .5) / h), 0.).rgb, b = textureLod(t, vec2(x, (n + 1.5) / h), 0.).rgb;
  float d1 = dot(c - a, vec3(.3, .6, .1)), d2 = dot(c - b, vec3(.3, .6, .1));
  float comb = d1 * d2 > 0. ? smoothstep(.012, .05, min(abs(d1), abs(d2))) : 0.;
  return mix(c, (a + b) * .5, comb);
}
vec3 tape(sampler2D t, vec2 uv, vec2 sz) {
  float y = uv.y * sz.y - .5, n = floor(y), f = y - n;
  return mix(line_(t, uv.x, n, sz.y), line_(t, uv.x, n + 1., sz.y), f);
}
float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`

/** The gate: up to two pictures, one leaving and one arriving, mixed as light. */
export const GATE = HEAD + PICTURES + `
in vec2 px;
uniform float uDot, uRadius, uLamp;
uniform sampler2D uOwn0, uOwn1;
uniform vec4 uWin[2];   // window: middle, half size
uniform vec4 uMove[2];  // picture offset from its window, blur vector
uniform vec4 uCrop[2];  // uv origin, uv size
uniform vec4 uCell[2];
uniform vec4 uHow[2];   // layer, lod, weight, gain
uniform vec2 uSize[2];
uniform int uSrc[2];
uniform int uTape[2];
out vec4 o;
vec4 one(int n, vec2 p) {
  vec4 win = uWin[n], mv = uMove[n], how = uHow[n];
  if (how.z <= 0.) return vec4(0.);
  float soft_ = max(uDot, length(mv.zw) * .02);
  float mask = clamp(.5 - rbox(p - win.xy, win.zw, uRadius) / soft_, 0., 1.);
  if (mask <= 0.) return vec4(0.);
  vec2 c = p - win.xy - mv.xy;
  float len = length(mv.zw);
  vec3 col = vec3(0.);
  float a = 0.;
  int src = uSrc[n];
  if (len < 1.5) {
    vec2 q = c / win.zw;
    a = step(abs(q.x), 1.002) * step(abs(q.y), 1.002);
    vec2 uv = uCrop[n].xy + clamp(q * .5 + .5, 0., 1.) * uCrop[n].zw;
    if (src < 0) col = vec3(1.);
    else {
      float sharp = smoothstep(.75, .05, how.y);
      if (sharp < 1. || src == 0) col = n == 0 ? soft(uOwn0, src, uCell[n], how.x, uv, how.y, uSize[n]) : soft(uOwn1, src, uCell[n], how.x, uv, how.y, uSize[n]);
      if (sharp > 0. && src > 0) {
        vec3 s;
        if (src == 4) {
          bool near = fwidth(uv.x) * uSize[n].x < .8;
          if (uTape[n] > 0) s = n == 0 ? tape(uOwn0, uv, uSize[n]) : tape(uOwn1, uv, uSize[n]);
          else if (near) s = n == 0 ? close_(uOwn0, uv, uSize[n]) : close_(uOwn1, uv, uSize[n]);
          else s = n == 0 ? texture(uOwn0, uv, -.6).rgb : texture(uOwn1, uv, -.6).rgb;
        }
        else { vec2 h = .5 / uSize[n]; s = tapA(src, uCell[n], how.x, clamp(uv, h, 1. - h), 0.); }
        col = mix(col, s, sharp);
      }
      col = lin(col);
    }
    col *= a;
  } else {
    float j = ign(gl_FragCoord.xy);
    vec2 pad = .5 * exp2(how.y) / uSize[n];
    for (int k = 0; k < 14; k++) {
      float t = (float(k) + j) / 14.;
      vec2 q = (c - mv.zw * (t - .5)) / win.zw;
      float inside = step(abs(q.x), 1.) * step(abs(q.y), 1.);
      if (inside > 0.) {
        vec2 uv = clamp(uCrop[n].xy + (q * .5 + .5) * uCrop[n].zw, pad, 1. - pad);
        col += src < 0 ? vec3(1.) : lin(n == 0 ? tapO(uOwn0, src, uCell[n], how.x, uv, how.y) : tapO(uOwn1, src, uCell[n], how.x, uv, how.y));
        a += 1.;
      }
    }
    col /= 14.;
    a /= 14.;
  }
  vec2 e = (p - win.xy) / win.zw;
  float d = dot(e, e);
  if (src < 0) col *= vec3(1., .8, .56) * (.13 * exp(-d * 1.7) + .004);
  else col *= 1. - .055 * d;
  return vec4(col * how.w, a) * mask * how.z;
}
void main() {
  vec4 a = one(0, px), b = one(1, px);
  vec4 s = a + b;
  float al = min(1., s.a);
  o = vec4(s.rgb * uLamp, al * min(1., uLamp * 1.6));
}`

export const TABLE_V = `#version 300 es
layout(location=0) in vec4 aRect;
layout(location=1) in vec4 aCell;
layout(location=2) in vec4 aHow; // src, lod, lit, layer
uniform vec2 uView;
out vec2 q;
flat out vec4 cell, how;
flat out vec2 hs;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  hs = aRect.zw * .5;
  vec2 grow = vec2(1.);
  q = (c - .5) * (aRect.zw + grow * 2.);
  cell = aCell; how = aHow;
  vec2 p = aRect.xy + hs + q;
  gl_Position = vec4(p / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`
export const TABLE_F = HEAD + PICTURES + `
in vec2 q;
flat in vec4 cell, how;
flat in vec2 hs;
uniform sampler2D uOwn0;
uniform float uDot, uRadius, uLamp;
out vec4 o;
void main() {
  int src = int(how.x);
  if (src == 9) {
    float d = rbox(q, hs - 26., 30.);
    o = vec4(vec3(1., .9, .76) * how.z * exp(-max(d, 0.) * max(d, 0.) / 900.), 0.);
    return;
  }
  float r = min(uRadius, min(hs.x, hs.y) * .12);
  float a = clamp(.5 - rbox(q, hs, r) / uDot, 0., 1.);
  if (a <= 0.) discard;
  float n = src == 0 ? 64. : src == 1 ? 320. : 1280.;
  vec2 size = src == 3 ? vec2(192., 144.) : vec2(n);
  vec2 uv = q / hs * .5 + .5;
  vec3 c;
  if (src == 4) c = texture(uOwn0, cell.xy + uv * cell.zw).rgb;
  else if (src == 0 && hs.x > 24.) c = soft(uOwn0, src, cell, how.w, uv, how.y, size);
  else { vec2 pad = .5 * exp2(how.y) / size; c = tapA(src, cell, how.w, clamp(uv, pad, 1. - pad), how.y); }
  o = vec4(lin(c) * how.z * uLamp, 1.) * a;
}`

export const BLUR = HEAD + `
in vec2 px;
uniform sampler2D uIn;
uniform vec2 uStep, uView;
uniform float uSigma;
out vec4 o;
void main() {
  vec2 uv = px / uView; uv.y = 1. - uv.y;
  vec4 s = vec4(0.);
  float t = 0.;
  for (int i = -12; i <= 12; i++) {
    float x = float(i) / 12. * 2.4, w = exp(-.5 * x * x);
    vec2 u = uv + uStep * x * uSigma;
    vec2 off = max(abs(u - .5) - .5, 0.);
    w *= 1.;
    s += texture(uIn, u) * w * step(off.x + off.y, 0.);
    t += w;
  }
  o = s / t;
}`

/** The room: nearly black, lit only by what's on the wall. */
export const ROOM = HEAD + `
in vec2 px;
uniform sampler2D uNear, uFar;
uniform vec2 uView;
uniform vec4 uGate;
uniform float uSpill;
out vec4 o;
void main() {
  vec2 uv = px / uView; uv.y = 1. - uv.y;
  vec3 near = texture(uNear, uv).rgb, far = texture(uFar, uv).rgb;
  vec2 d = max(abs(px - uGate.xy) - uGate.zw, 0.);
  float dist = length(d);
  near = mix(vec3(dot(near, vec3(.25, .6, .15))), near, 1.9);
  far = mix(vec3(dot(far, vec3(.25, .6, .15))), far, 2.1);
  vec3 c = max(near, 0.) * .085 * exp(-dist / 85.) + max(far, 0.) * .05;
  // The wall falls away from the picture, and the floor below takes less.
  c *= 1. - .45 * smoothstep(uGate.y + uGate.w, uView.y, px.y);
  c += vec3(.0016, .0016, .0019);
  o = vec4(c * uSpill, 1.);
}`

export const COPY = HEAD + `
in vec2 px;
uniform sampler2D uIn;
uniform vec2 uView;
uniform float uFoot, uScale, uTime, uPunch;
out vec4 o;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = px / uView; uv.y = 1. - uv.y;
  vec3 c = texture(uIn, uv * uScale).rgb;
  c *= 1. - uFoot * .9 * smoothstep(uView.y - 150., uView.y - 62., px.y);
  c = pow(max(c, 0.), vec3(1. / 2.2));
  vec3 g = vec3(dot(c, vec3(.25, .6, .15)));
  vec3 rich = max(g + (c - g) * 1.12, 0.);
  rich = mix(rich, rich * rich * (3. - 2. * min(rich, 1.)), .22) * .97;
  c = mix(c, rich, uPunch);
  vec2 p = gl_FragCoord.xy + fract(uTime) * 61.;
  o = vec4(c + (h(p) + h(p + 7.7) - 1.) / 255., 1.);
}`
export const RAW = HEAD + `
in vec2 px; uniform sampler2D uIn; uniform vec2 uView; uniform float uScale; out vec4 o;
void main() { vec2 uv = px / uView; uv.y = 1. - uv.y; o = vec4(texture(uIn, uv * uScale).rgb, 1.); }`

export const STRIP = HEAD + PICTURES + `
in vec2 px;
uniform sampler2D uCols;
uniform vec4 uAt;    // x0, x1, bottom, device px per px
uniform vec3 uHead;  // playhead x, its height, how lit the strip is
uniform float uShow, uWarm;
out vec4 o;
void main() {
  int n = textureSize(uCols, 0).x;
  int i = int((px.x - uAt.x) * uAt.w);
  float up = uAt.z - px.y;
  vec4 c = vec4(0.);
  if (i >= 0 && i < n && up > -1.) {
    vec4 a = texelFetch(uCols, ivec2(i, 0), 0), b = texelFetch(uCols, ivec2(i, 1), 0);
    float h = a.z;
    float edge = clamp((h - up) * uAt.w + .5, 0., 1.) * clamp(up * uAt.w + .5, 0., 1.);
    if (a.x >= 0. && edge > 0.) {
      float v = 1. - up / h;
      v = .5 + (v - .5) * b.z;
      int id = int(a.x);
      float dev = h * uAt.w;
      vec3 col;
      float lm = clamp(log2(64. * b.z / dev), 0., 4.);
      vec2 cs = vec2(1. / 32.);
      vec4 cell = vec4(float(id & 31) * cs.x, float((id >> 5) & 31) * cs.y, cs);
      float pad = .5 * exp2(lm) / 64.;
      col = textureLod(uMicro, vec3(cell.xy + clamp(vec2(a.y, v), pad, 1. - pad) * cs, float(id >> 10)), lm).rgb;
      if (b.x >= 0.) {
        int s = int(b.x);
        float l2 = clamp(log2(320. * b.z / dev), 0., 3.), p2 = .5 * exp2(l2) / 320.;
        vec2 o2 = vec2(float(s % 6), float((s / 6) % 6)) / 6.;
        vec3 m = textureLod(uMid, vec3(o2 + clamp(vec2(a.y, v), p2, 1. - p2) / 6., float(s / 36)), l2).rgb;
        col = mix(col, m, smoothstep(72., 110., b.w));
      }
      float k = mix(uHead.z, 1., max(b.y, smoothstep(26., 60., h)));
      c = vec4(col * k, 1.) * edge * a.w;
    }
  }
  float d = abs(px.x - uHead.x);
  float line = clamp((1.25 - d) * uAt.w + .5, 0., 1.) * clamp((uHead.y + 5. - up) * uAt.w + .5, 0., 1.) * clamp((up + 5.) * uAt.w + .5, 0., 1.);
  float shade = clamp((3.2 - d) * .7, 0., .7) * step(up, uHead.y + 5.);
  c.rgb *= 1. - shade;
  c = mix(c, vec4(1.), line);
  o = c * uShow;
}`

export const DUST_V = `#version 300 es
layout(location=0) in vec4 aMote; // x, y, size, light
uniform vec2 uView;
uniform float uDpr;
uniform sampler2D uNear;
out vec3 light;
void main() {
  gl_Position = vec4(aMote.xy / uView * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  gl_PointSize = aMote.z * uDpr;
  vec2 uv = aMote.xy / uView; uv.y = 1. - uv.y;
  light = pow(textureLod(uNear, uv, 0.).rgb, vec3(1. / 2.2)) * aMote.w;
}`
export const DUST_F = HEAD + `
in vec3 light; out vec4 o;
void main() { float d = length(gl_PointCoord - .5) * 2.; o = vec4(light * exp(-d * d * 4.), 0.); }`
