// Şarkının tamamını çalmadan önce inceler; örnek şarkıyı da burada üretir.
'use strict';

const BUCKETS = 600;

// Yerinde radix-2 FFT (uzunluk 2'nin kuvveti olmalı).
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}

// Desenin değişeceği anlar: akor ve bölüm geçişleri önceden bulunur, en yakın vuruşa oturtulur.
// Dönen her ipucu {t, f, alt}: saniye, o bölümün hâkim notası ve ondan farklı ikinci nota.
async function findCues(left, right, rate) {
  const N = 4096, HOP = 1102, step = HOP / rate, hz = rate / N;
  const count = Math.max(1, Math.floor(left.length / HOP));
  const window_ = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2);
  const chroma = [], loud = new Float32Array(count), bright = new Float32Array(count), onset = new Float32Array(count), melody = [];
  let before = -12;
  for (let f = 0; f < count; f++) {
    // vuruş: kısa dilimde sesin ani yükselişi
    let sq = 0;
    for (let i = f * HOP; i < (f + 1) * HOP && i < left.length; i++) sq += ((left[i] + right[i]) / 2) ** 2;
    const level = Math.log(Math.sqrt(sq / HOP) + 1e-4);
    onset[f] = Math.max(0, level - before);
    before = level;

    const start = f * HOP - N / 2;
    for (let i = 0; i < N; i++) {
      const j = start + i;
      re[i] = j >= 0 && j < left.length ? (left[j] + right[j]) / 2 * window_[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    const notes = new Float32Array(12);
    let total = 0, high = 0;
    for (let k = 1; k < N / 2; k++) {
      const m = mag[k] = Math.hypot(re[k], im[k]), freq = k * hz;
      total += m;
      if (freq > 2000) high += m;
      else if (freq >= 65) notes[((Math.round(12 * Math.log2(freq / 440)) + 9) % 12 + 12) % 12] += m;
    }
    const norm = Math.hypot(...notes) || 1;
    chroma.push(notes.map(x => x / norm));
    loud[f] = Math.log(total + 1);
    bright[f] = high / (total + 1e-6);
    let best = 0;
    for (let k = Math.ceil(130 / hz); k < 1600 / hz; k++) {
      if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > (mag[best] || 0)) best = k;
    }
    melody.push(best ? { f: best * hz, a: mag[best] } : null);
    if (f % 200 === 199) await new Promise(done => setTimeout(done)); // arayüz donmasın
  }

  // yenilik: her anın önceki ve sonraki 1,5 saniyesi ne kadar farklı
  const W = Math.round(1.5 / step), novelty = new Float32Array(count);
  const mean = (from, to) => {
    const notes = new Float32Array(12);
    let l = 0, b = 0;
    for (let f = from; f < to; f++) { for (let k = 0; k < 12; k++) notes[k] += chroma[f][k]; l += loud[f]; b += bright[f]; }
    return { notes, l: l / (to - from), b: b / (to - from) };
  };
  for (let f = W; f < count - W; f++) {
    const p = mean(f - W, f), q = mean(f, f + W);
    let dot = 0;
    for (let k = 0; k < 12; k++) dot += p.notes[k] * q.notes[k];
    const same = dot / ((Math.hypot(...p.notes) * Math.hypot(...q.notes)) || 1);
    novelty[f] = (1 - same) + 0.2 * Math.abs(q.l - p.l) + 0.6 * Math.abs(q.b - p.b);
  }

  // en belirgin geçişlerden başlayarak, aralarında en az 3,5 saniye kalacak biçimde seç
  const gap = Math.round(3.5 / step), sorted = [...novelty].sort((x, y) => x - y);
  const floor = Math.max(0.04, sorted[Math.floor(sorted.length * 0.6)]);
  const picked = [0];
  const free = f => picked.every(p => Math.abs(p - f) >= gap);
  const order = [...novelty.keys()]
    .filter(f => novelty[f] > floor && novelty[f] >= novelty[f - 1] && novelty[f] >= novelty[f + 1])
    .sort((x, y) => novelty[y] - novelty[x]);
  for (const f of order) if (free(f)) picked.push(f);
  // uzun durgun bölümlerde en güçlü vuruşta değiş
  for (;;) {
    picked.sort((x, y) => x - y);
    const i = picked.findIndex((p, j) => (picked[j + 1] ?? count) - p > 9 / step);
    if (i < 0) break;
    let best = picked[i] + gap;
    for (let f = best; f < Math.min(picked[i] + 9 / step, (picked[i + 1] ?? count) - gap); f++) if (onset[f] > onset[best]) best = f;
    if (best >= count - 1) break;
    picked.push(best);
  }

  // vuruşa oturt: yakındaki en güçlü ani yükseliş
  const near = Math.round(0.35 / step);
  const times = picked.map(p => {
    if (!p) return 0;
    let best = p;
    for (let f = Math.max(1, p - near); f <= Math.min(count - 1, p + near); f++) if (onset[f] > onset[best] + 0.02) best = f;
    return best;
  });

  // her bölümün hâkim notası
  return times.map((from, i) => {
    const to = times[i + 1] ?? count, bins = new Map();
    for (let f = from; f < to; f++) {
      const m = melody[f];
      if (!m) continue;
      const semi = Math.round(12 * Math.log2(m.f / 440));
      bins.set(semi, (bins.get(semi) || 0) + m.a);
    }
    const notes = [...bins].sort((x, y) => y[1] - x[1]).map(([semi]) => semi);
    const hzOf = semi => 440 * 2 ** (semi / 12);
    const first = notes[0] ?? 0, second = notes.find(n => Math.abs(n - first) > 2) ?? first + 7;
    return { t: from * step, f: hzOf(first), alt: hzOf(second) };
  });
}

