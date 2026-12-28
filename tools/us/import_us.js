#!/usr/bin/env node
/* build_us.py の結果(us_foods_core.json)を、日本と同じ形の表 データ/元/us/foods.csv にする道具。最初の取りこみと、作り直し用。
   node tools/us/import_us.js [--in <json>] [--out <フォルダ>] [--overwrite]
   取りこんだあとは CSV が元。表を手で直したあとに --overwrite すると、直した分は消える(だから指定が要る)。
   ただし番号は記録の鍵なので、作り直しても変えない(くわしくは tools/us/README.md の「Rebuilding the CSV」):
   - 同じ食品は「成分表番号」(FDC の番号。変わっていたら、メモの FNDDS 名)で合わせて、前の番号を使う。
   - 新しい食品は、表と ids.lock で使った一番大きい番号の次。消えた食品は行を残して「状態」を 廃止 にする。
   - 名前が変わったら「前の名前」に足す。
   どの食品か決められないときや、できる表が点検を通らないときは、何も書かずに止まる。
   控え(ids.lock)は <フォルダ> の1つ上のものを読むだけ。書くのは build_foods.js --write。
   アプリの列と定義が違って、そのまま移せない値は空欄にする(理由は データの決まり.md の「アメリカの表の数値」)。 */
'use strict';
const L = require('../foods_lib.js'), { fs, path } = L;
const B = require('../build_foods.js');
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
const fresh = d.foods.map(f => {
  const portions = [f.def, ...f.p.filter(p => p[0] !== f.def[0] || p[1] !== f.def[1])].filter(p => p[1] > 0); // 0g の量(甘味料の錠剤など)は移さない
  const memo = [`FNDDS: ${f.d}`];
  if (f.tsug != null) memo.push(`総糖類 ${f.tsug}g`);
  if (f.v[nia] != null) memo.push(`ナイアシン(当量でない) ${f.v[nia]}mg`);
  if (f.sr) memo.push(`SR Legacy から: ${f.sr.join(' ')}`);
  const fixed = {
    '名前': f.n, '分類': d.cats[f.c],
    '1食の量': portions.map(p => `${p[0]}=${p[1]}`).join('|'),
    '出どころ': 'USDA FNDDS 2024-10-31' + (f.sr ? ' + SR Legacy 2018-04' : ''),
    '成分表番号': String(f.id), '確認': '未確認', 'メモ': memo.join('; '),
  };
  return { ...Object.fromEntries(L.FIXED.map(h => [h, fixed[h] ?? ''])), ...Object.fromEntries(N.map((n, j) => [L.nutHeader(n), BLANK.includes(n[0]) ? '' : String(f.v[j] ?? '')])) };
});
/* ===== 今の表と合わせて、番号を引きつぐ ===== */
function stop(lines) {
  console.error(`止めました。何も書いていません。\n  ${lines.slice(0, 20).join('\n  ')}${lines.length > 20 ? `\n  ほか ${lines.length - 20} 件` : ''}`);
  process.exit(1);
}
const head = [...L.FIXED, ...N.map(L.nutHeader)];
const old = fs.existsSync(file) ? L.readTable(file).rows : [];
const lockText = B.readLock(path.join(out, '..', 'ids.lock'));
const locked = lockText.split('\n').filter(l => l.startsWith('us-')).map(l => l.split('\t')[0]);
const oldIds = new Set(old.map(r => r['番号']));
const broken = [
  ...old.filter(r => !/^us-\d{4,}$/.test(r['番号'])).map(r => `今の表の ${r.line}行目: 番号の形が us-0001 ではありません「${r['番号']}」`),
  ...old.filter((r, i) => old.findIndex(x => x['番号'] === r['番号']) !== i).map(r => `今の表の ${r.line}行目: 番号 ${r['番号']} が2行あります`),
  // 表が無い・行が消えたまま作ると、使った番号がほかの食品に渡る
  ...locked.filter(id => !oldIds.has(id)).map(id => `ids.lock の ${id} が今の表にありません。先に表を戻します(git で戻せます)`),
  ...d.foods.filter(f => !f.id).map(f => `成分表番号の無い食品があります: ${f.n}`),
];
if (broken.length) stop(broken);

const code = r => r['成分表番号'];
const fndds = r => (r['メモ'].match(/^FNDDS: (.*?)(?:; (?:総糖類 |ナイアシン\(当量でない\) |SR Legacy から: )|$)/) || [])[1] || '';
const match = new Map(); // 新しい行 → 今の行
const used = new Set();
const unsure = [];
const pair = (n, o) => { match.set(n, o); used.add(o); };
const group = (rows, key) => rows.reduce((m, r) => key(r) ? m.set(key(r), [...(m.get(key(r)) || []), r]) : m, new Map());
const label = r => `${r['番号'] ? r['番号'] + ' ' : ''}${r['名前']}(成分表番号 ${code(r)}、FNDDS: ${fndds(r)})`;
const giveUp = (why, news, olds) => unsure.push(`${why}: 新しい側 ${news.map(label).join(' / ')} ⇔ 今の側 ${olds.map(label).join(' / ')}`);

