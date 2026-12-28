'use strict';

const $ = id => document.getElementById(id);
const audio = $('audio');
const engine = new Engine(audio);
// anahtar projenin eski adıyla kalır: kullanıcının kayıtlı ayarları silinmesin
const { t } = I18n;
const store = JSON.parse(localStorage.getItem('kumul') || '{}');
const save = (key, value) => { store[key] = value; localStorage.setItem('kumul', JSON.stringify(store)); };

/* ---------- Plaka yönetmeni: sesi mod sayılarına çevirir ---------- */

const MODE_HZ = 22; // sanal plakanın (1,1) ölçeği
const MODES = [];
for (let m = 1; m <= 8; m++) for (let n = m + 1; n <= 9; n++) for (const sign of [-1, 1]) {
  // Gerçek plakada artı ve eksi biçim tam aynı frekansta çınlamaz.
  MODES.push({ m, n, sign, f: MODE_HZ * (m * m + n * n) * (1 + 0.035 * sign) });
}
MODES.sort((a, b) => a.f - b.f || a.sign - b.sign);

const director = {
  from: MODES[5], to: MODES[5], morph: 1, changedAt: 0,
  heard: new Float32Array(MODES.length), // her desenin notası son saniyelerde ne kadar duyuldu
  modes: new Float32Array(16),
  label: MODES[5],

  set(slot, mode, weight) { this.modes.set([mode.m, mode.n, mode.sign, weight], slot * 4); },

  // Perde, desen tablosunda logaritmik olarak yer bulur.
  index(f) { return Math.round(Math.min(1, Math.max(0, Math.log2(f / 130) / Math.log2(1600 / 130))) * (MODES.length - 1)); },

  go(mode) {
    this.from = this.to;
    this.to = mode;
    this.morph = 0;
  },

  blend(dt, seconds) {
    this.morph = Math.min(1, this.morph + dt / seconds);
    this.modes.fill(0);
    this.set(0, this.from, 1 - this.morph);
    this.set(1, this.to, this.morph);
    this.label = this.to;
  },

  // Şarkı incelendiyse desen önceden bulunan geçiş anlarında değişir. Değiştiği karede true döner.
  cues: null, cue: -1,
  follow(dt, cues, time) {
    if (cues !== this.cues) { this.cues = cues; this.cue = -1; this.plan(cues); }
    let k = this.cue;
    while (k + 1 < cues.length && cues[k + 1].t <= time + 0.08) k++;
    while (k > 0 && cues[k].t > time + 0.08) k--;
    const changed = k !== this.cue && k >= 0;
    if (changed) { this.cue = k; this.go(cues[k].mode); }
    this.blend(dt, 0.45);
    return changed;
  },

  // Her geçiş gözle görülsün: aynı aileden (aynı ilk sayı) desen arka arkaya gelmez,
  // notaya en yakın farklı aile seçilir.
  plan(cues) {
    let m = 0;
    for (const c of cues) {
      const want = this.index(c.f), other = this.index(c.alt);
      const near = [want, other];
      for (let d = 1; d < MODES.length; d++) near.push(want + d, want - d);
      c.mode = MODES[near.find(i => MODES[i] && MODES[i].m !== m)];
      m = c.mode.m;
    }
  },

  // Şarkı henüz incelenmediyse: son birkaç saniyeye hâkim olan notaya uyar.
  stage(now, dt, sound) {
    const fade = Math.exp(-dt / 3);
    for (let i = 0; i < this.heard.length; i++) this.heard[i] *= fade;
    if (sound.pitch) {
      const i = this.index(sound.pitch);
      // komşulara da pay: sesteki titreme aynı notayı ikiye bölmesin
      for (const [j, share] of [[i - 1, 0.5], [i, 1], [i + 1, 0.5]]) if (j >= 0 && j < this.heard.length) this.heard[j] += dt * share;
      if (now - this.changedAt > 5 && this.morph >= 1) {
        const best = this.heard.indexOf(Math.max(...this.heard));
        if (this.heard[best] > 0.35 && MODES[best] !== this.to) {
          this.go(MODES[best]);
          this.changedAt = now;
        }
      }
    }
    this.blend(dt, 1.6);
  },

};

