#!/usr/bin/env node
/* 本物の Chrome で、指で「押す → そのまま → 離す」をする点検。画面を作らないテスト(run.js)では見えない、押している間のずれを見る。
   node tests/press.js   … 幅375。みんなの日記の顔(ほかの人・自分・写真の顔)の真ん中と端を押して、その人のページが開くか。
   あわせて、画面ぜんぶのボタンで「中の部品の基準が、ボタンの外にある」物(押すと飛ぶ物)を数える。
   外へは通信しない。要る物:Google Chrome(無い所では、飛ばしますと出して終わる) */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), CH = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!fs.existsSync(CH)) { console.log('Chrome が無いので、飛ばします'); process.exit(0); }
const wait = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emzp-'));
let pass = 0, fail = 0; const ok = (v, name, more = '') => { if (v) pass++; else { fail++; console.log(`FAIL ${name} ${more}`); } };
const srv = http.createServer((q, r) => { try { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')), b = fs.readFileSync(f); r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream'); r.end(b); } catch { r.statusCode = 404; r.end(); } });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const c = spawn(CH, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--user-data-dir=' + tmp, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  try {
    let port, u; for (let i = 0; i < 200 && !u; i++) { await wait(150); try { port = fs.readFileSync(path.join(tmp, 'DevToolsActivePort'), 'utf8').split('\n')[0]; u = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page').webSocketDebuggerUrl; } catch {} }
    const w = new WebSocket(u), P = {}; let id = 0; await new Promise(r => w.onopen = r);
    w.onmessage = m => { m = JSON.parse(m.data); if (P[m.id]) { P[m.id](m); delete P[m.id]; } };
    const s = (method, params = {}) => new Promise(r => { P[++id] = r; w.send(JSON.stringify({ id, method, params })); });
    const ev = async e => { const r = await s('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (!r.result || r.result.exceptionDetails) throw Error(JSON.stringify(r).slice(0, 500)); return r.result.result.value; };
    await s('Network.enable'); await s('Network.setBlockedURLs', { urls: ['https://*'] }); // 外(本番)へは、何も送らない
    await s('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }); await s('Emulation.setTouchEmulationEnabled', { enabled: true });
    await s('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/index.html` });
    for (let i = 0; ; i++) { await wait(150); if (await ev("typeof snsMock!=='undefined'&&document.readyState==='complete'").catch(() => false)) break; if (i > 200) throw Error('開けません'); }
    /* 見本の人たちの流れに、自分の日記と、写真の顔の人を入れる(返事の形のまま) */
    await ev(`(async()=>{const px=document.createElement('canvas');px.width=px.height=64;px.getContext('2d').fillRect(0,0,64,64);FACEIMG.set('p:0a1b2c3d',px.toDataURL('image/jpeg'));
      S.guide=1;localStorage.setItem(SNSDEMOKEY,'1');snsSync();await snsApi.join('テストの人',true);closeSheet&&document.body.classList.contains('open')&&closeSheet();tab='sns';render();snsEnter(false);await new Promise(r=>setTimeout(r,600));
      const L=snsV.items,o=L.find(e=>!e.mine);L.unshift({...o,who:SNSME.who,id:'t-mine',name:'テストの人',mine:true,face:'',pub:true,state:'out'});L.find(e=>e.who!==o.who&&!e.mine).face='p:0a1b2c3d';o.face='';snsDraw()})()`);
    if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); // 見た目を目で見る時:SHOT=写真の名前
    ok(await ev('document.documentElement.scrollWidth') <= 375, '横にはみ出さない');
    const KIND = { 'ほかの人(1字)': '.snswho:not(:has(.snsme)) .snsface[style]', '自分': '.snswho:has(.snsme) .snsface', '写真の顔': '.snswho .snsface.fph' };
    const at = q => ev(`(()=>{const f=document.querySelector('#view .snsc ${q}');if(!f)return null;const r=f.getBoundingClientRect(),b=f.closest('.snswho');return {x:r.x,y:r.y,w:r.width,h:r.height,who:b.dataset.who,tx:[...b.querySelectorAll('b,small')].map(e=>{const k=e.getBoundingClientRect();return [k.x,k.y]})}})()`);
    const touch = (type, pts) => s('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const mouse = (type, x, y) => s('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    for (const [kind, q] of Object.entries(KIND)) for (const [spot, fx, fy] of [['真ん中', .5, .5], ['左上の端', .08, .08], ['右下の端', .92, .92], ['左下の端', .08, .92]]) for (const way of ['指', 'マウス']) {
      const name = `${kind}・${spot}・${way}`;
      await ev(`document.querySelector('#view .snsc ${q}')?.scrollIntoView({block:'center'})`); await wait(60);
      const a = await at(q); if (!a) { ok(false, name, '顔が画面に無い'); continue; }
      const x = a.x + a.w * fx, y = a.y + a.h * fy;
      await (way === '指' ? touch('touchStart', [{ x, y }]) : mouse('mousePressed', x, y)); await wait(260);
      const b = await at(q), moved = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), ...a.tx.flatMap((p, i) => [Math.abs(p[0] - b.tx[i][0]), Math.abs(p[1] - b.tx[i][1])]));
      ok(moved < .6, name + ':押している間、顔も名前も動かない', `ずれ ${moved.toFixed(1)}px`);
      await (way === '指' ? touch('touchEnd', []) : mouse('mouseReleased', x, y)); await wait(350);
      const p = await ev('({who:snsV.who,list:!!document.querySelector("#view .snsp")&&document.querySelectorAll("#view .snsc").length})');
      ok(p.who === a.who, name + ':その人のページが開く', JSON.stringify(p)); if (kind !== '自分') ok(p.list > 0, name + ':日記の一覧が出る', JSON.stringify(p));
      if (p.who) { await ev('snsClosePage()'); await wait(200); }
    }
    /* 押すと基準が変わる部品。ボタンの中の absolute の、基準(offsetParent)がボタンの外にある物 */
    const scan = where => ev(`(()=>{const o=new Set();document.querySelectorAll('button').forEach(b=>{if(!b.getClientRects().length||getComputedStyle(b).position!=='static'||getComputedStyle(b).transform!=='none')return;
      for(const e of b.querySelectorAll('*')){const cs=getComputedStyle(e);if(cs.position!=='absolute'||e.ownerSVGElement||e.classList.contains('sr'))continue;let p=e.parentElement;while(p!==b&&getComputedStyle(p).position==='static')p=p.parentElement;if(p===b)o.add(b.className+'['+(b.dataset.act||'')+'] '+e.className)}
      for(const q of ['::before','::after'])for(const e of [b,...b.querySelectorAll('*')]){const cs=getComputedStyle(e,q);if(cs.content==='none'||cs.content==='normal'||cs.position!=='absolute')continue;let p=e;while(p!==b&&getComputedStyle(p).position==='static')p=p.parentElement;if(p===b)o.add(b.className+'['+(b.dataset.act||'')+'] '+e.className+q)}});return [...o]})()`);
    const bad = []; const look = async w => { for (const x of await scan(w)) bad.push(w + ': ' + x); };
    await look('みんなの日記'); await ev('snsOpenPage("")'); await wait(300); await look('自分のページ');
    for (const v of await ev('[...document.querySelectorAll("nav button")].map(b=>b.dataset.v)')) { await ev(`document.querySelector('nav button[data-v="${'${v}'}"]').click()`.replace('${v}', v)); await wait(250); await look(v); }
    ok(!bad.length, '押すと中の部品が飛ぶボタンは無い', [...new Set(bad)].join(' / '));
  } finally { const gone = new Promise(r => c.once('exit', r)); c.kill(); await Promise.race([gone, wait(4000)]); srv.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