async function analyzeSong(file) {
  const rate = 22050;
  const audio = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await file.arrayBuffer());
  const left = audio.getChannelData(0);
  const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;
  const length = left.length;

  const energy = new Float32Array(BUCKETS), bright = new Float32Array(BUCKETS);
  for (let b = 0; b < BUCKETS; b++) {
    const from = Math.floor(b * length / BUCKETS), to = Math.max(from + 2, Math.floor((b + 1) * length / BUCKETS));
    let sq = 0, crossings = 0, count = 0, prev = 0;
    for (let i = from; i < to && i < length; i += 2) {
      const x = (left[i] + right[i]) / 2;
      sq += x * x;
      if (x >= 0 !== prev >= 0) crossings++;
      prev = x;
      count++;
    }
    energy[b] = Math.sqrt(sq / (count || 1));
    bright[b] = crossings / (count || 1);
  }
  const top = [...energy].sort((a, b) => a - b)[Math.floor(BUCKETS * 0.97)] || 1;
  for (let b = 0; b < BUCKETS; b++) {
    energy[b] = Math.min(1, energy[b] / top);
    bright[b] = Math.min(1, bright[b] * 6);
  }

  // Şarkının baskın perdeleri ve tonu: eşit aralıklı 90 pencere.
  const N = 4096, hz = rate / N, total = new Float32Array(N / 2), chroma = new Array(12).fill(0);
  for (let f = 0; f < 90; f++) {
    const start = Math.floor(f * Math.max(0, length - N) / 90);
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0; i < N; i++) re[i] = (left[start + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const mag = Math.hypot(re[k], im[k]), freq = k * hz;
      total[k] += mag;
      if (freq >= 65 && freq <= 2000) chroma[((Math.round(12 * Math.log2(freq / 440)) + 9) % 12 + 12) % 12] += mag;
    }
    if (f % 15 === 14) await new Promise(done => setTimeout(done)); // arayüz donmasın
  }
  const found = [];
  for (let k = Math.ceil(130 / hz); k < 1600 / hz; k++) {
    if (total[k] > total[k - 1] && total[k] >= total[k + 1]) found.push({ f: k * hz, a: total[k] });
  }
  found.sort((a, b) => b.a - a.a);
  const first = found[0] || { f: 330, a: 1 };
  const second = found.find(p => Math.abs(Math.log2(p.f / first.f)) > 0.12) || { f: first.f * 1.5, a: first.a * 0.5 };

  const cues = await findCues(left, right, rate);
  return { duration: audio.duration, energy, bright, peaks: [first, second], key: estimateKey(chroma), cues };
}

// Yirmi ölçülük örnek parça: giriş, kıta, nakarat, ara, nakarat.
async function makeDemoFile() {
  const rate = 22050, beat = 0.6, bar = beat * 4, bars = 20;
  const ctx = new OfflineAudioContext(1, Math.ceil(rate * bar * bars), rate);
  const note = (f, t, dur, type, vol) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  const kick = (t, vol) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.25);
  };
  const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94]];
  const verse = [440, 523.25, 659.25, 587.33, 523.25, 493.88, 392, 329.63];
  const chorus = [880, 783.99, 659.25, 1046.5, 987.77, 880, 698.46, 659.25];
  for (let b = 0; b < bars; b++) {
    const t = b * bar;
    const part = b < 4 ? 'intro' : b < 10 ? 'verse' : b < 16 ? 'chorus' : b < 18 ? 'break' : 'chorus';
    const swell = part === 'intro' ? 0.4 + b * 0.15 : 1;
    for (const f of chords[b % 4]) note(f, t, bar, 'sine', (part === 'chorus' ? 0.11 : 0.06) * swell);
    for (let i = 0; i < 4; i++) {
      const at = t + i * beat;
      if (part === 'verse') kick(at, 0.34);
      if (part === 'chorus') { kick(at, 0.6); note(chorus[(b * 4 + i) % 8], at, beat, 'triangle', 0.22); note(chords[b % 4][0] / 2, at + beat / 2, beat / 2, 'sawtooth', 0.07); }
      if (i % 2 === 0 && part === 'verse') note(verse[(b * 2 + i / 2) % 8], at, beat * 2, 'triangle', 0.2);
      if (i % 2 === 0 && part === 'intro') note(verse[(b * 2 + i / 2) % 8], at, beat * 2, 'sine', 0.1 * swell);
    }
  }
  const data = (await ctx.startRendering()).getChannelData(0);
  const bytes = new DataView(new ArrayBuffer(44 + data.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); bytes.setUint32(4, 36 + data.length * 2, true); text(8, 'WAVEfmt ');
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true);
  bytes.setUint32(24, rate, true); bytes.setUint32(28, rate * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true);
  text(36, 'data'); bytes.setUint32(40, data.length * 2, true);
  data.forEach((x, i) => bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new File([bytes], `${I18n.t('Örnek - Gece Yürüyüşü')}.wav`, { type: 'audio/wav' });
}
