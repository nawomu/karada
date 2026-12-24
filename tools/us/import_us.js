#!/usr/bin/env node
/* build_us.py の結果(us_foods_core.json)を、日本と同じ形の表 データ/元/us/foods.csv にする道具。最初の取りこみ用。
   node tools/us/import_us.js [--in <json>] [--out <フォルダ>] [--overwrite]
   取りこんだあとは CSV が元。表を手で直したあとに --overwrite すると、直した分は消える(だから指定が要る)。
   アプリの列と定義が違って、そのまま移せない値は空欄にする(理由は データの決まり.md の「アメリカの表の数値」)。 */
'use strict';
const L = require('../foods_lib.js'), { fs, path } = L;
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const input = arg('--in', path.join(__dirname, 'us_foods_core.json'));
const out = arg('--out', path.join(L.SRC, 'us'));
const file = path.join(out, 'foods.csv');
if (fs.existsSync(file) && !process.argv.includes('--overwrite')) { console.error(`${file} はもうあります。元は CSV です。作り直すなら --overwrite を付けます`); process.exit(1); }

const N = L.readTable(L.FILES.nutrients).rows.sort((a, b) => Number(a['順番']) - Number(b['順番'])).map(r => [r['記号'], r['名前'], r['単位']]);
const d = JSON.parse(fs.readFileSync(input, 'utf8'));
if (JSON.stringify(d.keys) !== JSON.stringify(N.map(n => n[0]))) { console.error('栄養素の並びが nutrients.csv と違います。build_us.py の KEYS を直してください'); process.exit(1); }

// ナイアシン: アプリの列はナイアシン当量(mgNE)、アメリカはナイアシンだけ。糖質: アプリは利用可能炭水化物、試作は「炭水化物-食物繊維」
const BLANK = ['nia', 'sug'];
const nia = d.keys.indexOf('nia');
const rows = d.foods.map((f, i) => {
  const portions = [f.def, ...f.p.filter(p => p[0] !== f.def[0] || p[1] !== f.def[1])].filter(p => p[1] > 0); // 0g の量(甘味料の錠剤など)は移さない
  const memo = [`FNDDS: ${f.d}`];
  if (f.tsug != null) memo.push(`総糖類 ${f.tsug}g`);
  if (f.v[nia] != null) memo.push(`ナイアシン(当量でない) ${f.v[nia]}mg`);
  if (f.sr) memo.push(`SR Legacy から: ${f.sr.join(' ')}`);
  const fixed = {
    '番号': `us-${String(i + 1).padStart(4, '0')}`, '名前': f.n, '分類': d.cats[f.c],
    '1食の量': portions.map(p => `${p[0]}=${p[1]}`).join('|'),
    '出どころ': 'USDA FNDDS 2024-10-31' + (f.sr ? ' + SR Legacy 2018-04' : ''),
    '成分表番号': f.id, '確認': '未確認', 'メモ': memo.join('; '),
  };
  return [...L.FIXED.map(h => fixed[h] ?? ''), ...N.map((n, j) => BLANK.includes(n[0]) ? '' : f.v[j] ?? '')];
});
fs.mkdirSync(out, { recursive: true });
L.writeCsv(file, [[...L.FIXED, ...N.map(L.nutHeader)], ...rows]);
const words = path.join(out, 'words.csv');
if (!fs.existsSync(words)) L.writeCsv(words, [['打つ言葉', '言いかえ先']]);
console.log(`${file}: ${rows.length}品`);
