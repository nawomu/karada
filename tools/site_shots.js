#!/usr/bin/env node
/* ホームページ(about.html)に置く、アプリの画面の絵を撮り直す道具。
   node tools/site_shots.js … 見本の数字だけを入れたアプリを Chrome で開き、site/shot_*.webp を書く(クラウドにはつながない)。
   画面の形を変えたら動かす。要る物:Google Chrome と cwebp。見本の記録は下の STATE の1か所(本物の記録は使わない)。 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'site'), PORT = 9700 + process.pid % 200;
const STATE = `
fetch=()=>new Promise(()=>{});
var day=k=>shift(TODAY(),-k),R=k=>S.days[day(k)]||(S.days[day(k)]={foods:[],ex:[]}),no=0;
var eat=(k,m,n,x=1)=>{const i=FOODS.findIndex(f=>f[0]===n);if(i<0)throw Error('見本の食品がありません: '+n);const g=Math.round(UNIT[FID[i]][1]*x);R(k).foods.push({id:'s'+ ++no,n,g,m,v:FOODS[i].slice(FV)})};
var move=(k,n,min,mets,kcal)=>R(k).ex.push({id:'e'+ ++no,n,min,mets,kcal}),note=(k,o)=>(R(k).notes||(R(k).notes=[])).push(o);
S.guide=1;S.days={};S.weights={};S.goalW=58;S.kcal=1900;S.terms=TERMS;S.hkSeen=1;
for(let k=0;k<28;k++)S.weights[day(k)]=Math.round((61.2+k*.075+Math.sin(k*1.7)*.25)*10)/10;
for(let k=1;k<28;k++){const b=k%7===3?1.5:k%7===5?.75:1;
  eat(k,0,'ごはん(白米)');eat(k,0,'納豆');eat(k,0,'卵');eat(k,1,k%2?'牛丼(並)':'親子丼',b);eat(k,2,'鮭(焼き)',b);eat(k,2,'ごはん(白米)',b);eat(k,2,'味噌汁(具だくさん)');eat(k,3,'プレーンヨーグルト');eat(k,3,'バナナ');
  if(k%2)move(k,'ウォーキング',40,3.5,110);if(k%5===0)move(k,'ジョギング',30,7,190)}
eat(0,0,'ごはん(白米)');eat(0,0,'納豆');eat(0,0,'味噌汁(豆腐とわかめ)');eat(0,1,'牛丼(並)');move(0,'ウォーキング',45,3.5,125);
S.reactHint=true;giveIds(S);C=null;0`;
// 名前, 動かす文, 上に合わせる所(無ければ一番上)
const SHOTS = [
  ['talk', "tab='today';render();foodSheet(0);fs.bulk={text:'ごはん150グラム、納豆1パック、味噌汁、卵1個',lines:null};bulkDraw();$('#bulk').value=fs.bulk.text;bulkAct('bulkread',{})", ''],
  ['today', "closeSheet();document.querySelectorAll('.typeline').forEach(e=>e.remove());S.span=3;render();document.querySelectorAll('.typeline').forEach(e=>e.remove())", ''],
  ['history', "tab='history';render()", "[...document.querySelectorAll('h2')].find(e=>e.textContent.startsWith('体重'))"],
  ['diary', `note(0,{id:'post-'+day(0)+'-m1',text:'お昼は牛丼。夜は軽めにします。',post:'m1',at:'12:40'});note(0,{id:'c1',text:'いいですね。夜は魚と野菜にすると、たんぱく質も食物繊維もそろいます。',re:'m1',ai:true,by:'Claude',at:'12:45'});tab='today';render()`, "[...document.querySelectorAll('h2')].find(e=>e.textContent.startsWith('今日の日記'))"]];
const srv = http.createServer((q, r) => { try { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'application/octet-stream'); r.end(fs.readFileSync(f)); } catch { r.statusCode = 404; r.end(); } }).listen(PORT + 1, '127.0.0.1');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emz-')); fs.mkdirSync(OUT, { recursive: true });
  const c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--user-data-dir=' + tmp, '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' });
  let u; for (let i = 0; i < 60 && !u; i++) { await wait(200); try { u = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => x.type === 'page').webSocketDebuggerUrl; } catch {} }
  const w = new WebSocket(u), Q = {}; let id = 0; await new Promise(r => w.onopen = r);
  w.onmessage = m => { m = JSON.parse(m.data); if (Q[m.id]) { Q[m.id](m); delete Q[m.id]; } };
  const s = (method, params = {}) => new Promise(r => { Q[++id] = r; w.send(JSON.stringify({ id, method, params })); });
  const ev = async e => { const r = await s('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result.exceptionDetails) throw Error(JSON.stringify(r.result.exceptionDetails.exception || r.result.exceptionDetails).slice(0, 400)); };
  await s('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await s('Page.navigate', { url: `http://127.0.0.1:${PORT + 1}/` }); await wait(1500); await ev(STATE);
  for (const [name, code, at] of SHOTS) {
    await ev(code + ';0'); await wait(900); await ev(at ? `scrollTo(0,${at}.closest('.card').getBoundingClientRect().top+scrollY-70);0` : 'scrollTo(0,0);0'); await wait(500);
    const p = await s('Page.captureScreenshot', { format: 'png' }), png = path.join(tmp, name + '.png'); fs.writeFileSync(png, Buffer.from(p.result.data, 'base64'));
    execFileSync('cwebp', ['-quiet', '-q', '82', '-resize', '640', '0', png, '-o', path.join(OUT, `shot_${name}.webp`)]); console.log(`site/shot_${name}.webp`);
  }
  c.kill(); srv.close(); process.exit();
})().catch(e => { console.error(e); process.exit(1); });
