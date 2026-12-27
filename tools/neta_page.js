'use strict';
/* ネタ帳(データ/元/neta.csv)を、読むための1枚のページにする。数字は表から入った後の文。
   使い方: node tools/neta_page.js 出力先.html   (元は neta.csv だけ。このページは直さない) */
const fs = require('fs'), path = require('path'), { fromApp, GENRES } = require('./neta.js');
const out = process.argv[2]; if (!out) { console.error('出力先を書いてください'); process.exit(1); }
const { rows, errors } = fromApp(); if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
const data = rows.map(r => [r['番号'], GENRES.indexOf(r.genre), r.ja, r.use, r['動画'] ? 1 : 0, r['出どころ']]);
const logo = fs.readFileSync(path.join(__dirname, '..', 'logo.svg'), 'utf8').replace(/<rect[^>]*fill="#ffffff"\/>/, '').replace('<svg ', '<svg aria-hidden="true" ');
const js = x => JSON.stringify(x).replace(/</g, '\\u003c');
fs.writeFileSync(out, `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ブロッコZのネタ帳</title>
<meta name="claude:search" content="ブロッコZのひとことと動画のネタを集めた一覧。ジャンルと言葉でさがし、1つずつ引いて読める。黒い地に緑のブロッコリーのキャラクター。ネタ帳、セリフ集、豆知識の一覧。">
<style>
:root{color-scheme:dark;--bg:#0c100c;--card:#171d17;--ink:#f3f7ef;--sub:#a9b5a3;--g:#8fd05a;--o:#f5a25d}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 "Hiragino Sans","Noto Sans JP",sans-serif}
main{max-width:860px;margin:auto;padding:20px 16px 60px}h1{font-size:clamp(26px,7vw,40px);line-height:1.15;margin:0;word-break:keep-all}
.top{display:grid;grid-template-columns:clamp(96px,26vw,190px) minmax(0,1fr);gap:12px;align-items:center}.top svg{width:100%;height:auto}
#one{display:block;width:100%;min-height:112px;text-align:left;font-family:inherit;font-weight:700;font-size:19px;line-height:1.5;color:var(--ink);background:var(--card);border:1px solid #3a4a35;border-radius:18px;padding:16px;cursor:pointer}
p{margin:6px 0;color:var(--sub);font-size:14px}input{width:100%;font:inherit;min-height:48px;margin:18px 0 10px;padding:8px 14px;border-radius:12px;border:1px solid #3a4a35;background:var(--card);color:var(--ink)}
#tabs{display:flex;flex-wrap:wrap;gap:8px}#tabs button,#more{font:inherit;font-size:14px;min-height:44px;padding:6px 14px;border-radius:99px;border:1px solid #3a4a35;background:none;color:var(--ink);cursor:pointer}
#tabs button[aria-pressed=true]{background:var(--g);color:#0c100c;border-color:var(--g);font-weight:700}
ul{list-style:none;padding:0;margin:14px 0}li{padding:12px 2px;border-bottom:1px solid #263024;overflow-wrap:anywhere}li small{display:block;color:var(--sub);font-size:13px}li b{color:var(--o);font-weight:600}
:focus-visible{outline:3px solid var(--o);outline-offset:2px}#more{width:100%}
</style></head><body><main>
<div class="top">${logo}<div><h1>ブロッコZの<wbr>ネタ帳</h1><p>全部で${rows.length}個。下の言葉を押すと、次が出ます。</p><button id="one" type="button"></button></div></div>
<input id="q" type="search" placeholder="言葉でさがす(例:納豆)" aria-label="言葉でさがす"><div id="tabs"></div><p id="n" role="status"></p><ul id="list"></ul><button id="more" type="button">もっと見る</button>
</main><script>{
const G=${js(GENRES)},D=${js(data)},$=i=>document.getElementById(i),E=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');let g=-1,max=60;
const hit=()=>{const q=$('q').value.trim();return D.filter(d=>(g<0||d[1]===g)&&(!q||(d[2]+d[0]).includes(q)))};
const pick=()=>{const l=hit();$('one').textContent=l.length?l[Math.floor(Math.random()*l.length)][2]:'その言葉のネタは、まだありません。'};
const draw=()=>{const l=hit();$('n').textContent=l.length+'個';$('list').innerHTML=l.slice(0,max).map(d=>'<li>'+E(d[2])+'<small>'+d[0]+' ・ '+G[d[1]]+' ・ '+(d[3]==='両方'?'アプリと動画':d[3])+(d[4]?' ・ <b>動画あり</b>':'')+(d[5]?'<br>出どころ: '+E(d[5]):'')+'</small></li>').join('');$('more').hidden=l.length<=max;
$('tabs').innerHTML=[[-1,'全部',D.length]].concat(G.map((x,i)=>[i,x,D.filter(d=>d[1]===i).length])).map(x=>'<button type="button" data-g="'+x[0]+'" aria-pressed="'+(x[0]===g)+'">'+x[1]+' '+x[2]+'</button>').join('')};
$('tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b){g=+b.dataset.g;max=60;draw();pick();$('tabs').querySelector('[data-g="'+g+'"]').focus()}});
$('q').addEventListener('input',()=>{max=60;draw();pick()});$('more').addEventListener('click',()=>{max+=60;draw()});$('one').addEventListener('click',pick);draw();pick();
}</script></body></html>
`);
console.log(`${out} に ${rows.length} 個`);
