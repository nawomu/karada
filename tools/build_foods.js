#!/usr/bin/env node
/* 元の表(データ/元/)から、アプリに入れる FOODS・UNIT・ALIAS の JS を作る道具。index.html には書きこまない。
   node tools/build_foods.js            … 表の点検だけ
   node tools/build_foods.js --check    … 点検のうえ、作った中身がいまの index.html と同じかを1件ずつ比べる
   node tools/build_foods.js --print [--out tools/out/data.js]  … 作った JS を出す
   エラーがあれば終了コード1。警告(料理の行のずれ、栄養素の並びのずれ)は終了コードを変えない(--check では不一致になる)。 */
'use strict';
const L = require('./foods_lib.js'), { fs, path, vm, ROOT, FILES } = L;
const argv = process.argv.slice(2);
const errors = [], warns = [];

/* ===== 表を読む ===== */
const nutRows = L.readTable(FILES.nutrients).rows.sort((a, b) => Number(a['順番']) - Number(b['順番']));
const N = nutRows.map(r => [r['記号'], r['名前'], r['単位']]);
nutRows.forEach((r, i) => { if (Number(r['順番']) !== i + 1) errors.push(`nutrients.csv: 順番が 1 からの連番ではありません(${r['記号']})`); });
if (new Set(N.map(n => n[0])).size !== N.length) errors.push('nutrients.csv: 記号が重なっています');

const table = L.readTable(FILES.foods);
const nutCol = N.map(n => table.head.find(h => h.split(':')[0] === n[0]));
for (const h of L.FIXED) if (!table.head.includes(h)) errors.push(`foods.csv: 列「${h}」がありません`);
N.forEach((n, i) => { if (!nutCol[i]) errors.push(`foods.csv: 栄養素 ${n[0]} の列がありません`); });
for (const h of table.head) if (!L.FIXED.includes(h) && !nutCol.includes(h)) errors.push(`foods.csv: 知らない列「${h}」(nutrients.csv に無い栄養素?)`);

const ids = new Map(), seen = new Map(), foods = [], unit = {}, alias = [];
let extraPortions = 0;
const list = s => s ? s.split('|').map(x => x.trim()).filter(Boolean) : [];
for (const r of table.rows) {
  const id = r['番号'], name = r['名前'], at = `foods.csv ${r.line}行目(${id} ${name})`;
  if (!/^jp-\d{4,}$/.test(id)) errors.push(`${at}: 番号の形が jp-0001 ではありません`);
  if (ids.has(id)) errors.push(`${at}: 番号が ${ids.get(id)}行目と重なっています`);
  ids.set(id, r.line);
  if (r['状態'] === '廃止') continue;
  if (r['状態']) errors.push(`${at}: 状態は空欄か「廃止」です`);
  if (!name || name !== name.trim()) errors.push(`${at}: 名前が空か、前後に空白があります`);
  if (seen.has(name)) errors.push(`${at}: 名前が ${seen.get(name)}行目と重なっています`);
  seen.set(name, r.line);
  if (!r['分類']) errors.push(`${at}: 分類がありません`);
  if (r['読み'] && !/^[\u3041-\u3096ー・、()() ]+$/.test(r['読み'])) errors.push(`${at}: 読みはひらがなで書きます`);
  const v = N.map((n, j) => {
    const s = (r[nutCol[j]] ?? '').trim();
    if (s === '') return null;
    const x = Number(s);
    if (!Number.isFinite(x)) errors.push(`${at}: ${n[1]}が数ではありません「${s}」`);
    else if (x < 0) errors.push(`${at}: ${n[1]}がマイナスです`);
    return x;
  });
  if (v[N.findIndex(n => n[0] === 'kcal')] == null) errors.push(`${at}: カロリーがありません`);
  foods.push([name, r['分類'], ...v]);
  const ps = list(r['1食の量']).map(p => {
    const m = p.match(/^([^=]+)=([0-9]+(?:\.[0-9]+)?)$/);
    if (!m || !(Number(m[2]) > 0)) { errors.push(`${at}: 1食の量は「1個=80」の形で書きます「${p}」`); return null; }
    return [m[1], Number(m[2])];
  }).filter(Boolean);
  if (ps.length) unit[name] = ps[0]; // アプリが持てるのは1つ。最初のものを使う
  extraPortions += Math.max(0, ps.length - 1);
  for (const a of list(r['言いかえ'])) alias.push([a, name]);
}
for (const r of L.readTable(FILES.words).rows) {
  if (!r['打つ言葉'] || !r['言いかえ先']) errors.push(`words.csv ${r.line}行目: 空欄があります`);
  else alias.push([r['打つ言葉'], r['言いかえ先']]);
}
if (extraPortions) warns.push(`1食の量の2つめより後 ${extraPortions} 件は、まだアプリに渡していません`);

