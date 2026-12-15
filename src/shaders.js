// All GLSL for the scene. One full-screen pass draws the aurora, the glow around the orb
// and the glass panels behind the text; the orb itself refracts the same aurora.
// The panels' rim refraction is adapted from the liquid-glass skill's edge-refraction
// shader (sudarshanmg/liquid-glass, MIT): rounded-box SDF, a rim band that pulls the
// backdrop in from just outside the edge, and per-channel dispersion.

export const MAX_RIPPLES = 16
export const MAX_PANELS = 3

// The backdrop, as a function of screen position, so glass can sample it anywhere
// without a render target or a second pass.
const AURORA = /* glsl */ `
uniform vec2 uRes;      // drawing-buffer px
uniform float uTime;
uniform float uPulse;   // 0..1, decays after each tap

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 glowBlob(vec2 p, vec2 c, float r, vec3 col) {
  vec2 d = p - c;
  return col * exp(-dot(d, d) / (r * r));
}

// uv: 0..1 across the screen, origin bottom-left.
vec3 aurora(vec2 uv) {
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y);
  float t = uTime;

  vec3 col = mix(vec3(0.010, 0.010, 0.035), vec3(0.060, 0.040, 0.150),
                 smoothstep(1.2, 0.0, distance(uv, vec2(0.5, 0.62))));

  float boost = 1.0 + uPulse * 0.35;
  col += glowBlob(p, vec2(aspect * (0.18 + 0.10 * sin(t * 0.11)), 0.84 + 0.06 * cos(t * 0.13)), 0.42, vec3(0.42, 0.16, 0.85)) * 0.55 * boost;
  col += glowBlob(p, vec2(aspect * (0.86 + 0.08 * cos(t * 0.09)), 0.20 + 0.08 * sin(t * 0.12)), 0.48, vec3(0.08, 0.62, 0.78)) * 0.42 * boost;
  col += glowBlob(p, vec2(aspect * (0.78 + 0.10 * sin(t * 0.07 + 1.3)), 0.66 + 0.10 * sin(t * 0.10)), 0.34, vec3(0.86, 0.26, 0.56)) * 0.30 * boost;
  col += glowBlob(p, vec2(aspect * (0.30 + 0.12 * cos(t * 0.08 + 2.0)), 0.28 + 0.06 * cos(t * 0.15)), 0.30, vec3(0.30, 0.30, 0.95)) * 0.22 * boost;

  // Faint silk bands: detail for the glass to bend.
  float silk = sin((p.x * 0.7 + p.y) * 16.0 + t * 0.25 + sin(p.y * 3.0 - t * 0.17) * 2.2);
  col += (0.5 + 0.5 * silk) * (0.5 + 0.5 * silk) * vec3(0.55, 0.65, 1.0) * 0.03;

  // Stars.
  vec2 g = p * 70.0;
  vec2 cell = floor(g);
  float h = hash21(cell);
  if (h > 0.982) {
    vec2 o = vec2(hash21(cell + 7.1), hash21(cell + 3.7)) - 0.5;
    float d = length(fract(g) - 0.5 - o * 0.6);
    float tw = 0.55 + 0.45 * sin(t * (1.0 + h * 3.0) + h * 40.0);
    col += vec3(0.8, 0.85, 1.0) * smoothstep(0.09, 0.0, d) * tw * 0.9;
  }
  return col;
}
`

export const BG_VERTEX = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`

export const BG_FRAGMENT = /* glsl */ `
precision highp float;
#define MAX_PANELS ${MAX_PANELS}
${AURORA}
uniform vec4 uOrb;                    // centre x, y (px, bottom-left), radius px, unused
uniform vec4 uPanels[MAX_PANELS];     // x, y (bottom-left corner, px), w, h
uniform float uPanelRadius[MAX_PANELS];
uniform int uPanelCount;
uniform float uPx;                    // device px per CSS px