/* ---------- Sahne ---------- */

const SANDS = [
  ['Gün batımı', [0.95, 0.68, 0.40]],
  ['Beyaz tuz', [0.92, 0.92, 0.95]],
  ['Gül kumu', [0.93, 0.50, 0.48]],
  ['Ay ışığı', [0.52, 0.70, 0.98]],
];
const MOODS = { none: [0.95, 0.55, 0.42], major: [1.0, 0.56, 0.22], minor: [0.30, 0.38, 1.0] };

const view = {
  modes: director.modes, drive: 0, kick: 0, pull: 0.16, energy: 0,
  mood: [...MOODS.none], sand: SANDS[store.sand || 0][1], bolt: 0, time: 0, touch: [0, 0, 0], night: store.night ? 1 : 0,
};

let sand;
try {
  sand = new Sand($('sand'));
} catch (err) {
  $('meta').textContent = err.message === 'webgl2'
    ? t('Ekran kartı WebGL2 desteklemiyor. Güncel Edge veya Chrome ile aç.')
    : t('Görsel başlatılamadı: ') + err.message;
  console.error(err);
}
const trail = new Trail($('trail'));
// Plaka, üst şerit ile alt panelin arasında kalan yere oturur.
const room = { inset: 0, insetTop: 0 };
const topbar = document.querySelector('.topbar'), bottom = document.querySelector('.bottom');
const layout = () => {
  trail.resize();
  const head = topbar.getBoundingClientRect().bottom, foot = bottom.getBoundingClientRect().top;
  room.inset = Math.min(0.42, (innerHeight - foot) / innerHeight);
  room.insetTop = Math.min(0.34, Math.max(0.015, head / innerHeight - 0.02));
  // çekmeceler ikisinin arasında açılır; yer çok darsa paneli örter
  const tight = innerHeight - head - (innerHeight - foot) < 320;
  document.documentElement.style.setProperty('--head', `${Math.round(head + 8)}px`);
  document.documentElement.style.setProperty('--foot', `${tight ? 12 : Math.round(innerHeight - foot + 8)}px`);
};
const sizes = new ResizeObserver(layout);
for (const el of [topbar, bottom, $('trail')]) sizes.observe(el);
addEventListener('resize', layout);
layout();
if (sand) Object.assign(sand, room);

let idleUntil = performance.now() / 1000 + 9;
const settle = seconds => { idleUntil = performance.now() / 1000 + seconds; };

/* ---------- Şarkılar ---------- */

let tracks = [], current = -1, url = null, jolt = 0;
const AUDIO_EXT = /\.(mp3|wav|flac|ogg|oga|m4a|aac|opus|webm)$/i;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Kum portresi: şarkının iki baskın perdesinden çıkan Chladni deseni.
function portrait(canvas, info) {
  const g = canvas.getContext('2d'), size = canvas.width;
  g.clearRect(0, 0, size, size);
  if (!info) return;
  const pick = f => MODES[Math.round(Math.min(1, Math.max(0, Math.log2(f / 130) / Math.log2(1600 / 130))) * (MODES.length - 1))];
  const psi = (m, x, y) => (Math.cos(m.m * Math.PI * x) * Math.cos(m.n * Math.PI * y)
    + m.sign * Math.cos(m.n * Math.PI * x) * Math.cos(m.m * Math.PI * y)) / 2;
  const [a, b] = info.peaks, ma = pick(a.f), mb = pick(b.f), w = 0.35 * Math.min(1, b.a / a.a);
  g.fillStyle = `rgb(${view.sand.map(c => c * 255).join()})`;
  for (let i = 0, drawn = 0; i < 60000 && drawn < 2600; i++) {
    const x = Math.random(), y = Math.random();
    if (Math.abs(psi(ma, x, y) + w * psi(mb, x, y)) > 0.05) continue;
    g.fillRect(x * size, y * size, 1.3, 1.3);
    drawn++;
  }
}

