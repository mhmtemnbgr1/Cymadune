// Kum solucanı: kumun altında, plakanın çevresinde kesintisiz dolaşır ve kumulları dağıtır;
// arada sırtının üstü görünür. Hareket burada, sırtın görüntüsü WORM_FS içinde.
'use strict';

const WORM_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uEye, uFwd, uUp;
uniform float uTan, uShift, uTime, uSpacing, uBodyOn;
uniform vec4 uBody[13];    // x, kum tabanına göre yükseklik, z, yarıçap
uniform ivec2 uSpan;       // kumun üstüne çıkan parçaların ilki ve sonuncusu
uniform vec4 uBound;       // görünen gövdeyi saran küre
out vec4 o;
${ROOM}
${DUNE_LIB}
${BAKED_GLSL}

vec3 J[13]; // gövdenin boğumları, kumulun yüksekliğine oturtulmuş

vec4 acc = vec4(0.0);
void over(vec3 c, float a) { acc = vec4(c * a, a) + acc * (1.0 - a); }

// Halkalı, pütürlü sırt. uv.x baştan uzaklık, uv.y gövde çevresindeki açı: doku gövdeyle ilerler.
float bodyDist(vec3 p, out vec3 uv) {
  float d = 1e3, sum = 0.0, u = 0.0, rad = 0.0;
  vec3 foot = vec3(0.0), axis = vec3(0.0);
  for (int i = uSpan.x; i <= uSpan.y; i++) {
    vec3 a = J[i], ba = J[i + 1] - a, pa = p - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    float r = mix(uBody[i].w, uBody[i + 1].w, h);
    vec3 off = pa - ba * h, along = normalize(ba);
    float c = length(off) - r;
    d = min(d, c);
    // doku koordinatı komşu boğumlar arasında karışır: kamburda çizgiler bir noktada toplanmaz
    float weight = exp(-45.0 * min(c, 1.0));
    sum += weight;
    u += weight * ((float(i) + h) * uSpacing + dot(off, along));
    rad += weight * r;
    foot += weight * (a + ba * h);
    axis += weight * along;
  }
  if (d > 0.16 || sum <= 0.0) { uv = vec3(0.0, 0.0, 0.3); return d; }
  u /= sum; rad /= sum; foot /= sum;
  uv = vec3(u, 0.0, rad);
  if (d > rad * 0.4) return d;
  axis = normalize(axis);
  vec3 side = normalize(cross(axis, vec3(0.0, 1.0, 0.0))), top = cross(side, axis), q = p - foot;
  uv.y = atan(dot(q, side), dot(q, top));
  float plate = fract(uv.x * 4.6 + vnoise(vec2(uv.y * 1.6, uv.x * 2.0)) * 0.22);
  float lip = smoothstep(0.0, 0.80, plate) * (1.0 - smoothstep(0.80, 1.0, plate));
  float rough = fbm(vec2(uv.x * 13.0, uv.y * 4.0)) + 0.45 * fbm(vec2(uv.x * 37.0 + 7.0, uv.y * 11.0));
  return d - rad * (0.20 * lip + 0.11 * (rough - 0.68) - 0.10);
}

// Gölge için kaba biçim: yalnızca kumun üstünde kalan kısım.
float hull(vec3 q, float ground) {
  float d = 1e3;
  for (int i = uSpan.x; i <= uSpan.y; i++) {
    vec3 a = J[i], ba = J[i + 1] - a, pa = q - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    d = min(d, length(pa - ba * h) - mix(uBody[i].w, uBody[i + 1].w, h));
  }
  return max(d, ground + 0.015 - q.y);
}

