#!/usr/bin/env node
/* 元の表(データ/元/)から、index.html の中の FOODS・UNIT・ALIAS・YOMI と、栄養素の N・GROUPS・KEYN・PINS・STD を作る道具。
   node tools/build_foods.js          … 表の点検だけ(何も書きかえない)
   node tools/build_foods.js --check  … 点検のうえ、index.html の印の間が、いまの表から作る中身と同じかを比べる
   node tools/build_foods.js --write  … index.html の印の間(▼表から作る: 〜 ▲表から作る:)だけを作り直し、データ/ の一覧表も作り直す
   エラーがあれば終了コード1。料理の行が dishes.js の計算とずれている、のときは --write を止める。
   server/mcp.ts の栄養素は道具では書きかえない。違いは警告し、テストで落とす。
   tests/run.js は generate() と apply() を使って、ずれを見つける。 */
'use strict';
const L = require('./foods_lib.js'), { fs, path, vm, ROOT, FILES } = L;
const dishes = require('./dishes.js');
const INDEX = path.join(ROOT, 'index.html');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ===== 栄養素の表の、並び以外の列(画面の分類・目標・いつも見る項目・重点)。番号は N の位置 ===== */
const PINMAX = 12; // index.html の PINMAX と同じ
function readNutrientExtras(rows, errors) {
  const err = (r, s) => errors.push(`nutrients.csv ${r.line}行目(${r['記号']}): ${s}`);
  const limit = (r, h) => {
    const s = (r[h] ?? '').trim(), x = Number(s);
    if (s === '') return null;
    if (!Number.isFinite(x) || x < 0) err(r, `${h}は0以上の数か空欄です「${s}」`);
    return x;
  };
  const std = rows.map(r => {
    for (const h of ['記号', '名前', '単位', '分類']) if (!r[h]) err(r, `${h}がありません`);
    const lo = limit(r, '目標の下限'), hi = limit(r, '目標の上限');
    if (lo != null && hi != null && lo > hi) err(r, '目標の下限が上限より大きいです');
    if (r['重点'] && r['重点'] !== '○') err(r, '重点は○か空欄です');
    return [lo, hi];
  });
  // 画面の順。分類は、表示順で並べたときにひとまとまりになる
  const shown = rows.map((r, i) => [Number(r['表示順']), r['分類'], i]).sort((a, b) => a[0] - b[0]);
  if (shown.some((x, k) => x[0] !== k + 1)) errors.push('nutrients.csv: 表示順が 1 からの連番ではありません');
  const groups = [];
  for (const [, g, i] of shown) {
    if (groups.length && groups[groups.length - 1][0] === g) groups[groups.length - 1][1].push(i);
    else if (groups.some(x => x[0] === g)) errors.push(`nutrients.csv: 分類「${g}」が表示順で離れています`);
    else groups.push([g, [i]]);
  }
  const pinned = rows.map((r, i) => [(r['いつも見る順'] ?? '').trim(), i]).filter(x => x[0] !== '').sort((a, b) => a[0] - b[0]);
  if (pinned.some((x, k) => Number(x[0]) !== k + 1)) errors.push('nutrients.csv: いつも見る順が 1 からの連番ではありません');
  if (pinned.length > PINMAX) errors.push(`nutrients.csv: いつも見る項目は ${PINMAX} 個までです`);
  return { groups, keyn: rows.flatMap((r, i) => r['重点'] === '○' ? [i] : []), pins: pinned.map(x => x[1]), std };
}

/* ===== server/mcp.ts の栄養素の並びと単位(読むだけ)。読めないときは null ===== */
function readServerNutrients(text) {
  try {
    const ts = text ?? fs.readFileSync(path.join(ROOT, 'server', 'mcp.ts'), 'utf8');
    const get = re => JSON.parse(JSON.stringify(vm.runInNewContext(`(${ts.match(re)[1]})`)));
    const keys = get(/^const N = (\[.*\]);/m), unit = get(/^const UNIT\b[^=]*= (\{.*\});/m);
    // UNIT は「単位 説明」(例: "mg calcium")。並びも N と同じ
    return { keys, unitKeys: Object.keys(unit), units: keys.map(k => String(unit[k]).split(' ')[0]) };
  } catch (e) { return null; }
}
function serverDiff(N, server) {
  if (!server) return ['server/mcp.ts の N と UNIT が読み出せません'];
  const keys = N.map(n => n[0]), out = [];
  if (!same(server.keys, keys)) out.push('栄養素の並びが nutrients.csv と server/mcp.ts で違います');
  if (!same(server.unitKeys, keys)) out.push('server/mcp.ts の UNIT の並びが nutrients.csv と違います');
  N.forEach(([k, name, u]) => { const i = server.keys.indexOf(k); if (i >= 0 && server.units[i] !== u) out.push(`${name}(${k})の単位が違います: 表 ${u} / server/mcp.ts ${server.units[i]}`); });
  return out;
}