const same = (a, b) => a.name === b.name && a.size === b.size;

async function addFiles(files) {
  const playable = [...files].filter(f => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
  if (!playable.length) { $('meta').textContent = t('Seçilenlerde çalınabilir ses dosyası yok'); return; }
  await ready;
  const added = playable.filter(f => !tracks.some(track => same(track.file, f)))
    .map(file => ({ file, name: file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), info: null, failed: false }));
  const first = added.length ? tracks.length : tracks.findIndex(track => same(track.file, playable[0]));
  tracks.push(...added);
  drawList();
  if (current < 0 || audio.paused) play(first);
  analyzeQueue();
  navigator.storage?.persist?.(); // tarayıcı yer açmak için kitaplığı silmesin
  for (const track of added) {
    if (!tracks.includes(track)) continue; // bu arada listeden çıkarılmış
    try {
      await Library.save(track);
      if (!tracks.includes(track)) await Library.remove(track.id); // kayıt sürerken çıkarılmış
    } catch (err) {
      console.warn(track.name, err);
      $('meta').textContent = t('Şarkı kaydedilemedi; yalnız bu oturumda duracak');
      break;
    }
  }
}

// Şarkıları tek tek inceler; çalan şarkı sıranın önüne geçer.
let analyzing = false;
async function analyzeQueue() {
  if (analyzing) return;
  analyzing = true;
  for (;;) {
    const waiting = t => t && !t.info && !t.failed;
    const track = waiting(tracks[current]) ? tracks[current] : tracks.find(waiting);
    if (!track) break;
    try {
      track.info = await analyzeSong(track.file);
      // henüz ilk kaydı yapılmadıysa addFiles sonucu da birlikte yazar
      if (track.id !== undefined && tracks.includes(track)) await Library.save(track).catch(err => console.warn(track.name, err));
    } catch (err) {
      console.warn(track.name, err);
      track.failed = true;
    }
    drawList();
    if (track === tracks[current]) trail.setSong(track.info);
  }
  analyzing = false;
}

function drawList() {
  $('empty').hidden = tracks.length > 0;
  $('list').replaceChildren(...tracks.map((entry, i) => {
    const li = document.createElement('li');
    const art = document.createElement('canvas');
    art.width = art.height = 108;
    portrait(art, entry.info);
    const song = document.createElement('button');
    song.className = 'song';
    const name = document.createElement('b'), sub = document.createElement('small');
    name.textContent = entry.name;
    sub.textContent = entry.info ? [clock(entry.info.duration), I18n.keyName(entry.info.key)].filter(Boolean).join(', ') : t(entry.failed ? 'açılamadı' : 'inceleniyor');
    song.append(name, sub);
    song.onclick = () => play(i);
    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '✕';
    del.setAttribute('aria-label', I18n.lang === 'en' ? `Remove ${entry.name} from the list` : `${entry.name} şarkısını listeden çıkar`);
    del.onclick = () => remove(i);
    li.append(art, song, del);
    li.className = i === current ? 'now-playing' : '';
    return li;
  }));
}

function load(i) {
  const track = tracks[i];
  if (!track) return false;
  engine.resetAnalysis();
  director.cues = null; // aynı şarkı baştan açılırsa da ilk geçiş çalışsın
  current = i;
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(track.file);
  audio.src = url;
  if (track.id !== undefined) save('last', track.id);
  $('title').textContent = track.name;
  $('start').hidden = true;
  trail.setSong(track.info);
  drawList();
  return true;
}

function play(i) {
  engine.start();
  if (!load(i)) return;
  audio.play().catch(() => {});
  jolt = 1; // yeni şarkı: plaka sarsılır, kum havalanıp yeni desene iner
  settle(5);
  analyzeQueue();
}

