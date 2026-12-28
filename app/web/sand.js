// WebGL2 kum motoru: her tanenin konumu ve hızı ekran kartındaki dokularda tutulur.
'use strict';

const FIELD_GLSL = `
const float PI = 3.14159265359;
uniform vec4 uModes[4];   // m, n, işaret, ağırlık

// x: titreşim, yz: eğim
vec3 psi(vec2 p, vec4 md) {
  float mx = md.x * PI, ny = md.y * PI;
  float cmx = cos(mx*p.x), smx = sin(mx*p.x), cny = cos(ny*p.y), sny = sin(ny*p.y);
  vec3 a = vec3(cmx*cny, -mx*smx*cny, -ny*cmx*sny);
  if (md.x == md.y) return a;
  float cnx = cos(ny*p.x), snx = sin(ny*p.x), cmy = cos(mx*p.y), smy = sin(mx*p.y);
  vec3 b = vec3(cnx*cmy, -ny*snx*cmy, -mx*cnx*smy);
  return 0.5 * (a + md.z * b);
}

// x: genlik (>= 0), yz: genliğin eğimi
vec3 field(vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float w = uModes[i].w;
    if (abs(w) >= 0.001) sum += w * psi(p, uModes[i]);
  }
  return vec3(abs(sum.x), sign(sum.x) * sum.yz);
}`;

const FULL_VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const UPDATE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPos, uVel;
uniform float uDt, uDrive, uKick, uPull, uScatter;
uniform uint uFrame;
uniform vec3 uTouch;      // x, y, güç
layout(location=0) out vec4 oPos;
layout(location=1) out vec4 oVel;
${FIELD_GLSL}

uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return v;
}
vec3 rnd(uint salt) {
  return vec3(pcg(uvec3(gl_FragCoord.xy, uFrame * 4u + salt))) / 4294967295.0;
}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 P = texelFetch(uPos, id, 0);
  vec4 V = texelFetch(uVel, id, 0);
  vec2 p = P.xy;
  float z = P.z;
  vec3 v = V.xyz;
  vec3 r = rnd(0u), s = rnd(1u);

  vec3 f = field(p);
  float a = uDrive * f.x;
  if (z <= 0.0) {
    // Plakanın ivmesi eşiği aşarsa tane sıçrar; düğüm çizgisinde kımıldamaz.
    if (a > 0.035 + 0.04 * s.x) {
      v.z = (0.08 + 0.34 * min(a, 1.0)) * (0.35 + r.x);
      float ang = r.y * 2.0 * PI;
      v.xy = vec2(cos(ang), sin(ang)) * (0.08 + 0.62 * min(a, 1.0)) * r.z;
      float g = length(f.yz);
      if (g > 1e-4) v.xy -= f.yz / g * uPull * min(a * 3.0, 1.0);
    } else if (r.x < 0.01 * uDrive) {
      // Çok hafif genel sarsıntı: önceki desenin izi düz bölgelerde kalmasın.
      v.z = 0.1 + 0.1 * r.z;
      v.xy = (s.yz - 0.5) * 0.3;
    } else {
      v = vec3(v.xy * 0.4, 0.0);
    }
    // Vuruşta tüm plaka sarsılır.
    if (s.y < uKick * 0.6) {
      v.z += uKick * (0.12 + 0.5 * s.z * s.z);
      v.xy += (r.xy - 0.5) * 0.06 * uKick;
    }
  }

  vec2 away = p - uTouch.xy;
  float d = length(away);
  if (uTouch.z > 0.0 && d < 0.075) {
    v.xy += away / max(d, 1e-4) * (0.075 - d) * 14.0;
    v.z = 0.2 + 0.4 * s.x;
  }

  if (z > 0.0 || v.z > 0.0) v.z -= 2.6 * uDt;
  p += v.xy * uDt;
  z += v.z * uDt;
  if (z <= 0.0) { z = 0.0; if (v.z < 0.0) v = vec3(v.xy * 0.5, 0.0); }

  // Kenarlardan seker, ortadaki titreştirici vidanın üstünde kalamaz.
  if (p.x < 0.004) { p.x = 0.008 - p.x; v.x = abs(v.x) * 0.4; }
  if (p.x > 0.996) { p.x = 1.992 - p.x; v.x = -abs(v.x) * 0.4; }
  if (p.y < 0.004) { p.y = 0.008 - p.y; v.y = abs(v.y) * 0.4; }
  if (p.y > 0.996) { p.y = 1.992 - p.y; v.y = -abs(v.y) * 0.4; }
  vec2 c = p - 0.5;
  float cl = length(c);
  if (cl < 0.033) p = 0.5 + c / max(cl, 1e-4) * (0.033 + 0.004 * s.x);

  if (uScatter > 0.5) { p = 0.01 + 0.98 * r.xy; z = 0.05 + 0.2 * r.z; v = vec3(0.0); }

  oPos = vec4(p, z, P.w);
  oVel = vec4(v, 0.0);
}`;

// Tanelerin plaka üzerindeki yoğunluğu (R) ve havadakilerin gölgesi (G).
const DENSITY_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos;
uniform int uSide;
uniform float uSize;
out vec2 vW;
void main() {
  vec4 P = texelFetch(uPos, ivec2(gl_VertexID % uSide, gl_VertexID / uSide), 0);
  bool air = P.z > 0.003;
  vec2 q = air ? P.xy + vec2(0.85, 0.7) * P.z : P.xy;
  vW = air ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
  gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = uSize;
}`;
const DENSITY_FS = `#version 300 es
precision mediump float;
in vec2 vW;
out vec4 o;
void main() { o = vec4(vW, 0.0, 1.0); }`;

const SAND_LIGHT = `
const vec3 LIGHT = normalize(vec3(-0.55, 0.62, -0.5));
uniform sampler2D uDen;
uniform float uDenGain;
float heightAt(vec2 uv, float lod) {
  return 1.0 - exp(-textureLod(uDen, uv, lod).r * uDenGain * 0.42);
}
vec3 sandNormal(vec2 uv) {
  float e = 1.7 / 768.0;
  float l = heightAt(uv - vec2(e, 0), 1.0), r = heightAt(uv + vec2(e, 0), 1.0);
  float d = heightAt(uv - vec2(0, e), 1.0), u = heightAt(uv + vec2(0, e), 1.0);
  return normalize(vec3((l - r) * 2.3, 1.0, (d - u) * 2.3));
}`;