// 成分表番号も FNDDS 名も同じ行が2つあると、どちらがどの番号か分からない
const twice = [...group(fresh, n => `${code(n)}\t${fndds(n)}`).values()].filter(a => a.length > 1);
if (twice.length) stop(twice.map(a => `成分表番号も FNDDS 名も同じ食品が2つあります: ${a.map(label).join(' / ')}`));

// 1) 成分表番号で合わせる。番号が重なっているときは FNDDS 名も使う
const oldByCode = group(old, code);
for (const [c, news] of group(fresh, code)) {
  const olds = oldByCode.get(c) || [];
  if (news.length === 1 && olds.length === 1) { pair(news[0], olds[0]); continue; }
  for (const n of news) {
    const same = olds.filter(o => fndds(o) === fndds(n));
    if (news.filter(x => fndds(x) === fndds(n)).length === 1 && same.length === 1) pair(n, same[0]);
  }
  const restN = news.filter(n => !match.has(n)), restO = olds.filter(o => !used.has(o));
  if (restN.length && restO.length) giveUp('成分表番号が重なっていて、どれがどれか決められません', restN, restO);
}
if (unsure.length) stop(unsure);

// 2) 成分表番号が変わった食品(版が変わると起きうる)は、FNDDS 名で合わせる
const restOld = group(old.filter(o => !used.has(o)), fndds);
for (const [name, news] of group(fresh.filter(n => !match.has(n)), fndds)) {
  const olds = restOld.get(name) || [];
  if (news.length === 1 && olds.length === 1) pair(news[0], olds[0]);
  else if (olds.length) giveUp('同じ FNDDS 名が複数あって決められません', news, olds);
}
// 3) 成分表番号も FNDDS 名も違うのに名前だけ同じなら、同じ食品かは人が決める
for (const n of fresh.filter(n => !match.has(n))) {
  const olds = old.filter(o => !used.has(o) && o['状態'] !== '廃止' && o['名前'] === n['名前']);
  if (olds.length) giveUp('名前は同じですが、成分表番号も FNDDS 名も違います(同じ食品なら今の表の「成分表番号」を新しい番号に直す。別の食品なら名前を変える)', [n], olds);
}
if (unsure.length) stop(unsure);

/* 今の行の並びはそのまま。新しい食品は後ろに足し、消えた食品は中身を残して廃止にする */
const byOld = new Map([...match].map(([n, o]) => [o, n]));
const list = s => s ? s.split('|').map(x => x.trim()).filter(Boolean) : [];
const kept = old.map(o => {
  const n = byOld.get(o);
  if (!n) return { ...o, '状態': '廃止' };
  const before = [...list(o['前の名前']), ...(o['名前'] !== n['名前'] ? [o['名前']] : [])];
  return { ...n, '番号': o['番号'], '言いかえ': o['言いかえ'], 'グループ': o['グループ'] || '', '代表': o['代表'] || '', '見せる栄養素': o['見せる栄養素'] || '', '前の名前': [...new Set(before)].filter(x => x !== n['名前']).join('|') };
});
let last = Math.max(0, ...[...oldIds, ...locked].map(id => Number(id.slice(3))));
const added = fresh.filter(n => !match.has(n)).map(n => ({ ...n, '番号': `us-${String(++last).padStart(4, '0')}` }));
const rows = [...kept, ...added];

/* 別の場所に一度書いて点検し、通ったときだけ置きかえる */
fs.mkdirSync(out, { recursive: true });
const tmp = file + '.tmp';
L.writeCsv(tmp, [head, ...rows.map(r => head.map(h => r[h] ?? ''))]);
let errors;
try {
  const checked = B.generateRegion('us', tmp);
  B.checkLock('us', checked.table.rows, lockText, errors = checked.errors);
} catch (e) { errors = [e.message]; }
if (errors.length) { fs.rmSync(tmp); stop(errors); }
fs.renameSync(tmp, file);
const words = path.join(out, 'words.csv');
if (!fs.existsSync(words)) L.writeCsv(words, [['打つ言葉', '言いかえ先', '役目']]);
const retired = kept.filter(r => r['状態'] === '廃止').length;
console.log(`${file}: ${rows.length - retired}品(引きつぎ ${match.size}、新しい番号 ${added.length}、廃止 ${retired})`);
if (old.length) console.log('番号の控えは node tools/build_foods.js --write で書き足します');
