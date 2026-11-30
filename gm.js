/* 사건 서재 GM 잠금 (브라우저 쪽). tools/gmcrypto.mjs 와 같은 방식.
   GM 코드 → 주인 개인키 → 게임마다 포장된 열쇠 K → GM 키트(gm.bin) 복호화.
   '이 기기 기억하기'를 고르면 개인키를 꺼낼 수 없는 형태(CryptoKey)로 IndexedDB에 둔다. */
(function () {
  'use strict';
  var S = crypto.subtle, te = new TextEncoder();
  var me = document.currentScript && document.currentScript.src;
  var ROOT = me ? me.replace(/gm\.js(\?.*)?$/, '') : new URL('./', location.href).href;
  var EC = { name: 'ECDH', namedCurve: 'P-256' };
  var HS = te.encode('murder-case/gm/v1');
  var ub64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var b64u = function (u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  var ub64u = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return ub64(s); };
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  var lockP = null, owner = null;

  function lock() {
    if (!lockP) lockP = fetch(ROOT + 'mp/lock.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('lock'); return r.json(); });
    lockP.catch(function () { lockP = null; });
    return lockP;
  }
  /* IndexedDB */
  function db() { return new Promise(function (res, rej) { var r = indexedDB.open('murder-case-gm', 1); r.onupgradeneeded = function () { r.result.createObjectStore('k'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function idb(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction('k', mode), q = fn(tx.objectStore('k'));
        tx.oncomplete = function () { res(q ? q.result : undefined); d.close(); };
        tx.onerror = tx.onabort = function () { rej(tx.error); d.close(); };
      });
    });
  }
  async function unlock(code, remember) {
    var L = await lock();
    var base = await S.importKey('raw', te.encode(norm(code)), 'PBKDF2', false, ['deriveKey']);
    var k = await S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: ub64(L.kdf.salt), iterations: L.kdf.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    var pk8;
    try { pk8 = await S.decrypt({ name: 'AES-GCM', iv: ub64(L.priv.iv) }, k, ub64(L.priv.ct)); } catch (e) { throw new Error('code'); }
    owner = await S.importKey('pkcs8', pk8, EC, false, ['deriveBits']);
    var kept = false;
    if (remember) { try { await idb('readwrite', function (s) { return s.put(owner, 'owner'); }); kept = true; } catch (e) { } }
    try { localStorage.setItem('lib.gm', kept ? 'kept' : 'once'); } catch (e) { }
    return { kept: kept };
  }
  async function ownerKey() {
    if (owner) return owner;
    try { owner = (await idb('readonly', function (s) { return s.get('owner'); })) || null; } catch (e) { owner = null; }
    return owner;
  }
  async function forget() {
    owner = null;
    try { await idb('readwrite', function (s) { return s.delete('owner'); }); } catch (e) { }
    try { localStorage.removeItem('lib.gm'); } catch (e) { }
  }
  async function keyFor(entry) {
    var pk = await ownerKey(); if (!pk) return null;
    var w = entry.wrap;
    var epk = await S.importKey('jwk', { kty: w.epk.kty, crv: w.epk.crv, x: w.epk.x, y: w.epk.y, ext: true }, EC, false, []);
    var bits = await S.deriveBits({ name: 'ECDH', public: epk }, pk, 256);
    var hk = await S.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    var wk = await S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: HS, info: te.encode('murder-case/gm/v1|' + entry.id) }, hk, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: ub64(w.iv) }, wk, ub64(w.ct)));
  }
  async function open(entry, K) {
    var r = await fetch(ROOT + entry.gm, { cache: 'no-cache' });
    if (!r.ok) throw new Error('file');
    var bin = new Uint8Array(await r.arrayBuffer());
    var key = await S.importKey('raw', K, 'AES-GCM', false, ['decrypt']);
    var gz;
    try { gz = await S.decrypt({ name: 'AES-GCM', iv: bin.subarray(0, 12), additionalData: te.encode(entry.id) }, key, bin.subarray(12)); } catch (e) { throw new Error('key'); }
    if (!('DecompressionStream' in window)) throw new Error('old');
    return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  function link(entry, K) { return ROOT + 'mp/gm.html?c=' + encodeURIComponent(entry.id) + '#k=' + b64u(K); }
  function fromHash() { var m = location.hash.match(/[#&]k=([A-Za-z0-9_-]{43})/); return m ? ub64u(m[1]) : null; }
  window.GMV = { root: ROOT, lock: lock, unlock: unlock, ownerKey: ownerKey, forget: forget, keyFor: keyFor, open: open, link: link, fromHash: fromHash };
})();