const ROOM = `
uniform float uNight;
// Gündüz: açık havada güneş. Gece: tek bir sıcak lamba.
vec3 room(vec2 p) {
  if (uNight > 0.5) {
    vec2 q = p - vec2(-0.7, -0.6);
    return vec3(1.0, 0.86, 0.68) * (0.20 + 0.95 * exp(-dot(q, q) * 0.20));
  }
  return vec3(1.08, 1.0, 0.89) * (1.0 - 0.035 * (p.x + p.y));
}
// tam sayı karması: zaman ilerleyip sayılar büyüse de desen tekrara düşmez
float rnd2(vec2 p) {
  highp uvec2 q = floatBitsToUint(p);
  highp uint h = q.x * 0x9E3779B1u ^ q.y * 0x85EBCA77u;
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15;
  return float(h >> 8) / 16777215.0;
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd2(i), rnd2(i + vec2(1, 0)), f.x), mix(rnd2(i + vec2(0, 1)), rnd2(i + 1.0), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return v;
}`;

const PLATE_VS = `#version 300 es
in vec3 aPos;
in vec3 aNormal;
in vec2 aUV;
in float aWood;
uniform mat4 uVP;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out float vWood;
void main() {
  vWorld = aPos;
  vNormal = aNormal;
  vUV = aUV;
  vWood = aWood;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const PLATE_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
in float vWood;
uniform vec3 uEye, uMood, uSand;
uniform float uDrive, uTime, uFlash;
out vec4 o;
${FIELD_GLSL}
${SAND_LIGHT}
${ROOM}

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

void main() {
  vec3 V = normalize(uEye - vWorld);
  vec3 H = normalize(LIGHT + V);
  vec2 uv = vWorld.xz * 0.5 + 0.5;

  if (vWood > 0.5) {   // ceviz çerçeve: damar uzun kenar boyunca akar
    vec3 n = normalize(vNormal);
    float side = floor(vWood - 0.5);
    float u = vUV.x * 1.6 + side * 7.3, v = vUV.y;
    float wave = fbm(vec2(u * 0.9, v * 5.0));
    float ring = fract(wave * 5.0 + v * 9.0 + fbm(vec2(u * 2.4, v * 22.0)) * 1.2);
    float grain = smoothstep(0.0, 0.45, ring) * smoothstep(1.0, 0.6, ring);
    vec3 wood = mix(vec3(0.150, 0.078, 0.040), vec3(0.385, 0.218, 0.112), grain * 0.8 + fbm(vec2(u * 3.0, v * 8.0)) * 0.35);
    wood *= 0.9 + 0.2 * vnoise(vec2(u * 55.0, v * 420.0));
    float diff = max(dot(n, LIGHT), 0.0);
    vec3 col = wood * (0.45 + 0.85 * diff) + vec3(1.0, 0.92, 0.80) * pow(max(dot(n, H), 0.0), 34.0) * 0.20;
    // üst yüzde ince pirinç fitil
    if (n.y > 0.9 && v > 0.012 && v < 0.024) col = vec3(0.60, 0.45, 0.20) * (0.55 + diff) + pow(max(dot(n, H), 0.0), 18.0) * 0.55;
    o = vec4(col * room(vWorld.xz), 1.0);
    return;
  }

  // Fırçalanmış koyu metal
  float brush = noise(uv * vec2(9.0, 620.0)) * 0.6 + noise(uv * vec2(30.0, 1500.0)) * 0.4;
  vec3 N = normalize(vec3(0.0, 1.0, (brush - 0.5) * 0.09));
  float shimmer = field(uv).x * uDrive;
  N = normalize(N + vec3(0.0, 0.0, sin(uTime * 71.0) * 0.012 * shimmer));
  vec3 metal = vec3(0.052, 0.058, 0.076) * (0.8 + 0.45 * brush);
  metal += vec3(0.55, 0.60, 0.72) * pow(max(dot(N, H), 0.0), 38.0) * (0.35 + 0.3 * brush);
  metal += uMood * pow(max(1.0 - length(uv - vec2(0.82, 0.12)) * 0.95, 0.0), 2.0) * 0.06;
  metal += shimmer * vec3(0.012, 0.014, 0.02) * (0.5 + 0.5 * sin(uTime * 53.0));
  metal += 0.10 * smoothstep(0.985, 1.0, max(abs(vWorld.x), abs(vWorld.z)));

  // Kumun metale düşürdüğü gölge
  vec4 sh = textureLod(uDen, uv + vec2(-0.0075, -0.0065), 2.0);
  vec4 ao = textureLod(uDen, uv, 4.0);
  metal *= 1.0 - 0.6 * (1.0 - exp(-sh.r * uDenGain * 0.5)) - 0.18 * (1.0 - exp(-ao.r * uDenGain * 0.4));
  metal *= 1.0 - 0.35 * (1.0 - exp(-textureLod(uDen, uv, 2.0).g * uDenGain));

  // Yığın halindeki kumun gövdesi
  float raw = textureLod(uDen, uv, 0.5).r * uDenGain;
  float cover = smoothstep(0.15, 2.2, raw);
  vec3 sn = sandNormal(uv);
  float diff = max(dot(sn, LIGHT), 0.0);
  vec3 sand = uSand * (0.22 + 0.82 * diff) * (0.82 + 0.34 * hash(floor(uv * 900.0)));
  vec3 col = mix(metal, sand, cover * 0.92);

  // Ortadaki titreştirici vida
  float rc = length(uv - 0.5);
  if (rc < 0.03) {
    vec2 q = (uv - 0.5) / 0.03;
    vec3 n = normalize(vec3(q.x, sqrt(max(1.0 - dot(q, q), 0.0)) + 0.35, q.y));
    vec3 cap = vec3(0.20, 0.21, 0.25) * (0.35 + max(dot(n, LIGHT), 0.0));
    cap += pow(max(dot(n, H), 0.0), 40.0) * 0.8;
    float slot = step(abs(q.x + q.y), 0.14) * step(length(q), 0.62);
    col = cap * (1.0 - 0.7 * slot);
  }
  col = mix(col, col * 0.55, smoothstep(0.03, 0.033, rc) * (1.0 - smoothstep(0.033, 0.046, rc)));
  // çerçevenin plakaya düşürdüğü gölge
  float edge = min(min(uv.x, 1.0 - uv.x * 0.35), min(uv.y, 1.0 - uv.y * 0.35));
  col *= 0.62 + 0.38 * smoothstep(0.0, 0.035, edge);
  o = vec4(col * mix(vec3(1.0), room(vWorld.xz), 0.75), 1.0);
}`;

