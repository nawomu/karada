#!/usr/bin/env node
/* 縦のショート動画を撮る道具:node tools/shoot_short.js [出力.mp4] [--script 2] [--still 0.5,2,…]
   short.html を Chrome で1こまずつ撮り、音を合わせて、1080×1920・30こま/秒の mp4 にする。要る物:Google Chrome・ffmpeg。
   音は、ここで計算して作る(ウッドベース・ブラシ・打つ音)。ほかの人の曲や声は使わない。 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 10000 + process.pid % 5000 * 8, FPS = 30, JOBS = 3, args = process.argv.slice(2), si = args.indexOf('--still'), ni = args.indexOf('--script'), NO = ni >= 0 ? args[ni + 1] : '1';
const VOL = { 8: .45 }[NO] || 1;   // 音の大きさ。阿部さん「あんまりうるさいとびっくりしちゃう」で、台本8からは小さくする(約 -27 LUFS)
const stills = si >= 0 ? args[si + 1].split(',').map(Number) : null, out = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(__dirname, 'out', `short_${NO}.mp4`));
const html = fs.readFileSync(path.join(__dirname, 'short.html'), 'utf8'), { SCENES, BEAT, CHAR, END, THROW, LAND, FSAY, SAY, HITS, CSAY } = new Function('NO', html.slice(html.indexOf('const BEAT'), html.indexOf('let B, K')) + 'return {SCENES,BEAT,CHAR,END,THROW,LAND,FSAY,SAY,HITS,CSAY}')(NO);
const type = { '.html': 'text/html', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = http.createServer((q, r) => { try { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); const b = fs.readFileSync(f); r.setHeader('content-type', type[path.extname(f)] || 'text/plain; charset=utf-8'); r.end(b); } catch { r.statusCode = 404; r.end(); } }).listen(PORT, '127.0.0.1');
const wait = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emzs-'));
async function shoot(job, times) {
  const port = PORT + 1 + job, c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--hide-scrollbars', '--no-first-run', '--user-data-dir=' + path.join(tmp, 'c' + job), '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' });
  try {
    let u; for (let i = 0; i < 80 && !u; i++) { await wait(150); try { u = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page').webSocketDebuggerUrl; } catch {} }
    const w = new WebSocket(u), P = {}; let id = 0; await new Promise(r => w.onopen = r); w.onmessage = m => { m = JSON.parse(m.data); if (P[m.id]) { P[m.id](m); delete P[m.id]; } };
    const s = (method, params = {}) => new Promise(r => { P[++id] = r; w.send(JSON.stringify({ id, method, params })); });
    const ev = async e => { const r = await s('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
    await s('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 3, mobile: false }); await s('Page.navigate', { url: `http://127.0.0.1:${PORT}/tools/short.html?rec=1&s=${NO}` });
    for (let i = 0; ; i++) { await wait(100); const r = await ev('window.failed||window.ready||0'); if (r === true) break; if (r || i > 80) throw Error('開けません: ' + r); }
    await ev("new Promise(r=>{const i=new Image();i.onload=i.onerror=r;i.src='../site/shot_today.webp'})");
    for (const [n, t] of times) { await ev(`draw(${t});Promise.all([...document.querySelectorAll('image')].map(i=>i.decode?i.decode().catch(()=>0):0)).then(()=>0)`); const p = await s('Page.captureScreenshot', { format: 'jpeg', quality: 95 }); fs.writeFileSync(path.join(tmp, String(n).padStart(5, '0') + '.jpg'), Buffer.from(p.result.data, 'base64')); }
  } finally { c.kill(); }
}
/* ---- 音(44100・モノラル) ---- */
function sound(file) {
  const R = 44100, N = Math.ceil(END * R), a = new Float32Array(N); let seed = 7; const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const put = (t, len, f) => { const s = Math.round(t * R); for (let i = 0; i < len * R && s + i < N; i++) if (s + i >= 0) a[s + i] += f(i / R, i); };
  const bass = (t, midi, len = .62, v = .5) => { const f = 440 * 2 ** ((midi - 69) / 12); let ph = 0; put(t, len, x => { ph += 2 * Math.PI * f * (1 + .012 * Math.exp(-40 * x)) / R; return v * Math.min(1, x / .006) * Math.exp(-3.6 * x) * Math.min(1, (len - x) / .03) * (Math.sin(ph) + .45 * Math.exp(-5 * x) * Math.sin(2 * ph) + .22 * Math.exp(-9 * x) * Math.sin(3 * ph)); }); };
  const brush = (t, v, d) => { let y = 0; put(t, .16, x => { const n = noise(); y = .55 * y + .45 * n; return v * (n - y) * Math.exp(-d * x) * Math.min(1, x / .004); }); };
  const hit = (t, v = .8) => { let ph = 0; put(t, .5, x => { ph += 2 * Math.PI * (46 + 90 * Math.exp(-28 * x)) / R; return v * Math.exp(-8 * x) * Math.sin(ph) + .25 * v * noise() * Math.exp(-45 * x); }); };
  const blip = (t, f) => put(t, .05, x => .1 * Math.exp(-60 * x) * Math.sin(2 * Math.PI * f * x) + .03 * noise() * Math.exp(-120 * x));
  const bell = (t, midi, v = .12, d = 3) => put(t, 1.8, x => v * Math.exp(-d * x) * Math.min(1, x / .004) * (Math.sin(2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * x) + .3 * Math.sin(2 * Math.PI * 880 * 2 ** ((midi - 69) / 12) * x) * Math.exp(-4 * x)));
  const has = n => SCENES.some(s => s[1] === n), b = n => has(n) ? SCENES.find(s => s[1] === n)[0] : -1, quiet = has('none') ? ['none', 'carty'] : has('stare') ? ['stare', 'write'] : ['yum', 'but'], line = [33, 36, 40, 42, 43, 42, 40, 36];   // 歩くベース(ラ・ド・ミ・ファ#・ソ…)
  for (let i = 0; i < b('logo'); i++) { if (i >= b(quiet[0]) && i < b(quiet[1])) continue;       // 「目をそらすな」の間は、音楽が止まる
    const fast = i >= b('run'); bass(i * BEAT, line[i % 8]); if (fast) bass((i + .5) * BEAT, line[i % 8] + 12, .3, .3);
    brush(i * BEAT, .07, 26); if (i % 2) brush(i * BEAT, .2, 18); brush((i + .66) * BEAT, .07, 34); if (fast) hit(i * BEAT, .45); }
  for (const [n, nm, ...l] of SCENES) l.join('').split('').forEach((c, i) => { if (!/[。、…]/.test(c)) blip(n * BEAT + SAY(nm) + i * CHAR, FSAY.includes(nm) ? 120 : CSAY.includes(nm) ? 150 : 185); });
  hit(.22, .9);
  if (has('eat')) [.95, 1.35, 1.7].forEach(x => hit(b('eat') * BEAT + x + .45, .4)); if (has('write')) hit(b('write') * BEAT + .08 + 7 * CHAR, .8); if (has('see')) { bell(b('see') * BEAT + .2, 76); bell(b('see') * BEAT + .55, 81); }
  for (const [n, nm] of SCENES) (HITS[nm] || []).forEach((x, i) => { hit(n * BEAT + x + (nm === 'fat' ? .3 : 0), (nm === 'sum' && i === 3 || nm === 'day' && i === 4) ? 1 : .4); bell(n * BEAT + x, 69 + [0, 4, 7, 12, 14][i], .11, 4); });
  if (has('gang')) { [.52, .72, .97].forEach(x => hit(x, .5)); hit(b('hero') * BEAT + LAND, 1.1); hit(b('hero') * BEAT + LAND + .45, .6); THROW.forEach(([, a]) => { brush(b('throw') * BEAT + a, .22, 14); hit(b('throw') * BEAT + a + .4, .45); }); hit(b('but') * BEAT + .45, .8);
    for (let i = 0; i < 5; i++) { hit((b('squat') + 2 + i) * BEAT, .5); bell((b('squat') + 2 + i) * BEAT, 69 + [0, 2, 4, 7, 12][i], .14, 5); } }
  if (has('carty')) { hit(b('carty') * BEAT + LAND, 1.1); bell(b('tip') * BEAT + .3, 76); bell(b('tip') * BEAT + .7, 81); }
  hit(b('logo') * BEAT, 1); bass(b('logo') * BEAT, 33, 2.4, .6); [57, 64, 67, 71].forEach((m, i) => bell(b('logo') * BEAT + .02 * i, m, .07, 1.4)); [88, 93].forEach((m, i) => bell(b('logo') * BEAT + 1.5 + i * .09, m, .08, 3));   // Z が光る
  let max = 0; for (const v of a) max = Math.max(max, Math.abs(v)); const buf = Buffer.alloc(44 + N * 2); buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(R, 24); buf.writeUInt32LE(R * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 2, 40);
  for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.tanh(a[i] * 1.1 / Math.max(.6, max) * 1.2) * 27000 * VOL * Math.min(1, (N - i) / (R * .25))), 44 + i * 2); fs.writeFileSync(file, buf);
}
(async () => {
  const list = stills ? stills.map((t, i) => [i, t]) : Array.from({ length: Math.round(END * FPS) }, (_, i) => [i, i / FPS]), jobs = stills ? 1 : JOBS, n = Math.ceil(list.length / jobs);
  await Promise.all(Array.from({ length: jobs }, (_, j) => shoot(j, list.slice(j * n, j * n + n)))); fs.mkdirSync(path.dirname(out), { recursive: true });
  if (stills) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(tmp, '%05d.jpg'), '-vf', `scale=270:-2,tile=${Math.min(8, stills.length)}x${Math.ceil(stills.length / 8)}`, '-frames:v', '1', out]);
  else { sound(path.join(tmp, 'a.wav')); execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', FPS, '-i', path.join(tmp, '%05d.jpg'), '-i', path.join(tmp, 'a.wav'), '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', out]); }
  fs.rmSync(tmp, { recursive: true, force: true }); srv.close(); console.log(out); process.exit();
})().catch(e => { console.error(e); process.exit(1); });