/* ===== 表を読んで点検し、index.html に入れる中身を作る(何も書きこまない) ===== */
function generate() {
const errors = [], warns = [], stale = [];

/* ===== 表を読む ===== */
const nutRows = L.readTable(FILES.nutrients).rows.sort((a, b) => Number(a['順番']) - Number(b['順番']));
const N = nutRows.map(r => [r['記号'], r['名前'], r['単位']]);
nutRows.forEach((r, i) => { if (Number(r['順番']) !== i + 1) errors.push(`nutrients.csv: 順番が 1 からの連番ではありません(${r['記号']})`); });
if (new Set(N.map(n => n[0])).size !== N.length) errors.push('nutrients.csv: 記号が重なっています');
const nutrients = readNutrientExtras(nutRows, errors);

const table = L.readTable(FILES.foods);
const nutCol = N.map(n => table.head.find(h => h.split(':')[0] === n[0]));
for (const h of L.FIXED) if (!table.head.includes(h)) errors.push(`foods.csv: 列「${h}」がありません`);
N.forEach((n, i) => { if (!nutCol[i]) errors.push(`foods.csv: 栄養素 ${n[0]} の列がありません`); });
for (const h of table.head) if (!L.FIXED.includes(h) && !nutCol.includes(h)) errors.push(`foods.csv: 知らない列「${h}」(nutrients.csv に無い栄養素?)`);

const ids = new Map(), seen = new Map(), foods = [], unit = {}, alias = [], readings = [];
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
  // 読みが2通り以上ある食品は「しろざけ|しろさけ」のように | で区切る
  if (r['読み'] && !/^[\u3041-\u3096ー]+(\|[\u3041-\u3096ー]+)*$/.test(r['読み'])) errors.push(`${at}: 読みはひらがなと「ー」だけで書き、2つ以上は「|」で区切ります(かっこ・記号・空白は書きません)`);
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
  readings.push(r['読み']);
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

/* ===== 料理: 表の材料で計算し直して、表の料理の行と比べる ===== */
let dishSummary = '';
if (!errors.length) try {
  const made = dishes.compute(N, foods);
  const byName = new Map(foods.map(f => [f[0], f]));
  const marked = new Set(table.rows.filter(r => r['作り方'] === 'dishes.js' && !r['状態']).map(r => r['名前']));
  for (const d of made) {
    const f = byName.get(d.name), why = [];
    if (!f) why.push('表に行がありません');
    else {
      if (!marked.has(d.name)) why.push('「作り方」が dishes.js になっていません');
      if (f[1] !== d.cat) why.push('分類');
      N.forEach((n, j) => { if ((d.v[j] ?? null) !== f[j + 2]) why.push(`${n[1]} 表=${f[j + 2] ?? '空欄'} 計算=${d.v[j] ?? '空欄'}`); });
      if (!same(unit[d.name], [d.unit, d.g])) why.push('1食の量');
    }
    marked.delete(d.name);
    if (why.length) stale.push(`料理「${d.name}」が dishes.js の計算と違います: ${why.slice(0, 4).join('、')}`);
  }
  for (const n of marked) stale.push(`「${n}」は作り方が dishes.js ですが、dishes.js の表にありません`);
  dishSummary = `料理: dishes.js の ${made.length} 品を表の材料で計算し直し、違い ${stale.length} 品`;
} catch (e) { errors.push('料理の計算ができません: ' + e.message); }

/* ===== 栄養素の並び ===== */
const nApp = same(N, app.N);
const nServer = serverDiff(N, readServerNutrients());
warns.push(...nServer);
const word = x => x ? '同じ' : '違う';

/* ===== JS を作る ===== */
const s = x => `'${String(x).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const num = x => x == null ? '_' : String(x);
const pair = a => `[${a.map(x => x == null ? '_' : x).join(',')}]`;
const nutRow = n => `[${n.map(s).join(',')}]`;
const blocks = {
  N: [`const N=[${N.map(nutRow).join(',\n  ')}];`,
    '/* 画面に出す順(配列の並びは変えない。記録やAIの受け口が位置で値を持つため、増やすときは末尾に足す) */',
    `const GROUPS=[${nutrients.groups.map(([g, ids]) => `[${s(g)},[${ids}]]`).join(',')}];`,
    `const KEYN=[${nutrients.keyn}]; // 重点`,
    '/* いつも見る項目(今日の画面の上に出す栄養素の番号)のはじめの選び方 */',
    `const PINS=[${nutrients.pins}];`].join('\n'),
  STD: `const STD=[${nutrients.std.map(pair).join(',')}];`,
  FOODS: `const FOODS=[\n${foods.map(f => `[${s(f[0])},${s(f[1])},${f.slice(2).map(num).join(',')}]`).join(',\n')}\n];`,
  UNIT: `const UNIT={${Object.entries(unit).map(([k, u]) => `${s(k)}:[${s(u[0])},${u[1]}]`).join(',')}};`,
  ALIAS: `const ALIAS=[${alias.map(([a, b]) => `[${s(a)},${s(b)}]`).join(',')}];`,
  // FOODS と同じ並び。食品の区切りは |、1つの食品の読みの区切りは /(表では |)。
  // 名前をかなにそろえたものと同じ読みは、検索の役に立たないので入れない(大きさを減らす)
  YOMI: `const YOMI=${s(readings.map((y, i) => list(y).filter(x => app.kana(x) !== app.kana(foods[i][0])).join('/')).join('|'))}.split('|');`,
};
const summary = [
  `表: 食品 ${foods.length}(廃止をのぞく)、栄養素 ${N.length}、1食の量 ${Object.keys(unit).length}、言いかえ ${alias.length}`,
  `栄養素の並び: index.html と${word(nApp)}、server/mcp.ts と${word(!nServer.length)}`,
  dishSummary,
].filter(Boolean);
return { errors, warns, stale, summary, blocks, N, foods, unit, alias, rows: table.rows.filter(r => r['状態'] !== '廃止') };
}