function clearSong() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  current = -1;
  $('title').textContent = 'Cymadune';
  $('start').hidden = false;
  trail.setSong(null);
}

function remove(i) {
  if (i === current) clearSong();
  if (tracks[i].id !== undefined) Library.remove(tracks[i].id).catch(err => console.warn(err));
  tracks.splice(i, 1);
  if (current > i) current--;
  drawList();
}

function step(dir) {
  if (!tracks.length) return;
  if ($('shuffle').classList.contains('on') && tracks.length > 1) {
    let i;
    do { i = Math.floor(Math.random() * tracks.length); } while (i === current);
    return play(i);
  }
  play((current + dir + tracks.length) % tracks.length);
}

function toggle() {
  if (current < 0) return tracks.length ? play(0) : $('filepick').click();
  engine.start();
  if (audio.paused) audio.play(); else audio.pause();
}

audio.onended = () => {
  if (current < tracks.length - 1 || $('repeat').classList.contains('on') || $('shuffle').classList.contains('on')) step(1);
};
audio.onerror = () => { if (tracks[current]) $('meta').textContent = t('Bu dosya çalınamadı'); };
audio.onplay = audio.onpause = () => {
  $('playicon').setAttribute('d', audio.paused ? 'M5 2v12l9-6z' : 'M3 2h4v12H3zM9 2h4v12H9z');
  $('play').setAttribute('aria-label', t(audio.paused ? 'Çal' : 'Duraklat'));
};

$('play').onclick = toggle;
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('demo').onclick = async e => {
  engine.start(); // ses izni tıklama anında alınmalı
  e.target.disabled = true;
  e.target.textContent = t('Hazırlanıyor');
  await addFiles([await makeDemoFile()]);
  e.target.disabled = false;
  e.target.textContent = t('Örnek şarkıyı çal');
};
$('addfirst').onclick = $('addfiles').onclick = () => $('filepick').click();
$('adddir').onclick = () => $('dirpick').click();
for (const id of ['filepick', 'dirpick']) $(id).onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('clear').onclick = () => { clearSong(); tracks = []; drawList(); Library.clear().catch(err => console.warn(err)); };
for (const id of ['shuffle', 'repeat']) $(id).onclick = e => e.currentTarget.classList.toggle('on');

addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); addFiles(e.dataTransfer.files); });

/* ---------- Kum çizgisinde gezinme ---------- */

let hover = null;
const at = e => {
  const r = $('trail').getBoundingClientRect(), pad = r.height * 14 / 90;
  return Math.min(1, Math.max(0, (e.clientX - r.left - pad) / (r.width - 2 * pad)));
};
const seek = p => { if (audio.duration) audio.currentTime = p * audio.duration; };
$('trail').onpointerdown = e => { $('trail').setPointerCapture(e.pointerId); seek(at(e)); };
$('trail').onpointermove = e => { hover = at(e); if (e.buttons & 1) seek(hover); };
$('trail').onpointerleave = () => { hover = null; };
$('trail').onkeydown = e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  e.stopPropagation();
  audio.currentTime += e.key === 'ArrowLeft' ? -5 : 5;
};

/* ---------- Çekmeceler ---------- */

const DRAWERS = { libbtn: 'library', setbtn: 'atelier' };
function openDrawer(id) {
  for (const [button, drawer] of Object.entries(DRAWERS)) {
    const open = drawer === id && $(drawer).hidden;
    $(drawer).hidden = !open;
    $(button).setAttribute('aria-expanded', open);
  }
}
for (const [button, drawer] of Object.entries(DRAWERS)) $(button).onclick = () => openDrawer(drawer);
for (const b of document.querySelectorAll('.close')) b.onclick = () => openDrawer(null);

/* ---------- Ses ve kum ekolayzır ---------- */

