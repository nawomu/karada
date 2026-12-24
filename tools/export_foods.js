#!/usr/bin/env node
/* いま index.html にあるデータを、元の表(データ/元/)に写す道具。切り替え(段階3の残り)までの間だけ使う。
   node tools/export_foods.js            … 表がまだ無いときに作る(あれば何もしないで止まる)
   node tools/export_foods.js --refresh  … index.html の新しい内容で作り直す。番号・読み・成分表番号・確認・状態・メモは名前で引きつぐ
   切り替えた後は表が元になるので、この道具は使わない(表を index.html の内容で上書きしてしまう)。 */
'use strict';
const L = require('./foods_lib.js'), { fs, path, vm, ROOT, FILES } = L;

const refresh = process.argv.includes('--refresh');
if (fs.existsSync(FILES.foods) && !refresh) { console.error('データ/元/foods.csv はもうあります。index.html の内容で作り直すときは --refresh を付けてください。'); process.exit(1); }
const old = fs.existsSync(FILES.foods) ? L.readTable(FILES.foods).rows : [];
const prev = new Map(old.map(r => [r['名前'], r]));

const app = L.loadApp(), { N, FOODS, UNIT, ALIAS, kana } = app;

// 料理: dishes.js の表の名前と、それより前からある料理の控え(recipes.json)
const dctx = vm.createContext({});
const dsrc = fs.readFileSync(path.join(ROOT, 'tools', 'dishes.js'), 'utf8');
const a = dsrc.indexOf('const R = [');
vm.runInContext("var D='料理',S='おかず・菓子',Q='飲み物・他';" + dsrc.slice(a, dsrc.indexOf('\n];', a) + 3).replace(/^const /, 'var '), dctx);
const byDishes = new Set(Array.from(dctx.R, r => r[0]));
const recipes = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'recipes.json'), 'utf8')).map(r => r.name));

// 成分表の食品番号は、プロジェクトの中で確かに分かるものだけ
const KNOWN = { '春巻き': { no: '18056', source: 'その他', memo: '成分表18056のkcal(221)は内訳と合わないため、内訳から計算し直した値' } };

// 読み: 名前がかな(と記号)だけのときに限り、ひらがなにして入れる。漢字・英字・数字があれば空欄
const KANA_ONLY = /^[\u3041-\u3096\u30a1-\u30f6ー・、()() *]+$/;
const yomi = name => KANA_ONLY.test(name) ? name.replace(/\*/g, '').replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).trim() : '';

// 言いかえ: 行き先がちょうど1つの食品の名前で、ほかの食品の名前には含まれないものは、その食品の行に。残りは言葉の表(words.csv)に
const names = FOODS.map(f => f[0]);
const own = new Map(), words = [];
for (const [from, to] of ALIAS) {
  const hit = names.filter(n => kana(n).includes(kana(to)));
  if (hit.length === 1 && hit[0] === to) own.set(to, [...(own.get(to) || []), from]);
  else words.push([from, to]);
}

const bad = [...names, ...ALIAS.flat(), ...Object.values(UNIT).map(u => u[0])].filter(s => /[|=]/.test(s));
if (bad.length) throw new Error('区切りの字(| =)を含む言葉があります: ' + bad.join(' '));
const orphan = Object.keys(UNIT).filter(k => !names.includes(k));
if (orphan.length) throw new Error('食品の表に無い名前の1食の量があります: ' + orphan.join(' '));
if (app.lengths.some(n => n !== N.length + 2)) console.log(`注意: 列の数が ${N.length + 2} でない行が ${app.lengths.filter(n => n !== N.length + 2).length} 行あります`);

let next = Math.max(0, ...old.map(r => Number(r['番号'].replace(/^jp-/, '')) || 0));
const rows = FOODS.map(f => {
  const [name, cat] = f, p = prev.get(name) || {}, k = KNOWN[name] || {};
  const source = k.source || (byDishes.has(name) || recipes.has(name) ? '料理の足し合わせ' : name.includes('*') ? 'その他' : '成分表');
  // 1食の量の2つめより後は index.html に無いので、表にあったものを残す
  const more = (p['1食の量'] || '').split('|').slice(1);
  return [
    p['番号'] || `jp-${String(++next).padStart(4, '0')}`, name, p['読み'] || yomi(name), cat,
    UNIT[name] ? [`${UNIT[name][0]}=${UNIT[name][1]}`, ...more].join('|') : '',
    (own.get(name) || []).join('|'), source, p['成分表番号'] || k.no || '',
    byDishes.has(name) ? 'dishes.js' : recipes.has(name) ? 'recipes.json(控え)' : '',
    p['確認'] || '未確認', p['状態'] || '', p['メモ'] || k.memo || '',
    ...N.map((_, j) => f[j + 2] == null ? '' : String(f[j + 2])),
  ];
});
// 番号を二度使わないように、index.html から消えた食品は「廃止」の行として残す
const gone = old.filter(r => !names.includes(r['名前']));
const head = [...L.FIXED, ...N.map(L.nutHeader)];
for (const r of gone) rows.push(head.map(h => h === '状態' ? '廃止' : r[h] ?? ''));

fs.mkdirSync(L.SRC, { recursive: true });
L.writeCsv(FILES.foods, [head, ...rows]);
L.writeCsv(FILES.nutrients, [['記号', '名前', '単位', '順番'], ...N.map((n, i) => [...n, i + 1])]);
L.writeCsv(FILES.words, [['打つ言葉', '言いかえ先'], ...words]);

const col = h => head.indexOf(h), live = rows.slice(0, FOODS.length);
const count = fn => live.filter(fn).length;
console.log(`食品 ${live.length} 行、栄養素 ${N.length}、食品の行の言いかえ ${ALIAS.length - words.length}、言葉の言いかえ ${words.length}`);
console.log(`読み: 入れた ${count(r => r[col('読み')])}、空欄 ${count(r => !r[col('読み')])}`);
console.log(`成分表番号: 入れた ${count(r => r[col('成分表番号')])}、空欄 ${count(r => !r[col('成分表番号')])}(うち出どころが成分表で空欄 ${count(r => r[col('出どころ')] === '成分表' && !r[col('成分表番号')])})`);
console.log('出どころ:', live.reduce((m, r) => (m[r[col('出どころ')]] = (m[r[col('出どころ')]] || 0) + 1, m), {}), '/ dishes.js が作る行:', count(r => r[col('作り方')] === 'dishes.js'));
if (gone.length) console.log('廃止にした行:', gone.map(r => r['名前']).join('、'));
