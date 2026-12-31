#!/usr/bin/env node
/* 食品・栄養素・運動・言いかえの一覧表と、穴の点検を作る道具。
   node tools/table.js   … データ/ に作り直す(index.html は読むだけで、書きかえない)

   食品・1食の量・言いかえ・出どころと、栄養素の並び・目標の下限と上限は、元の表(データ/元/jp/ と nutrients.csv)から build_foods.js と同じ作り方で読む。
   運動・コースごとの目標の計算・さがし方は index.html の定義を、切り離した場所(vm)で読み出して使う。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const build = require('./build_foods.js');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'データ');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* ===== 読み出し ===== */
const compiles = c => { try { new vm.Script(c); return true; } catch (e) { return false; } };
// head で始まる文を1つ切り出す。終わりは「そこまでで文法が通る、最初の end の字」
function cut(src, head, end, from = 0) {
  const a = src.indexOf(head, from);
  if (a < 0) throw new Error(`目印が見つかりません: ${head}`);
  for (let b = src.indexOf(end, a); b >= 0; b = src.indexOf(end, b + 1)) {
    const c = src.slice(a, b + 1);
    if (compiles(c)) return c;
  }
  throw new Error(`読み出せません: ${head}`);
}

/* 言いかえを全部さがすのが重い(1万7千組 × 2万品)ので、手分けして同時に計算し、答えを HIT に入れておく。答えは順番に関係しないので、1人でやった時と同じ表になる。
   何人でやるかは TABLE_JOBS(決めなければ4)。手伝いの1人は TABLE_PART=番号/人数 で動き、答えを TABLE_OUT に書いて終わる */