const setVolume = () => { engine.volume = $('volume').value / 100; engine.apply(); save('volume', +$('volume').value); };
$('volume').value = store.volume ?? 70;
$('volume').oninput = setVolume;
setVolume();
$('balance').oninput = () => { engine.balance = $('balance').value / 100; engine.apply(); };

const PRESETS = {
  'Düz': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Rock': [6, 4, -3, -5, -2, 3, 6, 7, 7, 7],
  'Pop': [-1, 3, 5, 6, 4, 0, -2, -2, -1, -1],
  'Dans': [8, 6, 2, 0, 0, -3, -4, -4, 0, 0],
  'Klasik': [0, 0, 0, 0, 0, 0, -4, -4, -4, -6],
  'Bas güçlendir': [9, 8, 5, 2, 0, 0, 0, 0, 0, 0],
};
const BANDS = ['60', '170', '310', '600', '1k', '3k', '6k', '12k', '14k', '16k'];
let band = 0;
// Her bant bir kum yığını: yükseklik kazancı gösterir.
function drawEq() {
  const g = $('eq').getContext('2d');
  g.clearRect(0, 0, 520, 240);
  g.strokeStyle = 'rgba(150,110,70,.45)';
  g.setLineDash([3, 6]);
  g.beginPath(); g.moveTo(0, 110); g.lineTo(520, 110); g.stroke();
  g.setLineDash([]);
  g.textAlign = 'center';
  g.font = '18px "Segoe UI", sans-serif';
  engine.eqGains.forEach((gain, i) => {
    const cx = i * 52 + 26, height = 105 + gain * 7.5, top = 200 - height;
    let seed = i * 97 + 1;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let n = 0; n < height * 9; n++) {
      const depth = Math.sqrt(random()), y = top + depth * height;
      const x = cx + (random() - 0.5) * 48 * Math.pow(depth, 0.85);
      const light = x < cx ? 1 : 0.68, shade = (0.75 + random() * 0.45) * light;
      g.fillStyle = `rgb(${view.sand.map(c => Math.min(255, c * 255 * shade)).join()})`;
      g.fillRect(x, y, 2.2, 2.2);
    }
    g.fillStyle = i === band && document.activeElement === $('eq') ? '#b8712f' : '#8d7c6c';
    g.fillText(BANDS[i], cx, 230);
  });
}
function setGain(i, value) {
  engine.eqGains[i] = Math.max(-12, Math.min(12, value));
  engine.apply();
  save('eq', engine.eqGains);
  drawEq();
}
function dragEq(e) {
  if (!(e.buttons & 1)) return;
  const r = $('eq').getBoundingClientRect();
  band = Math.max(0, Math.min(9, Math.floor((e.clientX - r.left) / r.width * 10)));
  const y = (e.clientY - r.top) / r.height * 240;
  setGain(band, (200 - y - 105) / 7.5);
}
$('eq').onpointerdown = e => { $('eq').setPointerCapture(e.pointerId); dragEq(e); };
$('eq').onpointermove = dragEq;
$('eq').onfocus = $('eq').onblur = drawEq;
$('eq').onkeydown = e => {
  const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key], lift = { ArrowUp: 1, ArrowDown: -1 }[e.key];
  if (!move && !lift) return;
  e.preventDefault();
  e.stopPropagation();
  if (move) { band = (band + move + 10) % 10; drawEq(); } else setGain(band, engine.eqGains[band] + lift);
};
for (const name of Object.keys(PRESETS)) $('preset').add(new Option(t(name), name));
$('preset').onchange = e => { PRESETS[e.target.value].forEach((v, i) => { engine.eqGains[i] = v; }); setGain(0, engine.eqGains[0]); };
if (store.eq) store.eq.slice(0, 10).forEach((v, i) => { engine.eqGains[i] = v; });
drawEq();

/* ---------- Ortam: gündüz ya da gece ---------- */

