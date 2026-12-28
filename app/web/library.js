// Şarkı kitaplığı: dosyalar ve inceleme sonuçları uygulamanın kendi veritabanında saklanır,
// böylece bir kez eklenen şarkı sonraki açılışlarda yerinde durur.
'use strict';

const Library = (() => {
  let opened;
  const open = () => opened ??= new Promise((done, fail) => {
    const request = indexedDB.open('cymadune', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('songs', { keyPath: 'id', autoIncrement: true });
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
  const run = async (mode, action) => {
    const db = await open();
    return new Promise((done, fail) => {
      const tx = db.transaction('songs', mode);
      const request = action(tx.objectStore('songs'));
      tx.oncomplete = () => done(request.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  };
  const record = t => ({ file: t.file, name: t.name, info: t.info, ...(t.id === undefined ? {} : { id: t.id }) });
  return {
    all: () => run('readonly', songs => songs.getAll()),
    // yeni kayda numara verir, var olanı günceller
    save: async track => { track.id = await run('readwrite', songs => songs.put(record(track))); },
    remove: id => run('readwrite', songs => songs.delete(id)),
    clear: () => run('readwrite', songs => songs.clear()),
  };
})();
