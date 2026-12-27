// オフラインでも開けるようにするための控え置き場。
// 画面(index.html)は「まずネットから取り、だめなら前に取った分を出す」。新しい版が出たら、次に開いたときには切り替わる。
// 会社の商品(foods-jp-co.js?v=番号)は、番号が同じなら控えを出す。番号は index.html の中にあり、中身が変われば変わる。
// 画面と会社の商品は、必ず組で控える(片方だけ新しくしない)。
// こわれたときの止め方は README に書いてある。
const PREFIX = 'karada:';
const CACHE = PREFIX + 'v9';   // アイコンや manifest を変えたときだけ上げる。index.html の更新では上げなくてよい
const BASE = new URL('./', self.location).href;
const PAGE = BASE, CO = BASE + 'foods-jp-co.js';
const ASSETS = ['manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-mask-512.png'].map(p => BASE + p);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => fetch(new Request(PAGE, { cache: 'reload' })))
    .then(r => { if (!r.ok) throw new Error('page ' + r.status); return keep(r); })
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
  else if (clean === CO) e.respondWith(foods(url.href));
  else if (ASSETS.includes(clean)) e.respondWith(caches.match(clean, { cacheName: CACHE }).then(r => r || fetch(req)));
});
async function page(e) {
  const cache = await caches.open(CACHE), cached = await cache.match(PAGE);
  let copy = null;
  const net = fetch(PAGE, { cache: 'no-cache' }).then(res => {
    copy = res.ok && !res.redirected ? res.clone() : null;
    return res;
  });
  e.waitUntil(net.then(() => copy && keep(copy)).catch(() => {}));   // 遅れて届いた新しい版も保存する
  if (!cached) return net;
  const slow = new Promise(done => setTimeout(() => done(cached), 4000));
  return Promise.race([net.then(r => (r.ok ? r : cached)), slow]).catch(() => cached);
}
// 画面の文から、その画面が使う会社の商品の住所を読む
const coOf = text => { const m = /<script src="(foods-jp-co\.js\?v=\w+)">/.exec(text); return m ? BASE + m[1] : ''; };
/* 画面を控える。会社の商品が先にそろってから画面を入れかえるので、途中で切れても、前の組のまま残る。
   ひとつ前の組は、まだ開いている途中の画面が使うので消さない。それより古い物を消す */
async function keep(res) {
  const cache = await caches.open(CACHE), was = await cache.match(PAGE), co = coOf(await res.clone().text());
  const old = was ? coOf(await was.text()) : '';
  if (co && !(await foods(co)).ok && was) return;
  await cache.put(PAGE, res);
  for (const k of await cache.keys()) if (k.url.startsWith(CO) && k.url !== co && k.url !== old) await cache.delete(k);
}
const going = new Map();   // 同じ物を、同時に2回取らない
async function foods(href) {
  const cache = await caches.open(CACHE), hit = await cache.match(href);
  if (hit) return hit;
  if (!going.has(href)) going.set(href, take(href, cache).finally(() => going.delete(href)));
  return (await going.get(href)).clone();
}
/* 中の番号が、求めた番号と同じときだけ控える。10秒待っても届かなければあきらめる(画面は、会社の商品なしで開く) */
async function take(href, cache) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 10000);
  try {
    const res = await fetch(href, { cache: 'reload', signal: stop.signal });
    if (!res.ok || !(await res.clone().text()).includes(`v:'${new URL(href).searchParams.get('v')}'`)) return new Response('', { status: 503 });
    await cache.put(href, res.clone()).catch(() => {});
    return res;
  } catch (e) { return new Response('', { status: 503 }); }
  finally { clearTimeout(timer); }
}