const GRAIN_VS = `#version 300 es
precision highp float;
uniform sampler2D uPos;
uniform int uSide;
uniform mat4 uVP;
uniform float uPx;
uniform vec3 uSand, uMood;
out vec3 vColor;
${SAND_LIGHT}
${ROOM}
void main() {
  vec4 P = texelFetch(uPos, ivec2(gl_VertexID % uSide, gl_VertexID / uSide), 0);
  float seed = P.w;
  float air = smoothstep(0.001, 0.012, P.z);
  float h = heightAt(P.xy, 1.0);
  vec3 world = vec3(P.x * 2.0 - 1.0, 0.003 + P.z * 2.0 + h * 0.028 * (0.4 + 0.6 * seed), P.y * 2.0 - 1.0);
  vec3 n = sandNormal(P.xy);
  float diff = mix(max(dot(n, LIGHT), 0.0), 0.75, air);
  float tone = 0.55 + 0.8 * fract(seed * 7.31);
  vec3 c = uSand * tone * (0.28 + 0.9 * diff);
  c = mix(c, c * vec3(0.62, 0.55, 0.5), step(0.86, fract(seed * 13.7)));   // koyu taneler
  c += step(0.988, seed) * 0.55;                                           // parlayan kristaller
  c += uMood * 0.10 * air;
  vColor = c * mix(vec3(1.0), room(world.xz), 0.75);
  gl_Position = uVP * vec4(world, 1.0);
  gl_PointSize = uPx * (0.75 + 0.6 * fract(seed * 3.17)) / gl_Position.w;
}`;
const GRAIN_FS = `#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.25) discard;
  float lit = 1.0 - 0.28 * (q.x + q.y);
  o = vec4(vColor * lit, 0.92 * (1.0 - smoothstep(0.7, 1.25, r)));
}`;

const DUNE_LIB = `
uniform float uWind;
uniform highp sampler2D uSpineTex; // kumun altındaki solucanın kabarık haritası
uniform vec4 uSpineBox;  // kabarığın kapladığı alan (solucan yoksa boş)
uniform float uHere;     // solucanın varlığı 0..1: her etkisi bununla yavaşça girip çıkmalı
uniform highp sampler2D uTrailTex; // solucanın dağıttığı kum: geçtiği yerde 1, zamanla söner
const vec4 TRAIL_BOX = vec4(-6.0, -5.0, 6.0, 5.0);
const vec2 WIND = vec2(0.943, 0.333);
const vec3 SUN = vec3(-0.69, 0.43, -0.58);
const float Y0 = -0.21, HMAX = 0.6;
float boxDist(vec2 p, float half_) {
  vec2 d = abs(p) - half_;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
// Kumul sırası: rüzgâr tarafı uzun ve yumuşak, arka yüzü kısa ve dik.
float ridge(vec2 p, float len, float drift, out float q, out float amp) {
  float a = dot(p, WIND) - drift;
  float b = dot(p, vec2(-WIND.y, WIND.x));
  a += (vnoise(vec2(b * 0.85, a * 0.25 + drift * 0.3)) - 0.5) * 1.6 + (vnoise(vec2(b * 2.3 + 9.0, a * 0.6)) - 0.5) * 0.3;
  float n = floor(a / len);
  q = fract(a / len);
  amp = smoothstep(0.15, 0.8, vnoise(vec2(b * 0.7 + n * 7.31, n * 1.7 + 3.0)));
  return q < 0.76 ? pow(q / 0.76, 1.5) : pow((1.0 - q) / 0.24, 1.12);
}
// Masanın çevresi düz kalır, kumullar uzaklaştıkça yükselir.
float level(vec2 p) { return smoothstep(0.0, 1.0, boxDist(p, 1.11)); }
// Düzgün sıralar oluşmasın diye kumulların yönü ve aralığı bölgeden bölgeye bükülür.
vec2 warped(vec2 p) {
  return p + (vec2(vnoise(p * 0.45 + 5.0), vnoise(p * 0.45 + 17.0)) - 0.5) * 1.9
    + (vec2(vnoise(p * 1.25 + 41.0), vnoise(p * 1.25 + 67.0)) - 0.5) * 0.34;
}
// Kumullar yerinde durur (yalnızca belli belirsiz kayar); hareketi savrulan kum verir.
float dunes(vec2 p) {
  float q, amp;
  float big = ridge(warped(p), 2.35, uWind * 0.012, q, amp) * (0.12 + 0.88 * amp);
  float soft = vnoise(p * 1.15 + 31.0) * 0.10; // yumuşak tümsekler: ikinci bir çizgi oluşturmaz
  return (big * 0.42 + soft) * level(p);
}
float churnAt(vec2 p) { return textureLod(uTrailTex, (p - TRAIL_BOX.xy) / (TRAIL_BOX.zw - TRAIL_BOX.xy), 0.0).r; }
// Solucanın dağıttığı yerde kum dağı çöker: sırtlar kırılıp yana savrulur, kenara set ve öbek yığılır.
float sandBase(vec2 p, float c) {
  if (c < 0.01) return dunes(p);
  vec2 shove = (vec2(vnoise(p * 2.3 + 3.0), vnoise(p * 2.3 + 11.0)) - 0.5) * 1.5 * c;
  float berm = 0.11 * smoothstep(0.02, 0.30, c) * smoothstep(0.75, 0.30, c) * (0.5 + vnoise(p * 4.0));
  float clods = c * (vnoise(p * 7.5) - 0.45) * 0.11;
  return dunes(p + shove) * (1.0 - 0.85 * c) + (berm + clods) * level(p);
}
// Gövdenin oturduğu kum tabanı: solucanın geçtiği yerde kumullar yassılır.
float duneFloor(vec2 p) { return Y0 + sandBase(p, churnAt(p)) * 0.45; }
// x: omurgaya uzaklık (genişlik cinsinden), y: kabarığın yüksekliği, z: baştan kaçıncı boğum
// Değerler her karede bir kez küçük bir dokuya yazılır (SPINE_FS); burada yalnızca okunur.
vec3 spineAt(vec2 p) {
  if (p.x < uSpineBox.x || p.y < uSpineBox.y || p.x > uSpineBox.z || p.y > uSpineBox.w) return vec3(9.0, 0.0, 0.0);
  return texture(uSpineTex, (p - uSpineBox.xy) / (uSpineBox.zw - uSpineBox.xy)).xyz;
}
float height(vec2 p) {
  vec3 w = spineAt(p);
  float k2 = w.x * w.x;
  float swell = w.y * exp(-k2) * (0.93 + 0.14 * vnoise(p * 3.5)); // düzgün boru gibi durmasın
  return Y0 + sandBase(p, churnAt(p)) * (1.0 - 0.55 * uHere * exp(-k2 * 0.9)) + swell + 0.012 * vnoise(p * 5.0);
}
`;