float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  vec3 col = aurora(uv);

  // Light the orb throws on the backdrop.
  float od = distance(frag, uOrb.xy);
  float halo = exp(-max(od - uOrb.z * 0.92, 0.0) / (uOrb.z * 0.55));
  vec3 haloCol = mix(vec3(0.45, 0.25, 1.0), vec3(0.15, 0.75, 0.95), 0.5 + 0.5 * sin(uTime * 0.4));
  col += haloCol * halo * (0.20 + 0.25 * uPulse);

  for (int i = 0; i < MAX_PANELS; i++) {
    if (i >= uPanelCount) break;
    vec4 pr = uPanels[i];
    vec2 c = pr.xy + pr.zw * 0.5;
    vec2 b = pr.zw * 0.5;
    float r = min(uPanelRadius[i], min(b.x, b.y));
    vec2 p = frag - c;
    float d = sdRound(p, b, r);

    // Soft shadow under the panel.
    float sd = sdRound(p + vec2(0.0, 10.0 * uPx), b, r);
    col *= 1.0 - 0.35 * exp(-max(sd, 0.0) / (22.0 * uPx)) * step(0.0, d);

    if (d < 0.5) {
      float rim = 26.0 * uPx;
      vec2 n = normalize(vec2(sdRound(p + vec2(1.0, 0.0), b, r) - sdRound(p - vec2(1.0, 0.0), b, r),
                              sdRound(p + vec2(0.0, 1.0), b, r) - sdRound(p - vec2(0.0, 1.0), b, r)) + 1e-6);
      float t = clamp(1.0 + d / rim, 0.0, 1.0);   // 1 at the edge, 0 deeper than rim
      float bend = t * t * t;
      vec2 at = c + p * 0.95 + n * bend * rim * 1.4;
      vec2 ca = n * bend * 3.0 * uPx;
      vec3 g = vec3(aurora((at + ca) / uRes).r, aurora(at / uRes).g, aurora((at - ca) / uRes).b);

      // Frosted body: lift and cool the backdrop, a little white tint.
      g = mix(g, vec3(0.80, 0.84, 1.0), 0.07) * 1.12 + 0.015;
      // Light along the rim, brighter where it faces the upper left.
      float lit = 0.5 + 0.5 * dot(n, normalize(vec2(-0.6, 0.8)));
      float edge = smoothstep(2.2 * uPx, 0.0, abs(d + 1.0 * uPx));
      g += vec3(1.0) * edge * (0.10 + 0.45 * lit * lit);
      g += vec3(0.9, 0.95, 1.0) * bend * 0.05;

      float a = clamp(0.5 - d, 0.0, 1.0);
      col = mix(col, g, a);
    }
  }

  // Vignette.
  col *= mix(1.0, 0.55, smoothstep(0.35, 1.05, distance(uv, vec2(0.5, 0.55))));
  gl_FragColor = vec4(col, 1.0);
}
`

const NOISE_GLSL = /* glsl */ `
vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod(i, 289.0);
  vec4 p = permute( permute( permute(
             i.z + vec4(0.0, i1.z, i2.z, 1.0))
           + i.y + vec4(0.0, i1.y, i2.y, 1.0))
           + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0/7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4( x.xy, y.xy );
  vec4 b1 = vec4( x.zw, y.zw );
  vec4 s0 = floor(b0)*2.0 + 1.0;
  vec4 s1 = floor(b1)*2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
  vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
  vec3 p0 = vec3(a0.xy,h.x);
  vec3 p1 = vec3(a0.zw,h.y);
  vec3 p2 = vec3(a1.xy,h.z);
  vec3 p3 = vec3(a1.zw,h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3) ) );
}
float fbm(vec3 p){
  float f = 0.5 * snoise(p);
  f += 0.25 * snoise(p * 2.02);
  return f;
}
`

export const ORB_VERTEX = /* glsl */ `
#define MAX_RIPPLES ${MAX_RIPPLES}
uniform float uTime;
uniform float uAmp;
uniform int uRippleCount;
uniform vec3 uRippleDir[MAX_RIPPLES];
uniform float uRippleStart[MAX_RIPPLES];
uniform float uRippleStrength[MAX_RIPPLES];

varying vec3 vNormalV;
varying vec3 vViewDirV;
varying vec3 vObjNormal;
varying float vDisp;
varying float vHit;
varying vec3 vSmoothV;

${NOISE_GLSL}