void main() {
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  float aspect = uRes.x / uRes.y;
  vec3 ray = normalize(uFwd + vec3(ndc.x * uTan * aspect, 0.0, 0.0) + uUp * (ndc.y - uShift) * uTan);
  bool night = uNight > 0.5;
  vec3 lit = night ? vec3(0.27, 0.32, 0.48) : vec3(0.99, 0.70, 0.45);
  vec3 sun = night ? vec3(0.44, 0.55, 0.90) * 0.78 : vec3(1.28, 1.08, 0.82) * 1.12;
  vec3 amb = night ? vec3(0.085, 0.105, 0.19) : vec3(0.40, 0.32, 0.38);

  vec3 oc = uEye - uBound.xyz;
  float b = dot(oc, ray), disc = b * b - dot(oc, oc) + uBound.w * uBound.w;
  if (uBodyOn > 0.5) {
    for (int i = 0; i < 13; i++) J[i] = vec3(uBody[i].x, baked(uBody[i].xz).g + uBody[i].y, uBody[i].z);

    // güneş alçak: sırtın kuma düşen gölgesi
    float down = min(ray.y, -0.05);
    vec3 g = uEye + ray * ((Y0 + 0.02 - uEye.y) / down);
    g = uEye + ray * ((baked(g.xz).r - uEye.y) / down);
    float open = 1.0, st = 0.03;
    for (int i = 0; i < 11; i++) {
      float d = hull(g + SUN * st, g.y);
      open = min(open, clamp(d / (st * 0.20), 0.0, 1.0));
      st += clamp(d, 0.07, 0.40);
      if (open < 0.02 || st > 1.8) break;
    }
    over(night ? vec3(0.015, 0.018, 0.045) : vec3(0.27, 0.11, 0.08), (1.0 - open) * (night ? 0.45 : 0.56));
  }

  if (uBodyOn > 0.5 && disc > 0.0) {
    float t = -b - sqrt(disc), far_ = -b + sqrt(disc);
    float px = 2.0 * uTan / uRes.y, best = 1.0, bestT = t;
    vec3 uv;
    bool hit = false;
    for (int i = 0; i < 44; i++) {
      float d = bodyDist(uEye + ray * t, uv);
      float k = d / (t * px);
      if (k < best) { best = k; bestT = t; }
      if (d < 0.0025) { hit = true; break; }
      t += d * 0.65;
      if (t > far_) break;
    }
    float cover = hit ? 1.0 : clamp(1.0 - best, 0.0, 1.0); // yumuşak kenar
    if (!hit) t = bestT;
    if (cover > 0.0) {
      vec3 pos = uEye + ray * t, m;
      vec2 e = vec2(1.0, -1.0) * 0.003;
      vec3 n = normalize(e.xyy * bodyDist(pos + e.xyy, m) + e.yyx * bodyDist(pos + e.yyx, m)
        + e.yxy * bodyDist(pos + e.yxy, m) + e.xxx * bodyDist(pos + e.xxx, m));
      bodyDist(pos, uv);
      float u = uv.x, ang = uv.y, rad = uv.z;
      float ground = baked(pos.xz).r;
      float shade = 1.0, st = 0.02;
      for (int i = 0; i < 8; i++) {
        float d = hull(pos + n * 0.03 + SUN * st, ground - 0.2);
        shade = min(shade, clamp(d / (st * 0.2), 0.0, 1.0));
        st += clamp(d, 0.05, 0.3);
        if (shade < 0.02 || st > 1.0) break;
      }
      float plate = fract(u * 4.6 + vnoise(vec2(ang * 1.6, u * 2.0)) * 0.22);
      float groove = smoothstep(0.0, 0.22, plate) * (1.0 - smoothstep(0.90, 1.0, plate));
      float rock = fbm(vec2(u * 9.0, ang * 3.0)) * 0.75 + fbm(vec2(u * 31.0, ang * 9.0)) * 0.4;
      float tone = vnoise(pos.xz * 0.8 + 2.0) * 0.7 + vnoise(pos.xz * 4.0) * 0.3;
      // kumulların kendi kumu: üstte birikir, dipte yapışır, yanlardan akar
      vec3 sand = night ? mix(vec3(0.54, 0.47, 0.44), vec3(0.68, 0.60, 0.53), tone) : mix(vec3(0.76, 0.52, 0.31), vec3(0.88, 0.67, 0.43), tone);
      vec3 albedo = mix(vec3(0.20, 0.11, 0.07), vec3(0.57, 0.36, 0.22), smoothstep(0.22, 0.85, rock)) * (0.38 + 0.62 * groove) * (0.82 + 0.36 * plate);
      float settled = smoothstep(0.45, 1.0, n.y) * smoothstep(0.45, 0.80, fbm(vec2(u * 6.0, ang * 2.5))) * (1.3 - groove);
      float buried = 1.0 - smoothstep(0.0, rad * 0.9, pos.y - ground - 0.06 * rock);
      albedo = mix(albedo, sand, clamp(settled * 0.6 + buried, 0.0, 1.0));
      vec3 c = albedo * (amb * (0.55 + 0.45 * n.y) + sun * max(dot(n, SUN), 0.0) * shade);
      c += lit * pow(1.0 - abs(dot(n, ray)), 3.0) * 0.10;
      c = mix(c, vec3(dot(c, vec3(0.33))), 0.08);
      float grit = fbm(pos.xz * 34.0 + pos.y * 11.0) - 0.5;
      over(c, cover * smoothstep(-0.015, rad * 0.32, pos.y - ground + grit * rad * 0.45));
    }
  }

  acc.rgb *= 1.0 - dot(ndc, ndc) * 0.25 * (night ? 0.7 : 0.3); // çölle aynı köşe karartması
  o = acc;
}`;

const Worm = (() => {
  const COUNT = 13, STEP = 0.4, SURFACE = 6, BASE = -0.2, SUN = [-0.69, 0.43, -0.58];
  const LENGTH = (COUNT - 1) * STEP;
  // baştan kuyruğa: gövde yarıçapı, kum kabarığının yüksekliği ve genişliği
  const RADII = [0.12, 0.25, 0.33, 0.37, 0.38, 0.375, 0.36, 0.34, 0.31, 0.27, 0.22, 0.17, 0.10];
  const SWELL = [0.13, 0.25, 0.27, 0.25, 0.24, 0.23, 0.22, 0.20, 0.18, 0.15, 0.11, 0.07, 0.02];
  const WIDTH = [0.22, 0.32, 0.37, 0.40, 0.40, 0.40, 0.38, 0.36, 0.33, 0.29, 0.24, 0.19, 0.13];
  const EMPTY = { spine: new Float32Array(COUNT * 4), box: [9, 9, -9, -9], here: 0, show: null };
  const clamp = x => Math.min(1, Math.max(0, x));
  const ease = (x, a, b) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };

  // Plakanın çevresinde köşeleri yuvarlatılmış kapalı bir yol.
  let cached = null;
  function track(cam) {
    const margin = cam.t * cam.aspect * Math.hypot(cam.eye[1], cam.eye[2]) - 1.15;
    const rx = 1.15 + Math.max(margin, 0.3) * 0.55;
    if (cached && Math.abs(cached.rx - rx) < 0.01) return cached;
    const n = 720, pts = [], len = [0];
    const shape = v => Math.sign(v) * Math.pow(Math.abs(v), 2 / 3);
    for (let i = 0; i <= n; i++) {
      const a = i / n * Math.PI * 2;
      pts.push([rx * shape(Math.cos(a)), 0.15 + 1.5 * shape(Math.sin(a))]);
      if (i) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const length = len[n];
    // kıvrılmanın dönemi tur uzunluğuna tam bölünür, yol ek yerinde kopmaz
    cached = { rx, margin, pts, len, length, wiggle: Math.round(length * 4.2 / (Math.PI * 2)) * Math.PI * 2 / length };
    return cached;
  }

  function at(t, distance) {
    const d = ((distance % t.length) + t.length) % t.length;
    let lo = 0, hi = t.len.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t.len[mid] <= d) lo = mid; else hi = mid; }
    const a = t.pts[lo], b = t.pts[hi], step = t.len[hi] - t.len[lo] || 1, f = (d - t.len[lo]) / step;
    // ikinci dalga tur boyuna bağlı değil: her turda başka kumulların içinden geçer
    const off = 0.09 * Math.sin(d * t.wiggle) + 0.26 * Math.sin(distance * 0.23 + 1.7);
    return [a[0] + (b[0] - a[0]) * f - (b[1] - a[1]) / step * off, a[1] + (b[1] - a[1]) * f + (b[0] - a[0]) / step * off];
  }

  const create = () => ({ d: null, energy: 0, speed: 0.4, cool: 1, event: null, presence: 0, away: false, turn: 24 });

  // Nokta ekranda, plakanın ve alttaki panelin dışında mı?
  function seen(cam, x, z) {
    const [sx, sy] = project(cam, [x, BASE + 0.2, z]);
    if (Math.abs(sx) > 0.92 || sy > 0.8 || sy < -1 + 2 * cam.inset + 0.02) return false;
    const corners = [[-1.11, -1.11], [1.11, -1.11], [-1.11, 1.11], [1.11, 1.11]].map(([a, b]) => project(cam, [a, 0.05, b]));
    const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
    return sx < Math.min(...xs) || sx > Math.max(...xs) || sy < Math.min(...ys) - 0.08 || sy > Math.max(...ys);
  }

  function update(w, dt, s, cam, on) {
    const t = track(cam);
    if (w.d !== null) w.d *= t.length / w.length; // pencere boyu değişince solucan yerinde kalır
    w.length = t.length;
    // bir süre dolaşır, sonra dibe dalıp iz bırakmadan kaybolur, sonra geri döner
    w.turn -= dt;
    if (w.turn <= 0) {
      w.away = !w.away;
      w.turn = w.away ? 25 + Math.random() * 20 : 20 + Math.random() * 12;
      // yüzeydeki sırt yarıda kesilmez: varlık söndükçe kendiliğinden gömülür
      w.cool = Math.max(w.cool, 3 + Math.random() * 4);
    }
    w.presence = clamp(w.presence + (on && !w.away ? dt : -dt) / 3);
    if (w.d === null) w.d = t.len[Math.round((1 - 0.25 / (Math.PI * 2)) * 720)]; // sağ yandan başlar
    w.energy += (s.energy - w.energy) * Math.min(1, dt * 0.7);
    w.speed = 0.40 + 0.22 * w.energy;
    w.d += dt * w.speed;
    if (w.event !== null) {
      w.event += dt;
      if (w.event > SURFACE) { w.event = null; w.cool = 9 + Math.random() * 7; }
    } else {
      w.cool -= dt;
      if (w.cool <= 0) {
        // gövdenin ortası görünen bir yere geldiğinde yüzeye vurur
        const mid = at(t, w.d + w.speed * 3 - LENGTH * 0.45);
        if (seen(cam, mid[0], mid[1]) || w.cool < -5) w.event = 0;
      }
    }
  }

  // Dünya noktasını ekrana düşürür: [x, y, derinlik]
  function project(cam, p) {
    const m = cam.vp, k = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / k, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / k, k];
  }

  function frame(w, cam, time, gust) {
    if (!w || w.d === null || w.presence <= 0) return EMPTY;
    const t = track(cam), here = ease(w.presence, 0, 1);
    const scale = Math.min(1.12, Math.max(0.9, 0.85 + t.margin * 0.16));
    const ev = w.event ?? 0;
    const lift = w.event === null ? 0 : ease(ev, 0, 1.8) * (1 - ease(ev, SURFACE - 2.4, SURFACE));
    const crestAt = 0.8 + 1.9 * ev / SURFACE; // kamburlar gövde boyunca geriye yürür
    const hump = (s, c, width) => Math.exp(-(((s - c) / width) ** 2));

    const spine = new Float32Array(COUNT * 4), body = new Float32Array(COUNT * 4), points = [];
    let box = [9, 9, -9, -9], first = COUNT, last = -1;
    for (let i = 0; i < COUNT; i++) {
      const s = i * STEP, [x, z] = at(t, w.d - s), r = RADII[i] * scale, width = WIDTH[i] * scale;
      // gövde kumun altında; arada sırtın üstü hafifçe görünür, baş hep gömülü
      const up = lift * hump(s, crestAt + 0.9, 1.5) * ease(s, 0.2, 0.9);
      const rel = r * (-1.35 + 0.8 * up) + 0.025 * Math.sin(s * 5 - time * 2.4) - (1 - here) * 2.5 * r;
      const crest = rel + r;
      if (crest > -0.04) { first = Math.min(first, i); last = i; }
      body.set([x, rel, z, r], i * 4);
      spine.set([x, z, SWELL[i] * 1.05 * scale * (1 - 0.6 * clamp(up)) * here * (1 + 0.2 * gust), width * 1.12], i * 4);
      points.push({ x, z, r, rel, crest });
      const reach = width * 3.0; // bunun dışında kabarık sıfıra iner
      box = [Math.min(box[0], x - reach), Math.min(box[1], z - reach), Math.max(box[2], x + reach), Math.max(box[3], z + reach)];
    }
    const surfaced = last >= 0;
    const span = surfaced ? [Math.max(0, first - 1), Math.min(COUNT - 2, last)] : [0, 0];
    const shown = surfaced ? points.slice(span[0], span[1] + 2) : [points[0]];

    const show = { bodyOn: surfaced ? 1 : 0, body, span, spacing: STEP };

    // görünen gövdeyi saran küre ve ekranda boyanacak dikdörtgen
    const centre = [0, 1, 2].map(k => shown.reduce((sum, p) => sum + [p.x, BASE + 0.15 + p.rel, p.z][k], 0) / shown.length);
    const reach = Math.max(...shown.map(p => Math.hypot(p.x - centre[0], BASE + 0.15 + p.rel - centre[1], p.z - centre[2]) + p.r)) + 0.3;
    show.bound = [...centre, reach];
    let screen = [1, 1, -1, -1];
    const cover = (x, y, rx, ry) => { screen = [Math.min(screen[0], x - rx), Math.min(screen[1], y - ry), Math.max(screen[2], x + rx), Math.max(screen[3], y + ry)]; };
    if (surfaced) {
      for (const p of shown) {
        const drop = Math.max(0, p.crest + 0.2) / SUN[1]; // gölgenin uzandığı yer
        for (const q of [[p.x, BASE + 0.2 + p.rel, p.z], [p.x - SUN[0] * drop, BASE, p.z - SUN[2] * drop]]) {
          const [x, y, depth] = project(cam, q), rad = (p.r * 1.6 + 0.12) / (depth * cam.t);
          cover(x, y, rad / cam.aspect, rad);
        }
      }
    }
    show.box = screen;
    return { spine, box, here, show };
  }

  return { create, update, frame };
})();