const app = L.loadApp();
const pairs = new Set();
// アプリの検索は名前と分類の両方に当てる(「くだもの」→「果物」は分類に当たる)
const kn = foods.map(f => app.kana(f[0] + ' ' + f[1]));
for (const [a, b] of alias) {
  const key = JSON.stringify([a, b]);
  if (pairs.has(key)) warns.push(`言いかえが重なっています: ${a} → ${b}`);
  pairs.add(key);
  if (!app.forms(alias, b).every(f => kn.some(n => f.some(x => n.includes(x))))) errors.push(`言いかえの行き先に食品がありません: ${a} → ${b}`);
}

/* ===== 料理: 表の材料で dishes.js を動かして、表の料理の行と比べる(dishes.js は書きかえない・何も書きこまない) ===== */
let dishSummary = '';
if (!errors.length) try {
  const html = `<script>const N=${JSON.stringify(N)};\n/* 画面に出す順 */\nconst _=null;\nconst FOODS=${JSON.stringify(foods)};\n// 前からある出来上がり\n</script>`;
  const out = [];
  const fakeFs = { readFileSync: () => html, writeFileSync: () => { throw new Error('書きこみは禁止'); } };
  const ctx = vm.createContext({
    require: m => m === 'fs' ? fakeFs : require(m), __dirname, process: { argv: [] }, console: { log: s => out.push(String(s)) },
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'tools', 'dishes.js'), 'utf8').replace(/^#!.*/, ''), ctx);
  // 出力は「料理の行」「Object.assign(UNIT,…)」「// 一覧」の順
  const u = out.findIndex(s => s.startsWith('Object.assign(UNIT,'));
  const made = vm.runInNewContext(`const _=null;[${out.slice(0, u).join('\n')}]`);
  const madeUnit = vm.runInNewContext(`(${out[u].slice('Object.assign(UNIT,'.length, -2)})`);
  const byName = new Map(foods.map(f => [f[0], f]));
  const marked = new Set(table.rows.filter(r => r['作り方'] === 'dishes.js' && !r['状態']).map(r => r['名前']));
  let diff = 0;
  for (const d of Array.from(made, x => Array.from(x))) {
    const f = byName.get(d[0]), why = [];
    if (!f) why.push('表に行がありません');
    else {
      if (!marked.has(d[0])) why.push('「作り方」が dishes.js になっていません');
      if (f[1] !== d[1]) why.push('分類');
      N.forEach((n, j) => { if ((d[j + 2] ?? null) !== f[j + 2]) why.push(`${n[1]} 表=${f[j + 2] ?? '空欄'} 計算=${d[j + 2] ?? '空欄'}`); });
      if (JSON.stringify(unit[d[0]]) !== JSON.stringify(Array.from(madeUnit[d[0]]))) why.push('1食の量');
    }
    marked.delete(d[0]);
    if (why.length) { diff++; warns.push(`料理「${d[0]}」が dishes.js の計算と違います: ${why.slice(0, 4).join('、')}`); }
  }
  for (const n of marked) { diff++; warns.push(`「${n}」は作り方が dishes.js ですが、dishes.js の表にありません`); }
  dishSummary = `料理: dishes.js の ${made.length} 品を表の材料で計算し直し、違い ${diff} 品`;
} catch (e) { errors.push('料理の計算ができません: ' + e.message); }

/* ===== 栄養素の並び ===== */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nApp = same(N, app.N);
let nServer = null;
try {
  const ts = fs.readFileSync(path.join(ROOT, 'server', 'mcp.ts'), 'utf8');
  const m = ts.match(/const N\b[^=]*=\s*(\[[\s\S]*?\])\s*(?:as const)?\s*;/);
  if (m) {
    const s = vm.runInNewContext(`(${m[1]})`);
    // サーバー側は持つ項目が少ないことがあるので、ある分だけ比べる
    nServer = s.length === N.length && Array.from(s).every((x, i) => typeof x === 'string' ? x === N[i][0] || x === N[i][1] : Array.from(x).every(y => N[i].includes(y)));
  }
} catch (e) { /* 読めないときは「確かめられない」と出す */ }
if (!nApp) warns.push('栄養素の並びが nutrients.csv と index.html で違います');
if (nServer === false) warns.push('栄養素の並びが nutrients.csv と server/mcp.ts で違います');
const word = x => x === true ? '同じ' : x === false ? '違う' : '確かめられない';

/* ===== JS を作る ===== */
const s = x => `'${String(x).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const num = x => x == null ? '_' : String(x);
const js = [
  '// ここは tools/build_foods.js が データ/元/ の表から作る。手で直さない。',
  `const FOODS=[\n${foods.map(f => `[${s(f[0])},${s(f[1])},${f.slice(2).map(num).join(',')}]`).join(',\n')}\n];`,
  `const UNIT={${Object.entries(unit).map(([k, u]) => `${s(k)}:[${s(u[0])},${u[1]}]`).join(',')}};`,
  `const ALIAS=[${alias.map(([a, b]) => `[${s(a)},${s(b)}]`).join(',')}];`,
].join('\n') + '\n';

/* ===== 往復の確認 ===== */
function check() {
  // 作った「JS の文字」を読み直してから、index.html の中身と比べる
  const ctx = vm.createContext({});
  vm.runInContext('var _=null;' + js.replace(/^const /gm, 'var '), ctx);
  const g = JSON.parse(vm.runInContext('JSON.stringify({FOODS,UNIT,ALIAS})', ctx));
  const bad = [];
  const len = app.lengths.filter(n => n !== app.N.length + 2).length;
  if (len) bad.push(`index.html に列の数がそろっていない行が ${len} 行`);
  if (g.FOODS.length !== app.FOODS.length) bad.push(`食品の数: 表 ${g.FOODS.length} / index.html ${app.FOODS.length}`);
  let cells = 0, blanks = 0;
  app.FOODS.forEach((f, i) => {
    const h = g.FOODS[i] || [];
    if (h[0] !== f[0] || h[1] !== f[1]) bad.push(`${i + 1}番目: 名前か分類が違う ${f[0]} / ${h[0]}`);
    app.N.forEach((n, j) => { cells++; const v = f[j + 2] ?? null; if (v == null) blanks++; if ((h[j + 2] ?? null) !== v) bad.push(`${f[0]} ${n[1]}: 表 ${h[j + 2]} / index.html ${v}`); });
  });
  const keys = new Set([...Object.keys(app.UNIT), ...Object.keys(g.UNIT)]);
  for (const k of keys) if (!same(app.UNIT[k], g.UNIT[k])) bad.push(`1食の量 ${k}: 表 ${JSON.stringify(g.UNIT[k])} / index.html ${JSON.stringify(app.UNIT[k])}`);
  const sorted = a => a.map(x => JSON.stringify(x)).sort();
  const A = sorted(app.ALIAS), B = sorted(g.ALIAS);
  if (!same(A, B)) bad.push(`言いかえ: 表 ${B.length} / index.html ${A.length}、表に無い ${A.filter(x => !B.includes(x)).slice(0, 5)}、余分 ${B.filter(x => !A.includes(x)).slice(0, 5)}`);
  // 言いかえは並びが変わるので、打った言葉から作る候補が同じになることも確かめる
  const typed = [...new Set([...app.ALIAS.flat(), ...app.FOODS.map(f => f[0])])];
  const forms = (al, w) => app.forms(al, w).map(x => x.sort());
  const differ = typed.filter(w => !same(forms(app.ALIAS, w), forms(g.ALIAS, w)));
  if (differ.length) bad.push(`言いかえの結果が違う言葉 ${differ.length} 件: ${differ.slice(0, 5).join('、')}`);
  console.log(`比べた数: 食品 ${app.FOODS.length}、栄養素のマス ${cells}(うち空欄 ${blanks})、1食の量 ${keys.size}、言いかえ ${app.ALIAS.length}、検索の言葉 ${typed.length}`);
  if (bad.length) { console.log(`不一致(FAIL): ${bad.length} 件\n  ${bad.slice(0, 20).join('\n  ')}`); return false; }
  console.log('一致(PASS): 表から作った中身は、いまの index.html と同じです');
  return true;
}

/* ===== 結果 ===== */
const log = argv.includes('--print') && !argv.includes('--out') ? console.error : console.log;
log(`表: 食品 ${foods.length}(廃止をのぞく)、栄養素 ${N.length}、1食の量 ${Object.keys(unit).length}、言いかえ ${alias.length}`);
log(`栄養素の並び: index.html と${word(nApp)}、server/mcp.ts と${word(nServer)}`);
if (dishSummary) log(dishSummary);
for (const w of warns.slice(0, 20)) log('警告: ' + w);
if (warns.length > 20) log(`警告: ほか ${warns.length - 20} 件`);
if (errors.length) {
  console.error(`エラー ${errors.length} 件\n  ${errors.slice(0, 30).join('\n  ')}`);
  process.exit(1);
}
log('点検: エラーなし');
if (argv.includes('--print')) {
  const i = argv.indexOf('--out');
  if (i < 0) process.stdout.write(js);
  else {
    const file = path.resolve(argv[i + 1] || ''), dir = path.join(ROOT, 'tools', 'out') + path.sep;
    if (!file.startsWith(dir)) { console.error('--out は tools/out/ の中だけです'); process.exit(1); }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, js);
    console.log(`書きました: ${path.relative(ROOT, file)}(${Buffer.byteLength(js)} バイト)`);
  }
}
if (argv.includes('--check') && !check()) process.exitCode = 1;