float rippleAt(vec3 n, out float hit) {
  hit = 0.0;
  float total = 0.0;
  for (int i = 0; i < MAX_RIPPLES; i++) {
    if (i >= uRippleCount) break;
    float age = uTime - uRippleStart[i];
    if (age < 0.0 || age > 8.0) continue;
    float angle = acos(clamp(dot(n, uRippleDir[i]), -1.0, 1.0));
    float front = age * 1.7;
    float decay = exp(-age * 0.38) * uRippleStrength[i];
    float d1 = angle - front;
    float env1 = exp(-abs(d1) * 2.0);
    float d2 = (6.2831853 - angle) - front;
    float env2 = exp(-abs(d2) * 2.0) * 0.7;
    total += (env1 * sin(d1 * 4.0) + env2 * sin(d2 * 4.0)) * decay;
    // The poke itself: a quick dent where the finger lands, springing back out.
    total -= exp(-angle * angle * 14.0) * exp(-age * 5.0) * 1.7 * uRippleStrength[i];
    hit += max(0.0, env1 * decay);
  }
  return total;
}

float displacement(vec3 n, out float hit) {
  float disp = fbm(n * 1.5 + vec3(0.0, 0.0, uTime * 0.18)) * 0.09 * uAmp;
  disp += rippleAt(n, hit) * 0.38;
  // Soft limit: however fast the taps come, the surface never tears.
  return 0.34 * disp / (0.34 + abs(disp));
}