// Gövdenin o anki yerini dağılma haritasına işler (eskisiyle en büyüğü alınır).
const TRAIL_SIZE = 384;
const TRAIL_FS = `#version 300 es
precision highp float;
uniform vec4 uSpine[13];
uniform float uStrength;
out vec4 o;
${ROOM}
void main() {
  vec2 p = mix(vec2(-6.0, -5.0), vec2(6.0, 5.0), gl_FragCoord.xy / ${TRAIL_SIZE}.0);
  float c = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 a = uSpine[i].xy, ba = uSpine[i + 1].xy - a, pa = p - a;
    float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    float k = length(pa - ba * t) / max(mix(uSpine[i].w, uSpine[i + 1].w, t), 1e-3);
    if (k > 2.8) continue;
    k *= 0.65 + 0.7 * vnoise(p * 2.7); // kenar düzgün değil, parça parça dağılsın
    c = max(c, 1.0 - smoothstep(0.35, 1.9, k));
  }
  o = vec4(c * uStrength);
}`;

// Kum yüksekliği her piksel için onlarca kez gerekir; bir kez haritaya yazılıp oradan okunur.
const HEIGHT_W = 1024, HEIGHT_H = 768;
const BAKED_GLSL = `
uniform highp sampler2D uHeight;
uniform vec4 uHeightBox;
// r: kum yüzeyi, g: solucan gövdesinin oturduğu taban
vec2 baked(vec2 p) { return textureLod(uHeight, (p - uHeightBox.xy) / (uHeightBox.zw - uHeightBox.xy), 0.0).rg; }
`;
const BAKE_FS = () => `#version 300 es
precision highp float;
uniform vec4 uHeightBox;
out vec4 o;
${ROOM}
${DUNE_LIB}
void main() {
  vec2 p = mix(uHeightBox.xy, uHeightBox.zw, gl_FragCoord.xy / vec2(${HEIGHT_W}.0, ${HEIGHT_H}.0));
  o = vec4(height(p), duneFloor(p), 0.0, 1.0);
}`;

// Solucanın omurgasını kapladığı alanın haritasına çevirir.
// Komşu parçalar yumuşakça karıştırılır; boğum yerlerinde kırışık oluşmaz.
const SPINE_SIZE = 256;
const SPINE_FS = `#version 300 es
precision highp float;
uniform vec4 uSpine[13];  // x, z, kabarığın yüksekliği, genişliği
uniform vec4 uSpineBox;
out vec4 o;
void main() {
  vec2 p = mix(uSpineBox.xy, uSpineBox.zw, gl_FragCoord.xy / ${SPINE_SIZE}.0);
  float sum = 0.0, h = 0.0, along = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 a = uSpine[i].xy, ba = uSpine[i + 1].xy - a, pa = p - a;
    float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    float k = length(pa - ba * t) / max(mix(uSpine[i].w, uSpine[i + 1].w, t), 1e-3);
    if (k > 2.8) continue;
    float weight = exp(-9.0 * k * k);
    sum += weight;
    h += weight * mix(uSpine[i].z, uSpine[i + 1].z, t);
    along += weight * (float(i) + t);
  }
  if (sum < 1e-30) { o = vec4(3.0, 0.0, 0.0, 1.0); return; }
  float k = sqrt(max(-log(min(sum, 1.0)) / 9.0, 0.0));
  o = vec4(min(k, 3.0), h / sum, along / sum, 1.0);
}`;

