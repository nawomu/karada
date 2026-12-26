#!/usr/bin/env node
/* 横長でない短いアニメ(broccoli.html の「畑から」など)を撮る道具:node tools/shoot_brocco.js 版 出力.mp4
   版は broccoli.html の ?v= と同じ(a 畑から・b 暗闇から・c 包丁・w 暴れる・e 食べて動く・l 折れ線から)。1こまずつ撮り、720×1044・30こま/秒・音なしにする。
   名前の字とブロッコZの形は、撮るときの元(build_icons.py)のまま。要る物:Google Chrome・ffmpeg */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), [ver, file] = process.argv.slice(2), PORT = 10000 + process.pid % 5000 * 8, FPS = 30, JOBS = 3;
if (!ver || !file) { console.error('使い方: shoot_brocco.js 版 出力.mp4'); process.exit(1); }
const srv = http.createServer((q, r) => { try { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])), b = fs.readFileSync(f); r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/plain; charset=utf-8'); r.end(b); } catch { r.statusCode = 404; r.end(); } }).listen(PORT);
const wait = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emzb-'));
async function shoot(job) {
  const port = PORT + 1 + job, c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--hide-scrollbars', '--no-first-run', '--user-data-dir=' + path.join(tmp, 'c' + job), '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let u; for (let i = 0; i < 80 && !u; i++) { await wait(150); try { u = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page').webSocketDebuggerUrl; } catch {} }
    const w = new WebSocket(u), P = {}; let id = 0; await new Promise(r => w.onopen = r); w.onmessage = m => { m = JSON.parse(m.data); if (P[m.id]) { P[m.id](m); delete P[m.id]; } };
    const s = (method, params = {}) => new Promise(r => { P[++id] = r; w.send(JSON.stringify({ id, method, params })); });
    const ev = async e => { const r = await s('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
    await s('Emulation.setDeviceMetricsOverride', { width: 360, height: 522, deviceScaleFactor: 2, mobile: false }); await s('Page.navigate', { url: `http://127.0.0.1:${PORT}/tools/broccoli.html?v=${ver}&t=0` });
    for (let i = 0; ; i++) { await wait(100); if (await ev("typeof ready!=='undefined'&&ready")) break; if (i > 80) throw Error('開けません'); }
    // 絵とセリフだけを、画面の左上に置く
    await ev("{const a=document.getElementById('stage'),b=document.getElementById('say');document.body.append(a,b);[...document.body.children].forEach(e=>{if(e!==a&&e!==b)e.style.display='none'});document.body.style.cssText='margin:0;padding:0;width:360px;max-width:none;background:#070a08';a.style.cssText='border:0;border-radius:0;margin:0;width:360px;max-width:none;outline:0';b.style.cssText='width:360px;height:92px;box-sizing:border-box;margin:0;background:#070a08;border:0;border-radius:0'}");
    const n = Math.round(await ev('times().end+times().off') * FPS), k = Math.ceil(n / JOBS);
    for (let i = job * k; i < Math.min(n, (job + 1) * k); i++) { await ev(`draw(${i / FPS})`); const p = await s('Page.captureScreenshot', { format: 'jpeg', quality: 95 }); fs.writeFileSync(path.join(tmp, String(i).padStart(5, '0') + '.jpg'), Buffer.from(p.result.data, 'base64')); }
  } finally { c.kill(); }
}
Promise.all([...Array(JOBS).keys()].map(shoot)).then(() => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', FPS, '-i', path.join(tmp, '%05d.jpg'), '-c:v', 'libx264', '-crf', '24', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.resolve(file)]);
  fs.rmSync(tmp, { recursive: true, force: true }); console.log(file); process.exit();
}).catch(e => { console.error(e); process.exit(1); });