void main() {
  vec3 n = normalize(position);
  float hit;
  float d = displacement(n, hit);
  vec3 pos = n * (1.0 + d);

  vec3 t = normalize(cross(n, abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 b = normalize(cross(n, t));
  float e = 0.015;
  float h1, h2;
  vec3 nA = normalize(n + t * e);
  vec3 nB = normalize(n + b * e);
  vec3 pA = nA * (1.0 + displacement(nA, h1));
  vec3 pB = nB * (1.0 + displacement(nB, h2));
  vec3 newN = normalize(cross(pA - pos, pB - pos));
  if (dot(newN, n) < 0.0) newN = -newN;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  vNormalV = normalize(normalMatrix * newN);
  vSmoothV = normalize(normalMatrix * n);
  vViewDirV = normalize(-mv.xyz);
  vObjNormal = n;
  vDisp = d;
  vHit = hit;
}
`

export const ORB_FRAGMENT = /* glsl */ `
precision highp float;
${AURORA}
uniform float uRefract;   // uv units at the rim
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;

varying vec3 vNormalV;
varying vec3 vViewDirV;
varying vec3 vObjNormal;
varying float vDisp;
varying float vHit;
varying vec3 vSmoothV;

vec3 spectral(float t) {
  return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
}

void main() {
  vec3 N = normalize(vNormalV);
  vec3 V = normalize(vViewDirV);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 asp = vec2(uRes.y / uRes.x, 1.0);

  // Glass ball: the backdrop is bent through it and flips toward the rim, as through a
  // drop of water. Colours split more at the rim.
  vec2 off = N.xy * asp * uRefract * (0.35 + 0.65 * (1.0 - ndv));
  vec3 bg = aurora(uv - off);
  if (fres > 0.04) {
    float k = 0.10 + 0.25 * fres;
    bg.r = aurora(uv - off * (1.0 - k)).r;
    bg.b = aurora(uv - off * (1.0 + k)).b;
  }

  // Tint drifting across the body.
  float m1 = 0.5 + 0.5 * sin(vObjNormal.y * 2.0 + uTime * 0.30);
  float m2 = 0.5 + 0.5 * sin(vObjNormal.x * 1.6 - uTime * 0.22 + 1.7);
  vec3 tint = mix(mix(uColorA, uColorB, m1), uColorC, m2 * 0.6);

  // Clear body with a light tint: the backdrop must stay readable through it.
  vec3 col = bg * mix(vec3(1.0), tint * 1.5, 0.16) * 1.08 + tint * 0.035;

  // Light focused through the ball lands on the far side, low right: the cue that says glass.
  vec3 L = normalize(vec3(-0.45, 0.65, 0.62));
  // From the smooth sphere normal: the bumpy one breaks the glow into facets.
  float caustic = pow(max(dot(normalize(vSmoothV), normalize(vec3(0.42, -0.62, 0.66))), 0.0), 6.0);
  col += mix(tint, vec3(1.0), 0.45) * caustic * 0.38;

  // Thin-film sheen and a coloured rim.
  vec3 irid = spectral(fres * 1.3 + vDisp * 2.5 + uTime * 0.05);
  col += irid * fres * 0.42;
  col += tint * fres * 0.25;

  // Highlights: a sharp key glint, a broad soft window reflection and a faint bounce.
  vec3 R = reflect(-V, N);
  float key = pow(max(dot(R, L), 0.0), 90.0);
  float soft = pow(max(dot(R, normalize(vec3(-0.35, 0.55, 0.75))), 0.0), 9.0);
  vec3 Rs = reflect(-V, normalize(vSmoothV));
  float bounce = pow(max(dot(Rs, normalize(vec3(0.5, -0.7, 0.5))), 0.0), 14.0);
  col += vec3(1.0) * key * 1.3 + vec3(0.9, 0.95, 1.0) * soft * 0.16 + vec3(0.5, 0.8, 1.0) * bounce * 0.14;

  // Ripples: crests catch the light, impacts flash (capped, so spam-tapping never blows out).
  col += tint * max(vDisp, 0.0) * 0.8;
  col += vec3(0.6, 0.75, 1.0) * pow(min(vHit, 1.0), 1.5) * 0.28;

  // Crisp outer edge.
  col += vec3(0.85, 0.9, 1.0) * smoothstep(0.86, 1.0, 1.0 - ndv) * 0.22;

  // Soft tone curve (extended Reinhard, white = 2): bright stays bright without clipping to white.
  col = col * (1.0 + col / 4.0) / (1.0 + col);
  col *= 1.18;

  gl_FragColor = vec4(col, 1.0);
}
`

export const MOTE_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uSize;
attribute float aSeed;
varying float vTwinkle;
void main() {
  vTwinkle = 0.4 + 0.6 * (0.5 + 0.5 * sin(uTime * 1.6 + aSeed * 3.0));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float s = uSize * (0.6 + 0.8 * (0.5 + 0.5 * sin(aSeed)));
  gl_PointSize = clamp(s * (2.4 / -mv.z), 1.0, 32.0);
}
`

export const MOTE_FRAGMENT = /* glsl */ `
precision highp float;
varying float vTwinkle;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(c));
  gl_FragColor = vec4(vec3(0.78, 0.86, 1.0), a * vTwinkle * 0.8);
}
`

// Emoji bursts: a fixed pool of points animated entirely on the GPU from their start time.
export const BURST_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uSize;
attribute float aStart;
attribute vec3 aVel;
attribute float aIndex;
attribute float aSpin;
varying float vAlpha;
varying float vIndex;
varying float vSpin;
const float LIFE = 5.5;
void main() {
  float age = uTime - aStart;
  vIndex = aIndex;
  vSpin = aSpin * age;
  if (age < 0.0 || age > LIFE) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  float k = 1.0 - exp(-age * 3.2);                 // fast out, slow settle
  // Burst out, then drift slowly upward with a gentle sway.
  vec3 p = position + aVel * k + vec3(sin(age * 1.1 + aSpin * 7.0) * 0.06, 0.11 * age + 0.015 * age * age, 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float grow = smoothstep(0.0, 0.12, age);
  vAlpha = grow * (1.0 - smoothstep(LIFE * 0.6, LIFE, age));
  gl_PointSize = uSize * (0.75 + 0.35 * grow) * (4.0 / -mv.z);
}
`

export const BURST_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform float uCells;
uniform float uFadeY;   // drawing px from the bottom: emoji fade out before they reach the text
uniform float uFadeSpan;
varying float vAlpha;
varying float vIndex;
varying float vSpin;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float s = sin(vSpin), c = cos(vSpin);
  pc = mat2(c, -s, s, c) * pc + 0.5;
  if (pc.x < 0.0 || pc.y < 0.0 || pc.x > 1.0 || pc.y > 1.0) discard;
  float col = mod(vIndex, uCells);
  float row = floor(vIndex / uCells);
  vec2 uv = vec2((col + pc.x) / uCells, 1.0 - (row + pc.y) / uCells);
  vec4 t = texture2D(uAtlas, uv);
  if (t.a < 0.02) discard;
  float clear = 1.0 - smoothstep(uFadeY - uFadeSpan, uFadeY, gl_FragCoord.y);
  gl_FragColor = vec4(t.rgb, t.a * vAlpha * clear);
}
`
