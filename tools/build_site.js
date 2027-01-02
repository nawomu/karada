#!/usr/bin/env node
/* ホームページの7枚(about.html・movies.html・ai.html・tips.html・health.html・terms.html・privacy.html)を作る道具。
   node tools/build_site.js --write … 7枚を書き直す
   node tools/build_site.js --check … いまの元から作る中身と、置いてある7枚が同じかを比べる(tests/run.js も同じことを見る)
   文の元は データ/ページ/<名前>.html。頭と下のナビ・見た目は データ/ページ/_枠.html。7枚は手で直さない。
   二重に持たないように、次の形で元から読む:
     {{t:鍵}} 画面の言葉(ui.csv の日本語)  {{n:foods|ex|nut}} 食品(100品きざみで切り捨て)・運動・栄養素の数  {{lim:名前}} アプリの LIMITS の数  {{tool:名前}} AIの受け口の道具の名前(server/mcp.ts)
     {{app}} 名前  {{base}} 公開先のURL  {{aiadd}} Claude のコネクターのページ  {{root}} 画面の色  {{host8}} 受け口の住所の初め  {{logo}}・{{word}} ロゴ
     {{movies:組}} 動画の一覧(データ/ページ/動画.csv。足すときは1行と、site/ に mp4 と絵 webp)  {{movie1}} はじめの動画
     {{sub1}}・{{sub_up}}・{{sub_low}} ロゴに添える「何のアプリか」(1行・名前の上・名前の下) */
'use strict';
const { fs, path, ROOT, loadApp } = require('./foods_lib.js');
const PAGES = ['about', 'movies', 'ai', 'tips', 'health', 'terms', 'privacy'], DIR = path.join(ROOT, 'データ', 'ページ');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const one = (text, re, what) => { const m = text.match(re); if (!m) throw new Error(`index.html などに ${what} が見つかりません`); return m[1]; };
const serverTools = () => Object.fromEntries([...read('server', 'mcp.ts').matchAll(/^ {2}tool\("(\w+)", "([^"]+)"/gm)].map(m => [m[1], m[2]]));
function generate() {
  const { readWords } = require('./build_foods.js'), html = read('index.html'), app = loadApp(), errors = [];
  const words = readWords([], errors), tools = serverTools();
  const z = one(html, /\nconst LOGOZ=(\{.*\});/, 'LOGOZ'), Z = require('vm').runInNewContext(`(${z})`), [x, y, k] = Z.at;
  const val = {
    app: one(html, /\nconst APPNAME='([^']+)'/, 'APPNAME'), base: one(html, /<link rel="canonical" href="([^"]+)"/, 'canonical'), aiadd: one(html, /\nconst AIADD='([^']+)'/, 'AIADD'),
    host8: one(html, /\nconst SB='https:\/\/(\w{8})/, 'SB'), // 受け口のサーバーの名前の初めの8文字
    root: one(html, /\n:root\{\n([\s\S]*?)--spring/, ':root').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ' ').trim(),
    logo: one(html, /\nconst LOGO='(<svg[^']+<\/svg>)'/, 'LOGO').replace('<svg ', '<svg class="logo" aria-hidden="true" '),
    word: `<svg class="word" viewBox="${Z.full.join(' ')}" aria-hidden="true"><path d="${Z.name}" fill="currentColor"/><g transform="translate(${x} ${y}) scale(${k})"><path d="${Z.d}" fill="${Z.c}"/></g></svg>`,
  };
  const subs = app.subLines(words.map?.get('app.sub')?.[0] ?? words.get('app.sub')[0]);
  val.sub1 = subs.join('\u2002'); [val.sub_up, val.sub_low] = subs; // ロゴに添える字:sub1=1行、sub_up=名前の上、sub_low=名前の下
  const num = { foods: (Math.floor(app.FOODS.length / 100) * 100).toLocaleString('en-US'), ex: read('データ', '運動一覧.csv').trim().split('\n').length - 1, nut: app.N.length };
  const movies = read('データ', 'ページ', '動画.csv').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => l.split(','));
  for (const m of movies) if (m.length !== 5) throw new Error('データ/ページ/動画.csv: 列の数がちがいます ' + m[0]);
  val.movie1 = `site/${movies[0][0]}.mp4`;
  const list = kind => { const L = movies.filter(m => m[1] === kind); if (!L.length) throw new Error('動画.csv に組がありません: ' + kind);
    return `<ul class="mv">\n${L.map(([f, , t, s, pic]) => `<li><a href="site/${f}.mp4"${kind === 'ショート' ? ' class="tall"' : ''}><span><img src="site/${pic}.webp" alt="" loading="lazy"><i><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 2l12 7-12 7z"/></svg></i></span><b>${esc(t)}</b><small>${esc(s)}</small></a></li>`).join('\n')}\n</ul>`; };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const fill = (text, own, at) => text.replace(/\{\{([^{}]+)\}\}/g, (all, k2) => {
    const [kind, key] = k2.split(':');
    const v = key === undefined ? own[kind] ?? val[kind] : kind === 't' ? words.map?.get(key)?.[0] ?? words.get?.(key)?.[0] : kind === 'n' ? num[key] : kind === 'lim' ? one(html, new RegExp('\\n {2}' + key + ': *(\\d+),'), 'LIMITS の ' + key) : kind === 'tool' ? tools[key] : kind === 'movies' ? list(key) : undefined;
    if (v === undefined) throw new Error(`データ/ページ/${at}: ${all} の元がありません`);
    return kind === 't' || kind === 'tool' ? esc(v).replace(/\{app\}/g, val.app) : v;
  });
  const frame = fs.readFileSync(path.join(DIR, '_枠.html'), 'utf8'), out = {};
  for (const p of PAGES) {
    const src = fs.readFileSync(path.join(DIR, p + '.html'), 'utf8'), m = src.match(/^<!--\n題名: (.+)\n説明: (.+)\n-->\n([\s\S]*)$/);
    if (!m) throw new Error(`データ/ページ/${p}.html: 初めに「題名」と「説明」が要ります`);
    const own = { file: p + '.html', title: fill(m[1], {}, p), desc: fill(m[2], {}, p), main: fill(m[3], {}, p).trim() };
    for (const q of PAGES) own['at_' + q] = q === p ? ' aria-current="page"' : '';
    out[p + '.html'] = '<!doctype html>\n<!-- tools/build_site.js が作る。手で直さない(元は データ/ページ/ と データ/元/ui.csv) -->\n' + fill(frame, own, '_枠');
  }
  return out;
}
module.exports = { PAGES, generate, serverTools };
if (require.main === module) {
  const arg = process.argv[2]; if (!['--write', '--check'].includes(arg)) { console.error('使い方: build_site.js --write | --check'); process.exit(1); }
  for (const [f, text] of Object.entries(generate())) {
    const file = path.join(ROOT, f), was = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (was === text) console.log(`同じ: ${f}`);
    else if (arg === '--write') { fs.writeFileSync(file, text); console.log(`書きました: ${f}`); }
    else { console.error(`違います: ${f}(node tools/build_site.js --write で作り直す)`); process.exitCode = 1; }
  }
}
