#!/usr/bin/env node
/* 成分表が「-」(測っていない)の所に、食品の表で 0 が入っているマスを見つけて、空欄にする道具。
   node tools/check_blanks.js --mext <フォルダ>          … 数を出すだけ(何も書きかえない)
   node tools/check_blanks.js --mext <フォルダ> --list   … 1マスずつも出す
   node tools/check_blanks.js --mext <フォルダ> --write  … データ/元/jp/foods.csv のそのマスを空欄にする
   <フォルダ> には、文部科学省の食品成分表(八訂 増補2023年)の本表と脂肪酸成分表編の Excel を置く。
   ファイル名は何でもよい(中の成分識別子で見分ける)。Excel はリポジトリに入れない。
   直したあとは node tools/dishes.js --write && node tools/build_foods.js --write。

   決まり:
   - 変えるのは「成分表が - で、表が 0」のマスだけ。0・Tr(微量)・(0)・(Tr)(推定)は変えない。
   - 列ごとの例外(ZERO_OK): 次の所は「-」でも 0 のまま。成分表の「-」を「入っていない」の意味として扱う。
     アルコール(alc)は全部の食品。食物繊維(fib)・ビタミンE(ve)・ビタミンB12(b12)は、分類が「飲み物・他」
     (記号 drink)の食品(ただし、0 と言い切れない物は、列ごとの一覧で外す)。
   - 出どころが「成分表」の食品だけ。成分表の食品番号は表に無いので、本表の数値がすべて合う行を相手にする。
     相手が2行以上あるときは、すべての行が「-」のマスだけ変える。
   - カロリー・たんぱく質・脂質・炭水化物は、当たっても変えずに知らせる(目安の計算に直接ひびくため)。
   - 飽和脂肪酸・n-3・n-6 は脂肪酸編の同じ食品番号の行を見る。行が無い食品は、数だけ知らせる。
   - 糖質は、単糖当量と差引き法の値の両方が「-」のときだけ変える(単糖当量が無ければ差引き法の値を使う決まりのため)。 */
'use strict';
const L = require('./foods_lib.js'), { fs, path, FILES } = L;
const zlib = require('zlib');

/* 栄養素の記号 → 成分表の成分識別子。本表と脂肪酸編 */
const MAIN = { kcal: 'ENERC_KCAL', p: 'PROT-', f: 'FAT-', c: 'CHOCDF-', ca: 'CA', mg: 'MG', fe: 'FE', zn: 'ZN', a: 'VITA_RAE', d: 'VITD', b1: 'THIA', b2: 'RIBF', b6: 'VITB6A', vc: 'VITC', fib: 'FIB-', salt: 'NACL_EQ', nia: 'NE', pa: 'PANTAC', bio: 'BIOT', fol: 'FOL', b12: 'VITB12', ve: 'TOCPHA', vk: 'VITK', pot: 'K', phos: 'P', iod: 'ID', se: 'SE', cu: 'CU', mn: 'MN', cr: 'CR', mo: 'MO', chol: 'CHOLE', alc: 'ALC' };
const FAT = { sat: 'FASAT', n3: 'FAPUN3', n6: 'FAPUN6' };
const SUG = ['CHOAVLM', 'CHOAVLDF-']; // 単糖当量、差引き法
const KEEP = ['kcal', 'p', 'f', 'c'];
/* 列ごとの例外(元はここだけ)。記号 → true(全部の食品)か、当てはめる分類。
   成分表が「-」でも「入っていない」と見て、0 のままにする */
const DRINK = {
  cat: 'drink', // categories.csv の記号
  // 分類は「飲み物・他」でも、液体の飲み物や調味料と違い 0 と言い切れないので、空欄にする物(番号)
  except: [
    'jp-0578', // インスタントコーヒー(粉)
    'jp-0604', // ミートソース
    'jp-0611', // わさび(練り)
    'jp-0678', // 粉末コーンスープ
    'jp-0683', // 粒マスタード
    'jp-0684', // おろしにんにく
  ],
};
// B12 は植物にはほぼ無いので、外すのは動物性の物、発酵した物、乳が入りうる物
const DRINK_B12 = {
  cat: 'drink',
  except: [
    'jp-0556', // 牛脂
    'jp-0579', // 缶コーヒー(加糖)
    'jp-0581', // ミルクココア(粉)
    'jp-0584', // 甘酒
    'jp-0604', // ミートソース
    'jp-0676', // 即席みそ汁(生みそ)
    'jp-0677', // 即席みそ汁(粉末)
    'jp-0678', // 粉末コーンスープ
  ],
};
const ZERO_OK = { alc: true, fib: DRINK, ve: DRINK, b12: DRINK_B12 };
/* who は {cat: 分類の記号, id: 番号} */
const zeroOk = (k, who) => { const z = ZERO_OK[k]; return z === true || (!!z && who.cat === z.cat && !z.except.includes(who.id)); };

