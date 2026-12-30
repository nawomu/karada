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
const FIXED = ['番号', '名前', '前の名前', '読み', '分類', '種別', '売り場', '素材', '加工', '味つけ', 'グループ', '代表', '食材例', '会社', 'もとの食品', '1食の量', '重さ', '食べない所', '汁の塩分', '見せる栄養素', '言いかえ', '出どころ', '成分表番号', '作り方', '確認', '状態', '公式ページ', 'メモ'];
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
  run((src.match(/\nconst ZN=\{[\s\S]*?\};\n/) || ['', ''])[0].trim() || 'var ZN={}'); // ネタの中に「;」があっても切れないように、終わりの印で切る
  for (const h of ['const kana=', 'const KANAS=', 'const ALIAS=[']) run(cut(src, h, ';'));
  run(cut(src, 'const SPELL=', ';')); run(cut(src, 'const subLines=', ';'));
  run(cut(src, 'function qForms(', '}'));
  // 会社の商品(foods-jp-co.js)も、アプリと同じようにつなぐ
  const coText = path.join(ROOT, 'foods-jp-co.js');
  if (fs.existsSync(coText)) {
    vm.runInContext(fs.readFileSync(coText, 'utf8'), ctx);
    for (const h of ['const COV=', 'const CO=', 'const coJoin=']) run(cut(src, h, ';'));
    for (const k of ['FOODS', 'FID', 'UNIT', 'UNIT2', 'ALIAS']) vm.runInContext(`coJoin(${k},'${k}')`, ctx);
  }
  // vm の中の配列は別の世界の物なので、ふつうの物に写して返す
  let lastAlias = null; const formsOf = new Map();
  const get = c => JSON.parse(vm.runInContext(`JSON.stringify(${c})`, ctx));
  return {
    ZN: get('ZN'), WORDS: get('WORDS'), N: get('N'), GROUPS: get('GROUPS'), KEYN: get('KEYN'), PINS: get('PINS'), STD: get('STD'), REF: get('REF'), FOODS: get('FOODS'), FID: get('FID'), OLDNAME: get('OLDNAME'), BUILDS: get('BUILDS'), UNIT: get('UNIT'), UNIT2: get('UNIT2'), START: get('START'), ALIAS: get('ALIAS'),
    lengths: vm.runInContext('FOODS.map(f=>f.length)', ctx).slice(),
    kana: vm.runInContext('kana', ctx),
    subLines: s => Array.from(vm.runInContext('subLines', ctx)(s)), // ロゴの下の字の分け方
    // 渡した言いかえの表で、打った言葉の候補を作る(アプリの qForms そのもの)
    forms: (alias, word) => {
      if (alias !== lastAlias) { // 表の下ごしらえは、表が変わった時だけ。同じ字のかなは覚えておく(言いかえは1万語近く、毎回やり直すと3分かかる)
        lastAlias = alias; formsOf.clear(); ctx.ALIAS2 = alias;
        vm.runInContext('var KANA0=KANA0||kana;{const m=new Map();kana=x=>{let y=m.get(x);if(y===undefined)m.set(x,y=KANA0(x));return y}};ALIAS=ALIAS2;SPELL=ALIAS.filter(x=>x[2]===3).map(([a,b])=>[kana(a),kana(b)])', ctx);
      }
      if (!formsOf.has(word)) { ctx.WORD2 = word; formsOf.set(word, Array.from(vm.runInContext('qForms(WORD2)', ctx), a => Array.from(a))); }
      return formsOf.get(word);
    },
  };
}

// 種別 = 会社によって中身が違う物か。売り場 = スーパーのどこにあるか(料理と外食は空欄)。どちらも言葉の元はここ1か所
const KINDS = ['生鮮・素材', '加工食品', '料理', '郷土料理', '外食'];   // 郷土料理 = 各地の料理。さがす時は、ふつうの食品の後ろに出す
const SHOPS = ['野菜', '果物', '魚', '肉', '卵', '牛乳・チーズ・ヨーグルト', '豆腐・納豆・練り物', 'ハム・ソーセージ', '惣菜・弁当', '漬物・つくだ煮', 'パン', '米・もち', 'めん', '缶詰・びん詰', 'レトルト・スープ', '冷凍食品', 'アイス', '乾物・粉', '調味料・油', 'お菓子', '飲み物', 'お酒', '健康食品'];
// 素材 = 名前に出ている主な材料(いくつでも)/加工 = 保存のしかた・形(1つ)/味つけ = 魚や肉のおかずの味(1つ)。付ける規則は food_tags.py
const MATERIALS = ['さば', 'いわし', 'さんま', '鮭', 'まぐろ', 'かつお', 'あじ', 'ぶり', 'たら', 'ほっけ', 'うなぎ', 'あなご', 'にしん', 'ししゃも', 'かれい・ひらめ', 'たい', 'さわら', 'くじら', 'えび', 'かに', 'いか', 'たこ', 'あさり', 'ほたて', 'かき', 'しじみ', 'ほかの貝', '魚のすり身', '鶏肉', '豚肉', '牛肉', '羊肉', 'ハム・ベーコン・ソーセージ', '卵', '大豆', 'ほかの豆', '牛乳・乳製品', 'じゃがいも', 'さつまいも', 'ほかのいも', 'とうもろこし', 'トマト', '玉ねぎ', 'ねぎ', 'キャベツ', 'にんじん', '大根', 'ほうれん草', 'なす', 'かぼちゃ', 'ブロッコリー', 'ごぼう', 'れんこん', 'たけのこ', 'にんにく', 'しょうが', 'きゅうり', '白菜・キムチ', 'オクラ', 'アスパラガス', 'きのこ', '海藻', '小豆・あんこ', 'ナッツ', 'ごま', '栗', 'チョコレート', '抹茶', '梅', 'りんご', 'みかん・柑橘', 'ぶどう', '桃', 'いちご', 'バナナ', 'ブルーベリー', 'マンゴー', 'パイナップル', 'キウイ', 'メロン', '米', '小麦', 'そば'];
const FORMS = ['缶詰', 'びん詰', 'レトルト・袋入り', '冷凍', 'インスタント', '乾物・粉', '干物', 'くん製', '練り物', '漬物', 'つくだ煮・ふりかけ'];
const TASTES = ['みりん干し', '油漬け', '蒲焼き・照り焼き', 'みそ煮', 'しょうゆ煮・味付け', 'トマト煮', '塩味', 'カレー味', '梅・しょうが煮', '水煮'];
module.exports = { fs, path, vm, ROOT, SRC, FILES, FIXED, KINDS, SHOPS, MATERIALS, FORMS, TASTES, APP_REGION, regions, regionFiles, nutHeader, writeCsv, parseCsv, readTable, loadApp };