/* ===== index.html の印の間を入れかえる ===== */
function apply(html, blocks) {
  const lines = html.split('\n');
  for (const [tag, body] of Object.entries(blocks)) {
    const find = mark => {
      const hit = lines.flatMap((l, i) => l.startsWith(`// ${mark}表から作る:${tag} `) || l === `// ${mark}表から作る:${tag}` ? [i] : []);
      if (hit.length !== 1) throw new Error(`index.html の印「// ${mark}表から作る:${tag}」が ${hit.length} 個あります(1個のはず)`);
      return hit[0];
    };
    const a = find('▼'), b = find('▲');
    if (b < a) throw new Error(`index.html の印の順が逆です: ${tag}`);
    lines.splice(a + 1, b - a - 1, ...body.split('\n'));
  }
  return lines.join('\n');
}

/* ===== 往復の確認: 作った「JS の文字」を読み直して、index.html の中身と1件ずつ比べる ===== */
function compare(blocks) {
  const app = L.loadApp();
  const ctx = vm.createContext({});
  vm.runInContext('var _=null;' + Object.values(blocks).join('\n').replace(/^const /gm, 'var '), ctx);
  const g = JSON.parse(vm.runInContext('JSON.stringify({FOODS,UNIT,ALIAS,N,GROUPS,KEYN,PINS,STD})', ctx));
  const bad = [];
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
  for (const k of ['N', 'GROUPS', 'KEYN', 'PINS', 'STD']) if (!same(g[k], app[k])) bad.push(`栄養素の ${k}: 表と index.html が違います`);
  console.log(`比べた数: 食品 ${app.FOODS.length}、栄養素のマス ${cells}(うち空欄 ${blanks})、1食の量 ${keys.size}、言いかえ ${app.ALIAS.length}`);
  return bad;
}

module.exports = { generate, apply, compare, readServerNutrients, serverDiff, INDEX };

/* ===== 直接動かしたとき ===== */
if (require.main === module) {
  const argv = process.argv.slice(2);
  const unknown = argv.filter(a => a !== '--check' && a !== '--write');
  if (unknown.length) { console.error('知らない指定です: ' + unknown.join(' ')); process.exit(1); }
  const r = generate();
  r.summary.forEach(x => console.log(x));
  for (const w of [...r.warns, ...r.stale].slice(0, 20)) console.log('警告: ' + w);
  if (r.warns.length + r.stale.length > 20) console.log(`警告: ほか ${r.warns.length + r.stale.length - 20} 件`);
  if (r.errors.length) { console.error(`エラー ${r.errors.length} 件\n  ${r.errors.slice(0, 30).join('\n  ')}`); process.exit(1); }
  console.log('点検: エラーなし');
  if (argv.includes('--write')) {
    if (r.stale.length) { console.error('書きこみません。料理の行は node tools/dishes.js --write で作り直してから、もう一度動かします。'); process.exit(1); }
    const html = fs.readFileSync(INDEX, 'utf8'), next = apply(html, r.blocks);
    if (next === html) console.log('index.html は変わりません');
    else { fs.writeFileSync(INDEX, next); console.log(`index.html の印の間を書きかえました(${Buffer.byteLength(html)} → ${Buffer.byteLength(next)} バイト)`); }
    require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'table.js')], { stdio: 'inherit' });
  }
  if (argv.includes('--check')) {
    const html = fs.readFileSync(INDEX, 'utf8');
    const bad = compare(r.blocks);
    if (apply(html, r.blocks) !== html) bad.push('index.html の印の間の文字が、表から作る中身と違います');
    if (bad.length || r.stale.length) { console.log(`不一致(FAIL): ${bad.length + r.stale.length} 件\n  ${[...bad, ...r.stale].slice(0, 20).join('\n  ')}`); process.exitCode = 1; }
    else console.log('一致(PASS): index.html の中身は、表から作ったものと同じです');
  }
}
