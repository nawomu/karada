// オフラインでも開けるようにするための控え置き場。
// 画面(index.html)は「まずネットから取り、だめなら前に取った分を出す」。新しい版が出たら、次に開いたときには切り替わる。
// こわれたときの止め方は README に書いてある。
const PREFIX = 'karada:';
const CACHE = PREFIX + 'v7';   // アイコンや manifest を変えたときだけ上げる。index.html の更新では上げなくてよい
const BASE = new URL('./', self.location).href;
const PAGE = BASE;
const ASSETS = ['manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-mask-512.png'].map(p => BASE + p);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll([PAGE, ...ASSETS].map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;               // クラウドへの送信などは素通し
  const url = new URL(req.url), clean = url.origin + url.pathname;
  if (req.mode === 'navigate' && (clean === BASE || clean === BASE + 'index.html')) e.respondWith(page(e));
  else if (ASSETS.includes(clean)) e.respondWith(caches.match(clean, { cacheName: CACHE }).then(r => r || fetch(req)));
});
async function page(e) {
  const cache = await caches.open(CACHE), cached = await cache.match(PAGE);
  const net = fetch(PAGE, { cache: 'no-cache' }).then(async res => {
    if (res.ok && !res.redirected) await cache.put(PAGE, res.clone()).catch(() => {});
    return res;
  });
  e.waitUntil(net.catch(() => {}));               // 遅れて届いた新しい版も保存する
  if (!cached) return net;
  const slow = new Promise(done => setTimeout(() => done(cached), 4000));
  return Promise.race([net.then(r => (r.ok ? r : cached)), slow]).catch(() => cached);
}