function setNight(night) {
  view.night = night ? 1 : 0;
  document.body.dataset.room = night ? 'night' : 'day';
  $('nightbtn').classList.toggle('on', night);
  $('nightbtn').setAttribute('aria-pressed', night);
  save('night', night);
  trail.setLook(view.sand, night);
  drawEq();
}
$('nightbtn').onclick = () => setNight(!view.night);
setNight(!!store.night);
layout();

function setWorm(on) {
  if (sand) sand.wormOn = on;
  $('wormbtn').classList.toggle('on', on);
  $('wormbtn').setAttribute('aria-pressed', on);
  save('worm', on);
}
$('wormbtn').onclick = () => setWorm(!$('wormbtn').classList.contains('on'));
setWorm(store.worm ?? true);

/* ---------- Kum ayarları ---------- */

SANDS.forEach(([name, rgb], i) => {
  const b = document.createElement('button');
  b.title = t(name);
  b.setAttribute('aria-label', t(name));
  b.style.background = `rgb(${rgb.map(c => c * 255).join()})`;
  b.classList.toggle('on', i === (store.sand || 0));
  b.onclick = () => {
    view.sand = rgb;
    save('sand', i);
    [...$('swatches').children].forEach(x => x.classList.toggle('on', x === b));
    drawEq();
    drawList();
    trail.setLook(rgb, view.night);
  };
  $('swatches').append(b);
});
const setTilt = () => { if (sand) sand.tilt = $('tilt').value / 100; };
$('tilt').oninput = setTilt;
setTilt();
$('grains').value = store.grains || '512';
$('grains').onchange = e => { sand?.setCount(+e.target.value); save('grains', e.target.value); settle(6); };
if (sand && store.grains && store.grains !== '512') sand.setCount(+store.grains);
const scatter = () => { if (sand) sand.scatterNext = true; settle(6); };
$('scatter').onclick = scatter;

/* ---------- Fare, klavye, tam ekran ---------- */

const canvas = $('sand');
function touch(e) {
  if (!sand?.cam) return;
  const hit = sand.pick(e.clientX / canvas.clientWidth, e.clientY / canvas.clientHeight);
  view.touch = hit && e.buttons & 1 ? [hit[0], hit[1], 1] : [0, 0, 0];
}
canvas.onpointerdown = e => { openDrawer(null); canvas.setPointerCapture(e.pointerId); touch(e); };
canvas.onpointermove = touch;
canvas.onpointerup = canvas.onpointercancel = () => { view.touch = [0, 0, 0]; };

const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
$('full').onclick = fullscreen;

let idleTimer;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!audio.paused && $('library').hidden && $('atelier').hidden) document.body.classList.add('idle');
  }, 3500);
}
addEventListener('pointermove', wake);
addEventListener('keydown', wake);

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') return openDrawer(null);
  if (/INPUT|SELECT/.test(e.target.tagName) || (e.code === 'Space' && e.target.tagName === 'BUTTON')) return;
  const louder = d => { $('volume').value = +$('volume').value + d; setVolume(); };
  const actions = {
    KeyZ: () => step(-1), KeyB: () => step(1), KeyF: fullscreen, KeyS: scatter, Space: toggle,
    ArrowLeft: () => { audio.currentTime -= 5; }, ArrowRight: () => { audio.currentTime += 5; },
    ArrowUp: () => louder(5), ArrowDown: () => louder(-5),
  };
  if (actions[e.code]) { e.preventDefault(); actions[e.code](); }
});

/* ---------- Ana döngü ---------- */

