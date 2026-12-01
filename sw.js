/* 사건 서재 서비스 워커
   - 서재 첫 화면·아이콘: 설치할 때 받아 둔다 (첫 화면은 인터넷이 되면 새로 받아 바꾼다)
   - cases.json: 인터넷 우선, 안 되면 저장본
   - 사건 페이지·썸네일·다인용 플레이어 화면·잠긴 GM 키트(gm.bin): 저장본을 바로 보여 주고 뒤에서 새로 받아 둔다
   - GM 잠금 정보(mp/lock.json): 인터넷 우선
   - 글꼴·three.js: 한 번 받으면 저장본 사용
   VERSION은 tools/lib_add.mjs가 서재 파일이 바뀔 때마다 새로 찍는다. */
const VERSION = '03810bf059';
const SHELL = 'shell-' + VERSION, PAGES = 'pages-v1', EXT = 'ext-v1';
const BASE = new URL('./', self.location).href;
const SHELL_URLS = ['./', 'gm.js', 'mp/gm.html', 'manifest.webmanifest', 'icons/favicon.svg', 'icons/favicon-32.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
const EXT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com'];
const EXT_WARM = ['https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await c.addAll(SHELL_URLS.map(u => new Request(u, { cache: 'reload' })));
    const x = await caches.open(EXT);
    await Promise.all(EXT_WARM.map(async u => {
      try { if (!(await x.match(u))) { const r = await fetch(u, { mode: 'cors', credentials: 'omit' }); if (r.ok) await x.put(u, r); } } catch (err) { }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

const rel = url => url.href.startsWith(BASE) ? url.href.slice(BASE.length).split(/[?#]/)[0] : null;
/* 넘겨받은(redirected) 응답은 페이지 이동에 그대로 쓰면 막히므로 새로 감싼다 */
const plain = r => (r && r.redirected) ? r.blob().then(b => new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers })) : Promise.resolve(r);

async function networkFirst(key, cacheName, ms) {
  const c = await caches.open(cacheName);
  try {
    let r = await Promise.race([fetch(new URL(key, BASE).href, { cache: 'no-cache', credentials: 'same-origin' }), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
    r = await plain(r);
    if (r.ok) { await c.put(key, r.clone()); return r; }
    return (await c.match(key)) || r;
  } catch (err) {
    const hit = await c.match(key); if (hit) return hit;
    throw err;
  }
}
const OFFLINE = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>사건 서재</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#130b0c;color:#f2e9e4;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px"><div><h1 style="font-size:22px">아직 이 기기에 보관하지 않은 사건입니다</h1><p style="color:#b8a7a2">인터넷에 연결한 뒤 다시 열어 주세요.</p><p><a href="../" style="color:#e8493c">사건 서재로</a></p></div></body></html>';
async function staleWhileRevalidate(e, key) {
  const c = await caches.open(PAGES);
  const hit = await c.match(key);
  const net = fetch(e.request).then(plain).then(async r => { if (r && r.ok) await c.put(key, r.clone()); return r; }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  const r = await net; if (r) return r;
  return new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
async function cacheFirst(req, cors) {
  const c = await caches.open(EXT);
  const hit = await c.match(req.url); if (hit) return hit;
  let r = null;
  try { r = await fetch(cors ? new Request(req.url, { mode: 'cors', credentials: 'omit' }) : req); } catch (err) { }
  if (!r && cors) r = await fetch(req);   /* CORS가 막히면 원래 방식으로 */
  if (r && (r.ok || r.type === 'opaque')) await c.put(req.url, r.clone());
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    const p = rel(url); if (p === null || p === 'sw.js') return;
    if (p === 'cases.json' || p === 'mp/lock.json') return e.respondWith(networkFirst(p, PAGES, 4000));
    if (p === '' || p === 'index.html') return e.respondWith(networkFirst('./', SHELL, 3000));
    if (p.startsWith('cases/') || p.startsWith('thumbs/') || (p.startsWith('mp/') && p !== 'mp/gm.html')) return e.respondWith(staleWhileRevalidate(e, p));
    return e.respondWith(caches.open(SHELL).then(c => c.match(p)).then(hit => hit || fetch(req)));
  }
  if (EXT_HOSTS.includes(url.hostname)) {
    const cors = url.hostname !== 'fonts.gstatic.com' && req.mode === 'no-cors';
    return e.respondWith(cacheFirst(req, cors));
  }
});
