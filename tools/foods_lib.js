/* build_foods.js と dishes.js が共通で使う部品(CSV の読み書き、index.html からの読み出し)。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), SRC = path.join(ROOT, 'データ', '元');

// 国(地域)ごとの表は データ/元/<地域>/ に置く。フォルダ名がそのまま番号の頭(jp-0001、us-0001)になる。
// 栄養素の表 nutrients.csv は全部の地域で1つ
const regionFiles = id => ({ id, foods: path.join(SRC, id, 'foods.csv'), words: path.join(SRC, id, 'words.csv'), starters: path.join(SRC, id, 'starters.csv'), categories: path.join(SRC, id, 'categories.csv'), builds: path.join(SRC, id, 'builds.csv'), parts: path.join(SRC, id, 'parts.csv') });
const regions = () => fs.readdirSync(SRC, { withFileTypes: true }).filter(d => d.isDirectory() && /^[a-z]{2}$/.test(d.name)).map(d => d.name).sort();
const APP_REGION = 'jp'; // いま index.html に入っている地域
const FILES = { nutrients: path.join(SRC, 'nutrients.csv'), targets: path.join(SRC, APP_REGION, 'targets.csv'), starters: path.join(SRC, APP_REGION, 'starters.csv'), lock: path.join(SRC, 'ids.lock'), ui: path.join(SRC, 'ui.csv'), categories: path.join(SRC, APP_REGION, 'categories.csv'), ...regionFiles(APP_REGION) };

// foods.csv の、栄養素より前の列。栄養素の列は「記号:名前(単位)」で、nutrients.csv の順にならぶ
const FIXED = ['番号', '名前', '前の名前', '読み', '分類', 'グループ', '代表', '1食の量', '重さ', '食べない所', '言いかえ', '出どころ', '成分表番号', '作り方', '確認', '状態', '公式ページ', 'メモ'];
const nutHeader = n => `${n[0]}:${n[1]}(${n[2]})`;

/* ===== CSV ===== */
const q = x => { const s = x == null ? '' : String(x); return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const writeCsv = (file, table) => fs.writeFileSync(file, '\ufeff' + table.map(r => r.map(q).join(',')).join('\r\n') + '\r\n');
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false, line = 1, start = 1;
  // line は、その行がファイルの何行目から始まるか(エラーで知らせる用。列には数えない)
  const push = () => rows.push(Object.defineProperty(row, 'line', { value: start }));
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') { i++; line++; }
      row.push(cell); push(); row = []; cell = ''; start = line;
    } else cell += c;
  }
  if (quoted) throw new Error('CSV の引用符が閉じていません');
  if (cell !== '' || row.length) { row.push(cell); push(); }
  return rows.filter(r => r.some(x => x !== ''));
}
// 見出しの名前で引ける形にして読む(Excel で列を入れかえても読める)。
// 列の数が見出しと違う行は止める(文の中のコンマを " で囲み忘れると、黙って途中で切れるため)
function readTable(file) {
  const [head, ...body] = parseCsv(fs.readFileSync(file, 'utf8'));
  const bad = body.filter(r => r.length !== head.length);
  if (bad.length) throw new Error(bad.map(r => `${path.relative(ROOT, file)} ${r.line}行目(${head[0]}=${r[0]}): 列の数が見出しと違います(見出し ${head.length} 列、この行 ${r.length} 列)。コンマを含む文は " で囲みます`).join('\n'));
  return { head, rows: body.map(r => ({ line: r.line, ...Object.fromEntries(head.map((h, j) => [h, r[j] ?? ''])) })) };
}

/* ===== index.html からの読み出し(読むだけ) ===== */
const compiles = c => { try { new vm.Script(c); return true; } catch (e) { return false; } };
function cut(src, head, end) {
  const a = src.indexOf(head);
  if (a < 0) throw new Error(`index.html に目印が見つかりません: ${head}`);
  for (let b = src.indexOf(end, a); b >= 0; b = src.indexOf(end, b + 1)) {
    const c = src.slice(a, b + 1);
    if (compiles(c)) return c;
  }
  throw new Error(`index.html から読み出せません: ${head}`);
}
function loadApp() {
  const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
  const ctx = vm.createContext({});
  const run = c => vm.runInContext(c.replace(/^const /, 'var '), ctx);
  for (const h of ['const WORDS={', 'const N=[', 'const _=null', 'const GROUPS=', 'const KEYN=', 'const PINS=', 'const STD=[', 'const REF={', 'const FOODS=[', 'const FID=[', 'const OLDNAME={', 'const START=[', 'const BUILDS=[', 'const UNIT={', 'const UNIT2={']) run(cut(src, h, ';'));
  for (const h of ['const kana=', 'const KANAS=', 'const ALIAS=[']) run(cut(src, h, ';'));
  run(cut(src, 'const SPELL=', ';')); run(cut(src, 'const subLines=', ';'));
  run(cut(src, 'function qForms(', '}'));
  // vm の中の配列は別の世界の物なので、ふつうの物に写して返す
  const get = c => JSON.parse(vm.runInContext(`JSON.stringify(${c})`, ctx));
  return {
    WORDS: get('WORDS'), N: get('N'), GROUPS: get('GROUPS'), KEYN: get('KEYN'), PINS: get('PINS'), STD: get('STD'), REF: get('REF'), FOODS: get('FOODS'), FID: get('FID'), OLDNAME: get('OLDNAME'), BUILDS: get('BUILDS'), UNIT: get('UNIT'), UNIT2: get('UNIT2'), START: get('START'), ALIAS: get('ALIAS'),
    lengths: vm.runInContext('FOODS.map(f=>f.length)', ctx).slice(),
    kana: vm.runInContext('kana', ctx),
    subLines: s => Array.from(vm.runInContext('subLines', ctx)(s)), // ロゴの下の字の分け方
    // 渡した言いかえの表で、打った言葉の候補を作る(アプリの qForms そのもの)
    forms: (alias, word) => { ctx.ALIAS2 = alias; return Array.from(vm.runInContext(`ALIAS=ALIAS2;SPELL=ALIAS.filter(x=>x[2]===3).map(([a,b])=>[kana(a),kana(b)]);qForms(${JSON.stringify(word)})`, ctx), a => Array.from(a)); },
  };
}

module.exports = { fs, path, vm, ROOT, SRC, FILES, FIXED, APP_REGION, regions, regionFiles, nutHeader, writeCsv, parseCsv, readTable, loadApp };