// Hareketli çöl: rüzgâr yönünde yürüyen kumullar, alçak güneş, gölgeler ve kum dalgacıkları.
const DUNE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uEye, uFwd, uUp;
uniform float uTan, uShift;
out vec4 o;
${ROOM}
${DUNE_LIB}
${BAKED_GLSL}
void main() {
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 dir = uFwd + vec3(ndc.x * uTan * uRes.x / uRes.y, 0.0, 0.0) + uUp * (ndc.y - uShift) * uTan;
  float dy = min(dir.y, -0.05);
  float k0 = (Y0 + HMAX - uEye.y) / dy, k1 = (Y0 - 0.01 - uEye.y) / dy;
  float prevK = k0, prevD = HMAX, k = k1;
  for (int i = 1; i <= 16; i++) {
    float kk = mix(k0, k1, float(i) / 16.0);
    vec3 r = uEye + dir * kk;
    float d = r.y - baked(r.xz).r;
    if (d < 0.0) { k = mix(prevK, kk, prevD / (prevD - d)); break; }
    prevK = kk;
    prevD = d;
  }
  vec2 p = (uEye + dir * k).xz;
  float e = max(0.012, (uHeightBox.z - uHeightBox.x) / 1024.0), h0 = baked(p).r;
  vec3 n = normalize(vec3(h0 - baked(p + vec2(e, 0.0)).r, e, h0 - baked(p + vec2(0.0, e)).r));

  float q, amp;
  ridge(warped(p), 2.35, uWind * 0.012, q, amp);
  float near_ = level(p);
  float slip = smoothstep(0.75, 0.80, q) * near_ * smoothstep(0.0, 0.4, amp);

  // rüzgâr dalgacıkları: iki ayrı boy, kıvrık, yer yer silik; dik yüzde oluşmaz
  float bend = (vnoise(p * 0.9) - 0.5) * 0.42 + (vnoise(p * 3.1) - 0.5) * 0.17 + (vnoise(p * 9.0) - 0.5) * 0.05;
  float wider = smoothstep(0.40, 0.62, vnoise(p * 0.8 + 21.0));
  float phase = (dot(p, WIND) - uWind * 0.022 + bend) * 6.2832 / 0.058;
  float phase2 = (dot(p, vec2(0.80, 0.60)) - uWind * 0.015 - bend * 0.8) * 6.2832 / 0.103;
  float ripple = 0.14 * (1.0 - 0.9 * slip) * smoothstep(0.34, 0.80, vnoise(p * 1.1 + 4.0));
  vec3 worm = spineAt(p);
  float stirred = uHere * exp(-worm.x * worm.x);
  float churn = churnAt(p);
  ripple *= (1.0 - 0.85 * stirred) * (1.0 - 0.9 * churn); // dağılan kumda dalgacık kalmaz
  ripple *= smoothstep(0.62, 0.90, n.y); // dik yamaçta dalgacık tutunmaz
  float slope = mix(cos(phase) + 0.35 * cos(phase * 2.0), cos(phase2) + 0.35 * cos(phase2 * 2.0), wider);
  n = normalize(n - vec3(WIND.x, 0.0, WIND.y) * slope * ripple);

  float shade = 1.0;
  float jitter = rnd2(gl_FragCoord.xy) - 0.5; // adım izleri gölgede çizgi bırakmasın
  for (int i = 1; i <= 15; i++) {
    float j = float(i) + jitter * 0.8;
    float t = 0.015 + j * j * 0.0053;
    float above = h0 + SUN.y * t + 0.008 - baked(p + SUN.xz * t).r;
    shade = min(shade, clamp(above / (t * 0.16) + 0.5, 0.0, 1.0));
    if (shade <= 0.0) break;
  }
  float diff = max(dot(n, SUN), 0.0) * shade;
  float tone = vnoise(p * 0.8 + 2.0) * 0.7 + vnoise(p * 4.0) * 0.3 - stirred * 0.45 * vnoise(p * 23.0);
  vec3 col, albedo;
  if (uNight > 0.5) {
    albedo = mix(vec3(0.54, 0.47, 0.44), vec3(0.68, 0.60, 0.53), tone);
    col = albedo * (vec3(0.085, 0.105, 0.19) * (0.5 + 0.5 * n.y) + vec3(0.44, 0.55, 0.90) * diff * 0.78);
  } else {
    albedo = mix(vec3(0.76, 0.52, 0.31), vec3(0.88, 0.67, 0.43), tone);
    col = albedo * (vec3(0.40, 0.32, 0.38) * (0.55 + 0.45 * n.y) + vec3(1.28, 1.08, 0.82) * diff * 1.12);
  }
  col *= 1.0 + 0.05 * mix(sin(phase), sin(phase2), wider) * ripple * 3.0;
  col = mix(col, vec3(dot(col, vec3(0.33))), 0.08); // gerçek kumun donuk tonu
  col *= 1.0 - churn * (0.10 + 0.22 * vnoise(p * 17.0)); // alttan çıkan koyu, pütürlü kum

  float cast_ = boxDist(p - vec2(0.30, 0.24), 1.09);
  float contact = boxDist(p, 1.1);
  if (uNight > 0.5) col += albedo * vec3(1.0, 0.66, 0.34) * 0.32 * exp(-max(contact, 0.0) * 2.0);
  col *= 1.0 - (1.0 - smoothstep(-0.10, 0.34, cast_)) * 0.46;
  col *= 1.0 - 0.45 * exp(-max(contact, 0.0) * 18.0);

  vec2 v = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - dot(v, v) * (uNight > 0.5 ? 0.7 : 0.3);
  // alfa: rüzgârın sırttan kum koparacağı yer
  float d = fract(q - 0.755);
  float plume = smoothstep(0.0, 0.03, d) * exp(-d * 9.0) * amp * near_;
  o = vec4(col, plume);
}`;

// Kumul görüntüsünün üstüne tam çözünürlükte solucanın sırtı ve savrulan kum.
const DRIFT_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uWorm;
uniform vec2 uRes;
uniform vec3 uEye, uFwd, uUp;
uniform float uTan, uShift, uGust, uTime, uWormOn;
out vec4 o;
${ROOM}
${DUNE_LIB}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes, ndc = uv * 2.0 - 1.0;
  vec3 dir = uFwd + vec3(ndc.x * uTan * uRes.x / uRes.y, 0.0, 0.0) + uUp * (ndc.y - uShift) * uTan;
  vec2 p = (uEye + dir * ((-0.12 - uEye.y) / min(dir.y, -0.05))).xz;
  vec4 scene = texture(uScene, uv);
  vec3 col = scene.rgb;
  bool night = uNight > 0.5;

  float covered = 0.0;
  if (uWormOn > 0.5) {
    vec4 worm = texture(uWorm, uv);
    col = col * (1.0 - worm.a) + worm.rgb;
    covered = worm.a;
  }

  // savrulan ince kum: rüzgâr sağanak sağanak gelir, şeritler ilerlerken biçim değiştirir
  float a_ = dot(p, WIND), b_ = dot(p, vec2(-WIND.y, WIND.x));
  float squall = vnoise(vec2(a_ * 0.55 - uWind * 1.7, b_ * 0.9 + uWind * 0.23)) * 0.65
    + vnoise(vec2(a_ * 1.2 - uWind * 3.1, b_ * 1.8 - uWind * 0.43)) * 0.35;
  float bend = vnoise(vec2(a_ * 1.7 - uWind * 3.4, b_ * 2.3 + uWind * 0.71));
  float streak = vnoise(vec2(a_ * 2.6 - uWind * 9.0, b_ * 19.0 + bend * 7.0 + uWind * 0.93))
    * (0.45 + 0.9 * vnoise(vec2(a_ * 1.3 - uWind * 5.3, b_ * 31.0 - bend * 9.0 - uWind * 1.37)));
  float lift = clamp(scene.a * 1.1 + 0.07 + uGust * 0.3, 0.0, 0.8);
  float wisp = smoothstep(0.26, 0.82, streak) * lift * smoothstep(0.34, 0.70, squall) * 1.25;
  col = mix(col, night ? vec3(0.36, 0.41, 0.58) : vec3(1.0, 0.84, 0.60), wisp * (night ? 0.45 : 0.62) * (1.0 - 0.65 * covered)
    * (0.30 + 0.70 * smoothstep(0.10, 0.50, dot(scene.rgb, vec3(0.33))))); // gölgedeki yamaçta çizgi çizgi durmasın
  vec2 cell = floor(p * 210.0);
  col *= 1.0 + (rnd2(cell) - 0.5) * 0.17;
  col += step(0.996, rnd2(cell + 3.7)) * (night ? 0.10 : 0.22);

  o = vec4(col, 1.0);
}`;

const DEN_SIZE = 768;