/* ===== xlsx を読む(追加のインストールなし) ===== */
function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('xlsx(zip)として読めません');
  const files = new Map();
  for (let i = 0, p = buf.readUInt32LE(e + 16), n = buf.readUInt16LE(e + 10); i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), at = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    files.set(name, () => { const d = buf.subarray(start, start + size); return (method ? zlib.inflateRawSync(d) : d).toString('utf8'); });
    p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
// ふりがな(rPh)の中の文字は数えない
const texts = x => unxml([...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(m => m[1] || '').join(''));
/* 1枚目のシート(表全体)を、行ごとの {列の記号: 文字} にする */
function readSheet(file) {
  const z = unzip(fs.readFileSync(file));
  const get = n => { if (!z.has(n)) throw new Error(`${path.basename(file)}: ${n} がありません`); return z.get(n)(); };
  const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  return [...get('xl/worksheets/sheet1.xml').matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(row => {
    const out = {};
    for (const [, col, attr, body] of (row[1] || '').matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = body && body.match(/<v>([\s\S]*?)<\/v>/);
      if (v) out[col] = /t="s"/.test(attr) ? shared[+v[1]] : unxml(v[1]);
    }
    return out;
  });
}
/* 成分識別子の行を見つけて、食品番号 → {識別子: 文字} にする */
function readBook(rows) {
  const head = rows.find(r => Object.values(r).includes('成分識別子'));
  if (!head) return null;
  const cols = Object.entries(head).map(([col, id]) => [col, id.trim()]);
  const foods = new Map();
  for (const r of rows) if (/^\d{5}$/.test(r.B || '')) foods.set(r.B, Object.fromEntries(cols.map(([col, id]) => [id, (r[col] ?? '').trim()])));
  return { ids: new Set(cols.map(c => c[1])), foods };
}
function readMext(dir) {
  let main = null, fat = null;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.xlsx')).sort()) {
    const b = readBook(readSheet(path.join(dir, f)));
    if (!b) continue;
    if (b.ids.has('ENERC_KCAL')) main = b;
    else if (b.ids.has('FASAT')) fat = b;
  }
  if (!main || !fat) throw new Error(`${dir} に、本表と脂肪酸成分表編の Excel が必要です`);
  for (const [book, want] of [[main, [...Object.values(MAIN), ...SUG]], [fat, Object.values(FAT)]])
    for (const id of want) if (!book.ids.has(id)) throw new Error('成分表に成分識別子がありません: ' + id);
  return { main: main.foods, fat: fat.foods };
}

/* ===== 照らし合わせ ===== */
const unmeasured = s => s === '-';
/* 成分表の文字 → 数。「-」と空は null(数なし)、Tr は 0、かっこ(推定)は中の数 */
function num(s) {
  const t = String(s ?? '').replace(/[()†*]/g, '').trim();
  if (t === '' || t === '-') return null;
  if (t === 'Tr') return 0;
  return Number(t);
}
/* 表の値 x(空欄は null)が、成分表の文字 s と食い違わないか */
function agrees(x, s) {
  if (x == null) return true;
  const v = num(s);
  return v == null ? x === 0 : Math.abs(v - x) < 1e-9;
}
/* 1食品分。food は {記号: 数か null}、who は {cat, id}(例外を当てはめるため)。返すのは、空欄にする記号と、直さずに知らせる物 */
function judge(food, main, fat, who = {}) {
  const rows = [...main].filter(([, m]) => Object.entries(MAIN).every(([k, id]) => agrees(food[k], m[id]))).map(([no, m]) => ({ no, m }));
  if (!rows.length) return { matched: [], blank: [], kept: [], noFat: [], marks: [] };
  const blank = [], kept = [], noFat = [];
  const put = (k, all, some) => {
    if (food[k] !== 0 || zeroOk(k, who)) return;
    if (all) (KEEP.includes(k) ? kept : blank).push(k);
    else if (some) kept.push(k);
  };
  for (const [k, id] of Object.entries(MAIN)) put(k, rows.every(r => unmeasured(r.m[id])), rows.some(r => unmeasured(r.m[id])));
  // 0 のうち、成分表が Tr や(推定)のもの。決まりが無いので変えず、数だけ出す(相手の1行目で見る)
  const marks = [];
  for (const [k, id] of [...Object.entries(MAIN), ...Object.entries(FAT)]) {
    const s = String((k in MAIN ? rows[0].m : fat.get(rows[0].no) || {})[id] ?? '');
    if (food[k] === 0 && /^(Tr|\(Tr\)|\(0\))$/.test(s)) marks.push(s);
  }
  const sugNone = r => SUG.every(id => unmeasured(r.m[id]));
  put('sug', rows.every(sugNone), rows.some(sugNone));
  // 脂肪酸編は、同じ番号の行があり、ほかの脂肪酸の値が食い違わないときだけ信じる
  const fats = rows.map(r => fat.get(r.no));
  const sure = fats.every(x => x && Object.entries(FAT).every(([k, id]) => agrees(food[k], x[id])));
  for (const [k, id] of Object.entries(FAT)) {
    if (food[k] !== 0) continue;
    if (sure) put(k, fats.every(x => unmeasured(x[id])), fats.some(x => unmeasured(x[id])));
    else noFat.push(k);
  }
  return { matched: rows.map(r => r.no), blank, kept, noFat, marks };
}

module.exports = { num, agrees, judge, readSheet, readBook, MAIN, FAT, SUG, ZERO_OK };
if (require.main !== module) return;

const argv = process.argv.slice(2), at = argv.indexOf('--mext');
const dir = at >= 0 ? argv.splice(at, 2)[1] : null;
const unknown = argv.filter(a => !['--check', '--write', '--list'].includes(a));
if (!dir || unknown.length || (argv.includes('--check') && argv.includes('--write'))) {
  console.error('使い方: node tools/check_blanks.js --mext <Excel のフォルダ> [--check|--write] [--list]');
  process.exit(1);
}
const { main, fat } = readMext(dir);
const table = L.readTable(FILES.foods);
const N = L.readTable(FILES.nutrients).rows.sort((a, b) => Number(a['順番']) - Number(b['順番'])).map(r => [r['記号'], r['名前'], r['単位']]);
const targets = table.rows.filter(r => r['状態'] !== '廃止' && r['出どころ'] === '成分表');
const cats = new Map(L.readTable(FILES.categories).rows.map(r => [r['表の分類'], r['記号']]));
const counts = () => Object.fromEntries(N.map(n => [n[0], 0]));
const sum = { blank: counts(), kept: counts(), noFat: counts() };
const unmatched = [], cells = [], marks = {};
let matched = 0, several = 0, foods = 0;
for (const r of targets) {
  const food = Object.fromEntries(N.map(n => { const s = r[L.nutHeader(n)].trim(); return [n[0], s === '' ? null : Number(s)]; }));
  const j = judge(food, main, fat, { cat: cats.get(r['分類']), id: r['番号'] });
  if (!j.matched.length) { unmatched.push(r['名前']); continue; }
  matched++;
  for (const m of j.marks) marks[m] = (marks[m] || 0) + 1;
  if (j.matched.length > 1) several++;
  if (j.blank.length) foods++;
  for (const key of ['blank', 'kept', 'noFat']) for (const k of j[key]) sum[key][k]++;
  for (const k of j.blank) cells.push({ r, k, no: j.matched.join('/') });
  for (const k of j.kept) console.log(`直さない: ${r['名前']}(${j.matched.join('/')})の ${k} は、相手の行で「-」とそうでないものがあるか、目安に使う値です`);
}
const show = o => N.filter(n => o[n[0]]).map(n => `  ${n[0]}\t${n[1]}\t${o[n[0]]}`).join('\n') || '  なし';
const total = o => Object.values(o).reduce((a, b) => a + b, 0);
console.log(`出どころが成分表の食品 ${targets.length}品。本表の行と合った ${matched}品(相手が2行以上 ${several}品)、合わなかった ${unmatched.length}品`);
console.log(`「-」に 0 が入っているマス: ${total(sum.blank)}(${foods}品)\n${show(sum.blank)}`);
console.log(`直さないマス(相手の行が割れる、または目安に使う値): ${total(sum.kept)}\n${show(sum.kept)}`);
console.log(`脂肪酸編で確かめられない 0(直さない): ${total(sum.noFat)}\n${show(sum.noFat)}`);
console.log(`0 のまま(成分表が Tr・推定。決まりが無いので変えない): ${Object.entries(marks).map(([k, n]) => `${k} ${n}`).join('、') || 'なし'}`);
console.log(`合わなかった食品(直さない): ${unmatched.join('、')}`);
if (argv.includes('--list')) for (const c of cells) console.log(`${c.r['番号']}\t${c.r['名前']}\t${c.k}\t${c.no}`);
if (argv.includes('--write')) {
  const head = new Map(N.map(n => [n[0], L.nutHeader(n)]));
  for (const c of cells) c.r[head.get(c.k)] = '';
  L.writeCsv(FILES.foods, [table.head, ...table.rows.map(r => table.head.map(h => r[h]))]);
  console.log(`${cells.length} マスを空欄にしました。続けて node tools/dishes.js --write && node tools/build_foods.js --write`);
}