let last = performance.now(), slowAt = 0, energy = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  // 144-200 Hz ekranda her yenilemede çizmek ekran kartını boğup takılma yapıyor: saniyede en çok ~70 kare
  if (ms - last < 12.5) return;
  const now = ms / 1000, dt = Math.min(1 / 30, Math.max(0.001, (ms - last) / 1000));
  last = ms;
  const playing = !audio.paused && !audio.ended;
  const sound = engine.analyse(now, dt);
  energy += ((playing ? sound.level : 0) - energy) * Math.min(1, dt * 6);

  const cues = tracks[current]?.info?.cues;
  let turned = false;
  if (cues && !audio.paused) turned = director.follow(dt, cues, audio.currentTime);
  else director.stage(now, dt, playing ? sound : {});
  // Müzik yokken kum durur; açılışta ve saçınca şekil kendiliğinden oluşur.
  view.drive = playing ? (sound.level ? 0.3 + 0.95 * Math.min(1, energy) : 0) : now < idleUntil ? 0.9 : 0;

  view.kick = jolt || Math.max(turned ? 0.7 : 0, playing && sound.beat ? sound.beat * 0.75 : 0); // geçişte kum sıçrayıp yeni desene iner
  jolt = 0;
  view.energy = energy;
  view.time = now;
  const mood = MOODS[playing && engine.key ? (engine.key.minor ? 'minor' : 'major') : 'none'];
  view.mood = view.mood.map((c, i) => c + (mood[i] - c) * Math.min(1, dt * 1.2));

  if (sand) {
    // başlangıç düğmeleri kaybolunca plaka sıçramadan büyür
    sand.inset += (room.inset - sand.inset) * Math.min(1, dt * 6);
    sand.insetTop += (room.insetTop - sand.insetTop) * Math.min(1, dt * 6);
    sand.step(dt, view);
    sand.render(view);
  }

  if (now - slowAt > 1 / 30) {
    slowAt = now;
    const length = audio.duration || 0, progress = length ? audio.currentTime / length : 0;
    trail.draw(progress, hover, hover === null ? '' : clock(hover * length));
    $('trail').setAttribute('aria-valuenow', Math.round(progress * 100));
    $('elapsed').textContent = clock(audio.currentTime || 0);
    $('length').textContent = clock(length);
    const key = I18n.keyName(tracks[current]?.info?.key);
    const bpm = engine.bpm && (I18n.lang === 'en' ? `${engine.bpm} bpm` : `dakikada ${engine.bpm} vuruş`);
    if (current >= 0 && !audio.error) {
      $('meta').textContent = [key, bpm, `${I18n.lang === 'en' ? 'pattern' : 'desen'} ${director.label.m} × ${director.label.n}`].filter(Boolean).join(', ');
    } else if (current < 0) {
      $('meta').textContent = t('Bir şarkı ekle, kum onun şeklini alsın');
    }
  }
}
requestAnimationFrame(frame);

/* ---------- Dil ---------- */

// Düğme geçilecek dili gösterir. Sabit yazıları I18n çevirir; sonradan üretilenler burada yenilenir.
function showLanguage() {
  const en = I18n.lang === 'en';
  $('lang').textContent = en ? 'TR' : 'EN';
  $('lang').title = en ? 'Türkçe' : 'English';
  [...$('preset').options].forEach(o => { o.textContent = t(o.value); });
  [...$('swatches').children].forEach((b, i) => { b.title = t(SANDS[i][0]); b.setAttribute('aria-label', t(SANDS[i][0])); });
  $('play').setAttribute('aria-label', t(audio.paused ? 'Çal' : 'Duraklat'));
  $('demo').textContent = t($('demo').disabled ? 'Hazırlanıyor' : 'Örnek şarkıyı çal'); // basılınca metni yenilendiği için
  drawList();
}
$('lang').onclick = () => { I18n.set(I18n.lang === 'en' ? 'tr' : 'en'); showLanguage(); };
showLanguage();

/* ---------- Kayıtlı kitaplık ---------- */

// Önceki oturumlarda eklenen şarkılar; son çalınan seçili ve duraklatılmış gelir.
const ready = Library.all().then(saved => {
  tracks = saved.map(s => ({ ...s, failed: false }));
  const last = tracks.findIndex(track => track.id === store.last);
  if (tracks.length) load(Math.max(0, last));
  drawList();
  analyzeQueue();
}).catch(err => console.warn('kitaplık açılamadı', err));

// Pencere kapanınca arkadaki küçük sunucu da kapanır.
new EventSource('alive');
