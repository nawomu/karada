#!/usr/bin/env node
/* index.html の中の、手で書いた日本語(辞書にまだ移していない言葉)を数える。
   node tools/ja_count.js          … 合計と、場所ごとの内訳
   node tools/ja_count.js --list   … 1か所ずつ出す
   数え方:▼表から作る〜▲ の生成ブロックと注記を除き、JavaScript の文字列とテンプレート、HTML の固定部分、CSS の content を、
   < > " で区切った断片のうち、かなか漢字を含むものを1と数える。tests/run.js が、この数が増えていないかを比べる(tests/fixtures/ja-baseline.txt)。 */
'use strict';
const fs = require('fs'), path = require('path');
const JA = /[\u3041-\u3096\u30a1-\u30fa\u3400-\u9fff々]/;

/* JavaScript の文字列とテンプレートの文字の部分を、[始まりの位置, 中身] で返す(注記と正規表現は飛ばす) */
function literals(src) {
  const out = [], stack = []; // stack: テンプレートの ${ の中にいるあいだの { の深さ
  let i = 0, prev = ''; // prev: 直前の意味のある字か語(/ が割り算か正規表現かを見分ける)
  const template = () => { // ` か } の次から、` か ${ まで
    const from = i; let s = '';
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { s += src.slice(i, i + 2); i += 2; continue; }
      if (c === '`') { i++; prev = 'a'; break; }
      if (c === '$' && src[i + 1] === '{') { i += 2; stack.push(0); prev = '('; break; }
      s += c; i++;
    }
    out.push([from, s]);
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; }
    else if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; }
    else if (c === '\'' || c === '"') {
      const from = ++i; let s = '';
      while (i < src.length && src[i] !== c) { if (src[i] === '\\') { s += src.slice(i, i + 2); i += 2; } else s += src[i++]; }
      i++; out.push([from, s]); prev = 'a';
    } else if (c === '`') { i++; template(); }
    else if (c === '/' && (prev === '' || /^(?:[(\[{,;=:?!&|+\-*%<>~^}]|return|typeof|case)$/.test(prev))) {
      let cls = false; i++;
      while (i < src.length && (cls || src[i] !== '/')) { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i++; }
      i++; prev = 'a';
    } else if (/[A-Za-z_$0-9\u0080-\uffff]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z_$0-9\u0080-\uffff]/.test(src[j])) j++;
      prev = src.slice(i, j); i = j;
    } else {
      if (c === '{' && stack.length) stack[stack.length - 1]++;
      if (c === '}' && stack.length) {
        if (stack[stack.length - 1] === 0) { stack.pop(); i++; template(); continue; }
        stack[stack.length - 1]--;
      }
      if (!/\s/.test(c)) prev = c;
      i++;
    }
  }
  return out;
}
const pieces = s => s.split(/[<>"]/).map(x => x.trim()).filter(x => JA.test(x));

/* 場所の分け方。名前は index.html の行の先頭にある function・const の名前(上から順に当てる) */
const AREAS = [
  ['日本語の読み取りの決まり(言葉の辞書に入れない)', /^(UNITWORDS|UNITSAME|NUMS|AMT|UNITGROUP|LABELUNIT|CATW|qForms|amountOf|splitSpoken|matchWords|gramsFor|KNUM|segment|kana|qHit)$/],
  ['目標・設定', /^settingsOut/],
  ['今日の画面', /^(vToday|dayBar|bar|nutRow|hero|last7|l7|cmCell|relDay|cmRow|cmNew|diary|diaryCard|postBtn|postLine|hkLine|kword|planHint|guideCard|carry|reactRow|chatBtn|L7|whySheet|planSheet|slotName|undoBar)/i],
  ['食品を足す・量・セット', /^(food|fs|set|putSet|roughF|roughR|newFood|editMy|delMyFood|drawAdded|addCopies|bulk|amount|prev|qForms|splitSpoken|trimWords|matchW|gramsFor|unit|KNUM|UNIT|NUMS|AMT|AMTs|CATW|CATS|SORTS|RG|chips|sugg|habit|pu|notFound|mealChips|editFood|editRough|UNITSAME|UNITWORDS|UNITGROUP|LABELUNIT)/],
  ['運動', /^(ex|EX|DIRECT|editEx|editMin)/],
  ['履歴', /^(vHistory|history|flow|month|cal|narashi|week|span|weightC|trend|nutSheet|hv|burn|sum3|wk|hist|vFlow|slotRecord|reactSum)/i],
  ['目標・設定', /^(vSettings|TYPES|COURSES|REFSEX|refLabel|REFAGE|typeLines|toggle|cloud|ref|typeBody|stopSheet|joinSheet|sheetHead|hkCard|aiCard|goal|kcal)/i],
  ['日記・写真・画像カード', /^(post|chat|save(Post|Chat)|del(Post|Chat)|photo|card|CSW|ph|zoom|pick|lenGuide|aiName|FEELS|APPNAME|cm|react)/],
  ['書き出し・AIに渡す文・取り込み', /^(csv|CSVCOLS|md|export|x(Days|span)|download|ai)/i],
];
const areaOf = name => (AREAS.find(a => a[1].test(name)) || ['そのほか(共通・同期・目安の説明など)'])[0];

function count(html) {
  const found = []; // [場所, 言葉]
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1].replace(/\/\/ ▼表から作る[\s\S]*?\/\/ ▲表から作る[^\n]*\n/g, '');
  const heads = [...script.matchAll(/^(?:(?:async )?function |const |let |var )([\w$]+)|^(document|addEventListener)/gm)];
  let h = 0;
  for (const [at, s] of literals(script)) {
    while (h < heads.length && heads[h].index <= at) h++;
    const name = h ? heads[h - 1][1] || '操作' : '';
    for (const p of pieces(s)) found.push([areaOf(name), name, p]);
  }
  const rest = html.replace(/<script>[\s\S]*<\/script>/, '').replace(/<!--[\s\S]*?-->/g, '');
  const css = (rest.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1].replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/content:\s*"([^"]*)"/g)) if (JA.test(m[1])) found.push(['固定の HTML と CSS', 'style', m[1]]);
  for (const p of pieces(rest.replace(/<style>[\s\S]*?<\/style>/, ''))) found.push(['固定の HTML と CSS', 'html', p]);
  return found;
}

module.exports = { count, literals, JA };

if (require.main === module) {
  const found = count(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'));
  if (process.argv.includes('--list')) for (const f of found) console.log(f.join('\t'));
  const by = {};
  for (const [a] of found) by[a] = (by[a] || 0) + 1;
  for (const [a, n] of Object.entries(by).sort((x, y) => y[1] - x[1])) console.log(`${n}\t${a}`);
  console.log(`${found.length}\t合計`);
}
