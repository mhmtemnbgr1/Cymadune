// Ses zinciri, anlık analiz ve demo parçası.
'use strict';

const EQ_FREQS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
// Krumhansl–Kessler ton profilleri
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(a, b) {
  const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / (Math.sqrt(da * db) || 1);
}

function estimateKey(chroma) {
  let best = { score: -2 };
  for (let k = 0; k < 12; k++) {
    const rot = chroma.map((_, i) => chroma[(i + k) % 12]);
    for (const [profile, minor] of [[MAJOR, false], [MINOR, true]]) {
      const score = correlation(rot, profile);
      if (score > best.score) best = { score, minor, tonic: k, name: NOTE_NAMES[k] + (minor ? ' minör' : ' majör') };
    }
  }
  return best.score > 0.45 ? best : null;
}

class Engine {
  constructor(media) {
    this.media = media;
    this.ctx = null;
    this.eqGains = new Array(EQ_FREQS.length).fill(0);
    this.preamp = 0;
    this.eqOn = true;
    this.volume = 0.7;
    this.balance = 0;
    this.resetAnalysis();
  }

  resetAnalysis() {
    this.level = 0;
    this.peakLevel = 0.08;
    this.lowPrev = 0;
    this.lowMean = 0;
    this.lastBeat = 0;
    this.beats = [];
    this.chroma = new Array(12).fill(0);
    this.keyAt = 0;
    this.key = null;
    this.bpm = 0;
  }

  // Tarayıcı ses bağlamını ancak bir tıklamadan sonra açar.
  start() {
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext();
      this.input = ctx.createGain();
      this.filters = EQ_FREQS.map((f, i) => {
        const b = ctx.createBiquadFilter();
        b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        b.frequency.value = f;
        b.Q.value = 1.1;
        return b;
      });
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.55;
      this.panner = ctx.createStereoPanner();
      this.out = ctx.createGain();
      ctx.createMediaElementSource(this.media).connect(this.input);
      let node = this.input;
      for (const f of this.filters) node = node.connect(f);
      node.connect(this.analyser).connect(this.panner).connect(this.out).connect(ctx.destination);
      // Vuruşlar için ayrı, kısa pencereli bas kolu.
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 130;
      this.bass = ctx.createAnalyser();
      this.bass.fftSize = 2048;
      node.connect(lowpass).connect(this.bass);
      this.bassWave = new Float32Array(this.bass.fftSize);
      this.db = new Float32Array(this.analyser.frequencyBinCount);
      this.wave = new Float32Array(this.analyser.fftSize);
      this.apply();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  apply() {
    if (!this.ctx) return;
    this.filters.forEach((f, i) => { f.gain.value = this.eqOn ? this.eqGains[i] : 0; });
    this.input.gain.value = this.eqOn ? 10 ** (this.preamp / 20) : 1;
    this.out.gain.value = this.volume ** 2;
    this.panner.pan.value = this.balance;
  }

  analyse(now, dt) {
    const r = { level: 0, beat: 0, pitch: 0, peaks: [] };
    if (!this.ctx) return r;
    this.analyser.getFloatFrequencyData(this.db);
    this.analyser.getFloatTimeDomainData(this.wave);
    let sq = 0;
    for (let i = 0; i < this.wave.length; i += 4) sq += this.wave[i] ** 2;
    const rms = Math.sqrt(sq / (this.wave.length / 4));
    // Kısık kayıtlarda da kum hareket etsin diye seviye son tepeye oranlanır.
    this.peakLevel = Math.max(rms, this.peakLevel * Math.exp(-dt / 12), 0.04);
    this.level = rms / this.peakLevel;
    r.level = rms < 0.002 ? 0 : this.level;

    const hz = this.ctx.sampleRate / this.analyser.fftSize;
    const amp = i => 10 ** (Math.max(this.db[i], -110) / 20);

    this.bass.getFloatTimeDomainData(this.bassWave);
    let lowSq = 0;
    for (const x of this.bassWave) lowSq += x * x;
    const low = Math.sqrt(lowSq / this.bassWave.length);
    const rising = low > this.lowPrev;
    this.lowPrev = low;
    if (rising && low > this.lowMean * 1.45 + 0.03 && now - this.lastBeat > 0.27) {
      r.beat = Math.min(1, (low - this.lowMean) / (low + 0.001) * 1.4);
      const gap = now - this.lastBeat;
      if (gap < 1.2) {
        this.beats.push(gap);
        if (this.beats.length > 16) this.beats.shift();
        const sorted = [...this.beats].sort((a, b) => a - b);
        let bpm = 60 / sorted[sorted.length >> 1];
        while (bpm < 80) bpm *= 2;
        while (bpm > 180) bpm /= 2;
        this.bpm = this.beats.length >= 6 ? Math.round(bpm) : 0;
      }
      this.lastBeat = now;
    }
    this.lowMean += (low - this.lowMean) * Math.min(1, dt * 3);

    // Tepe frekanslar ve ton için nota dağılımı
    const found = [];
    for (let i = Math.ceil(55 / hz); i < 4000 / hz; i++) {
      const d = this.db[i];
      if (d < -78 || d <= this.db[i - 1] || d < this.db[i + 1]) continue;
      const l = this.db[i - 1], h = this.db[i + 1];
      const shift = 0.5 * (l - h) / (l - 2 * d + h || 1);
      const f = (i + shift) * hz, a = amp(i);
      found.push({ f, a });
      if (f < 2000) {
        const pc = ((Math.round(12 * Math.log2(f / 440)) + 9) % 12 + 12) % 12;
        this.chroma[pc] += a * dt;
      }
    }
    found.sort((a, b) => b.a - a.a);
    // Melodiyi takip et: bas vuruşları deseni sürekli en alta çekmesin.
    const melody = found.find(p => p.f >= 130 && p.f <= 2000);
    r.pitch = r.level > 0.08 && melody ? melody.f : 0;

    for (let i = 0; i < 12; i++) this.chroma[i] *= Math.exp(-dt / 14);
    if (now - this.keyAt > 1.5 && this.chroma.some(x => x > 0.01)) {
      this.keyAt = now;
      this.key = estimateKey(this.chroma);
    }
    return r;
  }

}