class Sand {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('webgl2');
    this.gl = gl;
    this.canvas = canvas;
    this.frame = 0;
    this.wind = 0;
    this.gust = 0;
    this.duneFrame = 0;
    this.wormOn = true;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.tilt = 0.62;
    this.inset = 0; // ekranın altta boş bırakılacak oranı
    this.insetTop = 0;
    this.scatterNext = false;
    this.prog = {
      update: this.program(FULL_VS, UPDATE_FS),
      spine: this.program(FULL_VS, SPINE_FS),
      trail: this.program(FULL_VS, TRAIL_FS),
      bake: this.program(FULL_VS, BAKE_FS()),
      density: this.program(DENSITY_VS, DENSITY_FS),
      plate: this.program(PLATE_VS, PLATE_FS),
      grain: this.program(GRAIN_VS, GRAIN_FS),
      dune: this.program(FULL_VS, DUNE_FS),
      drift: this.program(FULL_VS, DRIFT_FS),
      worm: this.program(FULL_VS, WORM_FS),
    };
    this.emptyVAO = gl.createVertexArray();
    this.buildPlate();
    this.den = this.texture(DEN_SIZE, gl.RGBA16F, Math.log2(DEN_SIZE) | 0, gl.LINEAR_MIPMAP_LINEAR);
    this.denFB = this.framebuffer([this.den]);
    this.setCount(512);
  }

  program(vs, fs) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const loc = {};
    return { p, u: name => (name in loc ? loc[name] : (loc[name] = gl.getUniformLocation(p, name))) };
  }

  texture(size, format, levels, minFilter, data) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, size, size);
    if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, size, size, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, minFilter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  framebuffer(textures) {
    const gl = this.gl;
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return fb;
  }

  setCount(side) {
    const gl = this.gl;
    for (const s of this.state || []) {
      gl.deleteTexture(s.pos); gl.deleteTexture(s.vel); gl.deleteFramebuffer(s.fb);
    }
    this.side = side;
    this.count = side * side;
    const pos = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) {
      pos[i * 4] = 0.01 + 0.98 * Math.random();
      pos[i * 4 + 1] = 0.01 + 0.98 * Math.random();
      pos[i * 4 + 3] = Math.random();
    }
    this.state = [0, 1].map(() => {
      const p = this.texture(side, gl.RGBA32F, 1, gl.NEAREST, pos);
      const v = this.texture(side, gl.RGBA32F, 1, gl.NEAREST);
      return { pos: p, vel: v, fb: this.framebuffer([p, v]) };
    });
    this.cur = 0;
  }

  buildPlate() {
    const gl = this.gl;
    const v = [];
    const quad = (p, uv, n, wood) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(...p[i], ...n, ...uv[i], wood); };
    quad([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 0], 0);
    // Çerçevenin bir kenarı: (içten uzaklık, yükseklik) kesiti; diğerleri döndürülerek elde edilir.
    const profile = [[1.0, -0.02], [1.0, 0.038], [1.008, 0.046], [1.082, 0.046], [1.11, 0.020], [1.11, -0.2]];
    for (let side = 0; side < 4; side++) {
      const c = Math.round(Math.cos(side * Math.PI / 2)), s = Math.round(Math.sin(side * Math.PI / 2));
      const turn = (x, y, z) => [x * c - z * s, y, x * s + z * c];
      let across = 0;
      for (let i = 0; i + 1 < profile.length; i++) {
        const [d0, y0] = profile[i], [d1, y1] = profile[i + 1];
        const len = Math.hypot(d1 - d0, y1 - y0);
        const n = turn(0, (d1 - d0) / len, (y0 - y1) / len);
        const next = across + len;
        quad([turn(-d0, y0, d0), turn(d0, y0, d0), turn(d1, y1, d1), turn(-d1, y1, d1)],
          [[-d0, across], [d0, across], [d1, next], [-d1, next]], n, side + 1);
        across = next;
      }
    }
    const stride = 9;
    this.plateVerts = v.length / stride;
    this.plateVAO = gl.createVertexArray();
    gl.bindVertexArray(this.plateVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    [['aPos', 3, 0], ['aNormal', 3, 3], ['aUV', 2, 6], ['aWood', 1, 8]].forEach(([name, size, offset]) => {
      const loc = gl.getAttribLocation(this.prog.plate.p, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, offset * 4);
    });
    gl.bindVertexArray(null);
  }

  // Plaka pencereye her açıda sığacak şekilde kamerayı yerleştirir.
  camera(aspect) {
    const t = Math.tan(0.25), c = Math.cos(this.tilt), s = Math.sin(this.tilt);
    const f = [0, -c, -s], up = [0, s, -c];
    let dist = 0;
    for (const x of [-1.11, 1.11]) for (const y of [0.046, -0.2]) for (const z of [-1.11, 1.11]) {
      const depth = y * f[1] + z * f[2], yv = y * up[1] + z * up[2];
      dist = Math.max(dist, Math.abs(x) / (0.93 * t * aspect) - depth, Math.abs(yv) / (0.95 * (1 - this.inset - this.insetTop) * t) - depth);
    }
    const eye = [0, dist * c, dist * s];
    const near = 0.1, far = 60, k = 1 / t;
    const view = [1, up[0], -f[0], 0, 0, up[1], -f[1], 0, 0, up[2], -f[2], 0,
      0, -(up[1] * eye[1] + up[2] * eye[2]), f[1] * eye[1] + f[2] * eye[2], 1];
    const proj = [k / aspect, 0, 0, 0, 0, k, 0, 0, 0, -(this.inset - this.insetTop), (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    const vp = new Float32Array(16);
    for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let i = 0; i < 4; i++) sum += proj[i * 4 + row] * view[col * 4 + i];
      vp[col * 4 + row] = sum;
    }
    this.cam = { vp, eye, f, up, t, aspect, shift: this.inset - this.insetTop, inset: this.inset };
    return this.cam;
  }

  // Fare konumunu (0..1, sol üst köşeden) plaka koordinatına çevirir.
  pick(nx, ny) {
    const { eye, f, up, t, aspect, shift } = this.cam;
    const x = (nx * 2 - 1) * t * aspect, y = (1 - ny * 2 - shift) * t;
    const d = [x, f[1] + up[1] * y, f[2] + up[2] * y];
    if (d[1] >= 0) return null;
    const k = -eye[1] / d[1];
    const u = (eye[0] + d[0] * k) * 0.5 + 0.5, v = (eye[2] + d[2] * k) * 0.5 + 0.5;
    return u < 0 || u > 1 || v < 0 || v > 1 ? null : [u, v];
  }

  bind(unit, tex) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  field(prog, s) {
    this.gl.uniform4fv(prog.u('uModes'), s.modes);
  }

  view(P, cam, w, h, s) {
    const gl = this.gl;
    gl.uniform2f(P.u('uRes'), w, h);
    gl.uniform3fv(P.u('uEye'), cam.eye);
    gl.uniform3fv(P.u('uFwd'), cam.f);
    gl.uniform3fv(P.u('uUp'), cam.up);
    gl.uniform1f(P.u('uTan'), cam.t);
    gl.uniform1f(P.u('uShift'), cam.shift);
    gl.uniform1f(P.u('uNight'), s.night);
  }

  // Solucan ayrı, küçültülmüş bir katmana yalnızca kapladığı dikdörtgen kadar çizilir.
  drawWorm(s, cam, w, h, worm) {
    const gl = this.gl, show = worm.show;
    const scale = Math.min(1, Math.sqrt(3.6e5 / (w * h)));
    const ww = Math.round(w * scale), wh = Math.round(h * scale);
    let target = this.wormLayer;
    if (!target || target.w !== ww || target.h !== wh) {
      if (target) { gl.deleteTexture(target.tex); gl.deleteFramebuffer(target.fb); }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ww, wh);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
      }
      target = this.wormLayer = { tex, fb: this.framebuffer([tex]), w: ww, h: wh };
    }
    const px = (v, size) => Math.min(size, Math.max(0, Math.round((v * 0.5 + 0.5) * size)));
    const x0 = px(show.box[0], ww), y0 = px(show.box[1], wh), x1 = px(show.box[2], ww), y1 = px(show.box[3], wh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, ww, wh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (x1 <= x0 || y1 <= y0) return target.tex;
    const P = this.prog.worm;
    gl.useProgram(P.p);
    this.view(P, cam, ww, wh, s);
    this.wormShape(P, worm);
    gl.uniform1f(P.u('uTime'), s.time);
    gl.uniform4fv(P.u('uBody[0]'), show.body);
    gl.uniform2i(P.u('uSpan'), show.span[0], show.span[1]);
    gl.uniform1f(P.u('uBodyOn'), show.bodyOn);
    gl.uniform1f(P.u('uSpacing'), show.spacing);
    gl.uniform4fv(P.u('uBound'), show.bound);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, x1 - x0, y1 - y0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    return target.tex;
  }

  wormShape(P, worm) {
    this.gl.uniform1f(P.u('uWind'), this.wind);
    this.gl.uniform4fv(P.u('uSpineBox'), worm.box);
    this.gl.uniform1i(P.u('uSpineTex'), 3);
    this.gl.uniform1f(P.u('uHere'), worm.here);
    this.gl.uniform1i(P.u('uTrailTex'), 4);
    this.gl.uniform1i(P.u('uHeight'), 5);
    if (this.heightBox) this.gl.uniform4fv(P.u('uHeightBox'), this.heightBox);
  }

  // Haritanın kaplaması gereken alan: ekranda görünen kum ve gölge atabilecek kenar payı.
  groundBox(cam) {
    let x0 = -2, z0 = -2, x1 = 2, z1 = 2;
    for (const nx of [-1, 1]) for (const ny of [-1, 1]) for (const y of [-0.22, 0.39]) {
      const x = nx * cam.t * cam.aspect, v = (ny - cam.shift) * cam.t;
      const k = (y - cam.eye[1]) / Math.min(cam.f[1] + cam.up[1] * v, -0.05);
      const px = Math.max(-12, Math.min(12, x * k)), pz = Math.max(-12, Math.min(12, cam.eye[2] + (cam.f[2] + cam.up[2] * v) * k));
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
    }
    return [x0 - 1.4, z0 - 1.2, x1 + 0.3, z1 + 0.3];
  }

  bakeHeight(cam, worm) {
    const gl = this.gl;
    if (!this.height) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      // 32 bit: 16 bitte düz yamaçlarda ışık basamak basamak görünür
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.getExtension('OES_texture_float_linear') ? gl.RG32F : gl.RG16F, HEIGHT_W, HEIGHT_H);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
      }
      this.height = { tex, fb: this.framebuffer([tex]) };
    }
    this.heightBox = this.groundBox(cam);
    const P = this.prog.bake;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.height.fb);
    gl.viewport(0, 0, HEIGHT_W, HEIGHT_H);
    gl.useProgram(P.p);
    this.wormShape(P, worm);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.bind(5, this.height.tex);
    gl.activeTexture(gl.TEXTURE2);
  }

  // Eski izi söndürür (kum yavaşça yeniden yığılır), sonra gövdenin yeni yerini ekler.
  stampTrail(worm) {
    const gl = this.gl;
    if (!this.trail) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, TRAIL_SIZE, TRAIL_SIZE);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
      }
      this.trail = { tex, fb: this.framebuffer([tex]) };
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const P = this.prog.trail, keep = Math.exp(-this.trailDt / 13);
    this.trailDt = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.trail.fb);
    gl.viewport(0, 0, TRAIL_SIZE, TRAIL_SIZE);
    gl.useProgram(P.p);
    gl.enable(gl.BLEND);
    gl.blendColor(keep, keep, keep, keep);
    gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (worm.here > 0) {
      gl.uniform4fv(P.u('uSpine[0]'), worm.spine);
      gl.uniform1f(P.u('uStrength'), worm.here);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.blendEquation(gl.MAX);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.blendEquation(gl.FUNC_ADD);
    }
    gl.disable(gl.BLEND);
    this.bind(4, this.trail.tex);
    gl.activeTexture(gl.TEXTURE2);
  }

  bakeSpine(worm) {
    const gl = this.gl;
    if (!this.spine) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, SPINE_SIZE, SPINE_SIZE);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
      }
      this.spine = { tex, fb: this.framebuffer([tex]) };
    }
    if (worm.box[0] < worm.box[2]) {
      const P = this.prog.spine;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.spine.fb);
      gl.viewport(0, 0, SPINE_SIZE, SPINE_SIZE);
      gl.useProgram(P.p);
      gl.uniform4fv(P.u('uSpine[0]'), worm.spine);
      gl.uniform4fv(P.u('uSpineBox'), worm.box);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.bind(3, this.spine.tex);
    gl.activeTexture(gl.TEXTURE2);
  }

  // Kumullar neredeyse durağan: küçültülmüş bir hedefe iki karede bir çizilir.
  desert(s, cam, w, h) {
    const gl = this.gl;
    const dt = Math.min(0.1, Math.max(0, s.time - (this.windTime ?? s.time)));
    this.windTime = s.time;
    gl.activeTexture(gl.TEXTURE2); // yeni dokular plakanın okuduğu birimi ezmesin
    this.gust = Math.max(this.gust * Math.exp(-dt * 1.8), Math.min(1, s.kick * 1.3));
    if (!this.calm.matches) this.wind += dt * (0.22 + 0.32 * s.energy + 0.25 * this.gust);
    const state = this.worm || (this.worm = Worm.create());
    if (!this.calm.matches) Worm.update(state, dt, s, cam, this.wormOn);
    this.soft = (this.soft || 0) + (this.gust - (this.soft || 0)) * Math.min(1, dt * 7);
    const worm = Worm.frame(this.calm.matches ? null : state, cam, s.time, this.soft);

    this.bakeSpine(worm);

    const scale = Math.min(1, Math.sqrt(1.0e6 / (w * h)));
    const dw = Math.round(w * scale), dh = Math.round(h * scale);
    let target = this.dune, fresh = false;
    if (!target || target.w !== dw || target.h !== dh) {
      if (target) { gl.deleteTexture(target.tex); gl.deleteFramebuffer(target.fb); }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, dw, dh);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
      }
      target = this.dune = { tex, fb: this.framebuffer([tex]), w: dw, h: dh };
      fresh = true;
    }
    this.trailDt = (this.trailDt || 0) + (this.calm.matches ? 0 : dt);
    if (this.duneFrame++ % 2 === 0 || fresh) {
      this.stampTrail(worm);
      this.bakeHeight(cam, worm);
      const P = this.prog.dune;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
      gl.viewport(0, 0, dw, dh);
      gl.useProgram(P.p);
      this.view(P, cam, dw, dh, s);
      this.wormShape(P, worm);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const layer = worm.show && this.drawWorm(s, cam, w, h, worm);
    const P = this.prog.drift;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(P.p);
    this.view(P, cam, w, h, s);
    this.bind(0, target.tex); gl.uniform1i(P.u('uScene'), 0);
    this.wormShape(P, worm);
    gl.uniform1f(P.u('uGust'), this.gust);
    gl.uniform1f(P.u('uTime'), s.time);
    gl.uniform1f(P.u('uWormOn'), layer ? 1 : 0);
    if (layer) this.bind(2, layer);
    gl.uniform1i(P.u('uWorm'), 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  step(dt, s) {
    const gl = this.gl, P = this.prog.update;
    const src = this.state[this.cur], dst = this.state[1 - this.cur];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, this.side, this.side);
    gl.disable(gl.BLEND);
    gl.useProgram(P.p);
    gl.bindVertexArray(this.emptyVAO);
    this.bind(0, src.pos); gl.uniform1i(P.u('uPos'), 0);
    this.bind(1, src.vel); gl.uniform1i(P.u('uVel'), 1);
    gl.uniform1f(P.u('uDt'), dt);
    gl.uniform1f(P.u('uDrive'), s.drive);
    gl.uniform1f(P.u('uKick'), s.kick);
    gl.uniform1f(P.u('uPull'), s.pull);
    gl.uniform1f(P.u('uScatter'), this.scatterNext ? 1 : 0);
    gl.uniform1ui(P.u('uFrame'), this.frame++);
    gl.uniform3fv(P.u('uTouch'), s.touch);
    this.field(P, s);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.cur = 1 - this.cur;
    this.scatterNext = false;
  }

  render(s) {
    const gl = this.gl, c = this.canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(c.clientWidth * ratio)), h = Math.max(1, Math.round(c.clientHeight * ratio));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const cam = this.camera(w / h);
    const pos = this.state[this.cur].pos;
    const denGain = 262144 / this.count;

    // 1) yoğunluk haritası
    let P = this.prog.density;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.denFB);
    gl.viewport(0, 0, DEN_SIZE, DEN_SIZE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(P.p);
    gl.bindVertexArray(this.emptyVAO);
    this.bind(0, pos); gl.uniform1i(P.u('uPos'), 0);
    gl.uniform1i(P.u('uSide'), this.side);
    gl.uniform1f(P.u('uSize'), 2);
    gl.drawArrays(gl.POINTS, 0, this.count);
    this.bind(1, this.den);
    gl.generateMipmap(gl.TEXTURE_2D);

    // 2) arka plan
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    this.desert(s, cam, w, h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    // 3) metal plaka ve kum gövdesi
    P = this.prog.plate;
    gl.useProgram(P.p);
    gl.bindVertexArray(this.plateVAO);
    gl.uniformMatrix4fv(P.u('uVP'), false, cam.vp);
    gl.uniform3fv(P.u('uEye'), cam.eye);
    gl.uniform3fv(P.u('uMood'), s.mood);
    gl.uniform3fv(P.u('uSand'), s.sand);
    gl.uniform1f(P.u('uDrive'), s.drive);
    gl.uniform1f(P.u('uTime'), s.time);
    gl.uniform1f(P.u('uFlash'), s.bolt);
    gl.uniform1f(P.u('uNight'), s.night);
    gl.uniform1i(P.u('uDen'), 1);
    gl.uniform1f(P.u('uDenGain'), denGain);
    this.field(P, s);
    gl.drawArrays(gl.TRIANGLES, 0, this.plateVerts);

    // 4) tek tek taneler
    P = this.prog.grain;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(P.p);
    gl.bindVertexArray(this.emptyVAO);
    this.bind(0, pos); gl.uniform1i(P.u('uPos'), 0); // arka plan bu birimi kendi resmi için kullanmış olabilir
    gl.uniform1i(P.u('uSide'), this.side);
    gl.uniform1i(P.u('uDen'), 1);
    gl.uniform1f(P.u('uDenGain'), denGain);
    gl.uniformMatrix4fv(P.u('uVP'), false, cam.vp);
    // tanenin dünya boyutu → ekran pikseli
    gl.uniform1f(P.u('uPx'), 0.0062 * h / (2 * cam.t) * Math.pow(denGain, 0.3));
    gl.uniform3fv(P.u('uSand'), s.sand);
    gl.uniform3fv(P.u('uMood'), s.mood);
    gl.uniform1f(P.u('uNight'), s.night);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  }
}
