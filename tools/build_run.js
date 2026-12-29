#!/usr/bin/env node
'use strict';
/* アプリの中で動くブロッコZの、形のこま(index.html の ▼表から作る:ZRUN)を作る。
   使い方: node tools/build_run.js [--write | --check]
   形の数字は build_icons.py の SHAPE、計算は iconsim.html(走る動画 broccoli.html と同じ)。ここに写しを持たない。
   ここにあるのは、立つ・プンプンの、手足の角度だけ(0=真下、90=右、-90=左、±180=真上)。
   1こまは数字の並び。アプリは、こまとこまの間を自分でつなぐので、少ないこまでなめらかに動く */
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SH = JSON.parse(read('tools/build_icons.py').match(/^SHAPE = r'''\r?\n(.*)\r?\n'''/m)[1]);
const sim = read('tools/iconsim.html'), K = new Function(sim.slice(sim.indexOf("'use strict';"), sim.indexOf('/* ---- つまむ点')) + '\nreturn {runPose, bounce, shapes, place};')();
const CUT = '#000000', RUNS = 8;                              // 1周のこま数
const STAND = {aba: -38, abb: 26, afa: 34, afb: 30, lba: -12, lbb: 0, lfa: 14, lfb: 6, ba: -4, hd: 3};
const POSES = {
  run: Array.from({length: RUNS}, (_, i) => { const phi = i / RUNS * Math.PI * 2, o = K.runPose(SH, phi), up = K.bounce(o, phi, 2, 1); o.fr = 1; return [o, Math.round(up * 1.6)]; }),
  stand: [[{...SH, ...STAND}, 0], [{...SH, ...STAND, hy: 9, by: 4, aba: -44, afa: 40}, 0]],        // 息をする(頭がゆっくり上下)
  mad: [[{...SH, ...STAND, aba: -66, abb: 118, afa: 66, afb: -118, lfa: 66, lfb: -62, hd: 12}, 6], [{...SH, ...STAND, aba: -80, abb: 118, afa: 80, afb: -118, lba: -62, lbb: 58, hd: -7}, 6]],   // 腰に手を当てて、足をふみならす
  // ここから下は、上で声をかけるブロッコZの形。上げた手が頭にかくれないように、うでを横へ長く出してから曲げる
  call: [[{...SH, ...STAND, aba: -40, abb: 70, afa: 84, afb: 86, afl: 150, afm: 112, hd: 8}, 0], [{...SH, ...STAND, aba: -40, abb: 70, afa: 84, afb: 46, afl: 150, afm: 112, hd: 2}, 10]],        // 片手をふって呼ぶ
  good: [[{...SH, ...STAND, aba: -48, abb: 96, afa: 62, afb: 112, afl: 120, afm: 84, hd: 3}, 0], [{...SH, ...STAND, aba: -52, abb: 100, afa: 78, afb: 100, afl: 120, afm: 84, hd: -5}, 14]],       // 片うでを曲げて、小さくガッツポーズ
  joy: [[{...SH, ...STAND, aba: -74, abb: -84, abl: 150, abm: 100, afa: 74, afb: 84, afl: 150, afm: 100, lba: -20, lbb: -20, lfa: 24, lfb: -14, hd: 6}, 0], [{...SH, ...STAND, aba: -96, abb: -74, abl: 150, abm: 112, afa: 96, afb: 74, afl: 150, afm: 112, lba: -40, lbb: -50, lfa: 50, lfb: -50, hd: -4}, 70]],   // 両手を上げて、とび上がる
  // ここから下は、3食そろった時のおどり(joy の仲間。アプリの ZMODE で joy:1 の印を付けた物を、順に回す)。同じこまを続けると、そこで止まって見える(決めポーズ)
  fever: (() => { const up = {...SH, ...STAND, aba: -66, abb: 118, afa: 86, afb: 76, afl: 150, afm: 124, lba: -34, lbb: 6, lfa: 40, lfb: -8, ba: -12, hd: -10}, dn = {...up, aba: -84, abb: 40, abl: 150, abm: 100, afa: 30, afb: -70, afl: 80, afm: 80, ba: 12, hd: 14, lba: -22, lfa: 26, by: 6, hy: 10}; return [[up, 0], [up, 10], [dn, 0], [up, 10]]; })(),   // 片手を斜め上へ突き上げ、腰に手。下へ振って、また決める
  head: [[{...SH, ...STAND, aba: -84, abb: -50, abl: 150, abm: 90, afa: 84, afb: 50, afl: 150, afm: 90, lba: -34, lbb: 4, lfa: 38, lfb: -4, ba: 12, hd: 34, hy: 44, by: 14}, 0], [{...SH, ...STAND, aba: -92, abb: -84, abl: 150, abm: 90, afa: 92, afb: 84, afl: 150, afm: 90, lba: -34, lbb: 4, lfa: 38, lfb: -4, ba: -8, hd: -24, hy: -14, by: 0}, 8]],   // 足をふんばって、こぶしを上げ、頭を激しく振る
  maiden: (() => { const dn = {...SH, ...STAND, aba: -46, abb: -50, abl: 130, abm: 56, afa: 46, afb: 50, afl: 130, afm: 56, lba: 5, lbb: -30, lfa: -3, lfb: 30, hd: -8, by: 12, hy: 16}, upp = {...dn, aba: -58, abb: -70, afa: 58, afb: 70, lba: 5, lbb: -62, lbm: 84, lfa: -3, lfb: 62, lfm: 80, hd: 8, by: 0, hy: 0}; return [[dn, 0], [upp, 80], [upp, 88], [dn, 0]]; })(),   // うでを下へ開いて手首をはね、ひざをそろえ、足先を外へはねてジャンプ
  hip: [[{...SH, ...STAND, aba: -66, abb: 118, afa: 66, afb: -118, ba: 22, lba: -42, lbb: 4, lfa: 14, lfb: 4, hd: -12, hx: -12}, 0], [{...SH, ...STAND, aba: -66, abb: 118, afa: 66, afb: -118, ba: -26, lba: -12, lbb: -4, lfa: 46, lfb: -4, hd: 12, hx: 12}, 0]],   // 腰に手を当てて、腰を左右に振る
  spin: (() => { const tw = {...SH, ...STAND, aba: -84, abb: -10, abl: 120, abm: 80, afa: 84, afb: 10, afl: 120, afm: 80, lba: -8, lbb: 0, lfa: 30, lfb: -70, hd: 0}, kime = {...SH, ...STAND, aba: -120, abb: -8, abl: 150, abm: 104, afa: 66, afb: -118, lba: -36, lbb: 6, lfa: 42, lfb: -6, ba: 10, hd: 10}; return [[tw, 10], [tw, 10], [kime, 0], [kime, 6]]; })(),   // 手を広げて回り(回すのはアプリ)、片手を上げて決める
  sad: [[{...SH, ...STAND, aba: 10, abb: 6, afa: 44, afb: -16, lba: -20, lbb: 26, lfa: 26, lfb: -30, ba: 22, hd: 26, hy: 26, by: 14}, 0], [{...SH, ...STAND, aba: 6, abb: 6, afa: 40, afb: -14, lba: -20, lbb: 26, lfa: 26, lfb: -30, ba: 24, hd: 31, hy: 36, by: 16}, 0]]   // 頭とうでを、だらんと下げる
};
const art = ([o, up]) => {                                    // 折れ線と目は、くりぬく(下の画面の色が見える)
  const s = K.shapes(o, CUT), at = s.indexOf('<g fill="none" stroke-linecap="round"><path'), box = 'x="-1000" y="-1000" width="2512" height="2512"';
  if (at < 0) throw new Error('頭の印の始まりが見つかりません');
  return `<g transform="translate(0 ${-up})"><g transform="${K.place(o)}"><mask id="zrun" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="#fff"/>${s.slice(at)}</mask><g mask="url(#zrun)">${s.slice(0, at)}</g></g></g>`;
};
const NUM = /-?\d+(?:\.\d+)?/g, all = Object.entries(POSES).flatMap(([k, L]) => L.map(p => [k, art(p)])), split = s => { const t = s.replace(/#[0-9a-f]{6}|#fff|x="-1000" y="-1000" width="2512" height="2512"/g, m => m.replace(/\d/g, d => String.fromCharCode(0xE000 + +d))); return [t.split(NUM), t.match(NUM).map(Number)]; };
const back = s => s.replace(/[\uE000-\uE009]/g, c => c.charCodeAt(0) - 0xE000), P = all.map(([k, s]) => [k, ...split(s)]), [, T, first] = P[0];
if (P.some(([, t]) => t.join('~') !== T.join('~'))) throw new Error('こまごとに、図形の並びがちがいます');
const moves = first.map((v, i) => P.some(([, , n]) => n[i] !== v)), tpl = T.map((s, i) => back(s) + (i < first.length ? (moves[i] ? '~' : first[i]) : '')).join('');   // 動く数字だけを「~」にする
const out = {}; for (const [k, , n] of P) (out[k] = out[k] || []).push(n.filter((_, i) => moves[i]).map(v => Math.round(v)));
const A = '// ▼表から作る:ZRUN (ここは自動で作る。手で直さない。直すのは tools/build_icons.py と tools/build_run.js。直したら node tools/build_run.js --write)\n', Z = '// ▲表から作る:ZRUN';
const block = `${A}const ZRUN={art:'${tpl}',${Object.entries(out).map(([k, v]) => `${k}:${JSON.stringify(v)}`).join(',')}};\n${Z}`;
const html = read('index.html'), re = /\/\/ ▼表から作る:ZRUN[\s\S]*?\/\/ ▲表から作る:ZRUN/;
if (!re.test(html)) { console.error('index.html に、ZRUN を入れる所がありません'); process.exit(1); }
const now = html.replace(re, () => block);
if (process.argv[2] === '--write') { fs.writeFileSync(path.join(ROOT, 'index.html'), now); console.log(`書きました(${block.length}字)`); }
else if (now !== html) { console.error('ZRUN が元と違います。node tools/build_run.js --write'); process.exit(1); } else console.log('同じ');