function prefill(alias, hit, search, nameSearch) {
  const as = new Set(alias.map(x => x[0])), bs = new Set(alias.map(x => x[1])), ask = [...[...bs].map(q => [q, 0]), ...[...new Set([...as, ...bs])].map(q => [q, 1])];
  if (process.env.TABLE_PART) {
    const [i, n] = process.env.TABLE_PART.split('/').map(Number);
    fs.writeFileSync(process.env.TABLE_OUT, JSON.stringify(ask.filter((_, j) => j % n === i).map(([q, j]) => [q, j, j ? nameSearch(q) : search(q)])));
    process.exit(0);
  }
  const n = +process.env.TABLE_JOBS || 4; if (n < 2) return;
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'emz-table-')), out = i => path.join(dir, i + '.json');
  try {
    require('child_process').execFileSync('/bin/sh', ['-c', 'for i in $(seq 0 $(($1-1))); do TABLE_PART=$i/$1 TABLE_OUT="$2/$i.json" "$3" "$4" & done; wait', 'sh', String(n), dir, process.execPath, __filename], { stdio: ['ignore', 'ignore', 'inherit'] });
    for (let i = 0; i < n; i++) if (fs.existsSync(out(i))) for (const [q, j, r] of JSON.parse(fs.readFileSync(out(i), 'utf8'))) hit[j].set(q, r); // 手伝いが落ちた分は、あとで自分で計算する
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function load() {
  const src = read('index.html').match(/<script>([\s\S]*)<\/script>/)[1];
  const ctx = vm.createContext({});
  const run = c => vm.runInContext(c.replace(/^const /, 'var '), ctx);
  const data = build.generate();
  if (data.errors.length) throw new Error('表にエラーがあります。node tools/build_foods.js で確かめてください');
  run(cut(src, 'const _=null', ';'));
  // 表から作る定数(N・GROUPS・PINS・STD・FOODS など)は、表のほうから読む。1つの塊に const が何行もある
  for (const b of Object.values(data.full)) run(b.replace(/^const /gm, 'var '));
  // 画面の言葉(日本語)を出す t() と、運動の名前
  run('var window={}');
  for (const h of ['const LANG=', 'const LOCALE=', 'function t(']) run(cut(src, h, h === 'function t(' ? '}' : ';'));
  // def() と build() がアプリの中で使う道具の代わり。表の一覧では「何も選んでいない」状態の目標を使う
  run('var cleanType=()=>({}),cleanRef=()=>({}),refStd=()=>STD.map(r=>r.slice()),cleanIn=()=>null,okKcal=null,IX=Object.fromEntries(N.map((n,i)=>[n[0],i])),FV=2');
  run(cut(src, 'const LIMITS=', '};')); // 目安の幅(kcalBand)を build() が読む
  for (const h of ['const EXMET=[', 'const EX=EXMET', 'const EXREC=', 'const SETID=', 'const MYID=', 'const SETTINGS=', 'const def=', 'const COURSES={', 'const r0=', 'const kana=', 'const KANAS=', 'const CATW=[', 'const catName=']) run(cut(src, h, ';'));
  run(cut(src, 'function build(', '}'));
  for (const h of ['const SPELL=', 'const nameKana=', 'const qHit=', 'const GRPK=', 'const isCo=', 'const COS=', 'const coOnly=']) run(cut(src, h, ';'));
  run(cut(src, 'function qForms(', '}'));
  run(cut(src, 'function findFoods(', '}'));
  // さがし方は画面と同じ関数(findFoods)。nameSearch は読みがなを使わずにさがす(言いかえの効き目を見るため)
  vm.runInContext('const ALLF=FOODS.map((f,i)=>[f,i]),HIT=[new Map(),new Map()];function hits(q,j){let r=HIT[j].get(q);if(!r)HIT[j].set(q,r=findFoods(ALLF,qForms(q)).map(x=>x[1]));return r}function search(q){return hits(q,0)}function nameSearch(q){const y=YOMI;YOMI=[];const r=hits(q,1);YOMI=y;return r}', ctx);
  const get = c => vm.runInContext(c, ctx);
  prefill(get('ALIAS'), get('HIT'), get('search'), get('nameSearch'));

  const origins = new Map(data.rows.map(r => [r['名前'], r['出どころ']]));

  return {
    catName: c => get(`t('cat.'+${JSON.stringify(c)})`), N: get('N'), FOODS: get('FOODS'), FID: get('FID'), UNIT: get('UNIT'), ALIAS: get('ALIAS'), EX: get('EX'), origins, noWeightNames: data.rows.filter(r => r['重さ'] === '不明').map(r => r['名前']), readings: new Map(data.rows.map(r => [r['名前'], r['読み']])),
    kana: get('kana'), search: get('search'), nameSearch: get('nameSearch'),
    course: get('COURSES.std.name'), kcal: get('def().kcal'), T: get('build(COURSES.std,def().kcal)'),
  };
}

/* ===== 共通 ===== */
const { catName, N, FOODS, FID, UNIT, ALIAS, EX, origins, noWeightNames, readings, kana, search, nameSearch, course, kcal, T } = load();
const col = Object.fromEntries(N.map((n, i) => [n[0], i]));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const HEAD = N.map(n => `${n[1]}(${n[2]})`);
const names = new Set(FOODS.map(f => f[0]));

// 出どころは表の列のとおり
const noWeight = new Set(noWeightNames);
const origin = f => origins.get(f[0]) || '不明';
// 言いかえ: その言葉を打つと出る食品(名前にその言葉がそのまま入っているものは数えない)
const aliasHits = ALIAS.map(([a]) => nameSearch(a));
const aliasCount = FOODS.map(() => 0);
ALIAS.forEach(([a], j) => aliasHits[j].forEach(i => { if (!kana(FOODS[i][0]).includes(kana(a))) aliasCount[i]++; }));

// アプリの中は「ふつうの食品 → 会社の商品」の順。一覧は番号の順に戻す
const rows = FOODS.map((_, i) => i).sort((a, b) => FID[a] < FID[b] ? -1 : 1).map((i, k) => {
  const f = FOODS[i];
  const u = UNIT[FID[i]] || null, v = N.map((_, j) => f[j + 2] ?? null);
  return { no: k + 1, name: f[0], cat: catName(f[1]), origin: origin(f), unit: u ? u[0] + (noWeight.has(f[0]) ? '(重さは不明。1食分を100とする)' : '') : null, g: u ? u[1] : null, alias: aliasCount[i], yomi: readings.get(f[0]) || '', v, blank: v.filter(x => x == null).length };
});
const FIXED = ['番号', '名前', '分類', '出どころ', '1食の名前', '1食のグラム', '言いかえの数', '読み'];
const HEADER = [...FIXED, ...HEAD.map(h => h + '/100g'), '空欄の数'];
const cells = r => [r.no, r.name, r.cat, r.origin, r.unit, r.g, r.alias, r.yomi, ...r.v, r.blank];
const filled = N.map((_, j) => rows.filter(r => r.v[j] != null).length);
const pct = n => (Math.floor(n / rows.length * 1000) / 10).toFixed(1);

/* ===== CSV ===== */
const q = x => { const s = x == null ? '' : String(x); return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (file, table) => fs.writeFileSync(path.join(OUT, file), '\ufeff' + table.map(r => r.map(q).join(',')).join('\r\n') + '\r\n');

/* ===== HTML ===== */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function html() {
  const TEXT = [false, true, true, true, true, false, false, true];
  const th = HEADER.map((h, i) => {
    const j = i - FIXED.length, rate = j >= 0 && j < N.length ? `<small>${pct(filled[j])}%</small>` : '';
    return `<th data-i="${i}"${TEXT[i] ? ' data-t="1"' : ''}>${esc(h)}${rate}</th>`;
  });
  // 名前を左端の固定列にするので、番号と名前を入れかえて並べる
  const order = HEADER.map((_, i) => i); order[0] = 1; order[1] = 0;
  const body = rows.map(r => {
    const c = cells(r);
    return `<tr${r.blank ? ' data-b="1"' : ''}>` + order.map((i, k) => k === 0 ? `<th>${esc(c[i])}</th>` : c[i] == null ? '<td class="e"></td>' : `<td${TEXT[i] ? ' class="t"' : ''}>${esc(c[i])}</td>`).join('') + '</tr>';
  }).join('\n');
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>食品一覧</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#0b0c0e;color:#c9ccd1;font:13px/1.4 -apple-system,"Hiragino Sans","Yu Gothic",sans-serif;height:100vh;display:flex;flex-direction:column}
header{display:flex;gap:16px;align-items:center;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid #24272d}
h1{font-size:15px;margin:0}
input[type=search]{background:#15171b;color:#e3e5e8;border:1px solid #333840;border-radius:6px;padding:6px 10px;width:260px;font:inherit}
.note{color:#7f858e}
.wrap{flex:1;overflow:auto}
table{border-collapse:separate;border-spacing:0;white-space:nowrap}
th,td{padding:4px 9px;border-right:1px solid #1d2025;border-bottom:1px solid #1d2025;text-align:right;font-variant-numeric:tabular-nums}
thead th{position:sticky;top:0;background:#16181d;z-index:2;cursor:pointer;vertical-align:bottom;text-align:center;font-weight:600}
thead th small{display:block;font-weight:400;color:#7f858e}
thead th[aria-sort] {color:#8fc7a5}
tbody th{position:sticky;left:0;background:#111317;z-index:1;text-align:left;font-weight:500}
thead th:first-child{left:0;z-index:3}
td.t{text-align:left}
td.e{background:#3a2a12}
tbody tr:hover td,tbody tr:hover th{background:#1c2129}
tbody tr:hover td.e{background:#48351a}
</style></head><body>
<header><h1>食品一覧(100gあたり)</h1>
<input id="q" type="search" placeholder="名前・分類・出どころでさがす">
<label><input id="b" type="checkbox"> 空欄あり</label>
<span id="count">${rows.length} / ${rows.length} 件</span>
<span class="note">見出しを押すと並べかえ。見出しの%は値が入っている割合。茶色のマスは空欄(0ではありません)。</span></header>
<div class="wrap"><table>
<thead><tr>${order.map(i => th[i]).join('')}</tr></thead>
<tbody>
${body}
</tbody></table></div>
<script>
const tb=document.querySelector('tbody'),all=[...tb.rows],heads=[...document.querySelectorAll('thead th')];
const norm=s=>s.toLowerCase().replace(/[\\u30a1-\\u30f6]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
const keys=all.map(r=>norm([0,2,3,7].map(i=>r.cells[i].textContent).join(' ')));
function show(){const w=norm(document.getElementById('q').value).split(/\\s+/).filter(Boolean),b=document.getElementById('b').checked;let n=0;
  all.forEach((r,i)=>{const ok=(!b||r.dataset.b)&&w.every(x=>keys[i].includes(x));r.hidden=!ok;if(ok)n++});
  document.getElementById('count').textContent=n+' / '+all.length+' 件'}
document.getElementById('q').addEventListener('input',show);document.getElementById('b').addEventListener('change',show);
heads.forEach((h,c)=>h.addEventListener('click',()=>{const text=h.dataset.t,up=h.getAttribute('aria-sort')?h.getAttribute('aria-sort')!=='ascending':!!text||h.dataset.i==='0';
  heads.forEach(x=>x.removeAttribute('aria-sort'));h.setAttribute('aria-sort',up?'ascending':'descending');
  const val=r=>r.cells[c].textContent,list=all.slice().sort((a,b)=>{const x=val(a),y=val(b);
    if(x===''||y==='')return (x==='')-(y===''); // 空欄はいつも下
    const d=text?x.localeCompare(y,'ja'):x-y;return up?d:-d});
  list.forEach(r=>tb.appendChild(r))}));
</script></body></html>
`;
}

/* ===== 穴の点検 ===== */
const CAP = 30;
const list = (a, f = x => x) => a.length ? a.slice(0, CAP).map(x => '- ' + f(x)).join('\n') + (a.length > CAP ? `\n- ほかに ${a.length - CAP} 件` : '') : '- ありません。';
const md = s => String(s).replace(/\*/g, '\\*');
const num = x => Math.round(x * 10) / 10;

function checks() {
  const at = (r, k) => r.v[col[k]];
  const low = N.map((n, j) => ({ name: n[1], n: filled[j], j })).filter(x => x.n < rows.length * 0.95).sort((a, b) => a.n - b.n);
  const many = rows.filter(r => r.blank).sort((a, b) => b.blank - a.blank || a.no - b.no);
  const noUnit = rows.filter(r => r.g == null);
  const badUnit = Object.keys(UNIT).filter(id => !FID.includes(id));
  const badAlias = ALIAS.map(([a, b], j) => ({ a, b, direct: nameSearch(b).length, n: aliasHits[j].length })).filter(x => !x.direct || !x.n);
  const group = key => { const m = new Map(); rows.forEach(r => { const k = key(r); m.set(k, [...(m.get(k) || []), r.name]); }); return [...m.values()].filter(a => a.length > 1); };
  const dup = group(r => r.name);
  const near = group(r => kana(r.name).replace(/[\s*]/g, '')).filter(a => new Set(a).size > 1);
  const same = group(r => JSON.stringify(r.v)).sort((a, b) => b.length - a.length);

  // カロリーと内訳の食い違い
  const est = r => {
    const [p, f, c] = ['p', 'f', 'c'].map(k => at(r, k));
    if (at(r, 'kcal') == null || p == null || f == null || c == null) return null;
    const fib = Math.min(at(r, 'fib') || 0, c);
    return 4 * p + 9 * f + 4 * (c - fib) + 2 * fib + 7 * (at(r, 'alc') || 0);
  };
  const far = (e, k) => Math.abs(k - e) > Math.max(30, k * 0.2);
  const energy = rows.map(r => ({ r, e: est(r) })).filter(x => x.e != null && far(x.e, at(x.r, 'kcal')))
    .sort((a, b) => Math.abs(at(b.r, 'kcal') - b.e) - Math.abs(at(a.r, 'kcal') - a.e));
  const neg = rows.filter(r => r.v.some(x => x != null && x < 0));
  const zero = rows.filter(r => at(r, 'kcal') === 0 && ['p', 'f', 'c'].some(k => at(r, k) > 0.5));
  const salt = rows.filter(r => at(r, 'salt') > 50);
  const over = (part, whole) => rows.filter(r => at(r, part) != null && at(r, whole) != null && at(r, part) > at(r, whole) + 0.5);
  const parts = [['sat', 'f'], ['sug', 'c'], ['fib', 'c']].map(([a, b]) => ({ a: N[col[a]][1], b: N[col[b]][1], k: [a, b], list: over(a, b) }));
  const heavy = rows.filter(r => ['p', 'f', 'c'].reduce((s, k) => s + (at(r, k) || 0), 0) > 101);
  const noKcal = rows.filter(r => at(r, 'kcal') == null);

  const kanji = s => (s.match(/[\u3400-\u9fff々]/g) || []).length;
  const hard = rows.filter(r => !r.alias && !r.yomi && kanji(r.name)).sort((a, b) => kanji(b.name) - kanji(a.name) || a.no - b.no);

  const by = key => Object.entries(rows.reduce((m, r) => (m[r[key]] = (m[r[key]] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]);
  const blanks = rows.reduce((s, r) => s + r.blank, 0);
  const suspicious = energy.length + neg.length + zero.length + salt.length + heavy.length + noKcal.length + parts.reduce((s, p) => s + p.list.length, 0);

  const text = `# 穴の点検

食品の表に、足りないところや、おかしいところがないかを調べました。
\`node tools/table.js\`(\`build_foods.js --write\` でも動きます)で、このファイルは作り直されます。手で直さないでください。

## 件数

- 食品: ${rows.length} 件
- 栄養素: ${N.length} 種類
- 運動: ${EX.length} 件
- 言いかえ: ${ALIAS.length} 件
- 1食の量がある食品: ${rows.length - noUnit.length} 件
- 空欄のマス: ${blanks} 個(全部で ${rows.length * N.length} 個)
- 空欄が1つもない食品: ${rows.length - many.length} 件

出どころの内訳です。

${by('origin').map(([k, n]) => `- ${k}: ${n} 件`).join('\n')}

「成分表」は、コードの注記にそうあった(表の「出どころ」)という意味です。1件ずつ本物の成分表と見くらべた結果ではありません。

分類の内訳です。

${by('cat').map(([k, n]) => `- ${k}: ${n} 件`).join('\n')}

## 値が少ない栄養素(入っている割合が95%未満)

${low.length} 種類あります。

${list(low, x => `${x.name}: ${pct(x.n)}%(空欄 ${rows.length - x.n} 件)`)}

## 空欄が多い食品(多い順に30件)

空欄が1つでもある食品は ${many.length} 件です。

${list(many, r => `${md(r.name)}: 空欄 ${r.blank} 個`)}

## 1食の量がない食品

${noUnit.length} 件あります。この食品は「1個」「1杯」のボタンが出ません。

${list(noUnit, r => `${md(r.name)}(${r.cat})`)}

## 行き先がない登録

1食の量(UNIT)にあるのに、食品の表に無い番号は ${badUnit.length} 件です。

${list(badUnit, md)}

言いかえ(ALIAS)のうち、行き先や打った言葉で食品が1件も出ないものは ${badAlias.length} 件です。

${list(badAlias, x => `「${x.a}」→「${x.b}」`)}

## 同じ名前

まったく同じ名前は ${dup.length} 組です。

${list(dup, a => md(a.join(' / ')))}

ひらがなとカタカナ、空白、* の違いだけの名前は ${near.length} 組です。

${list(near, a => md(a.join(' / ')))}

## 数値がまるごと同じ行

${N.length} 種類の値が全部同じ食品の組は ${same.length} 組です。写しまちがいのことも、正しいこともあります(水と炭酸水など)。

${list(same, a => md(a.join(' / ')))}

## あやしい数値

### カロリーと内訳が合わない

たんぱく質×4 + 脂質×9 + 炭水化物×4 で見積もりました。食物繊維は×2、アルコールは×7にしています。
見積もりとの差が「30kcal」と「表のカロリーの20%」の大きい方をこえるものを出しています。
成分表は食品ごとに別の計算をするので、差があっても正しいことがあります(酢、こんにゃく、きのこ、海藻など)。

${energy.length} 件あります。

${list(energy, x => `${md(x.r.name)}: 表 ${at(x.r, 'kcal')}kcal、内訳から ${Math.round(x.e)}kcal`)}

### そのほか

- マイナスの値: ${neg.length} 件
- カロリーが0なのに、たんぱく質・脂質・炭水化物がある: ${zero.length} 件
- 塩分が100gあたり50gをこえる: ${salt.length} 件
- たんぱく質・脂質・炭水化物の合計が100gをこえる: ${heavy.length} 件
- カロリーが空欄: ${noKcal.length} 件
${parts.map(p => `- ${p.a}が${p.b}より多い(差が0.5gをこえる): ${p.list.length} 件`).join('\n')}

${[['マイナスの値', neg], ['カロリー0', zero], ['塩分50g超', salt], ['合計100g超', heavy], ['カロリー空欄', noKcal]].filter(x => x[1].length).map(([t, a]) => `${t}の食品です。\n\n${list(a, r => md(r.name))}`).join('\n\n')}

糖質は「単糖に直した重さ」で数えるので、でんぷんの多い食品では炭水化物を少しこえるのがふつうです。差が大きい食品(肉の加工品など)だけ見直す価値があります。

${parts.filter(p => p.list.length).map(p => `${p.a}が${p.b}より多い食品です。\n\n${list([...p.list].sort((x, y) => (at(y, p.k[0]) - at(y, p.k[1])) - (at(x, p.k[0]) - at(x, p.k[1]))), r => `${md(r.name)}: ${p.a} ${num(at(r, p.k[0]))}g、${p.b} ${num(at(r, p.k[1]))}g`)}`).join('\n\n')}

## ひらがなで打つと出ないかもしれない食品

名前に漢字があり、読みがなが無く、言いかえも1つも当たらない食品です。${hard.length} 件あります。
読み方で打つと、漢字の名前は出ないことがあります。漢字が多い順に並べています。

${list(hard, r => md(r.name))}
`;
  return { text: text.replace(/\n{3,}/g, '\n\n'), summary: { foods: rows.length, blanks, low: low.length, withBlank: many.length, noUnit: noUnit.length, badUnit: badUnit.length, badAlias: badAlias.length, dup: dup.length, near: near.length, same: same.length, energy: energy.length, suspicious, hard: hard.length } };
}

/* ===== 書き出し ===== */
fs.mkdirSync(OUT, { recursive: true });
csv('食品一覧.csv', [HEADER, ...rows.map(cells)]);
csv('栄養素一覧.csv', [
  ['記号', '名前', '単位', `目標の下限(1日・${course}・${kcal}kcal)`, '目標の上限', '値がある食品の数', '埋まっている割合(%)'],
  ...N.map((n, j) => [n[0], n[1], n[2], T[j] && T[j][0], T[j] && T[j][1], filled[j], pct(filled[j])]),
]);
csv('運動一覧.csv', [['名前', 'METs'], ...EX]);
csv('言いかえ一覧.csv', [
  ['打つ言葉', '言いかえ先', '言いかえ先で食品が出るか', '言いかえ先で出る件数', '打つ言葉で出る件数'],
  ...ALIAS.map(([a, b], j) => { const n = search(b).length; return [a, b, n ? 'はい' : 'いいえ', n, aliasHits[j].length]; }),
]);
fs.writeFileSync(path.join(OUT, '食品一覧.html'), html());
const c = checks();
fs.writeFileSync(path.join(OUT, '穴の点検.md'), c.text);
console.log('データ/ に書きました', c.summary);
