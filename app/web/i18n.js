// Dil: arayüz Türkçe yazılır; İngilizce karşılıklar bu sözlükten gelir.
'use strict';

const I18n = (() => {
  const EN = {
    'Titreşen kum plakası': 'Vibrating sand plate',
    'Bir şarkı ekle, kum onun şeklini alsın': 'Add a song and watch the sand take its shape',
    'Şarkılar': 'Songs', 'Gece': 'Night', 'Atölye': 'Workshop', 'Tam ekran': 'Full screen', 'Tam ekran (F)': 'Full screen (F)',
    'Örnek şarkıyı çal': 'Play the demo song', 'Kendi şarkını ekle': 'Add your own song', 'Hazırlanıyor': 'Preparing',
    'Önceki (Z)': 'Previous (Z)', 'Önceki': 'Previous', 'Sonraki (B)': 'Next (B)', 'Sonraki': 'Next',
    'Çal veya duraklat (boşluk)': 'Play or pause (space)', 'Çal': 'Play', 'Duraklat': 'Pause',
    'Şarkıda konum': 'Position in song', 'Ses düzeyi': 'Volume', 'Ses': 'Volume', 'Kapat': 'Close',
    'Her şarkı eklendiğinde kendi kum portresi çizilir. Dosyaları pencereye de sürükleyebilirsin.':
      'Every song gets its own sand portrait. You can also drag files onto the window.',
    'Şarkı ekle': 'Add songs', 'Klasör ekle': 'Add folder', 'Listeyi boşalt': 'Clear list', 'Karışık': 'Shuffle', 'Tekrar': 'Repeat',
    'Kum ekolayzır': 'Sand equalizer', 'Yığınları yukarı aşağı sürükle.': 'Drag the piles up and down.',
    'On bantlı ekolayzır. Sol sağ ok bant seçer, yukarı aşağı ok düzeyi değiştirir.':
      'Ten-band equalizer. Left and right arrows pick a band, up and down change its level.',
    'Hazır ayar': 'Preset', 'Düz': 'Flat', 'Dans': 'Dance', 'Klasik': 'Classical', 'Bas güçlendir': 'Bass boost',
    'Çöl': 'Desert', 'Kum solucanı': 'Sandworm', 'Kum': 'Sand', 'Kum rengi': 'Sand colour', 'Tane sayısı': 'Grain count',
    '150 bin tane': '150k grains', '260 bin tane': '260k grains', '520 bin tane': '520k grains',
    'Kumu saç': 'Scatter sand', 'Bakış açısı': 'View angle', 'Denge': 'Balance',
    'Gün batımı': 'Sunset', 'Beyaz tuz': 'White salt', 'Gül kumu': 'Rose sand', 'Ay ışığı': 'Moonlight',
    'açılamadı': 'could not open', 'inceleniyor': 'analysing',
    'Seçilenlerde çalınabilir ses dosyası yok': 'No playable audio file in the selection',
    'Bu dosya çalınamadı': 'This file could not be played',
    'Şarkı kaydedilemedi; yalnız bu oturumda duracak': 'The song could not be saved; it stays for this session only',
    'Ekran kartı WebGL2 desteklemiyor. Güncel Edge veya Chrome ile aç.': 'Your graphics card does not support WebGL2. Open with a recent Edge or Chrome.',
    'Görsel başlatılamadı: ': 'Could not start the visuals: ',
    'Örnek - Gece Yürüyüşü': 'Demo - Night Walk',
  };
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const ATTRIBUTES = ['title', 'aria-label'];

  const saved = localStorage.getItem('cymadune-lang');
  let lang = saved || (navigator.language.startsWith('tr') ? 'tr' : 'en');
  const t = text => lang === 'en' ? EN[text] ?? text : text;

  // Sayfadaki sabit yazılar: ilk Türkçe hâlleri saklanır, dil her değiştiğinde onlardan çevrilir.
  const fixed = [];
  const collect = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      const text = node.nodeValue.trim();
      if (text in EN) fixed.push({ node, text, raw: node.nodeValue });
    }
    for (const el of document.querySelectorAll('*')) {
      for (const name of ATTRIBUTES) if (el.getAttribute(name) in EN) fixed.push({ el, name, text: el.getAttribute(name) });
    }
  };
  const apply = () => {
    document.documentElement.lang = lang;
    for (const f of fixed) {
      if (f.node) f.node.nodeValue = f.raw.replace(f.text, t(f.text));
      else f.el.setAttribute(f.name, t(f.text));
    }
  };
  collect();
  apply();

  return {
    t,
    get lang() { return lang; },
    set(next) { lang = next; localStorage.setItem('cymadune-lang', next); apply(); },
    keyName: key => !key ? '' : lang === 'en' && key.tonic !== undefined ? `${NOTES[key.tonic]} ${key.minor ? 'minor' : 'major'}` : key.name,
  };
})();
