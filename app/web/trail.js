// Zaman çizgisi: panele dökülmüş kum. Yığının kalınlığı şarkının gürlüğü, pirinç bilye çalınan yer.
'use strict';

class Trail {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.song = null;
    this.color = [0.95, 0.68, 0.40];
    this.night = false;
    this.rest = document.createElement('canvas');
    this.played = document.createElement('canvas');
    this.resize();
  }

  resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(this.canvas.clientWidth * ratio)), h = Math.max(2, Math.round(this.canvas.clientHeight * ratio));
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.build();
  }

  setSong(info) { this.song = info; this.build(); }
  setLook(color, night) { this.color = color; this.night = night; this.build(); }

  // t: 0..1 şarkı konumu; dönen değer 0..1 gürlük (kendi en sessiz ve en gür yerine göre)
  profile() {
    const song = this.song;
    if (!song) return () => 0.12;
    const smoothed = Array.from(song.energy, (_, i) => {
      let sum = 0, total = 0;
      for (let k = Math.max(0, i - 12); k <= Math.min(BUCKETS - 1, i + 12); k++) {
        const weight = Math.exp(-((k - i) ** 2) / 50);
        sum += song.energy[k] * weight;
        total += weight;
      }
      return sum / total;
    });
    const low = Math.min(...smoothed) * 0.85, high = Math.max(...smoothed);
    return t => {
      const p = Math.min(1, Math.max(0, t)) * (BUCKETS - 1), i = Math.floor(p), j = Math.min(BUCKETS - 1, i + 1);
      return Math.pow((smoothed[i] + (smoothed[j] - smoothed[i]) * (p - i) - low) / (high - low || 1), 1.3);
    };
  }

  build() {
    const W = this.canvas.width, H = this.canvas.height, unit = H / 90;
    const level = this.profile(), mid = H / 2, pad = 14 * unit;
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const count = Math.round(W * 16);
    const grains = [];
    for (let i = 0; i < count; i++) {
      const x = pad + random() * (W - 2 * pad);
      const half = (3.5 + level((x - pad) / (W - 2 * pad)) * 29) * unit;
      // üçgen dağılım: ortada kalın, kenarlarda seyrek; birkaç tane uzağa saçılır
      let off = (random() + random() - 1) * half;
      if (random() < 0.012) off *= 2.2;
      const depth = 1 - Math.min(1, Math.abs(off) / half);
      const tone = 0.70 + random() * 0.42 + depth * 0.16 - (off / half) * 0.17;
      grains.push([x, mid + off, (0.9 + random() * 1.3) * unit, tone]);
    }
    const paint = (canvas, rgb) => {
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d');
      g.fillStyle = this.night ? 'rgba(0,0,0,.45)' : 'rgba(70,45,22,.30)';
      for (const [x, y, r] of grains) g.fillRect(x + 1.6 * unit, y + 2.2 * unit, r * 1.25, r * 1.25);
      for (const [x, y, r, tone] of grains) {
        g.fillStyle = `rgb(${rgb.map(c => Math.min(255, Math.round(c * 255 * tone))).join()})`;
        g.fillRect(x, y, r, r);
      }
    };
    // bekleyen kum mat, çalınan kum seçilen renkte
    paint(this.rest, this.night ? [0.40, 0.36, 0.32] : [0.64, 0.57, 0.47]);
    paint(this.played, this.night ? this.color : this.color.map((c, i) => c * [0.86, 0.76, 0.68][i]));
    this.pad = pad;
  }

  // progress: 0..1; hover: 0..1 ya da null
  draw(progress, hover, label) {
    const g = this.ctx, W = this.canvas.width, H = this.canvas.height, unit = H / 90;
    const x = this.pad + progress * (W - 2 * this.pad), mid = H / 2;
    g.clearRect(0, 0, W, H);
    g.drawImage(this.rest, 0, 0);
    if (progress > 0) g.drawImage(this.played, 0, 0, x, H, 0, 0, x, H);

    const r = 11 * unit;
    const shadow = g.createRadialGradient(x + 5 * unit, mid + 7 * unit, 0, x + 5 * unit, mid + 7 * unit, r * 1.5);
    shadow.addColorStop(0, 'rgba(0,0,0,.5)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = shadow;
    g.fillRect(x - r * 2, mid - r * 2, r * 4, r * 4);
    const brass = g.createRadialGradient(x - r * 0.35, mid - r * 0.4, 0, x, mid, r);
    brass.addColorStop(0, '#fff6d8');
    brass.addColorStop(0.28, '#e3bd6a');
    brass.addColorStop(0.72, '#8d6426');
    brass.addColorStop(1, '#4b3312');
    g.fillStyle = brass;
    g.beginPath();
    g.arc(x, mid, r, 0, 7);
    g.fill();

    if (hover !== null) {
      const hx = this.pad + hover * (W - 2 * this.pad);
      g.fillStyle = this.night ? 'rgba(255,240,220,.6)' : 'rgba(50,32,18,.55)';
      g.fillRect(hx, 8 * unit, Math.max(1, unit), H - 16 * unit);
      g.font = `${13 * unit}px "Segoe UI", sans-serif`;
      const flip = hx > W - 60 * unit;
      g.textAlign = flip ? 'right' : 'left';
      g.fillText(label, hx + (flip ? -6 : 6) * unit, 16 * unit);
    }
  }
}
