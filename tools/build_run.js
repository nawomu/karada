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
/* おどりの1こま。左うで・右うで・左足・右足を [付け根の角度, 曲げ, 長さ, 先の長さ]、体のかたむき、頭のかたむき、あとは細かい直し。flip は左右をひっくり返す */
const DAN = (aL, aR, lL, lR, ba = 0, hd = 0, up = 0, more = {}) => [{...SH, ...STAND, aba: aL[0], abb: aL[1], abl: aL[2] || 110, abm: aL[3] || 90, afa: aR[0], afb: aR[1], afl: aR[2] || 110, afm: aR[3] || 90, lba: lL[0], lbb: lL[1], lfa: lR[0], lfb: lR[1], ba, hd, ...more}, up];
const flip = ([o, up]) => [{...o, aba: -o.afa, abb: -o.afb, abl: o.afl, abm: o.afm, afa: -o.aba, afb: -o.abb, afl: o.abl, afm: o.abm, lba: -o.lfa, lbb: -o.lfb, lfa: -o.lba, lfb: -o.lbb, ba: -o.ba, hd: -o.hd, hx: -o.hx}, up];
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
  // ブロミーのゆるいおどり(阿部さん 2026-12-31)
  pyon: (() => { const c = DAN([-36, 40, 112, 84], [36, -40, 112, 84], [-34, 40, 84, 74], [34, -40, 84, 74], 0, 0, 0, {by: 24, hy: 32}), g = DAN([-74, -30, 126, 90], [74, 30, 126, 90], [-8, 0], [12, 0], 0, 0, 44, {hy: -6}), t = up => DAN([-96, -40, 130, 92], [96, 40, 130, 92], [14, -104, 84, 76], [38, -104, 84, 76], -4, 4, up, {hy: -4}); return [c, g, t(98), t(104), g, c]; })(),   // 両ひざを曲げて、ぴょんぴょんジャンプ(阿部さん 2027-01-01)
  zundoko: (() => { const out = DAN([54, 22, 136, 96], [80, 14, 136, 100], [-16, 2], [58, -6, 76, 72], -10, 12, 8, {hx: 10}), mid = DAN([-56, 104, 104, 70], [56, -104, 104, 70], [-14, 4], [16, -4], 0, 0, 0, {by: 6, hy: 8}); return [out, mid, out, mid, flip(out), mid, flip(out), mid]; })(),   // 両手を腰まで下げ、両こぶしと足を、右へ2回・左へ2回
  robot: (() => { const a = DAN([-90, -90, 140, 96], [90, -90, 140, 96], [-16, 0], [16, 0], 0, 0), b = DAN([-90, 90, 140, 96], [90, 90, 140, 96], [-16, 0], [16, 0], 0, 14); return [a, a, b, b, flip(a), flip(a), flip(b), flip(b)]; })(),   // ひじを直角に。カクッと動いて、止まる
  pump: (() => { const lo = DAN([-52, 24, 120, 90], [52, -24, 120, 90], [-26, 22], [26, -22], 0, 0, 0, {by: 14, hy: 24}), hi = DAN([-80, 26, 136, 96], [80, -26, 136, 96], [-22, 0], [22, 0], 0, 0, 10, {hy: -10}), tilt = ([o, up], d) => [{...o, hd: 14 * d, ba: -8 * d}, up]; return [lo, hi, hi, lo, tilt(lo, 1), tilt(hi, 1), tilt(hi, -1), tilt(lo, -1)]; })(),   // 体をビクッとはじく(ポンピング)
  step: (() => { const o = DAN([-84, 30, 136, 90], [40, 24, 120, 90], [-58, 4, 80, 74], [10, 0], 8, -10, 0, {hx: -14}), c = DAN([-66, 100, 120, 80], [66, -100, 120, 80], [-6, 2], [10, -2], 0, 0, 18); return [o, c, flip(o), c]; })(),   // 横へ大きくふんで、足をそろえてはねる
  para: (() => { const u = DAN([-116, -18, 150, 120], [66, -112, 128, 80], [-12, 0], [16, 0], -4, 8), s1 = DAN([-66, 112, 128, 80], [90, 0, 140, 110], [-12, 0], [30, -10], 6, -6, 6), d = DAN([-50, 10, 140, 110], [116, 18, 150, 120], [-30, 10], [12, 0], -6, 6, 6); return [u, s1, d, s1, flip(u), flip(s1), flip(d), flip(s1)]; })(),   // 足は小さく、手を上・横・下へ(パラパラ)
  twist: (() => { const o = DAN([-90, 60, 130, 90], [56, -20, 130, 90], [-20, -14], [58, -50, 80, 70], 20, -14, 0, {by: 12, hy: 16, hx: -10}), m = DAN([-66, 60, 124, 90], [66, -60, 124, 90], [-34, 34], [34, -34], 0, 0, 0, {by: 26, hy: 30}); return [o, m, flip(o), m]; })(),   // ひざを曲げて、腰をひねる
  gogo: (() => { const o = DAN([-118, -16, 150, 124], [62, 30, 120, 90], [-14, 0], [74, -78, 80, 74], 8, -12, 12), d = DAN([-76, -44, 130, 90], [76, 44, 130, 90], [-18, 8], [18, -8], 0, 8, 0, {by: 8, hy: 14}); return [o, d, flip(o), d]; })(),   // 片手ずつ高く上げ、ひざを上げる(ゴーゴー)
  moon: (() => { const f = (x, a, l) => DAN(a ? [-44, 34, 116, 88] : [-24, 40, 116, 88], a ? [30, 34, 116, 88] : [50, 30, 116, 88], l ? [-34, 6] : [-6, -44], l ? [26, -56] : [40, 2], -12, 10, 0, {dx: x, hx: 12}); return [f(60, 0, 0), f(30, 1, 1), f(0, 0, 0), f(-30, 1, 1), f(-60, 0, 0), f(-60, 1, 0), f(0, 1, 1), f(60, 0, 1)]; })(),   // 前へ歩く形のまま、後ろへすべる(ムーンウォーク)。最後に、すっともどる
  mj: (() => { const hat = DAN([-66, 112, 128, 84], [108, 78, 150, 96], [-22, 0], [42, -40], 14, 18, 4, {hx: 6, hy: 10}), kick = DAN([-116, -10, 150, 124], [58, 10, 130, 100], [-10, 0], [92, -8, 84, 80], -14, -12, 12), toe = DAN([-90, 0, 140, 110], [66, -112, 128, 84], [-14, -34], [22, -40], 0, 14, 34, {hy: -8}); return [hat, hat, kick, hat, kick, toe, toe, toe]; })(),   // 頭に手をそえて、足をけり出し、つま先で立って決める
  hammer: (() => { const f = (x, h) => DAN([-90, h ? 40 : -40, 136, 90], [90, h ? 40 : -40, 136, 90], [-62, 56, 84, 70], [62, -56, 84, 70], 0, h ? 8 : -8, h ? 14 : 0, {by: 26, hy: 34, dx: x}); return [f(-50, 0), f(-18, 1), f(18, 0), f(50, 1), f(50, 0), f(18, 1), f(-18, 0), f(-50, 1)]; })(),   // 足を大きく開いて腰を落とし、小きざみに横へ走る
  skip: (() => { const f = (aB, aF, lB, lF, up, more) => DAN(aB, aF, lB, lF, -5, 5, up, more), sw = ([o, up]) => [{...o, aba: o.afa, abb: o.afb, abl: o.afl, abm: o.afm, afa: o.aba, afb: o.abb, afl: o.abl, afm: o.abm, lba: o.lfa, lbb: o.lfb, lfa: o.lba, lfb: o.lbb}, up];
    const L = [f([20, 30], [-30, 24], [6, -22], [40, -76], 8, {by: 0, hy: 12}), f([58, 34], [-60, 22], [-6, -6], [82, -86], 46, {hy: -8}), f([66, 30], [-68, 18], [-10, -14], [88, -80], 62, {hy: -4}), f([44, 30], [-46, 22], [2, -20], [56, -48], 16, {by: 0, hy: 8})]; return [...L, ...L.map(sw)]; })(),   // 片足でとんで、反対のひざを高く。手は足と反対を前へ。向きはそのまま、左右の足を代わりばんこ(スキップ)
  // 手持ちぶさたの、ゆるい動き
  moji: (() => { const o = DAN([-52, 104, 108, 82], [52, -104, 108, 82], [-10, 2], [16, -30], 3, 16, 0, {hy: 6}), c = DAN([-46, 92, 108, 82], [46, -92, 108, 82], [-10, 0], [14, -4], 0, 0, 0, {hy: 2}); return [o, o, c, flip(o), flip(o), c]; })(),   // 手を前でもじもじ、頭をこてん、つま先をとん
  bura: (() => { const f = (a, h) => DAN([-30, 12, 104, 84], [44, 8, 104, 84], [-8, 0], [a, a > 0 ? -14 : -22, 70, 66], -4, h, 0); return [f(58, 6), f(14, 2), f(-24, -4), f(14, 2)]; })(),   // 片足を、前と後ろへぶらぶら
  furi: (() => { const o = DAN([-62, 108, 112, 80], [40, 14, 112, 86], [-30, 4], [10, 2], 16, -9, 0, {hx: -8}); return [o, flip(o)]; })(),   // 腰をゆっくりふりふり
  sad: [[{...SH, ...STAND, aba: 10, abb: 6, afa: 44, afb: -16, lba: -20, lbb: 26, lfa: 26, lfb: -30, ba: 22, hd: 26, hy: 26, by: 14}, 0], [{...SH, ...STAND, aba: 6, abb: 6, afa: 40, afb: -14, lba: -20, lbb: 26, lfa: 26, lfb: -30, ba: 24, hd: 31, hy: 36, by: 16}, 0]]   // 頭とうでを、だらんと下げる
};
/* 手足の長さの上限。元のアイコン(SHAPE)の長さの何倍まで伸ばしてよいか。上げた手が頭にかくれない分だけ、少し長くしてよい(阿部さん 2026-12-31「ダンスの手が長すぎる。もとのアイコンをベースに」) */
const REACH = {a: 1.25, up: 1.6, l: 1.12}, LIMB = {a: [Math.max(SH.abl, SH.afl), Math.max(SH.abm, SH.afm)], l: [Math.max(SH.lbl, SH.lfl), Math.max(SH.lbm, SH.lfm)]};
const RAISE = {top: 145, elbow: 96};                          // 上げた手は、頭の外へななめに出す(先の角度と、ひじまでの角度の上限)
for (const [k, L] of Object.entries(POSES)) if (k !== 'run') L.forEach(f => { const o = f[0] = {...f[0]};   // 同じこまを2回使う物があるので、写してから直す
  for (const d of ['b', 'f']) { const a = 'a' + d, t = o[a + 'a'] + o[a + 'b'], up = Math.abs(t) > 100, g = Math.sign(t), r = up ? REACH.up : REACH.a;
    if (up) { const e = g * Math.min(RAISE.elbow, Math.abs(o[a + 'a'])); o[a + 'b'] = g * Math.min(RAISE.top, Math.abs(t)) - e; o[a + 'a'] = e; }
    ['l', 'm'].forEach((e, i) => { o[a + e] = Math.min(o[a + e], LIMB.a[i] * r); o['l' + d + e] = Math.min(o['l' + d + e], LIMB.l[i] * REACH.l); }); } });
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
