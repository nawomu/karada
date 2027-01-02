#!/usr/bin/env node
/* karada の回帰テスト。依存なし・node 18 以上。リポジトリの直下で `node tests/run.js`。
   index.html の <script> を、最小限の偽の DOM・localStorage・タイマーを置いた vm で動かして確かめる。
   日付は固定(NOW)なので、いつ動かしても同じ結果になる。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const COTEXT = fs.readFileSync(path.join(__dirname, '..', 'foods-jp-co.js'), 'utf8');   // 会社の商品。本物と同じく、アプリより先に読む
const scriptOf = (html, co = COTEXT) => new vm.Script(co + html.match(/<script>([\s\S]*)<\/script>/)[1].replace('const YOMI=', 'var YOMI='), { filename: 'index.html<script>' });
const TERMSON = scriptOf(HTML);   // 注意書きが出る、そのままのアプリ
const SCRIPT = scriptOf(HTML.replace('const TERMS=1;', 'const TERMS=0;').replace(/\nconst BUILD='[^']*'/, "\nconst BUILD='1-1.1'"));   // ほかのテストは、注意書きを読んだあとの画面から始める
/* 手で書いた部分だけのスクリプト(▼表から作る〜▲ の生成ブロックを除く) */
const APPSRC = HTML.match(/<script>([\s\S]*)<\/script>/)[1].replace(/\/\/ ▼表から作る[\s\S]*?\/\/ ▲表から作る[^\n]*\n/g, '');
const NOW = new Date(2026, 2, 15, 12, 0).getTime(); // 2026-03-15(日) 12:00
class FixedDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}

/* 体重を、体重の窓で入れる */
const wput = (a, k, v) => { a.click('wopen', { k }); a.$('#wn').value = v; a.click('wsave'); };
/* ===== 偽の環境 ===== */
function element() {
  return {
    insertAdjacentHTML(p, h) { this.innerHTML = h; }, innerHTML: '', textContent: '', value: '', hidden: false, inert: false, scrollTop: 0, open: false, style: {}, dataset: {},
    classList: {
      s: new Set(),
      add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); },
      toggle(c, on) { (on === undefined ? !this.s.has(c) : on) ? this.s.add(c) : this.s.delete(c); },
    },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, setAttribute() {}, focus() {}, blur() {},
    select() {}, contains: () => false, remove() {}, appendChild() {}, closest: () => null, click() {},
  };
}
/* 読み込んだアプリを1つ返す。state を渡すと、前から保存されていた内容として読ませる */
function load(state, extra, script, lang, hash) {
  const tabStore = {}, store = Object.assign({}, extra), els = {}, handlers = {}, micro = [], app = { alerts: [], files: [], store, els };
  if (state && state.snsTry) { const { snsTry, ...rest } = state; state = rest; store['karada.sns.demo'] = '1'; } // snsTry=「みんな」を、見本の裏側で動かす印(IDの無い人は、ふだんは案内だけ)
  if (state !== undefined) store['karada.v1'] = typeof state === 'string' ? state : JSON.stringify(state);
  const $el = q => els[q] || (els[q] = element());
  const on = (type, fn) => (handlers[type] || (handlers[type] = [])).push(fn);
  const ctx = {
    console, Date: class extends FixedDate {}, // 開くたびに別の Date。1つのテストが Date.now を差しかえても、次のテストへ残らない
    // Object.keys(localStorage) で保存の名前が並ぶのは、本物と同じ
    localStorage: new Proxy({ getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, { ownKeys: () => [...new Set([...Object.keys(store), 'getItem', 'setItem', 'removeItem'])], getOwnPropertyDescriptor: (o, k) => k in o ? { ...Object.getOwnPropertyDescriptor(o, k), configurable: true } : { value: store[k], enumerable: true, configurable: true } }),
    document: { querySelector: $el, querySelectorAll: () => [], addEventListener: on, createElement: () => (app.lastCreated = element()), body: element(), activeElement: null, hidden: false },
    addEventListener: on, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, queueMicrotask: f => micro.push(f),
    requestAnimationFrame: () => 0, scrollTo() {}, scrollY: 0, navigator: {}, location: { protocol: 'file:', origin: 'https://example.test', pathname: '/karada/', search: '', hash: hash || '', reload() { app.reloads = (app.reloads || 0) + 1; } },
    history: { replaceState() { ctx.location.hash = ''; } },
    sessionStorage: { getItem: k => (k in tabStore ? tabStore[k] : null), setItem: (k, v) => { tabStore[k] = String(v); }, removeItem: k => { delete tabStore[k]; } },
    alert: m => app.alerts.push(m), confirm: () => true, prompt: () => '',
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    URL: { createObjectURL: b => { app.files.push(b.text); return 'blob:x'; }, revokeObjectURL() {} },
  };
  ctx.window = ctx;
  if (lang) ctx.KARADA_LANG = lang; // 画面に切りかえは無い。訳し残しを数えるテストだけが使う
  vm.createContext(ctx);
  (script || SCRIPT).runInContext(ctx);
  app.handlers = handlers;
  app.put = o => Object.assign(ctx, o); // ブラウザにある道具を足す(暗号・通信)
  app.run = code => vm.runInContext(code, ctx);
  app.json = code => { const s = app.run(`JSON.stringify(${code})`); return s === undefined ? undefined : JSON.parse(s); };
  app.$ = $el;
  app.click = (act, data = {}) => (handlers.click || []).forEach(f => f({ target: { closest: () => ({ dataset: { act, ...data } }) } }));
  app.input = target => (handlers.input || []).forEach(f => f({ target: { dataset: {}, ...target } }));
  app.change = target => (handlers.change || []).forEach(f => f({ target: { dataset: {}, ...target } }));
  app.focusin = target => (handlers.focusin || []).forEach(f => f({ target }));
  app.flush = () => { while (micro.length) micro.shift()(); };
  app.view = () => { app.run('render()'); return $el('#view').innerHTML; };
  app.sheet = () => $el('#sheet').innerHTML;
  app.run(SEED);
  // 確認の窓は、ふだんは出さずに ctx の confirm・alert・prompt で答える(本物の窓は、ask=askReal などに戻して試す)
  app.run(`var askReal=ask,tellReal=tell,askTextReal=askText;
    ask=(m,yes)=>{if(confirm(m))yes()}; tell=m=>{alert(m)}; askText=(m,yes)=>{const v=prompt(m);if(!v)return;const e=yes(v);if(e)alert(e)}`);
  return app;
}

/* 偽の履歴。本物と同じで、go は少し後に動いて popstate を出す。前のページが1つある形で始め、そこへ出たら left が立つ。
   st を渡すと、窓を開いたまま読み直した形(いまいる段の印が残っている)から始まる。app.back() が、端末の「戻る」1回 */
function withHistory(app, old) {
  const ctx = app.run('globalThis'), L = old ? old.L.map(e => ({ ...e })) : [{ state: null, hash: ctx.location.hash || '' }], jobs = [], timers = [];
  const H = app.hist = { L, i: old ? old.i : 0, left: false, off: false, deny: false, pops: 0, pushes: 0 };
  const copy = x => JSON.parse(JSON.stringify(x === undefined ? null : x)), loc = ctx.location;
  const url = () => 'https://example.test/karada/' + loc.hash;
  Object.defineProperty(loc, 'href', { configurable: true, get: url });
  const fire = (t, e) => (app.handlers[t] || []).forEach(f => f(e || {}));
  const move = d => { const to = H.i + d; if (to < 0) { H.left = true; return; } if (to >= L.length || !d) return; const was = loc.hash; H.i = to; loc.hash = L[to].hash; H.pops++; fire('popstate', { state: copy(L[to].state) }); if (was !== loc.hash) fire('hashchange'); };
  ctx.history = {
    scrollRestoration: 'auto', get state() { return copy(L[H.i].state); },
    pushState(st) { if (H.deny) throw new Error('SecurityError'); H.pushes++; L.splice(H.i + 1); L.push({ state: copy(st), hash: loc.hash }); H.i++; },
    replaceState(st, t, u) { if (H.deny) throw new Error('SecurityError'); if (u !== undefined && u !== '') loc.hash = (String(u).match(/#.*/) || [''])[0]; L[H.i] = { state: copy(st), hash: loc.hash }; },
    go(d) { jobs.push(d); },
  };
  ctx.setTimeout = (f, ms) => { if (/navSync|navTo/.test(String(f))) timers.push([f, ms]); return 0; }; // 履歴を合わせる分だけを動かす
  app.settle = (late) => { for (let n = 0; n < 200; n++) { const t = timers.findIndex(x => !x[1]); if (t >= 0) { timers.splice(t, 1)[0][0](); continue; } if (jobs.length) { if (late && late()) return; move(jobs.shift()); continue; } if (n > 150) throw new Error('履歴が落ち着かない'); break; } timers.length = 0; };
  app.slow = ms => timers.splice(0).filter(x => x[1] === ms).forEach(x => x[0]()); // 返事が来ないまま、時間がたった
  app.lose = () => { jobs.length = 0; };
  app.back = (n = 1) => { move(-n); app.settle(); };
  app.forward = () => { move(1); app.settle(); };
  app.openHash = h => { L.splice(H.i + 1); L.push({ state: null, hash: h }); H.i++; loc.hash = h; fire('popstate', { state: null }); fire('hashchange'); app.settle(); };
  app.run('navInit()'); app.settle();
  return app;
}

/* アプリの中で使う、記録づくりの道具。k は「今日から何日前か」(負なら先の日) */
const SEED = `
zDuty='mi'; // 右上の当番のくじは、テストでは止める(当番のテストだけが変える)
var snsSwitch=on=>{if(on)localStorage.setItem(SNSDEMOKEY,'1');else localStorage.removeItem(SNSDEMOKEY);snsSync();render()}; // 見本の裏側の印を、立てる・下ろす
var day = k => shift(TODAY(), -k);
var rec = k => S.days[day(k)] || (S.days[day(k)] = { foods: [], ex: [] });
var vec = o => N.map((n, i) => (o && o[n[0]] != null ? o[n[0]] : null));
var ideal = () => targets().map(([l, u]) => (l != null ? (u != null ? (l + u) / 2 : l * 1.1) : u != null ? u * 0.5 : 0));
var seq = 0;
var startNames = m => START[m].map(id => FOODS[FID.indexOf(id)][0]);   // 候補は番号で持つ
var food = (k, v, more) => { const e = Object.assign({ id: 'f' + ++seq, n: '食品' + seq, g: 100, m: 1, v: v.slice() }, more); rec(k).foods.push(e); return e; };
var exr = (k, kcal, more) => { const e = Object.assign({ id: 'x' + ++seq, n: '運動' + seq, mets: null, min: null, kcal }, more); rec(k).ex.push(e); return e; };
var note = (k, o) => (rec(k).notes || (rec(k).notes = [])).push(o);
var rest = k => note(k, { id: 'rest-' + day(k), text: 'おやすみの日', rest: true });
var plan = (k, n) => note(k, { id: 'plan-' + day(k), text: '予定 +' + n + 'kcal', plan: n });
var flat = (k, kcal, more) => food(k, vec({ kcal, p: 100, f: 60, c: 250 }), more);
`;

/* いろいろ混じった n 日ぶん(今日を含む)。おやすみ・予定・付け忘れ・ざっくり・AI・数値の欠けを混ぜる */
const mixed = n => `
for (let k = ${n} - 1; k >= 0; k--) {
  const v = ideal().map(x => x * (0.7 + (k % 5) * 0.15));
  if (k % 11 === 4) food(k, vec({ kcal: 300 }));
  else {
    food(k, v, { m: 0 });
    if (k % 3 === 0) food(k, vec({ kcal: 500, p: 20, f: 15 }), { rough: true, m: 2, n: '外食' });
    if (k % 4 === 1) food(k, FOODS[k % FOODS.length].slice(2), { n: FOODS[k % FOODS.length][0], g: 150, m: 3, ai: true });
  }
  if (k % 2 === 0) exr(k, 180 + k, { n: 'ジョギング', mets: 7, min: 30 });
  if (k % 9 === 5) rest(k);
  if (k % 13 === 6) plan(k, 500);
  if (k % 3 !== 1) (S.weights || (S.weights = {}))[day(k)] = Math.round((70 - (${n} - k) * 0.04 + (k % 4) * 0.2) * 10) / 10;
}
plan(-2, 800);
S.goalW = 62;
S.myFoods = [['じぶんの食品', ...vec({ kcal: 120, p: 5 }), 45]];
S.sets = [{ n: '朝のセット', items: [{ n: '卵', g: 50, v: vec({ kcal: 140, p: 12 }) }, { n: '食パン', g: 60, v: vec({ kcal: 250, p: 9 }) }] }];
S.guide = 1; giveIds(S);
`;

/* HTML から、画面に出る文字と、読み上げや欄に出る属性の文字を取り出す */
const textOf = h => h.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attrsOf = h => [...h.matchAll(/\b(?:aria-label|placeholder|title)="([^"]*)"/g)].map(m => m[1]).join(' ');
const plain = h => textOf(h).replace(/\s+/g, '');
function clean(html, where) {
  const m = html.match(/.{0,60}(NaN|undefined|Infinity|\[object ).{0,60}/);
  assert(!m, `${where}: ${m && m[0]}`);
  const n = (textOf(html) + attrsOf(html)).match(/.{0,40}\bnull\b.{0,40}/);
  assert(!n, `${where}: ${n && n[0]}`);
}
const near = (a, b, eps = 1e-6) => assert(Math.abs(a - b) <= eps, `${a} != ${b}`);

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

/* ===== データの形 ===== */
// セットのボタンが持つ番号。テストで直接入れたセットには、開いたときと同じやり方で番号を付ける
const setId = (a, k, n) => ({ id: a.run(`giveIds(S);S.${k}.find(x=>x.n===${JSON.stringify(n)}).id`) });
test('データ: 栄養素は37、食品の行の長さがそろい、値は数か空', () => {
  const a = load();
  assert.strictEqual(a.run('N.length'), 37);
  assert.strictEqual(a.run('STD.length'), 37);
  assert.deepStrictEqual(a.json('FOODS.filter(f=>f.length!==N.length+2).map(f=>f[0])'), []);
  assert.deepStrictEqual(a.json('FOODS.filter(f=>f.slice(2).some(v=>v!==null&&!(Number.isFinite(v)&&v>=0))).map(f=>f[0])'), []);
  assert.deepStrictEqual(a.json('FOODS.map(f=>f[0]).filter((n,i,l)=>l.indexOf(n)!==i)'), [], '同じ名前の食品');
  assert.deepStrictEqual(a.json('FOODS.filter(f=>!CATS.includes(f[1])).map(f=>f[0])'), []);
  assert.deepStrictEqual(a.json('Object.keys(UNIT).filter(id=>!FID.includes(id))'), [], '食品に無い UNIT');
});
test('データ: 表示の分類と運動の一覧が、全部を1回ずつ持つ', () => {
  const a = load();
  assert.deepStrictEqual(a.json('GROUPS.flatMap(g=>g[1]).sort((x,y)=>x-y)'), a.json('N.map((_,i)=>i)'));
  assert.deepStrictEqual(a.json('EXG.flatMap(g=>g[1]).sort((x,y)=>x-y)'), a.json('EX.map((_,i)=>i)'));
  assert(a.run('EX.every(e=>e[0]&&e[1]>=1)'));
});
test('目標: コースのどの組み合わせ・カロリーでも NaN が無く、下限は上限以下', () => {
  const a = load();
  const ks = a.json('Object.keys(COURSES)').filter(k => k !== 'std');
  for (const course of [...Array(1 << ks.length)].map((_, b) => ks.filter((_k, i) => b >> i & 1).join()))
    for (const kcal of [800, 1200, 1499, 1500, 1999, 2000, 2144, 3000, 5000]) {
      const T = a.json(`(S.course='${course}'.split(',').filter(Boolean),S.kcal=${kcal},targets().map(r=>r.map(v=>v===null?null:Number.isFinite(v)?v:'bad')))`);
      T.forEach(([l, u], i) => {
        assert(l !== 'bad' && u !== 'bad', `${course} ${kcal} ${i}`);
        if (l != null && u != null) assert(l <= u, `${course} ${kcal} ${i}: ${l}>${u}`);
      });
      assert.deepStrictEqual(T[0], [kcal - 200, kcal + 200]);
    }
});

test('目標: コースはいくつでも重ねられる。どの組み合わせも100%にでき、1つだけなら前と同じ数字。上限は超えない', () => {
  const a = load({ guide: 1 }), ks = a.json('Object.keys(COURSES)').filter(k => k !== 'std');
  for (let b = 0; b < 1 << ks.length; b++) for (const k of [1200, 1800, 2144, 3000]) {
    const on = ks.filter((_k, i) => b >> i & 1), m = a.json(`mixCourse(${JSON.stringify(on)},${k})`);
    const lo = m.p[0] + m.f[0] + m.c[0], hi = m.p[1] + m.f[1] + m.c[1]; assert(lo <= 100 && hi >= 100, on + ' ' + lo + '〜' + hi);
  }
  const mix = (...on) => a.json(`(m=>[m.p,m.f,m.c])(mixCourse(${JSON.stringify(on)},2144))`);
  assert.deepStrictEqual(mix(), [[15, 30], [20, 35], [40, 50]]); assert.deepStrictEqual(mix('lowcarb'), [[15, 35], [25, 35], [30, 50]]); assert.deepStrictEqual(mix('protein'), [[25, 35], [20, 30], [35, 50]]);
  assert.deepStrictEqual(mix('lowcarb', 'lowfat')[0], [25, 35], '糖質も油も減らすときは、たんぱく質で補う');
  const was = a.json('targets()'), IX = a.json('IX');
  a.click('course', { k: 'hard' }); a.click('course', { k: 'protein' }); assert.deepStrictEqual(a.json('S.course'), ['protein', 'hard']);
  let T = a.json('targets()'); assert.deepStrictEqual(['a', 'd', 'ca', 'fib'].map(q => T[IX[q]]), [[1080, 2700], [13.5, 100], [900, 2500], [26, null]]);
  assert.deepStrictEqual(T[IX.sat], was[IX.sat]); assert(a.run('settingsOut().courseName').startsWith('たんぱく質しっかり'));
  a.click('course', { k: 'salt' }); assert.deepStrictEqual(a.json('targets()')[IX.salt], [null, 6]);
  a.click('course', { k: 'hard' }); assert.deepStrictEqual(a.json('S.course'), ['protein', 'salt'], 'もう一度押すと外れる');
  a.click('course', { k: 'std' }); assert.deepStrictEqual(a.json('[S.course,targets()]'), [[], was]);
  assert.deepStrictEqual(load({ course: 'protein', guide: 1 }).json('S.course'), ['protein'], '前の版の形');
  a.run("useSettings({course:'lowcarb',kcal:2144},null)"); assert.deepStrictEqual(a.json('S.course'), ['lowcarb']); a.run("useSettings({course:['salt','x',null],kcal:2144},null)"); assert.deepStrictEqual(a.json('S.course'), ['salt']);
});
test('1週間で見ると: 3日分たまったら、足りない栄養素を残りのカロリーに収まる物で出す。1日の上限をこえる物は、すすめない', () => {
  const a = load({ guide: 1 }), IX = a.json('IX');
  const full = "(o=>vec(Object.assign(Object.fromEntries(N.map((n,i)=>[n[0],T0[i][0]||0])),o)))";
  a.run(`var T0=targets(); S.span=2; for(let d=1;d<=2;d++)food(d,${full}({kcal:2000,d:0}))`); assert.deepStrictEqual(a.json('weekTips(targets(),500,totals(getDay(cur)).t)'), []);
  a.run(`food(3,${full}({kcal:2000,d:0})); render()`);
  const w = a.json('weekTips(targets(),500,totals(getDay(cur)).t).map(x=>[x.i,x.pct,x.c.map(c=>c.f[IX.kcal+FV]*c.g/100)])');
  assert.strictEqual(w[0][0], IX.d); assert.strictEqual(w[0][1], 0); assert(w[0][2].length && w[0][2].every(k => k <= 500));
  assert(a.run("weekTips(targets(),60,totals(getDay(cur)).t)[0].c.every(c=>c.f[IX.kcal+FV]*c.g/100<=60)")); assert.deepStrictEqual(a.json('weekTips(targets(),0,totals(getDay(cur)).t)[0].c'), []);
  assert.deepStrictEqual(a.json(`weekTips(targets(),500,totals(getDay(cur)).t,[${IX.d}])`), [], 'ほかで出した物は、くり返さない');
  const st = a.json('N.map(()=>0)'); st[IX.d] = 95; assert(a.json(`weekTips(targets(),500,${JSON.stringify(st)})[0].c.map(c=>c.a)`).every(x => x <= 5), '今日の分と足して、上限をこえない');
});
test('栄養素: 数日の平均が範囲内でも、今日だけで上限をこえたら知らせる。平均で足りない行には、今日の分も並べる', () => {
  const a = load({ guide: 1 }), zn = a.json('IX.zn'); a.run("S.span=2; food(1,vec({kcal:2000,zn:0,p:80})); food(0,vec({kcal:2000,zn:60,fe:4,salt:9,p:80})); food(0,vec({kcal:10,zn:0})); render()");
  const row = q => (R => R)(a.run(`(s=>nutRows(s,'今日').row(IX.${q}).h)(viewStats())`));
  assert(/class="nut over/.test(row('zn')) && row('zn').includes('今日だけで上限の133%'), row('zn')); assert(!/今日だけで上限/.test(row('salt')), '塩分は、ならして見る');
  assert(row('fe').includes('今日の分は53%'), row('fe')); assert(zn > 0);
  const csv = fs.readFileSync(path.join(__dirname, '..', 'データ/元/jp/targets.csv'), 'utf8').split(/\r?\n/).slice(1), want = [...new Set(csv.filter(l => l.includes('上限:耐容上限量')).map(l => l.split(',')[0]))].sort();
  assert.deepStrictEqual(a.json('N.filter((n,i)=>dayCap(i)&&targets()[i][1]!=null).map(n=>n[0])').sort(), want, '1日ごとに見るのは、表で耐容上限量とした物だけ');
  a.run('S.span=1; render()'); assert(!row('fe').includes('今日の分は'), '今日だけを見ているときは、くり返さない');
});
test('ビタミンA: 上限は動物性の分だけで見る。人参をたくさん食べても「多め」にせず、レバーなら知らせる', () => {
  const a = load({ guide: 1 }), go = (n, g) => a.run(`S.days={}; (f=>mutDay().foods.push({id:uid(),n:f[0],g:${g},m:2,fid:rowKey(f),v:rowV(f)}))(allFoods().find(f=>f[0]===${JSON.stringify(n)})); render()`);
  const see = () => a.json('(V=>{const R=nutRows(V,"今日").row(IX.a);return {t:V.t[IX.a],cp:V.cp[IX.a],st:R.st,over:advise(V).over.some(x=>x[0]===IX.a)}})(viewStats())');
  go('にんじん', 450); let r = see(); assert(r.t > 2700 && r.cp === 0 && r.st === 'ok' && !r.over, JSON.stringify(r)); // 合計(下限と比べるほう)は、そのまま
  a.run('nutSheet(IX.a)'); assert(a.run("$('#sheet').innerHTML").includes('動物性の分だけ'));
  go('鶏レバー', 50); r = see(); assert(r.t > 2700 && r.cp === r.t && r.st === 'over' && r.over, JSON.stringify(r));
  a.run("food(0,vec({kcal:100,a:3000}))"); assert(see().cp > r.cp + 2999, '番号の分からない記録は、全部を数える');
  const bad = a.json("FOODS.filter(f=>VEGA.has(rowKey(f))&&[CAT.meat,'fish'].includes(f[1])).map(f=>f[0])"); assert.deepStrictEqual(bad, [], '肉・魚・卵は入らない');
});
test('今日: 栄養素の欄は、はじめから全部開く。閉じた欄だけ、端末に覚える', () => {
  const a = load({ guide: 1 }), g = a.json('GROUPS.map(g=>g[0])').slice(1), open = () => g.map(x => new RegExp(`data-nut="${x}" open`).test(a.view()));
  a.run("food(0,vec({kcal:100}));render()"); assert(open().every(Boolean) && open().length === g.length);
  const fire = (x, on) => a.handlers.toggle.forEach(f => f({ target: { open: on, dataset: { og: 'x', nut: x } } }));
  fire(g[1], true); assert.deepStrictEqual(a.json('S.nutShut'), []);
  fire(g[1], false); a.run('render()'); assert.deepStrictEqual(open(), g.map((_x, i) => i !== 1)); assert.deepStrictEqual(a.json('readStored().nutShut||S.nutShut'), [g[1]]);
  fire(g[1], true); assert.deepStrictEqual(a.json('S.nutShut'), []);
  assert(!('nutShut' in a.json('settingsOut()')), '端末ごと'); assert.deepStrictEqual(load({ guide: 1, nutShut: 'x' }).json('S.nutShut'), []);
});
test('目標: 栄養素の名前を押すと段が出て、押した段の数字が入る。「ふつう」で戻る', () => {
  const a = load({ guide: 1 }), IX = a.json('IX'); a.run("tab='goals';render()");
  const lv = q => a.json(`lvList(${IX[q]},baseT()[${IX[q]}]).map(x=>x[0])`);
  assert.deepStrictEqual([lv('kcal'), lv('chol'), lv('a'), lv('salt'), lv('sat'), lv('f')], [[], [], ['base', 'more', 'most'], ['less', 'base'], ['less', 'base'], ['less', 'base', 'more', 'most']]);
  assert(!a.view().includes('data-act="lv"')); a.click('lvopen', { i: String(IX.a) }); assert(a.view().includes('data-act="lv"'));
  a.click('lv', { i: String(IX.a), k: 'most' }); assert.deepStrictEqual(a.json(`targets()[${IX.a}]`), [1350, 2700]);
  a.click('lv', { i: String(IX.sat), k: 'less' }); assert.deepStrictEqual(a.json(`targets()[${IX.sat}]`), [null, 13.4]);
  a.click('lv', { i: String(IX.a), k: 'base' }); assert.deepStrictEqual(a.json('Object.keys(S.my)'), [String(IX.sat)]);
  a.run(`for(let i=0;i<N.length;i++)for(const [k,,r] of lvList(i,baseT()[i]))if(r[0]!=null&&r[1]!=null&&r[0]>r[1])throw Error(N[i][1]+k)`);
  a.click('lv', { i: 'x', k: 'more' }); a.click('lv', { i: String(IX.a), k: 'zzz' });
});

/* ===== 前の形のデータ ===== */
test('移行: 値が32個だった頃の自分の食品(重さあり・なし)', () => {
  const a = load();
  const old = sv => `['古い',...Array.from({length:32},(_,i)=>i)${sv ? ',' + sv : ''}]`;
  const noW = a.json(`fixRow(${old()})`), w = a.json(`fixRow(${old(40)})`);
  assert.strictEqual(noW.length, 38);
  assert.strictEqual(w.length, 39);
  assert.strictEqual(w[38], 40);
  assert.deepStrictEqual(w.slice(33, 38), [null, null, null, null, null], '足した5つの栄養素に重さが入らない');
  assert.deepStrictEqual(a.json(`fixRow(fixRow(${old(40)}))`), w, '2回かけても同じ');
});
test('移行: 古い記録・セット・カスタムコースを開くと今の形になる', () => {
  const v33 = [...Array(32).fill(1), 40];
  const std = load().json('targets()');
  const custom = std.map((r, i) => (i === 1 ? [90, 150] : r));
  const a = load({ course: 'custom', custom, days: { '2026-03-01': { foods: [{ id: 'a', n: 'x', g: 100, m: 0, v: v33 }], ex: [] } },
    sets: [{ n: 's', items: [{ n: 'x', g: 10, v: v33 }] }], myFoods: [['古い', ...v33]], pins: 'broken', my: null });
  assert.strictEqual(a.run("S.days['2026-03-01'].foods[0].v.length"), 32);
  assert.strictEqual(a.run('S.sets[0].items[0].v.length'), 32);
  assert.strictEqual(a.run('S.myFoods[0].length'), 40); assert.deepStrictEqual(a.json('[S.myFoods[0][SVI],okMyId(S.myFoods[0][MYI])]'), [a.json('MYID.out(S.myFoods)[0][SVI]'), true]);
  assert.deepStrictEqual(a.json('S.course'), []);
  assert.strictEqual(a.run('S.custom'), null);
  assert.deepStrictEqual(a.json('S.my'), { 1: [90, 150] }, '変えた行だけが残る');
  assert.deepStrictEqual(a.json('S.pins'), a.json('PINS'));
  assert.strictEqual(a.run('S.guide'), 1, '記録がある人に案内は出さない');
  clean(a.view(), '移行後の今日');
});
test('移行: 空欄のまま残ったカロリーの目安は、数に直す', () => {
  const std = load().json('targets()[0]');
  for (const [saved, want] of [[[null, null], std], [[1900, null], [1900, 2300]], [[null, 2000], [1600, 2000]], [[1800, 2100], [1800, 2100]]]) {
    const a = load({ my: { 0: saved } });
    assert.deepStrictEqual(a.json('targets()[0]'), want, JSON.stringify(saved));
  }
  const custom = load().json('targets()').map((r, i) => (i ? r : [null, null]));
  assert.deepStrictEqual(load({ course: 'custom', custom }).json('targets()[0]'), std, '前の「カスタム」コース');
  const b = load();
  b.run("useSettings({course:'std',my:{0:[null,null]}},null)");
  assert.deepStrictEqual(b.json('targets()[0]'), std, '同期で来た設定');
});
test('移行: 壊れた保存内容でも開ける', () => {
  const a = load('{こわれた');
  assert.strictEqual(a.run('S.kcal'), 2144);
  clean(a.view(), '今日');
});

/* ===== 読み込み(cleanState)と同期の形 ===== */
const RICH = `
food(1, vec({kcal:500,p:20}), {id:'r1', rough:true, n:'外食', m:2});
food(1, vec({kcal:200}), {id:'ai77', n:'AIの品'});
food(0, vec({kcal:300}), {id:'im1', ai:true});
exr(0, 250, {id:'e1', ai:true, min:30});
rest(3); plan(-1, 500); note(0, {id:'n1', text:'ひとこと'});
S.pins=[0,5,9]; S.exRate=50; S.goalW=61.5; S.hideK=true; S.hideW=true; S.guide=3; S.aiSeen=['ai77'];
S.my={1:[90,150]}; S.weights={[day(0)]:67.4}; S.span=3; S.kcal=1900; S.course=['protein']; S.exGoal=250;
S.myFoods=[['じぶん', ...vec({kcal:100}), 30]]; S.sets=[{n:'セット', items:[{n:'外食', g:100, v:vec({kcal:400}), rough:true}]}]; giveIds(S);
`;
test('読み込み: cleanState を通しても、記録と設定が変わらない', () => {
  const a = load();
  a.run(RICH);
  const before = a.json('S');
  const after = a.json('cleanState(JSON.parse(JSON.stringify(S)))');
  for (const k of ['days', 'weights', 'pins', 'exRate', 'goalW', 'hideK', 'hideW', 'guide', 'aiSeen', 'my', 'span', 'kcal', 'course', 'exGoal', 'myFoods', 'sets'])
    assert.deepStrictEqual(after[k], before[k], k);
  assert.deepStrictEqual(a.json('cleanState(cleanState(S))'), after);
});
test('読み込み: 壊れた値と、画面に入りこむ文字を持ちこまない', () => {
  const a = load();
  const o = a.json(`cleanState({exRate:70,goalW:5,pins:[99,-1,2,2,'3'],guide:9,hideK:'yes',aiSeen:['<x>',4,'ok'],
    days:{'2026-02-30':{foods:[]},'bad':{},'2026-03-01':{foods:[{id:'"><img>',n:'a'.repeat(99),g:'x',m:9,v:['1','y',null]},null],
    ex:[{kcal:'12.6'}],notes:[{id:'p',plan:99999},{id:'q',plan:-1,rest:'1'}]}},weights:{'2026-03-01':-5,'x':60}})`);
  assert.strictEqual(o.exRate, 100);
  assert.strictEqual(o.goalW, null);
  assert.deepStrictEqual(o.pins, [2]);
  assert.strictEqual(o.guide, 0);
  assert.strictEqual(o.hideK, false);
  assert.deepStrictEqual(o.aiSeen, ['ok']);
  assert.deepStrictEqual(Object.keys(o.days), ['2026-03-01']);
  const f = o.days['2026-03-01'].foods[0];
  assert.deepStrictEqual([f.id, f.n.length, f.g, f.m, f.v], ['img', 40, 0, 3, [1, null, null]]);
  assert.strictEqual(o.days['2026-03-01'].ex[0].kcal, 13);
  assert(o.days['2026-03-01'].notes.every(n => !('plan' in n) && !('rest' in n)));
  assert.deepStrictEqual(o.weights, {});
});
test('同期: 送る形にして戻すと同じ(おやすみ・予定・ざっくり・AI)', () => {
  const a = load();
  a.run(RICH);
  const before = a.json('localEntries()');
  a.run('var L=localEntries(); S.days={}; S.weights={}; Object.keys(L).forEach(id=>putLocal(id,L[id]))');
  assert.deepStrictEqual(a.json('localEntries()'), before);
  a.run("delLocals(new Set(['r1','w-'+day(0)]))");
  const ids = Object.keys(a.json('localEntries()'));
  assert(!ids.includes('r1') && !ids.some(i => i.startsWith('w-')));
});
test('同期: 設定は送る対象と、端末だけのものが分かれている', () => {
  const a = load();
  a.run(RICH);
  const out = a.json('settingsOut()');
  for (const k of ['course', 'kcal', 'exGoal', 'exRate', 'weight', 'goalW', 'my', 'myFoods', 'sets', 'exSets', 'span', 'pins']) assert(k in out, k);
  for (const k of ['hideK', 'hideW', 'guide', 'aiSeen', 'days', 'weights']) assert(!(k in out), k);
  const b = load();
  b.run(`useSettings(${JSON.stringify(out)}, null)`);
  for (const k of ['exRate', 'goalW', 'pins', 'my', 'myFoods', 'sets', 'kcal', 'course']) assert.deepStrictEqual(b.json('S.' + k), a.json('S.' + k), k);
  assert.strictEqual(b.run('S.hideK'), false);
});

/* ===== 目安の計算 ===== */
test('繰り越し: 15%まで動かし、残りを次の日へ', () => {
  const a = load();
  // 目安 1944〜2344。1日に動かすのは 2144×15% = 321.6 → 320kcal
  const r = a.json(`replayCarry([[day(3),2844,2844],[day(2),2144,2144]],1944,2344,day(1),TODAY())`);
  assert.deepStrictEqual(r.steps.map(s => [r0(s.lo), r0(s.hi), r0(s.diff), r0(s.carry)]), [[1944, 2344, 500, 500], [1624, 2024, 120, 300]]);
  assert.strictEqual(r.carry, 300);
  assert.strictEqual(a.run('carryAdj(300,1944,2344)'), 300);
  assert.strictEqual(a.run('carryAdj(-9999,1944,2344)'), -320);
  function r0(x) { return Math.round(x); }
});
test('繰り越し: たまるのは7日ぶんまで・30日あくと0・今日は途中なら数えない', () => {
  const a = load();
  const max = a.run('carryCap(1944,2344)*7');
  const many = a.json(`replayCarry(Array.from({length:30},(_,i)=>[day(30-i),6000,6000]),1944,2344,TODAY(),TODAY())`);
  near(many.carry, Math.round(max), 1);
  const gap = a.json(`replayCarry([[day(80),3000,3000]],1944,2344,TODAY(),TODAY())`);
  assert.deepStrictEqual([gap.carry, gap.gap], [0, true]);
  const reset = a.json(`replayCarry([[day(80),3000,3000],[day(1),2144,2144]],1944,2344,TODAY(),TODAY())`);
  assert.deepStrictEqual([reset.carry, reset.gap, reset.steps[1].reset], [0, false, true]);
  assert.strictEqual(a.json(`replayCarry([[TODAY(),500,500]],1944,2344,TODAY(),TODAY())`).steps.length, 0);
});
test('繰り越し: おやすみの日は数えず、その日は元の目安', () => {
  const a = load();
  a.run('flat(2,2844); flat(1,4000); rest(1); flat(0,500)');
  let v = a.json('viewStats()');
  assert.deepStrictEqual([v.steps.length, v.carry, v.adj, v.lo, v.hi], [1, 500, 320, 1624, 2024]);
  a.run('rest(0)');
  v = a.json('viewStats()');
  assert.deepStrictEqual([v.rest, v.adj, v.lo, v.hi], [true, 0, 1944, 2344]);
});
test('繰り越し: 予定の日は足した分だけ上げ、予定より少なければ少なめ', () => {
  const a = load();
  const r = a.json(`replayCarry([[day(1),2644,2644,500]],1944,2344,TODAY(),TODAY())`);
  assert.deepStrictEqual([r.carry, r.steps[0].lo, r.steps[0].hi, r.steps[0].diff], [0, 2444, 2844, 0]);
  assert.strictEqual(a.json(`replayCarry([[day(1),2144,2144,500]],1944,2344,TODAY(),TODAY())`).carry, -300);
  a.run('plan(0,500)');
  let v = a.json('viewStats()');
  assert.deepStrictEqual([v.plan, v.lo, v.hi], [500, 2444, 2844]);
  a.run('rest(0)');
  assert.strictEqual(a.run('planUp(TODAY())'), 0);
  assert.strictEqual(a.run('planOf(TODAY())'), 500);
});
test('繰り越し: 下限の半分に届かない日と「今日だけ」は使わない', () => {
  const a = load();
  a.run('flat(2,900); flat(0,100)');
  assert.strictEqual(a.json('viewStats()').steps.length, 0);
  a.run('flat(1,3000)');
  assert.strictEqual(a.json('viewStats()').steps.length, 1);
  a.run('S.span=1');
  assert.strictEqual(a.json('viewStats()').adj, 0);
});
test('予定の一言: 前の日数で均等に割り、1日は15%まで', () => {
  const a = load();
  a.run('plan(-3,600)');
  assert(plain(a.run('planHint(1944,2344)')).includes('それまでの3日は1日約200kcal少なめ'));
  a.run('S.days={}; plan(-1,3000)');
  assert(plain(a.run('planHint(1944,2344)')).includes('約320kcal少なめにすると、少しならせます'));
});

/* ===== 運動 ===== */
test('運動: (メッツ−1)×体重×時間×1.05', () => {
  const a = load();
  a.run('S.weight=67');
  assert.strictEqual(a.run('exKcal(3.5,30)'), Math.round(2.5 * 67 * 0.5 * 1.05));
  assert.strictEqual(a.run('exKcal(7,60)'), Math.round(6 * 67 * 1.05));
  assert.strictEqual(a.run('exKcal(0.9,60)'), 0);
});
test('運動: 差し引きの割合 100・50・0%', () => {
  const a = load();
  a.run('flat(0,2000); exr(0,301)');
  for (const [rate, net] of [[100, 1699], [80, 1759], [50, 1849], [0, 2000]]) {
    a.run(`S.exRate=${rate}`);
    assert.strictEqual(a.run('netOf(totals(getDay(TODAY())))'), net, `${rate}%`);
    clean(a.view(), `今日 ${rate}%`);
    assert.strictEqual(a.run('viewStats().ex'), 301, '運動量そのものは引く前');
  }
  a.run('S.exRate=33');
  assert.strictEqual(a.run('exRate()'), 100);
});
test('運動: 前の式の記録は今の式に直し、手で直した数字は残す', () => {
  const a = load();
  const old = Math.round(3.5 * 67 * 0.5 * 1.05);
  assert.strictEqual(a.run(`fresh({mets:3.5,min:30,kcal:${old}}).kcal`), a.run('exKcal(3.5,30)'));
  assert.strictEqual(a.run('fresh({mets:3.5,min:30,kcal:300}).kcal'), 300);
  assert.strictEqual(a.run('fresh({mets:null,min:30,kcal:123}).kcal'), 123);
});

/* ===== 平均と判定 ===== */
test('数値の無い栄養素: 細かい項目は1件でも、主な項目はカロリーの3分の1超で分からない扱い', () => {
  const a = load();
  const miss = i => a.run(`unknownNut(${i}, totals(getDay(TODAY())).miss, [TODAY()])`);
  a.run('food(0, ideal()); food(0, vec({kcal:1000}))'); // 2144 と 1000 → 無い分は 31.8%
  assert(!miss(1), '主な項目は 1/3 以下なら使う');
  a.run('food(0, vec({kcal:200}))');
  assert(miss(1));
  a.run("S.days={}; food(0, ideal()); food(0, ideal().map((v,i)=>i===20?null:v))");
  assert(miss(20), '番号17以上は1件でも');
  assert(!miss(1));
  const tips = a.json("(S.days={}, food(0, vec({kcal:2000})), advise((x=>({T:targets(),avg:x.t,cavg:x.cp,sum:x.t,k:1,miss:x.miss,t:x.t,cp:x.cp}))(totals(getDay(TODAY())))).tips)");
  assert.deepStrictEqual(tips, [], '分からない栄養素にはおすすめを出さない');
});
test('おすすめ: 増やすことをすすめない栄養素は出さず、多すぎは知らせる', () => {
  const a = load();
  a.run('food(0, ideal().map((v,i)=>i===1||i===2?v*0.1:i===16?30:v))');
  const A = a.json('(()=>{const x=totals(getDay(TODAY()));return advise({T:targets(),avg:x.t,cavg:x.cp,sum:x.t,k:1,miss:x.miss,t:x.t,cp:x.cp})})()');
  assert.deepStrictEqual(A.tips.map(t => t.i), [1]);
  assert(A.tips[0].c.length > 0);
  assert.deepStrictEqual(A.over.map(o => o[0]), [16]);
});
test('平均に入れる日: counted・ふり返り・ならし・カレンダーが一致する', () => {
  const a = load();
  a.run(mixed(40));
  const lo = a.run('targets()[0][0]');
  for (const o of [0, 7, 14]) {
    const days = a.json(`[0,1,2,3,4,5,6].map(i=>day(${o}+i)).filter(k=>counted(k,${lo}))`);
    const w = a.json(`wkStat(${o})`);
    assert.strictEqual(w.n, days.length, `wkStat(${o}).n`);
    assert(days.every(k => !a.run(`isRest('${k}')`)));
  }
  for (const n of [3, 7, 30]) {
    const s = a.json(`spanStats(${n})`);
    assert.strictEqual(s.ks.length, a.run(`Array.from({length:${n}},(_,i)=>day(i)).filter(k=>counted(k,${lo})).length`));
  }
  const s = a.json('spanStats(7)'), w = a.json('wkStat(0)');
  assert.deepStrictEqual([s.ks.length, s.net, s.lo, s.hi], [w.n, w.a, w.lo, w.hi]);
  const month = a.json(`Object.keys(S.days).filter(k=>k.startsWith('2026-03')&&k<=TODAY()&&counted(k,${lo}))`);
  const avg = Math.round(month.reduce((x, k) => x + a.run(`netOf(totals(getDay('${k}')))`), 0) / month.length);
  assert(plain(a.run('calCard()')).includes(`平均の差し引き${avg}kcal`), 'カレンダーの平均 ' + avg);
});
test('平均に入れる日: 今日は下限に届くまで入れない', () => {
  const a = load();
  a.run('flat(0,1500)');
  assert(!a.run('counted(TODAY(),1944)'));
  a.run('flat(0,500)');
  assert(a.run('counted(TODAY(),1944)'));
  a.run('flat(1,900)');
  assert(!a.run('counted(day(1),1944)'), '付け忘れ');
});

/* ===== 7日間のまとめ ===== */
const sum3Of = setup => {
  const a = load();
  a.run(setup);
  const r = a.json('sum3()');
  return Object.assign(r.map(x => x[1]), { a });
};
test('まとめ3行: 記録なし・運動だけ・付け忘れだけ', () => {
  assert.strictEqual(sum3Of('').length, 0);
  let [good, care, next] = sum3Of('S.exGoal=0; exr(1,100)');
  const WAIT = 'まだ出せません(食事の記録がたまると出ます。今日の分は、目標の下限に届いてから数えます)'; // 「気をつける点」の下に出るので、悪いことに見えない言い方にする
  assert.deepStrictEqual([good, care, next], ['運動を記録できました', WAIT, '食事の記録が増えると、提案が出ます']);
  [good, care] = sum3Of('S.exGoal=0; flat(1,300)');
  assert.deepStrictEqual([good, care], ['記録が7日中1日つけられました', WAIT]);
});
test('まとめ3行: よかった点(範囲内→たんぱく質→運動)', () => {
  assert(sum3Of('food(1,ideal()); food(2,ideal())')[0].includes('範囲内の日が2日'));
  assert.strictEqual(sum3Of('food(1,ideal().map((v,i)=>i?v:3000))')[0], 'たんぱく質が7日平均で目安に届きました');
  assert.strictEqual(sum3Of('S.exGoal=100; food(1,ideal().map((v,i)=>i===0?3000:i===1?1:v)); exr(1,200)')[0], '運動が目安に届きました');
});
test('まとめ3行: 気をつける点(超過→不足→食べる量→偏りなし)', () => {
  let r = sum3Of('S.exGoal=0; food(1,ideal().map((v,i)=>i?v:3000))');
  assert(r[1].includes('カロリーの差し引き') && r[1].includes('656kcal 多め'), r[1]);
  assert.strictEqual(r[2], '食べる量を少し控えめにしてみましょう');
  assert(!r.a.run('sum3(true)[1][1]').includes('656'), '隠すときは数字を出さない');
  r = sum3Of('food(1,ideal().map((v,i)=>i===16?15:v))');
  assert(r[1].startsWith('塩分が') && r[1].endsWith('多めです'), r[1]);
  assert.strictEqual(r[2], '「食品1」を1回お休みしてみましょう');
  r = sum3Of('food(1,ideal().map((v,i)=>i===14?5:v))');
  assert(r[1].startsWith('食物繊維が') && r[1].endsWith('少なめです'), r[1]);
  assert(r[2].startsWith('食物繊維は、') && r[2].endsWith('で足せます'), r[2]);
  r = sum3Of('S.exGoal=300; food(1,ideal().map((v,i)=>i?v:1500))');
  assert.strictEqual(r[1], 'カロリーの差し引きが、平均で 444kcal 少なめです');
  assert.strictEqual(r[2], '食事を少し足してみましょう');
  r = sum3Of('S.exGoal=0; food(1,ideal())');
  assert.deepStrictEqual([r[1], r[2]], ['大きな偏りはありません', '今の調子で続けてみましょう']);
});
test('まとめ3行: 運動の提案(1日ぶんまではあと○kcal、超えたら1日ぶんを1回)', () => {
  const near2 = 'S.exGoal=300; food(1,ideal().map((v,i)=>i?v:2300)); exr(1,350)';
  let r = sum3Of(near2); // 目安は今日と記録開始後の日 = 2日ぶん 600、残り 250
  assert.strictEqual(r[2], 'あと250kcal 動くと、目安に届きます');
  assert.strictEqual(r.a.run('sum3(true)[2][1]'), 'もう少し動くと、目安に届きます');
  assert.strictEqual(sum3Of(near2.replace('350', '200'))[2], 'まずは、300kcal ぶん動く日を1日つくってみましょう', '残り400は、1日に集めない');
  r = sum3Of('S.exGoal=300; food(6,ideal().map((v,i)=>i?v:2200))');
  assert.strictEqual(r[2], 'まずは、300kcal ぶん動く日を1日つくってみましょう');
  assert.strictEqual(r.a.run('sum3(true)[2][1]'), 'まずは運動する日を1日つくってみましょう');
});

/* ===== 記録から見た消費カロリー ===== */
const BURN = 'for(let k=1;k<=28;k++) flat(k,2000); S.weights={[day(28)]:70,[day(0)]:69};';
test('消費カロリー: 足りないときは何が要るかを出す', () => {
  const a = load();
  assert.strictEqual(a.run('burnCard()'), '');
  a.run('for(let k=1;k<=10;k++) flat(k,2000); S.weights={[day(5)]:70,[day(0)]:69}');
  const t = plain(a.run('burnCard()'));
  assert(t.includes('あと4日分の食事の記録と、2週間あけた体重が要ります'), t);
});
test('消費カロリー: 食べた量の平均 − 体重の変化×7200÷日数', () => {
  const a = load();
  a.run(BURN);
  const B = a.json('burnStats()');
  near(B.use, 2000 + 7200 / 28); // 2点なら、ならした線の傾きは実測の傾きと同じ
  assert.deepStrictEqual([B.span, B.exa, B.eat], [28, 0, 2000]);
  const t = plain(a.run('burnCard()'));
  assert(t.includes('消費は約2260kcal/日') && t.includes('消費より約110kcal少ない'), t);
});
test('消費カロリー: 差し引いている運動の分を目安に足してから比べる', () => {
  const a = load();
  a.run(BURN + 'S.exRate=100; for(let k=1;k<=28;k++) exr(k,300);');
  assert.strictEqual(a.run('burnStats().exa'), 300);
  let t = plain(a.run('burnCard()'));
  assert(t.includes('運動の分(約300kcal/日)を足すと') && t.includes('約190kcal多い'), t);
  a.run('S.exRate=50');
  assert.strictEqual(a.run('burnStats().exa'), 150);
  assert(plain(a.run('burnCard()')).includes('約40kcal多い'));
  a.run('S.hideK=true');
  t = plain(a.run('burnCard()'));
  assert(t.includes('多めの設定です') && !/kcal/.test(t), t);
});
test('消費カロリー: ありえない体重の変化は計算しない', () => {
  const a = load();
  a.run('for(let k=1;k<=28;k++) flat(k,2000); S.weights={[day(28)]:60,[day(0)]:90};');
  assert(plain(a.run('burnCard()')).includes('計算できません'));
});

/* ===== 体重 ===== */
const weights = (a, n, f) => a.run(`S.weights={}; for(let i=${n - 1};i>=0;i--){const d=${n - 1}-i; S.weights[day(i)]=Math.round((${f})*100)/100}`);
const goalText = (goal, n, f) => {
  const a = load();
  a.run(`S.goalW=${goal}`);
  weights(a, n, f);
  const h = a.run('goalLine()');
  clean(h, '目標体重');
  return plain(h);
};
test('体重: ならした線は、間があくほど新しい値を重くする', () => {
  const a = load();
  a.run('S.weights={[day(10)]:70,[day(3)]:68}');
  const v = Object.values(a.json('trend()'));
  near(v[0], 70);
  near(v[1], 70 - (1 - Math.exp(-1)) * 2);
  a.run('S.weights={[day(-1)]:50}');
  assert.deepStrictEqual(a.json('trend()'), {}, '先の日は使わない');
});
test('体重: 目標までの区切り・週数・横ばい・速すぎ・到達', () => {
  assert(/次の区切り.*2〜4週間のペースだと、目標まであと約/.test(goalText(65, 40, '72-d*0.07')));
  assert(goalText(65, 10, '70-d*0.1').includes('この2週間のペース'));
  assert(goalText(65, 30, '70').includes('横ばいです'));
  assert(goalText(65, 30, '68+d*0.05').includes('横ばい'));
  assert(goalText(50, 40, '70-d*0.015').includes('1年以上'));
  assert(goalText(67, 30, '68-d*0.04').includes('これが目標の体重です'));
  assert(goalText(70, 30, '71-d*0.1').startsWith('目標に届いています'));
  assert(goalText(60, 30, '75-d*0.25').includes('ペースが速めです'));
  assert(goalText(60, 2, '70').includes('記録が増えるとペースを出します'));
  assert.strictEqual(goalText(60, 0, '0'), '記録が増えるとペースを出します');
});
test('体重: グラフの下の一言と、目標なし', () => {
  const a = load();
  a.run('S.weights={[day(7)]:66,[day(0)]:65}');
  const s = (66 - (1 - Math.exp(-1))).toFixed(1);
  assert(plain(a.run('weightCard()')).includes(`ならした体重${s}kg`));
  assert.strictEqual(a.run('goalLine()'), '');
  a.run('S.weights={[day(2)]:66,[day(0)]:65}');
  assert.strictEqual(a.run('trendLine()'), '', '7日以上の記録が無い');
});

test('データ: index.html の食品・1食の量・言いかえ・栄養素は、元の表から作った中身と同じ', () => {
  const B = require('../tools/build_foods.js'), r = B.generate();
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(r.stale, [], '料理の行が古い: node tools/dishes.js --write');
  assert(B.apply(HTML, r.blocks) === HTML, 'ずれています: node tools/build_foods.js --write(index.html を直接直したときは、表のほうを直す)');
});

test('データ: server/mcp.ts の栄養素の並びと単位が、表と同じ', () => {
  const B = require('../tools/build_foods.js'), N = B.generate().N;
  const ts = fs.readFileSync(path.join(__dirname, '..', 'server', 'mcp.ts'), 'utf8');
  assert.deepStrictEqual(B.serverDiff(N, B.readServerNutrients(ts)), [], 'server/mcp.ts の N と UNIT を手で直して、配置し直す(データの決まり.md)');
  // 見つける側も確かめる: 単位や順番を変えた写し・読めない写しは、違いになる
  for (const bad of [ts.replace('ca: "mg calcium"', 'ca: "g calcium"'), ts.replace('"kcal", "p", "f"', '"kcal", "f", "p"'), ts.replace('const N = [', 'const NN = [')]) {
    assert(bad !== ts);
    assert(B.serverDiff(N, B.readServerNutrients(bad)).length > 0);
  }
});

/* ===== 目標値のもとにする性別と年齢 ===== */
test('性別と年齢: index.html の REF は targets.csv と同じで、男 30–49 は STD と同じ', () => {
  const a = load(), LIB = require('../tools/foods_lib.js');
  const N = a.json('N'), REF = a.json('REF'), STD = a.json('STD'), rows = LIB.readTable(LIB.FILES.targets).rows;
  const AGES = ['18–29', '30–49', '50–64', '65–74', '75以上'], n = s => (s === '' ? null : Number(s));
  let seen = 0;
  for (const r of rows) {
    const i = N.findIndex(x => x[0] === r.key), j = REF.ids.indexOf(i), age = AGES.indexOf(r['年齢']);
    assert(j >= 0 && age >= 0, `${r.key} ${r['年齢']}`);
    if (r['種類'].includes('(月経あり)')) assert.strictEqual(REF.fe[age], n(r['下限']));
    else assert.deepStrictEqual(REF[r['性別'] === '男' ? 'm' : 'f'][age][j], [n(r['下限']), n(r['上限'])], `${r.key} ${r['性別']} ${r['年齢']}`);
    seen++;
  }
  assert.strictEqual(seen, REF.ids.length * 10 + 3, '表の行と REF のマスが1対1');
  REF.ids.forEach((i, j) => assert.deepStrictEqual(REF.m[1][j], STD[i], N[i][0]));
});
test('性別と年齢: 道具は、男 30–49 が nutrients.csv と違う表と、欠けた行を見つける', () => {
  const B = require('../tools/build_foods.js'), LIB = require('../tools/foods_lib.js'), os = require('os');
  const N = B.generate().N, std = load().json('STD'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karada-t-')), file = path.join(dir, 't.csv');
  const src = fs.readFileSync(LIB.FILES.targets, 'utf8');
  for (const bad of [src.replace('ca,男,30–49,750', 'ca,男,30–49,760'), src.replace(/^mg,女,18–29.*\r?\n/m, '')]) {
    assert(bad !== src);
    fs.writeFileSync(file, bad);
    const errors = [];
    B.readTargets(N, std, errors, file);
    assert(errors.length > 0);
  }
  fs.rmSync(dir, { recursive: true });
});
const IRON = "N.findIndex(n=>n[0]==='fe')", FIB_ = "N.findIndex(n=>n[0]==='fib')";
test('性別と年齢: 選ばないあいだは今までと同じ。年齢だけでも変わらない', () => {
  const a = load(), before = a.json('targets()');
  assert.deepStrictEqual(a.json('S.ref'), { sex: '', age: '', iron: '' });
  a.change({ id: 'by', value: '1950' });
  assert.deepStrictEqual(a.json('targets()'), before);
  assert(!a.run('aiText()').includes('目標値:') && !a.run('mdText(30)').includes('目標値:'));
  a.change({ id: 'by', value: '' }); a.click('myref', { k: 'sex', v: 'm' });
  assert.deepStrictEqual(a.json('targets()'), before, '男性で年齢を選ばない = 30〜49歳 = 今の値');
});
test('性別と年齢: 選ぶと表の値になり、糖質の目安は食物繊維の目安を使う。鉄は月経の有無で変わる', () => {
  const a = load(), kcal = a.json('targets().slice(0,4)');
  a.click('myref', { k: 'sex', v: 'f' });
  assert.deepStrictEqual(a.json(`targets()[${FIB_}]`), [18, null]);
  assert.deepStrictEqual(a.json('targets().slice(0,4)'), kcal, 'カロリーと三大栄養素は変わらない');
  assert.deepStrictEqual(a.json('targets()[32]'), [a.run('r1(targets()[3][0]-18)'), a.run('r1(targets()[3][1]-18)')]);
  const fe = (age, iron) => { a.run(`S.ref={sex:'f',age:'${age}',iron:'${iron}'}`); return a.run(`targets()[${IRON}][0]`); };
  assert.deepStrictEqual(['18', '30', '50', '65', '75'].map(x => fe(x, '')), [10, 10.5, 6, 6, 5.5]);
  assert.deepStrictEqual([fe('30', 'no'), fe('50', 'yes'), fe('65', 'yes')], [6, 10.5, 6]);
  assert(a.run('aiText()').includes('目標値: 女性 65〜74歳の基準'));
  assert(a.run('mdText(30)').includes('- 目標値: 女性 65〜74歳の基準'));
  a.run("S.ref={sex:'f',age:'30',iron:''}; tab='goals'");
  assert(a.view().includes('data-k="iron"'));
  a.run("S.ref={sex:'m',age:'30',iron:''}");
  const h = a.view(); assert(!h.includes('data-k="iron"') && h.includes('18歳未満の方と、妊娠中・授乳中の方向けの目安'));
  clean(h, '目標');
});
test('性別と年齢: 手で直した数字は残り、前の初期値と同じ側だけが新しい基準に移る。戻すと元どおり', () => {
  const a = load();
  const ca = a.run("N.findIndex(n=>n[0]==='ca')"), mg = a.run("N.findIndex(n=>n[0]==='mg')"), salt = a.run("N.findIndex(n=>n[0]==='salt')"), fe = a.run(IRON);
  // ca は下限だけ、mg は両側、salt は上限を直した。fe は上限だけ(女性の下限より小さい値)
  a.run(`S.my={${ca}:[800,2500],${mg}:[400,600],${salt}:[null,6],${fe}:[7.5,9],1:[90,150]}`);
  const before = a.json('targets()');
  a.click('myref', { k: 'sex', v: 'f' });
  assert.deepStrictEqual(a.json(`targets()[${ca}]`), [800, 2500], '直した下限は残る');
  assert.deepStrictEqual(a.json(`targets()[${mg}]`), [400, 600]);
  assert.deepStrictEqual(a.json(`targets()[${salt}]`), [null, 6]);
  assert.deepStrictEqual(a.json('targets()[1]'), [90, 150], '基準が変わらない行はそのまま');
  assert.deepStrictEqual(a.json(`S.my[${fe}]`), [10.5, 9], '直していない下限は新しい基準へ');
  assert.deepStrictEqual(a.json(`targets()[${fe}]`), [9, 9], '下限が上限を超えたら、基準の側を合わせて見せる');
  a.click('myref', { k: 'sex', v: '' });
  assert.deepStrictEqual(a.json('targets()'), before);
  // 上限だけ直していた行は、上限が残り、下限が移る
  a.run(`S.my={${ca}:[750,2000]}`);
  a.click('myref', { k: 'sex', v: 'f' });
  assert.deepStrictEqual(a.json(`targets()[${ca}]`), [650, 2000]);
  // 両方とも前の初期値と同じ行は、直していない扱い
  a.run(`S.my={${ca}:[650,2500]}`);
  a.click('myref', { k: 'sex', v: 'm' });
  assert.deepStrictEqual(a.json('S.my'), {});
});
test('性別と年齢: 保存・読み込み・同期の形。おかしい値は落とす。案内にも出る', () => {
  const a = load();
  assert.deepStrictEqual(a.json("cleanState({days:{},ref:{sex:'x',age:30,iron:'<b>'}}).ref"), { sex: '', age: '', iron: '' });
  assert.deepStrictEqual(load({ ref: { sex: 'f', age: '50', iron: 'yes' } }).json('settingsOut().ref'), { sex: 'f', age: '50', iron: 'yes' });
  assert.deepStrictEqual(load({ ref: 'broken' }).json('S.ref'), { sex: '', age: '', iron: '' });
  // 前の版で合わせた控え(ref なし)と、ほかの端末で選んだ値
  a.run("var old=settingsOut(); delete old.ref; C={token:'t',sent:JSON.stringify(old)}; mergeSettings(Object.assign({},old,{ref:{sex:'f',age:'65',iron:''}}))");
  assert.deepStrictEqual(a.json('S.ref'), { sex: 'f', age: '65', iron: '' });
  const g = load();
  g.view(); assert(g.view().includes('data-act="myref" data-k="sex"') && plain(g.view()).includes('国の基準は男女で分かれています'));
  g.click('myref', { k: 'sex', v: 'f' });
  assert.deepStrictEqual(g.json('[S.guide,wstep]'), [2, 1], '選んでも画面は進まず、飛ばせる');
  clean(g.view(), '案内');
});

/* ===== ID(クラウドの合言葉) ===== */
const CODE = 'ab'.repeat(24);
test('ログアウト: 先にIDとと注意を見せ、もう一度押すまで消さない', () => {
  const a = load();
  a.run(`C={token:'${CODE}',known:{},queue:[{op:'del',id:'x'}],ai:true}; csave()`);
  a.click('cstop');
  const s = a.sheet();
  assert(s.includes(CODE) && s.includes('data-act="idcopy"') && s.includes('data-act="cout"') && s.includes('開くことも消すこともできなくなります') && s.includes('AI用のURLは使えるまま') && s.includes('1件'));
  assert(a.run('C!==null') && a.store['karada.cloud'], 'まだやめていない');
  a.click('close');
  assert(a.run('C!==null'));
  a.click('cstop'); a.click('cstopgo');
  assert(a.run('C===null') && !a.store['karada.cloud']);
});
test('ID: 「はじめに」の3歩目で作ると、そのまま見せて、メールの文ができる。作らずに始めることもできる', () => {
  const start = () => { const a = load(); a.run("cloudStart=async()=>{C={token:'" + CODE + "',known:{},queue:[]};cstat='ok'}"); a.view(); a.run("setRef('y',1985);setRef('sex','m')"); a.click('wnext'); a.click('wnext'); return a; };
  const a = start(); let v = a.view();
  assert(isWelcome(v) && v.includes('data-act="wid"') && v.includes('data-act="wstart"') && plain(v).includes('クラウドの両方に残'), '作る前に、クラウドにも残ることを言う');
  a.run('C===null') || assert.fail('押すまで作らない');
  a.click('wid'); v = a.view();
  assert(isWelcome(v) && v.includes('EMZ-' + CODE) && v.includes('data-act="idmail"') && v.includes('data-act="wstart"') && !v.includes('data-act="wback"'));
  const href = v.match(/href="(mailto:[^"]+)"/)[1], body = decodeURIComponent(href.split('body=')[1]);
  assert(href.startsWith('mailto:?subject=') && body.includes('ID: EMZ-' + CODE) && body.includes('https://example.test/karada/') && body.includes('\n') && !body.includes('\\n') && !/[{}]/.test(body));
  assert.strictEqual(a.run(`idRead(${JSON.stringify(body)})`), CODE, 'メールの文ごと貼っても通る');
  assert(body.includes('https://example.test/karada/#id=EMZ-' + CODE + '\n') && body.includes(a.run("t('app.sub')")) && body.includes('健康管理アプリ') && decodeURIComponent(href).includes('カロリー管理'), 'リンクと、何のアプリかと、さがすときの言葉が入る');
  a.click('wstart'); v = a.view();
  assert(!isWelcome(v) && a.run('S.guide') === 1);
  const b = start(); b.click('wstart'); assert(!isWelcome(b.view()) && b.run('C===null'));
});
test('ID: 保存していない人には今日の画面に1行。メール・コピー・×のどれかで消える。使い始めの人には出さない', () => {
  const a = load({ guide: 1 }); a.run(`C={token:'${CODE}',known:{},queue:[]}`);
  assert(a.view().includes('data-act="idsheet"')); a.click('idsheet'); assert(a.sheet().includes('EMZ-' + CODE)); a.click('idmail');
  assert(a.run('C.kept') === 1 && !a.view().includes('data-act="idx"'));
  const day = n => ({ foods: [{ id: 'f' + n, n: '卵', g: 50, m: 0, v: [70] }], ex: [] });
  const two = load({ guide: 1, days: { '2026-03-01': day(1), '2026-03-02': day(2) } }), three = load({ guide: 1, days: { '2026-03-01': day(1), '2026-03-02': day(2), '2026-03-03': day(3) } });
  assert(!two.view().includes('data-act="idset"') && three.view().includes('data-act="idset"'));
  three.click('idx'); assert(!three.view().includes('data-act="idset"') && !load(three.store['karada.v1']).view().includes('data-act="idset"'));
});
test('メールのリンク: IDが入った窓が出る。押すまでつながない。画面の上の欄からIDを消す', () => {
  const L = '#id=EMZ-' + CODE, C0 = t => ({ 'karada.cloud': JSON.stringify({ token: t, known: {}, queue: [] }) });
  const a = load(undefined, {}, null, null, L);
  assert(a.sheet().includes('EMZ-' + CODE) && a.sheet().includes('data-act="cjoingo"') && a.sheet().includes('自分で自分に送ったもの') && a.run('C===null') && a.run('location.hash') === '');
  a.run('var calls=[]; cloudStart=t=>calls.push(t)'); a.click('cjoingo'); assert.deepStrictEqual(a.json('calls'), [CODE]);
  const b = load({ guide: 1 }, C0('cd'.repeat(24)), null, null, L);
  assert(b.sheet().includes('data-act="cswitch"') && b.sheet().includes('cdcd') && b.sheet().includes('abab') && b.run('C.token') === 'cd'.repeat(24), '別のIDなら、切りかえを聞く');
  const c = load({ guide: 1 }, C0(CODE), null, null, L); assert(!c.sheet().includes('cswitch') && !c.sheet().includes('cjoingo'), '同じIDなら、窓は出ない');
  for (const bad of ['#id=EMZ-123', '#x', '#' + CODE]) assert(!load(undefined, {}, null, null, bad).sheet().includes('cjoingo'), bad);
});
/* サーバーが gone・busy を返す時(今の本番は返さない。土台の設計図 1章・段1)。reply が言葉なら、その言葉で断る。null なら通す */
function refusing(a) {
  const net = { reply: null, calls: [] };
  a.put({ fetch: async (url, o) => { const fn = url.split('/rpc/')[1]; net.calls.push(fn); const why = typeof net.reply === 'function' ? net.reply(fn) : net.reply;
    return why ? { ok: false, status: 400, text: async () => JSON.stringify({ message: why }) } : { ok: true, status: 200, text: async () => (/kr_(pull|join)/.test(fn) ? JSON.stringify({ rev: 1, same: true }) : '') }; } });
  return net;
}
const settle = () => new Promise(ok => setImmediate(ok));
const QUEUED = () => ({ 'karada.cloud': JSON.stringify({ token: CODE, rev: 1, known: {}, sent: '', queue: [{ op: 'put', id: 'p1', day: '2026-03-15', kind: 'weight', data: { kg: 60 } }, { op: 'del', id: 'old1' }] }) });
test('gone: 送るのも受けるのもやめて、送り待ち(消すも)を残す。開き直しても同じ。やめる道は「クラウド保存だけやめる」', async () => {
  const a = load({ guide: 1 }), b0 = QUEUED(); // 先にアプリを開いてから、控えを入れる(開いた時の通信と混ざらないように)
  a.run(`C=${b0['karada.cloud']}; csave()`);
  const net = refusing(a); net.reply = 'gone';
  await a.run('cloudFlush()');
  assert.deepStrictEqual(a.json('C.queue.map(q=>q.op+":"+q.id)'), ['put:p1', 'del:old1']);
  assert(a.run('C.gone===1&&!C.rej&&!rejNote') && JSON.parse(a.store['karada.cloud']).gone === 1);
  assert.deepStrictEqual(net.calls, ['kr_save'], '1件目で手を止める');
  await a.run('cloudPull()'); await a.run('cloudFlush()');
  a.run("food(0,vec({kcal:100}),{id:'n1'});save()"); a.run("rec(0).foods[0].g=50;save()"); await settle();
  assert.strictEqual(net.calls.length, 1, 'このあとは、何も呼ばない');
  const ids = a.json('C.queue.map(q=>q.op+":"+q.id)');
  assert(ids.includes('put:p1') && ids.includes('del:old1') && ids.filter(x => x === 'put:n1').length === 1 && a.json("C.queue.find(q=>q.id==='n1').data.g") === 50, '同じ記録は最後の操作だけ');
  const b = load(undefined, { ...a.store }); const bn = refusing(b); await b.run('cloudPull()'); b.run("tab='settings'");
  const v = b.view();
  assert(bn.calls.length === 0 && b.run('C.gone===1&&C.queue.length') === ids.length, '開き直しても、呼ばず、残る');
  assert(v.includes('使えなくなりました') && v.includes('IDが使えません') && !v.includes('data-act="idsheet"') && v.includes('data-act="cstop"'));
  b.click('cstop'); const s = b.sheet();
  assert(s.includes('data-act="cstopgo"') && !s.includes('data-act="cout"') && s.includes(ids.length + '件'));
  b.click('cstopgo'); assert(b.run('C===null') && b.run('getDay(TODAY()).foods.length') === 1, '端末の記録は残る');
});
test('busy: 圏外と同じ扱い。送り待ちに残り、あとで送られる。断られた控えには入れない', async () => {
  const a = load({ guide: 1 }); a.run(`C=${QUEUED()['karada.cloud']}; csave()`);
  const net = refusing(a); net.reply = 'busy';
  await a.run('cloudFlush()');
  assert(a.run("C.queue.length===2&&!C.rej&&!C.gone&&cstat==='off'"));
  net.reply = null; await a.run('cloudFlush()');
  assert(a.run("C.queue.length===0&&cstat==='ok'") && net.calls.filter(x => x === 'kr_del').length === 1);
  a.run("C.sent='';C.sdirty=true"); net.reply = fn => (fn === 'kr_settings' ? 'busy' : null); await a.run('cloudFlush()');
  assert(a.run("C.sdirty===true&&setRej===null"), '設定も、断られた扱いにしない');
});
test('はじめてつなぐ時の busy・gone は、理由を知らせてつながない。IDを確かめる時の gone は、ログインを押せない', async () => {
  for (const [why, word] of [['busy', '混み合っています'], ['gone', '使えなくなりました'], ['net', '通信できる所']]) {
    const a = load({ guide: 1 }); refusing(a).reply = why;
    await a.run(`cloudStart('${CODE}')`);
    assert(a.run('C===null') && a.alerts.some(m => m.includes(word)), why);
  }
  const b = load({ guide: 1 }); refusing(b).reply = 'gone'; b.run(`joinSheet('${CODE}')`); await settle();
  assert(b.$('#who').textContent.includes('使えなくなりました') && b.$('#sheet [data-act="cjoingo"]').disabled === true);
});
test('リンクから開いた時: 注意を出す。記録がある端末は、印を付けるまでログインも切りかえもできない', () => {
  const L = '#id=EMZ-' + CODE, WITH = { guide: 1, days: { '2026-03-15': { foods: [{ id: 'a', n: 'ごはん', g: 100, m: 0, v: [] }], ex: [] } } };
  const empty = load(undefined, {}, null, null, L);
  assert(empty.sheet().includes('あなたの記録が相手に見えます') && !empty.sheet().includes('id="mine"'), '記録が無ければ、注意だけ');
  const a = load(WITH, {}, null, null, L); a.run('var calls=[]; cloudStart=t=>calls.push(t)');
  assert(a.sheet().includes('id="mine"') && /data-act="cjoingo" disabled/.test(a.sheet()));
  a.click('cjoingo'); assert.deepStrictEqual(a.json('calls'), [], '印が無ければ、何も送らない');
  a.change({ id: 'mine', checked: true }); assert(a.$('#sheet [data-act="cjoingo"]').disabled === false);
  a.click('cjoingo'); assert.deepStrictEqual(a.json('calls'), [CODE]);
  const b = load(WITH, { 'karada.cloud': JSON.stringify({ token: 'cd'.repeat(24), known: {}, queue: [] }) }, null, null, L);
  b.run('var out=[]; cloudOut=(x,n)=>out.push(n)');
  assert(b.sheet().includes('id="mine"') && b.sheet().includes('あなたの記録が相手に見えます'));
  b.click('cswitch'); assert.deepStrictEqual(b.json('out'), []);
  b.change({ id: 'mine', checked: true }); b.click('cswitch'); assert.deepStrictEqual(b.json('out'), [CODE]);
  const typed = load(WITH); typed.run(`joinSheet('${CODE}')`); assert(!typed.sheet().includes('id="mine"') && !typed.sheet().includes('相手に見えます'), 'IDを自分で入れた時は、聞かない');
});
test('書き出しの読みこみ: 日記の公開の印(pub)を落とす。日記の文は残る', () => {
  const file = { guide: 1, days: { '2026-03-15': { foods: [], ex: [], notes: [{ id: 'd1', text: 'ひるごはん', post: 'm1', pub: 'flow' }, { id: 'd2', text: 'ざつだん', chat: true, pub: 'page' }] } } };
  const a = load({ guide: 1 }); a.run(`var FileReader=class{readAsText(x){this.result=x;this.onload()}}`);
  a.change({ id: 'imp', files: [JSON.stringify(file)], value: 'x' });
  const notes = a.json("S.days['2026-03-15'].notes");
  assert.deepStrictEqual(notes.map(n => n.text), ['ひるごはん', 'ざつだん']);
  assert(notes.every(n => n.pub === undefined), JSON.stringify(notes));
});
test('×とコピー: どの画面でも同じ部品。AI用のURLは伏せて出し、コピーで全部が写る', () => {
  assert(!/class="round"[^>]*data-act="close"/.test(HTML) && (HTML.match(/class="xbtn"/g) || []).length === 1);
  const a = load(); a.run("S.guide=1;C={token:'t',ai:true,aik:'secretkey',known:{},queue:[]};tab='settings';var out=[];navigator.clipboard={writeText:x=>{out.push(x);return Promise.resolve()}}");
  const v = a.view(); assert(v.includes('data-act="aiurlcopy"') && v.includes('data-act="hkcopy"') && !v.includes('secretkey') && !v.includes('data-act="aicopy"'));
  a.click('aiurlcopy'); a.click('hkcopy');
  assert(/\/functions\/v1\/mcp\/secretkey$/.test(a.json('out')[0]) && a.json('out')[1] === a.json('out')[0] + '/health' && !a.run('C.kept'));
});
test('AIとつなぐ: Muse などに切りかえると、頼む文が1回で丸ごと写り、鍵は文に入らず別に写る', () => {
  const a = load(); a.run("S.guide=1;C={token:'t',ai:true,aik:'secretkey',known:{},queue:[]};tab='settings';var out=[];navigator.clipboard={writeText:x=>{out.push(x);return Promise.resolve()}}");
  assert(!a.view().includes('data-act="aimsgcopy"') && !a.view().includes('data-act="aikeycopy"'), 'はじめは Claude だけ');
  a.click('aiwho', { v: 'muse' }); const v = a.view();
  assert(v.includes('data-act="aimsgcopy"') && v.includes('data-act="aikeycopy"') && !v.includes('data-act="aiurlcopy"') && !v.includes('secretkey'));
  a.click('aimsgcopy'); a.click('aikeycopy'); const [msg, key] = a.json('out');
  assert(msg.startsWith('カスタムコネクターを作ってください。\n') && /\nhttps:\/\/[^\s]+\/functions\/v1\/mcp$/.test(msg), 'URLは最後の1行');
  assert(!msg.includes('secretkey') && !/[{}\\]/.test(msg) && key === 'secretkey');
  a.click('aiwho', { v: 'claude' }); assert(a.view().includes('data-act="aiurlcopy"') && !a.view().includes('data-act="aikeycopy"'));
});
test('AIの伝言板: 開いている日の新しい1つを上に出し、窓に日の新しい順。印・グー・名前と時刻が残り、日をまたいで消せる', () => {
  const T = load(), d = n => T.run(`shift(TODAY(),${-n})`), food = [{ id: 'f', n: '卵', g: 50, m: 0, v: [70] }];
  const a = load({ guide: 1, days: { [d(0)]: { foods: food, ex: [], notes: [{ id: 'n1', text: '朝の分', ai: true, by: 'Claude', at: '05:00' }, { id: 'n2', text: '夕の分', ai: true, by: 'Muse', at: '14:00' }] }, [d(1)]: { foods: food, ex: [], notes: [{ id: 'n0', text: '前のメモ' }] } } });
  a.run('cmSet=new Set();render()'); const v = a.view();
  assert(v.includes('夕の分') && !v.includes('朝の分') && v.includes('Muse') && v.includes('14:00'));
  assert(v.indexOf('card board') > v.indexOf('class="hero"'), '伝言板は、食べた量より下'); assert.deepStrictEqual(a.json('cmNew().map(x=>x.id)'), ['n0', 'n1', 'n2']); assert.deepStrictEqual(a.json('cmTop().map(x=>x.id)'), ['n0', 'n1', 'n2']);
  a.click('board'); const s = a.sheet(); assert(s.indexOf('夕の分') < s.indexOf('朝の分') && s.indexOf('朝の分') < s.indexOf('前のメモ') && s.includes('>AI<'));
  assert.deepStrictEqual(a.json('cmNew()'), [], '窓で見たら、印は消える');
  a.click('react', { k: d(0), id: 'n1', f: 'gb', v: '1' }); assert.deepStrictEqual(a.json("cleanNote(S.days[TODAY()].notes[0])"), { text: '朝の分', ai: true, by: 'Claude', gb: 1, at: '05:00' });
  a.click('react', { k: d(1), id: 'n0', f: 'gb', v: '-1' }); assert.strictEqual(load(a.store['karada.v1']).run(`S.days['${d(1)}'].notes[0].gb`), -1, '前のメモの反応も、開き直して残る');
  // 返事:今日の記録に足し、元の伝言の下に出る。AIの返事が付くと待ちが消え、今日の画面の上にも出る
  a.click('boardre', { id: 'n0' }); assert(a.sheet().includes('id="btx"')); a.run("$('#btx').value='  鶏肉がない '"); a.click('boardsend');
  const mine = a.json('S.days[TODAY()].notes').find(n => n.me); assert.deepStrictEqual([mine.text, mine.to, mine.ai], ['鶏肉がない', 'n0', undefined]);
  assert.deepStrictEqual(load(a.store['karada.v1']).json('S.days[TODAY()].notes').find(n => n.me), mine, '開き直しても同じ');
  let u = a.sheet(); assert(u.indexOf('前のメモ') < u.indexOf('鶏肉がない') && u.includes(a.run("t('board.wait')")) && !u.includes('id="btx"')); assert.deepStrictEqual(a.json('cmNew()'), [], '自分の分は新着にしない');
  a.run(`S.days[TODAY()].notes.push({id:'r1',text:'では豆腐で',ai:true,by:'Muse',to:'${mine.id}',at:'23:59'});boardDraw();render()`); u = a.sheet();
  assert(u.indexOf('鶏肉がない') < u.indexOf('では豆腐で') && !u.includes(a.run("t('board.wait')"))); assert(a.view().includes('では豆腐で'));
  assert.strictEqual(a.json('boardThreads().find(h=>h.root.n.id==="n0").re.length'), 2, '返事への返事も、同じ伝言にまとめる');
  a.run("S.days[TODAY()].notes.push({id:'c1',text:'輪1',ai:true,to:'c2'},{id:'c2',text:'輪2',ai:true,to:'c1'})"); assert.strictEqual(a.json("boardThreads().filter(h=>/輪/.test(h.root.n.text)).length"), 2, '輪になっていても、消えずに出る');
  a.click('delnote', { k: d(1), id: 'n0' }); assert(!a.sheet().includes('前のメモ') && a.sheet().includes('鶏肉がない'), '元が消えても、返事は残る'); a.run('closeSheet()'); assert.strictEqual(a.run('boardN'), 0);
  const e = load({ guide: 1 }); e.click('board'); assert(e.sheet().includes(e.run("t('board.empty')")));
});
test('AIに聞いてみよう: つないだのに7日使っていない人と、3日記録してつないでいない人にだけ出る。×で30日。文はホームページと同じ', () => {
  const T = load(), d = n => T.run(`shift(TODAY(),${-n})`), day = i => ({ foods: [{ id: 'f' + i, n: '卵', g: 50, m: 0, v: [70] }], ex: [] });
  const days = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [d(i), day(i)])), on = a => a.view().includes('data-act="aitips"');
  assert(!on(load({ guide: 1, idHint: 2, days: days(2) })) && on(load({ guide: 1, idHint: 2, days: days(3) })), '3日記録してから');
  const a = load({ guide: 1, days: days(3) }); a.run("C={token:'t',kept:1,ai:true,aik:'k',known:{},queue:[]};render();var out=[];navigator.clipboard={writeText:x=>{out.push(x);return Promise.resolve()}}");
  assert(on(a)); a.run("S.days[TODAY()].foods[0].ai=true"); assert(!on(a), 'AIが書いたら出さない'); a.run("delete S.days[TODAY()].foods[0].ai");
  a.click('aitips'); const s = a.sheet(); assert((s.match(/data-act="aitipcopy"/g) || []).length === 6 && !s.includes('data-act="aitipgo"') && !s.includes('{app}'));
  a.click('aitipcopy', { v: 'menu' }); const page = fs.readFileSync(path.join(__dirname, '..', 'tips.html'), 'utf8');
  assert(page.includes('<p>' + a.json('out')[0] + '</p>')); for (const x of a.json('AITIPS.map(aiTipText)')) assert(page.includes('<p>' + x + '</p>'), x);
  a.click('aitipx'); assert(!on(a)); a.run('S.aiTip=shift(TODAY(),-29)'); assert(!on(a)); a.run('S.aiTip=shift(TODAY(),-30)'); assert(on(a));
});
test('栄養素の行: 「何分の何」と%を出し、行の下に、何を食べてこの数字になったかを多い順に3つ出す(窓の内訳と同じ物)', () => {
  const a = load(); a.run("S.guide=1;S.days={};food(0,FOODS[foodAt('jp-0317')].slice(FV));render()");
  const rows = v => v.split('<button class="nut ').slice(1).map(x => x.split('</button>')[0]);
  let v = a.view(), row = rows(v).find(x => x.includes('>カルシウム')); const T = a.json('targets()[IX.ca]');
  assert(row.startsWith('under') && row.includes('/' + a.run('fmt(targets()[IX.ca][0],IX.ca)') + 'mg') && /class="pc num">\d+%</.test(row));
  assert(T[0] === 750 && /今日あと\d+mg/.test(row) && !/コップ1杯で/.test(v), '候補は一覧に出さない(行を押した窓にある)');
  const eatOf = r => ((r.split('class="eat">')[1] || '').match(/<span>.*?<\/span>/g) || []).map(x => x.replace(/<[^>]+>/g, ''));
  assert.strictEqual(eatOf(row).length, 1, row); // 1品だけ:その品と、行と同じ%
  assert.strictEqual(eatOf(row)[0].match(/(\d+)%$/)[1], row.match(/class="pc num">(\d+)%/)[1]);
  // 4品入れると3つ。多い順で、足しても行の%をこえない。足りている行にも出る。窓の上から3つと同じ名前・同じ%
  a.run("['jp-0317','jp-1834','jp-0001','jp-1500'].forEach((k,j)=>{const i=foodAt(k);if(i>=0)food(j%3,FOODS[i].slice(FV))});render()"); v = a.view();
  let seen = 0;
  for (const r of rows(v)) { const e = eatOf(r); if (!e.length) continue; seen++;
    assert(e.length <= 3, r); const pcs = e.map(x => /%$/.test(x) ? +x.match(/(\d+)%$/)[1] : null), top = r.match(/class="pc num">(\d+)%/);
    if (top && pcs.every(x => x != null)) { assert(pcs.every((x, i) => !i || x <= pcs[i - 1]), e.join('/')); assert(pcs.reduce((s, x) => s + x, 0) <= +top[1] + 2, e.join('/') + ' > ' + top[1]); }
    const i = +r.match(/data-i="(\d+)"/)[1]; a.run(`nutSheet(${i})`);
    const src = a.sheet().split('<div class="src">').slice(1, 1 + e.length).map(x => x.split('</span>')[0].replace(/<[^>]+>/g, '').replace(/\(.*?\)/g, ''));
    assert.deepStrictEqual(e.map(x => x.replace(/ [^ ]+$/, '')), src, '窓と同じ順・同じ名前'); a.run('closeSheet()'); }
  assert(seen >= 5, '行の下の内訳が出ている: ' + seen);
  assert(rows(v).some(r => !r.startsWith('under') && r.includes('class="eat"')), '足りている行にも出す');
  assert(!rows(v).find(x => x.includes('data-i="' + a.run('IX.kcal') + '"')).includes('class="eat"'), 'カロリーの行には出さない');
  const z = load(); z.run("S.guide=1;S.days={};render()"); assert(!z.view().includes('class="eat"'), '何も食べていない日は出さない');
  // どの栄養素にも、印を付けた食材が3つ以上ある。会社の商品は出さない
  const few = a.json("N.map((n,i)=>NOSUG.includes(i)||targets()[i][0]==null?null:[n[1],suggFor(i,targets(),FOODS,10)]).filter(x=>x&&(x[1].length<3||x[1].some(y=>!EXFOOD.has(rowKey(y.f))))).map(x=>[x[0],x[1].length])");
  assert.deepStrictEqual(few, []);
  a.run('nutSheet(IX.ca,0)'); assert((a.sheet().match(/data-act="sugg"/g) || []).length === 10);
});
test('記録を直す窓: カロリーしか無い記録(AI が書いた物など)は、「—」の訳を1行で言う。数字のある記録には出さない', () => {
  const a = load({ guide: 1 }); a.run("S.days[TODAY()]={foods:[{id:'k1',n:'ローストビーフ',g:100,m:0,v:[171]},{id:'k2',n:'卵',g:50,m:0,v:[70,6,5,0.2]}],ex:[]};render()");
  const note = a.run("t('food.prev.kcalOnly')"); assert(note.includes('カロリーだけ'));
  a.run("editFood('k1')"); assert.strictEqual(a.run("$('#pnone').textContent"), note); a.run('closeSheet()');
  a.run("editFood('k2')"); assert.strictEqual(a.run("$('#pnone').textContent"), '');
});
test('ID: 頭の EMZ- は有っても無くても通り、1字でも足りない・多いものは断る', () => {
  const a = load();
  for (const x of [CODE, 'EMZ-' + CODE, ' emz-' + CODE.toUpperCase() + '\n']) assert.strictEqual(a.run(`idRead(${JSON.stringify(x)})`), CODE);
  for (const x of ['', 'EMZ-', CODE.slice(1), CODE + 'a']) assert.strictEqual(a.run(`idRead(${JSON.stringify(x)})`), '');
});
test('食品の一覧: ふだんは1食の量のカロリー、栄養素で並べ替えたときは100gあたり。1食の量が無い食品は100gあたり', () => {
  const a = load(); a.run('foodSheet(1)'); const egg = "allFoods().find(f=>f[0]==='卵')", none = "allFoods().find(f=>f[0]==='さんま')"; a.run(`delete UNIT[rowKey(${none})]`); // 表の食品には、いまは全部に量がある。量の無い食品(自分で足した物など)の代わりに、1品から外す
  const show = f => plain(a.run(`pu(${f},IX.kcal+FV)+'/'+perText(${f})`));
  a.run("fs.sort=''"); assert.strictEqual(show(egg), '71/1個(50g)'); assert(show(none).endsWith('100gあたり'));
  a.run('fs.sort=IX.d'); assert.strictEqual(show(egg), '142/100gあたり');
});
test('IDを入れる: 記録がまだ無い端末では短い文。1件でもあれば、合わさり方を全部見せる', () => {
  const a = load(); a.run(`joinSheet('${CODE}')`);
  assert(!a.sheet().includes('<li>') && plain(a.sheet()).includes('まだ記録がありません') && a.sheet().includes('data-act="cjoingo"'));
  for (const st of [{ days: { '2026-03-01': { foods: [{ id: 'f1', n: '卵', g: 50, m: 0, v: [70] }], ex: [] } } }, { weights: { '2026-03-01': 60 } }]) {
    const b = load(st); b.run(`joinSheet('${CODE}')`); assert.strictEqual((b.sheet().match(/<li>/g) || []).length, 6);
  }
});
test('IDを入れる: 起きることを見せてから、確かめたあとでだけつなぐ', () => {
  const a = load();
  a.run(mixed(3));
  a.run(`var calls=[]; cloudStart=t=>calls.push(t); prompt=()=>' ${CODE.toUpperCase()} '`);
  a.click('cjoin');
  assert(a.sheet().includes(`いま${a.run('Object.keys(localEntries()).length')}件`) && a.sheet().includes('クラウドに送られ') && a.sheet().includes('置きかわります') && a.sheet().includes('混ぜたくない場合'));
  assert.deepStrictEqual(a.json('calls'), []);
  a.click('cjoingo'); a.click('cjoingo');
  assert.deepStrictEqual(a.json('calls'), [CODE], '1回だけつなぐ');
  a.run("prompt=()=>'short'"); a.click('cjoin');
  assert.strictEqual(a.alerts.length, 1);
});
test('ペーストのボタン: コピーしたIDを、押すだけで入れて次へ進む。読めない時は手で入れてもらう', async () => {
  const mk = clip => { const a = load(); a.run(`${clip};var went=[],msg={},box={value:'',focus(){went.push('focus')}};var $0=document.querySelector.bind(document);document.querySelector=q=>q==='#dlgi'?box:q==='#dlge'?msg:$0(q);dlgClose=ok=>went.push(ok)`); return a; };
  const a = mk(`navigator.clipboard={readText:async()=>' EMZ-${CODE} '}`); await a.run("pasteInto('dlgi')");
  assert.strictEqual(a.run('box.value'), 'EMZ-' + CODE); assert.deepStrictEqual(a.json('went'), [true]);
  for (const bad of ['navigator.clipboard={readText:async()=>{throw 1}}', 'navigator.clipboard=undefined', "navigator.clipboard={readText:async()=>''}"]) {
    const b = mk(bad); await b.run("pasteInto('dlgi')");
    assert.deepStrictEqual(b.json('went'), ['focus']); assert.strictEqual(b.run('msg.hidden'), false); assert(b.run('msg.textContent').includes('長押し'));
  }
});
test('IDを入れる: だれのIDかを、つなぐ前に読むだけで見せる。無いIDなら押せない。圏外なら今までどおり', async () => {
  const mk = async (back, st) => { const a = load(st); a.run(`var asked=[],el={},btn={};var $1=document.querySelector.bind(document);document.querySelector=q=>q==='#who'?el:q.includes('cjoingo')?btn:q.includes('cswitch')?null:$1(q);crpc=async(f,x)=>{asked.push([f,x.p_rev]);${back}};var before=JSON.stringify(S)`); a.run(`joinSheet('${CODE}')`); await a.run(`whoIs('${CODE}')`);
    assert(a.json('asked').every(x => x[0] === 'kr_pull' && x[1] === null), '保存先を作る kr_join は呼ばない'); assert(a.run('C===null&&JSON.stringify(S)===before'), '端末の記録は変わらない'); return a; };
  const e = (day, id) => `{id:'${id}',day:'${day}',kind:'food',data:{}}`;
  const a = await mk(`return {rev:3,settings:{nick:'た<b>ろう'},entries:[${e('2026-02-01', 'a')},${e('2026-03-01', 'b')},${e('2026-03-01', 'c')},${e('2999-01-01', 'd')}]}`);
  const h = a.run('el.innerHTML'); assert(h.includes('た&lt;b&gt;ろうさんのID') && h.includes('3月1日') && h.includes('2026年') && h.includes('2日分') && !h.includes('2999'), h); assert(!a.run('btn.disabled'));
  const b = await mk('return {rev:0,settings:null,entries:[]}'); assert(b.run('el.innerHTML').includes('表示名の無いID') && b.run('el.innerHTML').includes('前に使っていた'));
  const c = await mk("throw new Error('no_space')"); assert(c.run('el.textContent').includes('見つかりません') && c.run('btn.disabled') === true);
  const d = await mk("throw new Error('net')"); assert(d.run('el.textContent').includes('確かめられません') && d.run('el.textContent').includes('空の新しい保存先') && !d.run('btn.disabled'));
  const g = await mk('return {rev:1,settings:{},entries:[]}'); g.run("el={};joinCode='';"); await g.run(`whoIs('${CODE}')`); assert.strictEqual(g.run('el.innerHTML'), undefined, '別のIDに変えた後の返事は使わない');
});
test('日付の四角: 1食=ふち、2食=半分、3食=全部。間食だけでは付かない。同じ食事に足しても変わらない', () => {
  const D = '2026-03-10', f = m => ({ id: 'x' + Math.random(), n: '卵', g: 50, m, v: [70] }), st = ms => { const a = load({ guide: 1, days: { [D]: { foods: ms.map(f), ex: [] } } }); return a.run(`mealStage(mealsIn('${D}'))`); };
  assert.deepStrictEqual([st([3]), st([0]), st([0, 0, 0]), st([0, 1]), st([2, 2, 0, 3]), st([0, 1, 2])], ['', 's1', 's1', 'part', 'part', 'full']);
});
test('星あつめ: 1食につき1つ。記録から毎回数える。先の日は数えない。「連続」は数えない・出さない', () => {
  const a = load({ guide: 1 }); a.run(`var T=TODAY(),fd=(k,m)=>{const d=S.days[k]||(S.days[k]={foods:[],ex:[]});d.foods.push({id:uid(),n:'卵',g:50,m,v:[70]})};fd(shift(T,-1),0);fd(shift(T,-1),0);fd(shift(T,-1),3);fd(shift(T,-1),2);fd(shift(T,1),0)`);
  assert.strictEqual(a.run('starSum()'), 2);
  a.run("S.days[shift(T,-2)]={foods:[],ex:[],notes:[{id:'r',rest:true}]};fd(shift(T,-3),1);fd(T,0)"); assert.strictEqual(a.run('starSum()'), 4);
  assert.strictEqual(a.run('typeof runDays'), 'undefined', '何日つづいたかは、数えない(阿部さん 2026-12-28)'); a.run('crownSheet()');
  assert(!/連続|切れ|とぎれ/.test(plain(a.sheet())) && !Object.keys(a.json('WORDS')).some(k => /^(cheer|grow)\.run/.test(k)), '育ちの窓にも、言葉の表にも「連続」「途切れた」が無い(版134 から、王冠の窓に「◯日つづけて記録」だけは出す。3日から)');
  assert.deepStrictEqual(a.json('[0,2,3,14,15,999,1000,5000].map(growAt)'), [0, 0, 1, 1, 2, 6, 7, 7]);
});
/* ごほうび(G18)。fd=この端末の手入力(copyFood)、xd=運動(addEx)、raw=印を立てない入れ方(AI・同期・読みこみと同じ形) */
const CHEERSET = `var gots=[],shown=[],T=TODAY(),E={n:'卵',g:50,v:[70]},
  fd=m=>{copyFood(E,m);render()},xd=()=>{addEx({n:'歩く',kcal:50});render()},raw=m=>{(S.days[T]||(S.days[T]={foods:[],ex:[]})).foods.push({id:uid(),n:'卵',g:50,m,v:[70]});render()},
  cheerReal=cheer;cheer=(ev,on)=>{gots.push(ev.step+':'+ev.got.join('')+':'+ev.key);cheerReal(ev,on)};
  document.createElement=()=>({className:'',innerHTML:'',setAttribute(){},remove(){}});document.body.appendChild=e=>{shown.push({c:e.className,h:e.innerHTML})};cur=T;tab='today';render()`;
const cheerApp = (state, lang) => { const a = load({ guide: 1, ...state }, undefined, undefined, lang); a.run(CHEERSET); return a; };
test('ごほうび: 食事を1つ記録するたびに1段目、3食で2段目、3食+運動で3段目。継ぎ足し・間食・日付の移動・ひとことを隠す設定では出ない', () => {
  const a = cheerApp();
  a.run('fd(0);fd(0);fd(0);fd(3);fd(1);fd(1);xd();fd(2);fd(2)'); assert.deepStrictEqual(a.json('gots'), ['1:0:m0', '1:1:m1', '3:2:m2'], '運動が先にあれば、3食めで、いちばん上の段を1回だけ');
  assert.deepStrictEqual(a.json('shown.map(x=>x.c)'), ['cheer s1', 'cheer s1', 'cheer s3']);
  a.run("gots=[];cur=shift(T,-1);render();cur=T;render()"); assert.deepStrictEqual(a.json('gots'), []);
  const b = cheerApp(); b.run('fd(0);fd(1);fd(2);xd();xd()'); assert.deepStrictEqual(b.json('gots.map(x=>x.slice(0,4))'), ['1:0:', '1:1:', '2:2:', '3::x'], '3食の後の運動で3段目。2件めの運動では出ない');
  assert(/^3::x:.+/.test(b.json('gots')[3]), '運動でそろった時は、つなぐ先が運動の日記');
  const c = cheerApp({ hideZ: true }); c.run('fd(0)'); assert.deepStrictEqual(c.json('shown'), [], 'ひとことを隠す設定');
  const d = cheerApp(); d.run('xd();fd(3)'); assert.deepStrictEqual(d.json('gots'), [], '運動だけ・間食だけでは出ない');
  d.run('toggleSkip(1)'); assert.deepStrictEqual(d.json('gots'), ['1:1:'], '「食べなかった」も記録(つなぐ先の日記は無い)');
});
test('ごほうび: 同じ日の同じ段は1回だけ(消して入れ直しても出ない)。印はメモリだけで、保存も通信も変えない', () => {
  const a = cheerApp(), before = a.json('[localEntries(),settingsOut()]');
  a.run('fd(0)'); a.run("S.days[T].foods=[];render();fd(0)"); assert.deepStrictEqual(a.json('gots'), ['1:0:m0'], '消して入れ直した朝食');
  a.run('fd(1);fd(2);xd()'); a.run("S.days[T].ex=[];render();xd();S.days[T].foods=S.days[T].foods.filter(f=>f.m!==2);render();fd(2)");
  assert.deepStrictEqual(a.json('gots.map(x=>x.slice(0,3))'), ['1:0', '1:1', '2:2', '3::'], '2段目・3段目も1回だけ');
  assert.deepStrictEqual(a.json('Object.keys(S).filter(k=>/cheer/i.test(k))'), [], '記録 S に印を足さない');
  const keys = Object.keys(a.json('localEntries()')[0] || {}); assert.deepStrictEqual(Object.keys(before[0][0] || {}).filter(k => !keys.includes(k)), []);
  assert.deepStrictEqual(a.json('settingsOut()'), before[1], '設定の送る形は同じ');
  assert(!JSON.stringify(a.store).includes('cheer'), '端末の保存にも書かない');
});
test('ごほうび: 過去の日の入力・AIが書いた記録・同期で届いた記録・読みこみ・元に戻す、では出ない', () => {
  const a = cheerApp();
  a.run("cur=shift(T,-1);render();copyFood(E,0);render();copyFood(E,1);copyFood(E,2);addEx({n:'歩く',kcal:50});render();cur=T;render()"); assert.deepStrictEqual(a.json('gots'), [], '過去の日');
  a.run('raw(0)'); assert.deepStrictEqual(a.json('gots'), [], '印を立てない入れ方(AIの取りこみ aiadd と同じ形)');
  a.run("recvEntries([{id:'srv1',kind:'food',day:T,data:{n:'パン',g:60,m:1,v:[260],ai:true}}]);render()"); assert.deepStrictEqual(a.json('gots'), [], '同期で届いた記録(AIが書いた分)');
  assert.deepStrictEqual(a.json('mealsIn(T)'), [true, true, false]);
  a.run('fd(2)'); assert.deepStrictEqual(a.json('gots'), ['2:2:m2'], 'その後に自分で夕食を入れたら、3食そろった段が出る');
  const b = cheerApp(); b.run("fd(0);gots=[];recvEntries([{id:'srv2',kind:'food',day:T,data:{n:'パン',g:60,m:1,v:[260]}},{id:'srv3',kind:'food',day:T,data:{n:'魚',g:80,m:2,v:[150]}}]);render()");
  assert.deepStrictEqual(b.json('gots'), [], '自分の入力の直後に、外から3食そろっても出ない'); b.run('xd()'); assert.deepStrictEqual(b.json('gots.map(x=>x.slice(0,3))'), ['3::'], '自分で運動を足したら、3段目');
  const c = cheerApp(); c.run("fd(0);gots=[];var out=JSON.parse(JSON.stringify(S));out.days[T].foods.push({id:'i1',n:'卵',g:50,m:1,v:[70]},{id:'i2',n:'卵',g:50,m:2,v:[70]});S=cleanState(out);render()");
  assert.deepStrictEqual(c.json('gots'), [], '読みこみ');
});
test('ごほうび: 言葉は表から。初めの値はやさしい調子、「ビシッと」で変わる。ブロッコZの絵は今ある物。「連続」と責める言葉を出さない', () => {
  for (const lang of ['ja', 'en']) {
    const a = cheerApp({}, lang === 'en' ? 'en' : undefined); a.run('fd(0);fd(1);fd(2);xd()');
    const S1 = a.json('shown'), tx1 = (k, v) => a.run(`t(${JSON.stringify(k)}${v ? ',' + JSON.stringify(v) : ''})`), meal = a.json('MEALS')[0];
    assert.deepStrictEqual(S1.map(x => x.c), ['cheer s1', 'cheer s1', 'cheer s2', 'cheer s3']);
    assert(S1[0].h.includes(tx1('cheer.yay.1.soft')) && S1[0].h.includes(tx1('cheer.say.1.soft', { meal })), lang + ': 1段目は、食事の名前を入れてほめる');
    [2, 3].forEach(n => assert(S1[n].h.includes(tx1(`cheer.yay.${n}.soft`)) && S1[n].h.includes(tx1(`cheer.say.${n}.soft`)) && !S1[n].h.includes('daymk') && (S1[n].h.match(/<svg class="star on"/g) || []).length === 3, lang + ': ' + n + '段目は、星3つを1回だけ(その日の星の小さい行を重ねない)'));
    assert(S1.every(x => x.h.includes('class="logo"') && x.h.includes('zcheer') && !x.h.includes('zcoach')), 'ブロッコZの絵(zStill)。上で声をかける方と、絵の中の番号が重ならない');
    assert(!S1[0].h.includes('cheerstars') && S1[2].h.includes('cheerstars'), '星の列は、3食そろった段から');
    assert(S1.every(x => !/連続|in a row|streak|つづ/.test(plain(x.h))), '「連続」を言わない');
    assert(S1.every(x => !x.h.includes('data-act')), '参加していない人には、押す所が無い');
    const b = cheerApp({ type: { goal: '', pace: '', tags: [], tone: 'hard' } }, lang === 'en' ? 'en' : undefined); b.run('fd(0);fd(1);fd(2);xd()');
    b.json('shown').forEach((x, i) => { const n = [1, 1, 2, 3][i]; assert(x.h.includes(tx1(`cheer.yay.${n}.hard`)) && !x.h.includes(tx1(`cheer.yay.${n}.soft`)), lang + ': ビシッと ' + n); });
  }
  const a = load(), W = a.json('WORDS'), ks = Object.keys(W).filter(k => /^cheer\.(yay|say|grow)\./.test(k));
  assert.strictEqual(ks.length, 14); ks.filter(k => k.endsWith('.soft')).forEach(k => assert(/(です|ます|ました)[。！!]|！$/.test(W[k][0]), k + ' は、ていねいな言い方'));
  ks.forEach(k => assert(!/忘れ|まだ|空いて|サボ|ダメ|だめ/.test(W[k][0]), k + ' は、足りない事を言わない'));
  const g = cheerApp({ days: { '2026-03-14': { foods: [0, 1].map(m => ({ id: 'g' + m, n: '卵', g: 50, m, v: [70] })), ex: [] } } }); g.run('fd(0)');
  assert(g.json('shown')[0].h.includes(g.run("t('cheer.grow.soft',{name:GROW[1][1]})")), '星が3つで育った時は、下の行で知らせる');
});
test('ごほうび: 動きを減らす設定の人には、絵と星を出さず、言葉だけを短く出す', () => {
  const a = cheerApp(); a.run('matchMedia=()=>({matches:true});fd(0);fd(1);fd(2)'); const L = a.json('shown');
  assert.deepStrictEqual(L.map(x => x.c), ['cheer s1 txt', 'cheer s1 txt', 'cheer s2 txt']);
  L.forEach(x => assert(!/<svg|cheerz|cheerstars|daymk|<small/.test(x.h) && /<b>.+<\/b><p>.+<\/p>/.test(x.h), x.h));
  assert(/prefers-reduced-motion:reduce\)\{\*:not\(\.zm \*\),\*::before,\*::after\{transition:none!important;animation:none!important/.test(HTML), '動きは CSS でも止まる');
  const css = HTML.slice(0, HTML.indexOf('</style>')), ms = n => parseFloat((css.match(new RegExp('--' + n + ':(\\d+)ms')) || [])[1]);
  assert(ms('cheer') <= 2000 && ms('cheer-long') <= 3000 && ms('cheer-pub') <= 5000 && ms('cheer') < ms('cheer-long') && ms('cheer-long') < ms('cheer-pub'), '出ている長さは短く');
  assert(/\.cheer\{[^}]*pointer-events:none/.test(css) && /\.cheer \.cheerpub\{[^}]*pointer-events:auto[^}]*min-height:44px/.test(css), '押せるのは「みんなに出す」だけ(44px)。ほかは、押した先がそのまま効く');
  assert(/\.cheer\.s2,\.cheer\.s3\{box-shadow:0 0 0 100vmax/.test(css) && !/\.cheer\{[^}]*100vmax/.test(css), '1段目は、後ろを暗くしない(続けて入れる時に、大きく出ない)');
});
test('ごほうび: みんなの日記に参加中の人にだけ「日記を書く」。押すと、その食事の日記の入力が開く。スイッチ無し・参加前の人には出ない', () => {
  const a = snsIn(); a.run(CHEERSET); a.run('fd(0)'); const h = a.json('shown')[0].h;
  assert(h.includes('data-act="snscheer"') && h.includes('data-k="m0"') && h.includes(tx(a, 'diary.write')), h);
  a.click('snscheer', { k: 'm0' });
  const sh = a.sheet(); assert(a.run("document.body.classList.contains('open')") && sh.includes('id="pubbox"') && sh.includes('data-act="pubsel"'), '日記の入力が開いて、非公開のスイッチがある');
  assert.strictEqual(a.run('pd.key+"/"+pd.day+"/"+pd.want'), 'm0/' + a.run('T') + '/flow', '公開の設定のとおり(初めは公開)');
  assert.strictEqual(a.json('S.days[T].notes||[]').filter(n => n.post).length, 0, '開いただけでは、日記も印も出来ない'); a.run('closeSheet()');
  a.run("shown=[];fd(1);fd(2);xd()"); const L = a.json('shown'); assert(L[1].h.includes('data-k="m2"') && /data-k="x:[^"]+"/.test(L[2].h), '3食めは夕食の日記、運動でそろった時は運動の日記へ');
  a.click('snscheer', { k: 'm3' }); assert(!a.run("document.body.classList.contains('open')"), '記録の無い欄・変な鍵では開かない'); a.click('snscheer', { k: 'x:nope' }); assert(!a.run("document.body.classList.contains('open')"));
  const b = cheerApp({ snsTry: true }); b.run('fd(0)'); assert(!b.json('shown')[0].h.includes('data-act'), 'スイッチだけで、参加前の人');
  const c = cheerApp(); c.run('fd(0)'); assert(!c.json('shown')[0].h.includes('data-act'), 'スイッチ無しの人'); c.click('snscheer', { k: 'm0' }); assert(!c.run("document.body.classList.contains('open')"), 'スイッチ無しでは、押す口も効かない');
  const d = snsIn(); d.run(CHEERSET); d.run('toggleSkip(0)'); assert(d.json('shown').length === 1 && !d.json('shown')[0].h.includes('data-act'), '「食べなかった」には、出す日記が無い');
  const src = APPSRC; assert(/addEventListener\('pointerdown',ev=>\{const b=ev\.target&&ev\.target\.closest&&ev\.target\.closest\('\.cheerpub'\);if\(!b\)cheerOff\(\)\}\)/.test(src), 'どこを押しても消える。ボタンだけ残す');
});
test('食事のカード: 入れた=got、時間が来てまだ=yet、これから=later。間食・おやすみ・先の日は、ふつうのまま', () => {
  const a = load({ guide: 1 }); a.run("var T=TODAY();nowMealX=1;LIMITS.nowMeal=[0,24,24];S.days[T]={foods:[{id:'a',n:'卵',g:50,m:0,v:[70]}],ex:[]};cur=T;tab='today';render()");
  assert.deepStrictEqual(a.json('[0,1,2,3].map(m=>mealState(T,m))'), ['got', 'yet', 'later', '']);
  assert(a.view().includes('まだ入れてないよ') && a.view().includes('このあと') && a.view().includes('星を1つもらえます'));
  assert.deepStrictEqual(a.json('[0,1,2,3].map(m=>mealState(shift(T,-1),m))'), ['yet', 'yet', 'yet', '']); assert.strictEqual(a.run('mealState(shift(T,1),0)'), '');
  a.run("S.days[T].notes=[{id:'r',rest:true}]"); assert.strictEqual(a.run('mealState(T,1)'), '');
});
test('食事の欄: 何も無い欄は低く(「食べなかった」は見出しの行)。星の知らせは、まだの欄のいちばん上の1つだけ', () => {
  const a = load({ guide: 1 }); a.run("var T=TODAY();cur=T;tab='today';render()");
  const earn = () => (a.view().match(/星を1つもらえます/g) || []).length;
  const cards = () => a.view().split('<div class="card').slice(1).filter(c => /data-act="food" data-m="\d"/.test(c.split('</div>').slice(0, 3).join('</div>')));
  const card = m => cards().find(c => c.includes(`data-ms="${m}"`));
  assert.strictEqual(earn(), 1); assert(card(0).includes('星を1つもらえます') && card(0).startsWith(' yet vac') || card(0).startsWith(' later vac'), card(0).slice(0, 80));
  for (const m of [0, 1, 2]) assert(new RegExp(`data-act="skip" data-m="${m}"[^>]*>食べなかった</button><button class="add f" data-act="food" data-m="${m}"`).test(card(m)), '＋ と同じ行 ' + m);
  a.run("S.days[T]={foods:[{id:'a',n:'卵',g:50,m:0,v:[70]}],ex:[]};render()");
  assert.strictEqual(earn(), 1); assert(card(1).includes('星を1つもらえます') && !card(0).includes(' vac"') && !card(0).includes('data-act="skip"'), '入れた欄は、今までどおり');
  a.click('skip', { m: '1' }); assert.strictEqual(earn(), 1); assert(card(2).includes('星を1つもらえます') && !card(1).includes(' vac'), '「食べなかった」の欄は飛ばす');
  a.click('skip', { m: '2' }); assert.strictEqual(earn(), 0);
});
test('目安の内訳: いつもは出さず、目安の行を押すと「目安の計算」に出る。まとめて見る日数は、直近の日の段のすぐ上', () => {
  const a = load({ guide: 1 });
  a.run("var T=TODAY();for(let k=1;k<=3;k++)S.days[shift(T,-k)]={foods:[{id:'p'+k,n:'x',g:100,m:0,v:[3000]}],ex:[]};S.span=3;cur=T;tab='today';render()");
  assert(a.run('viewStats().adj') !== 0);
  let v = a.view();
  assert(!v.includes('もとの目安') && /<button class="bar-l go-why" data-act="why">今日の目安 [\s\S]*?›<\/span><\/button>/.test(v));
  a.click('why'); assert(plain(a.sheet()).includes('もとの目安'), '内訳は、開いた窓に');
  assert(v.indexOf('class="card move-card') < v.indexOf('data-act="span"') && /data-act="span"[^>]*>[^<]*<\/button><\/div><div class="card"><div class="sec-h"><h2>この3日間/.test(v), '日数のボタンは、直近の日の段のすぐ上');
  a.run('S.hideK=true;render()'); assert(!a.view().includes('go-why') && a.view().includes('<button class="why" data-act="why">'), '数字をかくす人は、言葉の行から開く');
});
test('目安の札: 公式の数字と照らせていない会社の商品(GUESS)だけに、一覧と量の画面で「目安」を出す', () => {
  const a = load({ guide: 1 }), at = n => a.run(`FOODS.findIndex(f=>f[0].startsWith('${n}'))`), key = n => a.run(`FID[${at(n)}]`), w = tx(a, 'food.est');
  const rows = require('../tools/foods_lib.js').readTable(path.join(__dirname, '..', 'データ/元/jp/foods.csv')).rows.filter(r => r['会社'] && r['確認'] === '未確認' && r['状態'] !== '廃止').map(r => r['番号']);
  assert.deepStrictEqual(a.json('GUESS').slice().sort(), rows.sort(), '元は、表の「会社」と「確認」');
  assert(a.run(`estTag('${key('パンクIPA')}')`).includes(w) && a.run(`estTag('${key('よなよなエール')}')`) === '' && a.run(`estTag('${key('きんぴらごぼう')}')`) === '');
  a.run('foodSheet(2)'); a.click('pick', { id: key('パンクIPA') }); assert(a.$('#fbody').innerHTML.includes(tx(a, 'food.est.note')));
  a.click('pick', { id: key('よなよなエール') }); assert(!a.$('#fbody').innerHTML.includes(tx(a, 'food.est.note')));
});
test('一覧の行: ほかの大きさ(500ml缶・びん)を、行のすぐ下のボタンで1回で入れる。「＋」は1つめの大きさのまま', () => {
  const a = load({ guide: 1 }), id = a.run("FID[FOODS.findIndex(f=>f[0]==='ビール')]"), rec = () => a.json(`getDay(cur).foods.filter(e=>e.fid==='${id}').map(e=>e.g)`);
  a.run('foodSheet(2)'); const chips = a.run(`sizeChips(FOODS[FID.indexOf('${id}')])`);
  for (const w of ['500ml缶', '中びん1本', '大びん1本']) assert(chips.includes('＋ ' + w), w);
  assert(chips.includes(`data-act="qadd" data-id="${id}" data-g="500"`) && !chips.includes('＋ 350ml缶'), '1つめの大きさは「＋」が入れるので、出さない');
  a.click('qadd', { id, g: '500' }); assert.deepStrictEqual(rec(), [500]);
  a.click('qadd', { id }); assert.deepStrictEqual(rec(), [850], '同じ食品を続けて入れると、1行にまとまる(今までどおり)。「＋」は1つめの大きさ 350');
  a.click('qadd', { id, g: '99999' }); assert.deepStrictEqual(rec(), [1200], '表に無い大きさは、1つめの大きさで入る');
  assert.strictEqual(a.run("sizeChips(FOODS[FOODS.findIndex(f=>f[0]==='きんぴらごぼう')])"), '', 'ほかの大きさが無い食品には、出さない');
  for (const n of ['黒ビール', 'スーパードライ(アサヒビール)']) assert(a.run(`sizeChips(FOODS[FOODS.findIndex(f=>f[0]==='${n}')])`).includes('中びん1本'), n);
});
test('汁を飲んだ割合: 表に「汁の塩分」がある麺だけ選べる。残した分だけ塩分を引き、記録に印 soup を残す。直す画面で元にもどせる。次は、前の割合で入る', () => {
  const a = load({ guide: 1 }), body = () => a.$('#fbody').innerHTML;
  const id = a.run("FID[FOODS.findIndex(f=>f[0]==='しょうゆラーメン')]"), share = a.run(`SOUP['${id}']`), salt = a.run(`FOODS[FID.indexOf('${id}')][IX.salt+FV]`);
  assert.strictEqual(share, 50); assert(salt > 0);
  assert.strictEqual(a.run("soupCut(50,100)"), 1); assert.strictEqual(a.run("soupCut(50,0)"), 0.5); assert.strictEqual(a.run("soupCut(60,50)"), 0.7);
  a.run(`foodSheet(1);foodDetail(foodAt('${id}'))`);
  assert(body().includes('id="soup"') && body().includes('data-act="soup" data-p="50"') && body().includes('id="spct"'), '汁の段が出る');
  assert.deepStrictEqual(a.json('fs.sp'), { share: 50, drunk: 100, base: salt });
  a.run("fs.sp.drunk=50"); a.$('#g').value = '500'; a.click('addfood');
  const rec = () => a.json(`getDay(cur).foods.filter(e=>e.fid==='${id}')`);
  assert.deepStrictEqual(rec()[0].soup, [50, 50]); assert.strictEqual(rec()[0].v[a.run('IX.salt')], Math.round(salt * 0.75 * 100) / 100, '塩分は、汁の半分の分だけ引く');
  assert.strictEqual(rec()[0].v[a.run('IX.kcal')], a.run(`FOODS[FID.indexOf('${id}')][IX.kcal+FV]`), 'ほかの栄養素は変えない');
  assert.strictEqual(a.run(`soupBase(getDay(cur).foods.find(e=>e.fid==='${id}'))`), salt, '元の塩分にもどせる');
  assert(a.view().includes(tx(a, 'food.soup.row', { n: 50 })), '今日の行に「汁50%」');
  assert.strictEqual(a.run(`lastSoup('${id}')`), 50); assert.deepStrictEqual(a.json(`soupRec(FOODS[FID.indexOf('${id}')]).soup`), [50, 50], '1回で入れる時は、前の割合');
  // 直す画面:全部にもどすと、印が消えて塩分が元にもどる
  const rid = rec()[0].id; a.run(`editFood('${rid}')`); assert.deepStrictEqual(a.json('fs.sp'), { share: 50, drunk: 50, base: salt });
  a.run('fs.sp.drunk=100'); a.$('#g').value = '500'; a.click('upfood'); assert.strictEqual(rec()[0].soup, undefined); assert.strictEqual(rec()[0].v[a.run('IX.salt')], salt);
  a.run(`editFood('${rid}')`); a.run('fs.sp.drunk=0'); a.$('#g').value = '500'; a.click('upfood'); assert.deepStrictEqual(rec()[0].soup, [50, 0]); assert.strictEqual(rec()[0].v[a.run('IX.salt')], Math.round(salt * 0.5 * 100) / 100);
  // 形の点検:変な印は捨てる。全部(100)は印にしない。汁の無い食品には、段を出さない
  assert.deepStrictEqual(a.json("[[50,50],[50,100],[0,50],[50,-1],[50.5,10],'x',[50]].map(s=>cleanFood({n:'a',g:1,m:0,v:[],soup:s}).soup||null)"), [[50, 50], null, null, null, null, null, null]);
  assert.deepStrictEqual(a.json("['100','50','0','','abc','101','-1','33.4'].map(soupPct)"), [100, 50, 0, null, null, null, null, 33]);
  a.run("foodSheet(1);foodDetail(FOODS.findIndex(f=>f[0]==='きんぴらごぼう'))"); assert(!body().includes('id="soup"') && a.run('fs.sp') === null);
  assert.strictEqual(a.run("Object.keys(SOUP).filter(k=>!FID.includes(k)||!(FOODS[FID.indexOf(k)][IX.salt+FV]>0)||!(SOUP[k]>=1&&SOUP[k]<=99)).length"), 0, '表の「汁の塩分」は、塩分のある食品にだけ');
});
test('見せる栄養素: 小さいおかず(きんぴらごぼう)は、その品に多い栄養素を多い順に3つ。たんぱく質・脂質・糖質を決まりで並べない', () => {
  const a = load({ guide: 1 }), id = a.run("FID[FOODS.findIndex(f=>f[0]==='きんぴらごぼう')]");
  assert.strictEqual(a.run(`SHOW[FID.indexOf('${id}')]`), 'fib/fol/a');
  a.run(`const f=FOODS[FID.indexOf('${id}')];mutDay().foods.push({id:'f-kp1',m:1,n:f[0],g:80,v:rowV(f),fid:'${id}'});save();render()`);
  const row = a.run("rowNut(getDay(cur).foods.find(e=>e.id==='f-kp1'))").replace(/<[^>]+>/g, '');
  assert(/^食物繊維[\d.]+g 葉酸[\d.]+µg ビタミンA[\d.]+µg$/.test(row), row);
});
test('見せる栄養素: 記録の行は、食品の表に書いた順に出す。表に無い物と自分の食品は、いつも見る栄養素', () => {
  const a = load({ guide: 1 });
  const row = (n, x = '') => a.json(`(()=>{const f=FOODS.find(x=>x[0]===${JSON.stringify(n)}),e={id:'z',n:f?f[0]:${JSON.stringify(n)},g:100,m:0,...(f?{fid:FID[FOODS.indexOf(f)]}:{}),v:f?f.slice(FV,FV+N.length):vec({kcal:100,p:5,f:5,c:20,fib:1})};${x};return (rowNut(e).match(/<span>[^<]+/g)||[]).map(s=>s.slice(6))})()`);
  const nm = k => a.run(`N[IX.${k}][1]`), pins = a.json("S.pins.filter(i=>i!==IX.kcal).slice(0,LIMITS.rowNut).map(i=>N[i][1])");
  assert.strictEqual(a.run('SHOW.length'), a.run('FOODS.length'), '食品と同じ並び');
  assert.strictEqual(row('にんじん')[0], nm('a')); assert(row('牛乳').includes(nm('ca'))); assert(row('ほうれん草(ゆで)').includes(nm('fol')));
  assert(!row('ほうれん草(ゆで)').includes(nm('f')), '野菜に脂質は出さない');
  assert.deepStrictEqual(row('ごはん(白米)'), ['糖質', 'たんぱく質', '脂質'], '飛びぬけて多い物が無い品は、たんぱく質・脂質・糖質を多い順に3つ');
  assert.deepStrictEqual(row('表に無いなぞの料理'), pins);
  assert.deepStrictEqual(row('にんじん', "e.fid='xm-000000000001'"), pins, '自分の食品は、名前が同じでも表につながない');
  // AIが入れた物は番号が無い。名前(言いかえ・量の言葉つき)で表につなぎ、足りない値は表から借りる
  assert.strictEqual(row('人参のラペ(オレンジジュース入り、多めの一口)', "e.ai=true")[0], nm('a'));
  // 値が無い栄養素は「0」と出さず、とばして、いつも見る栄養素で3つにする
  assert.deepStrictEqual(row('にんじん', "e.v=e.v.slice();e.v[IX.a]=null").length, 3); assert(!row('にんじん', "e.v=e.v.slice();e.v[IX.a]=null").includes(nm('a')));
  // 言葉の元は表の1か所。画面のコードに、食品の種類ごとの栄養素の一覧を持たない
  assert.strictEqual((APPSRC.match(/\bSHOW\[/g) || []).length, 1);
});
test('運動: ヘルスケアの「押さなくても届くようにする」は、自動で入れる設定がオフの時だけ出て、設定の場所を開く', () => {
  const a = load({ guide: 1 }); a.run("C={token:'x'};navigator.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)';S.hk={[TODAY()]:{steps:5000,kcal:200}}");
  const line = () => a.run('hkLine(TODAY(),getDay(TODAY()))');
  assert(line().includes('data-act="hkhow"')); a.click('hkhow');
  assert.strictEqual(a.run('tab'), 'settings'); assert(a.run("openG.has('sethk')")); assert(a.view().includes('id="hkauto0"'));
  // 手順に、ふつうの人が読めない言葉を出さない(阿部さん「JSONとかやられても普通の人わからない」)
  a.run("C={token:'x',ai:true,aik:'k'}"); const h = plain(a.run('hkCard()')); assert(h.includes('コピーしてiPhoneに追加する') && !/JSON|POST|steps/.test(h));
  a.run('S.hkAuto=true'); assert(!line().includes('hkhow'), 'オンなら出さない');
  a.run('S.hkAuto=false;navigator.userAgent=""'); assert(!line().includes('hkhow'), 'iPhoneでなければ出さない');
});
test('IDを入れる: 確認の文のとおりに、記録は合わさり、設定はクラウドの内容になる', () => {
  const a = load({ kcal: 1800, days: { '2026-03-10': { foods: [{ id: 'mine', n: 'この端末', g: 100, m: 0, v: [100] }], ex: [] } }, weights: { '2026-03-10': 60 }, myFoods: [] });
  a.run(`C={token:'${CODE}',known:{},queue:[]}; commStart('send',C)`);
  a.run(`applyServer({rev:1,ai:false,settings:{course:'std',kcal:2500,myFoods:[],sets:[]},entries:[{id:'theirs',day:'2026-03-10',kind:'food',data:{n:'クラウド',g:100,m:0,v:[200]}},{id:'w-2026-03-10',day:'2026-03-10',kind:'weight',data:{kg:65}}]},true)`);
  assert.deepStrictEqual(a.json("S.days['2026-03-10'].foods.map(f=>f.id).sort()"), ['mine', 'theirs']);
  assert.strictEqual(a.run("S.weights['2026-03-10']"), 65);
  assert.strictEqual(a.run('S.kcal'), 2500);
  a.run('cloudPush()');
  assert(a.json('C.queue.map(q=>q.id)').includes('mine'), 'この端末にだけある記録はクラウドへ送る');
});

/* ===== 食品をさがす ===== */
function search(a, q) {
  a.run(`fs={m:0,q:${JSON.stringify(q)},cat:CAT.all,sort:'',freq:[],last:null}; foodRows()`);
  return [...a.$('#flist').innerHTML.matchAll(/data-act="pick" data-id="[^"]+"><span>([^<]*)</g)].map(m => m[1]);
}
// 打つ言葉=いちばん上に出る食品
const FIRST = `たまご=卵 玉子=卵 ご飯=ごはん(白米) しゃけ=鮭(焼き) さけ=鮭(焼き) 鶏肉=鶏むね(皮なし) とり=鶏むね(皮なし) 豚肉=豚こま(かた)
ぶた=豚こま(かた) 牛肉=牛こま(かた) とうふ=木綿豆腐 なっとう=納豆 ぎゅうにゅう=牛乳 ミルク=牛乳 ぱん=食パン らーめん=しょうゆラーメン 中華麺=中華めん(ゆで) トースト=食パン(トースト)
パスタ=ナポリタン ねぎ=長ネギ にら=ニラ みそ=味噌 しょうゆ=醤油 お茶=緑茶 とまと=トマト きゃべつ=キャベツ たまねぎ=玉ねぎ
人参=にんじん 南瓜=かぼちゃ 胡瓜=きゅうり 茄子=なす 林檎=りんご 蜜柑=みかん 苺=いちご 海老=えび 烏賊=いか 蛸=たこ(ゆで) 鰤=ぶり
鮪=まぐろ赤身 鰯=イワシ 鱈=たら 舞茸=まいたけ むねにく=鶏むね(皮なし) ももにく=鶏もも(皮なし) とりひきにく=鶏ひき肉 なまざけ=生鮭(白鮭)
しおじゃけ=塩鮭 ぎんざけ=銀鮭 かんづめ=かに缶 あかみ=まぐろ赤身 てばさき=鶏手羽先 すなぎも=砂肝 めだまやき=目玉焼き らんおう=卵黄
しろみ=卵白 ほうれんそう=ほうれん草(ゆで) こまつな=小松菜(ゆで) はくさい=白菜 だいこん=大根 しそ=大葉 つけもの=福神漬け ちゅうとろ=まぐろ中トロ・トロ
鳥肉=鶏むね(皮なし) 鶏胸肉=鶏むね(皮なし) タマゴ=卵
麦飯=押麦ごはん 鰻重=うな重 たい焼き=たい焼き 大判焼き=今川焼き 手羽元=手羽もと`.split(/\s+/).map(p => p.split('='));
test(`さがす: 言いかえ ${FIRST.length} 語のいちばん上`, () => {
  const a = load(), bad = [];
  for (const [q, want] of FIRST) { const got = search(a, q)[0]; if (got !== want) bad.push(`${q}: ${got} (期待 ${want})`); }
  assert.deepStrictEqual(bad, []);
});
// 数が多くて長い点検は、4つに分けて同時に回せるようにする(全部の言葉を、どれか1つが見る)
for (const part of [0, 1, 2, 3]) test(`さがす: 言いかえの左の言葉は、どれも何か当たる(${part + 1}/4)`, () => {
  const a = load();
  assert.deepStrictEqual(a.json('ALIAS.filter(x=>x[2]!==4).map(x=>x[0])').filter((q, i) => i % 4 === part && !search(a, q).length), []);
});
test('さがす: すし・もつ は、名前の偶然の一致を外す', () => {
  const a = load();
  const sushi = search(a, 'すし');
  // 名前で当たる寿司が先。読みでだけ当たるもの(ろー「すしゃ」ぶ)は後ろ
  const isS = n => /寿司|^すし(酢|こ)$/.test(n.replace('かっぱ寿司', '')), at = sushi.findIndex(n => !isS(n)), cut = at < 0 ? sushi.length : at, late = n => { const i = sushi.indexOf(n); return i < 0 || i >= cut; }; // 出す数の上限まで名前で当たる物なら、ほかは出ない
  assert(sushi[0].startsWith('にぎり寿司') && cut > 10 && !sushi.slice(cut).some(isS), sushi.join('/'));
  assert(['豚ロースしゃぶ(ゆで)', 'トマトジュース(食塩入り)'].every(late));
  assert.strictEqual(search(a, 'もつ')[0], '牛ホルモン(小腸)'); assert(search(a, 'もつ').slice(0, 4).includes('もつ鍋'), search(a, 'もつ').join('/'));
  assert(search(a, 'もっつぁれら').some(n => n.includes('モッツァレラ')));
  // 会社の名前の「寿司」にだけ当たる物は、名前で当たる物の後ろ。会社の名前を頭から言えば、その会社の品が出る
  assert(late('烏龍茶 M(かっぱ寿司)')); assert(search(a, 'かっぱ寿司').slice(0, 20).every(n => n.includes('かっぱ寿司')) && search(a, 'すき家').slice(0, 20).every(n => n.includes('すき家')));
});
for (const part of [0, 1, 2, 3]) test(`メーカーの商品: 名前を打つと5番目までに出る。公式ページのURLがある(${part + 1}/4)`, () => {
  const L = require('../tools/foods_lib.js'), D = path.join(__dirname, '..', 'データ/元/jp/');
  const rows = L.readTable(D + 'foods.csv').rows.filter(r => /^メーカー表示/.test(r['確認']) && r['状態'] !== '廃止'), co = new Set(L.readTable(D + 'makers.csv').rows.map(r => r['会社'].split('(')[0]));
  assert(rows.length > 350); assert.deepStrictEqual(rows.filter(r => !/^https:\/\/[!-~]+$/.test(r['公式ページ'])).map(r => r['名前']), []);
  const a = load(), un = x => x.replace(/&amp;/g, '&').replace(/&#39;/g, "'"), sold = rows.filter(r => co.has(r['グループ'])); assert(sold.length >= 264);
  const base = r => r['名前'].replace(/\([^()]*\)$/, ''), kana = r => r['読み'], hit = (r, q) => search(a, q).map(un).slice(0, 5).includes(r['名前']), many = r => sold.filter(x => base(x) === base(r) || kana(x) === kana(r)).length > 2;
  // 同じ名前の品が3つ以上の店にある(豚汁)ときは、「店の名前 品の名前」で出ればよい
  const lost = sold.filter((r, i) => i % 4 === part && !hit(r, base(r)) && !(many(r) && hit(r, r['グループ'] + ' ' + base(r)))); assert.deepStrictEqual(lost.map(r => r['名前']), []);
});
test('設定: 欄ははじめ閉じていて、開いた欄だけ開いたまま。ほかの画面から飛ぶと、その欄が開く', () => {
  const a = load({ guide: 1 }), folds = () => [...a.view().matchAll(/<details class="card nrm set" data-og="(\w+)"( open)?>/g)].map(m => m[1] + (m[2] ? '+' : ''));
  a.run(`C={token:'${'c'.repeat(48)}',known:{},queue:[],ai:true,aik:'${'b'.repeat(48)}'};cstat='ok';tab='settings'`);
  assert.deepStrictEqual(folds(), ['setview', 'setid', 'setai', 'sethk', 'setdata']);
  assert(a.view().includes(a.run("t('ai.saving')")), '閉じていても、今の様子が見える');
  a.run("openG.add('setai')"); a.click('aiedit'); assert.strictEqual(a.run('S.aiEdit'), true);
  assert.deepStrictEqual(folds(), ['setview', 'setid', 'setai+', 'sethk', 'setdata'], '押しても、開いた欄は開いたまま');
  assert(/class="ckb" data-act="aiedit" aria-pressed="true"/.test(a.view()));
  a.click('idset'); assert(folds().includes('setid+')); a.run('openHome()'); assert(folds().includes('setdata+'));
});
test('ボタンの形のリンクは、地と同じ色の字にならない', () => {
  assert(!/a\.btn\{[^}]*color:inherit/.test(HTML), '.btn の字の色を消してしまう');
});
test('AIがカロリーだけ書いた記録: 名前が表の食品と同じなら、空の栄養素を表から借りて見せる。記録は変えない', () => {
  const a = load({ guide: 1 }), e = (n, kc, g = 100, x = {}) => ({ id: 'ai' + n, n, g, m: 0, v: [kc], ai: true, ...x }), who = o => a.json(`(b=>b&&b.f[0])(borrow(${JSON.stringify(o)}))`);
  for (const [n, kc, want] of [['キウイフルーツ1個', 53, 'キウイ'], ['人参のラペ（オレンジジュース入り、多めの一口）', 117, 'にんじんラペ'], ['ローストビーフ一切れ（玉ねぎソース）', 200, 'ローストビーフ'], ['じゃがいも おでん 中1個', 71, 'おでんのじゃがいも'], ['はんぺん おでん 半分', 91, 'はんぺん'], ['牛すじ串 おでん 1本', 220, 'おでんの牛すじ串'], ['パエリア 茶碗1杯', 162, 'パエリア'], ['調整豆乳 1杯', 63, '調製豆乳'], ['コーヒー(ブラック)', 4, 'コーヒー(ブラック)']]) assert.strictEqual(who(e(n, kc)), want, n);
  assert.strictEqual(who(e('キウイ', 400)), null, 'カロリーが離れていれば借りない'); assert.strictEqual(who(e('キウイの何か', 53)), null);
  assert.strictEqual(who(e('キウイ', 53, 100, { ai: undefined, id: 'x' })), null, '自分で入れた記録には使わない');
  a.run(`S.days[TODAY()]={foods:[${JSON.stringify(e('キウイフルーツ1個', 53))}],ex:[]};render()`); const was = a.json('S.days[TODAY()].foods[0].v');
  assert(/class="am">[^<]*<\/b> <span>ビタミンC<b class="num">\d/.test(a.view()), '表の「見せる栄養素」を、借りた値で出す'); assert(a.run('totals(S.days[TODAY()]).t[IX.vc]>30')); assert.deepStrictEqual(a.json('S.days[TODAY()].foods[0].v'), was);
});
test('声をかけるブロミー: まだの食事を聞き、入れたらほめ、3食で喜び、多めの日はしおれる。前の日と「隠す」では出ない', () => {
  const a = load({ guide: 1 }), c = () => (a.view().match(/<button class="coach( gasp)?"[\s\S]*?<\/button>/) || [''])[0], is = (k, pose) => { const h = c(); assert(h.includes(`data-k="${pose}"`), k + ' の姿'); assert(a.json('ZMI')[k].some(l => plain(h).includes(plain(l))), k + ' の言葉: ' + plain(h)); return h; };
  a.run('LIMITS.nowMeal=[0,24,24];render()'); assert(c().includes('data-act="food" data-m="1"') && plain(c()).includes(plain(tx(a, 'mi.first'))), '初めての人:押すと昼食の入力へ'); a.run("S.days[shift(TODAY(),-1)]={foods:[{id:'y1',n:'x',g:100,m:0,v:vec({kcal:100})}],ex:[]};render()"); is('ask1', 'call');
  a.run("food(0,vec({kcal:300}),{n:'パン',m:0});render()"); is('done0', 'good');
  a.run("food(0,vec({kcal:300}),{n:'麺',m:1});render()"); is('done1', 'good');
  a.run("food(0,vec({kcal:300}),{n:'米',m:2});render()"); is('full', 'joy');
  for (let i = 0; i < 6; i++) { a.click('coach'); assert(!/undefined|\{|z\.next/.test(plain(c())), plain(c())); }
  a.run("food(0,vec({kcal:9000}),{n:'大盛り',m:2});render()"); is('gasp', 'sad'); a.run('coachTap=1;render()'); is('much', 'sad');
  a.run('S.hideZ=1;render()'); assert.strictEqual(c(), ''); a.run('S.hideZ=0;cur=day(1);render()'); assert.strictEqual(c(), '');
});
test('星と王冠: 食事のボタンと日付の下に同じ星。3食で銅、カロリーか運動で銀、ぜんぶで金。決まりは crownOf の1か所', () => {
  const a = load({ guide: 1 }), row = () => a.view().match(/<div class="mrow">[\s\S]*?<\/button><\/div>/)[0], cell = () => a.view().match(/<button class="here tdy"[\s\S]*?<\/button>/)[0];
  const stars = h => [...h.matchAll(/class="star( on)?"/g)].map(m => !!m[1]), same = () => assert.deepStrictEqual(stars(row()).length, stars(cell()).filter(Boolean).length, 'ボタンの星と、日付の下の星は同じ数'), c = () => a.run('crownOf(cur).c');
  assert(row().includes('★0') && !row().includes('mcrown on') && stars(cell()).length === 3); same();
  a.run("food(0,vec({kcal:300}),{n:'パン',m:0});food(0,vec({kcal:90}),{n:'おやつ',m:3});render()"); same();
  assert(row().includes('★1') && row().includes('data-act="mealview" data-m="0"') && row().includes('data-act="food" data-m="1"') && !cell().includes('crown'), '間食は3食に数えない');
  a.run("food(0,vec({kcal:300}),{n:'麺',m:1});render()"); a.run('toggleSkip(2);render()'); same();
  assert(c() === 'bronze' && row().includes('mcrown on bronze') && row().includes('食べなかった') && cell().includes('class="crown"') && cell().includes('class="bronze"') && cell().includes('i class="full'));
  a.run('S.exGoal=300;exr(0,300);render()'); assert.strictEqual(c(), 'silver', '運動だけ');
  a.run("food(0,vec({kcal:(r=>r[0]+10-netOf(totals(getDay(cur))))(dayRanges()(cur))}),{n:'夜',m:2});render()"); assert(c() === 'gold' && row().includes('mcrown on gold') && cell().includes('class="gold"'));
  a.run('S.exGoal=9000;render()'); assert.strictEqual(c(), 'silver', 'カロリーだけ');
  a.run('S.exGoal=0;render()'); assert.strictEqual(c(), 'gold', '運動の目安が0なら、運動は数えない');
  a.click('crown'); assert(a.sheet().includes('金の王冠') && !a.sheet().includes('銀の王冠') && a.sheet().includes('crw gold now'), '銀の決まりは、運動の目安がある人だけ');
  a.run("closeSheet();food(0,vec({kcal:9000}),{n:'大',m:3});render()"); assert.strictEqual(c(), 'bronze', '多めの日も、星と銅は残る');
  a.run('cur=shift(TODAY(),1);render()'); assert(!a.view().includes('class="mrow"') && c() === '', '先の日には出さない');
});
test('星と王冠: 王冠の判定は、上の大きい数字と同じ目安(繰り越しも入れる)', () => {
  const a = load({ guide: 1 }); a.run('S.span=3;for(let k=1;k<9;k++)flat(k,k%3===1?3200:1500);render()');
  for (const k of [0, 1, 2, 5, 8]) { a.run(`cur=shift(TODAY(),-${k})`); assert.deepStrictEqual(a.json('dayRanges()(cur)'), a.json('(v=>[v.lo,v.hi])(viewStats())'), k + '日前'); }
});
test('まとめて入れる: 名前の中の「・」では分けない(ヴィ・ド・フランス)', () => {
  const a = load(), n = x => a.json(`splitSpoken(${JSON.stringify(x)}).map(o=>o.t)`);
  assert.deepStrictEqual(n('ヴィ・ド・フランス'), ['ヴィ・ド・フランス']); assert.deepStrictEqual(n('ごはん・納豆'), ['ごはん', '納豆']);
});
test('さがす: 漢字の名前は、読みを打っても出る(途中まででもよい)', () => {
  const a = load();
  for (const [q, n] of [['しょうろんぽう', '小籠包(4個)'], ['しょうろん', '小籠包(4個)'], ['さんおんとう', '三温糖'], ['こくもつす', '穀物酢'],
    ['あおなのしらあえ', '青菜の白和え'], ['まだい', '真鯛(刺身)'], ['ぶたろーす', '豚ロース(脂身つき)'], ['とりむねかわなし', '鶏むね(皮なし)'], ['ショウロンポウ', '小籠包(4個)']])
    assert(search(a, q).includes(n), `${q}: ${search(a, q).slice(0, 5)}`);
  // 読みのある食品は、どれも読みの全部を打てば出る
  assert.deepStrictEqual(a.json("FOODS.map((f,i)=>[f,i]).filter(([f,i])=>YOMI[i]&&!YOMI[i].split('/').every(r=>findFoods(FOODS.map((g,j)=>[g,j]),qForms(r)).some(x=>x[1]===i))).map(([f])=>f[0])"), []);
  assert.strictEqual(a.run('YOMI.length'), a.run('FOODS.length'));
});
for (const part of [0, 1, 2, 3]) test(`さがす: 読みは、名前で当たる結果と順番を変えず、後ろに足すだけ(${part + 1}/4)`, () => {
  const a = load();
  assert.deepStrictEqual(a.json(`(()=>{const all=FOODS.map((f,i)=>[f,i]),run=w=>findFoods(all,qForms(w)).map(x=>x[1]),y=YOMI,
    words=[...new Set([...ALIAS.flatMap(x=>x.slice(0,2)),...FOODS.map(f=>f[0]),'すし','もつ','しお','とり','さけ','魚','肉'])].filter((_,i)=>i%4===${part}),now=words.map(run);
    YOMI=[];const before=words.map(run);YOMI=y;
    return words.filter((w,k)=>before[k].some((i,j)=>now[k][j]!==i))})()`), []);
});
test('さがす: 読みが2通りある食品は、どちらの読みでも出る', () => {
  const a = load();
  for (const [qs, n] of [[['さらだゆ', 'さらだあぶら'], 'サラダ油'], [['あまにゆ', 'あまにあぶら'], 'アマニ油'], [['こんぶかん', 'ほしこんぶ'], '昆布(乾)'],
    [['しろざけ', 'しろさけ'], '生鮭(白鮭)'], [['べにざけ', 'べにさけ'], '紅鮭(焼き)'], [['とんじる', 'ぶたじる'], 'とん汁'], [['こくもつす', 'こくもつず'], '穀物酢']])
    for (const q of qs) assert(search(a, q).includes(n), `${q}: ${search(a, q).slice(0, 5)}`);
});
test('さがす: すし・もつ の読みで当たる食品は、名前で当たる結果より後ろ', () => {
  const a = load();
  for (const q of ['すし', 'もつ']) {
    const [byName, all] = a.json(`(()=>{const l=FOODS.map((f,i)=>[f,i]),run=()=>findFoods(l,qForms('${q}')).map(x=>x[0][0]),y=YOMI,all=run();
      YOMI=[];const byName=run();YOMI=y;return [byName,all]})()`);
    assert(byName.length && all.length >= byName.length, q);
    assert.deepStrictEqual(all.slice(0, byName.length), byName, q);
  }
  const motsu = search(a, 'もつ');
  const su = motsu.indexOf('穀物酢'); // 一覧は60品まで。もつの品が増えて、後ろへ押し出されていてもよい(版219)
  assert(motsu.includes('もつ鍋') && (su < 0 || su > motsu.indexOf('もつ鍋')), motsu.join('/'));
});
test('料理(tools/dishes.js の行): 打った言葉で出てくる', () => {
  const a = load();
  for (const [q, n] of [['カツカレー', 'カツカレー'], ['タンタンメン', '担々麺(タンタンメン)'], ['ぶた丼', '豚丼'], ['ソース焼きそば', '焼きそば'], ['水', '水']]) assert(search(a, q).includes(n), q);
});
test('料理(tools/dishes.js の行): どれも値が37個あり、1人前の重さを持つ', () => {
  const a = load();
  const names = [...fs.readFileSync(path.join(__dirname, '..', 'tools', 'dishes.js'), 'utf8').matchAll(/^\['([^']+)',[DSQ],/gm)].map(m => m[1]);
  assert(names.length >= 120, String(names.length));
  for (const n of names) assert(a.run(`(f=>!!f&&f.length===39&&unitOf(f)[1]>0)(FOODS.find(f=>f[0]===${JSON.stringify(n)}))`), n);
});
test('料理(tools/dishes.js の行): 1人前のカロリーが、ふつうの範囲', () => {
  const a = load();
  for (const [n, lo, hi] of [['カツカレー', 900, 1150], ['天津飯', 600, 780], ['担々麺(タンタンメン)', 650, 900], ['豚丼', 600, 900], ['すまし汁(お吸い物)', 5, 60], ['水', 0, 0]]) {
    const k = a.run(`(f=>Math.round(f[2]*unitOf(f)[1]/100))(FOODS.find(f=>f[0]===${JSON.stringify(n)}))`);
    assert(k >= lo && k <= hi, `${n}: ${k}kcal`);
  }
});
test('さがす: 空白は両方を含む食品、無ければ登録をすすめる', () => {
  const a = load();
  assert(search(a, '鶏 皮なし').every(n => n.includes('鶏') && n.includes('皮なし')));
  assert(search(a, '鶏　皮なし').length > 0);
  assert.deepStrictEqual(search(a, 'ぜったいにないもの'), []);
  assert(a.$('#flist').innerHTML.includes('見つかりません'));
  a.run("S.myFoods=[['ぜったいにないもの',...vec({kcal:1})]]");
  assert.deepStrictEqual(search(a, 'ぜったい'), ['ぜったいにないもの']);
});

/* ===== 書き出し ===== */
test('AIに渡す文: 目標・7日の記録・お願い・まとめが入る', () => {
  const a = load();
  a.run(mixed(10) + 'S.hideK=true; S.hideW=true;');
  const t = a.run('aiText()');
  for (const s of ['【1日の目標】', '【直近7日の記録】(今日は 2026-03-15)', '【お願い】', '"date":"2026-03-15"', '・使える項目:', '【この7日間のまとめ(アプリの計算)】', 'よかった点:', `体重 ${a.run('lastWeight()')}kg`, '「食事 − 運動の80%」', '(おやすみの日)', '(ざっくり 500kcal)', '  運動: '])
    assert(t.includes(s), s);
  assert(!/NaN|undefined|Infinity|null/.test(t));
  assert.strictEqual(t.split('\n').filter(l => /^2026-03-(?:0\d|1[0-5])/.test(l)).length, 7);
  const e = load().run('aiText()');
  assert(e.includes('記録なし') && !e.includes('まとめ(アプリ'));
});
function parseCsv(s) {
  const rows = [[]];
  for (const m of s.matchAll(/"((?:[^"]|"")*)"(,|\r\n)/g)) {
    rows[rows.length - 1].push(m[1].replace(/""/g, '"'));
    if (m[2] !== ',') rows.push([]);
  }
  rows.pop();
  return rows;
}
const NASTY = ['=HYPERLINK("x")', '+1', '-2', '@a', '\tb', 'コンマ,と"引用"\n改行'];
test('CSV: 読み戻せて、式として動く文字は無効にする', () => {
  const a = load();
  a.run(`${JSON.stringify(NASTY)}.forEach(n=>food(1,vec({kcal:200,p:10}),{n,g:50})); exr(1,111,{n:'=cmd',min:20,mets:4});
    rest(1); plan(1,300); S.weights={[day(1)]:66.6}; food(40,vec({kcal:1}),{n:'古い'})`);
  const raw = a.run('csvText(30)');
  assert(raw.startsWith('\uFEFF') && raw.endsWith('\r\n'));
  const rows = parseCsv(raw.slice(1));
  assert(rows.every(r => r.length === rows[0].length), '列の数');
  const names = rows.slice(1).filter(r => r[1] === '食事').map(r => r[3]);
  assert.deepStrictEqual(names, NASTY.map(n => (/^[=+\-@\t\r]/.test(n) ? "'" : '') + n));
  assert(rows.flat().every(c => !/^[=+\-@\t\r]/.test(c)));
  const f = rows[1], x = rows.find(r => r[1] === '運動'), w = rows.find(r => r[1] === '体重');
  assert.deepStrictEqual([f[0], f[4], f[5], f[6], f[7]], ['2026-03-14', '50', '100', '5', '']);
  assert.deepStrictEqual([x[3], x[5], x[12], x[13]], ["'=cmd", '111', '20', '4']);
  assert(f[14].includes('おやすみ') && f[14].includes('予定+300'));
  assert.strictEqual(w[w.length - 1], '66.6');
  assert(!raw.includes('古い') && a.run('csvText(0)').includes('古い'));
});
test('Markdown: 見出し・合計・食事・運動・メモがあり、名前は化けない', () => {
  const a = load();
  a.run(mixed(10) + "food(1,vec({kcal:100}),{n:'# [x](http://e) <img>\\n## y',m:0}); note(1,{id:'m1',text:'- メモ`'}); S.hideK=true;");
  const md = a.run('mdText(30)');
  for (const s of ['# EatMoveZ の記録', '## 1日の目標', '## 今日までの7日間のまとめ', '## 2026-03-14(土)', '- 合計: 差し引き', '### 朝食', '### 運動', '- 体重: ', '- 目標体重: 62kg', '- メモ: \\- メモ\\`', 'おやすみの日', '多めに食べる予定 +500kcal', '(ざっくり)', '(AI推定)'])
    assert(md.includes(s), s);
  assert(!md.includes('2026-03-17') && a.run('mdText(0)').includes('## 2026-03-17(火) 多めに食べる予定 +800kcal'), '先の日は「すべて」だけ');
  assert(md.includes('- \\# \\[x\\](http://e) \\<img> ## y'), '名前は1行で、記号は無効');
  assert(!/NaN|undefined|Infinity|null/.test(md));
});
test('書き出しボタン: 記録が無ければ知らせて、ファイルを作らない', () => {
  const a = load();
  a.click('xcsv');
  a.click('xmd');
  assert.deepStrictEqual([a.alerts.length, a.files.length], [2, 0]);
  a.run("note(0,{id:'n',text:'メモだけ'})");
  a.click('xcsv');
  assert.strictEqual(a.files.length, 0, 'メモだけのCSVは見出しだけになるので作らない');
  a.click('xmd');
  assert.strictEqual(a.files.length, 1);
});

/* ===== 数字を隠す ===== */
function screens(a, visit) {
  a.run("tab='today'"); visit('今日', a.view());
  a.run("tab='history'"); visit('履歴', a.view());
  a.run("tab='today'");
  const open = (name, code) => { a.run(code); visit(name, a.sheet()); a.run('closeSheet()'); };
  open('目安の計算', 'whySheet()');
  for (let i = 0; i < 37; i++) { open('内訳' + i, `nutSheet(${i},0)`); open('内訳7日' + i, `nutSheet(${i},7)`); }
  a.run('foodSheet(1)'); visit('食事追加', a.sheet()); visit('食事追加の欄', a.$('#fbody').innerHTML); visit('食品一覧', a.$('#flist').innerHTML); a.run('closeSheet()');
  a.run('exSheet()'); visit('運動追加', a.$('#xbody').innerHTML); a.run('closeSheet()');
  open('予定', 'planSheet()');
}
test('隠す(カロリー): 今日・履歴・シートに kcal の数字が出ない', () => {
  const a = load();
  a.run(mixed(40) + 'S.span=7; S.hideK=true; plan(0,500);');
  let seen = 0;
  screens(a, (where, h) => {
    seen++;
    const s = plain(h) + attrsOf(h).replace(/\s+/g, '');
    const m = s.match(/.{0,30}(\d(kcal|キロカロリー)|kcal\d).{0,20}/);
    assert(!m, `${where}: ${m && m[0]}`);
  });
  assert(seen > 80);
  // 目安と差し引きの数字そのものも出ない
  a.run('S.days={}; S.span=2; flat(1,2977); exr(1,313); flat(0,1867); exr(0,1291)');
  const v = a.json('viewStats()'), net = a.run('netOf(totals(getDay(TODAY())))');
  const nums = [1867, 1291, net, v.lo, v.hi, v.lo0, v.hi0].map(String);
  screens(a, (where, h) => {
    if (where.startsWith('内訳') && !/^内訳(7日)?0$/.test(where)) return; // ほかの栄養素は g や mg の数字が出る
    const s = textOf(h) + attrsOf(h);
    for (const n of nums) assert(!new RegExp(`(?<![\\d.])${n}(?![\\d.])`).test(s), `${where}: ${n}`);
  });
  assert(plain((a.run("tab='today'"), a.view())).includes('多めです') || plain(a.view()).includes('少なめ'));
});
test('隠す(体重): 今日・履歴・目標設定の外に体重の数字が出ない', () => {
  const a = load();
  a.run('flat(1,2000); S.weight=73.7; S.goalW=61.9; for(let i=30;i>=0;i--) S.weights=Object.assign(S.weights||{},{[day(i)]:i?76.3-(30-i)*0.09:73.7}); S.hideW=true;');
  const check = (where, h) => {
    const s = textOf(h) + attrsOf(h) + [...h.matchAll(/<input[^>]*value="([^"]*)"/g)].map(m => m[1]).join(' ');
    const m = s.match(/\d+(\.\d+)?\s*kg|7[3-6]\.\d|61\.9/);
    assert(!m, `${where}: ${m && m[0]}`);
  };
  screens(a, check);
  a.run('S.weights={[TODAY()]:73.7}; S.guide=2; S.days={}');
  a.run("tab='today'");
  check('はじめに', a.view()); a.run("setRef('y',1985);setRef('sex','m')"); a.click('wnext'); check('はじめに2', a.view());
  check('設定', (a.run("tab='settings'"), a.view())); a.run("tab='goals'");
  const h = a.view();
  assert(!h.includes('73.7'), '設定の体重欄');
  assert(h.includes('value="61.9"'), '目標体重の欄は、消せるように数字を出す');
});

/* ===== はじめにの画面(経緯 2026-12-25) ===== */
const isWelcome = v => v.includes('class="wl"');
test('はじめに: 初めての人にだけ出る独立した画面。下のタブと今日の中身は出ず、2歩で「はじめる」と次からは出ない', () => {
  const a = load();
  let v = a.view();
  assert(isWelcome(v) && a.run("document.body.classList.contains('welcome')") && !v.includes('class="datebar') && !v.includes('data-act="food"'));
  assert(v.includes('id="nick"') && v.includes('id="by"') && v.includes('id="gdw"') && v.includes('id="gw"') && v.includes('data-act="cjoin"') && !v.includes('data-act="wskip"') && !v.includes('data-act="mytype"'));
  a.click('wnext'); assert.strictEqual(a.run('wstep'), 1, '生まれた年は必須');
  a.change({ id: 'by', value: '１９８５' }); a.click('wnext'); assert.strictEqual(a.run('wstep'), 1, '性別も必須(2026-12-31)'); a.click('myref', { k: 'sex', v: 'm' }); a.change({ id: 'gdw', value: '65.5' });
  a.click('wnext'); v = a.view();
  assert(isWelcome(v) && v.includes('data-act="mytype"') && !v.includes('data-k="sex"') && v.includes('data-act="wskip"') && v.includes('data-act="course"'));
  a.click('mytype', { k: 'goal', v: 'lose' }); a.click('course', { k: 'protein' });
  assert.deepStrictEqual(a.json('[S.weights[TODAY()],S.course,S.type.goal,S.guide]'), [65.5, ['protein'], 'lose', 2]);
  a.click('wstart'); v = a.view();
  assert(!isWelcome(v) && v.includes('class="datebar') && !v.includes('data-act="wtype"'));
  assert(!a.run("document.body.classList.contains('welcome')"));
  assert(!isWelcome(load(a.store['karada.v1']).view()), '2回目は出ない');
});
test('AIとつなぐ: AI用のURLを自分にメールできる。宛先は空で、手順とURLが入る。URLが端末に無いときは出さない', () => {
  const K = 'b'.repeat(48), a = load({ guide: 1 }); a.run(`C={token:'a'.repeat(48),known:{},queue:[],ai:true,aik:'${K}'};cstat='ok';tab='settings'`);
  const v = a.view(); assert(v.includes('data-act="aimail" href="mailto:"') && !v.includes(K), '画面には鍵を出さない');
  const h = a.run('mailHref(aiMail())'), body = decodeURIComponent(h.split('body=')[1]);
  assert(h.startsWith('mailto:?subject=') && body.includes('/functions/v1/mcp/' + K) && body.includes('https://claude.ai/customize/connectors') && body.includes('/ai.html') && body.includes('\n') && !body.includes('\\n') && !/[{}]/.test(body));
  assert(!body.includes('a'.repeat(48)) && !decodeURIComponent(h.split('&body=')[0]).includes(K), 'ログイン用のIDは入れず、件名に鍵を出さない');
  a.run('delete C.aik'); assert(!a.view().includes('data-act="aimail"'));
});
test('新しい版: 番号が設定の一番下に出る。新しい版があるときだけ、設定に知らせと「更新する」。中身が同じ公開では知らせない', () => {
  const now = HTML.match(/\nconst BUILD='(\d{1,2}-\d{1,2}\.\d+)'/)[1], a = load({ guide: 1 }); a.run("tab='settings'");
  assert(plain(a.view()).includes('バージョン1-1.1') && !a.view().includes('data-act="update"'));
  assert.strictEqual(a.run('buildOf')(HTML), now); assert.strictEqual(a.run('buildOf')('<html>404</html>'), '');
  a.run("buildNew('1-1.1')"); assert(!a.view().includes('data-act="update"'), '同じ番号');
  a.run("buildNew('1-2.2')"); assert(a.view().includes('data-act="update"') && plain(a.view()).includes('いまの版1-1.1→新しい版1-2.2'));
  a.click('update'); assert.strictEqual(a.reloads, 1);
});
test('目標と設定: 別の画面。自分の数字は目標、アプリの決めごとは設定だけに出る。案内の文は、開くべき画面の名前になる', () => {
  const a = load({ guide: 1 }); a.run("S.weights={[TODAY()]:80};S.goalW=70");
  assert.deepStrictEqual([...HTML.match(/<nav>[\s\S]*?<\/nav>/)[0].matchAll(/data-v="(\w+)"/g)].map(m => m[1]), ['today', 'history', 'sns', 'goals', 'settings']);
  a.click('tab', { v: 'goals' }); const g = a.view(); a.click('tab', { v: 'settings' }); const s = a.view();
  for (const x of ['data-og="type"', 'data-og="ref"', 'id="kc"', 'data-act="course"', 'data-act="wopen"', 'id="gw"', 'data-act="paceopen"', 'id="xg"', 'data-act="exrate"']) assert(g.includes(x) && !s.includes(x), x);
  for (const x of ['data-k="hideW"', 'id="nick"', 'id="myidcard"', 'data-act="cstart"', 'data-act="export"', 'data-act="import"', 'data-act="terms"', 'バージョン']) assert(s.includes(x) && !g.includes(x), x);
  assert(g.includes('<h1>目標</h1>') && s.includes('<h1>設定</h1>'));
  assert(!/目標・設定/.test(JSON.stringify(a.json('WORDS'))), '前の名前で案内しない');
  a.click('idset'); assert.strictEqual(a.run('tab'), 'settings');
});
test('AI用のURL: 同じIDの端末どうしは、暗号にした鍵でそろう。使えない鍵・ちがうID・圏外では、消したり書きかえたりしない', async () => {
  const K1 = '1'.repeat(48), K2 = '2'.repeat(48), T = 'a'.repeat(48), calls = [];
  let live = K1, net = true;
  const mk = (tok, aik) => { const a = load({ guide: 1 }); a.webcrypto = require('crypto').webcrypto; a.pingFetch = async u => { const k = u.split('/').pop(); calls.push(k); if (!net) throw new TypeError('net'); return { ok: k === live, status: k === live ? 200 : 404 }; };
    a.put({ crypto: a.webcrypto, fetch: a.pingFetch, TextEncoder, TextDecoder, btoa, atob, Uint8Array });
    a.run(`C={token:'${tok}',ai:true,${aik ? `aik:'${aik}',` : ''}known:{},queue:[],rev:1}; cloudPush=()=>{}`); return a; };
  const a = mk(T, K1); await a.run('aiShare()'); const box = a.run('S.aiBox');
  assert(/^[A-Za-z0-9+/=]{40,200}$/.test(box) && !box.includes(K1) && !Buffer.from(box, 'base64').toString('latin1').includes(K1), '鍵がそのまま見えない');
  assert.strictEqual(a.json('settingsOut()').aiBox, box); assert(!JSON.stringify(a.json('settingsOut()')).includes(K1));
  const b = mk(T); b.run(`S.aiBox=${JSON.stringify(box)}`); await b.run('aiShare()'); assert.strictEqual(b.run('C.aik'), K1); assert(b.run('aiLink()').endsWith(K1));
  const n = calls.length; await b.run('aiShare()'); assert.strictEqual(calls.length, n, '変わっていなければ、聞きに行かない');
  const c = mk('b'.repeat(48)); c.run(`S.aiBox=${JSON.stringify(box)}`); await c.run('aiShare()'); assert(!c.run('C.aik'), 'ちがうIDでは開かない');
  live = K2; const d = mk(T, K2); d.run(`S.aiBox=${JSON.stringify(box)}`); await d.run('aiShare()'); assert.strictEqual(d.run('C.aik'), K2); assert.notStrictEqual(d.run('S.aiBox'), box, '作り直した鍵で上書きする');
  b.run(`S.aiBox=${JSON.stringify(d.run('S.aiBox'))}`); await b.run('aiShare()'); assert.strictEqual(b.run('C.aik'), K2, '古い鍵の端末も、新しい鍵になる');
  net = false; const e = mk(T, K1); await e.run('aiShare()'); assert.strictEqual(e.run('C.aik'), K1); assert(!e.run('S.aiBox')); net = true; await e.run('aiShare()'); assert(!e.run('C.aik'), '使えないと分かった鍵は捨てる');
});
test('ID: 設定の画面から、伏せたままコピーできる', async () => {
  const a = load({ guide: 1 }), T = 'c'.repeat(44) + '1234'; a.run(`C={token:'${T}',known:{},queue:[]};tab='settings';var out=[];navigator.clipboard={writeText:x=>{out.push(x);return Promise.resolve()}}`);
  const v = a.view(); assert(v.includes('data-act="idcopyset"') && v.includes('EMZ-••••1234') && !v.includes(T));
  a.click('idcopyset'); await 0; assert.deepStrictEqual(a.json('out'), ['EMZ-' + T]); assert(a.run('C.kept'));
});
test('IDのメール: ログインのリンク、ID、下の方にトップページのURL(IDの付かないもの)が載る', () => {
  const a = load({ guide: 1 }); a.run("C={token:'a'.repeat(48),known:{},queue:[]}");
  const L = a.run('idMail().text').split('\n'), top = a.run('appUrl()'), i = L.indexOf(top);
  assert(L.includes(a.run('loginLink()')) && L.some(x => x.includes(a.run('idText()'))));
  assert(i > L.indexOf(a.run('loginLink()')) && !L[i].includes('#') && !L[i].includes('a'.repeat(48)), 'トップページの行');
});
test('はじめに: ログインの入口は1歩目の一番上に1つだけ。2歩目からと、ログインしたあとは出ない', () => {
  const a = load(), v = a.view();
  assert.strictEqual(v.split('data-act="cjoin"').length, 2); assert(v.includes('前にも使っていた方') && v.indexOf('data-act="cjoin"') < v.indexOf('id="nick"'));
  a.run("setRef('y',1985);setRef('sex','m')"); a.click('wnext'); assert(!a.view().includes('data-act="cjoin"'));
  a.run("wstep=1;C={token:'a'.repeat(48),known:{},queue:[]};wid=true"); assert(!a.run('vWelcome()').includes('data-act="cjoin"'));
});
test('お使いになる前に: 初めての人は、読んで押すまで進めない。使っている人には1行だけ。あとからも読める', () => {
  const T = (st, ex) => load(st, ex, TERMSON), a = T(); let v = a.view();
  assert(isWelcome(v) && v.includes('class="terms"') && v.includes('data-act="termsok"') && !/data-act="(wnext|wskip|wstart)"/.test(v), '進むボタンは1つだけ');
  assert(v.indexOf('data-act="cjoin"') > v.indexOf('data-act="termsok"') && v.split('data-act="cjoin"').length === 2 && v.includes('前にも使っていた方'), '前にも使っていた人は、読む前にログインできる。入口は、緑のボタンの下に1つ(2026-12-30)');
  for (const w of ['目安', 'お約束するものではありません', '日本食品標準成分表', '日本人の食事摂取基準', 'AIの推定', '個人差', '妊娠中']) assert(v.includes(w), w);
  a.click('termsok'); v = a.view();
  assert(isWelcome(v) && !v.includes('class="terms"') && v.includes('data-act="wnext"')); assert.strictEqual(JSON.parse(a.store['karada.v1']).terms, 1);
  assert(!T(a.store['karada.v1']).view().includes('class="terms"'), '2回目は出ない');
  const b = T({ guide: 1 }); v = b.view(); assert(!isWelcome(v) && v.includes('data-act="terms"') && v.includes('class="datebar'), '使っている人は止めない');
  b.click('terms'); assert(b.sheet().includes('class="terms"') && b.sheet().includes('data-act="termsok"')); b.click('termsok'); assert(!b.view().includes('data-act="terms"'));
  b.run("tab='settings'"); assert(b.view().includes('data-act="terms"')); b.click('terms'); assert(b.sheet().includes('class="terms"') && !b.sheet().includes('data-act="termsok"'));
  assert.strictEqual(T({ guide: 1, terms: 99 }).run('termsOn()'), true, '知らない版は、読んでいないとみる');
  assert(!('terms' in b.json('settingsOut()')), '端末ごとの印で、クラウドには送らない');
});
test('はじめに: 飛ばすと次からは出ず、今日の画面には1行だけ残る。タイプを選ぶか×で消え、設定から直せる', () => {
  const a = load(); a.view(); a.run("setRef('y',1985);setRef('sex','m')"); a.click('wnext'); a.click('wskip');
  // 「まずは1品」の行は無くした(2026-12-30。ブロッコZのせりふが同じ役)。すぐに、タイプの1行が出る
  assert(!a.view().includes('data-act="wfirst"'));
  assert(!isWelcome(a.view()) && a.view().includes('data-act="wtype"'));
  const b = load(a.store['karada.v1']);
  assert(!isWelcome(b.view()) && b.view().includes('data-act="wtype"'));
  b.click('wtype');
  assert.strictEqual(b.run('tab'), 'goals');
  assert(/<details[^>]*data-og="type" open/.test(b.view()), '開いた状態で出る');
  b.click('mytype', { k: 'goal', v: 'keep' }); b.run("tab='today'");
  assert(!b.view().includes('data-act="wtype"'));
  a.click('wtypex');
  assert(!a.view().includes('data-act="wtype"'));
  assert(!load(a.store['karada.v1']).view().includes('data-act="wtype"'));
});
test('はじめに: すでに使っている人(記録・体重・タイプ・前の「あとでやる」・クラウド)には出さない', () => {
  for (const st of [{ weights: { '2026-03-01': 60 } }, { days: { '2026-03-01': { foods: [], ex: [] } } }, { type: { goal: 'keep' } }, { guide: 1 }, { guide: 2, weights: { '2026-03-01': 60 } }])
    assert(!isWelcome(load(st).view()), JSON.stringify(st));
  assert(!isWelcome(load(undefined, { 'karada.cloud': JSON.stringify({ token: 't', known: {}, queue: [] }) }).view()));
  const a = load(); a.run("C={token:'t',known:{},queue:[]}; applyServer({entries:[],settings:{},rev:1},true); C=null");
  assert.strictEqual(a.run('S.guide'), 1, 'IDでつないだら出さない');
});
test('はじめに: タイプと性別・年齢の選ぶ欄は、設定と同じ部品1つ', () => {
  for (const name of ['typeBody', 'refBody']) assert.strictEqual((APPSRC.match(new RegExp('function ' + name + '\\(', 'g')) || []).length, 1, name);
  assert.strictEqual((APPSRC.match(/data-act="mytype" data-k/g) || []).length, 1);
  assert(!APPSRC.includes('guideCard'));
});

/* ===== 操作 ===== */
test('操作: 食事の追加・量の変更(id はそのまま)・削除と元に戻す', () => {
  const a = load();
  a.run('foodSheet(2); foodDetail(0)');
  a.$('#g').value = '１５０';
  a.click('addfood');
  const id = a.run('getDay(TODAY()).foods[0].id');
  assert.deepStrictEqual(a.json('[getDay(TODAY()).foods[0].g, getDay(TODAY()).foods[0].m]'), [150, 2]);
  a.click('editfood', { id });
  a.$('#g').value = '80';
  a.click('upfood');
  assert.deepStrictEqual(a.json('[getDay(TODAY()).foods.length, getDay(TODAY()).foods[0].id, getDay(TODAY()).foods[0].g]'), [1, id, 80]);
  a.click('delfood', { id });
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0);
  a.click('undo');
  assert.strictEqual(a.run('getDay(TODAY()).foods[0].id'), id);
  assert.strictEqual(JSON.parse(a.store['karada.v1']).days['2026-03-15'].foods.length, 1, '保存されている');
});
test('操作: おやすみ・予定の切り替え', () => {
  const a = load();
  a.click('rest');
  assert(a.run('isRest(TODAY())'));
  a.click('rest');
  assert(!a.run('isRest(TODAY())'));
  a.click('plan');
  a.click('setplan', { n: '500' });
  a.click('setplan', { n: '800' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).notes.map(n=>n.plan)'), [800]);
  a.click('delplan');
  assert.strictEqual(a.run('planOf(TODAY())'), 0);
});

/* ===== 画面の通し ===== */
function smoke(setup) {
  const a = load();
  a.run(setup);
  for (const variant of ['', 'S.hideK=true; S.hideW=true;', "S.hideK=false; S.hideW=false; S.span=7; S.exRate=50; S.exGoal=0; S.goalW=null;"]) {
    a.run(variant);
    screens(a, (where, h) => clean(h, where));
    a.run("tab='settings'"); clean(a.view(), '設定'); a.run("tab='goals'"); clean(a.view(), '目標');
    a.run("tab='today'; cur=day(1)"); clean(a.view(), '昨日');
    a.run('cur=day(-2)'); clean(a.view(), '2日後');
    a.run("cur=TODAY(); calShift(-1); tab='history'"); clean(a.view(), '先月');
    a.run('calShift(1)');
  }
  const open = (name, code, box = '#sheet') => { a.run(code); clean(a.$(box).innerHTML, name); a.run('closeSheet()'); };
  for (let m = 0; m < 4; m++) open('食事' + m, `foodSheet(${m})`);
  for (const i of [0, a.run('FOODS.findIndex(f=>f[1]===CAT.dish)'), a.run('allFoods().length-1')]) open('量' + i, `foodSheet(0); foodDetail(${i})`, '#fbody');
  open('ざっくり', 'foodSheet(0); roughForm()', '#fbody');
  open('食品の登録', 'foodSheet(0); newFoodForm()', '#fbody');
  if (a.run('S.myFoods.length')) open('食品を直す', 'foodSheet(0); newFoodForm(0)', '#fbody');
  for (let i = 0; i < a.run('EX.length'); i++) open('運動' + i, `exSheet(); exDetail(${i})`, '#xbody');
  for (const id of a.json('getDay(TODAY()).foods.map(e=>e.id)')) open('食事を直す', `editFood('${id}')`);
  for (const id of a.json('getDay(TODAY()).ex.map(e=>e.id)')) open('運動を直す', `editEx('${id}')`);
  open('AIの取り込み', 'aiSheet()');
  a.run('aiSheet()');
  a.$('#ait').value = '{"date":"2026-03-14","foods":[{"name":"<b>","kcal":300}],"ex":[{"name":"散歩","kcal":80}]}';
  a.run('aiPreview()');
  clean(a.$('#aires').innerHTML, 'AIの確認');
  assert(a.$('#aires').innerHTML.includes('&lt;b&gt;'));
  a.click('aiadd');
  a.run('cur=TODAY()');
  clean(a.view(), '取り込み後');
}
test('画面: 記録なし', () => smoke(''));
test('画面: 1日ぶん', () => smoke('food(0,ideal()); food(0,vec({kcal:400}),{rough:true}); exr(0,200); S.weights={[TODAY()]:67}; S.guide=1;'));
test('画面: 40日ぶん', () => smoke(mixed(40)));
test('数日の平均: 付け忘れの日は入れない', () => {
  const a = load();
  a.run('S.span=2; food(1, vec({ kcal: 214, p: 12 })); food(0, ideal())');
  assert.strictEqual(a.run('viewStats().k'), 1);
  near(a.run('viewStats().avg[1]'), a.run('totals(getDay(TODAY())).t[1]'));
});

test('ヘルスケア: 届いた歩数と消費は別に持ち、運動には数えない。押したときだけ運動になる', () => {
  const a = load();
  a.run("S.guide=1; putLocal('hk-'+TODAY(),{day:TODAY(),kind:'ex',data:{n:'ヘルスケア',hk:true,steps:8234,kcal:412}})");
  assert.deepStrictEqual(a.json('S.hk[TODAY()]'), { steps: 8234, kcal: 412 });
  assert.strictEqual(a.run('totals(getDay(TODAY())).ex'), 0);
  assert.deepStrictEqual(a.json("localEntries()['hk-'+TODAY()].data"), { n: 'ヘルスケア', hk: true, steps: 8234, kcal: 412 });
  let v = a.view();
  assert.ok(v.includes('8,234') && v.includes('運動に入れる'), '今日の画面に歩数とボタン');
  a.click('hkadd');
  assert.strictEqual(a.run('totals(getDay(TODAY())).ex'), 412);
  assert.ok(a.view().includes('運動に入れてあります'));
  a.run("putLocal('hk-'+TODAY(),{day:TODAY(),kind:'ex',data:{hk:true,steps:9000,kcal:500}})");
  assert.ok(a.view().includes('届いた数字にする'));
  a.click('hkadd');
  assert.strictEqual(a.run('getDay(TODAY()).ex.length'), 1);
  assert.strictEqual(a.run('totals(getDay(TODAY())).ex'), 500);
  assert.deepStrictEqual(a.json('cleanState(JSON.parse(JSON.stringify(S))).hk[TODAY()]'), { steps: 9000, kcal: 500 });
  a.run("delLocals(new Set(['hk-'+TODAY()]))");
  assert.strictEqual(a.run('S.hk[TODAY()]'), undefined);
  a.run("S.hideK=true; putLocal('hk-'+TODAY(),{day:TODAY(),kind:'ex',data:{hk:true,steps:100,kcal:50}})");
  assert.ok(!a.view().includes('動いて使った'), '数字を隠すときはカロリーを出さない');
  a.run("tab='settings'");
  assert.ok(a.view().includes('iPhoneのヘルスケア'));
});

/* 今日から k 日前の、ヘルスケアから届いた分を入れる */
const HK = "var hkIn = (k, steps, kcal) => putLocal('hk-' + day(k), { day: day(k), kind: 'ex', data: { hk: true, steps, kcal } }); S.guide = 1;";
const srv = (a, entries, more) => a.run(`{ const had = !!C; if (!had) C = { token: 't', known: {}, queue: [] };
  applyServer(${JSON.stringify({ rev: 2, ai: true, entries, settings: {}, ...more })}); if (!had) C = null; }`);
const ent = (id, day, data) => ({ id, day, kind: 'ex', data });
test('ヘルスケア: 履歴に歩数が出て、3日以上あれば7日の平均も出る', () => {
  const a = load();
  a.run(HK + "exr(0,100); hkIn(0,8000,300); hkIn(1,6000,null)");
  a.run("tab='history'");
  let v = a.view();
  assert(v.includes('8,000歩・動いて使った 300kcal') && v.includes('6,000歩'));
  assert(!v.includes('今日までの7日間の歩数'), '2日では平均を出さない');
  a.run('hkIn(6,7000,null); hkIn(7,99999,null)');
  v = a.view();
  assert(v.includes('今日までの7日間の歩数') && v.includes('届いた3日の') && v.includes('7,000歩'));
  a.run('S.hideK=true');
  v = a.view();
  assert(v.includes('8,000歩') && !v.includes('動いて使った'));
  clean(v, '履歴');
  const b = load();
  b.run(HK + "hkIn(0,100,null); hkIn(1,200,null); hkIn(2,300,null); tab='history'");
  assert(plain(b.view()).includes('200歩') && b.view().includes('今日までの7日間の歩数'), '歩数だけでも出る');
});
test('ヘルスケア: CSV は後ろに列を足し、Markdown と AIに渡す文にも入る。無ければ前のまま', () => {
  const a = load();
  a.run(HK + 'exr(0,100)');
  const head = parseCsv(a.run('csvText(30)').slice(1))[0];
  assert(!head.includes('歩数') && !a.run('mdText(30)').includes('ヘルスケア') && !a.run('aiText()').includes('ヘルスケア'));
  a.run('hkIn(0,8000,300); hkIn(2,5000,null); S.hideK=true');
  const rows = parseCsv(a.run('csvText(30)').slice(1));
  assert.deepStrictEqual(rows[0], [...head, '歩数', 'ヘルスケアの消費(kcal)']);
  assert(rows.every(r => r.length === rows[0].length), '列の数');
  assert.deepStrictEqual(rows.filter(r => r[1] === 'ヘルスケア').map(r => [r[0], ...r.slice(-2)]), [['2026-03-13', '5000', ''], ['2026-03-15', '8000', '300']]);
  const md = a.run('mdText(30)'), t = a.run('aiText()');
  assert(md.includes('- ヘルスケア: 歩数 8,000歩・動いて使った 300kcal') && md.includes('## 2026-03-13'));
  assert(t.includes('  ヘルスケア: 歩数 8,000歩・動いて使った 300kcal') && t.includes('  ヘルスケア: 歩数 5,000歩'));
  assert.strictEqual(t.split('\n').filter(l => /^2026-03-\d\d/.test(l)).length, 7);
  const b = load();
  b.run(HK + 'hkIn(1,4000,null)');
  b.click('xcsv');
  assert.deepStrictEqual([b.alerts.length, b.files.length], [0, 1], '歩数だけでも書き出せる');
});
test('ヘルスケア: 自動で運動に入れる(オンのときだけ・増えない・ほかの運動がある日はそのまま)', () => {
  const a = load();
  a.run(HK + 'hkIn(0,8000,300); hkIn(1,7000,250); exr(1,100); hkIn(2,500,null)');
  assert.strictEqual(a.run('hkSync()'), false, '初めはオフ');
  assert.strictEqual(a.run('settingsOut().hkAuto'), undefined);
  a.click('hkauto');
  assert.deepStrictEqual(a.json('getDay(TODAY()).ex.map(e=>[e.id,e.kcal])'), [['hkauto-2026-03-15', 300]]);
  assert.strictEqual(a.run('getDay(day(1)).ex.length'), 1);
  assert.strictEqual(a.run('getDay(day(2)).ex.length'), 0);
  a.run('cur=day(1)');
  assert(a.view().includes('data-act="hkadd"'), 'ほかの運動がある日はボタンのまま');
  a.run('cur=TODAY()');
  const today = a.run('TODAY()'), hk = kcal => ent('hk-' + today, today, { hk: true, steps: 9000, kcal });
  srv(a, [hk(420), ent('hkauto-' + today, today, { n: 'ヘルスケアの消費', kcal: 300 })]);
  assert.deepStrictEqual(a.json('getDay(TODAY()).ex.map(e=>[e.id,e.kcal])'), [['hkauto-' + today, 420]]);
  srv(a, [hk(430), ent('x1', today, { n: '散歩', kcal: 80 })]);
  assert.deepStrictEqual(a.json('getDay(TODAY()).ex.map(e=>e.id)'), ['x1'], 'ほかの端末で消した分は作り直さない');
  const b = load();
  b.run(HK + 'S.hkAuto=true');
  srv(b, [hk(200), ent('x1', today, { n: '散歩', kcal: 80 })]);
  assert.strictEqual(b.run('getDay(TODAY()).ex.length'), 1, '届いた順がどうでも、ほかの運動がある日には入れない');
  srv(b, [hk(200)]);
  srv(b, [hk(200), ent('hkauto-' + today, today, { n: 'ヘルスケアの消費', kcal: 200 })]); // 送ったあとは、サーバーにもある
  assert.strictEqual(b.run('getDay(TODAY()).ex.length'), 1);
  b.click('delex', { id: 'hkauto-' + today });
  b.run('hkSync()');
  assert.strictEqual(b.run('getDay(TODAY()).ex.length'), 0, '消した記録は戻らない');
  b.click('hkadd');
  b.run('getDay(TODAY()).ex[0].kcal=150; hkSync()');
  assert.strictEqual(b.run('getDay(TODAY()).ex[0].kcal'), 150, '手で直した数字は、新しい数字が届くまで残る');
  b.click('hkauto');
  assert.strictEqual(b.run('getDay(TODAY()).ex.length'), 1, 'オフにしても消えない');
  b.click('hkauto');
  const c = load(JSON.parse(b.run('JSON.stringify(S)')));
  assert.deepStrictEqual(c.json('[cleanState(S).hkAuto,cleanState(S).hkDone,getDay(TODAY()).ex.length]'), [true, { [today]: 200 }, 1]);
  const d = load({ guide: 1, hkAuto: true, hk: { [today]: { steps: 1, kcal: 90 } }, days: {} });
  assert.deepStrictEqual(d.json('getDay(TODAY()).ex.map(e=>e.kcal)'), [90], '開いたときにも入る');
});
test('ヘルスケア: ほかの運動と両方を数えている日は「重複かも」を出し、人が選ぶ。勝手には外さない', () => {
  const a = load({ guide: 1 }), shown = () => a.view().includes('class="hktwice"');
  a.run(HK + 'hkIn(0,8000,300);exr(0,100)'); const n = () => a.run('getDay(TODAY()).ex.length');
  assert(!shown(), '運動に入れていなければ、重複していない');
  a.click('hkadd'); assert(shown()); assert.strictEqual(n(), 2, '出すだけで、外さない');
  a.click('hkseen'); assert(!shown() && n() === 2, '重複していない、と答えたら消える');
  const c = load(JSON.parse(a.run('JSON.stringify(cleanState(S))'))); assert(!c.view().includes('class="hktwice"'), '開き直しても、もう聞かない');
  assert.strictEqual(a.run('JSON.stringify(settingsOut()).includes("hkSeen")'), false, 'この端末だけ');
  a.run("mutDay().ex.push({id:'later',n:'散歩',mets:null,min:null,kcal:50});save()"); assert(shown(), '運動を足したら、また聞く');
  a.click('delex', { id: a.run('hkId(TODAY())') }); assert(!shown() && n() === 2, 'ヘルスケアの分だけ外れる');
  a.run('S.hkAuto=true;hkSync()'); assert.strictEqual(n(), 2, '外した分は戻らない');
  const b = load({ guide: 1 }); b.run(HK + 'hkIn(0,8000,300)'); b.click('hkadd'); assert(!b.view().includes('class="hktwice"'), 'ヘルスケアの分だけなら出ない');
});
test('ヘルスケア: 配るショートカットへのリンクは、送り先のURLがあるときだけ出て、ファイルもある', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), a = load({ guide: 1 }), link = 'href="https://raw.githubusercontent.com/nawomu/karada/main/EatMoveZ.shortcut"'; // 外の住所で開く(中の住所だと、ホーム画面のアプリから戻れなくなる)
  a.run("openG.add('sethk')"); assert(!a.run('hkCard()').includes(link));
  a.run("C={token:'x',ai:true,aik:'k'}"); assert(a.run('hkCard()').includes(link));
  assert(a.run('hkCard()').includes('href="shortcuts://run-shortcut?name=EatMoveZ"'), 'アプリから動かすボタン');
  a.run("tab='today';S.hk={[TODAY()]:{steps:1200,kcal:null}}"); assert(!a.view().includes('run-shortcut'), 'iPhone でなければ、今日の画面には出さない');
  a.run("navigator.userAgent='iPhone'"); assert(a.view().includes('run-shortcut'), 'iPhone で一度届いたら、今日の画面にも出る');
  a.run("openG.add('sethk')"); assert(a.run('hkCard()').includes('href="https://raw.githubusercontent.com/nawomu/karada/main/EMZ.shortcut"'), 'ホーム画面に置くアイコン');
  for (const f of ['EatMoveZ', 'EMZ']) assert.strictEqual(fs.readFileSync(path.join(root, f + '.shortcut')).subarray(0, 4).toString(), 'AEA1', '署名ずみの形');
  assert(!/functions\/v1/.test(fs.readFileSync(path.join(root, 'tools/build_shortcut.py'), 'utf8')), '送り先のURLを書かない');
});
test('ヘルスケア: 使っている iPhone だけ、開いた後にもう一度受け取りに行く(アイコン EMZ は、開いてから送る)', () => {
  const a = load({ guide: 1 }), n = () => a.run("(()=>{const was=setTimeout,ms=[];setTimeout=(f,x)=>{ms.push(x)};hkSoon();setTimeout=was;return ms.join()})()");
  a.run("C={token:'x'};navigator.userAgent='iPhone';S.hk={}"); assert.strictEqual(n(), '', '使っていなければ行かない');
  a.run("S.hk={[TODAY()]:{steps:1,kcal:null}}"); assert.strictEqual(n(), a.run('LIMITS.hkPulls.join()'));
  a.run("navigator.userAgent=''"); assert.strictEqual(n(), '');
});
test('ヘルスケア: AIとの接続が切れたら、おぼえた住所を出さない', () => {
  const a = load();
  a.run("S.guide=1; C={token:'t',ai:true,aik:'secretkey',known:{},queue:[]}; tab='settings'");
  assert(a.view().includes('id="hkurl"') && a.run('hkLink()').endsWith('secretkey/health') && a.view().includes('AI用のURLを作り直すと、このURLは使えなくなります'));
  srv(a, [], { ai: false });
  assert(!a.view().includes('id="hkurl"') && a.run('hkLink()') === '');
  assert.strictEqual(a.run('C.aik'), undefined);
  srv(a, [], { ai: true });
  const v = a.view();
  assert(!v.includes('id="hkurl"') && v.includes('作った端末でこのアプリを一度開くと'), 'ほかの端末で作り直した後も、古い住所は出ない');
  a.run("C.aik='newkey'; applyServer({rev:3,ai:false,entries:[],settings:{}},false,'old')");
  assert.strictEqual(a.run('C.aik'), 'newkey', '聞いている間に作り直した住所は残す');
  assert(!a.view().includes('id="hkurl"') && a.run('aiLink()') === '', 'C.ai が false なら出さない');
});

test('色: あんず色は運動だけ(★・重点・新しいコメントの印・枠には使わない)', () => {
  const css = HTML.slice(HTML.indexOf('<style>'), HTML.indexOf('</style>'));
  const bad = css.split(/[\n}]/).filter(l => l.includes('var(--move)') && !/\.cut|\.trio \.m|\.add\.m|\.h?go\.m|\.hkrow|\.cal u|\.move-card|\.fabm \.ex|\.qa\.mv/.test(l)); // .qa.mv=運動のセットを入れる「+」
  assert.deepStrictEqual(bad, []);
});
test('目標: 栄養素の分類は、はじめの1つだけ開き、ほかはたたむ。たたんだ中で変えた数を見出しに出す', () => {
  const a = load(); a.run("tab='goals';render()");
  assert.strictEqual((a.view().match(/data-og="tgt\d"/g) || []).length, a.json('GROUPS.length') - 1);
  assert(!/data-og="tgt\d" open/.test(a.view()));
  a.run("S.my[GROUPS[2][1][0]]=[1,2];render()");
  assert(/data-og="tgt2"><summary>.*?<small>[^<]*1/.test(a.view()));
});
test('体重: 今日の画面のカードから、前の日の体重と目標体重を入れられる。空にするとその日の分を消す', () => {
  const a = load();
  a.run("S.guide=1; S.weights={[day(3)]:70}; S.weight=70; cur=day(1)");
  let v = a.view();
  assert.ok(v.includes(`data-act="wopen" data-k="${a.run('day(1)')}"`) && v.includes('id="gw"'));
  wput(a, a.run('day(1)'), '69.2');
  assert.strictEqual(a.run('S.weights[day(1)]'), 69.2);
  assert.strictEqual(a.run('S.weight'), 69.2);
  wput(a, a.run('day(2)'), '71');
  assert.strictEqual(a.run('S.weight'), 69.2, '古い日の体重は、計算に使う体重を変えない');
  a.click('wopen', { k: a.run('day(1)') }); a.click('wdel');
  assert.strictEqual(a.run('S.weights[day(1)]'), undefined);
  assert.strictEqual(a.run('S.weight'), 71);
  a.change({ id: 'gw', value: '65', dataset: {} });
  assert.strictEqual(a.run('S.goalW'), 65);
  wput(a, '2099-01-01', '68');
  assert.strictEqual(a.run('S.weights[TODAY()]'), 68, '先の日付には入れない');
});

test('画面: 値の無い記録・目標なし・量0でも崩れない', () => smoke("food(0,vec({}),{g:0}); food(1,vec({kcal:0})); exr(0,0); S.my={1:[null,null],16:[null,0]}; S.guide=1;"));

/* ===== 継ぎ足し日記 ===== */
const DIARY = `
S.guide=1;
food(0, vec({kcal:520, p:22}), {id:'bf', m:0, n:'納豆ごはん', g:200});
exr(0, 180, {id:'run1', n:'ジョギング', min:30});
note(0, {id:'post-'+day(0)+'-m0', text:'朝から納豆\\n二行目', post:'m0', at:'08:10'});
note(0, {id:'post-'+day(0)+'-x-run1', text:'川ぞいを走った', post:'x:run1', at:'07:00', ph:true});
note(0, {id:'aic1', text:'よいスタートですね', re:'m0', ai:true, at:'09:00'});
note(0, {id:'aic2', text:'走れましたね', re:'x:run1', ai:true, at:'09:01'});
note(0, {id:'aic3', text:'一日おつかれさまでした', re:'day', ai:true, at:'22:00'});
note(0, {id:'memo', text:'ただのメモ'});
`;
// 今日の日記は1件1行(版250)。行を上から順に全部押して、読む窓の中身をつなげる
const readAll = a => [...diaryOfView(a.view()).matchAll(/data-act="dread" data-d="([^"]*)" data-k="([^"]*)" data-id="([^"]*)"/g)].map(m => { a.click('dread', { d: m[1], k: m[2], id: m[3] }); const h = a.sheet(); a.run('closeSheet()'); return h; }).join('');
const diaryOfView = h => h.slice(h.indexOf('class="card diary"'), h.indexOf('class="card"', h.indexOf('class="card diary"') + 20));
test('日記: 投稿とコメントの印は、送る形にして戻しても残る(読み込みでも)', () => {
  const a = load();
  a.run(DIARY);
  const before = a.json('localEntries()');
  assert.deepStrictEqual(before['post-2026-03-15-x-run1'].data, { text: '川ぞいを走った', post: 'x:run1', ph: true, at: '07:00' });
  assert.deepStrictEqual(before.aic1.data, { text: 'よいスタートですね', re: 'm0', ai: true, at: '09:00' });
  a.run('var L=localEntries(); S.days={}; Object.keys(L).forEach(id=>putLocal(id,L[id]))');
  assert.deepStrictEqual(a.json('localEntries()'), before);
  assert.deepStrictEqual(a.json('cleanState(JSON.parse(JSON.stringify(S))).days'), a.json('S.days'));
  const long = a.run("postId('2026-03-15','x:'+'a'.repeat(40))");
  assert(/^[A-Za-z0-9_-]{1,40}$/.test(long), 'サーバーが受け付ける長さ: ' + long);
  assert.strictEqual(a.run("cleanState({days:{'2026-03-15':{notes:[{id:'z',text:'',post:'x:'+'a'.repeat(40)}]}}}).days['2026-03-15'].notes[0].id"), long);
});
test('日記: 形のおかしい印は入れない', () => {
  const a = load();
  const bad = [{ post: 'm4' }, { post: '"><img>' }, { post: ['m0'] }, { post: 'x:' + 'a'.repeat(41) }, { re: 'm0' }, { re: '<b>', ai: true }, { ai: true, ph: true, at: '09:00' }];
  bad.forEach((x, i) => a.run(`putLocal('b${i}', {day: TODAY(), kind: 'note', data: ${JSON.stringify({ text: 't', ...x })}})`));
  assert.deepStrictEqual(a.json('getDay(TODAY()).notes.map(n=>Object.keys(n).join())'), bad.map(x => x.ai && !x.re ? 'id,text,ai,at' : 'id,text'), '最後の1つは、AIの伝言(写真の印だけ捨てる)');
  a.run("putLocal('p', {day: TODAY(), kind: 'note', data: {text: 'あ'.repeat(999), post: 'm1', at: '25:00', ph: 'yes', re: 'day', ai: true}})");
  const n = a.json("getDay(TODAY()).notes.find(n=>n.id==='p')");
  assert.deepStrictEqual([n.text.length, n.post, n.at, n.ph, n.re, n.ai], [400, 'm1', undefined, undefined, undefined, undefined]);
  clean(a.view(), '今日');
});
test('日記: カードは時刻順で、コメントは自分の投稿の下。メモの欄には出さない', () => {
  const a = load();
  a.run(DIARY);
  const v = a.view(), d = readAll(a), at = s => { const i = d.indexOf(s); assert(i >= 0, s); return i; };
  const order = ['07:00', '川ぞいを走った', '走れましたね', '08:10', '朝から納豆', '納豆ごはん 200g', 'よいスタートですね', '1日へのコメント', '一日おつかれさまでした'].map(at);
  assert.deepStrictEqual(order, order.slice().sort((x, y) => x - y));
  const b = v.indexOf('class="card board"'), memo = v.slice(b, v.indexOf('<div class="card', b + 9)); assert(b >= 0);
  assert(memo.includes('ただのメモ') && !memo.includes('よいスタート') && !memo.includes('朝から納豆'));
  assert(v.includes('class="pline"') && v.includes('AI<span class="sr">のコメント</span> 1'));
  a.run("tab='history'");
  assert(a.view().includes('class="dmark"'));
  a.run("tab='today'"); assert(readAll(a).includes('よいスタートですね'));
  a.click('delnote', { id: 'aic1' });
  assert(!readAll(a).includes('よいスタートですね'));
});
test('日記: 投稿が無い日は一言だけ。先の日には出さない', () => {
  const a = load();
  a.run('S.guide=1');
  let v = a.view();
  assert(v.includes('class="note dempty"') && !v.includes('class="card diary"') && v.includes('data-act="post" data-k="m0"'));
  a.run('cur=day(-1)');
  v = a.view();
  assert(!v.includes('data-act="post"') && !v.includes('dempty'));
});
test('日記: 「カロリーの数字を隠す」では、日記にも数字を出さない', () => {
  const a = load();
  a.run(DIARY);
  assert(plain(readAll(a)).includes('1040kcal') && plain(readAll(a)).includes('消費180kcal'), plain(readAll(a)));
  a.run('S.hideK=true');
  const d = diaryOfView(a.view()) + readAll(a);
  assert(!d.includes('kcal') && !d.includes('1040') && !d.includes('180'), plain(d));
  assert(plain(d).includes('たんぱく質44g') && d.includes('30分'));
});
test('日記: 書き出しとAIに渡す文では、日記として1回だけ出る', () => {
  const a = load();
  a.run(DIARY);
  const count = (s, w) => s.split(w).length - 1;
  const md = a.run('mdText(30)');
  assert(md.includes('### 日記') && md.includes('- 朝食 08:10: 朝から納豆 二行目') && md.includes('(写真あり。') && md.includes('- AIのコメント(朝食): よいスタートですね'));
  for (const w of ['朝から納豆', 'よいスタートですね', '一日おつかれさまでした', 'ただのメモ']) assert.strictEqual(count(md, w), 1, 'md ' + w);
  assert(!md.includes('- メモ: 朝から') && !md.includes('- メモ: よい'));
  const rows = parseCsv(a.run('csvText(30)').slice(1));
  assert.strictEqual(rows[0][rows[0].length - 1], '日記の文');
  assert(rows.every(r => r.length === rows[0].length), '列の数');
  assert.strictEqual(rows.filter(r => r[1] === '日記').length, 2);
  assert.strictEqual(rows.filter(r => r[1] === 'AIコメント').length, 3);
  assert(rows.some(r => r[1] === '日記' && r[3] === 'ジョギング' && r[r.length - 1] === '川ぞいを走った'));
  const t = a.run('aiText()');
  assert.strictEqual(count(t, '朝から納豆'), 1);
  assert(t.includes('日記(運動: ジョギング): 川ぞいを走った') && !t.includes('よいスタート'));
  assert(!load().run("food(0,vec({kcal:1})); csvText(30)").includes('日記の文'), '日記が無ければ列を足さない');
});
test('日記: 運動を消すと投稿とコメントも消え、「元に戻す」で戻る。食事を消しても投稿は残る', () => {
  const a = load();
  a.run(DIARY);
  const ids = () => a.json('getDay(TODAY()).notes.map(n=>n.id)');
  const all = ids();
  a.click('delex', { id: 'run1' });
  assert.deepStrictEqual(ids(), ['post-2026-03-15-m0', 'aic1', 'aic3', 'memo']);
  assert(!a.view().includes('川ぞいを走った'));
  a.click('undo');
  assert.deepStrictEqual(ids().sort(), all.sort());
  a.click('delfood', { id: 'bf' });
  assert(ids().includes('post-2026-03-15-m0'));
  assert(readAll(a).includes('食事の記録はありません'));
});
test('日記: 書く・直す(時刻はそのまま)・消す', () => {
  const a = load();
  a.run('S.guide=1');
  a.click('post', { k: 'm2' });
  assert(a.sheet().includes('夕食の日記') && a.sheet().includes('ほかの端末には送りません') && !a.sheet().includes('capture'));
  a.$('#ptx').value = '   ';
  a.click('psave');
  assert.strictEqual(a.run('diaryNotes(TODAY()).length'), 0);
  a.$('#ptx').value = '焼き魚の日';
  a.click('psave');
  assert.deepStrictEqual(a.json('diaryNotes(TODAY())'), [{ id: 'post-2026-03-15-m2', text: '焼き魚の日', post: 'm2', at: '12:00' }]);
  a.run("diaryNotes(TODAY())[0].at='06:00'; note(0,{id:'c',text:'いいね',re:'m2',ai:true})");
  a.click('post', { k: 'm2' });
  a.$('#ptx').value = '焼き魚とみそ汁';
  a.click('psave');
  assert.deepStrictEqual(a.json('[postOf(TODAY(),"m2").text, postOf(TODAY(),"m2").at, diaryNotes(TODAY()).length]'), ['焼き魚とみそ汁', '06:00', 2]);
  a.click('post', { k: 'm2' });
  a.click('pdel');
  assert.strictEqual(a.run('getDay(TODAY()).notes.length'), 0);
});

/* ===== AIの新しいコメントの印 ===== */
const cmState = days => ({ guide: 1, days: Object.fromEntries(days.map(([k, id, re]) => [k, { foods: [], ex: [], notes: [{ id, text: 'コメント' + id, re: re || 'day', ai: true }] }])) });
const arrive = (a, list) => a.run(`applyServer(${JSON.stringify({ rev: 2, ai: true, settings: {}, entries: list.map(([day, id]) => ({ id, day, kind: 'note', data: { text: 'コメント' + id, re: 'day', ai: true } })) })})`);
const withCloud = a => a.run("C={token:'t',known:{},queue:[],rev:1}");
const timers = a => a.run('var T=[]; setTimeout=(f,ms)=>(T.push([f,ms]),T.length); clearTimeout=i=>{if(T[i-1])T[i-1][0]=()=>{}}');
test('新着: この版をはじめて開いたときは、前からのコメントに印を付けない', () => {
  const a = load(cmState([['2026-03-15', 'old1'], ['2026-03-10', 'old2']]));
  assert.deepStrictEqual(JSON.parse(a.store['karada.seen']), ['old2', 'old1']);
  const v = a.view();
  assert(!v.includes('class="newline') && !v.includes('newtag') && !v.includes('class="ndot"'));
});
test('新着: サーバーから届いたコメントは、上の1行・日記・日の並び・履歴に印が出て、数はアイコンにも出る', () => {
  const a = load({ guide: 1 });
  withCloud(a);
  a.run('var badge=[]; navigator.setAppBadge=n=>{badge.push(n)}; navigator.clearAppBadge=()=>{badge.push(0)}');
  timers(a);
  a.run('cur=day(2)');
  arrive(a, [['2026-03-15', 'n1'], ['2026-03-14', 'n2']]);
  assert.strictEqual(a.run('cmNew().length'), 2);
  let v = a.view();
  assert(plain(v).includes('AIから新しいコメントが2件あります今日の日記') && v.includes('data-act="cmgo" data-k="2026-03-15"'));
  assert(v.indexOf('class="newline') > v.indexOf('class="datebar') && v.indexOf('class="newline') < v.indexOf('class="hero"'));
  assert.strictEqual((v.match(/class="ndot" data-d/g) || []).length, 2);
  assert(v.includes('AIの新しいコメントがあります'));
  assert.strictEqual(a.run('badge[badge.length-1]'), 2);
  a.run("tab='history'");
  v = a.view();
  assert((v.match(/class="ndot" data-d="2026-03-14"/g) || []).length === 2, '7日の並びと履歴の行');
  a.run('S.hideK=true; S.hideW=true');
  assert(a.view().includes('class="ndot"'), '数字を隠しても印は出る');
  a.click('cmgo', { k: '2026-03-15' });
  v = a.sheet();
  assert(v.includes('data-new="n1"') && v.includes('<span class="newtag">新着</span>コメントn1'), '上の1行を押すと、そのコメントの読む窓が開く');
  assert.strictEqual(a.run('cmNew().length'), 1, '読んだ分だけ「見た」になる');
});
test('新着: 下の「今日」の印は、ほかの画面にいるときだけ', () => {
  const a = load({ guide: 1 });
  a.run(`var mark={on:false}; var nb={dataset:{v:'today'},classList:{toggle:(c,on)=>{if(c==='has-new')mark.on=on}},setAttribute(){},removeAttribute(){}};
    document.querySelectorAll=q=>q==='nav button'?[nb]:[]; note(0,{id:'n1',text:'t',re:'day',ai:true}); tab='history'; render()`);
  assert.strictEqual(a.run('mark.on'), true);
  a.run("tab='today'; render()");
  assert.strictEqual(a.run('mark.on'), false);
});
test('知らせの赤い丸: AIの記録は枠の角と、ほかの画面にいるときの「今日」に付き、見たら消える', () => {
  const a = load({ guide: 1 });
  a.run(`var mark={on:false}; var nb={dataset:{v:'today'},classList:{toggle:(c,on)=>{if(c==='has-new')mark.on=on}},setAttribute(){},removeAttribute(){}};
    document.querySelectorAll=q=>q==='nav button'?[nb]:[]; mutDay().ex.push({id:'ai1',n:'散歩',mets:null,min:null,kcal:80});save();tab='history';render()`);
  assert.strictEqual(a.run('mark.on'), true);
  a.run("var T=[];setTimeout=(f,ms)=>{T.push([f,ms]);return T.length};tab='today';render()"); const v = a.view();
  assert(v.includes('class="ngrp aiw"') && v.includes('<i class="pip"') && plain(v).includes('AIが1件書きました') && !v.includes('確かめた') && !a.run('mark.on'));
  assert(v.includes('data-act="editex" data-id="ai1"'), '品物を押すと、その記録を直す画面へ行ける');
  a.run('T.filter(x=>x[1]===2000).forEach(x=>x[0]())'); a.run("tab='history';render()"); assert(!a.run('mark.on'), '2秒見たら、押さなくても消える');
  a.run("tab='today';render()"); assert(a.view().includes('class="ngrp aiw"') && !a.view().includes('<i class="pip"'), '見たあとも、伝言板には残る');
  a.run('boardSheet()'); assert(a.$('#sheet').innerHTML.includes('data-act="boardgo"')); a.click('boardgo', { k: a.run('TODAY()') }); assert(/class="ngrp aiw" data-og="aiw" open/.test(a.view()));
});
test('新着: 今日の日記の行に「新着」が出て、読む窓を開いた時に「見た」になる。行が見えただけでは、消えない', () => {
  const a = load({ guide: 1 });
  timers(a);
  a.run("note(0,{id:'n1',text:'t',re:'day',ai:true}); note(1,{id:'n2',text:'t',re:'m0',ai:true})");
  assert(/class="pline dline[\s\S]*?newtag/.test(a.view()));
  assert.strictEqual(a.json('T.filter(t=>t[1]===2000).length'), 0, '待って消す物は無い');
  a.run('T.forEach(t=>t[0]())'); assert.strictEqual(a.run('cmNew().length'), 2, '読んでいないので、まだ新着');
  a.click('dread', { d: '2026-03-15', k: 'day', id: '' });
  assert.deepStrictEqual(a.json('cmNew().map(x=>x.id)'), ['n2']);
  let v = a.view();
  assert(!/class="pline dline[\s\S]*?newtag/.test(v) && plain(v).includes('コメントが1件あります昨日の日記'));
  a.click('cmgo', { k: '2026-03-14' });
  assert.strictEqual(a.run('cmNew().length'), 0);
  v = a.view();
  assert(!v.includes('class="newline') && !v.includes('newtag') && !v.includes('class="ndot"'));
  assert.deepStrictEqual(JSON.parse(a.store['karada.seen']).sort(), ['n1', 'n2']);
});
test('新着: 画面の外にあるコメントは「見た」にしない(見張りがあるとき)', () => {
  const a = load({ guide: 1 });
  timers(a);
  a.run(`var seenCb; IntersectionObserver=class{constructor(f){seenCb=f}observe(){}disconnect(){}};
    note(0,{id:'n1',text:'t',re:'day',ai:true}); render()`);
  assert.strictEqual(a.run('T.filter(t=>t[1]===2000).length'), 0);
  a.run("seenCb([{isIntersecting:false,target:{dataset:{new:'n1'}}}]); seenCb([{isIntersecting:true,target:{dataset:{new:'n1'}}}]); T.filter(t=>t[1]===2000).forEach(t=>t[0]())");
  assert.strictEqual(a.run('cmNew().length'), 0);
});
test('新着: 14日より前と先の日は数えない。消したコメントは数から外れる', () => {
  const a = load({ guide: 1 });
  a.run("['13','14','-1'].forEach(k=>note(+k,{id:'c'+k,text:'t',re:'day',ai:true}))");
  assert.deepStrictEqual(a.json('cmNew().map(x=>x.id)'), ['c13']);
  a.run("cur=day(13)");
  a.click('delnote', { id: 'c13' });
  assert.strictEqual(a.run('cmNew().length'), 0);
});
test('新着: 覚えが壊れていても開ける(前からの分は見たことにする)。覚えるのは新しいほうから500件', () => {
  for (const bad of ['{{{', '{"a":1}', 'null', '"x"']) {
    const a = load(cmState([['2026-03-15', 'old1']]), { 'karada.seen': bad });
    assert.strictEqual(a.run('cmNew().length'), 0, bad);
    clean(a.view(), bad);
  }
  const a = load();
  a.run("localStorage.setItem=()=>{throw new Error('full')}; cmSee(Array.from({length:600},(_,i)=>'i'+i))");
  assert.deepStrictEqual(a.json('[cmSet.size, cmSet.has("i99"), cmSet.has("i100"), cmSet.has("i599")]'), [500, false, true, true]);
});
test('新着: はじめてつないだ端末では、それまでのコメントに印を付けない', () => {
  const a = load();
  withCloud(a);
  a.run(`applyServer({rev:1,ai:true,settings:{},entries:[{id:'j1',day:'2026-03-15',kind:'note',data:{text:'t',re:'day',ai:true}}]}, true)`);
  assert.strictEqual(a.run('cmNew().length'), 0);
});

/* ===== 同期と、400日より前の記録 ===== */
/* 送る通信は止めて、送る列(C.queue)だけを見る */
const synced = a => { a.run("C={token:'t',known:{},queue:[],rev:1}; commStart('send',C); cloudPush(); C.queue=[]"); };
const pull = (a, entries) => a.run(`applyServer(${JSON.stringify({ rev: 2, ai: true, settings: {}, entries })}); cloudPush()`);
test('同期: サーバーが返さない400日より前の記録は、取りこんでも残り、送り直しも消す操作もしない', () => {
  const a = load({ guide: 1 });
  a.run("food(500,vec({kcal:300}),{id:'old'}); note(500,{id:'post-'+day(500)+'-m0',text:'むかしの日記',post:'m0'}); exr(395,100,{id:'edge'}); S.weights={[day(500)]:70}; S.hk={[day(500)]:{steps:100,kcal:null}}");
  synced(a);
  const before = a.json('localEntries()');
  pull(a, []);
  assert.deepStrictEqual(a.json('localEntries()'), before);
  assert.deepStrictEqual(a.json('C.queue'), []);
  assert.deepStrictEqual(Object.keys(a.json('C.known')).sort(), Object.keys(before).sort());
  pull(a, []);
  assert.deepStrictEqual(a.json('C.queue'), []);
  assert(JSON.parse(a.store['karada.v1']).days[a.run('day(500)')].notes[0].text === 'むかしの日記');
  // 残した古い記録を直す・消すと、今までどおり送る
  a.run("cur=day(500); S.days[cur].foods[0].g=50; delRecs(cur,[{key:'foods',id:'nothing'}]); cloudPush()");
  assert.deepStrictEqual(a.json('C.queue.map(q=>[q.op,q.id])'), [['put', 'old']]);
  a.run('C.queue=[]');
  a.click('delfood', { id: 'old' });
  assert.deepStrictEqual(a.json('C.queue.map(q=>[q.op,q.id])'), [['del', 'old']]);
});
test('同期: 400日の範囲の中で、サーバーから消えた記録は端末からも消える', () => {
  const a = load({ guide: 1 });
  a.run("food(0,vec({kcal:1}),{id:'t0'}); food(394,vec({kcal:1}),{id:'in'}); food(397,vec({kcal:1}),{id:'srv'}); food(500,vec({kcal:1}),{id:'old'}); S.weights={[day(10)]:66,[day(394)]:67}");
  synced(a);
  pull(a, [{ id: 'srv', day: a.run('day(397)'), kind: 'food', data: { n: '直した', g: 80, m: 1, v: [] } }]);
  assert.deepStrictEqual(Object.keys(a.json('localEntries()')).sort(), ['old', 'srv']);
  assert.deepStrictEqual(a.json('S.days[day(397)].foods.map(e=>[e.id,e.n])'), [['srv', '直した']], '手前の5日でも、二重にならずサーバーの内容になる');
  assert.deepStrictEqual(a.json('C.queue'), []);
});

/* ===== 日記の流れ ===== */
const flowView = a => { a.run("tab='history'; hview='flow'"); return a.view(); };
const post = (k, m, at, text) => `note(${k},{id:'post-'+day(${k})+'-${m}',text:'${text}',post:'${m}',at:'${at}'});`;
test('日記の流れ: 日は新しい順、日の中も新しい順。見出しに合計、AIのコメントは投稿の下。読むだけ', () => {
  const a = load({ guide: 1 });
  a.run("food(3,vec({kcal:500}),{m:0}); exr(3,120); S.weights={[day(3)]:66.5};" + post(3, 'm0', '07:30', 'ふるい朝') + post(3, 'm2', '19:10', 'ふるい夜') +
    post(0, 'm1', '12:00', 'あたらしい昼') + "note(3,{id:'c1',text:'朝へのひとこと',re:'m0',ai:true}); note(3,{id:'c2',text:'一日のまとめ',re:'day',ai:true}); note(1,{id:'memo',text:'ただのメモ'}); note(-1,{id:'post-x',text:'先の日',post:'m0'})");
  const v = flowView(a), at = s => { const i = v.indexOf(s); assert(i >= 0, s); return i; };
  const order = ['あたらしい昼', 'data-k="2026-03-12"', 'ふるい夜', 'ふるい朝', '朝へのひとこと', '一日のまとめ'].map(at);
  assert.deepStrictEqual(order, order.slice().sort((x, y) => x - y));
  assert(plain(v).includes('食べた500kcal・運動120kcal・体重66.5kg'));
  assert(!v.includes('ただのメモ') && !v.includes('先の日') && !v.includes('data-act="delnote"') && !v.includes('flowmore') && !v.includes('class="nrow'));
  assert(v.includes('data-act="hview" data-v="flow" aria-pressed="true"'));
  clean(v, '流れ');
  a.click('goto', { k: '2026-03-12' });
  assert.deepStrictEqual(a.json('[tab, cur]'), ['today', '2026-03-12']);
});
test('日記の流れ: 日記のある日を14日ずつ出し、「もっと前を見る」で足す。写真はあとから読む', () => {
  const a = load({ guide: 1 });
  a.run("for (let i = 0; i < 30; i++) note(i * 2, {id:'post-'+day(i*2)+'-m0', text:'投稿' + i + '番', post:'m0', ph: true})");
  const count = v => (v.match(/class="fday"/g) || []).length;
  let v = flowView(a);
  assert.strictEqual(count(v), 14);
  assert(v.includes('投稿13番') && !v.includes('投稿14番') && v.includes('data-act="flowmore"'));
  assert(v.includes('class="fth" data-ph="post-2026-03-15-m0" data-sz="t" data-lazy'));
  a.click('flowmore');
  assert.strictEqual(count(a.$('#view').innerHTML), 28);
  a.click('flowmore');
  v = a.$('#view').innerHTML;
  assert.strictEqual(count(v), 30);
  assert(!v.includes('flowmore'));
});
test('日記の流れ: 数字を隠す設定に合わせる。投稿が無ければ一言。まとめに戻せる', () => {
  const a = load({ guide: 1 });
  let v = flowView(a);
  assert(v.includes('ここに新しい順で並びます') && !v.includes('class="fday"'));
  a.run("food(0,vec({kcal:777})); exr(0,123); S.weights={[TODAY()]:66.5};" + post(0, 'm0', '08:00', 'ひとこと'));
  a.run('S.hideK=true');
  v = flowView(a);
  assert(!v.includes('777') && !v.includes('123') && plain(v).includes('体重66.5kg'));
  a.run('S.hideW=true');
  v = flowView(a);
  assert(!v.includes('66.5'));
  a.run('S.hideK=false');
  assert(plain(flowView(a)).includes('食べた777kcal・運動123kcal'));
  a.click('hview', { v: 'sum' });
  assert(a.$('#view').innerHTML.includes('class="last7"'));
});
test('日記の流れ: 新しいコメントの印が出て、見れば「見た」になる', () => {
  const a = load({ guide: 1 });
  timers(a);
  a.run("note(1,{id:'n1',text:'t',re:'day',ai:true})");
  const v = flowView(a);
  assert(v.includes('data-new="n1"') && v.includes('class="newtag"'));
  a.run('T.filter(t=>t[1]===2000).forEach(t=>t[0]())');
  assert.strictEqual(a.run('cmNew().length'), 0);
  a.run("note(1,{id:'n2',text:'t',re:'day',ai:true}); render(); tab='settings'; render()");
  assert.strictEqual(a.run('cmNew().length'), 0, '離れたら、すぐ「見た」');
});

/* ===== AIの名前 ===== */
test('AIの名前: 20字までの by は、日記・流れ・書き出しで「AI」の代わりに出る。同期と読み込みでも残る', () => {
  const a = load({ guide: 1 });
  a.run("putLocal('c1',{day:TODAY(),kind:'note',data:{text:'いち',re:'day',ai:true,by:' Claude '}})");
  assert.strictEqual(a.run('getDay(TODAY()).notes[0].by'), 'Claude');
  assert.strictEqual(a.run('localEntries().c1.data.by'), 'Claude');
  assert.strictEqual(a.run('cleanState(JSON.parse(JSON.stringify(S))).days[TODAY()].notes[0].by'), 'Claude');
  const tag = '<span class="rtag">Claude</span>';
  assert(readAll(a).includes(tag) && readAll(a).includes('aria-label="Claudeのコメントを削除"'));
  assert(flowView(a).includes(tag));
  assert(a.run('mdText(30)').includes('- Claudeのコメント(1日): いち'));
  assert(parseCsv(a.run('csvText(30)').slice(1)).some(r => r[1] === 'Claudeコメント'));
});
test('AIの名前: 無い・空・21字・文字でないときは「AI」。画面に入りこむ文字はそのまま文字になる', () => {
  for (const by of [undefined, '', '   ', 'あ'.repeat(21), 5, ['x'], {}]) {
    const a = load({ guide: 1 });
    a.run(`note(0,{id:'c',text:'t',re:'day',ai:true,by:${JSON.stringify(by)}})`);
    assert(readAll(a).includes('<span class="rtag">AI</span>'), String(by));
    assert(a.run('mdText(30)').includes('- AIのコメント(1日)'), String(by));
    assert.strictEqual(a.run('noteX(getDay(TODAY()).notes[0]).by'), undefined);
  }
  const a = load({ guide: 1 });
  a.run(`note(0,{id:'c',text:'t',re:'day',ai:true,by:'<img src=x>"'})`);
  assert(!(a.view() + readAll(a)).includes('<img src=x>') && readAll(a).includes('&lt;img src=x&gt;&quot;'));
  assert(!flowView(a).includes('<img src=x>'));
  assert(load().run("byOf({by:'😀'.repeat(20)})").length === 40);
});

/* ===== アプリの名前 ===== */
test('名前: 画面・ホーム画面・書き出し・AIに渡す文は EatMoveZ。保存の鍵は前のまま', () => {
  assert(HTML.includes('name="apple-mobile-web-app-title" content="EatMoveZ"'));
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  assert.deepStrictEqual([m.id, m.name, m.short_name], ['/karada/', load().run("t('app.title',{app:APPNAME,sub:t('app.sub')})"), 'EatMoveZ']);
  const a = load({ guide: 1 });
  assert(a.run('aiText()').includes('記録アプリ「EatMoveZ」'));
  assert(a.run('mdText(30)').startsWith('# EatMoveZ の記録'));
  a.run("var saved=[]; download=name=>saved.push(name); food(0,vec({kcal:100}))");
  a.run("exportRead('csv'); exportRead('md')"); a.click('export');
  assert.deepStrictEqual(a.json('saved'), ['EatMoveZ-20260315.csv', 'EatMoveZ-20260315.md', 'EatMoveZ-2026-03-15.json']);
  assert.deepStrictEqual(a.json('[KEY, CKEY, CMKEY]'), ['karada.v1', 'karada.cloud', 'karada.seen']);
});

/* ===== 自分のタイプ ===== */
const NOTYPE = { goal: '', pace: '', tags: [] };
test('自分のタイプ: 初めは何も選んでいない。AIに渡す文・書き出しにも出ない', () => {
  const a = load({ guide: 1 });
  assert.deepStrictEqual(a.json('S.type'), NOTYPE);
  assert(!a.run('aiText()').includes('自分のタイプ') && a.run('aiText()').includes('減量中で、'));
  assert(!a.run('mdText(30)').includes('自分のタイプ'));
  assert.strictEqual(a.run('settingsOut().typeText'), '');
  a.click('tab', { v: 'goals' });
  const v = a.view();
  assert(v.includes('選んでいません') && !/data-act="mytype"[^>]*aria-pressed="true"/.test(v));
});
test('自分のタイプ: 選ぶと保存され、開き直しても残る。もう一度押すと外れる', () => {
  const a = load({ guide: 1 });
  a.click('mytype', { k: 'goal', v: 'muscle' });
  a.click('mytype', { k: 'pace', v: 'easy' });
  a.click('mytype', { k: 'tags', v: 'sweets' });
  a.click('mytype', { k: 'tags', v: 'lowcarb' });
  const want = { goal: 'muscle', pace: 'easy', tags: ['lowcarb', 'sweets'] };
  const b = load(a.store['karada.v1']);
  assert.deepStrictEqual(b.json('S.type'), want);
  assert.deepStrictEqual(b.json('cleanState(JSON.parse(JSON.stringify(S))).type'), want);
  assert.deepStrictEqual(b.json('settingsOut().type'), want);
  const t = b.run('aiText()');
  for (const w of ['【自分のタイプ】', '目的: 筋肉をつけたい', '続け方: ゆるく続けたい', '糖質ひかえめ、甘いものを楽しむ']) assert(t.includes(w), w);
  assert(!t.includes('減量中'));
  assert(b.run('mdText(30)').includes('## 自分のタイプ'));
  b.click('mytype', { k: 'goal', v: 'muscle' });
  b.click('mytype', { k: 'pace', v: 'easy' });
  b.click('mytype', { k: 'tags', v: 'sweets' });
  b.click('mytype', { k: 'tags', v: 'lowcarb' });
  assert.deepStrictEqual(b.json('S.type'), NOTYPE);
  assert(!b.run('aiText()').includes('自分のタイプ'));
});
test('自分のタイプ: 知らない値と形の違う値は落とす', () => {
  const bad = { goal: '<img src=x>', pace: ['easy'], tags: ['veg', 'nope', 'veg', 3], extra: 1 };
  const a = load({ guide: 1, type: bad });
  assert.deepStrictEqual(a.json('S.type'), { goal: '', pace: '', tags: ['veg'] });
  for (const x of ['null', '5', "'lose'", "{tags:'veg'}"]) assert.deepStrictEqual(a.json(`cleanState({days:{},type:${x}}).type`), NOTYPE, x);
});
test('自分のタイプ: 目標・コース・計算は変わらない', () => {
  const a = load({ guide: 1 });
  a.run(mixed(14));
  const snap = () => a.json('[S.course,S.kcal,S.exGoal,S.my,targets(),sum3(),viewStats(),csvText(30)]');
  const before = snap();
  a.click('mytype', { k: 'goal', v: 'lose' });
  a.click('mytype', { k: 'pace', v: 'serious' });
  a.click('mytype', { k: 'tags', v: 'protein' });
  assert.deepStrictEqual(snap(), before);
});
test('自分のタイプ: 同期では、前の版の控えでもほかの端末の選び方を取りこむ', () => {
  const a = load({ guide: 1 });
  a.run("var old=settingsOut(); delete old.type; delete old.typeText; C={token:'t',sent:JSON.stringify(old)}");
  a.run("mergeSettings(Object.assign({},old,{type:{goal:'keep',pace:'',tags:[]}}))");
  assert.strictEqual(a.run('S.type.goal'), 'keep');
  a.run('mergeSettings(old)'); // タイプを知らない版が送った設定では、消さない
  assert.strictEqual(a.run('S.type.goal'), 'keep');
});

/* ===== 国ごとの食品表(データ/元/<地域>/) ===== */
const BUILD = require('../tools/build_foods.js'), LIB = require('../tools/foods_lib.js'), os = require('os');
test('ホームページ: 7枚は、元(データ/ページ と ui.csv)から作った物と同じ。リンクと絵の行き先があり、AIの道具を全部のせ、アプリからも開ける', () => {
  const site = require('../tools/build_site.js'), root = path.join(__dirname, '..'), out = site.generate(), files = Object.keys(out), a = load({ guide: 1 });
  assert.deepStrictEqual(files.map(f => f.normalize()), ['about.html', 'movies.html', 'ai.html', 'tips.html', 'health.html', 'terms.html', 'privacy.html']);
  for (const f of files) {
    assert.strictEqual(fs.readFileSync(path.join(root, f), 'utf8'), out[f], `${f} が元とずれている。node tools/build_site.js --write で作り直す`);
    assert(!/\{\{|undefined|NaN/.test(out[f]), f);
    for (const [, u] of out[f].matchAll(/ (?:href|src|poster)="([^"]+)"/g)) if (!/^https?:/.test(u)) assert(u === './' || fs.existsSync(path.join(root, u.split('#')[0])), `${f}: 行き先が無い ${u}`);
    for (const g of files) assert(out[f].includes(`href="${g}"`), `${f} から ${g} へ行けない`);
    assert(!/mailto:|sb_publishable|[0-9a-f]{48}/.test(out[f]), `${f}: 連絡先や鍵を入れない`);
  }
  for (const k of ['what', 'result', 'src', 'ai', 'care']) assert(out['terms.html'].includes(a.run(`t('terms.${k}')`)), 'アプリの注意書きと同じ文: ' + k);
  assert(Object.keys(site.serverTools()).length >= 6); for (const t of Object.values(site.serverTools())) assert(out['ai.html'].includes(`<td>${t}</td>`), 'AIの受け口の道具を足したら、ai.html の表にも足す: ' + t);
  // 公開先の住所の元は、index.html の canonical。ドメインを変えるときに、直し忘れをここで見つける
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), mcp = fs.readFileSync(path.join(root, 'server/mcp.ts'), 'utf8'), base = /<link rel="canonical" href="([^"]+)"/.exec(html)[1];
  assert(html.includes(`property="og:url" content="${base}"`) && html.includes(`property="og:image" content="${base}icon-512.png"`), 'index.html の og の住所が canonical とちがう');
  assert(mcp.includes(`const SITE = "${base}";`) && mcp.includes('websiteUrl: `${SITE}about.html`') && mcp.includes('FOODS_URL = SITE + "foods-ai.json"'), 'server/mcp.ts の公開サイトの住所(SITE)が canonical とちがう(直したら配置もする)');
  assert(mcp.includes(`serverInfo: { name: "${a.run('APPNAME')}", title: "${a.run('APPNAME')}"`), '受け口が名乗る名前が、アプリの名前とちがう');
  for (const w of ['app.sub', 'app.desc']) assert(out['about.html'].includes(a.run(`t('${w}')`)));
  // ロゴの下の字の決まり(仕様書 6-3):言葉は app.sub のまま。はじめの「・」で、名前の上と下に分ける。分ける所は1か所
  const sub = a.json('subLines()'); assert.deepStrictEqual([sub.length, sub.join('・')], [2, a.run("t('app.sub')")]);
  assert.deepStrictEqual(a.json("subLines('Diet App · Food & Exercise Log · Calorie Counter')"), ['Diet App', 'Food & Exercise Log · Calorie Counter']);
  assert(out['about.html'].includes(`<small class="up">${sub[0]}</small>`) && out['about.html'].includes(`<small>${sub[1]}</small>`) && out['about.html'].includes(`${sub.join('\u2002')}</figcaption>`) && a.run('nameMark()').includes(`<small class="up">${sub[0]}</small>`) && a.run('nameMark()').includes(`<small>${sub[1]}</small>`));
  a.run("tab='settings'"); for (const u of Object.values(a.json('SITE'))) assert(a.view().includes(`href="${u}"`) && files.includes(u), 'アプリの設定からのリンク: ' + u);
});
test('今日の一番上の体重: いまの体重・7日前との差・目標まで・折れ線。前の日には出さず、隠す設定では数字を出さない', () => {
  const a = load({ guide: 1, weights: {} }), day = n => a.run(`shift(TODAY(),${-n})`), top = () => plain(a.run('weightTop()'));
  assert(top().includes('折れ線が出ます') && top().includes('体重を入れる'));
  a.run(`S.weights={[TODAY()]:70.4}`); assert(top().includes('70.4kg') && top().includes('次の日も入れると、折れ線が始まります') && a.run('weightTop()').includes('<small class="wt-hint">') && !top().includes('体重を入れる'));
  a.run(`S.weights={};for(let i=0;i<=20;i++)S.weights[shift(TODAY(),-i)]=70;S.goalW=68`);
  assert(top().includes('7日前より±0.0kg') && top().includes('目標まであと2.0kg'), top());
  const h = a.run('weightTop()'), c = a.run('weightCard()'); assert.strictEqual((h.match(/<polyline/g) || []).length, 1); assert.strictEqual((h.match(/<circle/g) || []).length, (c.match(/<circle/g) || []).length + 1); // 点は同じ元。いまの所の丸だけ多い
  a.run("tab='today';cur=TODAY()"); assert(a.view().indexOf('class="wtop"') > a.view().indexOf('class="hero"') && a.view().indexOf('class="wtop"') < a.view().indexOf('class="card move-card"'));
  a.run('cur=shift(TODAY(),-1)'); assert(!a.view().includes('class="wtop"')); a.run('cur=TODAY();S.hideW=true');
  assert(!/70|68|2\.0|0\.0/.test(top()), top()); assert(day(1));
});
test('動画のページ: 一覧の元(動画.csv)の動画と絵が全部あり、site/ の動画はどれも一覧にある', () => {
  const root = path.join(__dirname, '..'), rows = fs.readFileSync(path.join(root, 'データ', 'ページ', '動画.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  for (const [f, k, , , p] of rows) { assert(['アニメ', 'ショート'].includes(k)); for (const x of [f + '.mp4', p + '.webp']) assert(fs.statSync(path.join(root, 'site', x)).size < 1.5e6, x); }
  assert.deepStrictEqual(fs.readdirSync(path.join(root, 'site')).filter(f => f.endsWith('.mp4')).sort(), rows.map(r => r[0] + '.mp4').sort());
});
test('さがす欄: ブラウザーが覚えている、ほかのサイトの検索の言葉を出さない', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  for (const f of ['index.html', 'kanri.html']) { const L = fs.readFileSync(path.join(root, f), 'utf8').match(/<input[^>]*type="search"[^>]*>?/g) || []; assert(L.length, f); L.forEach(x => assert(x.includes('autocomplete="off"'), f + x)); }
});
test('データの一覧(kanri.html): 元の表を全部ならべていて、写しを持たない', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  const page = fs.readFileSync(path.join(root, 'kanri.html'), 'utf8');
  const files = [...page.matchAll(/file:(SRC\+)?'([^']+)'/g)].map(m => (m[1] ? 'データ/元/' : '') + m[2]);
  for (const f of files) assert(fs.existsSync(path.join(root, f)), `kanri.html が読む表が無い: ${f}`);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const src = walk(path.join(root, 'データ/元')).map(f => path.relative(root, f).split(path.sep).join('/')).filter(f => !/\.DS_Store$/.test(f));
  assert.deepStrictEqual(src.filter(f => !files.includes(f.normalize('NFC')) && !files.includes(f)), [], '元の表を足したら、kanri.html の TABLES にも足す');
  assert(page.length < 48000, 'データを中に書きこんでいないこと(表は開くたびに読む)'); // 40000 → 48000: つながった表へ移る仕組みと、内訳のボタンを足した分(中身のデータは増えていない)
});
test('管理画面: みんなの日記の見回り。名前・文は逃がして出す。押す前に確かめ、サーバーの関数だけを呼ぶ。個人情報のページに、見える物と見えない物を書く', async () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(root, 'kanri.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1].replace(/\nif\(\/access_token=[\s\S]*$/, '').replace(/await import\(/g, 'await imp(');
  const els = {}, el = id => els[id] || (els[id] = { id, innerHTML: '', style: {}, dataset: {}, addEventListener() {} }), doc = { getElementById: el, addEventListener() {}, querySelectorAll: () => [], querySelector: el }, sent = []; let yes = false, asked = 0;
  const L = { ok: true, gate: { closed: false }, counts: { on: 2, out: 1, stopped: 0 }, stopped: [], renamed: [{ who: 'w2', name: '<i>に', bio: '' }], wait: [{ who: 'w1', id: 'post-1', name: '<b>あ', day: '2026-12-30', at: '12:00', text: '<img src=x>', names: ['カレー'], hidden: true, edited: false, reports: [{ why: 'ad', n: 1 }], reporters: [{ name: 'つ', counted: true }] }] };
  const k = new Function('document', 'localStorage', 'innerWidth', 'innerHeight', 'imp', 'confirm', 'alert', 'fetch', src + ';ses={a:"A",r:"R",t:Date.now()+1e6};for(const t of TABLES)DATA[t.id]={head:[],rows:[]};DATA.ui.rows=[{key:"sns.why.ad",ja:"せんでん"}];S.tab="sns";return {drawSns,snsDo}')(doc, { getItem: () => null, setItem() {}, removeItem() {} }, 375, 800, null, () => { asked++; return yes; }, () => {}, (u, o) => { sent.push([String(u).split('/rpc/')[1], JSON.parse(o.body), o.headers.authorization]); return Promise.resolve({ ok: true, json: () => Promise.resolve(L) }); });
  await k.drawSns(); const h = el('main').innerHTML; assert(!/<img|<i>|<b>あ/.test(h) && h.includes('&lt;img') && h.includes('せんでん 1件') && h.includes('隠れています'), h); assert.deepStrictEqual(sent[0], ['sn_admin_list', {}, 'Bearer A']);
  sent.length = 0; await k.snsDo('hide', 'w1', 'post-1'); assert(asked === 1 && !sent.length, 'いいえなら、送らない');
  yes = true; await k.snsDo('hide', 'w1', 'post-1'); await k.snsDo('stop', 'w1', 'post-1'); await k.snsDo('close'); const s = sent.filter(x => x[0] !== 'sn_admin_list' && x[0] !== 'sn_admin_faces').map(x => x.slice(0, 2));
  assert.deepStrictEqual(s, [['sn_admin_rule', { p_who: 'w1', p_id: 'post-1', p_verdict: 'hide' }], ['sn_admin_rule', { p_who: 'w1', p_id: null, p_verdict: 'stop' }], ['sn_admin_gate', { p_closed: true }]]);
  const sql = fs.readFileSync(path.join(root, 'server/draft_sns.sql'), 'utf8'); ['sn_admin_list', 'sn_admin_rule', 'sn_admin_gate', 'sn_admin_seen_name'].forEach(f => assert(sql.includes('function public.' + f)));
  const pv = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8'); assert(/みんなの日記に参加すると/.test(pv) && /出ないもの:量、カロリー、体重、写真、ID/.test(pv));
});
test('管理画面: 列ごとのしぼり込み・数の範囲・並べ替え・隠す列。端末に覚えるのは、列の名前と並べ替えだけ', () => {
  const fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '..', 'kanri.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1].replace(/\nif\(\/access_token=[\s\S]*$/, '').replace(/await import\(/g, 'await imp(');
  const els = {}, el = id => els[id] || (els[id] = { id, innerHTML: '', style: {}, dataset: {}, setAttribute() {}, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, bottom: 0 }) }), store = {};
  const doc = { getElementById: el, addEventListener() {}, querySelectorAll: () => [], querySelector: el };
  const k = new Function('document', 'localStorage', 'innerWidth', 'innerHeight', 'imp', src + `
    for(const t of TABLES)DATA[t.id]={head:[t.key],rows:[]};
    DATA['foods-jp']={head:['番号','名前','分類','kcal:カロリー'],rows:[['1','鮭','魚','120'],['2','さば','魚','240'],['3','豆腐','豆','60'],['4','謎','','']].map(([a,b,c,d])=>({'番号':a,'名前':b,'分類':c,'kcal:カロリー':d}))};
    return {go,setF,openPop,popDo,say,F,names:()=>pick().map(x=>x[0]['名前'])}`)(doc, { getItem: x => store[x] ?? null, setItem: (x, v) => { store[x] = v; } }, 1280, 800);
  const K = 'kcal:カロリー', at = el('x'); k.go('foods-jp');
  k.setF('分類', { v: new Set(['魚']) }); assert.deepStrictEqual(k.names(), ['鮭', 'さば']);
  k.setF(K, { min: '200' }); assert.deepStrictEqual(k.names(), ['さば']); k.setF(K, { min: '', max: '200' }); assert.deepStrictEqual(k.names(), ['鮭']);
  k.openPop('分類', at); assert(/data-v="豆"/.test(el('pl').innerHTML), 'その列でしぼっていても、ほかの値を選べる');
  k.popDo('off'); assert.deepStrictEqual(k.names(), ['鮭', '豆腐'], '空欄は、数の範囲に入れない');
  k.setF(K, { max: '' }); assert.deepStrictEqual(k.F['foods-jp'], {}); k.setF('分類', { k: 'empty' }); assert.deepStrictEqual(k.names(), ['謎']); k.setF('分類', { k: 'dup' }); assert.deepStrictEqual(k.names(), ['鮭', 'さば']); k.setF('分類', { k: '' });
  k.openPop(K, at); k.popDo('down'); const seq = () => [...el('main').innerHTML.matchAll(/<tr data-i="(\d)/g)].map(m => +m[1]); assert.deepStrictEqual(seq(), [1, 0, 2, 3], '空欄はいつも最後');
  k.openPop('分類', at); k.popDo('hide'); assert(!/data-h="分類"/.test(el('main').innerHTML)); k.openPop('', at); k.popDo('nut'); assert(!/data-h="番号"/.test(el('main').innerHTML) && /data-h="名前"/.test(el('main').innerHTML));
  assert.deepStrictEqual(JSON.parse(store['karada.kanri'])['foods-jp'], { hide: ['番号', '分類'], sort: K, dir: -1 });
  k.popDo('all'); assert(/data-h="番号"/.test(el('main').innerHTML));
});
test('管理画面: 会社・もとの食品でつながった行へ移れる。素材は1つずつに分けて数え、1食の量には単位が付く', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'kanri.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1].replace(/\nif\(\/access_token=[\s\S]*$/, '').replace(/await import\(/g, 'await imp(');
  const els = {}, el = id => els[id] || (els[id] = { id, innerHTML: '', style: {}, dataset: {}, setAttribute() {}, addEventListener() {} }), doc = { getElementById: el, addEventListener(e, f) { if (e === 'click') doc.click = f; }, querySelectorAll: () => [], querySelector: el };
  const k = new Function('document', 'localStorage', 'imp', src + `
    const row=(h,l)=>l.map(x=>Object.fromEntries(h.map((k,i)=>[k,x[i]||''])));for(const t of TABLES)DATA[t.id]={head:[t.key],rows:[]};
    const H=['番号','名前','素材','加工','会社','もとの食品','1食の量','重さ','状態'];
    DATA['foods-jp']={head:[...H],rows:row(H,[['1','さば缶','さば','缶詰','','','1缶=190'],['2','さば缶(A)','さば|梅','缶詰','a','1','1缶=150|小=80'],['3','さばの開き','さば','干物','','','1枚=60'],['4','菓子(A)','梅','','a','','1個=100','不明'],['5','古い品','さば','缶詰','a','1','','','廃止']])};
    DATA['makers-jp']={head:['記号','会社','種類','状態'],rows:row(['記号','会社','種類','状態'],[['a','A社'],['b','B社']])};
    for(const t of TABLES)if(t.after)t.after(DATA[t.id]);
    return {go,setF,tally,amount,DATA,S,names:()=>pick().map(x=>x[0]['名前'])}`)(doc, { getItem: () => null, setItem() {} });
  const F = k.DATA['foods-jp'].rows, M = k.DATA['makers-jp'].rows;
  assert.deepStrictEqual([F[1]['会社'], F[1]['もとの食品'], F[0]['会社の品数'], M[0]['アプリの品数'], M[1]['アプリの品数']], ['A社', 'さば缶', '1', '2', '0']);
  assert.deepStrictEqual(F.slice(0, 4).map(k.amount), ['1缶 190g', '1缶 150g、小 80g', '1枚 60g', '1個(重さは非公表)']);
  const press = (sel, dataset) => doc.click({ target: { closest: q => q.split(',').includes(sel) ? { dataset, closest: () => null } : null } });
  k.go('foods-jp'); k.setF('素材', { v: new Set(['さば']) }); assert.deepStrictEqual(k.names(), ['さば缶', 'さば缶(A)', 'さばの開き', '古い品']);
  assert.deepStrictEqual([...k.tally('加工')].map(([v, g]) => [v, g.length]), [['缶詰', 3], ['干物', 1]]); assert(/data-f="加工\|干物"/.test(el('facets').innerHTML));
  press('button', { f: '加工|干物' }); assert.deepStrictEqual(k.names(), ['さばの開き']); press('button', { f: '加工|干物' }); assert.strictEqual(k.names().length, 4);
  k.go('makers-jp'); press('td[data-j]', { j: '0|アプリの品数' }); assert.deepStrictEqual([k.S.tab, k.names()], ['foods-jp', ['さば缶(A)', '菓子(A)', '古い品']]);
  press('td[data-j]', { j: '0|会社の品数' }); assert.deepStrictEqual(k.names(), ['さば缶(A)', '古い品']);
});
test('食品の表の 素材・加工・味つけ: さば・いわしを、缶詰・干物・袋入り・味で引き出せる。まちがえやすい名前には付かない', () => {
  const R = LIB.readTable(LIB.regionFiles('jp').foods).rows.filter(r => !r['状態']), has = (r, m) => r['素材'].split('|').includes(m), of = n => R.find(r => r['名前'] === n);
  const n = (m, f, t) => R.filter(r => has(r, m) && r['加工'] === f && (!t || r['味つけ'] === t)).length;
  assert(n('さば', '缶詰', '水煮') >= 10 && n('さば', '缶詰', 'みそ煮') >= 10 && n('さば', 'レトルト・袋入り') >= 5 && n('さば', '干物') >= 1); assert(n('いわし', '缶詰') >= 25 && n('いわし', '干物') >= 3);
  for (const [a, m] of [['ドライカレー', 'いか'], ['黄色いすいか', 'いか'], ['ごまさば', 'ごま'], ['片栗粉', '栗'], ['あんこう', '小豆・あんこ'], ['グレープフルーツ', 'ぶどう'], ['杏仁豆腐', '大豆'], ['コーヒー牛乳', '牛肉']]) if (of(a)) assert(!has(of(a), m), a + ' に ' + m);
  const kinds = new Set(R.map(r => r['素材']).join('|').split('|')); for (const m of LIB.MATERIALS) assert(kinds.has(m), '使っていない素材: ' + m);
});
test('メーカーの表: 会社・履歴・見つけた品がつながっていて、管理画面のクラウドの行き先もアプリと同じ', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
  const [mk, log, seen] = ['makers', 'maker_log', 'maker_seen'].map(f => LIB.readTable(path.join(root, 'データ/元/jp', f + '.csv')).rows);
  const keys = new Set(mk.map(m => m['記号'])); assert.strictEqual(keys.size, mk.length, '記号が重なっている');
  assert.strictEqual(new Set(mk.map(m => m['会社'] + m['はじめのページ'])).size, mk.length, '会社が重なっている');
  const ST = ['読める', '載っていない・見つからない', 'まだ調べていない', '読めていない', '自動の読みこみを断る', 'カロリーだけ'];
  for (const m of mk) { assert(ST.includes(m['状態']), m['会社'] + ' ' + m['状態']); if (m['状態'] === '読める') assert(fs.existsSync(path.join(root, 'tools', m['読む道具'] + '.py')) && +m['見る間隔(日)'] > 0, m['会社'] + ' の読む道具か間隔が無い'); }
  for (const r of [...log, ...seen]) assert(keys.has(r['記号']), '一覧に無い記号: ' + r['記号']);
  assert(log.every(r => /^20\d\d-\d\d-\d\d$/.test(r['日']))); assert(seen.every(r => r['商品名'] && /^https?:/.test(r['ページ'])));
  assert.strictEqual(new Set(seen.map(r => [r['記号'], r['ページ'], r['商品名']].join('\t'))).size, seen.length, '見つけた品が重なっている');
  const same = {}; seen.forEach(r => { const k = r['記号'] + ' ' + r['商品名']; same[k] = (same[k] || 0) + 1; });
  assert.deepStrictEqual(Object.entries(same).filter(([k, n]) => n > 8 || /ブランドサイトへ$|種類別名称$| 商品情報$/.test(k)), [], '商品名でなく、ページの見出し(分類など)を読んでいる');
  const at = f => (read(f).match(/const SB='[^']+',SBK='[^']+'/) || [f])[0]; assert.strictEqual(at('kanri.html'), at('index.html'));
});
test('地域の表: 日本とアメリカは同じ列の形で、番号の頭はフォルダ名', () => {
  assert.deepStrictEqual(LIB.regions(), ['jp', 'us']);
  const jp = LIB.readTable(LIB.regionFiles('jp').foods), us = LIB.readTable(LIB.regionFiles('us').foods);
  assert.deepStrictEqual(us.head, jp.head);
  assert(us.rows.every(r => /^us-\d{4}$/.test(r['番号'])));
});
test('アメリカの表: 点検を通る。FDC の番号は1品に1つで、重ならない', () => {
  const r = BUILD.generateRegion('us');
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.foods.length, 1238);
  const fdc = r.rows.map(x => x['成分表番号']);
  assert(fdc.every(x => /^\d+$/.test(x)) && new Set(fdc).size === fdc.length);
  assert(r.rows.every(x => x['出どころ'].startsWith('USDA FNDDS')));
});
test('アメリカの表: 定義が違う値と、元に無い値は空欄(0にしない)', () => {
  const r = BUILD.generateRegion('us');
  for (const k of ['nia', 'sug', 'bio', 'iod', 'cr', 'mo']) assert.strictEqual(r.coverage[k], 0, k);
  for (const k of ['kcal', 'p', 'f', 'c', 'fib', 'salt', 'a', 'd', 'vk']) assert.strictEqual(r.coverage[k], 1238, k);
});
test('アメリカの表: 作る JS の塊は、アプリと同じ形で読める', () => {
  const r = BUILD.generateRegion('us'), ctx = vm.createContext({});
  vm.runInContext('var _=null;' + Object.values(r.blocks).join('\n').replace(/^const /gm, 'var '), ctx);
  assert.strictEqual(ctx.FOODS.length, 1238);
  assert(ctx.FOODS.every(f => f.length === 39));
  assert.strictEqual(Object.keys(ctx.UNIT).length, 1238);
  assert.strictEqual(ctx.YOMI.length, 1238);
});
test('地域の表の点検: 名前や番号の重なり、マイナス、カロリーの空欄を見つける。熱量のずれは知らせるだけ', () => {
  const src = LIB.readTable(LIB.regionFiles('us').foods), col = k => src.head.find(h => h.split(':')[0] === k);
  const row = (o = {}) => Object.assign({}, src.rows[0], o);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karada-')), file = path.join(dir, 'foods.csv');
  const check = rows => { LIB.writeCsv(file, [src.head, ...rows.map(r => src.head.map(h => r[h]))]); return BUILD.generateRegion('us', file); };
  try {
    const bad = check([row(), row({ [col('p')]: '-1', [col('kcal')]: '' }), row({ '番号': 'jp-0001', '名前': 'BANANA' })]).errors.join('\n');
    for (const word of ['番号が 2行目と重なっています', '名前が 2行目と重なっています', 'がマイナスです', 'カロリーがありません', '番号の形が us-0001 ではありません']) assert(bad.includes(word), word);
    const odd = check([row({ [col('kcal')]: '900' })]);
    assert.deepStrictEqual(odd.errors, []);
    assert.strictEqual(odd.sanity.energy.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/* ===== 継ぎ足しと雑談 ===== */
const typeAdd = (a, more, full) => { a.click('post', { k: 'm0' }); const n = a.json("postOf(TODAY(),'m0')"); a.$('#ptx').value = full !== undefined ? full : n ? n.text : ''; a.click('padd'); a.$('#padd').value = more; a.click('psave'); };
const m0 = a => a.json("postOf(TODAY(),'m0')");
test('継ぎ足し: 足しても前の行と時刻が残り、1件のまま。1回だけの投稿は前の形', () => {
  const a = load({ guide: 1 });
  a.click('post', { k: 'm0' }); a.$('#ptx').value = '朝は納豆'; a.click('psave');
  assert(!('ats' in m0(a)));
  a.run("postOf(TODAY(),'m0').at='08:10'");
  typeAdd(a, 'みそ汁も\n熱かった');
  let n = m0(a);
  assert.strictEqual(n.text, '朝は納豆\nみそ汁も\n熱かった');
  assert.deepStrictEqual(n.ats, ['08:10', '12:00', '']);
  assert.strictEqual(n.at, '08:10');
  assert.strictEqual(a.run("S.days[TODAY()].notes.length"), 1);
  assert.deepStrictEqual(a.json("piecesOf(postOf(TODAY(),'m0'))"), [{ at: '08:10', t: '朝は納豆' }, { at: '12:00', t: 'みそ汁も\n熱かった' }]);
  const v = readAll(a);
  assert(v.includes('<p class="dtx">朝は納豆</p><p class="dtx"><b class="num dat">12:00</b> みそ汁も\n熱かった</p>'));
  // 全体を直す: 行の数が同じなら時刻はそのまま
  a.click('post', { k: 'm0' }); a.$('#ptx').value = '朝は納豆ごはん\nみそ汁も\n熱かった'; a.$('#padd').value = ''; a.click('psave');
  assert.deepStrictEqual(m0(a).ats, ['08:10', '12:00', '']);
  // 足した行を消すと、時刻も外れる
  a.click('post', { k: 'm0' }); a.$('#ptx').value = '朝は納豆ごはん'; a.$('#padd').value = ''; a.click('psave');
  assert(!('ats' in m0(a)));
});
test('継ぎ足し: 1件に5回まで、400字まで。こえる分は落ち着いたお知らせで、書いた分は変わらない', () => {
  const a = load();
  a.click('post', { k: 'm0' }); a.$('#ptx').value = '1'; a.click('psave');
  for (const x of ['2', '3', '4', '5']) typeAdd(a, x);
  assert.strictEqual(m0(a).text, '1\n2\n3\n4\n5');
  a.click('post', { k: 'm0' });
  assert(!a.sheet().includes('data-act="padd"') && a.sheet().includes('5回ぶん書きました') && /<textarea id="ptx"[^>]*>1\n2\n3\n4\n5<\/textarea>/.test(a.sheet()));
  const b = load();
  b.click('post', { k: 'm0' }); b.$('#ptx').value = 'あ'.repeat(390); b.click('psave');
  typeAdd(b, 'い'.repeat(20));
  assert.strictEqual(m0(b).text, 'あ'.repeat(390));
  assert(b.$('#pnote').textContent.includes('400字まで') && b.alerts.length === 0);
  assert(b.run('lenGuide(10)').includes('140字くらい') && b.run('lenGuide(141)').includes('このままでも保存できます'));
});
test('継ぎ足し: 読み込みと同期の形。おかしい ats は落とし、行が合わなければ1つの文として出す(前の版で直した形)', () => {
  const a = load();
  const clean = o => a.json(`cleanState({days:{'2026-03-15':{notes:[${JSON.stringify(o)}]}}}).days['2026-03-15'].notes[0]`);
  const base = { id: 'x', text: '一\n二', post: 'm0', at: '08:00' };
  assert.deepStrictEqual(clean(Object.assign({ ats: ['08:00', '09:00'] }, base)).ats, ['08:00', '09:00']);
  for (const ats of ['x', [1, 2], ['08:00', '<b>'], ['08:00', '']]) assert(!('ats' in clean(Object.assign({ ats }, base))), JSON.stringify(ats));
  assert(!('ats' in clean(base)));
  assert.deepStrictEqual(a.json("piecesOf({text:'まとめた',at:'08:00',ats:['08:00','09:00']})"), [{ at: '08:00', t: 'まとめた' }]);
  a.run("note(0,{id:'post-'+day(0)+'-m0',text:'一\\n二',post:'m0',at:'08:00',ats:['08:00','09:00']}); note(0,{id:'chat-'+day(0)+'-0',text:'雑',chat:true,at:'10:00'})");
  const sent = a.json('localEntries()');
  assert.deepStrictEqual(sent['post-2026-03-15-m0'].data, { text: '一\n二', post: 'm0', ats: ['08:00', '09:00'], at: '08:00' });
  assert.deepStrictEqual(sent['chat-2026-03-15-0'].data, { text: '雑', chat: true, at: '10:00' });
  const b = load();
  Object.entries(sent).forEach(([id, e]) => b.run(`putLocal(${JSON.stringify(id)},${JSON.stringify(e)})`));
  assert.deepStrictEqual(b.json('localEntries()'), sent);
});
test('雑談: 1日2回まで。直せて消せる。先の日には書けない', () => {
  const a = load({ guide: 1 });
  const write = t => { a.click('chat'); a.$('#ctx').value = t; a.click('csave'); };
  assert(a.view().includes('data-act="chat"'));
  write('ねむい'); write('雨でした'); write('3回目');
  assert.deepStrictEqual(a.json("chatsOf(TODAY()).map(n=>[n.id,n.text,n.at])"), [['chat-2026-03-15-0', 'ねむい', '12:00'], ['chat-2026-03-15-1', '雨でした', '12:00']]);
  let v = a.view();
  assert(v.includes('今日の日記') && v.includes('雨でした') && v.includes('雑談は1日2回まで') && !v.includes('雑談を書く') && !v.includes('AIからのコメント'));
  a.click('chat', { id: 'chat-2026-03-15-0' }); a.$('#ctx').value = 'やっぱり元気'; a.click('csave');
  assert.strictEqual(a.run('chatsOf(TODAY())[0].text'), 'やっぱり元気');
  a.click('chat', { id: 'chat-2026-03-15-0' }); a.click('cdel');
  write('もう一度');
  assert.deepStrictEqual(a.json('chatsOf(TODAY()).map(n=>n.id).sort()'), ['chat-2026-03-15-0', 'chat-2026-03-15-1']);
  a.run('cur=shift(TODAY(),1)'); a.click('chat'); a.$('#ctx').value = '明日'; a.click('csave');
  assert.strictEqual(a.run('chatsOf(shift(TODAY(),1)).length'), 0);
});
test('雑談と継ぎ足し: 日記の流れ・書き出し・AIに渡す文に出る', () => {
  const a = load();
  a.run("note(0,{id:'chat-'+day(0)+'-0',text:'雨の散歩',chat:true,at:'10:00'}); note(1,{id:'post-'+day(1)+'-m0',text:'一行目\\n足した行',post:'m0',at:'08:00',ats:['08:00','09:30']})");
  const v = flowView(a);
  assert(v.includes('雑談') && v.includes('雨の散歩') && v.includes('<b class="num dat">09:30</b> 足した行'));
  const md = a.run('mdText(30)');
  assert(md.includes('- 雑談 10:00: 雨の散歩') && md.includes('- 朝食 08:00: 一行目 足した行'));
  assert(a.run('csvText(30)').includes('"雑談"'));
  assert(a.run('aiText()').includes('日記(雑談): 雨の散歩'));
});

/* ===== 1日のカードを画像にする ===== */
const cardSeed = "food(0,vec({kcal:321,p:10}),{m:0,n:'納豆ごはん'}); exr(0,234,{n:'ジョギング',min:30}); S.weights={[TODAY()]:66.6}; note(0,{id:'post-'+day(0)+'-m0',text:'朝\\n足した',post:'m0',at:'08:00',ats:['08:00','09:00'],ph:true}); note(0,{id:'chat-'+day(0)+'-0',text:'雑の話',chat:true,at:'10:00'}); note(0,{id:'c1',text:'AIの言葉',re:'m0',ai:true,at:'08:30'})";
const measure = '(t,s)=>Array.from(t).length*s';
const drawn = (a, opt) => a.json(`cardLayout(cardData(TODAY(),Object.assign(cardDefault(),${opt || '{}'})),${measure},0).ops.filter(o=>o.op==='text').map(o=>o.t)`).join('|');
test('画像: はじめは体重と写真を入れない。AIのコメントは入れない', () => {
  const a = load(); a.run(cardSeed);
  assert.deepStrictEqual(a.json('cardDefault()'), { weight: false, nums: true, photo: false, words: true });
  const d = a.json('cardData(TODAY(),cardDefault())');
  assert.strictEqual(d.weight, null); assert.deepStrictEqual(d.photos, []);
  assert.deepStrictEqual(d.words.map(w => [w.at, w.name, w.t]), [['08:00', '朝食', '朝'], ['09:00', '朝食', '足した'], ['10:00', '雑談', '雑の話']]);
  const t = drawn(a);
  for (const w of ['EatMoveZ', '2026年3月15日(日)', '納豆ごはん', '321kcal', 'ジョギング', '30分・234kcal', '雑の話', '明るい帯は目安(']) assert(t.includes(w), w);
  assert(!t.includes('66.6') && !t.includes('体重') && !t.includes('AIの言葉'));
});
test('画像: 切り替えに合わせて、入れる中身が変わる', () => {
  const a = load(); a.run(cardSeed);
  assert(drawn(a, '{weight:true}').includes('体重 66.6kg'));
  const t = drawn(a, '{nums:false,words:false}');
  assert(t.includes('納豆ごはん') && t.includes('ジョギング') && !/kcal|30分|321|234|雑の話/.test(t), t);
  assert.deepStrictEqual(a.json('cardData(TODAY(),{photo:true}).photos'), ['post-2026-03-15-m0']);
  const h = load({ hideK: true, guide: 1, days: {} }); h.run(cardSeed);
  assert.strictEqual(h.run('cardDefault().nums'), false);
  assert(!/kcal/.test(drawn(h)));
});
test('画像: 長い文は折り返して「…」。写真の枠は読めた数だけで、画面の外に出ない', () => {
  const a = load(); a.run(cardSeed);
  const l = a.json(`cardWrap(${measure},'あ'.repeat(200),36,360,3)`);
  assert(l.length === 3 && l[2].endsWith('…') && l.every(x => x.length <= 10));
  a.run("food(0,vec({kcal:1}),{m:0,n:'長い名前'.repeat(10)}); for(let i=0;i<20;i++)food(0,vec({kcal:1}),{m:1})");
  const L = a.json(`cardLayout(cardData(TODAY(),cardDefault()),${measure},3)`);
  assert.strictEqual(L.ops.filter(o => o.op === 'img').length, 3);
  assert(L.ops.every(o => o.x >= 0 && o.x + (o.w || 0) <= 1080 && o.y >= 0 && o.y + (o.h || 0) <= L.h));
  assert(L.ops.some(o => o.t === 'ほか12品'));
});
test('画像: ボタンは記録のある日だけ(今日の画面と日記の流れ)。canvas が無くても崩れない', () => {
  const e = load({ guide: 1 });
  assert(!e.view().includes('data-act="card"'));
  const a = load({ guide: 1 }); a.run(cardSeed);
  assert(a.view().includes('data-act="card" data-k="2026-03-15"'));
  assert(flowView(a).includes('data-act="card" data-k="2026-03-15"'));
  a.click('card', { k: '2026-03-15' });
  assert(a.sheet().includes('写真を入れる') && a.sheet().includes('data-k="weight" aria-pressed="false"') && a.sheet().includes('data-k="photo" aria-pressed="false"'));
  assert(a.$('#cmsg').textContent.includes('この端末では画像を作れません') && a.$('#cact').innerHTML === '' && a.alerts.length === 0);
  a.click('cshare'); a.click('close');
  assert.strictEqual(a.run('cs'), null);
});
test('画像: 共有が使えない端末では「画像を保存」になる', () => {
  const a = load(); a.run(cardSeed);
  a.run("cs={url:'blob:y',file:{name:'EatMoveZ-20260315.png'}}; cardActions()");
  const h = a.$('#cact').innerHTML;
  assert(h.includes('画像を保存') && h.includes('download="EatMoveZ-20260315.png"') && !h.includes('cshare'));
  a.run("var File=class{constructor(p,n){this.name=n}}; navigator.share=()=>Promise.resolve(); navigator.canShare=()=>true; cs.file=new File([],'a.png'); cardActions()");
  assert(a.$('#cact').innerHTML.includes('data-act="cshare"'));
});

/* ===== 実行 ===== */
/* ===== AIのコメントへの反応 ===== */
const CM = `rec(0).notes=[{id:'c1',text:'よいですね',re:'m0',ai:true,at:'09:00',by:'Claude'},{id:'c2',text:'一日おつかれさまでした',re:'day',ai:true,at:'22:00'}];
  rec(31).notes=[{id:'old',text:'前の月',re:'day',ai:true,gb:1}]; food(0,vec({kcal:100}),{m:0});`;
test('反応: グーとブーはどちらか1つ、もう一度押すと外れる。気持ちは別。ブーでも消えない', () => {
  const a = load({ guide: 1 });
  a.run('REACTON=true'); // 今は画面に出していない。人どうしの場所で使うまで、動きだけ見張る
  a.run(CM);
  const get = () => a.json("(({gb,em,re,ai,at,by,text})=>({gb,em,re,ai,at,by,text}))(getDay(TODAY()).notes[0])");
  const base = { re: 'm0', ai: true, at: '09:00', by: 'Claude', text: 'よいですね' };
  const k = a.run('TODAY()');
  a.click('react', { k, id: 'c1', f: 'gb', v: '1' });
  a.click('react', { k, id: 'c1', f: 'em', v: 'insight' });
  assert.deepStrictEqual(get(), { gb: 1, em: 'insight', ...base });
  a.click('react', { k, id: 'c1', f: 'gb', v: '-1' });
  assert.deepStrictEqual(get(), { gb: -1, em: 'insight', ...base });
  const h = readAll(a);
  assert(h.includes('よいですね') && h.includes('なるほど') && /data-v="-1" aria-pressed="true"/.test(h) && /data-v="1" aria-pressed="false"/.test(h));
  assert.deepStrictEqual(a.json('localEntries().c1.data'), { text: 'よいですね', re: 'm0', ai: true, by: 'Claude', gb: -1, em: 'insight', at: '09:00' });
  a.run('var L=localEntries(); S.days={}; Object.keys(L).forEach(id=>putLocal(id,L[id]))');
  assert.strictEqual(a.run("getDay(TODAY()).notes.find(n=>n.id==='c1').gb"), -1);
  assert.deepStrictEqual(a.json('cleanState(JSON.parse(JSON.stringify(S))).days'), a.json('S.days'));
  a.click('react', { k, id: 'c1', f: 'gb', v: '-1' });
  a.click('react', { k, id: 'c1', f: 'em', v: 'insight' });
  assert.deepStrictEqual(a.json("localEntries().c1.data"), { text: 'よいですね', re: 'm0', ai: true, by: 'Claude', at: '09:00' });
});
test('反応: おかしい値は付けない。AIの伝言には付けられる', () => {
  const a = load();
  const x = a.json("cleanState({days:{'2026-03-15':{notes:[{id:'a',text:'t',re:'day',ai:true,gb:2,em:'<b>'},{id:'b',text:'t',gb:1,em:'love'}]}}}).days['2026-03-15'].notes");
  assert.deepStrictEqual(x, [{ id: 'a', text: 't', re: 'day', ai: true }, { id: 'b', text: 't' }]);
  a.run(CM + "rec(0).notes.push({id:'memo',text:'m'}); setReact(TODAY(),'memo','gb','1'); setReact(TODAY(),'c1','em','zzz')");
  assert.deepStrictEqual(a.json('getDay(TODAY()).notes.map(n=>n.gb||n.em||0)'), [0, 0, 1]);
});
test('反応: 説明は「わかった」まで出る。日記の流れでも付けられる。設定に30日ぶんの数がAIごとに出る', () => {
  const a = load({ guide: 1 });
  a.run('REACTON=true'); // 今は画面に出していない。人どうしの場所で使うまで、動きだけ見張る
  a.run(CM);
  assert(readAll(a).includes('反応を付けられます'));
  a.click('rhint');
  assert(!readAll(a).includes('反応を付けられます') && load(a.store['karada.v1']).run('S.reactHint') === true);
  a.run("tab='history'; hview='flow'");
  const k = a.run('TODAY()');
  assert(a.view().includes(`data-act="react" data-k="${k}" data-id="c1"`));
  a.click('react', { k, id: 'c1', f: 'gb', v: '1' });
  a.click('react', { k, id: 'c2', f: 'gb', v: '-1' });
  a.run("tab='settings'");
  const t = plain(a.view());
  assert(t.includes('Claudeグー1・ブー0') && t.includes('AIグー0・ブー1'), t.slice(t.indexOf('コメントへの反応'), t.indexOf('コメントへの反応') + 80));
});
test('反応: AIの伝言とコメントには、グー・ブー・気持ちを出さない。返事は書ける', () => {
  const a = load({ guide: 1 }); a.run(CM + "rec(0).notes.push({id:'b1',text:'今晩は',ai:true,by:'Claude'});render()"); a.click('board');
  for (const h of [a.view(), a.sheet()]) assert(!h.includes('data-act="react"') && !h.includes('data-act="feel"')); assert(a.sheet().includes('data-act="boardre"'));
  a.run("tab='settings'"); assert(!a.view().includes('コメントへの反応'));
});
test('各地の料理の一覧: 番号は食品の表にある物だけ。おでんの種・銘菓・サプリが、入れる言葉で見つかる', () => {
  const L = require('../tools/foods_lib.js'), p = path.join(__dirname, '..', 'データ', '元', 'jp'), ids = new Set(L.readTable(L.FILES.foods).rows.filter(r => r['状態'] !== '廃止').map(r => r['番号']));
  const rows = L.readTable(path.join(p, 'local_dishes.csv')).rows; assert(rows.length > 1300);
  assert.deepStrictEqual(rows.filter(r => r['食品の番号'] && !ids.has(r['食品の番号'])).map(r => r['料理']), []);
  const a = load({ guide: 1 });
  for (const [q, n] of [['かもめの卵', 'かもめの玉子ミニ(さいとう製菓)'], ['かもめの玉子ミニ', 'かもめの玉子ミニ(さいとう製菓)'], ['おでんの大根', 'おでんの大根'], ['もち巾着', 'おでんの餅巾着'], ['ビタミンC', '持続型ビタミンC(DHC)'], ['もみじ饅頭', 'もみじまんじゅう(こしあん)'], ['じゃじゃ麺', '盛岡じゃじゃ麺'], ['白い恋人', '白い恋人 ホワイト(石屋製菓)'], ['いわしつみれ', 'つみれ'], ['芋煮', '芋煮(しょうゆ・牛肉)']]) assert(a.json(`rankFoods(${JSON.stringify(q)},matchCtx(0)).map(x=>x.f[0])`).slice(0, 5).includes(n), q);
  // サプリは、栄養素で並べ替えても100gでなく飲む量で見せる。「とるとよい物」ではすすめない
  a.run("foodSheet(0);fs.sort=IX.d;fs.q='ビタミンD';"); assert.strictEqual(Math.round(a.run("(f=>pu(f,IX.d+FV))(FOODS.find(f=>f[0]==='ビタミンD(DHC)'))")), 25);
  assert.deepStrictEqual(a.json('SUPPL.filter(id=>EXFOOD.has(id))'), []); assert(a.run('SUPPL.length') >= 7);
});
test('反応: 気持ちの鍵は server/mcp.ts と同じ', () => {
  const ts = fs.readFileSync(path.join(__dirname, '..', 'server', 'mcp.ts'), 'utf8');
  const server = Object.keys(vm.runInNewContext('(' + ts.match(/const FEELS[^=]*= (\{.*\});/)[1] + ')'));
  assert.deepStrictEqual(server, load().json('FEELS.map(f=>f[0])'));
});

/* ===== 追加の画面の並びと、セット ===== */
const listed = a => [...a.$('#flist').innerHTML.matchAll(/data-act="pick" data-id="[^"]+"><span>([^<]*)</g)].map(m => m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
const heads = a => [...a.$('#flist').innerHTML.matchAll(/<h4 class="xh">([^<]*)</g)].map(m => m[1]);
const chipNames = a => [...a.$('#fbody').innerHTML.matchAll(/data-act="refpick" data-i="\d+"><span>([^<]*)</g)].map(m => m[1]);

test('候補: 記録が無いと、食事ごとの候補が先に出て、そのあとは表の順', () => {
  const a = load(); a.run('LIMITS.rowsFirst=1e9'); // 並び順を見るため、全部を一度に出す
  for (const m of [0, 1, 2, 3]) {
    a.run(`foodSheet(${m})`);
    const start = a.json(`startNames(${m})`), names = listed(a);
    assert.deepStrictEqual(names.slice(0, start.length), start, `食事 ${m}`);
    assert.deepStrictEqual(names.slice(start.length), a.json(`FOODS.map(f=>f[0]).filter(n=>!startNames(${m}).includes(n))`));
    assert.strictEqual(heads(a).length, 2);
  }
  assert(a.json('startNames(0)').includes('食パン') && !a.json('startNames(0)').includes('生鮭(白鮭)'));
  a.run("fs.q='鮭'; foodRows()");
  assert.deepStrictEqual(heads(a), [], 'さがすときは見出しを出さない');
});
test('候補の表: 無い番号・知らない食事・重なりを見つける', () => {
  const B = require('../tools/build_foods.js'), f = path.join(require('os').tmpdir(), `starters-${process.pid}.csv`);
  fs.writeFileSync(f, '食事,番号\n朝食,jp-0001\n朝食,jp-0001\n昼食,jp-9999\n夜食,jp-0001\n夕食,jp-0001\n');
  const errors = [];
  B.readStarters([{ '番号': 'jp-0001', '名前': 'A', '状態': '' }], errors, f);
  fs.unlinkSync(f);
  const all = errors.join('\n');
  assert(/同じ食品が2回/.test(all) && /番号の食品がありません/.test(all) && /食事は/.test(all) && /間食の候補は1〜12個/.test(all), all);
});
test('くせ: この食事で1回でも記録したものがボタンに出る。多い順で、量はいちばん最近。ほかの食事の分は分けて足す', () => {
  const a = load(); a.run('LIMITS.rowsFirst=1e9');
  a.run(`food(3,vec({kcal:4}),{n:'コーヒー',g:150,m:0}); food(2,vec({kcal:4}),{n:'コーヒー',g:200,m:0});
    food(1,vec({kcal:100}),{n:'食パン',g:60,m:0}); food(61,vec({kcal:1}),{n:'古い物',m:0}); food(1,vec({kcal:500}),{n:'外食',m:0,rough:true});
    food(1,vec({kcal:200}),{n:'うどん(ゆで)',g:200,m:1}); food(2,vec({kcal:200}),{n:'うどん(ゆで)',g:200,m:1});`);
  assert.deepStrictEqual(a.json('habitFoods(0).map(e=>[e.n,e.g])'), [['コーヒー', 200], ['食パン', 60]]);
  a.run('foodSheet(0)');
  assert.deepStrictEqual(chipNames(a), ['コーヒー(ブラック)', '食パン', 'うどん(ゆで)']);
  assert(a.$('#fbody').innerHTML.includes('朝食でよく食べるもの') && a.$('#fbody').innerHTML.includes('ほかの食事でよく食べるもの'));
  const names = listed(a);
  assert(names.indexOf('コーヒー(ブラック)') >= a.json('startNames(0)').length, 'ボタンに出した物は、候補でくり返さない');
  assert.strictEqual(names.length, new Set(names).size);
  a.click('refood', { i: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>[f.n,f.g,f.m])'), [['コーヒー', 200, 0]]);
  a.run('foodSheet(0); foodDetail(FOODS.findIndex(f=>f[0]===\'食パン\'))');
  assert(a.$('#fbody').innerHTML.includes('id="g" class="num sm" inputmode="none" value=""') && /data-g="60">前と同じ\(1枚\)</.test(a.$('#fbody').innerHTML), '量は空から。前の量は、押せる札で出る');
});
test('くせ: ボタンに入りきらない分は、一覧のいちばん上に出る', () => {
  const a = load();
  a.run("FOODS.slice(0,10).forEach((f,i)=>food(1,f.slice(2),{n:f[0],m:2}))");
  a.run('foodSheet(2)');
  assert.strictEqual(chipNames(a).length, 8);
  assert.strictEqual(heads(a)[0], 'ほかにも夕食で食べたもの');
  assert.deepStrictEqual(listed(a).slice(0, 2).sort(), a.json('habitFoods(2).slice(8).map(e=>e.n)').sort());
});
test('セットを作る: 記録なしで作り、直し、使い、消せる', () => {
  const a = load();
  const id = n => a.run(`rowKey(allFoods().find(f=>f[0]===${JSON.stringify(n)}))`);
  a.run("S.myFoods=[['じぶんの粉',...vec({kcal:400,p:80}),25]]; giveIds(S); foodSheet(0)");
  a.click('newset'); a.click('setsave');
  assert.strictEqual(a.run('S.sets.length'), 0, '名前が無いと保存しない');
  a.input({ id: 'sn', value: '朝のドリンク' });
  a.click('setsave');
  assert.strictEqual(a.run('S.sets.length'), 0, '空のセットは保存しない');
  for (const n of ['じぶんの粉', '豆乳', 'コーヒー(ブラック)']) { a.click('setadd'); a.click('setpick', { id: id(n) }); }
  a.input({ dataset: { si: '1' }, value: '１５０' });
  a.click('setsave');
  assert.deepStrictEqual(a.json('S.sets.map(t=>[t.n,t.items.map(e=>[e.n,e.g,e.v.length])])'), [['朝のドリンク', [['じぶんの粉', 25, 37], ['豆乳', 150, 37], ['コーヒー(ブラック)', a.run("UNIT[FID[FOODS.findIndex(f=>f[0]==='コーヒー(ブラック)')]][1]"), 37]]]]);
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0, '作るだけでは記録しない');
  a.click('editset', setId(a, 'sets', '朝のドリンク'));
  a.input({ id: 'sn', value: '朝セット' });
  a.click('setrm', { j: '2' });
  a.input({ dataset: { si: '0' }, value: '30' });
  a.click('setsave');
  assert.deepStrictEqual(a.json('S.sets.map(t=>[t.n,t.items.map(e=>e.g)])'), [['朝セット', [30, 150]]]);
  assert.deepStrictEqual(a.json('cleanState(JSON.parse(JSON.stringify(S))).sets'), a.json('S.sets'));
  clean(a.$('#fbody').innerHTML, '食品の追加');
  a.click('useset', setId(a, 'sets', '朝セット'));
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>[f.n,f.g,f.m])'), [['じぶんの粉', 30, 0], ['豆乳', 150, 0]]);
  a.run('foodSheet(0)'); a.click('editset', setId(a, 'sets', '朝セット')); a.click('setdel');
  assert.strictEqual(a.run('S.sets.length'), 0);
});
test('運動のセット: 作って、まとめて記録し、直して消せる。時間からの分は今の体重で計算する', () => {
  const a = load();
  a.run('exSheet()');
  a.click('newexs');
  a.input({ id: 'sn', value: '筋トレの日' });
  a.click('exsadd'); a.click('exspick', { k: 'ex', j: '0' });
  a.click('exsadd'); a.click('exspick', { k: 'direct', j: '-1' });
  a.click('exssave');
  assert.strictEqual(a.run('S.exSets.length'), 0, '名前と消費の無い行があると保存しない');
  a.input({ dataset: { xi: '0', f: 'min' }, value: '20' });
  a.input({ dataset: { xi: '1', f: 'n' }, value: '腹筋' });
  a.input({ dataset: { xi: '1', f: 'kcal' }, value: '45' });
  a.click('exssave');
  assert.deepStrictEqual(a.json('S.exSets[0].items.map(e=>[e.n,e.min,e.kcal])'), [[a.run('EX[0][0]'), 20, a.run('exKcal(EX[0][1],20)')], ['腹筋', null, 45]]);
  a.run('S.weight=90');
  a.click('useexs', setId(a, 'exSets', '筋トレの日'));
  assert.deepStrictEqual(a.json('getDay(TODAY()).ex.map(e=>e.kcal)'), [a.run('exKcal(EX[0][1],20)'), 45]);
  assert.strictEqual(a.run('new Set(getDay(TODAY()).ex.map(e=>e.id)).size'), 2);
  assert.deepStrictEqual(a.json('cleanState(JSON.parse(JSON.stringify(S))).exSets'), a.json('S.exSets'));
  a.run('S.hideK=true; exSheet()');
  assert(!/\d\s*kcal/.test(textOf(a.$('#xbody').innerHTML.split('数字をそのまま入れる')[0]).replace(/30分で/g, '')), '隠すときは数字を出さない');
  a.click('editexs', setId(a, 'exSets', '筋トレの日')); a.click('exsrm', { j: '1' }); a.click('exssave');
  assert.strictEqual(a.run('S.exSets[0].items.length'), 1);
  a.click('delexs', setId(a, 'exSets', '筋トレの日'));
  assert.strictEqual(a.run('S.exSets.length'), 0);
});
test('運動のセットを作る窓: 時間と kcal の欄は、数にならない字を持たない(描き直しても、欄に出ない)', () => {
  const a = load({ guide: 1, weight: 60 }); a.run("exSheet();exsOpen();exsTake('ex',0);exsTake('direct',0)");
  const type = (i, f, v) => a.handlers.input.forEach(h => h({ target: { id: '', value: v, dataset: { xi: String(i), f }, closest: () => null, classList: { remove() {}, contains: () => false }, removeAttribute() {}, getAttribute: () => null } }));
  for (const bad of ['Infinity', 'NaN', 'abc', '-Infinity']) { type(0, 'min', bad); assert.strictEqual(a.run('xs.set.items[0].min'), '', bad); type(1, 'kcal', bad); assert.strictEqual(a.run('xs.set.items[1].kcal'), '', bad); }
  a.run('exsForm()'); assert(!/Infinity|NaN/.test(a.$('#xbody').innerHTML));
  for (const ok of ['45', '１２０', '1.', '1,200']) { type(0, 'min', ok); assert.strictEqual(a.run('xs.set.items[0].min'), ok, '数になる字は、打ったまま持つ'); }
  type(1, 'n', 'Infinity'); assert.strictEqual(a.run('xs.set.items[1].n'), 'Infinity', '名前は、どんな字でもよい');
});

test('セット: 形のおかしい運動のセットは整える。12個・12件まで', () => {
  const a = load();
  const got = a.json(`cleanState({days:{},exSets:[{n:'あ'.repeat(30),items:Array(20).fill({n:'<b>',mets:'x',min:-1,kcal:1e9,zz:1})},null,{n:'b'}]}).exSets`);
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].n.length, 30, '名前は40字まで(30字は、そのまま)');
  assert.strictEqual(got[0].items.length, 12);
  assert.deepStrictEqual(got[0].items[0], { n: '<b>', mets: null, min: null, kcal: 0 });
  a.run("for(let i=0;i<13;i++)putSet('exSets',null,{n:'s'+i,items:[]},()=>{})");
  assert.deepStrictEqual(a.json('[S.exSets.length,S.exSets[0].n]'), [12, 's1']);
});
/* 2台と、設定を丸ごと入れかえる偽のクラウド。send=取りこんでから送る / recv=受ける */
const pair = () => {
  const cloud = { s: null }, dev = () => { const a = load(); a.run("S.pid='';C={token:'t',known:{},queue:[],rev:1}"); return a; };
  const send = a => { a.run(`mergeSettings(${JSON.stringify(cloud.s || {})})`); cloud.s = a.json('settingsOut()'); a.run('C.sent=JSON.stringify(settingsOut())'); };
  const recv = a => a.run(`recvSettings(${JSON.stringify(cloud.s)},null)`);
  return { cloud, a: dev(), b: dev(), send, recv };
};
const setsOf = (a, k) => a.json(`S.${k}.map(x=>[x.n,x.items.map(e=>e.n).join()])`);
const one = (k, n, item) => `putSet('${k}',null,{n:'${n}',items:[{n:'${item}',${k === 'sets' ? 'g:1,v:vec({kcal:1})' : 'mets:null,min:1,kcal:5'}}]},()=>{})`;
const fix = (k, from, n, item) => `{const x=S.${k}.find(x=>x.n==='${from}');putSet('${k}',{id:x.id,orig:x.n},{n:'${n}',items:${item ? `[{...x.items[0],n:'${item}'}]` : 'x.items'}},()=>{})}`;
test('セットの番号: 2台で別々に直しても、だまって消えない・増えない(送る順は2通り)', () => {
  for (const k of ['sets', 'exSets']) for (const flip of [false, true]) {
    const go = (first, onA, onB) => {
      const p = pair(); if (first) { p.a.run(first); p.send(p.a); p.recv(p.b); }
      p.a.run(onA); p.b.run(onB); const [x, y] = flip ? [p.b, p.a] : [p.a, p.b];
      p.send(x); p.send(y); p.recv(x);
      assert.deepStrictEqual(p.a.json(`S.${k}`), p.b.json(`S.${k}`), '2台が同じになる');
      p.send(p.a); p.recv(p.b); assert.deepStrictEqual(p.a.json(`S.${k}`), p.b.json(`S.${k}`), '直し合いが続かない');
      assert.strictEqual(new Set(p.a.json(`S.${k}.map(x=>x.id)`)).size, p.a.run(`S.${k}.length`), '番号が重ならない');
      return setsOf(p.a, k).sort();
    };
    const A = one(k, '朝', '卵');
    assert.deepStrictEqual(go(null, one(k, '朝', '卵'), one(k, '朝', '納豆')).map(x => x[0]).sort(), ['朝', '朝 2'], '同じ名前の別のセットは、両方残る');
    assert.deepStrictEqual(go(A, fix(k, '朝', '朝A'), fix(k, '朝', '朝', '納豆')), [['朝A', '納豆']], '名前の直しと、中身の直しが、両方残る');
    assert.strictEqual(go(A, fix(k, '朝', '朝A'), fix(k, '朝', '朝B')).length, 1, '両方が名前を変えても、増えない');
    assert.deepStrictEqual(go(A, fix(k, '朝', '夜'), one(k, '夜', '魚')).map(x => x[0]).sort(), ['夜', '夜 2'], '変えた名前が、別の端末の新しいセットと同じ');
    assert.deepStrictEqual(go(A, fix(k, '朝', '夜'), one(k, '夜', '魚')), flip ? [['夜 2', '卵'], ['夜', '魚']] : [['夜 2', '魚'], ['夜', '卵']], '先にクラウドにある側の名前は、変えない');
    assert.deepStrictEqual(go(A, `S.${k}=[]`, 'S.kcal=1900'), [], '消した物は、戻らない');
  }
});
test('セットの番号: 番号の無いセットは、どの端末でも同じ番号になる。番号を落とす古い版が混ざっても戻る', () => {
  const old = { course: 'std', sets: [{ n: '朝', items: [] }, { n: '夜', items: [] }], exSets: [{ n: '朝', items: [] }] };
  const a = load(old), b = load(old), ids = a.json('S.sets.map(x=>x.id)');
  assert(ids.every(x => /^st-\d{12}$/.test(x)) && new Set(ids).size === 2);
  assert.deepStrictEqual(b.json('S.sets'), a.json('S.sets'));
  const p = pair(); p.a.run(one('sets', '朝', '卵')); p.send(p.a); p.recv(p.b); const id = p.a.run('S.sets[0].id');
  delete p.cloud.s.sets[0].id; p.cloud.s.sets[0].items[0].g = 9; // 古い版が量を直し、番号を落として送った
  p.recv(p.b); assert.deepStrictEqual(p.b.json('[S.sets[0].id,S.sets[0].items[0].g]'), [id, 9]);
  assert(p.b.run('JSON.stringify(settingsOut())!==C.sent'), '番号を付けた形を、送り直す');
  p.a.run(fix('sets', '朝', '朝A')); p.send(p.a); p.recv(p.b);
  assert.deepStrictEqual(p.b.json('S.sets.map(x=>[x.id,x.n,x.items[0].g])'), [[id, '朝A', 9]]);
  assert(!p.b.run('JSON.stringify(settingsOut())!==C.sent'), '番号がそろえば、送り直さない');
  // 名前の長いものどうしでも、上限の長さの中で「 2」が付く
  const q = pair(), long = 'あ'.repeat(40); q.a.run(one('sets', long, '卵')); q.b.run(one('sets', long, '魚')); q.send(q.a); q.send(q.b);
  assert.deepStrictEqual(q.b.json('S.sets.map(x=>x.n)'), [long, 'あ'.repeat(38) + ' 2']);
});
test('セットの番号: はじめてつなぐとき、同じ名前で中身がちがえば両方残し、同じ中身なら1つにする', () => {
  const st = (n, g) => ({ n, items: [{ n: '卵', g, v: Array(37).fill(null) }] });
  const a = load({ sets: [st('朝', 1), st('昼', 2)], myFoods: [], exSets: [] });
  a.run("C={token:'t',known:{},queue:[]}");
  a.run(`applyServer({rev:1,ai:false,settings:{course:'std',myFoods:[],sets:${JSON.stringify([st('朝', 1), st('昼', 9)])}},entries:[]},true)`);
  assert.deepStrictEqual(a.json('S.sets.map(x=>[x.n,x.items[0].g])'), [['朝', 1], ['昼', 9], ['昼 2', 2]]);
  assert.strictEqual(a.run('new Set(S.sets.map(x=>x.id)).size'), 3); assert.strictEqual(a.run('C.sdirty'), true);
});
test('セットの番号: 窓を開いている間に同期が届いても、取りちがえない', () => {
  const start = () => { const a = load(); a.run(one('sets', '朝', '卵') + ';' + one('sets', '昼', '魚')); a.run('ask=askReal'); return a; };
  const edit = (a, n) => { a.run('foodSheet(0)'); a.click('editset', setId(a, 'sets', n)); };
  { // ほかの端末が名前を変えた:中身の直しだけが入り、2つに増えない
    const a = start(); edit(a, '朝'); a.run("S.sets=S.sets.map(x=>x.n==='朝'?{...x,n:'朝A'}:x)");
    a.input({ dataset: { si: '0' }, value: '70' }); a.click('setsave');
    assert.deepStrictEqual(a.json('S.sets.map(x=>[x.n,x.items[0].g])'), [['朝A', 70], ['昼', 1]]);
  }
  { // ほかの端末が名前を変え、別の「朝」を作った:新しい「朝」は、そのまま
    const a = start(); edit(a, '朝'); a.run("S.sets=S.sets.map(x=>x.n==='朝'?{...x,n:'朝A'}:x);" + one('sets', '朝', '納豆')); a.click('setsave');
    assert.deepStrictEqual(setsOf(a, 'sets'), [['朝A', '卵'], ['昼', '魚'], ['朝', '納豆']]);
  }
  { // 「置きかえますか?」の間に、一覧が新しい物に入れかわった:答えたとおりに置きかわる
    const a = start(); a.run(one('sets', '昼', '肉')); a.run('S.sets=JSON.parse(JSON.stringify(S.sets))'); a.click('dlgok');
    assert.deepStrictEqual(setsOf(a, 'sets'), [['朝', '卵'], ['昼', '肉']]);
  }
  { // その間に、たずねた相手が消えて別の「昼」ができた:だまって上書きせず、もう一度たずねる
    const a = start(); a.run(one('sets', '昼', '肉')); a.run("S.sets=S.sets.filter(x=>x.n!=='昼')"); a.run("S.sets.push({id:'st-000000000009',n:'昼',items:[{n:'豆',g:1,v:[]}]})"); a.click('dlgok');
    assert.deepStrictEqual(setsOf(a, 'sets'), [['朝', '卵'], ['昼', '豆']]); a.click('dlgok');
    assert.deepStrictEqual(setsOf(a, 'sets'), [['朝', '卵'], ['昼', '肉']]);
  }
  { // もう無いセットを押した:何も書かず、一覧を新しくする
    const a = start(), gone = setId(a, 'sets', '朝'); a.run('foodSheet(0)'); a.run("S.sets=S.sets.filter(x=>x.n!=='朝')");
    for (const act of ['useset', 'editset', 'delset']) { a.click(act, gone); assert(!a.$('#fbody').innerHTML.includes(gone.id)); }
    assert.deepStrictEqual([setsOf(a, 'sets'), a.run('getDay(TODAY()).foods.length')], [[['昼', '魚']], 0]);
  }
  { // 同じ名前が2つあっても、消えるのは押した1つだけ
    const a = load({ sets: [{ n: '朝', items: [] }, { n: '朝', items: [] }] }); a.run('foodSheet(0)');
    a.click('delset', { id: a.run('S.sets[1].id') }); a.click('dlgok'); assert.strictEqual(a.run('S.sets.length'), 1);
  }
});
/* 自分の食品。画面の窓を通して、作る・直す・消す */
const myRow = (n, kcal, w) => `[${JSON.stringify(n)},...vec({kcal:${kcal}}),${w || null}]`;
const myForm = (a, n, { name, kcal, per } = {}) => { // n=直す食品の名前(null は新しく作る)
  a.run(`foodSheet(0);newFoodForm(${n == null ? 'null' : `S.myFoods.findIndex(f=>f[0]===${JSON.stringify(n)})`})`);
  a.$('#nf-n').value = name ?? n; const ed = a.json('fs.edit'); for (let i = 0; i < 37; i++) a.$('#nf-' + i).value = ed ? ed.shown[i] : '';
  a.$('#nf-per').value = String(per ?? (ed ? ed.per : 100)); if (kcal != null) a.$('#nf-0').value = String(kcal);
};
const mySave = (a, n, o) => { myForm(a, n, o); a.click('savefood'); };
const myDel = (a, n) => { myForm(a, n); a.click('delmy'); };
const mine = a => a.json("S.myFoods.map(f=>[f[0],f[1],f[SVI]??null]).sort((x,y)=>x[0]<y[0]?-1:1)");
test('自分の食品の番号: 2台で別々に直しても、だまって消えない・増えない(送る順は2通り)', () => {
  for (const flip of [false, true]) {
    const go = (first, onA, onB) => {
      const p = pair(); if (first) { first(p.a); p.send(p.a); p.recv(p.b); }
      onA(p.a); onB(p.b); const [x, y] = flip ? [p.b, p.a] : [p.a, p.b];
      p.send(x); p.send(y); p.recv(x); assert.deepStrictEqual(p.a.json('S.myFoods'), p.b.json('S.myFoods'), '2台が同じになる');
      p.send(p.a); p.recv(p.b); assert.deepStrictEqual(p.a.json('S.myFoods'), p.b.json('S.myFoods'), '直し合いが続かない');
      assert(!p.b.run('JSON.stringify(settingsOut())!==C.sent'), 'そろえば、送り直さない');
      assert.strictEqual(p.a.run('new Set(S.myFoods.map(MYID.id)).size'), p.a.run('S.myFoods.length')); return mine(p.a);
    };
    const A = a => mySave(a, null, { name: '粉', kcal: 30, per: 30 });
    assert.deepStrictEqual(go(null, A, a => mySave(a, null, { name: '粉', kcal: 200 })).map(x => x[0]), ['粉', '粉 2'], '同じ名前の別の食品は、両方残る');
    assert.deepStrictEqual(go(A, a => mySave(a, '粉', { name: '粉A' }), a => mySave(a, '粉', { kcal: 60 })), [['粉A', 200, 30]], '名前の直しと、数値の直しが、両方残る。1食の重さも残る');
    assert.strictEqual(go(A, a => mySave(a, '粉', { name: '粉A' }), a => mySave(a, '粉', { name: '粉B' })).length, 1, '両方が名前を変えても、増えない');
    assert.deepStrictEqual(go(A, a => mySave(a, '粉', { name: '豆' }), a => mySave(a, null, { name: '豆', kcal: 5 })).map(x => x[0]), ['豆', '豆 2']);
    assert.deepStrictEqual(go(A, a => myDel(a, '粉'), a => a.run('S.kcal=1900')), [], '消した食品は、戻らない');
  }
});
test('自分の食品の番号: クラウドへ送る行の形は前と同じ。番号を落とす前の版が混ざっても、番号と重さが戻る', () => {
  const p = pair(); mySave(p.a, null, { name: '粉', kcal: 30, per: 30 }); mySave(p.a, null, { name: '豆', kcal: 9 }); p.send(p.a); p.recv(p.b);
  assert.deepStrictEqual(p.cloud.s.myFoods.map(r => [r.length, r[0], r[38]]), [[39, '粉', 30], [38, '豆', undefined]]);
  assert.deepStrictEqual(p.cloud.s.myIds, p.a.json('S.myFoods.map(f=>[f[0],MYID.id(f)])')); assert.deepStrictEqual(p.b.json('S.myFoods'), p.a.json('S.myFoods'));
  const ids = p.a.json('S.myFoods.map(MYID.id)'); delete p.cloud.s.myIds; p.cloud.s.myFoods[0][1] = 7; p.cloud.s.myFoods.push(['米', ...Array(37).fill(1)]); // 前の版が送った形
  p.recv(p.b); assert.deepStrictEqual(p.b.json('S.myFoods.map(MYID.id)').slice(0, 2), ids); assert.deepStrictEqual(mine(p.b), [['米', 1, null], ['粉', 7, 30], ['豆', 9, null]]);
  assert(p.b.run('JSON.stringify(settingsOut())!==C.sent'), '番号を付けた形を、送り直す');
  p.send(p.a); p.recv(p.b); assert.deepStrictEqual(p.a.json('S.myFoods'), p.b.json('S.myFoods')); assert(!p.b.run('JSON.stringify(settingsOut())!==C.sent'));
  // こわれた番号・よけいな番号は使わない
  assert.deepStrictEqual(p.a.json("cleanState({days:{},myFoods:[['あ',1],['い',2]],myIds:[['あ',['xm-000000000001']],['い','xm-1'],5,['う','xm-000000000002']]}).myFoods.map(f=>f.length)"), [38, 38]);
  // 2台が別々に、番号の無い前の保存を開いても、同じ番号
  const old = { myFoods: [['粉', ...Array(37).fill(1), 30], ['粉', ...Array(37).fill(2)]] }, x = load(old), y = load(old);
  assert.strictEqual(x.run('MYID.id(S.myFoods[0])'), y.run('MYID.id(S.myFoods[0])')); assert.strictEqual(x.run('new Set(S.myFoods.map(MYID.id)).size'), 2);
});
test('自分の食品の番号: はじめてつなぐとき、同じ名前で数値がちがえば両方残し、同じ数値なら1つにする', () => {
  const r = (n, k) => [n, k, ...Array(36).fill(null)], a = load({ myFoods: [r('粉', 1), r('豆', 2)], sets: [], exSets: [] });
  a.run("C={token:'t',known:{},queue:[]}"); a.run(`applyServer({rev:1,ai:false,settings:{course:'std',sets:[],myFoods:${JSON.stringify([r('粉', 1), r('豆', 9)])}},entries:[]},true)`);
  assert.deepStrictEqual(mine(a).map(x => x.slice(0, 2)), [['粉', 1], ['豆', 9], ['豆 2', 2]]);
});
test('自分の食品と記録のつながり: 名前を変えても、消しても、切れない。ほかの記録は書きかえない', () => {
  const start = () => { const a = load({ guide: 1 }); a.run(`S.myFoods=[${myRow('粉', 100, 30)}];giveIds(S);food(1,vec({kcal:100}),{id:'r1',n:'粉',g:33,m:0});food(2,vec({kcal:5}),{id:'r2',n:'卵',g:50,m:0});food(1,vec({kcal:9}),{id:'r3',n:'粉',rough:true,m:0});S.sets=[{n:'朝',items:[{n:'粉',g:20,v:vec({kcal:100})}]}];giveIds(S)`); return a; };
  const fids = a => a.json("Object.values(S.days).flatMap(d=>d.foods).map(e=>[e.id,e.n,e.fid||null]).sort()"), key = a => a.run('MYID.id(S.myFoods[0])');
  { // 名前を変える
    const a = start(), id = key(a); a.put({ confirm: () => false }); mySave(a, '粉', { name: '白い粉' }); // 「前の記録もいっしょに直す?」は「このまま」
    assert.strictEqual(key(a), id, '番号は変わらない'); assert.deepStrictEqual(fids(a), [['r1', '粉', id], ['r2', '卵', null], ['r3', '粉', null]]);
    assert.deepStrictEqual([a.run('S.sets[0].items[0].fid'), a.run('lastGrams(rowKey(allFoods().at(-1)),0)')], [id, 33], '前の量を出せる');
    a.run('foodSheet(0)'); const chip = a.json('fs.freq.map(e=>[e.n,e.fid])'); assert.deepStrictEqual(chip.filter(x => x[1] === id), [['白い粉', id]], 'よく食べる物に、新しい名前で1つだけ出る');
    a.click('refood', { i: String(chip.findIndex(x => x[1] === id)) }); assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(e=>[e.n,e.fid])'), [['白い粉', id]]);
  }
  { // 消して、同じ名前で作り直す:別の食品。ボタンには新しいほうだけ
    const a = start(), id = key(a); myDel(a, '粉'); assert.strictEqual(fids(a)[0][2], id);
    a.run('foodSheet(0)'); assert(a.json('fs.freq.map(e=>e.fid)').includes(id), '消しただけなら、前の記録からまた入れられる');
    mySave(a, null, { name: '粉', kcal: 500 }); assert.notStrictEqual(key(a), id);
    a.run('foodSheet(0)'); assert(!a.json('fs.freq.map(e=>e.fid||null)').includes(id)); assert.strictEqual(a.run("rowOf({n:'粉',fid:'" + id + "'})"), undefined, '番号のある記録は、名前で探し直さない');
  }
  { // ほかの端末が名前を変えた:この端末にだけある記録にも、番号が付く
    const a = start(), id = key(a); a.run("C={token:'t',known:{},queue:[],rev:1};C.sent=JSON.stringify(settingsOut())");
    const s = a.json('settingsOut()'); s.myFoods[0][0] = '白い粉'; s.myIds[0][0] = '白い粉'; a.run(`mergeSettings(${JSON.stringify(s)})`);
    assert.deepStrictEqual([a.run('S.myFoods[0][0]'), fids(a)[0]], ['白い粉', ['r1', '粉', id]]);
  }
  { // 表の食品と同じ名前の自分の食品
    const a = start(); a.run(`S.myFoods=[${myRow('卵', 1)}];giveIds(S)`); const id = key(a); assert.strictEqual(a.run("fidOf({n:'卵'})"), id); mySave(a, '卵', { name: '卵A' }); assert.strictEqual(a.run("fidOf({n:'卵'})").slice(0, 3), 'jp-'); assert.strictEqual(fids(a)[1][2], id);
  }
});
test('食品の一覧: 開いている間に同期で並びが変わっても、押した食品が開く。無くなっていたら、何も書かずに一覧を新しくする', () => {
  const start = () => { const a = load({ guide: 1 }); a.run(`S.myFoods=[${myRow('粉', 1)},${myRow('豆', 2)},${myRow('米', 3)}];giveIds(S);foodSheet(0);fs.cat=CAT.mine;foodList()`); return a; };
  const id = (a, n) => a.run(`rowKey(allFoods().find(f=>f[0]==='${n}'))`);
  const a = start(), bean = id(a, '豆'); assert(a.$('#flist').innerHTML.includes(`data-act="pick" data-id="${bean}"`) && a.$('#flist').innerHTML.includes(`data-act="editmy" data-id="${bean}"`));
  a.run("S.myFoods=S.myFoods.filter(f=>f[0]!=='粉')");
  a.click('pick', { id: bean }); assert.strictEqual(a.run('fs.food[0]'), '豆'); a.click('editmy', { id: bean }); assert.strictEqual(a.run('fs.edit.n'), '豆');
  a.run('setOpen(null)'); a.click('setadd'); a.click('setpick', { id: bean }); assert.strictEqual(a.run('fs.set.items[0].n'), '豆');
  for (const act of ['pick', 'editmy', 'setpick', 'sugg']) {
    const b = start(), gone = id(b, '豆'); if (act === 'setpick') { b.run('setOpen(null)'); b.click('setadd'); }
    const was = b.json('S'); b.run("S.myFoods=S.myFoods.filter(f=>f[0]!=='豆')"); b.click(act, { id: gone });
    assert.strictEqual(b.run('fs.food||fs.edit||null'), null, act); assert(!b.$('#flist').innerHTML.includes(gone) || act === 'setpick', act); assert.deepStrictEqual(b.json('S.days'), was.days, act);
  }
  { // 直している間に、ほかの端末が名前を変えた:数値の直しだけが入る。消えていたら、新しい食品として足す
    const b = start(), k = id(b, '豆'); myForm(b, '豆', { kcal: 77 }); b.run("S.myFoods=S.myFoods.map(f=>f[0]==='豆'?MYID.named(f,'豆A'):f).reverse()"); b.click('savefood');
    assert.deepStrictEqual(mine(b).map(x => x.slice(0, 2)), [['米', 3], ['粉', 1], ['豆A', 77]].sort((x, y) => x[0] < y[0] ? -1 : 1)); assert.strictEqual(id(b, '豆A'), k);
    const c = start(), k2 = id(c, '豆'); myForm(c, '豆', { kcal: 77 }); c.run("S.myFoods=S.myFoods.filter(f=>f[0]!=='豆')"); c.click('savefood'); assert.strictEqual(c.run('S.myFoods.length'), 3); assert.notStrictEqual(id(c, '豆'), k2);
  }
});
test('自分の食品: 1食の重さは、記録の値に混ざらない。混ざった前の記録も、開いたときに直る', () => {
  const v = [...Array(37)].map((_, i) => i), a = load({ guide: 1, myFoods: [['粉', ...v, 30]], days: { '2026-03-01': { foods: [{ id: 'f', n: '粉', g: 30, m: 0, v: [...v, 30] }], ex: [] } } });
  assert.deepStrictEqual(a.json("S.days['2026-03-01'].foods[0].v"), v);
  a.run('foodSheet(0); foodDetail(FOODS.length)'); a.$('#g').value = '30'; a.click('addfood');
  a.run('foodSheet(0)'); a.click('refood', { i: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>f.v)'), [v, v]);
});
test('炭水化物: 糖質と食物繊維の合計。2つ分かれば残りを出し、1つだけなら推測しない。3つはひとまとまりで並ぶ。受け口も同じ', () => {
  const a = load({ guide: 1 }), of = (c, s, b) => a.json(`(()=>{const v=N.map(()=>null);v[IX.c]=${c};v[IX.sug]=${s};v[IX.fib]=${b};return CARB.map(i=>carbOf(v,i)??null)})()`);
  assert.deepStrictEqual(of(5, null, 2), [5, 3, 2]); assert.deepStrictEqual(of(5, 3, null), [5, 3, 2]); assert.deepStrictEqual(of(null, 3, 2), [5, 3, 2]);
  assert.deepStrictEqual(of(5, null, null), [5, null, null]); assert.deepStrictEqual(of(37.1, 38.1, 1.5), [37.1, 35.6, 1.5]); assert.deepStrictEqual(of(2, 3, null), [2, 2, 0]);
  assert.deepStrictEqual(a.json('FOODS.filter(f=>f[IX.c+FV]!=null&&f[IX.fib+FV]!=null&&f[IX.fib+FV]<=f[IX.c+FV]&&Math.abs(f[IX.sug+FV]+f[IX.fib+FV]-f[IX.c+FV])>0.011).map(f=>f[0])'), []);
  a.run('S.pins=[IX.fib,IX.p]'); assert.deepStrictEqual(a.json('pinIds().map(i=>N[i][0])'), ['c', 'sug', 'fib', 'p']); assert.deepStrictEqual(a.json('restIds([IX.kcal,IX.c,IX.sug,IX.fib,IX.salt]).map(i=>N[i][0])'), ['kcal', 'salt']);
  const ts = fs.readFileSync(path.join(__dirname, '..', 'server/mcp.ts'), 'utf8').match(/function carbOf[\s\S]*?\n}/)[0].replace(/: (any\[\]|number)/g, '');
  assert.strictEqual(a.json(`(()=>{const mine=carbOf,srv=(()=>{${ts};return carbOf})(),X=[null,0,1.2,5,9];for(const c of X)for(const s of X)for(const b of X){const v=N.map(()=>null);v[IX.c]=c;v[IX.sug]=s;v[IX.fib]=b;for(const i of [0,...CARB])if((mine(v,i)??null)!==(srv(v,i)??null))return [c,s,b,i].join()}return ''})()`), '');
});
test('セットの同期: 運動のセットを知らない版が送った設定では消さない。ほかの端末の分は合わさる', () => {
  const a = load();
  a.run("S.exSets=[{n:'こちら',items:[]}]; C={token:'x',sent:JSON.stringify(settingsOut())}");
  a.run("var sv=JSON.parse(JSON.stringify(settingsOut())); delete sv.exSets; mergeSettings(sv)");
  assert.deepStrictEqual(a.json('S.exSets.map(t=>t.n)'), ['こちら']);
  a.run("useSettings(sv,null)");
  assert.deepStrictEqual(a.json('S.exSets.map(t=>t.n)'), ['こちら']);
  a.run("C.sent=JSON.stringify(settingsOut()); var sv2=JSON.parse(C.sent); sv2.exSets.push({n:'あちら',items:[]}); mergeSettings(sv2)");
  assert.deepStrictEqual(a.json('S.exSets.map(t=>t.n)'), ['こちら', 'あちら']);
  a.run("var sv3=JSON.parse(JSON.stringify(settingsOut())); sv3.exSets=[]; mergeSettings(sv3)");
  assert.deepStrictEqual(a.json('S.exSets'), [], '知っている版で消した分は消す');
});

test('入れる画面: 前に食べた物は、さがした結果と同じ形の行。数字の入っていない物は下に回す', () => {
  const a = load({ guide: 1 });
  a.run("S.myFoods=[['空の飲みもの',...vec({})],['じぶんの飲みもの',...vec({kcal:50})]];giveIds(S);food(1,vec({}),{n:'名前だけの飲みもの',g:100,m:0});food(2,vec({}),{n:'名前だけの飲みもの',g:100,m:0});food(1,vec({kcal:80}),{n:'数字のある飲みもの',g:200,m:0});foodSheet(0)");
  const body = () => a.$('#fbody').innerHTML, rows = () => chipNames(a);
  assert(/<div class="prow"><button class="pick" data-act="copymeal">/.test(body()), '前回の食事は、いちばん上の1行');
  assert(body().indexOf('data-act="copymeal"') < body().indexOf('data-act="refpick"') && body().indexOf('data-act="refpick"') < body().indexOf('class="catrow"'), '前に食べた物→分類の列の順');
  assert(!/class="chip" data-act="refood"/.test(body()) && /class="qa" data-act="refood"/.test(body()));
  assert.deepStrictEqual(rows(), ['数字のある飲みもの', '名前だけの飲みもの']);
  a.click('refpick', { i: String(a.json('fs.freq.map(e=>e.n)').indexOf('数字のある飲みもの')) });
  assert(body().includes('data-act="addfood"'), '名前を押すと、量の画面');
  a.click('back'); a.input({ id: 'q', value: '飲みもの' });
  const got = [...a.$('#flist').innerHTML.matchAll(/class="pick" data-act="\w+" data-(?:id|i)="[^"]*"><span>([^<]*)</g)].map(m => m[1]);
  assert.deepStrictEqual(got.slice(0, 2).sort(), ['じぶんの飲みもの', '数字のある飲みもの']);
  assert.deepStrictEqual(got.slice(-2).sort(), ['名前だけの飲みもの', '空の飲みもの'].sort());
});

/* ===== 続けて入れる ===== */
const opened = a => a.$('#sheet').classList && a.run("document.body.classList.contains('open')");
test('続けて入れる: 品を足しても窓は閉じず、「完了」になる。入れた分に量とkcalが出る', () => {
  const a = load();
  a.run('foodSheet(0); foodDetail(FOODS.findIndex(f=>f[0]===\'食パン\'))');
  a.$('#g').value = '60';
  a.click('addfood');
  assert(opened(a));
  assert.deepStrictEqual([a.$('#fclose').textContent, a.$('#fadd').hidden], ['完了', false]);
  const box = () => a.$('#fadd').innerHTML;
  assert(box().includes('食パン') && box().includes('60g') && box().includes('kcal') && box().includes('1品 入れました'));
  a.run("S.sets=[{n:'朝セット',items:[{n:'a',g:1,v:vec({kcal:100})},{n:'b',g:1,v:vec({kcal:100})}]}]");
  a.click('useset', setId(a, 'sets', '朝セット'));
  assert(opened(a) && box().includes('3品 入れました') && box().includes('セット「朝セット」'));
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 3);
});
test('続けて入れる: 「元に戻す」はまとめて入れた単位。戻した行は残し、全部戻すと×にもどる', () => {
  const a = load();
  a.run("food(0,vec({kcal:1}),{n:'前からある物',m:0}); S.sets=[{n:'朝',items:[{n:'a',g:1,v:vec({kcal:100})},{n:'b',g:1,v:vec({kcal:100})}]}]; foodSheet(0)");
  a.click('useset', setId(a, 'sets', '朝'));
  a.run('roughForm()'); a.$('#rg-0').value = '500'; a.$('#rg-n').value = 'ランチ';
  a.click('addrough');
  a.click('unadd', { i: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>f.n)'), ['前からある物', 'ランチ']);
  assert(a.$('#fadd').innerHTML.includes('戻しました'));
  a.click('unadd', { i: '0' });
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 2, '2回押しても、ほかは消えない');
  assert(a.$('#fadd').innerHTML.includes('もう一度入れる')); a.click('readd', { i: '0' }); a.click('readd', { i: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>f.n)'), ['前からある物', 'ランチ', 'a', 'b'], '押しまちがいは、同じ中身で入れ直せる。2回押しても増えない');
  a.click('unadd', { i: '0' });
  a.click('unadd', { i: '1' });
  assert.deepStrictEqual([a.$('#fclose').className, a.$('#fclose').innerHTML.includes('<svg'), a.run('getDay(TODAY()).foods.length')], ['xbtn', true, 1]);
  a.click('close');
  assert(!a.run("document.body.classList.contains('open')"));
});
test('確認の画面: 入れた物の量を直す・消す・戻す。1食の目安は1日の1/3。間食は1日の目標とくらべ、印を付けない。完了で閉じる', () => {
  const a = load({ guide: 1 });
  a.run("food(0,vec({kcal:400,p:10}),{n:'前の品',g:100,m:0,id:'z1'}); foodSheet(0)");
  assert(a.$('#fbar').innerHTML.includes('中身を見る(1品)') && a.$('#fbar').innerHTML.includes('400'), '前から入っている物も数える');
  a.run("addCopies([{n:'次の品',g:50,v:vec({kcal:100})}],0)");
  assert(a.$('#fbar').innerHTML.includes('中身を見る(2品)') && a.$('#fbar').innerHTML.includes('450'));
  a.click('mealview');
  const body = () => a.$('#fbody').innerHTML;
  assert(body().includes('前の品') && body().includes('次の品') && body().includes('朝食の栄養素') && body().includes('朝食だけ') && body().includes('3分の1'));
  assert(!/class="nb |class="nut (under|over|ok)|少なめ|多め|範囲内/.test(body()) && body().includes('class="band"'), '1食だけを見ている時は、少なめ・多めの札も色も出さない。数字と棒と帯だけ(2026-12-30)');
  a.click('nbase', { v: 'day' }); assert(/class="nut[^"]* (under|over|ok)/.test(body()), '今日の全部では、今までどおり出す'); a.click('nbase', { v: 'meal' });
  assert.strictEqual(a.$('#fadd').hidden, true);
  assert(a.$('#fbar').innerHTML.includes('完了'));
  a.click('mealedit', { id: 'z1' });
  a.$('#g').value = '200'; a.click('upfood');
  assert(opened(a), '直しても閉じない'); assert.strictEqual(a.run('kcalOf(mealIts())'), 850);
  assert(body().includes('前の品'), '確認の画面に戻る');
  a.click('delfood', { id: 'z1' });
  assert(!body().includes('前の品')); a.click('undo'); assert(body().includes('前の品'));
  a.click('nbase', { v: 'day' }); assert(!body().includes('3分の1'));
  a.click('back'); assert(a.$('#fbar').innerHTML.includes('中身を見る(2品)'));
  a.click('close'); assert(!opened(a));
  // 今日の画面から開く。間食の栄養素も見られる(1食分が無いので、少なめ・範囲内は付けない)
  a.run("food(0,vec({kcal:100}),{n:'おやつ',g:100,m:3})"); assert(a.view().includes('data-act="daynut" data-m="3"'));
  a.click('mealview', { m: '3' }); assert(opened(a) && body().includes('おやつ') && body().includes('間食の栄養素') && !body().includes('3分の1') && !/少なめ|範囲内/.test(body()));
  a.run('closeSheet()');
});
test('右下の「＋」: どの画面からも食事・運動・体重を選べる。ほかの画面では今日に、今日の画面では開いている日に入る', () => {
  const a = load({ guide: 1 }), menu = () => a.$('#fabm').innerHTML;
  assert(/<button class="fab" id="fab"/.test(HTML));
  a.run("food(0,vec({kcal:300}),{n:'パン',m:0}); cur=day(3); tab='history'; render()");
  a.click('fab');
  assert(!a.$('#fabm').hidden && [0, 1, 2, 3, 'ex', 'w'].every(v => menu().includes(`data-v="${v}"`)));
  assert(menu().includes('300'), 'もう入っている分を出す'); assert.strictEqual((menu().match(/class="now"/g) || []).length, 1);
  a.click('fab'); assert(a.$('#fabm').hidden, 'もう一度押すと閉じる');
  a.click('fab'); a.click('fabgo', { v: '2' });
  assert(a.$('#fabm').hidden && opened(a)); assert.deepStrictEqual(a.json('[fs.m,cur===TODAY(),tab]'), [2, true, 'history']);
  a.run("closeSheet(); tab='today'; cur=day(3); render()"); a.click('fab');
  assert(!menu().includes('class="now"') && !menu().includes('300'), '前の日は、その日の中身を出す');
  a.click('fabgo', { v: '1' }); assert.deepStrictEqual(a.json('[fs.m,cur===day(3)]'), [1, true]); a.run('closeSheet()');
  a.click('fab'); a.click('fabgo', { v: 'ex' }); assert(opened(a) && a.run('!!xs')); a.run("closeSheet(); tab='goals'; render()");
  a.click('fab'); a.click('fabgo', { v: 'w' }); assert.deepStrictEqual(a.json('[tab,cur===TODAY()]'), ['today', true]);
  a.run('S.hideK=true'); a.click('fab'); assert(!menu().includes('kcal') && menu().includes('1品')); a.click('fab');
});
test('栄養を調べる: 右下の「＋」から食品をさがすと、全部の栄養成分が量ごとに出る。記録は変わらず、そのまま食事に足す画面へ進める', () => {
  const a = load({ guide: 1 }), body = () => a.$('#fbody').innerHTML, list = () => a.$('#flist').innerHTML;
  const before = a.run('JSON.stringify(S.days)'), id = n => a.run(`rowKey(FOODS.find(f=>f[0]==='${n}'))`);
  a.run("tab='history'; cur=day(3); render()"); a.click('fab'); assert(a.$('#fabm').innerHTML.includes('data-v="look"'));
  a.click('fabgo', { v: 'look' }); assert(opened(a) && a.run('fs.look===true'));
  assert(!body().includes('data-act="newset"') && !list().includes('data-act="qadd"') && !list().includes('data-act="newfood"'), '入れるためのボタンは出さない');
  a.run("fs.q='豆乳'; foodRows()"); assert(list().includes(`data-id="${id('豆乳')}"`) && !list().includes('data-act="qadd"'));
  a.click('pick', { id: id('豆乳') });
  assert(a.run('N').every(n => body().includes(n[1])), '栄養素が全部並ぶ');
  // 1食の量と100gで、数字が表のとおりに変わる
  const shown = g => a.run(`(()=>{const f=FOODS.find(f=>f[0]==='豆乳');return fmt(f[IX.p+FV]*${g}/100,IX.p)+'/'+fmt(goalOf(targets(),IX.p),IX.p)})()`);
  const num = () => body().replace(/<[^>]+>/g, ''), u = a.run("unitOf(FOODS.find(f=>f[0]==='豆乳'))[1]");
  assert(num().includes(shown(u)), '1食の量'); a.click('looksize', { i: '1' }); assert(num().includes(shown(100)) && shown(100) !== shown(u), '100gあたり');
  assert(!/class="nut (under|over|ok)/.test(body()), '1品だけで、少なめ・多めとは言わない');
  // 数字の無い栄養素は、0 でなく「—」
  a.click('back'); assert(list().includes(`data-id="${id('豆乳')}"`), '戻ると、さがした結果のまま');
  a.click('pick', { id: id('さば水煮缶') }); assert(body().includes('データなし') && body().includes('0とはかぎりません'));
  a.click('back'); a.run("fs.q='ぬぬぬぬ'; foodRows()"); assert(list().includes('ぬぬぬぬ') && !/nfask|nfrough|nfnew/.test(list()));
  assert.strictEqual(a.run('JSON.stringify(S.days)'), before, '調べただけでは、記録は変わらない');
  // 食事に足す画面へ
  a.run("fs.q=''; foodList()"); a.click('pick', { id: id('豆乳') }); a.click('lookadd', { id: id('豆乳') });
  assert.deepStrictEqual(a.json('[!!fs.look,fs.food[0],cur===TODAY(),fs.m===nowMeal()]'), [false, '豆乳', true, true]); assert(body().includes('data-act="addfood"'));
  // 量を決める画面でも、打っている量で同じ表が見られる
  const fold = () => a.$('#fnut').innerHTML.replace(/<[^>]+>/g, ''); 
  a.$('#g').value = String(u); a.run("amtTyped('g')"); assert(fold().includes(shown(u)));
  a.$('#g').value = '100'; a.run("amtTyped('g')"); assert(fold().includes(shown(100)));
  a.run('closeSheet(); S.hideK=true'); a.click('fab'); a.click('fabgo', { v: 'look' }); a.click('pick', { id: id('豆乳') });
  assert(!/>\d+<\/b><small>kcal/.test(body()), '数字を隠すときは、カロリーを出さない'); a.run('closeSheet()');
});
test('個数: 同じ物を続けて押すと1行のまま数が増える。−＋で直し、最後の1つを引くと消える。前に食べた物も量を選べる', () => {
  const a = load({ guide: 1 }), box = () => a.$('#fadd').innerHTML, foods = () => a.json('getDay(TODAY()).foods.map(f=>[f.n,f.g])');
  a.run("foodSheet(1)"); const id = a.run("rowKey(FOODS.find(f=>f[0]==='さつま揚げ'))");
  for (let i = 0; i < 4; i++) a.click('qadd', { id });
  assert.deepStrictEqual(foods(), [['さつま揚げ', 160]]); assert(box().includes('4枚') && box().includes('160g'), box());
  assert(a.$('#fbar').innerHTML.includes('中身を見る(1品)'));
  const rec = a.run('getDay(TODAY()).foods[0].id');
  a.click('stepsub', { id: rec, i: '0' }); assert(box().includes('3枚'));
  a.click('mealview'); assert(a.$('#fbody').innerHTML.includes('3枚')); a.click('stepadd', { id: rec }); assert(a.$('#fbody').innerHTML.includes('4枚'));
  for (let i = 0; i < 4; i++) a.click('stepsub', { id: rec });
  assert.deepStrictEqual(foods(), [], '最後の1つを引くと消える'); a.click('undo'); assert.deepStrictEqual(foods(), [['さつま揚げ', 40]]);
  // 帯から量を直すと、一覧に戻る
  a.click('back'); a.click('qadd', { id }); a.click('mealedit', { id: a.run('getDay(TODAY()).foods.at(-1).id') }); a.$('#g').value = '100'; a.click('upfood');
  assert.strictEqual(a.run('fs.view'), null); assert(opened(a) && box().includes('100g') && box().includes('2.5枚'));
  a.run('closeSheet()');
  // 前の記録だけにある物:押すと量の画面、＋はそのまま
  a.run("S.days={}; food(1,vec({kcal:15}),{n:'大根 おでん 1個',g:100,m:0}); foodSheet(0); fs.q='大根'; foodRows()");
  a.click('logpick', { i: '0' }); assert(a.$('#fbody').innerHTML.includes('大根 おでん 1個') && a.$('#fbody').innerHTML.includes('前と同じ量'));
  a.$('#g').value = '200'; a.click('addfood'); assert.deepStrictEqual(foods(), [['大根 おでん 1個', 200]]);
  assert.deepStrictEqual(a.json("['1枚','茶碗1杯','1本(350ml)','大さじ1','1/2本','2枚','半身'].map(l=>unitN(l,3))"), ['3枚', '茶碗3杯', '3本(350ml)', '大さじ3', '1/2本×3', '2枚×3', '半身×3']);
});
test('続けて入れる: 打ってさがして入れたあとは、検索の欄が空になる。カロリーを隠すと数字を出さない', () => {
  const a = load({ hideK: true, days: {} });
  a.run("foodSheet(1)");
  a.input({ id: 'q', value: 'しょくぱん' });
  a.run('foodDetail(FOODS.findIndex(f=>f[0]===\'食パン\'))');
  a.$('#g').value = '60';
  a.click('addfood');
  assert.strictEqual(a.run('fs.q'), '');
  assert(!/kcal/.test(a.$('#fadd').innerHTML), a.$('#fadd').innerHTML);
});

/* ===== さがすときの並びと量 ===== */
test('検索: この食事でよく食べるもの→自分の食品→ほかの食事の分→表の順', () => {
  const a = load();
  a.run("S.myFoods=[['じぶんのコーヒー',...vec({kcal:4})]]; food(1,vec({kcal:4}),{n:'缶コーヒー(無糖)',g:185,m:0}); food(1,vec({kcal:4}),{n:'コーヒー牛乳',g:210,m:2}); foodSheet(0)");
  a.input({ id: 'q', value: 'コーヒー' });
  assert.deepStrictEqual(listed(a).slice(0, 4), ['缶コーヒー(無糖)', 'じぶんのコーヒー', 'コーヒー牛乳', 'コーヒー(ブラック)']);
  a.run("fs.sort=0; foodRows()");
  assert.notStrictEqual(listed(a)[1], 'じぶんのコーヒー', '並べ替えを選んだときは、その順のまま');
});
test('検索: セットと、記録にだけある名前も出る', () => {
  const a = load();
  a.run("S.sets=[{n:'朝のドリンク',items:[{n:'a',g:1,v:vec({kcal:100})}]}]; food(1,vec({kcal:100}),{n:'特製スムージー',g:300,m:0}); giveIds(S); foodSheet(0)");
  a.input({ id: 'q', value: 'どりんく' });
  assert(a.$('#flist').innerHTML.includes(`data-act="useset" data-id="${setId(a, 'sets', '朝のドリンク').id}"`));
  assert(!a.$('#flist').innerHTML.includes('見つかりません'));
  a.input({ id: 'q', value: 'スムージー' });
  assert(a.$('#flist').innerHTML.includes('前と同じ 300g'));
  a.click('relog', { i: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>[f.n,f.g,f.m])'), [['特製スムージー', 300, 0]]);
  assert.strictEqual(a.run('fs.q'), '');
});
test('量: 空から始まり、最後に入れた量を「前と同じ」の札で出す(この食事の分を先に)。60日より前でも使う', () => {
  const a = load();
  const g = () => { const h = a.$('#fbody').innerHTML; assert(/id="g" class="num[^"]*" inputmode="none" value="" placeholder="0"/.test(h), '量は空から'); return +(h.match(/data-g="([\d.]+)">前と同じ/) || [])[1] || null; };
  const open = m => a.run(`foodSheet(${m}); foodDetail(FOODS.findIndex(f=>f[0]==='食パン'))`);
  open(0); assert.strictEqual(g(), null, '記録が無ければ札は無い');
  a.run("food(90,vec({kcal:4}),{n:'食パン',g:45,m:2})");
  open(0); assert.strictEqual(g(), 45);
  a.run("food(5,vec({kcal:4}),{n:'食パン',g:120,m:0}); food(1,vec({kcal:4}),{n:'食パン',g:90,m:1})");
  open(0); assert.strictEqual(g(), 120);
  open(3); assert.strictEqual(g(), 90);
});

test('見つからないとき: 打った言葉を持ったまま、カロリーだけ・食品の登録に進める', () => {
  const a = load();
  a.run('foodSheet(0)');
  a.input({ id: 'q', value: 'なぞの<汁>' });
  const list = () => a.$('#flist').innerHTML;
  assert(list().includes('「なぞの&lt;汁&gt;」は見つかりませんでした'));
  assert(list().includes('data-act="nfrough"') && list().includes('data-act="nfnew"') && !list().includes('data-act="newfood"'));
  a.click('nfrough');
  assert(a.$('#fbody').innerHTML.includes('value="なぞの&lt;汁&gt;"'));
  a.click('back');
  a.click('nfnew');
  assert(a.$('#fbody').innerHTML.includes('id="nf-n" data-max="40" placeholder="例:サラダチキン" value="なぞの&lt;汁&gt;"'));
  a.run("fs.cat='fish'; fs.q='納豆'; foodList()");
  assert(list().includes('data-act="allcat"'));
  a.click('allcat');
  assert(listed(a).includes('納豆'));
});

/* ===== まとめて入れる ===== */
const parsed = (a, t, m = 0) => a.json(`parseBulk(${JSON.stringify(t)},${m}).map(l=>[l.f?l.f[0]:null,l.f?l.g:null])`);
const BULK = [
  ['ごはん150グラム、納豆1パック、コーヒー', [['ごはん(白米)', 150], ['納豆', 45], ['コーヒー(ブラック)', 150]]],
  ['コーヒー1杯とバナナ1本', [['コーヒー(ブラック)', 150], ['バナナ', 100]]],
  ['ごはん150グラム納豆1パックコーヒー', [['ごはん(白米)', 150], ['納豆', 45], ['コーヒー(ブラック)', 150]]], // 区切り無し
  ['ごはん納豆コーヒー', [['ごはん(白米)', 150], ['納豆', 45], ['コーヒー(ブラック)', 150]]],
  ['ごはん 納豆 コーヒー', [['ごはん(白米)', 150], ['納豆', 45], ['コーヒー(ブラック)', 150]]],
  ['ホエイプロテイン 30g', [['ホエイプロテイン*', 30]]],
  ['ごはん１５０ｇ，納豆２パック', [['ごはん(白米)', 150], ['納豆', 90]]],
  ['150gのごはん', [['ごはん(白米)', 150]]],
  ['コップ1杯の牛乳', [['牛乳', 200]]],
  ['2個の卵と食パン2枚', [['卵', 100], ['食パン', 120]]],
  ['ゆで卵一個半', [['ゆで卵', 75]]],
  ['ごはん半分', [['ごはん(白米)', 75]]],
  ['お茶碗半分のごはん', [['ごはん(白米)', 75]]],
  ['ごはん大盛り', [['ごはん(白米)', 225]]],
  ['ごはん茶碗1杯180グラム', [['ごはん(白米)', 180]]],
  ['りんご半分', [['りんご', 120]]],
  ['豆乳200ml、MCTオイル大さじ1', [['豆乳', 200], ['MCTオイル', 14]]],
  ['卵2', [['卵', 100]]],
  ['おにぎり二つ', [['おにぎり', 200]]],
  ['コーヒー2杯と牛乳コップ半分', [['コーヒー(ブラック)', 300], ['牛乳', 100]]],
  ['バナナ一本　と　コーヒーいっぱい', [['バナナ', 100], ['コーヒー(ブラック)', 150]]],
  ['ご飯茶碗1杯と味噌汁と焼き鮭', [['ごはん(白米)', 150], ['味噌汁(豆腐とわかめ)', 216], ['鮭(焼き)', 60]]],
  ['ご飯と味噌汁と納豆', [['ごはん(白米)', 150], ['味噌汁(豆腐とわかめ)', 216], ['納豆', 45]]],
  ['豆腐とわかめの味噌汁', [['味噌汁(豆腐とわかめ)', 216]]],
  ['とんかつととうもろこし', [['とんかつ(ロース)', 120], ['とうもろこし(ゆで)', 80]]],
  ['えーとコーヒー飲みました。', [['コーヒー(ブラック)', 150]]],
  ['今日の朝ごはんは、バナナは1本を食べました', [['バナナ', 100]]],
  ['6枚切り食パン1枚', [['食パン', 60]]],
  ['ビール500ml', [['ビール', 500]]],
  ['なぞの料理とコーヒー', [[null, null], ['コーヒー(ブラック)', 150]]],
  ['ふしぎな物体', [[null, null]]],
  ['十六茶', [['麦茶', 200]]], // 十六を数と読まない。品は言いかえで麦茶(版227)
  ['ヨーグルトとモリンガシロップ', [['プレーンヨーグルト', 100], [null, null]]],
  ['', []],
  ['、、。', []],
  // 数のあとの数え方(ひらがな)は、食品の名前として読まない
  ['ツナ缶1かん', [['ツナ缶(水煮)', 70]]],
  ['にぎり寿司 まぐろ3かん', [['にぎり寿司 まぐろ(1貫)', 105]]],
  ['バナナ2ほん', [['バナナ', 200]]],
  ['卵3こ、食パン2まい、コーヒー3ばい', [['卵', 150], ['食パン', 120], ['コーヒー(ブラック)', 450]]],
  ['🍙おにぎり2個', [['おにぎり', 200]]],
  ['かんぱち', [['かんぱち(刺身)', 75]]], // 名前の頭が数え方と同じでも、食品として読む
  ['ぽん酢', [['ぽん酢しょうゆ', 18]]],
];
test('言葉と食品のつながり: 言いかえの言葉を1つだけ言ったとき、どの食品になるかが、見本(tests/fixtures/words-to-food.txt)と同じ', () => {
  // 食品を足すと、同じ言葉が別の食品に当たることがある(「豆腐」が肉豆腐になった)。変わったら、ここで気づく
  const file = path.join(__dirname, 'fixtures', 'words-to-food.txt'), a = load();
  const words = fs.readFileSync(path.join(__dirname, '..', 'データ/元/jp/words.csv'), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).slice(1).filter(Boolean).map(l => l.split(',')[0]);
  const got = [...new Set(words)].map(w => w + '\t' + a.json(`parseBulk(${JSON.stringify(w)},0).map(x=>(x.f?x.f[0]:'(なし)')+(x.unsure?' ?':''))`).join(' / '));
  if (process.env.UPDATE_WORDS) fs.writeFileSync(file, got.join('\n') + '\n');
  const want = new Map((fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []).filter(Boolean).map(l => l.split('\t')));
  const diff = got.filter(l => { const [w, f] = l.split('\t'); return want.get(w) !== f; }).map(l => l + '(前: ' + (want.get(l.split('\t')[0]) ?? '見本に無い') + ')'); // 言葉ごとにくらべる(行を足し引きしても、ずれない)
  assert(!diff.length, `言葉が当たる食品が ${diff.length} 個変わりました:\n${diff.slice(0, 12).join('\n')}\n(これでよければ UPDATE_WORDS=1 node tests/run.js)`);
});
/* ===== フェーズ2「食品を決める」===== */
const wordRows = () => require('../tools/foods_lib.js').readTable(require('../tools/foods_lib.js').regionFiles('jp').words).rows;
const saidAs = (a, x) => a.json(`parseBulk(${JSON.stringify(x)},0).map(l=>(l.f?l.f[0]:'(なし)')+(l.unsure?' ?':''))`).join(' / ');
test('文から: 品の名前の中の「一杯」「1.5倍」「特盛り」「×」は、量や区切りと読まない。名前でない「ご飯特盛り」は、今までどおり量', () => {
  const a = load();
  for (const [q, want] of [['野菜一日これ一杯', '野菜一日これ一杯(カゴメ)'], ['野菜一日これ一杯(カゴメ)', '野菜一日これ一杯(カゴメ)'], ['大戸屋のご飯特盛り', 'ご飯 特盛り(大戸屋)'], ['生ぱん・お・れざん', '生ぱん・お・れざん(フジパン)'], ['ご飯特盛り', 'ごはん(白米)'], ['納豆2杯、野菜一日これ一杯', '納豆 / 野菜一日これ一杯(カゴメ)']]) assert.strictEqual(saidAs(a, q), want, q);
});
test('食品を決める: 1つだけ言った 鮪・さかな・鮨・葱・鰻・蟹 が当たる。かに・うに・たかな の終わりの「に」「かな」を落とさない', () => {
  const a = load();
  for (const [x, want] of [['鮪', 'まぐろ赤身'], ['さかな', '煮魚(かれい) ?'], ['鮨', saidAs(a, '寿司')], ['葱', '長ネギ'], ['鰻', 'うなぎ蒲焼'], ['蟹', 'ずわいがに(ゆで)'], ['かに', 'ずわいがに(ゆで)'], ['ネギ', '長ネギ'], ['マックでビッグマック食べた', 'ビッグマック'], ['マックでポテト', 'マックフライポテトM ?'], ['家でカレー', 'カレーライス'], ['コンビニでファミチキ買った', 'ファミチキ'], ['納豆でご飯', '納豆ごはん'],
    ['かに', 'ずわいがに(ゆで)'], ['カニを食べた', 'ずわいがに(ゆで)'], ['かにでした', 'ずわいがに(ゆで)'], ['うに', '生うに'], ['毛がに', '毛がに(ゆで)'], ['松葉がにを食べた', 'ずわいがに(ゆで)'], ['おきゅうと', 'おきうと'], ['たかな', '高菜漬け'], ['さかなとご飯', '煮魚(かれい) ? / ごはん(白米)'],
    ['納豆かな', '納豆'], ['お昼に納豆に', '納豆'], ['牡蠣', 'かき'], ['鰻重', 'うな重'], ['玉葱', '玉ねぎ']]) assert.strictEqual(saidAs(a, x), want, x);
});
test('食品を決める: 役目「書き方」の言葉は、かなで言ったときと、まったく同じ食品になる(食品の名前・言いかえの中に入っていても)', () => {
  const a = load(), spell = wordRows().filter(r => r['役目'] === '書き方'), said = a.json("[...new Set([...FOODS.map(f=>f[0].replace(/\\(.*?\\)/g,'')),...ALIAS.map(x=>x[0])])]"), bad = [];
  let n = 0;
  for (const { '打つ言葉': w, '言いかえ先': to } of spell) for (const x of said.filter(x => x.includes(to))) {
    const y = x.split(to).join(w); if (said.includes(y)) continue; // その字で決めてある言葉
    n++; if (saidAs(a, x) !== saidAs(a, y)) bad.push(`${y}: ${saidAs(a, y)} / ${x}: ${saidAs(a, x)}`);
  }
  assert(spell.length && n > 50, `くらべた数 ${n}`);
  assert.deepStrictEqual(bad, []);
});
test('食品を決める: 自分の食品と記録の名前に「書き方」の字があっても、漢字でもかなでも当たる', () => {
  const a = load();
  a.run("S.myFoods=[['鮪の漬け丼',...vec({kcal:400}),300],['蟹',...vec({kcal:60}),50]]; food(1,vec({kcal:4}),{n:'母の海苔巻き',g:70,m:0})");
  for (const [x, want] of [['鮪の漬け丼', '鮪の漬け丼'], ['まぐろの漬け丼', '鮪の漬け丼'], ['蟹', '蟹'], ['かに', '蟹'], ['母の海苔巻き', '母の海苔巻き'], ['母ののり巻き', '母の海苔巻き']]) assert.strictEqual(saidAs(a, x), want, x);
  assert(search(a, '鮪').length >= 5);
  assert.deepStrictEqual(a.json("findFoods(allFoods().map((f,i)=>[f,i]),qForms('鮪の漬け')).map(x=>x[0][0])"), ['鮪の漬け丼']);
});
test('食品を決める: 番号の付いた代表は、その順で先に出て、確かめてもらう。「とりにく」と「鶏肉」は同じ並び', () => {
  const a = load(), top = a.json('GTOP'), rank = x => a.json(`rankFoods(${JSON.stringify(x)},matchCtx(0)).map(h=>h.f[0])`), asked = [];
  assert(Object.keys(top).length >= 4);
  for (const [g, ids] of Object.entries(top)) {
    assert.deepStrictEqual(rank(g).slice(0, ids.length), ids.map(id => a.run(`FOODS[FID.indexOf('${id}')][0]`)), g);
    if (a.json(`ALIAS.some(x=>x[2]===1&&kana(x[0])===kana(${JSON.stringify(g)}))`)) { asked.push(g); continue; } // 言いかえで1品に決めてある言葉(「ヤクルト」)は、聞かない
    assert(saidAs(a, g).endsWith(' ?'), g);
  }
  assert.deepStrictEqual(asked, ['さば缶', 'まぐろ', 'やくると']); // さば缶・まぐろは 2027-01-01 に足した(阿部さん「お任せします」)
  for (const [x, y] of [['とりにく', '鶏肉'], ['ぶたにく', '豚肉'], ['ぎゅうにく', '牛肉'], ['とり肉', '鶏肉']]) assert.deepStrictEqual(rank(x), rank(y), x);
  a.run("food(1,vec({kcal:4}),{n:'豚ヒレ',g:70,m:0})");
  assert.strictEqual(rank('豚肉')[0], '豚ヒレ', 'よく食べる物は、表の順より先');
});
test('食品を決める: 並べる決まりは RANKS の順の1か所だけ', () => {
  assert.deepStrictEqual(load().json('RANKS.map(f=>f.name)'), ['byRawNoodle', 'byHabitGroup', 'byExact', 'byHabit', 'byOwnFood', 'byDecided', 'byGroupTop', 'byMeat', 'byStart', 'byPlain', 'byTier', 'byTyped', 'byRaw', 'byBase', 'byDry', 'byShortName', 'byTable']);
  // 書き方をそろえると同じになる2品でも、打った字のままの名前が先(「ひやむぎ」は「そうめん」に言いかえている)
  assert.deepStrictEqual(load().json(`['塩分ゼロひやむぎ(はくばく)','塩分ゼロそうめん(はくばく)','サムゲタン'].map(w=>rankFoods(w,matchCtx(0))[0].f[0])`), ['塩分ゼロひやむぎ(はくばく)', '塩分ゼロそうめん(はくばく)', 'サムゲタン']);
  assert(!/\.sort\((?!\(a,b\)=>\{for\(const r of RANKS\))/.test(HTML.match(/function rankFoods\([\s\S]*?\n(?=\/\*)/)[0]));
});
test(`まとめて読み取り: ${BULK.length}通りの言い方`, () => {
  const a = load();
  const bad = BULK.map(([t, want]) => [t, parsed(a, t), want]).filter(([, got, want]) => JSON.stringify(got) !== JSON.stringify(want));
  assert.deepStrictEqual(bad.map(([t, got]) => `${t} => ${JSON.stringify(got)}`), []);
});
test('まとめて読み取り: 前置き・後ろの言い回し・定食・数字の入った名前(200例の点検で見つけた物)', () => {
  const a = load(), bad = [];
  for (const [q, want] of Object.entries({
    '食パン1枚とコーヒー飲んで': '食パン 60 + コーヒー(ブラック) 150', 'コンビニのおにぎり': 'おにぎり 100', '昨日の残りのカレー': 'カレーライス 460', '母の肉じゃが': '肉じゃが 150', 'セブンの鮭おにぎりとお茶': 'おにぎり 鮭 110 + 緑茶 150',
    'カニのサラダ': 'かに風サラダ軍艦(スシロー) 100 ?', '豆腐とわかめの味噌汁': '味噌汁(豆腐とわかめ) 216', '牛丼つゆだく': '牛丼(並) 384', '鶏むね肉200g焼いたやつ': '鶏むね(皮なし) 200', '軽めにサラダ': 'グリーンサラダ 122',
    'とんかつ定食ご飯大盛り': 'とんかつ(ロース) 120 + 味噌汁(豆腐とわかめ) 216 + ごはん(白米) 225', '焼肉定食と唐揚げ': '焼肉(1人前) 200 + 味噌汁(豆腐とわかめ) 216 + ごはん(白米) 150 + とりから揚げ 90',
    'ヤクルト1000': 'ヤクルト1000 100', 'ヤクルト2本': 'Newヤクルト 130', 'R-1飲んだ': 'R-1 ドリンク 112', 'R-1ヨーグルト1個': 'R-1 ヨーグルト 112', '6Pチーズ1個': 'プロセスチーズ 18',
    'お寿司10貫': 'にぎり寿司(1人前) 329', '回転寿司で8皿': 'にぎり寿司(1人前) 526', 'ケンタッキー2ピース': 'フライドチキン(1個) 222', 'アーモンドミルク': 'アーモンド効果(砂糖不使用) 200 ?', 'サバ缶': 'さば水煮缶 95', 'お茶漬け': 'お茶漬け 306', '6枚切り食パン1枚': '食パン 60',
    'ハンバーグとライス': 'ハンバーグ 120 + ごはん(白米) 150', 'すき家で牛丼並とサラダ': '牛丼 並盛(すき家) 100 + グリーンサラダ 122', 'ラーメン並と半チャーハン': 'しょうゆラーメン 357 + チャーハン 125', 'ミラノ風ドリアと小エビのサラダ': 'ミラノ風ドリア(サイゼリヤ) 100 + 小エビのサラダ(サイゼリヤ) 100',
    'ファミレスでハンバーグとライス': 'ハンバーグ 120 + ごはん(白米) 150', '刺身5切れ': '刺身盛り合わせ 75', 'とんこつラーメンさつまいも': 'とんこつラーメン 319 + さつまいも 100', '牛丼昆布の佃煮': '牛丼(並) 384 + 昆布の佃煮 15', 'みそ汁とごはん': '味噌汁(豆腐とわかめ) 216 + ごはん(白米) 150', 'にぎり寿司 まぐろ3かん': 'にぎり寿司 まぐろ(1貫) 105', '寿司 サーモン2貫とえび1貫': 'にぎり寿司 サーモン(1貫) 70 + にぎり寿司 えび(1貫) 34', 'まぐろ握り2貫': 'にぎり寿司 まぐろ(1貫) 70', 'いくら2貫': 'いくら軍艦(1貫) 72', 'おにぎり 鮭': 'おにぎり 鮭 110', 'ラーメン 餃子': 'しょうゆラーメン 357 + ぎょうざ 100', 'カフェラテL': 'カフェラテ 230', 'グラスワイン1杯とチーズ': '赤ワイン 120 + プロセスチーズ 18', '芋焼酎のお湯割り2杯': '焼酎 120', '1000kcal食べた': '×1000kcal', '500キロカロリー': '×500キロカロリー', '冷奴と枝豆': '冷ややっこ 162 + 枝豆 45',
  })) { const got = a.json(`parseBulk(${JSON.stringify(q)},1).map(l=>(l.f?l.f[0]+' '+Math.round(l.g):'×'+l.raw)+(l.unsure?' ?':''))`).join(' + '); if (got !== want) bad.push(`${q}: ${got}(期待 ${want})`); }
  assert.deepStrictEqual(bad, []);
});
test('まとめて読み取り: よく食べる物と自分の食品を先に。量が無ければ最後の量。直せない単位は1食分で印を付ける', () => {
  const a = load();
  a.run("S.myFoods=[['朝のプロテイン',...vec({kcal:400}),30]]; food(1,vec({kcal:4}),{n:'ホエイプロテイン*',g:25,m:0}); food(1,vec({kcal:4}),{n:'塩鮭',g:70,m:0}); food(1,vec({kcal:4}),{n:'手作りだれ',g:40,m:2})");
  assert.deepStrictEqual(parsed(a, 'プロテインと鮭と朝のプロテインと手作りだれ'), [['ホエイプロテイン*', 25], ['塩鮭', 70], ['朝のプロテイン', 30], ['手作りだれ', 40]]);
  const l = a.json("parseBulk('納豆2杯',0)")[0];
  assert.strictEqual(l.g, 45);
  assert(l.why.includes('1食分'), l.why);
  assert(a.json("parseBulk('ごはん少なめ',0)")[0].why);
  assert.strictEqual(a.json("parseBulk('パン',0)")[0].unsure, true, '当たりがはっきりしないものは、確かめてもらう');
  assert.strictEqual(a.json("parseBulk('コーヒー',0)")[0].unsure, false);
  assert.strictEqual(a.json("parseBulk('コーヒー',0)")[0].why, '');
  assert.strictEqual(a.run("parseBulk(Array(50).fill('納豆').join('、'),0).length"), 30);
});
test('まとめて入れる: 押すまで記録しない。候補を選び直し、まとめて入れて、まとめて戻せる', () => {
  const a = load();
  a.run('foodSheet(0)');
  a.click('bulk');
  a.$('#bulk').value = 'ごはん100グラム、納豆1パック、ふしぎ<物>';
  a.click('bulkread');
  const list = () => a.$('#blist').innerHTML;
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0);
  assert(list().includes('2品を朝食に記録する') && list().includes('ふしぎ&lt;物&gt;') && list().includes('data-act="bulknfr"'));
  clean(list(), '読み取りの一覧');
  a.click('bulkalt', { i: '1' });
  const j = a.run("fs.bulk.lines[1].cands.findIndex(f=>f[0]==='ひきわり納豆')");
  a.click('bulkpick', { i: '1', j: String(j) });
  assert.deepStrictEqual(a.json('[fs.bulk.lines[1].f[0],fs.bulk.lines[1].g]'), ['ひきわり納豆', 40]);
  a.input({ dataset: { bg: '0' }, value: '１２０' });
  a.click('bulkadd');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>[f.n,f.g,f.m])'), [['ごはん(白米)', 120, 0], ['ひきわり納豆', 40, 0]]);
  assert.strictEqual(a.run('fs.bulk.lines.length'), 1, '見つからない行は残る');
  assert.strictEqual(a.run('fs.bulk.text'), 'ふしぎ<物>', '入れた分は文から外れる');
  a.click('unadd', { i: '0' });
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0);
});
test('まとめて入れる: 読み取りの途中で下の品の量を直しても、入れた物を見ても、「戻る」で残りの行へ帰る。読み取りで「戻る」を押すと一覧へ', () => {
  const a = load(); a.run("foodSheet(1);addCopies([{n:'卵',g:50,v:vec({kcal:142}),fid:FID[FOODS.findIndex(f=>f[0]==='卵')]}],1,'卵');fs.bulk={text:'ごはんと納豆',lines:null};bulkDraw();fs.bulk.lines=parseBulk('ごはんと納豆',1);fs.bulk.read=fs.bulk.text;bulkList()");
  const here = () => a.run('[!!fs.inBulk,fs.id,fs.view,fs.bulk&&fs.bulk.lines.length].join()'), id = a.run("mealIts()[0].id");
  assert.strictEqual(here(), 'true,,,2');
  a.run(`mealEdit('${id}')`); a.run('editDone()'); assert.strictEqual(here(), 'true,,,2', '直し終えたら、読み取りへ');
  a.run(`mealEdit('${id}')`); a.click('back'); assert.strictEqual(here(), 'true,,,2', '直すのをやめても、読み取りへ');
  a.run('mealOpen()'); a.run(`mealEdit('${id}');editDone()`); assert.strictEqual(a.run('fs.view'), 'meal'); a.click('back'); assert.strictEqual(here(), 'true,,,2', '入れた物を見た後も、読み取りへ');
  a.click('back'); assert.strictEqual(here(), 'false,,,2', '読み取りの「戻る」は一覧へ。行は残る');
  a.run(`mealEdit('${id}');editDone()`); assert.strictEqual(a.run('!!fs.inBulk'), false, '一覧から直した時は、一覧へ');
});
test('読みこみ: 消した後に書き出しを読みこんだら、「元に戻す」の帯は消える(同じ記録や日記が2つにならない)', () => {
  const a = load(); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵'});save();var F=JSON.parse(JSON.stringify(S));delRecs(cur,[{key:'foods',id:'a'}]);undoBar(undoIt)");
  assert(a.run('!!undoIt')); a.run('impAsk(F,impPlan(F))');
  assert.strictEqual(a.run('getDay(cur).foods.length'), 1); assert.strictEqual(a.run('undoIt'), null);
});
test('まとめて入れる: 数のあとの「かん」を食品にしない。名前の一部だけ当たった行は、押して確かめるまで入れる数に入らない', () => {
  const a = load();
  assert.deepStrictEqual(a.json("parseBulk('ごはん150g、みそ汁、🍣おすし10かん',2).map(l=>[l.raw,l.f&&l.f[0],l.unsure])"),
    [['ごはん', 'ごはん(白米)', false], ['みそ汁', '味噌汁(豆腐とわかめ)', false], ['おすし', 'にぎり寿司(1人前)', false]], '「かん」が「みかん」にならない');
  a.run('foodSheet(2)');
  a.click('bulk');
  a.$('#bulk').value = 'ごはん150g、みそ汁、🍣巻き寿司3本';
  a.click('bulkread');
  const list = () => a.$('#blist').innerHTML;
  assert(list().includes('2品を夕食に記録する') && !list().includes('みかん'), '確かめていない行は数えない');
  assert(list().includes('data-act="bulkok" data-i="2"') && list().includes('ちがう食品かもしれません') && list().includes('まだ入らない1件'));
  a.click('bulkadd');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>f.n)'), ['ごはん(白米)', '味噌汁(豆腐とわかめ)'], '黙って入らない');
  assert.deepStrictEqual(a.json('fs.bulk.lines.map(l=>[l.raw,l.unsure])'), [['巻き寿司', true]], '確かめていない行は残る');
  a.click('bulkok', { i: '0' });
  assert(list().includes('1品を夕食に記録する') && !list().includes('data-act="bulkok"'));
  a.click('bulkadd');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>f.n)'), ['ごはん(白米)', '味噌汁(豆腐とわかめ)', '手巻き寿司(1本)']);
  // ほかの候補から自分で選んだときは、確かめずみ
  a.run("foodSheet(0); fs.bulk={text:'パン',lines:parseBulk('パン',0)}; bulkDraw()");
  assert(!list().includes('data-act="bulkadd"'), '確かめる行だけなら、入れるボタンは出さない');
  a.click('bulkalt', { i: '0' }); a.click('bulkpick', { i: '0', j: '1' });
  assert.strictEqual(a.run('fs.bulk.lines[0].unsure'), false);
  assert(list().includes('1品を朝食に記録する'));
});
test('まとめて入れる: 食事の名前で始まる文、つなぎの「に」「食べて」、入れ物、短い言い方を読む', () => {
  const a = load(), read = (x, m = 1) => a.json(`parseBulk(${JSON.stringify(x)},${m}).map(l=>[l.f&&l.f[0],l.g])`);
  const want = {
    '夕飯は焼き鮭': [['鮭(焼き)', 60]], 'おやつにプリン': [['プリン', 100]], '間食はりんご': [['りんご', 120]],
    'ご飯に納豆': [['ごはん(白米)', 150], ['納豆', 45]], '食パン2枚にバター': [['食パン', 120], ['バター', 12]],
    'パンを食べてコーヒー': [['食パン', 60], ['コーヒー(ブラック)', 150]], 'ご飯大盛りで唐揚げ3個くらい': [['ごはん(白米)', 225], ['とりから揚げ', 90]],
    'ビール350ml缶2本': [['ビール', 700]], '500ml缶のビール': [['ビール', 500]], 'かに缶1缶': [['かに缶', 110]],
    'トースト1枚': [['食パン(トースト)', 55]], 'にんじん2本': [['にんじん', 300]],
  };
  for (const [x, w] of Object.entries(want)) assert.deepStrictEqual(read(x), w, x);
  const top = (x, m) => read(x, m)[0][0];
  assert.deepStrictEqual(['牛肉', '豚肉', '鶏肉', 'ラーメン', '冷奴', 'ひややっこ'].map(x => top(x, 0)), ['牛こま(かた)', '豚こま(かた)', '鶏むね(皮なし)', 'しょうゆラーメン', '冷ややっこ', '冷ややっこ']); // 版264:豆腐だけだと、しょうゆの塩分が抜ける
});
test('足す窓: 今日でない日と、開いたまま日付が変わったときは、見出しに日付が付く', () => {
  const a = load(); a.run('foodSheet(0)'); assert(a.sheet().includes('>朝食に追加</h3>'));
  a.run("cur='2026-03-10';foodSheet(0)"); assert(/>3\/10\([日月火水木金土]\)の朝食に追加<\/h3>/.test(a.sheet()), a.sheet().slice(0, 200));
  a.run('exSheet()'); assert(/>3\/10\([日月火水木金土]\)の運動を追加<\/h3>/.test(a.sheet()));
  a.run('cur=day(1);foodSheet(0)'); assert(a.sheet().includes('>' + a.run("t('common.yesterday')+'('+fmtDate(cur,'slash')+')の朝食に追加'") + '</h3>'), a.sheet().slice(0, 200));
});
test('今日でない日: 見出しの下に帯が出て、押すと今日へ。下のメニューの「今日」は弱く光る。今日は何も変わらない', () => {
  const a = load({ guide: 1 }); a.run('render()'); assert(!a.view().includes('dayband') && !a.view().includes('datebar stick other') && !a.run("document.body.classList.contains('otherday')"));
  a.run('cur=day(1);render()'); const md = a.run("fmtDate(cur,'md')"), band = a.view().match(/<button class="dayband" data-act="goto" data-k="([^"]+)">([^<]*)<\/button>/);
  assert(band && band[1] === a.run('TODAY()') && band[2] === '昨日(' + md + ')を見ています ・ 今日へ' && a.view().includes('datebar stick other') && a.run("document.body.classList.contains('otherday')"), String(band));
  a.run('cur=day(10);render()'); assert(a.view().includes('>' + a.run('label(cur)') + 'を見ています ・ 今日へ<'));
  a.click('goto', { k: a.run('TODAY()') }); assert(a.run('cur===TODAY()') && !a.view().includes('dayband'));
});
test('今日でない日に入れた時は、入れた後の知らせに日が出る(今日は、これまでどおり画面には出さない)', () => {
  const a = load({ guide: 1 }), say = () => a.$('#fadd').innerHTML;
  const add = () => a.run("foodSheet(0);addCopies([{n:'テストの品',g:100,v:vec({kcal:100})}],0)");
  add(); assert(say().includes('<p class="sr" role="status">朝食に 1品 入れました</p>'), say());
  a.run('closeSheet();cur=day(1)'); add(); assert(say().includes('<p class="fday" role="status">昨日の朝食に入れました</p>'), say());
});
test('離れて戻った時: 30分をこえたら今日を開く。短い間や、窓を開いたままの時は、日を変えない', () => {
  const a = load({ guide: 1 }), away = min => { a.run('document.hidden=true;awayCheck();var was=Date.now(),real=Date.now;Date.now=()=>was+' + min * 6e4); a.run('document.hidden=false;awayCheck();Date.now=real'); };
  a.run('cur=day(1)'); away(29); assert(a.run('cur===day(1)'));
  away(31); assert(a.run('cur===TODAY()') && !a.view().includes('dayband'));
  a.run('cur=day(1);foodSheet(0)'); away(31); assert(a.run('cur===day(1)'), '入れかけの窓があるときは、そのまま');
});
test('とるとよいもの: 読むだけの文字(押す所は無い)。名前・量・増える分が出る', () => {
  const a = load({ guide: 1 }); a.run("food(0,FOODS[foodAt('jp-0317')].slice(FV));render()");
  const card = a.view().split('<div class="card').find(x => x.includes('とるとよいもの</h2>')); // 次の栄養素のカードは id 付き。どのカードの始まりでも切る
  assert(card && !card.includes('<button') && !card.includes('class="chips"') && /<p class="sgl">[^<]+ \d+g <small>\+[^<]+<\/small>/.test(card), card);
});
test('体重: ただ1件の体重を消したら、計算に使う体重も初めの値に戻る', () => {
  const a = load(), w0 = a.run('S.weight');
  wput(a, a.run('TODAY()'), '95'); assert.strictEqual(a.run('S.weight'), 95);
  a.click('wopen', { k: a.run('TODAY()') }); a.click('wdel'); assert.strictEqual(a.run('S.weight'), w0);
});
test('まとめて入れる: 「なし」「飲んでない」「食べてから」「おやつで」を取り違えない', () => {
  const a = load(), read = (x, m = 1) => a.json(`parseBulk(${JSON.stringify(x)},${m}).map(l=>l.f&&l.f[0])`);
  for (const x of ['おやつはなし', '夕食はなし', '昼なし', '間食はなしでした']) assert.deepStrictEqual(read(x), [], x);
  const want = { 'おやつは梨': ['梨'], '夕ご飯はなし、ビール2本': ['ビール'], 'コーヒーは飲んでない': [null], 'ビールを飲んでしまいました': ['ビール'], 'ラーメン食べてきた': ['しょうゆラーメン'],
    'ご飯を食べてから納豆': ['ごはん(白米)', '納豆'], 'ご飯を食べてから揚げ2個': ['ごはん(白米)', 'とりから揚げ'], 'パンにバター': ['食パン', 'バター'], 'おやつでプリン': ['プリン'], 'おやつプリン': ['プリン'], 'こめ': ['ごはん(白米)'] };
  for (const [x, w] of Object.entries(want)) assert.deepStrictEqual(read(x), w, x);
  for (const [x, w] of Object.entries({ 'そば': 'かけそば', 'ハム': 'ロースハム', 'サラダ': 'グリーンサラダ', '月見そば': '月見そば' })) assert.deepStrictEqual(read(x), [w], x);
});
test('よく食べるもの: 自分の食品を直したら、ボタンで入るのは直したあとの値。前の記録は変えない', () => {
  const a = load({ guide: 1 });
  a.run("S.myFoods=[['ぼくのバー',...vec({kcal:450})]];food(1,vec({kcal:4500}),{n:'ぼくのバー',g:40,m:3})");
  const e = a.json("quickFoods(3).freq.find(e=>e.n==='ぼくのバー').v[IX.kcal]"); assert.strictEqual(e, 450);
  assert.strictEqual(a.run("S.days[day(1)].foods[0].v[IX.kcal]"), 4500);
});
test('ふり返り: 1日1食だけの記録が続くとき、次の一歩は運動でなく記録をすすめる', () => {
  const a = load({ guide: 1 }); a.run("S.exGoal=200;for(let i=1;i<=4;i++)food(i,vec({kcal:300}))");
  assert.strictEqual(a.json('sum3(false)')[2][1], a.run("t('hist.next.logMore')"));
  a.run("for(let i=1;i<=4;i++)food(i,vec({kcal:1500}))"); assert.notStrictEqual(a.json('sum3(false)')[2][1], a.run("t('hist.next.logMore')"));
});
test('1食の量の言い方: 「1食分」「小鉢1皿」「1鉢」を混ぜない(「1食」「小鉢1杯」にそろえる)', () => {
  assert.deepStrictEqual(load().json("Object.values(UNIT).flat(3).map(String).filter(u=>/^(1食分|小鉢1皿|1鉢)$/.test(u))"), []);
});
test('運動: 消したあとに同じ番号を入れ直してから「元に戻す」を押しても、1件だけ', () => {
  const a = load({ guide: 1 });
  a.run("S.hk={[TODAY()]:{kcal:412}}"); a.click('hkadd'); const id = a.run("getDay(TODAY()).ex[0].id");
  a.click('delex', { id }); assert.strictEqual(a.run('getDay(TODAY()).ex.length'), 0);
  a.click('hkadd'); a.click('undo');
  assert.deepStrictEqual(a.json('getDay(TODAY()).ex.map(e=>[e.id,e.kcal])'), [[id, 412]]);
});
test('運動: 自動で計算した印 auto があれば、数で当てずに印で決める。人が入れた数は、計算と同じ数でも変えない', () => {
  assert.strictEqual((APPSRC.match(/typeof e\.auto==='boolean'\?e\.auto:/g) || []).length, 1, '見分けるのは isAuto の1か所');
  const a = load({ guide: 1 });
  a.run("S.weights={[day(3)]:75};S.weight=75");
  const k75 = a.run('exKcal(3.5,60)'); a.run("S.weights[TODAY()]=68;S.weight=68"); const k68 = a.run('exKcal(3.5,60)');
  const f = x => a.run(`fresh({n:'x',mets:3.5,min:60,${x}}).kcal`);
  assert.strictEqual(f(`kcal:${k75},auto:false`), k75, '計算と同じ数でも、人が入れた数は残す');
  assert.strictEqual(f(`kcal:${k75},auto:true`), k68);
  assert.strictEqual(f('kcal:999,auto:true'), k68, '体重の記録を消して数が合わなくなっても、印で分かる');
  assert.strictEqual(f(`kcal:${k75}`), k68, '印の無い古い記録は、前からの見分けのまま');
  // 印は、読み直し・クラウドの往復で残る。形の合わない印と、メッツの無い運動の印は外す
  assert.deepStrictEqual(a.json("[cleanEx({n:'a',mets:3,min:10,kcal:5,auto:false}),cleanEx({n:'a',mets:3,min:10,kcal:5,auto:'x'}),cleanEx({n:'a',mets:null,min:10,kcal:5,auto:true})].map(e=>'auto' in e?e.auto:'なし')"), [false, 'なし', 'なし']);
  assert.ok(!('auto' in a.json("cleanEx({n:'a',mets:3,min:10,kcal:5})")), '古い記録に、印を書き足さない');
  // 足す・直す
  a.run("addEx({n:'歩く',mets:3.5,min:30,kcal:exKcal(3.5,30),auto:true});addEx({n:'機器',mets:null,min:20,kcal:200})");
  assert.deepStrictEqual(a.json("getDay(cur).ex.map(e=>'auto' in e?e.auto:'なし')"), [true, 'なし']);
});
test('運動: 体重が変わったら、「よく使う」も今の体重の数字で入る。手で直した数字はそのまま', () => {
  const a = load({ guide: 1 });
  a.run("S.weights={[day(3)]:75};S.weight=75");
  const k = a.run('exKcal(3.5,60)'); a.run("S.weights[TODAY()]=68;S.weight=68");
  assert.strictEqual(a.run(`fresh({n:'x',mets:3.5,min:60,kcal:${k}}).kcal`), a.run('exKcal(3.5,60)'));
  assert.strictEqual(a.run("fresh({n:'x',mets:3.5,min:60,kcal:500}).kcal"), 500);
});
test('はじめの日: 記録が2日分になるまでは、数日の平均を出さず、今日だけを見せる', () => {
  const a = load({ guide: 1 }); a.run("S.span=2;food(0,vec({kcal:500}))"); assert.strictEqual(a.run('shownSpan()'), 1); assert.strictEqual(a.run('win().length'), 1);
  a.run("food(1,vec({kcal:1500}))"); assert.strictEqual(a.run('shownSpan()'), 2);
});
test('AIに渡す文: これから多めに食べる予定が入る', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:500}));S.days[shift(TODAY(),2)]={foods:[],ex:[],notes:[{id:'p',plan:800}]}");
  assert(a.run('aiText()').includes(a.run("shift(TODAY(),2)+t('export.ai.planMark',{n:planOf(shift(TODAY(),2))})")));
});
test('画像: 文の終わりの「。」だけが次の行に落ちない', () => {
  const a = load(), w = "(x,size)=>[...x].length*size";
  assert.deepStrictEqual(a.json(`cardWrap(${w},'あ'.repeat(10)+'。',10,100,3)`), ['あ'.repeat(10) + '。']);
});
test('まとめて入れる: 見つからない行は、カロリーだけ・食品の登録で埋められる(まだ記録しない)', () => {
  const a = load();
  a.run('foodSheet(2)');
  a.click('bulk');
  a.$('#bulk').value = 'みしらぬ定食、ふしぎな物体2個';
  a.click('bulkread');
  a.click('bulknfr', { i: '0' });
  assert(a.$('#fbody').innerHTML.includes('value="みしらぬ定食"') && a.$('#fbody').innerHTML.includes('読み取りの一覧に入れる'));
  a.$('#rg-n').value = 'みしらぬ定食'; a.$('#rg-0').value = '700';
  a.click('addrough');
  a.click('bulknfn', { i: '1' });
  assert(a.$('#fbody').innerHTML.includes('value="ふしぎな物体"'));
  a.$('#nf-n').value = 'ふしぎな物体'; a.$('#nf-0').value = '100'; a.$('#nf-per').value = '50';
  a.click('savefood');
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0);
  assert.deepStrictEqual(a.json('[S.myFoods.length,fs.bulk.lines[1].f[0],fs.bulk.lines[1].g]'), [1, 'ふしぎな物体', 50]);
  a.click('bulkadd');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>[f.n,f.g,!!f.rough,f.m])'), [['みしらぬ定食', 100, true, 2], ['ふしぎな物体', 50, false, 2]]);
  assert.strictEqual(a.run('fs.bulk'), null);
});

/* ===== 食品は番号でつなぐ ===== */
/* 表の名前を直した版のアプリを作る。edit で foods.csv の行を書きかえる */
function renamedApp(edit) {
  const B = require('../tools/build_foods.js'), L = require('../tools/foods_lib.js');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'foods-'));
  const [head, ...rows] = L.parseCsv(fs.readFileSync(L.FILES.foods, 'utf8'));
  const list = rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  edit(list);
  L.writeCsv(path.join(dir, 'foods.csv'), [head, ...list.filter(r => !r.gone).map(r => head.map(h => r[h]))]);
  const r = B.generate({ foods: path.join(dir, 'foods.csv') });
  fs.rmSync(dir, { recursive: true, force: true });
  return r;
}
const rowById = (list, id) => list.find(r => r['番号'] === id);
const BANANA = () => { const a = load(); return a.json("[FID[FOODS.findIndex(f=>f[0]==='バナナ')],'バナナ']"); };

test('番号: 表の名前を直しても、よく食べる物・前の量・セット・1食の量がつながる', () => {
  const name = '素焼きアーモンド', renamed = '素焼きのアーモンド';
  const id = load().run(`FID[FOODS.findIndex(f=>f[0]==='${name}')]`);
  const r = renamedApp(list => Object.assign(rowById(list, id), { '名前': renamed, '前の名前': name }));
  assert.deepStrictEqual(r.errors, []);
  assert(r.blocks.OLDNAME.includes(`'${name}':'${id}'`), r.blocks.OLDNAME);
  const B = require('../tools/build_foods.js');
  const state = { guide: 1, days: {
    '2026-03-13': { foods: [{ id: 'old1', n: name, g: 90, m: 3, v: [93] }], ex: [] },              // 番号の無い古い記録
    '2026-03-14': { foods: [{ id: 'new1', n: name, g: 130, m: 3, v: [93], fid: id }], ex: [] },    // 番号のある記録
  }, sets: [{ n: '朝', items: [{ n: name, g: 100, v: [93], fid: id }, { n: name, g: 80, v: [93] }] }] };
  const a = load(state, undefined, scriptOf(B.apply(HTML, r.blocks)));
  assert.strictEqual(a.run(`fidOf({n:${JSON.stringify(name)}})`), id);
  assert.deepStrictEqual(a.json('habitFoods(3).map(e=>[e.n,e.g])'), [[name, 130]], '2つの記録が同じ食品にまとまる');
  assert.strictEqual(a.run(`lastGrams(rowKey(FOODS[FID.indexOf('${id}')]),3)`), 130);
  assert.deepStrictEqual(a.json('logOnly(3)'), [], '前の名前の記録を、表に無いものにしない');
  assert.strictEqual(a.json('quickFoods(3).freq.length'), 1);
  assert.deepStrictEqual(a.json('S.sets[0].items.map(e=>rowOf(e)[0])'), [renamed, renamed]);
  assert(a.json('startNames(3)').includes(renamed), '候補は番号なので、新しい名前で出る');
  // 記録は書きかえない
  assert.deepStrictEqual(a.json("S.days['2026-03-13'].foods[0]"), { id: 'old1', n: name, g: 90, m: 3, v: [93] });
});

test('番号: 名前を直すのに「前の名前」が無い・行を消す・重なる前の名前は、道具が止める', () => {
  const [id, name] = BANANA();
  const bad = edit => renamedApp(edit).errors.join('\n');
  assert(bad(list => { rowById(list, id)['名前'] = 'ばなな(生)'; }).includes('前の名前'), '前の名前が無い');
  assert(bad(list => { rowById(list, id).gone = true; }).includes('消えています'), '行を消す');
  assert(bad(list => { rowById(list, id)['前の名前'] = 'ごはん(白米)'; }).includes('重なって'), 'いまの名前と重なる');
  const B = require('../tools/build_foods.js'), r = B.generate();
  assert.strictEqual(r.lockText, fs.readFileSync(r.lockFile, 'utf8'), 'ids.lock は表と同じ');
});

test('さがす: 記録にだけある名前・セット・自分の食品は、書き方の漢字でも、かなでも、打っている途中でも出る', () => {
  const a = load({ guide: 1 });
  a.run("['海苔弁当(のり屋)','鮪の漬け丼','駅の蕎麦'].forEach((n,i)=>food(1,vec({kcal:300}),{id:'s'+i,n,g:100,m:1}));S.sets=[{n:'帆立と蟹の夕食',items:[]}];S.myFoods=[['帆立バターご飯',...vec({kcal:1})],['豚骨ラーメン家系',...vec({kcal:1})]];giveIds(S);foodSheet(1)");
  const shows = (q, n) => { a.run(`fs.q=${JSON.stringify(q)};foodRows()`); assert(a.$('#flist').innerHTML.includes(n), `${q} → ${n}`); };
  for (const q of ['海', '海苔', '海苔弁当', 'のり弁当']) shows(q, '海苔弁当(のり屋)');
  for (const q of ['鮪', '鮪の漬け丼', 'まぐろの漬け']) shows(q, '鮪の漬け丼');
  for (const q of ['蕎麦', '駅の蕎麦', '駅のそば']) shows(q, '駅の蕎麦');
  for (const q of ['帆', '帆立', '蟹', 'ほたて']) shows(q, '帆立と蟹の夕食');
  for (const q of ['帆', '帆立バター', 'ほたて']) shows(q, '帆立バターご飯');
  for (const q of ['豚', '豚骨']) shows(q, '豚骨ラーメン家系');
  // 読みは、書き方をそろえる前の言葉でくらべる
  assert.deepStrictEqual(a.json("findFoods(FOODS.map((f,i)=>[f,i]),qForms('蛸')).map(x=>x[0][0]).filter(n=>/豚/.test(n))"), []);
});
test('食品を決める: 「豚」「牛」「とり」だけなら肉の仲間を先に見せて確かめる。料理の名前と、ほかの1字の言葉は変わらない', () => {
  const a = load();
  for (const [x, want] of [['豚', '豚こま(かた) ?'], ['ぶた', '豚こま(かた) ?'], ['牛', '牛こま(かた) ?'], ['ぎゅう', '牛こま(かた) ?'], ['鶏', '鶏むね(皮なし) ?'], ['鳥', '鶏むね(皮なし) ?'], ['とり', '鶏むね(皮なし) ?'],
    ['牛丼', '牛丼(並)'], ['ぎゅうにゅう', '牛乳'], ['水', '水'], ['豚のしょうが焼き', '豚の生姜焼き'], ['マックのポテト', 'マックフライポテトM ?'], ['ハンバーガー', 'ハンバーガー'], ['アイス', 'アイス(普通脂肪)']]) assert.strictEqual(saidAs(a, x), want, x);
});
test('食品を決める: 「まぐろとかに」の「に」を落として「いか」にしない', () => {
  const a = load(), names = x => a.json(`parseBulk(${JSON.stringify(x)},1).map(l=>l.f&&l.f[0])`);
  assert.deepStrictEqual(names('まぐろとかに'), ['まぐろ赤身', 'ずわいがに(ゆで)']); assert.deepStrictEqual(names('うに'), names('うにを')); assert.deepStrictEqual(names('ごはんと納豆に'), ['ごはん(白米)', '納豆']);
});
test('体重: 計算に使うのは、いちばん新しい記録の1つだけ。控え(S.weight)が食いちがっても、記録のほうを使う', () => {
  const a = load(); a.run("S.weight=99;S.weights={[day(5)]:60}");
  assert.strictEqual(a.run('nowKg()'), 60); assert.strictEqual(a.run('exKcal(3.5,60)'), Math.round(2.5 * 60 * 1.05));
  a.run("setWeight(day(2),70);setWeight(day(9),50)"); assert.deepStrictEqual(a.json('[nowKg(),S.weight]'), [70, 70]);
  a.run('setWeight(day(2),null)'); assert.deepStrictEqual(a.json('[nowKg(),S.weight]'), [60, 60]);
  a.run('setWeight(day(5),null);setWeight(day(9),null)'); assert.strictEqual(a.run('nowKg()===SETTINGS.weight.init()'), true);
  a.run('S.weight=80'); assert.strictEqual(a.run('nowKg()'), 80, '記録が無ければ控え');
  const body = HTML.split('\n').filter(l => /\bS\.weight\b/.test(l.replace(/\/\/.*$/, ''))); assert.strictEqual(body.length, 3, '控えを読み書きするのは nowKg・setWeight・recvWeight だけ');
});
test('AIの答えの取り込み: 「1週間以上はなれた日付」の知らせは、ちょうど7日から出る', () => {
  const a = load({ guide: 1 }), far = n => { a.run(`aiSheet();$('#ait').value=JSON.stringify({date:day(${n}),foods:[{name:'ごはん',grams:100,kcal:156}],ex:[]});aiPreview()`); return a.$('#aires').innerHTML.includes(a.run("t('import.ai.far')")); };
  assert.deepStrictEqual([far(0), far(6), far(7), far(8)], [false, false, true, true]);
});
test('自分の食品: 栄養素の欄のマイナスと読めない字は、だまって空にせず理由を出す。空はそのまま入る', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(1);newFoodForm(null)');
  const put = (k, v) => a.run(`$('#nf-'+IX.${k}).value=${JSON.stringify(v)}`);
  a.run("$('#nf-n').value='ためし'"); put('kcal', '100');
  for (const bad of ['-5', 'たくさん']) { put('p', bad); a.run('saveFood()'); assert.strictEqual(a.run('S.myFoods.length'), 0, bad); }
  put('p', ''); a.run('saveFood()'); assert.deepStrictEqual(a.json('[S.myFoods.length,S.myFoods[0][1+IX.p]]'), [1, null]);
});
test('マクドナルドは単品でそろえる: 大きさを言えばその大きさ、言わなければ M を見せて確かめる', () => {
  const a = load({ guide: 1 }), said = x => a.json(`parseBulk(${JSON.stringify(x)},1).map(l=>(l.f?l.f[0]+' '+amtOf(rowKey(l.f),l.g):'')+(l.unsure?' ?':''))`);
  assert.deepStrictEqual(said('ビッグマックとマックのポテトとマックのコーラ'), ['ビッグマック 1個', 'マックフライポテトM 1個 ?', 'マクドナルドのコーラM 1杯 ?']);
  assert.deepStrictEqual(said('ビッグマック、ポテトL、コーラL'), ['ビッグマック 1個', 'マックフライポテトL 1個', 'マクドナルドのコーラL 1杯']);
  for (const x of ['ポテトLサイズ', 'マックポテトのLサイズ', 'Lサイズのポテト']) assert.deepStrictEqual(said(x), ['マックフライポテトL 1個'], x);
  assert.deepStrictEqual(said('ポテトのLサイズ2個'), ['マックフライポテトL 2個']);
  for (const [x, want] of [['コーラ', 'コーラ 200g'], ['マックのコーラゼロL', 'コーラゼロ L(マクドナルド) 1杯'], ['チョコシェイク', 'マックシェイク チョコレートM 1杯'], ['マックのサラダ', 'マクドナルドのサイドサラダ 1個'], ['マックのコールスロー', 'コールスロー 105g'], ['卵Lサイズ', '卵 50g'], ['オレンジジュース', 'オレンジジュース 200g'], ['ビッグマックセット', '']]) assert.deepStrictEqual(said(x), [want], x);
  const kc = n => a.run(`FOODS.find(f=>f[0]===${JSON.stringify(n)})[2]`); assert.deepStrictEqual(['S', 'M', 'L'].map(z => kc('マクドナルドのコーラ' + z)), [94, 145, 188]);
});
test('まとめて入れる: 言いよどみ・言い直し・「のせて」「かけて」・店の名前', () => {
  const a = load({ guide: 1 }), said = x => a.json(`parseBulk(${JSON.stringify(x)},1).map(l=>(l.f?l.f[0]+' '+amtOf(rowKey(l.f),l.g):'')+(l.unsure?' ?':''))`);
  for (const [x, want] of [
    ['あ、バナナ', ['バナナ 100g']], ['あの、うどん', ['かけうどん 285g']], ['え、えび', ['えび 45g']], ['うに', ['生うに 25g']], ['あじ', ['あじ 70g']],
    ['ごはん1杯、いや2杯', ['ごはん(白米) 300g']], ['卵2個、違う、3個', ['卵 150g']], ['卵、じゃなくて納豆', ['卵 50g', '納豆 45g']], ['ごはんおかわりした', ['ごはん(白米) 300g']], ['ごはん、おかわり', ['ごはん(白米) 300g']],
    ['ご飯に明太子のせて', ['ごはん(白米) 150g', '辛子明太子 30g']], ['味噌汁に卵入れて', ['味噌汁(豆腐とわかめ) 216g', '卵 50g']], ['りんごも', ['りんご 120g']], ['もも', ['桃 170g']], ['焼きいも', ['焼きいも 100g']],
    ['朝ごはん食べてない', []], ['昼は食べなかった', []], ['フライドチキン2ピースとケーキ', ['フライドチキン(1個) 222g', 'ショートケーキ 100g ?']], ['スパゲッティミートソース', ['ミートソーススパゲッティ 397g']],
    ['スタバのラテ', ['スターバックスのラテ(ホット) 1杯 ?']], ['スタバのアイスラテ', ['スターバックスのラテ(アイス) 1杯']], ['ラテ', ['カフェラテ 230g']], ['モスチキン2本', ['モスチキン 180g']], ['モスのバニラシェイク', ['モスシェイク バニラS 175g']], ['ミスドのポンデリング2個', ['ポン・デ・リング 2個']]]) assert.deepStrictEqual(said(x), want, x);
});
/* 夜の点検で見つけた、まとめて入れるの読み違い。「?」は、押して確かめるまで入らない行 */
const bulkSaid=a=>x=>a.json(`parseBulk(${JSON.stringify(x)},1).map(l=>(l.f?l.f[0]+' '+l.g:'×'+l.raw)+(l.unsure?' ?':''))`).join(' + ');
const saysAll=(rows,a=load({guide:1}))=>{const said=bulkSaid(a);assert.deepStrictEqual(Object.keys(rows).map(x=>x+' → '+said(x)),Object.entries(rows).map(([x,w])=>x+' → '+w))};
test('まとめて入れる 直し: 「4分の1」は分数。余分な行を出さない。「3分の1残した」は残りを食べた', () => saysAll({
  'りんご4分の1': 'りんご 60', 'りんご4分の1個': 'りんご 60', 'りんご四分の一': 'りんご 60', 'りんご1/4': 'りんご 60', '豆腐3分の1丁': '木綿豆腐 100', 'ご飯3分の2': 'ごはん(白米) 100', 'ご飯3分の1残した': 'ごはん(白米) 100',
  'りんご1と2分の1個': 'りんご 360', 'スイカ8分の1': 'すいか 22.5 ?', 'ピザ4分の1': 'ピザ(1切れ) 19.8 ?' }));
test('まとめて入れる 直し: 「500缶2本」「500を2本」は、中身の量×本数', () => saysAll({
  'ビール500缶2本': 'ビール 1000', '500缶ビール2本': 'ビール 1000', 'ビール350缶を6本': 'ビール 2100', 'ビール500缶': 'ビール 500', 'サバ缶2缶': 'さば水煮缶 380', '500缶コーヒー2本': '缶コーヒー(加糖) 1000', 'ビール500缶コーヒー1本': 'ビール 500 + 缶コーヒー(加糖) 185',
  '缶ビール500を2本': 'ビール 1000', '缶ビール350を3本': 'ビール 1050', 'コーラ500を2本': 'コーラ 1000', 'ハイボール350を2缶': 'ハイボール 700', '一番搾り350を2本': '一番搾り(キリン) 700', 'ビール500×2本': 'ビール 1000', 'ビール500ml2本': 'ビール 1000', '缶ビール500': 'ビール 500', 'ヤクルト1000を2本': 'ヤクルト1000 200' }));
test('まとめて入れる 直し: 1件の上限をこえた量は、注意を出して、確かめるまで入れない', () => {
  const a = load({ guide: 1 }), max = a.run('LIMITS.gramsMax'); a.run("foodSheet(1);fs.bulk={text:'',lines:parseBulk('ビール200本、ビッグマック200個、バナナ',1)};bulkDraw()");
  assert.deepStrictEqual(a.json('fs.bulk.lines.map(l=>[l.g,l.unsure,!!l.why])'), [[max, true, true], [max, true, true], [100, false, false]]);
  assert.deepStrictEqual(a.json('bulkReady().map(l=>l.f[0])'), ['バナナ']);
  assert(a.$('#blist').innerHTML.includes('data-act="bulkok"') && !a.$('#blist').innerHTML.includes(a.run("t('food.why.otherFood')")), '食品は合っているので、「ちがう食品かも」とは言わない');
  a.click('bulkok', { i: '0' }); assert.strictEqual(a.run('bulkReady().length'), 2);
  a.click('bulkpick', { i: '1', j: '0' }); assert.strictEqual(a.run('fs.bulk.lines[1].unsure'), true, '食品を選び直しても、量はまだ確かめていない');
});
test('まとめて入れる 直し: 「食べちゃった」「飲みすぎた」「つまんだ」でも食品を読む。空の行を増やさない', () => saysAll({
  'アイスを食べちゃった': 'アイス(普通脂肪) 100', 'ケーキ食べちゃいました': 'ショートケーキ 100 ?', 'ビール飲んじゃった': 'ビール 350', 'ラーメン食べちゃって': 'しょうゆラーメン 357', 'ラーメン食べちゃったんだよね': 'しょうゆラーメン 357', 'ビール3杯くらい飲んじゃった': 'ビール 1200',
  'ビール飲みすぎた': 'ビール 350', 'チョコちょっとつまんだ': 'ミルクチョコレート 25 ?', '食べちゃったようかん': '練りようかん 50', 'アイス食べちゃったから揚げ': 'アイス(普通脂肪) 100 + とりから揚げ 90', 'お菓子ちょっとつまんだ': 'お菓子屋さんのグラタンパイ(シャトレーゼ) 100 ?', 'ラーメン食べました': 'しょうゆラーメン 357' }));
test('まとめて入れる 直し: 「◯◯セットで」の前の品を、だまって消さない。店や場所は、これまでどおり外す', () => saysAll({
  'ビッグマックセットでポテトMとコーラ': 'ビッグマック 100 + マックフライポテトM 100 + コーラ 200', 'マックのビッグマックセットでポテトMとコーラ': 'ビッグマック 100 + マックフライポテトM 100 + コーラ 200', 'ダブルチーズバーガーセットでポテトLとコーラ': 'ダブルチーズバーガー 100 + マックフライポテトL 100 + コーラ 200',
  'ふしぎセットでコーヒー': '×ふしぎセット + コーヒー(ブラック) 150', '家でカレー': 'カレーライス 460', '焼肉屋でビール': 'ビール 350' }));
test('まとめて入れる 直し: 読点が無くても、言い直した量にする', () => saysAll({
  'ごはん1杯いや2杯': 'ごはん(白米) 300', 'ごはん1杯いや、2杯': 'ごはん(白米) 300', 'ごはん1杯、いや2杯': 'ごはん(白米) 300', 'ごはん1杯やっぱり2杯': 'ごはん(白米) 300', 'ご飯1杯じゃなくて2杯': 'ごはん(白米) 300', 'バナナ1本いや2本': 'バナナ 200', 'ビール500ml2本いや3本': 'ビール 1500', 'モロヘイヤ1袋': 'モロヘイヤ 100', 'やっぱり納豆': '納豆 45' }));
test('まとめて入れる 直し: ウイダーインゼリーは1個。となりどうしの別の言葉が同じ食品なら、1つにして確かめる', () => {
  saysAll({ 'ウイダーインゼリー': 'inゼリー エネルギー 180', 'ういだーいんぜりー': 'inゼリー エネルギー 180', 'ウィダーインゼリー2個': 'inゼリー エネルギー 180' });
  const said = bulkSaid(load({ guide: 1 }));
  assert.strictEqual(said('白いごはん'), 'ごはん(白米) 150 ?');
  assert.strictEqual(said('白米ごはん'), 'ごはん(白米) 150'); // 会社の品「…白米ごはん」に取られないよう、言いかえに入れた(版219)
});
test('まとめて入れる 直し: 量のあとの「半分」を落とさない。決められない量は確かめる', () => saysAll({
  'ポカリ500ミリ半分': 'ポカリスエット(大塚製薬) 250', '缶コーヒー185ml半分': '缶コーヒー(加糖) 92.5', 'コーラ500ミリを半分': 'コーラ 250', '牛乳200ミリの半分': '牛乳 100', 'ご飯大盛りを半分': 'ごはん(白米) 112.5', 'すき家の牛丼大盛り半分': '牛丼 大盛(すき家) 50',
  'バナナ1本と半分': 'バナナ 150', 'バナナ1本半分': 'バナナ 50 ?', 'ご飯半分残した': 'ごはん(白米) 75', 'ビール、2本': 'ビール 700', 'ごはん1杯、2杯': 'ごはん(白米) 150 ?', 'りんごとバナナ2本ずつ': 'りんご 120 + バナナ 200' }));
test('まとめて入れる 直し: 時刻と、朝・昼・夜の言葉は外す。2食分を言っても、全部の品が行に出る', () => saysAll({
  '21時にアイス': 'アイス(普通脂肪) 100', '午後3時コーヒー': 'コーヒー(ブラック) 150', 'お昼12時ラーメン': 'しょうゆラーメン 357', '夕方6時半ごろおにぎり1個': 'おにぎり 100', '昼12時半ごろにそば': 'かけそば 240', 'ラーメン12時': 'しょうゆラーメン 357', '12時にんじん1本': 'にんじん 150',
  '3時のおやつにどら焼き': bulkSaid(load({ guide: 1 }))('どら焼き'), '昼そば': 'かけそば 240', '朝コーヒーだけ': 'コーヒー(ブラック) 150', '朝食パン1枚': '食パン 60', '朝ご飯食パン1枚': '食パン 60',
  '朝はパン昼はうどん': '食パン 60 ? + かけうどん 285', '朝バナナ昼そば夜カレー': 'バナナ 100 + かけそば 240 + カレーライス 460', '昨日の夜はピザ昼はうどん': 'ピザ(1切れ) 79 + かけうどん 285', '昼はラーメンで夜はピザ': 'しょうゆラーメン 357 + ピザ(1切れ) 79', '朝抜き昼にカツ丼': 'カツ丼 476', '朝も昼もパン': '食パン 60 ?' }));
test('まとめて入れる 直し: 大さじ・小さじは、表の1杯から。無ければ大さじ15g・小さじ5gで、その事を書く', () => {
  const a = load({ guide: 1 }); saysAll({ '砂糖小さじ2': '砂糖 6', 'マヨネーズ大さじ1': 'マヨネーズ 12', '醤油小さじ2': '醤油 12', '塩大さじ1': '塩 18', '牛乳大さじ2': '牛乳 30', '味噌小さじ1': '味噌 5' }, a);
  assert.deepStrictEqual(['砂糖小さじ2', '牛乳大さじ2'].map(x => a.run(`parseBulk('${x}',1)[0].why`).includes('大さじ')), [false, true]);
});
test('まとめて入れる 直し: 「おにぎり鮭とツナマヨ」は、おにぎり2個', () => saysAll({
  'セブンのおにぎり鮭': 'おにぎり 鮭 110', 'セブンのおにぎり鮭とツナマヨ': 'おにぎり 鮭 110 + おにぎり ツナマヨ 125', 'セブンのおにぎり鮭とツナマヨ1個ずつ': 'おにぎり 鮭 110 + おにぎり ツナマヨ 125', 'おにぎり鮭と納豆': 'おにぎり 鮭 110 + 納豆 45', 'おにぎり鮭と昆布': 'おにぎり 鮭 110 + おにぎり 昆布 112 ?' }));
test('まとめて入れる 直し: 量の言い方の隣の形(500のビール2本・×2・リットル・3分の1)も、数を落とさない', () => saysAll({
  '500のビール2本': 'ビール 1000', '350のビールを3本': 'ビール 1050', 'ビール350ml×6': 'ビール 2100', 'ビール350×6': 'ビール 2100', 'ごはん150g×2': 'ごはん(白米) 300', 'おにぎり×2': 'おにぎり 200', 'ポテトL×2': 'マックフライポテトL 200',
  'コーラ1.5リットル': 'コーラ 1500', '水1.5リットルを2本': '水 3000', '水6リットル': '水 5000 ?', '牛肉300を半分': '牛こま(かた) 150 ?', '豆腐1丁の3分の1': '木綿豆腐 100', '牛丼大盛りの3分の1': '牛丼(並) 192', 'チーズ1切れの半分': 'プロセスチーズ 9', 'ピザ8分の1枚': 'ピザ(1切れ) 79 ?', '醤油大さじ半分': '醤油 9' }));
test('まとめて入れる 直し: 食事の言葉と食べ終わりの言葉で、食品でない行や、ちがう食品を出さない', () => saysAll({
  '朝:パン 昼:そば 夜:カレー': '食パン 60 ? + かけそば 240 + カレーライス 460', '昼 カレー': 'カレーライス 460', '今夜はカレー昼はそば': 'カレーライス 460 + かけそば 240', '昨夜の残りのカレーと朝のパン': 'カレーライス 460 + 食パン 60 ?', '昼夜カレー': 'カレーライス 460 ?',
  '今夜のくつろぎミックスチーズ&スパイス': '今夜のくつろぎミックス チーズ&スパイス(ブルボン) 15.4', '食べちゃったー': '', 'アイスも食べちゃった': 'アイス(普通脂肪) 100', 'から揚げも食べた': 'とりから揚げ 90', 'すもも食べちゃった': 'すもも 60', 'はも食べた': 'はも 60', 'ハッピーセットでナゲット': '×ハッピーセット + チキンナゲット 20' }));
test('まとめて入れる 直し: ストロングゼロ・ほろよいは、缶チューハイの候補が出て、本数も入る', () => {
  const a = load({ guide: 1 }); for (const [x, g] of [['ストロングゼロ500を2本', 1000], ['ほろよい1本', 350], ['ストロング缶', 350]]) { const l = a.json(`parseBulk('${x}',1)`); assert.deepStrictEqual([l.length, l[0].f[0], l[0].g, l[0].cands.length > 1], [1, '缶チューハイ(レモン)', g, true], x); }
});
test('重さが公表されていない食品: g を出さず個数で数え、1個分は公表値と同じになる', () => {
  const a = load({ guide: 1 }), big = a.run("rowKey(FOODS.find(f=>f[0]==='ビッグマック'))"), kara = a.run("rowKey(FOODS.find(f=>f[0]==='からあげクン レギュラー'))");
  assert.strictEqual(a.run('NOWT.length'), require('../tools/foods_lib.js').readTable(path.join(__dirname, '..', 'データ/元/jp/foods.csv')).rows.filter(r => r['状態'] !== '廃止' && r['重さ'] === '不明' && r['状態'] !== '廃止').length); assert.deepStrictEqual(a.json('NOWT.filter(id=>UNIT[id][1]!==100||!cntOf(id).u)'), []);
  // まとめて入れる
  assert.deepStrictEqual(a.json("parseBulk('ビッグマック2個、からあげクン3個、ファミチキ200グラム',1).map(l=>[l.g,amtOf(rowKey(l.f),l.g),!!l.why])"), [[200, '2個', false], [60, '3個', false], [100, '1個', true]]);
  // 食品を選んで、個数を直して入れる
  a.run('foodSheet(1)'); a.click('pick', { id: big }); const box = () => +a.$('#fbody').innerHTML.match(/id="g"[^>]*value="([^"]*)"/)[1]; assert.strictEqual(box(), 0); assert(!/>g</.test(a.$('#fbody').innerHTML));
  a.run("$('#g').value='1.5';prevFood()"); assert(a.$('#prev').innerHTML.includes('788')); a.click('addfood');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(e=>[e.n,e.g,amtE(e)])'), [['ビッグマック', 150, '1.5個']]);
  a.click('editfood', { id: a.run('getDay(TODAY()).foods[0].id') }); assert(/id="g"[^>]*value="1.5"/.test(a.$('#sheet').innerHTML));
  a.run("$('#g').value='0'"); a.click('upfood'); assert.strictEqual(a.run('getDay(TODAY()).foods[0].g'), 150, '0個は入らない');
  a.run("$('#g').value='1'"); a.click('upfood'); assert.strictEqual(a.run('totals(getDay(TODAY())).t[IX.kcal]'), 525);
  const v = plain(a.view()), out = [v, a.run('mdText(30)'), a.run('aiText()')]; out.slice(1).forEach(x => assert(/ビッグマック ?1個/.test(x) && !/ビッグマック ?100/.test(x), x.slice(0, 200))); const row = plain(a.view().match(/<div class="item fd[\s\S]*?class="mbtn"/)[0]); assert(/ビッグマック/.test(row) && /1個/.test(row) && !/100 ?g/.test(row), row);
  // セット
  a.run("S.sets=[{id:'st-000000000001',n:'マック',items:[{n:'からあげクン レギュラー',g:100,v:rowV(FOODS[FID.indexOf('" + kara + "')]),fid:'" + kara + "'}]}];foodSheet(1);setOpen(S.sets[0])");
  assert(/value="5"[^>]*><span>個</.test(a.$('#fbody').innerHTML)); a.run("fs.set.items[0].g=cntRead(cntOf(recKey(fs.set.items[0])),'10')"); a.click('setsave'); assert.strictEqual(a.run('S.sets[0].items[0].g'), 200);
  // おすすめには出さない。自分の食品が同じ名前でも、g のまま
  assert.deepStrictEqual(a.json('N.flatMap((_,i)=>suggFor(i,targets(),FOODS.filter(f=>cntOf(rowKey(f)))))'), []);
  a.run("S.myFoods=[['ファミチキ',...vec({kcal:200})]];giveIds(S)"); assert.strictEqual(a.run('amtOf(rowKey(allFoods()[FOODS.length]),80)'), '80g');
});
test('食べない所: さや・殻・皮ごと量ったときは、食べる所の g に直して記録する', () => {
  const a = load({ guide: 1 }), id = a.run("rowKey(FOODS.find(f=>f[0]==='枝豆'))"), body = () => a.$('#fbody').innerHTML, foods = () => a.json('getDay(TODAY()).foods.map(e=>[e.n,e.g])');
  assert.deepStrictEqual(a.json(`WASTE['${id}']`), ['さや', 50]);
  a.run('foodSheet(3)'); a.click('pick', { id }); assert(body().includes('さやつき')); assert(/小鉢1杯/.test(body())); assert.deepStrictEqual(a.json('fs.szn'), [0]); assert(a.$('#wnote').textContent.includes('さやをのぞいた'));
  a.run("$('#g').value='200';fs.typed=true;szSync();prevFood()"); assert(a.$('#prev').innerHTML.includes('236'));
  a.run("$('#amt').outerHTML=''"); a.click('waste'); const h = a.$('#amt').outerHTML;
  assert(/value="200"/.test(h) && /aria-pressed="true"/.test(h) && /小鉢1杯<\/b> = <span class="num">90<\/span>g・<span class="num">53 kcal</.test(h) && !/id="prev"/.test(h), h);
  assert(a.$('#prev').innerHTML.includes('118')); assert(a.$('#wnote').textContent.includes('100g'));
  a.click('addfood'); assert.deepStrictEqual(foods(), [['枝豆', 100]]);
  // 直すときは、食べる所の g から始まる。食べない所の無い食品には出ない
  a.click('editfood', { id: a.run('getDay(TODAY()).foods[0].id') }); assert(/value="100"/.test(a.$('#sheet').innerHTML) && /aria-pressed="false"/.test(a.$('#sheet').innerHTML));
  a.click('waste'); a.run("$('#g').value='300'"); a.click('upfood'); assert.deepStrictEqual(foods(), [['枝豆', 150]]);
  a.run('foodSheet(3)'); a.click('pick', { id: a.run("rowKey(FOODS.find(f=>f[0]==='アボカド'))") }); assert(/id="g"[^>]*value=""/.test(a.$('#fbody').innerHTML), '何も入れていない間は空'); a.click('g', { g: '70' }); a.click('waste'); assert(/value="100"/.test(a.$('#amt').outerHTML), '1個の札で入れた時は、1個ぶんのまま'); a.run("$('#g').value='100'"); a.click('waste'); assert(/value="70"/.test(a.$('#amt').outerHTML));
  a.run('foodSheet(3)'); a.click('pick', { id: a.run("rowKey(FOODS.find(f=>f[0]==='牛乳'))") }); assert(!body().includes('data-act="waste"')); assert.strictEqual(a.run('fs.wo'), false);
});
test('食べない所: 表の書きまちがいは、道具が止める', () => {
  const bad = (name, v) => renamedApp(list => { list.find(r => r['名前'] === name)['食べない所'] = v; }).errors.join('\n');
  assert.strictEqual(bad('枝豆', 'さや=50'), ''); for (const v of ['さや', '50', 'さや=0', 'さや=100', 'さや=5.5']) assert(bad('枝豆', v).includes('食べない所'), v); assert(bad('ビッグマック', '骨=10').includes('食べない所'));
});
test('見つからなかった食べ物: 言葉をためて、設定に出し、消せる', () => {
  const a = load({ guide: 1 }), miss = () => a.json('S.miss');
  a.run("foodSheet(1);fs.q='ぬぬぬ';foodRows()"); assert.deepStrictEqual(miss(), [], '打っただけでは入れない');
  a.click('nfrough'); assert.deepStrictEqual(miss().map(x => [x.w, x.n]), [['ぬぬぬ', 1]]);
  a.run("missAdd('ぬぬぬ');missAdd('ヌヌヌ')"); assert.strictEqual(miss().length, 1); assert.strictEqual(miss()[0].n, 1, '同じ日は1回');
  a.run("missAdd('ぬぬぬぬ')"); assert.deepStrictEqual(miss().map(x => x.w), ['ぬぬぬぬ'], '続きを打ったら長いほう'); a.run("missAdd('ぬ')"); assert.strictEqual(miss().length, 1);
  a.run("S.miss[0].d='2020-01-01';missAdd('ぬぬぬぬ')"); assert.strictEqual(miss()[0].n, 2);
  a.run("S.miss.push({w:'枝豆',n:1,d:TODAY()})"); assert.deepStrictEqual(a.json('missOpen().map(x=>x.w)'), ['ぬぬぬぬ'], '今は見つかる物は出さない');
  a.run("tab='settings';render()"); assert(a.view().includes('ぬぬぬぬ')); a.click('missclear'); assert.deepStrictEqual(miss(), []); assert(!a.view().includes('data-act="missclear"'));
  a.run("for(let i=0;i<99;i++)missAdd('ぬぬ'+String.fromCharCode(0x4e00+i))"); assert.strictEqual(miss().length, a.run('LIMITS.missMax'));
  assert.deepStrictEqual(a.json("cleanMiss([null,{w:1},{w:' ',d:TODAY()},{w:'x',d:'だめ'}])"), []);
});
test('重さが公表されていない食品: 表の書きまちがいは、道具が止める', () => {
  const bad = (col, v) => renamedApp(list => { list.find(r => r['名前'] === 'ビッグマック')[col] = v; }).errors.join('\n');
  assert.strictEqual(bad('重さ', '不明'), ''); assert(bad('重さ', '200').includes('重さは空欄か')); assert(bad('1食の量', '1個=200').includes('重さが「不明」')); assert(bad('1食の量', 'Mサイズ=100').includes('重さが「不明」'));
  assert(renamedApp(list => Object.assign(list.find(r => r['名前'] === 'ビッグマック'), { '重さ': '', 'メモ': '重さが公表されていないので1個分を100とした' })).errors.join('\n').includes('重さを「不明」にします'), 'メモにあって印が無い書き忘れも止める');
});
test('食品を決める: 代表の番号の書きまちがいと、当たらなくなる「書き方」は、道具が止める', () => {
  const bad = (name, col, v) => renamedApp(list => { list.find(r => r['名前'] === name)[col] = v; }).errors.join('\n');
  assert(bad('豚ヒレ', '代表', '豚肉=1').includes('1 番が2つ'));
  assert(bad('豚ヒレ', '代表', '豚肉=0').includes('1〜9'));
  assert(bad('豚ヒレ', '代表', '豚肉').includes('両方'));
  assert(bad('豚ヒレ', '代表', '牛肉=4').includes('この行のグループにありません'));
  assert(bad('まぐろ赤身', '名前', '鮪赤身').includes('「書き方」の「鮪」'));
});

test('番号: 新しい記録とセットに付き、自分の食品・カロリーだけには付かない', () => {
  const a = load(), [id] = BANANA();
  a.run("S.myFoods=[['うちのパン',...vec({kcal:200})]]; foodSheet(0); foodDetail(FOODS.findIndex(f=>f[0]==='バナナ'))");
  a.$('#g').value = '100'; a.click('addfood');
  a.run("foodDetail(FOODS.length)"); a.$('#g').value = '60'; a.click('addfood');
  a.run("addCopies([{n:'外食',g:100,v:vec({kcal:700}),rough:true}],0)");
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(f=>[f.n,f.fid||null])'), [['バナナ', id], ['うちのパン', null], ['外食', null]]);
  // 番号の無い古い記録をもう一度入れると、新しい記録には番号が付く(古い記録はそのまま)
  a.run("food(1,vec({kcal:93}),{m:0,n:'バナナ'}); addCopies(S.days[day(1)].foods,0)");
  assert.strictEqual(a.json('getDay(TODAY()).foods.slice(-1)[0].fid'), id);
  assert.strictEqual(a.json('S.days[day(1)].foods[0].fid ?? null'), null);
  // セット:足した食品には番号が付く
  a.run("fs.set={orig:null,n:'朝',items:[]}; setTake(FOODS.findIndex(f=>f[0]==='バナナ')); setTake(FOODS.length); setSave()");
  assert.deepStrictEqual(a.json('S.sets[0].items.map(e=>[e.n,e.fid||null])'), [['バナナ', id], ['うちのパン', null]]);
});

test('番号: 表に無い名前と、同じ名前の自分の食品は、名前でつなぐ', () => {
  const a = load();
  assert.strictEqual(a.run("fidOf({n:'みしらぬ定食'})"), null);
  assert.strictEqual(a.run("recKey({n:'みしらぬ定食'})"), 'n:みしらぬ定食');
  a.run("S.myFoods=[['バナナ',...vec({kcal:1})]]");   // あとから表に同じ名前の食品が増えた場合
  assert.strictEqual(a.run("fidOf({n:'バナナ'})"), null);
  assert(a.run("!!fidOf({n:'バナナ',fid:FID[FOODS.findIndex(f=>f[0]==='バナナ')]})"), '番号があれば番号を使う');
});

test('番号: 書き出して読み込んでも、クラウドと往復しても残る。番号を捨てる前の版を通っても名前で引ける', () => {
  const a = load(), [id] = BANANA();
  a.run(`food(0,vec({kcal:93}),{m:0,n:'バナナ',fid:'${id}'}); S.sets=[{n:'朝',items:[{n:'バナナ',g:100,v:vec({kcal:93}),fid:'${id}'}]}]`);
  const back = a.json('cleanState(JSON.parse(JSON.stringify(S)))');
  assert.strictEqual(back.days['2026-03-15'].foods[0].fid, id);
  assert.strictEqual(back.sets[0].items[0].fid, id);
  const sent = a.json('[localEntries(), settingsOut()]');
  const b = load();
  b.run(`Object.entries(${JSON.stringify(sent[0])}).forEach(([i,e])=>putLocal(i,e)); useSettings(${JSON.stringify(sent[1])},null)`);
  assert.strictEqual(b.json('getDay(TODAY()).foods[0].fid'), id);
  assert.strictEqual(b.json('S.sets[0].items[0].fid'), id);
  b.run('delete S.days[TODAY()].foods[0].fid');   // 前の版の端末が直した記録
  assert.strictEqual(b.run('fidOf(getDay(TODAY()).foods[0])'), id);
  for (const bad of ['<b>', 'jp-1', 5, null]) assert.strictEqual(a.json(`cleanFood({n:'x',g:1,fid:${JSON.stringify(bad)}}).fid ?? null`), null, String(bad));
});

/* ===== 端末とクラウドの間の形(変える前の出力を tests/fixtures/sync-compat.json に控えてある) =====
   作り直すときは UPDATE_FIXTURE=1 node tests/run.js。クラウドとやりとりする形を、わざと変えたときだけ */
const COMPAT = path.join(__dirname, 'fixtures', 'sync-compat.json');
const compatSample = () => {
  const v = [200, '10', null, 'x', 5];
  const dirtyText = 'あ'.repeat(450);
  const settings = {
    course: 'lowcarb', kcal: '1900', exGoal: 250, exRate: 50, weight: '71.5', goalW: '65', my: { 0: [1500, '1800'], 1: [null, 90], 99: [1, 2] },
    myFoods: [['自分の食品', ...v], ['古い形'.repeat(20), ...Array(32).fill(1), 40]], sets: [{ n: '朝'.repeat(30), items: Array.from({ length: 14 }, (_, i) => ({ n: '品' + i, g: '50', v, rough: i === 1, ...(i === 2 ? { fid: 'jp-0001' } : {}) })) }],   // fid は食品の番号(2026-12-25 に足した項目)
    exSets: [{ n: '筋トレ', items: [{ n: 'ヨガ', mets: 2.5, min: 30, kcal: 70.4, extra: 1 }] }], span: 3, pins: [3, 1, 1, 99], type: { goal: 'keep', tags: ['veg', 'none'] }, ref: { sex: 'f', age: '50', iron: 'zz' }, unknown: 1,
  };
  const file = { ...settings, hideW: true, hideK: 'yes', aiSeen: ['a1', '<b>'], reactHint: true, guide: 2, hkAuto: true, hk: { '2026-03-14': { steps: '8000.4', kcal: -1 } }, hkDone: { '2026-03-14': '300' }, weights: { '2026-03-14': '70.1', bad: 1 },
    days: { '2026-03-14': { foods: [{ id: 'f<1>', n: dirtyText, g: '100', m: 7, v, rough: true, ai: true, junk: 1 }, { id: 'f2', n: 'バナナ', g: 100, m: 0, v, fid: 'jp-0382' }], ex: [{ id: 'x1', n: 'ジョギング', mets: '7', min: '', kcal: '200.6' }],
      notes: [{ id: 'n1', text: dirtyText, post: 'm0', ph: true, at: '08:00', ats: ['08:00', '09:00'] }, { id: 'n2', text: 'コメント', re: 'm0', ai: true, by: ' Claude ', gb: 1, em: 'love', at: '25:00' }, { id: 'rest-2026-03-14', text: 'おやすみの日', rest: true }, { id: 'plan-2026-03-14', text: '予定', plan: '500.4' }, { id: 'chat-2026-03-14-0', text: '雑談', chat: true, at: '10:00' }] } } };
  const entries = [
    { id: 'aiF', day: '2026-03-13', kind: 'food', data: { n: dirtyText, g: '80', m: -2, v, rough: false, ai: true, junk: 1 } },
    { id: 'devF', day: '2026-03-13', kind: 'food', data: { n: 'バナナ', g: 100, m: 0, v, fid: 'jp-0382' } },
    { id: 'aiE', day: '2026-03-13', kind: 'ex', data: { n: 'Zwift', mets: null, min: '45', kcal: '400.5' } },
    { id: 'hk-2026-03-13', day: '2026-03-13', kind: 'ex', data: { n: 'ヘルスケア', hk: true, steps: 100, kcal: 20 } },
    { id: 'w-2026-03-13', day: '2026-03-13', kind: 'weight', data: { kg: '69.8' } },
    { id: 'aiN', day: '2026-03-13', kind: 'note', data: { text: dirtyText, re: 'day', ai: true, by: 'AI', at: '21:00' } },
    { id: 'aiP', day: '2026-03-13', kind: 'note', data: { text: 'ひとこと', post: 'x:aiE', at: '07:00' } },
    { id: 'bad', day: 'x', kind: 'food', data: {} },
  ];
  return { settings, file, entries };
};
function compatOutputs() {
  const { settings, file, entries } = compatSample(), J = x => JSON.stringify(x), out = {};
  const put = a => { a.run(`var SAMPLE=${J({ settings, file, entries })}`); return a; };
  let a = put(load());
  out.defaults = a.run('JSON.stringify(def())');
  out.settingsOutDefault = a.run('JSON.stringify(settingsOut())');
  out.cleanState = a.run('JSON.stringify(cleanState(SAMPLE.file))');
  out.cleanEmpty = a.run('JSON.stringify(cleanState({days:{}}))');
  a = put(load());
  a.run('useSettings(SAMPLE.settings,null)');
  out.useSettings = a.run('JSON.stringify(S)');
  out.settingsOut = a.run('JSON.stringify(settingsOut())');
  a = put(load());
  a.run("S.kcal=2500;S.my={2:[10,20]};S.myFoods=[['この端末の食品',...vec({kcal:1})]];S.sets=[{n:'手元',items:[]}];C={token:'t',known:{},queue:[],sent:JSON.stringify({course:'std',kcal:2144,my:{},myFoods:[],sets:[]})};mergeSettings(SAMPLE.settings)");
  out.mergeState = a.run('JSON.stringify(S)');
  out.mergeSent = a.run('C.sent');
  for (const merge of [true, false]) {
    a = put(load());
    a.run(`food(1,vec({kcal:9}),{id:'mine'});S.myFoods=[['この端末の食品',...vec({kcal:1})]];C={token:'t',known:{},queue:[]};applyServer({entries:SAMPLE.entries,rev:3,ai:true,settings:SAMPLE.settings},${merge},'k')`);
    out['apply' + merge] = a.run('JSON.stringify([S,localEntries(),C.known,C.sent,C.sdirty||false])');
  }
  return out;
}
test('同期: クラウドとやりとりする形と、読み込んだ記録の整え方が、控えの見本と1字も違わない', () => {
  const now = compatOutputs();
  if (process.env.UPDATE_FIXTURE) { fs.mkdirSync(path.dirname(COMPAT), { recursive: true }); fs.writeFileSync(COMPAT, JSON.stringify(now, null, 1) + '\n'); }
  const before = JSON.parse(fs.readFileSync(COMPAT, 'utf8'));
  assert.deepStrictEqual(Object.keys(now), Object.keys(before));
  for (const k of Object.keys(before))
    if (k === 'mergeSent') assert.deepStrictEqual(JSON.parse(now[k]), JSON.parse(before[k]), k); // 端末の中の控え。項目の順は意味を持たない
    else assert.strictEqual(now[k], before[k], k);
});

test('一本化: いちばん新しい体重を決めるのは lastWeightDay の1か所だけ(先の日付は使わない)', () => {
  assert.strictEqual((APPSRC.match(/filter\(d=>d<=T(ODAY\(\))?\)\.sort\(\)\.pop\(\)/g) || []).length, 1, '「今日までで最後の日」の式は1つ');
  const a = load();
  assert.deepStrictEqual(a.json("(()=>{const T=TODAY();S.weights={[shift(T,-3)]:70,[shift(T,-1)]:69,[shift(T,2)]:60};return [lastWeightDay()===shift(T,-1),lastWeight(),lastWeight({})]})()"), [true, 69, null]);
});

test('一本化: 付け忘れの判定は partial の1か所だけ', () => {
  assert.strictEqual((APPSRC.match(/\blo0?\s*\/\s*2\b|lo0?\*PARTLY|\*\s*PARTLY/g) || []).length, 1);
  assert.strictEqual((APPSRC.match(/\bpartial\(/g) || []).length, 1, '割合の判定を呼ぶのは forgot の中だけ');
  assert.strictEqual((APPSRC.match(/\bforgot\(/g) || []).length, 1, '付け忘れを見るのは dayKind の中だけ');
  // その日の様子(おやすみ・記録なし・少しだけ・今日のはじめ・途中・数える)を決めるのは dayKind の1か所。画面は答えを読むだけ
  assert.ok((APPSRC.match(/\bdayKind\(/g) || []).length >= 3, 'win・繰り越し・counted と、判定の dayVerdict が dayKind を読む(7日と帯の四角は、食事の数 mealStage)');
  assert.ok((APPSRC.match(/\bdayVerdict\(/g) || []).length >= 6, '今日の画面・日ごとの行・カレンダー・王冠・3行のまとめが、同じ dayVerdict を読む');
  assert.strictEqual((APPSRC.match(/\bstateOf\(/g) || []).length, 4, '多め・範囲内・少なめの式を直に呼ぶのは、dayVerdict・heroState・カロリーの行・キャラのひとことだけ');
  const a = load();
  assert.deepStrictEqual(a.json('[partial(999,2000),partial(1000,2000),partial(0,0)]'), [true, false, false]);
  // 様子の6つを、1日ずつ作って確かめる(下限 2000 とみる)
  const kinds = a.json(`(()=>{const T=TODAY(),f=(k,kcal,o={})=>{S.days[k]={foods:kcal?[{id:'t'+k,m:0,n:'x',g:100,v:Object.assign(Array(N.length).fill(0),{[IX.kcal]:kcal})}]:[],ex:[],notes:o.rest?[{id:'rest-'+k,text:'',rest:true}]:[]}};
    const d=n=>shift(T,-n);f(d(5),0);f(d(4),1800,{rest:1});f(d(3),600);f(d(2),1800);f(T,300);const r=[5,4,3,2,0].map(n=>dayKind(d(n),2000));f(T,1500);r.push(dayKind(T,2000));f(T,2100);r.push(dayKind(T,2000));return r})()`);
  assert.deepStrictEqual(kinds, ['none', 'rest', 'part', 'ok', 'start', 'open', 'ok']);
});

/* server/mcp.ts の「数え方」の部分を、型を落としてそのまま動かす */
function serverCounting() {
  const ts = fs.readFileSync(path.join(__dirname, '..', 'server', 'mcp.ts'), 'utf8');
  const line = head => ts.match(new RegExp('^' + head + '.*$', 'm'))[0];
  const code = [line('const N = '), line('const IX'), line('const shift = '), line('const r1 = '), line('const LIMITS = '), ts.match(/\/\/ ▼数え方[\s\S]*?\/\/ ▲数え方/)[0]].join('\n')
    .replace(/: Record<string, number>/g, '').replace(/: (any|string|number)(?=\s*[,)=;])/g, '');
  const ctx = vm.createContext({});
  vm.runInContext(code + '\nglobalThis.week = week; globalThis.counted = counted; globalThis.dayKind = dayKind;', ctx);
  return ctx;
}
const SKIPSEED = "var skip=(k,m)=>note(k,{id:'skip-'+day(k)+'-m'+m,text:'',skip:m});";
test('一本化: その日の様子(dayKind)が、アプリと受け口で同じ。いろいろな日の組み合わせを全部', () => {
  const server = serverCounting(), a = load(), seen = { past: {}, today: {} };
  a.run(SKIPSEED);
  const lo = a.json('targets()[0][0]');
  // 食事ごとに:何もない・少し・下限の半分ちょうど・下限ちょうど・食べなかった・印のあとで食べ物を足した。間食は 無い・1000kcal
  const meal = [null, 100, lo / 2, lo, 'skip', 'both'];
  for (const today of [true, false]) for (const rest of [false, true]) for (const plan of [0, 500]) for (const burn of [0, 400]) for (const snack of [0, 1000]) for (const wait of ['', 'wait', 'done'])
    for (const b of wait ? [null, lo / 2, 'skip'] : meal) for (const l of meal) for (const d of meal) {
      const k = today ? 0 : 1;
      a.run(`S.days={};S.exRate=80;[${JSON.stringify(b)},${JSON.stringify(l)},${JSON.stringify(d)}].forEach((x,m)=>{if(x==='skip'||x==='both')skip(${k},m);if(x==='both')food(${k},vec({kcal:50}),{m});else if(x>0)food(${k},vec({kcal:x}),{m})});`
        + (snack ? `food(${k},vec({kcal:${snack}}),{m:3});` : '') + (burn ? `exr(${k},${burn});` : '') + (plan ? `plan(${k},${plan});` : '') + (rest ? `rest(${k});` : '') + (wait ? `note(${k},{id:'ask-t1',text:'x',ask:2${wait === 'done' ? ',done:true' : ''}});` : ''));
      const [want, es] = a.json(`[dayKind(day(${k}),targets()[0][0]),Object.values(localEntries()).filter(e=>e.day===day(${k}))]`);
      const got = server.dayKind(es, today, lo, 80);
      if (got !== want) assert.fail(`${JSON.stringify({ today, rest, wait, plan, burn, snack, b, l, d })}: アプリ ${want} / 受け口 ${got}`);
      seen[today ? 'today' : 'past'][want] = 1;
    }
  assert.deepStrictEqual(Object.keys(seen.past).sort(), ['none', 'ok', 'part', 'rest']);
  assert.deepStrictEqual(Object.keys(seen.today).sort(), ['none', 'ok', 'open', 'rest', 'start']);
});
test('一本化: 7日間の平均に入れる日と平均が、アプリと受け口で同じ', () => {
  const server = serverCounting();
  const variants = [
    '', 'S.exRate=100', 'S.exRate=50', 'S.exRate=0', 'S.kcal=3200', "getDay(TODAY()).foods.length=0", "food(0,vec({kcal:4000,p:10}))",
    "getDay(TODAY()).ex.length=0;exr(0,3000);food(0,vec({kcal:2500}))", "plan(0,3000)", "rest(0);rest(1)", "food(2,vec({p:1}),{id:'nokcal'});rec(2).foods.splice(0,rec(2).foods.length-1)",
    // 食べなかった:3食とも(きのう・今日・前の週)、1つだけ、残りは記録あり、食べ物を足して印が効かない日、おやすみと重なる日
    "[0,1,8].forEach(k=>{rec(k).foods=[];[0,1,2].forEach(m=>skip(k,m))})", "rec(0).foods=[];skip(0,0);rec(1).foods=[];skip(1,2)",
    "[0,1,9].forEach(k=>{rec(k).foods=[];food(k,vec({kcal:300,p:9}),{m:2});skip(k,0);skip(k,1)})",
    "rec(1).foods=[];food(1,vec({kcal:200}),{m:0});[0,1].forEach(m=>skip(1,m))", "rec(1).foods=[];[0,1,2].forEach(m=>skip(1,m));rest(1)",
  ];
  let sawToday = false, sawNotToday = false;
  for (const change of variants) {
    const a = load();
    a.run(SKIPSEED + mixed(20));
    a.run(change);
    const entries = a.json('Object.values(localEntries())'), [lo, rate, today] = a.json('[targets()[0][0],exRate(),TODAY()]');
    for (let i = 0; i < 14; i++) {
      const d = a.run(`day(${i})`), inApp = a.run(`counted(day(${i}),targets()[0][0])`);
      assert.strictEqual(server.counted(entries.filter(e => e.day === d), i === 0, lo, rate), inApp, `${change}: ${d}`);
      assert.strictEqual(server.dayKind(entries.filter(e => e.day === d), i === 0, lo, rate), a.run(`dayKind(day(${i}),targets()[0][0])`), `${change}: ${d}`);
      if (i === 0) inApp ? (sawToday = true) : (sawNotToday = true);
    }
    for (const off of [0, 7]) {
      const w = server.week(entries, today, off, lo, rate), app = a.json(`wkStat(${off})`);
      assert.strictEqual(w.days_averaged, app.n, `${change} off=${off}`);
      assert.strictEqual(w.days_with_food, app.fd, `${change} off=${off}`);
    }
    const s = a.json('spanStats(7)'), w = server.week(entries, today, 0, lo, rate);
    if (s.ks.length) {
      assert.strictEqual(w.avg_eaten_kcal, Math.round(s.avg[0]), change);
      assert.strictEqual(w.avg_protein_g, Math.round(s.avg[1] * 10) / 10, change);
    }
  }
  assert(sawToday && sawNotToday, '今日を入れる場合と入れない場合の両方を通す');
  // 境目(下限のちょうど半分)も同じ
  for (const kcal of [999, 1000, 1001]) {
    const es = [{ kind: 'food', day: 'd', data: { g: 100, v: [kcal] } }];
    assert.strictEqual(server.counted(es, false, 2000, 100), !load().run(`partial(${kcal},2000)`), String(kcal));
  }
});

test('一本化: 状態 S の項目は、全部 SETTINGS の表にある', () => {
  const a = load(), keys = a.json('Object.keys(SETTINGS)');
  const used = [...new Set([...APPSRC.matchAll(/(?<![\w$.'-])S\.([A-Za-z_]\w*)/g)].map(m => m[1]))];
  assert(used.length > 20);
  assert.deepStrictEqual(used.filter(k => !keys.includes(k)), ['snsTry'], '(snsTry は、無くした項目を migrate が片づけるだけ)S に足した項目は、SETTINGS にも1行足す');
  a.run(mixed(5));
  a.run('migrate();hkSync();useSettings(settingsOut(),null)');
  assert.deepStrictEqual(a.json('Object.keys(S)').filter(k => !keys.includes(k)), []);
  assert.deepStrictEqual(a.json("Object.keys(SETTINGS).filter(k=>!['sync','device','data','old'].includes(SETTINGS[k].on)||typeof SETTINGS[k].clean!=='function')"), []);
});
test('一本化: 同期する項目は、全部が別の端末に届く', () => {
  const a = load();
  a.run(mixed(3));
  a.run("S.course=['protein'];S.kcal=1800;S.kcal0=2000;S.exGoal=111;S.exRate=0;S.weight=55;S.goalW=50;S.my={1:[1,2]};S.span=7;S.pins=[3,4];S.type=cleanType({goal:'keep'});S.ref=cleanRef({sex:'f'});S.nick='はな';S.pid='aaaaaaaa-test';S.exSets=[{n:'a',items:[{n:'b',mets:null,min:1,kcal:5}]}];S.pace={kg:.5,act:1,kcal:1800,from:2000};S.aiBox='A'.repeat(100);S.aiEdit=true;S.recFrom='2026-03-01';S.snsPriv=true;S.hkDone={'2026-03-14':300};S.snsAuto=true;S.foodReq=false;S.foodReqFrom='2026-03-01';S.reqSent={box:0,h:['000000000001']};S.miss=[{w:'やつはし',n:2,d:'2026-03-09'}];giveIds(S)");
  const out = a.json('settingsOut()'), b = load();
  assert.deepStrictEqual(a.json('SYNCKEYS.filter(k=>JSON.stringify(S[k])===JSON.stringify(def()[k]))'), [], '全部の項目を初期値と違う値にして試す');
  b.run(`useSettings(${JSON.stringify(out)},null)`);
  assert.deepStrictEqual(b.json('settingsOut()'), out);
});

test('AIが直した・消した記録: その日の画面に出て、元に戻せる。30日で控えが消え、ふつうのメモや平均には入らない', () => {
  const a = load({ guide: 1 }), day = a.run('TODAY()'), old = a.run('shift(TODAY(),-LIMITS.undoDays)');
  a.run("S.days={};food(0,vec({kcal:200}),{m:0});food(0,vec({kcal:300}),{m:1})");
  const f = a.json(`S.days['${day}'].foods`), body = x => { const { id, ...y } = x; return y; };
  // 1つ目は消され(同じ番号の控えになる)、2つ目は直された
  a.run(`S.days['${day}'].foods=[{...S.days['${day}'].foods[1],n:'直した名前',g:50}];S.days['${day}'].notes=${JSON.stringify([
    { id: f[0].id, text: '', undo: { act: 'del', id: f[0].id, kind: 'food', data: body(f[0]), on: day }, at: '08:00', by: 'Claude' },
    { id: 'undo-a1', text: '', undo: { act: 'edit', id: f[1].id, kind: 'food', data: body(f[1]), on: day }, at: '08:01' }])}`);
  // 端末に読み込み直しても、クラウドの形にしても、控えはそのまま
  const kept = a.json(`cleanState(JSON.parse(JSON.stringify(S))).days['${day}'].notes`);
  assert.deepStrictEqual(kept, a.json(`S.days['${day}'].notes`));
  assert.deepStrictEqual(a.json(`localEntries()['undo-a1'].data.undo.data`), body(f[1]));
  a.run("cur=TODAY();tab='today';render()"); const v = a.view();
  assert.strictEqual(v.split('data-act="aiundo"').length - 1, 2); assert(!v.includes('data-act="delnote"'), 'ふつうのメモには出さない');
  a.click('aiundo', { id: f[0].id }); a.click('aiundo', { id: 'undo-a1' });
  const now = a.json(`S.days['${day}']`);
  assert.deepStrictEqual(now.foods.map(x => x.id).sort(), f.map(x => x.id).sort());
  for (const x of f) assert.deepStrictEqual(body(now.foods.find(y => y.id === x.id)), body(x));
  assert.deepStrictEqual(now.notes, []); assert(!a.view().includes('data-act="aiundo"'));
  // 30日たった控えは消える。壊れた控えは、控えとして読まない
  a.run(`S.days['${day}'].notes=[{id:'u1',text:'',undo:{act:'del',id:'x',kind:'food',data:{},on:'${old}'}},{id:'u2',text:'',undo:{act:'del',id:'y',kind:'food',data:{},on:'${day}'}}]`);
  assert.strictEqual(a.run('undoOld()'), true); assert.deepStrictEqual(a.json(`S.days['${day}'].notes.map(n=>n.id)`), ['u2']); assert.strictEqual(a.run('undoOld()'), false);
  for (const u of [null, 1, {}, { act: 'x', id: 'a', kind: 'food', data: {}, on: day }, { act: 'del', id: '<b>', kind: 'food', data: {}, on: day }, { act: 'del', id: 'a', kind: 'note', data: {}, on: day }]) assert.deepStrictEqual(a.json(`undoX(${JSON.stringify({ undo: u })})`), {});
  // 設定のボタン。はじめはオフ
  assert.strictEqual(load().json('S.aiEdit'), false);
  a.run("C={token:'a'.repeat(48),ai:true,known:{},queue:[],rev:1};cloudPush=()=>{};tab='settings';render()"); assert(a.view().includes('data-act="aiedit" aria-pressed="false"'));
  a.click('aiedit'); assert(a.view().includes('data-act="aiedit" aria-pressed="true"')); assert.strictEqual(a.json('settingsOut()').aiEdit, true);
});

test('一本化: 端末の読み込みとクラウドの取りこみで、記録の形が同じになる', () => {
  const a = load();
  const raw = { n: 'あ'.repeat(99), g: '12', m: 9, v: [1, 'x'], rough: true, ai: true, mets: '3', min: '', kcal: '10.6', text: 'い'.repeat(999), chat: true, at: '09:00', junk: 1 };
  const via = a.json(`(()=>{const X=${JSON.stringify(raw)},day='2026-03-01',out={};
    const c=cleanState({days:{[day]:{foods:[{id:'f',...X}],ex:[{id:'e',...X}],notes:[{id:'n',...X}]}}}).days[day];
    ['food','ex','note'].forEach((kind,i)=>putLocal(['f','e','n'][i],{day,kind,data:X}));
    return [c,S.days[day]]})()`);
  assert.deepStrictEqual(via[0], via[1]);
  assert.strictEqual((APPSRC.match(/roughOf\(e\),\.\.\.aiOf\(e\)/g) || []).length, 1);
});

test('一本化: クラウドから受けた内容を入れる段は、applyServer だけが決まった順に呼ぶ', () => {
  const at = APPSRC.indexOf('function applyServer('), body = APPSRC.slice(at, APPSRC.indexOf('/* ===== 2台で同じ記録がぶつかった時', at)); assert(body.length > 1000 && body.length < 9000);
  const STAGE = /\b(recv[A-Z]\w*|left[A-Z]\w*|chat[A-Z]\w*|aiState|hkSync|cmSee|store|csave|cmMark)\(/g;
  assert.deepStrictEqual([...body.matchAll(STAGE)].map(m => m[1]),
    ['leftRead', 'leftDrop', 'chatApart', 'recvKeepOld', 'recvEntries', 'recvKnown', 'chatSeen', 'recvWelcome', 'aiState', 'leftRedo', 'recvRedo', 'leftBase', 'recvRedo', 'recvRedo', 'recvSettings', 'recvWeight', 'hkSync', 'cmSee', 'store', 'csave', 'leftOff', 'cmMark'], '順番(流れの図.md の 4-2)');
  assert(!/\bS\.\w+(\[[^\]]*\])?=[^=]|useSettings\(|putLocal\(|delLocals\(/.test(body), '状態を書きかえるのは、段の中だけ');
  const rest = APPSRC.slice(0, at).replace(/function recv\w+\(/g, '') + APPSRC.slice(at + body.length);
  assert.deepStrictEqual([...rest.matchAll(/\brecv[A-Z]\w*\(/g)].map(m => m[0]), ['recvWeight(', 'recvRedo('], '段は、ほかの所から呼ばない。「どちらを残しますか」に答えた時(4-8)の、体重の入れ直しと、選んだ形を入れる所だけ別');
});
test('同期: 受けた体重は、断られた分と、送っていない設定があるときは、計算に使わない', () => {
  const go = (sd, merge) => { const a = load(); a.run(`S.weight=67;C={token:'t',known:{},queue:[],rev:1${sd ? ',sdirty:true' : ''},rej:[{op:'put',id:'w-2026-03-15',day:'2026-03-15',kind:'weight',data:{kg:90}}]};
    applyServer({rev:2,ai:false,settings:{},entries:[{id:'w-2026-03-14',day:'2026-03-14',kind:'weight',data:{kg:60}}]},${merge})`); return a.json('[S.weight,S.weights]'); };
  const W = { '2026-03-14': 60, '2026-03-15': 90 };
  assert.deepStrictEqual(go(false, false), [60, W]);
  assert.deepStrictEqual(go(true, false), [67, W]);
  assert.deepStrictEqual(go(false, true), [60, W]);
});

test('一本化: 栄養素は番号でなく記号(IX)で指す', () => {
  const bad = [/\.(v|t|miss)\??\.?\[\d/, /\b(T|avg|sum)\[\d+\]/, /targets\(\)\[\d/, /\[\w+\+2\]|\bf\[2\]\|\|/, /\bmy\[\d/, /\bi(>=|<)1[67]\b/, /#(nf|rg)-\d/,
    /(NOSUG|CSVCOLS|NF_MAIN)=\[\d/, /\bRG=\[\d/, /\bnv\(\d/];
  assert.deepStrictEqual(APPSRC.split('\n').filter(l => bad.some(re => re.test(l))).map(l => l.slice(0, 100)), []);
  const ts = fs.readFileSync(path.join(__dirname, '..', 'server', 'mcp.ts'), 'utf8');
  assert(!/\.v\??\.?\[\d/.test(ts), 'server/mcp.ts');
  const a = load();
  assert.deepStrictEqual(a.json('[IX.kcal,IX.p,IX.f,IX.c,IX.fib,IX.salt,IX.sug,IX.sat,IX.fe,FINE]'), [0, 1, 2, 3, 14, 16, 32, 15, 6, 17]);
});

test('一本化: 食品の分類は表だけで決まる(コードで上書きしない)', () => {
  assert(!/DISHES|FOODS\s*\.forEach|FOODS\[[^\]]*\]\[1\]\s*=[^=]/.test(APPSRC));
  assert.deepStrictEqual(load().json("['ハンバーグ','筑前煮','中華ちまき'].map(n=>FOODS.find(f=>f[0]===n)[1])"), ['dish', 'dish', 'dish']);
});

test('一本化: 多め・範囲内・少なめの言葉と分類の名前は1か所', () => {
  const lines = re => APPSRC.split('\n').filter(l => re.test(l) && !/^const (WORD|CAT)=|'少し多め'/.test(l)).map(l => l.slice(0, 100));
  assert.deepStrictEqual(lines(/['`](多め|少なめ|範囲内)['`]|<(i|b|small|span[^>]*)>(多め|少なめ|範囲内)[ <]/), []);
  assert.deepStrictEqual(lines(/['"](料理|飲み物・他|マイ食品)['"]/), []);
});

test('日付の並び: 右端が明日、その左が今日。曜日で出し、「今日」だけ言葉にする。左は最初の記録か4週間前まで', () => {
  const a = load({ guide: 1 }), cells = () => [...a.run('dayStrip(cur)').matchAll(/data-k="([^"]+)" aria-label="[^"]*"><i class="([^"]*)">([^<]*)(?:<span class="(?:bronze|silver|gold)">[\s\S]*?<\/span>)?<\/i>(?:<span class="mpip"[\s\S]*?<\/span>)?([^<]*)</g)].map(m => m.slice(1));
  let c = cells(); const last = c.length - 1;
  assert.strictEqual(c[last][0], a.run('day(-1)')); assert.strictEqual(c[last - 1][0], a.run('TODAY()')); assert.strictEqual(c[0][0], a.run('day(28)'));
  assert.strictEqual(c[last - 1][3], '今日'); c.forEach((x, i) => { if (i !== last - 1) assert(/^[日月火水木金土]$/.test(x[3]), x.join()); });
  const m1 = c.find(x => x[0].endsWith('-01')); assert(m1[1].includes('m1') && /^\d+\/1$/.test(m1[2]), '1日は月も出す');
  a.run('food(60,ideal(),{m:0})'); assert.strictEqual(cells()[0][0], a.run('day(60)'));
  for (const n of [-100, -5, 100, 700]) { a.run(`cur=day(${n})`); const k = cells().map(x => x[0]); assert(k.includes(a.run('cur')) && k.length <= 430, '見ている日が並びにある ' + n); assert.strictEqual(new Set(k).size, k.length); }
  a.run('cur=TODAY()'); assert(/todaybtn" hidden/.test(a.view()) && !a.view().includes('dayband')); a.run('cur=day(1)'); assert(/class="dayband" data-act="goto"/.test(a.view()));
});

test('名前: 表の名前を直した食品は、前の名前の記録も今の名前で出す。同じ名前の自分の食品やカロリーだけの記録は変えない', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:4}),{n:'コーヒー',g:150,m:0})");
  assert(a.view().includes('コーヒー(ブラック)')); assert.strictEqual(a.run('getDay(TODAY()).foods[0].n'), 'コーヒー', '記録は書きかえない');
  assert.strictEqual(a.run("foodNm({n:'コーヒー',rough:true})"), 'コーヒー'); assert.strictEqual(a.run("foodNm({n:'牛丼'})"), '牛丼');
  a.run("S.myFoods=[['コーヒー',50]]"); assert.strictEqual(a.run("foodNm({n:'コーヒー'})"), 'コーヒー');
});

test('保存: 注意書きを読んだあとに開き直しても、「こわれている」としない。どの設定の項目も、そのままの値で通る', () => {
  const T = st => load(st, undefined, TERMSON), a = T(); a.click('termsok');
  const kept = a.store['karada.v1'], b = T(kept); assert.strictEqual(JSON.parse(kept).terms, 1);
  assert.deepStrictEqual(Object.keys(b.store).filter(k => k.includes('.broken-')), []); assert.strictEqual(b.run('broken'), undefined);
  // 項目を足したときの見落としを防ぐ:clean を通した値は、どれも okState を通る
  assert.deepStrictEqual(b.json("Object.entries({terms:TERMS,idHint:2,homeHint:2,aiTip:'2026-12-27',aiBox:'A'.repeat(60),nick:'あ',pid:'12345678-abcd',guide:1,hideW:true,hideK:true,hideZ:true,hkAuto:true,reactHint:true,span:7,kcal:1800,exGoal:200,exRate:50,weight:60,goalW:55}).filter(([k,v])=>!okState({[k]:v})).map(x=>x[0])"), []);
  const old = '{"days":{},"terms":1}', c = load(kept, { 'karada.v1.broken-1': old, 'karada.v1.broken-2': old, 'karada.v1.broken-0': '{こわれ' }, TERMSON);
  assert.deepStrictEqual(Object.keys(c.store).filter(k => k.includes('.broken-')).sort(), ['karada.v1.broken-0', 'karada.v1.broken-2'], '本当にこわれた物と、いちばん新しい写しは残す');
});
test('今日の記録の行: 数字に kcal を付け、「ざっくり」は出さない。合計は食事の名前のすぐ右', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:7}),{n:'八つ橋',g:100,m:0,rough:true})"); const v = a.view();
  assert(/朝食<\/h2><span class="sum num" data-ms="0"><b class="kb">7<\/b> kcal/.test(v)); assert(v.includes('7<small class="ku">kcal</small>') && !v.includes('rtag">ざっくり'));
  a.run('S.hideK=true'); assert(!a.view().includes('class="ku"'));
});
test('入力欄のマイク: 聞き取った文を欄に入れるだけ。使えない所では、キーボードのマイクを案内する', () => {
  const a = load({ guide: 1 }); a.run("foodSheet(0)"); assert(a.$('#fbody').innerHTML.includes('data-act="mic" data-for="q"'));
  a.run("var foc=0,said=[],evs=[];micSay=(i,x)=>said.push(x);$('#q').focus=()=>foc++;$('#q').isConnected=true;$('#q').dispatchEvent=e=>evs.push(1);var Event=function(){}");
  a.click('mic', { for: 'q' }); assert.strictEqual(a.run('foc'), 1); assert.strictEqual(a.run('mic'), null, '音声認識が無いブラウザ');
  a.run("var last;window.webkitSpeechRecognition=function(){last=this;this.start=()=>{this.on=(this.on||0)+1};this.stop=()=>{this.on=0}}");
  a.click('mic', { for: 'q' }); assert.strictEqual(a.run('last.on'), 1); assert.strictEqual(a.run('last.lang'), 'ja-JP');
  a.run("last.onresult({results:[[{transcript:'納豆。'}]]})"); assert.strictEqual(a.run("$('#q').value"), '納豆'); assert.strictEqual(a.run('evs.length'), 1);
  a.run("last.onresult({resultIndex:1,results:[[{transcript:'納豆。'}],[{transcript:'卵'}]]})"); assert.strictEqual(a.run("$('#q').value"), '卵', '最後に言った言葉でさがす');
  a.run('last.onend()'); assert.strictEqual(a.run('last.on'), 2, '黙って止まっても、続けて聞く'); assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0, '記録はしない');
  a.click('mic', { for: 'q' }); assert.strictEqual(a.run('last.on'), 0, 'もう一度押すと止まる'); assert.strictEqual(a.run('mic'), null);
  a.click('mic', { for: 'q' }); a.run("last.onerror({error:'service-not-allowed'})"); assert.strictEqual(a.run('foc'), 2); assert(a.run('said[said.length-1]').includes('(service-not-allowed)'));
  // ホーム画面から開いた iPhone でも、決めつけずに始めてみる。すぐ終わるのをくり返すときだけ、キーボードへ
  a.run("last=null;navigator.userAgent='iPhone';navigator.standalone=true"); a.click('mic', { for: 'q' }); assert.strictEqual(a.run('last.on'), 1); assert.strictEqual(a.run('last.continuous'), true);
  a.run('last.onend();last.onend()'); assert.strictEqual(a.run('foc'), 2); a.run('last.onend()'); assert.strictEqual(a.run('foc'), 3); assert.strictEqual(a.run('mic'), null);
  // まとめて入れる欄は、前の文に足していく。途中で手で直したら、その続きに足す
  a.run("bulkAct('bulk',{});$('#bulk').value='ごはん';$('#bulk').dispatchEvent=()=>{}"); a.click('mic', { for: 'bulk' });
  a.run("last.onresult({resultIndex:0,results:[[{transcript:'納豆'}]]});last.onresult({resultIndex:1,results:[[{transcript:'納豆'}],[{transcript:'卵'}]]})"); assert.strictEqual(a.run("$('#bulk').value"), 'ごはん、納豆、卵');
  a.run("$('#bulk').value='ごはん、卵2個';last.onresult({resultIndex:2,results:[[{transcript:'納豆'}],[{transcript:'卵'}],[{transcript:'みそ汁'}]]})"); assert.strictEqual(a.run("$('#bulk').value"), 'ごはん、卵2個、みそ汁');
  a.run('closeSheet()'); assert.strictEqual(a.run('mic'), null, '閉じたら止まる');
});

/* G21(2026-12-29。阿部さんの報告):声で1品入れ、下の段の「＋」で数を増やした後、もう一度マイクを押すと「聞いています」のまま字が入らない(iPhone)。
   にせの聞き手は、iPhone で起きそうな形にしてある:stop は「終わった」を言ってこない。abort は言う(ここでは end(r) で届ける)。
   前の物が終わりきる前に始めた聞き手は、何も聞こえない(deaf)。throwBusy の時は、始める所で投げる */
const MICFAKE = `var SRs=[],busy=null,throwBusy=false,T=[],said=[],evs=0;
  setTimeout=(f,ms)=>(T.push([f,ms]),T.length);
  window.webkitSpeechRecognition=function(){SRs.push(this);this.n=SRs.length;this.calls=[];
    this.start=()=>{this.calls.push('start');if(busy&&busy!==this){if(throwBusy){const e=new Error('busy');e.name='InvalidStateError';throw e}this.deaf=true}else busy=this;this.on=true;if(this.onstart)this.onstart()};
    this.stop=()=>{this.calls.push('stop');this.on=false};
    this.abort=()=>{this.calls.push('abort');this.on=false;this.ending=true}};
  var end=r=>{if(busy===r)busy=null;r.ending=false;if(r.onend)r.onend()};
  var hear=x=>{const r=SRs[SRs.length-1];if(!r.on||r.deaf||!r.onresult)return false;r.onresult({resultIndex:0,results:[[{transcript:x}]]});return true};
  var Event=function(){};
  var prep=()=>{const q=$('#q');q.dispatchEvent=()=>{evs++;fs.q=q.value;foodRows()};q.isConnected=true};
  var runT=ms=>{const L=T.filter(x=>x[1]===ms);T=T.filter(x=>x[1]!==ms);L.forEach(x=>x[0]())};
  micSay=(i,x)=>said.push(x)`;
test('入力欄のマイク: 声で入れ、下の段の「＋」を押した後の2回目も、字が入る(G21)', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(2)'); a.run(MICFAKE); a.run('prep()');
  const q = () => a.run("$('#q').value"), last = k => a.run('SRs[SRs.length-1].' + k), beer = a.run("rowKey(allFoods().find(f=>f[0]==='ビール'))");
  a.click('mic', { for: 'q' }); assert.strictEqual(a.run("hear('ビール')"), true); assert.strictEqual(q(), 'ビール');
  a.click('qadd', { id: beer });
  assert.strictEqual(a.run('mic'), null, '一覧の「＋」で入れたら、聞くのを止める'); assert.strictEqual(a.json('SRs[0].calls').join(), 'start,abort', '止める時は abort(stop は、終わらない事がある)');
  assert.strictEqual(a.run('SRs[0].onresult'), null, '止めた聞き手の耳は外す');
  a.run('end(SRs[0])'); assert.strictEqual(a.run('micOld'), null);
  const rec = a.run('fs.added[0].ids[0]'), g0 = a.run(`findRec('foods','${rec}').g`);
  a.click('stepadd', { id: rec, i: '0' }); a.click('stepadd', { id: rec, i: '0' }); assert.strictEqual(a.run(`findRec('foods','${rec}').g`), g0 * 3, '下の段の「＋」で3つに');
  a.run('prep()'); a.click('mic', { for: 'q' }); assert.strictEqual(a.run('SRs.length'), 2, '2回目は、新しい聞き手'); assert.strictEqual(last('deaf'), undefined);
  assert.strictEqual(a.run("hear('枝豆')"), true); assert.strictEqual(q(), '枝豆', '2回目も字が入る'); assert.strictEqual(a.run('fs.q'), '枝豆');
  // 止める → 前の物が終わりきる前に、もう一度
  a.click('mic', { for: 'q' }); assert.strictEqual(a.run('mic'), null); a.click('mic', { for: 'q' });
  assert.strictEqual(a.run('SRs.length'), 3); assert.strictEqual(last('deaf'), true, '(にせの聞き手)前の物が終わる前なので、聞こえない'); assert.strictEqual(a.run("hear('豆腐')"), false);
  a.run('end(SRs[1])'); assert.strictEqual(a.json('SRs[2].calls').join(), 'start,abort', '前の物が終わった時に1字も聞けていなければ、止めて'); assert.strictEqual(a.run('SRs.length'), 4);
  assert.strictEqual(a.json('SRs[3].calls').join(), '', '止めた物が終わるのを待つ'); assert(a.run('mic===SRs[3]'), '待つ間も、マイクは入っている形');
  a.run('end(SRs[2])'); assert.strictEqual(a.json('SRs[3].calls').join(), 'start'); assert.strictEqual(a.run("hear('豆腐')"), true); assert.strictEqual(q(), '豆腐', '始め直した後は、字が入る');
  a.run('runT(LIMITS.micRedoMs);runT(LIMITS.micEndMs)'); assert.strictEqual(a.run('SRs.length'), 4, '聞けている時は、時間がたっても始め直さない');
  // 「終わった」の知らせが来ない時:時間で始め直す(1回だけ)
  a.click('mic', { for: 'q' }); a.run('SRs[3].abort=SRs[3].stop;T=[]'); a.click('mic', { for: 'q' }); a.click('mic', { for: 'q' }); a.click('mic', { for: 'q' });
  assert.strictEqual(a.run('SRs.length'), 6); assert.strictEqual(a.run("hear('みかん')"), false);
  a.run('busy=null;runT(LIMITS.micRedoMs)'); assert.strictEqual(a.run('SRs.length'), 7); assert.strictEqual(last('calls.length'), 0);
  a.run('busy=null;runT(LIMITS.micEndMs)'); assert.strictEqual(a.json('SRs[6].calls').join(), 'start'); assert.strictEqual(a.run("hear('みかん')"), true); assert.strictEqual(q(), 'みかん');
  a.run('runT(LIMITS.micRedoMs);runT(LIMITS.micEndMs)'); assert.strictEqual(a.run('SRs.length'), 7, '始め直すのは1回だけ');
  // 始める所で投げるブラウザ:キーボードの案内へ行かず、前の物が終わってから始める
  a.click('mic', { for: 'q' }); a.run('throwBusy=true;said=[]'); a.click('mic', { for: 'q' });
  assert.strictEqual(a.run('SRs.length'), 8); assert(a.run('mic===SRs[7]')); assert.strictEqual(a.run('said[said.length-1]'), a.run("t('mic.listening')"), 'キーボードの案内は出さない');
  a.run('end(SRs[6])'); a.run('busy=null;runT(LIMITS.micEndMs)'); assert.strictEqual(a.json('SRs[8].calls').join(), 'start'); assert.strictEqual(a.run("hear('りんご')"), true); assert.strictEqual(q(), 'りんご');
  a.run('closeSheet()'); assert.strictEqual(a.run('mic'), null); assert.strictEqual(a.run('micThen'), null, '閉じたら、待っている物も消える');
});

test('量: 大きさごとに、飲んだ数だけ押して入れられる(350mlを3本、500mlを2本)', () => {
  const a = load({ guide: 1 }), n = () => a.json('fs.szn'), g = () => String(a.$('#g').value), i = a.run("FOODS.findIndex(f=>f[0]==='ビール')");
  a.run(`foodSheet(2);foodDetail(${i})`);
  assert.deepStrictEqual(a.json('fs.sz.slice(0,2)'), [['350ml缶', 350], ['500ml缶', 500]]); assert.strictEqual(n()[0], 0, 'はじめは空');
  a.click('szadd', { i: '0' }); a.click('szadd', { i: '0' }); a.click('szadd', { i: '0' }); a.click('szadd', { i: '1' }); a.click('szadd', { i: '1' }); assert.strictEqual(g(), '2050');
  a.click('szsub', { i: '1' }); assert.strictEqual(g(), '1550'); a.click('szadd', { i: '1' }); a.click('addfood');
  const e = a.json('getDay(cur).foods[0]'); assert.deepStrictEqual([e.n, e.g], ['ビール', 2050]);
  a.run(`editFood('${e.id}')`); assert.deepStrictEqual(n().slice(0, 2), [3, 2], '直す画面でも、合計から本数を出す');
  a.run(`mutDay().foods=[];save();foodSheet(3);foodDetail(${i})`); a.click('szadd', { i: '1' }); assert.strictEqual(g(), '500', '押した大きさだけが入る');
  a.run("foodSheet(2);foodDetail(FOODS.findIndex(f=>f[0]==='卵'))"); a.click('szadd', { i: '0' }); a.click('szadd', { i: '0' }); assert.strictEqual(g(), '100', '大きさが1つの食品も、押した数で入る');
  a.run("$('#g').value='120';szSync()"); assert.deepStrictEqual(n(), [0], 'ちょうどにならない量は、数を出さない');
});
test('量: 個数の欄とグラムの欄は、どちらを打っても合う。テンキーで 0.3個 と入れられ、あとで見ても 0.3個', () => {
  const a = load({ guide: 1 }), v = q => String(a.$(q).value), key = (...ks) => ks.forEach(k => a.click('pad', { k })), i = a.run("FOODS.findIndex(f=>f[0]==='卵')");
  a.run(`foodSheet(1);foodDetail(${i})`); a.$('#gn').value = '1'; a.$('#g').value = '50';
  assert.deepStrictEqual(a.json('[fs.one,fs.pad]'), [{ u: '個', one: 50 }, 'gn']);
  key('0', '.', '3'); assert.deepStrictEqual([v('#gn'), v('#g')], ['0.3', '15'], '最初の1字は、見本の1と入れかわる');
  assert(a.$('#prev').innerHTML.includes('21') && a.$('#gk').innerHTML.includes('21'), 'カロリーは、数のすぐ横にも出る'); assert(/たんぱく質/.test(a.$('#gkn').innerHTML), '糖質とたんぱく質も、すぐ下に出る'); assert(APPSRC.includes("fold('#ftwo',typing)") && HTML.includes('#ftwo:not([style*="none"],[hidden])~* .cset:not(.on){display:none}'), '「セット」は2つ並べない。上のボタンがかくれている時だけ、札を出す');
  key('del', 'del', 'del', '2'); assert.deepStrictEqual([v('#gn'), v('#g')], ['2', '100']);
  key('8', 'clr'); assert.deepStrictEqual([v('#gn'), v('#g')], ['', ''], '「クリア」で、両方の欄が空になる'); assert(/data-k="clr"[^>]*>クリア</.test(a.run('padBox()')) && /1文字消す/.test(a.run('padBox()')), '消すボタンは、言葉でも分かる'); key('2'); assert.deepStrictEqual([v('#gn'), v('#g')], ['2', '100']);
  a.run("padOn('g')"); key('7', '5'); assert.deepStrictEqual([v('#gn'), v('#g')], ['1.5', '75'], 'グラムを打てば、個数が合う');
  key('.', '.', '5'); assert.strictEqual(v('#g'), '75.5', '点は1つだけ'); key('9', '9', '9', '9'); assert(v('#g').length <= a.run('GLONG'));
  a.run("padOn('gn')"); key('0', '.', '3'); a.click('addfood');
  const e = a.json('getDay(TODAY()).foods[0]'); assert.strictEqual(e.g, 15); assert(a.run('amtFull(getDay(TODAY()).foods[0])').startsWith('0.3個'));
  a.run(`editFood('${e.id}')`); assert(/id="gn"[^>]*value="0.3"/.test(a.$('#sheet').innerHTML), '直す画面でも 0.3個 から始まる');
  a.run("foodSheet(2);foodDetail(FOODS.findIndex(f=>f[0]==='ビール'))"); a.click('szadd', { i: '1' }); assert.deepStrictEqual([v('#gn'), v('#g')], ['1', '500'], '500ml缶を押したら、500ml缶で数える');
  key('0', '.', '5'); assert.strictEqual(v('#g'), '250');
  // 並び(版179):下の段は 0(2ます)→ 点。右下は縦長の決定で、画面のいちばんのボタンと同じ道
  assert.deepStrictEqual(a.json('PADK').slice(-6), ['1', '2', '3', 'ok', '0', '.']); assert(/<button data-act="hgo" class="pkok">決定</.test(a.run('padBox()')));
  // 1食が半分の食品は、1つぶんに直して数える。個数だけの食品と、数え方の無い食品は、欄が1つ
  assert.strictEqual(a.json("numOne(['1/2缶',95],null)").one, 190); assert.strictEqual(a.run("numOne(['1個',100],{u:'個'})"), null);
  assert(!/inputmode="decimal"/.test(a.run("amountBox(['1個',50],false,50,null)")), 'iPhone のキーボードは出さない');
});
test('後ろの幕: シートがせり上がる途中に押しても閉じない。ボタンの「閉じる」は、いつでも閉じる', () => {
  const a = load({ guide: 1 }), open = () => a.run("document.body.classList.contains('open')");
  a.run('foodSheet(1)'); a.click('shade'); assert(open()); a.run('sheetAt-=LIMITS.slideMs+1'); a.click('shade'); assert(!open());
  a.run('foodSheet(1)'); a.click('close'); assert(!open());
});
test('さがす: 開いた時はカーソルを入れない(キーボードを出さない)。一覧は少しずつ出す', () => {
  const a = load({ guide: 1 }); a.run("var foc=0;$('#q').focus=()=>foc++"); a.run('foodSheet(1)');
  assert.strictEqual(a.run('foc'), 0); assert(/barDraw\(\);openSheet\(\)\}/.test(APPSRC));
  const n = () => (a.$('#flist').innerHTML.match(/data-act="pick"/g) || []).length; assert.strictEqual(n(), a.run('LIMITS.rowsFirst'));
  assert(a.run('fs.rest.length') > 1000, '残りは、流したときに出す'); a.$('#fend').insertAdjacentHTML = () => {}; a.run('foodMore()'); assert.strictEqual(a.run('fs.lim'), a.run('LIMITS.rowsFirst+LIMITS.rowsMore'));
  a.run('foodRows()'); assert.strictEqual(n(), a.run('fs.lim'), '描き直しても、出した所まで残る'); a.run("fs.q='さば';foodRows()"); assert(n() <= a.run('LIMITS.rowsFirst'));
});
test('まとめて入れる: 大きさと本数を話しても、本数どおりに読む', () => {
  const a = load({ guide: 1 }), r = q => a.json(`parseBulk(${JSON.stringify(q)},2).map(l=>[l.f&&l.f[0],l.g])`);
  for (const q of ['ビール350ml缶3本と500ml缶2本', 'ビールを350ml3本、500ml2本', 'ビール350mlを3本と500mlを2本飲んだ']) assert.deepStrictEqual(r(q), [['ビール', 1050], ['ビール', 1000]], q);
  assert.deepStrictEqual(r('ビール3本'), [['ビール', 1050]]); assert.deepStrictEqual(r('ビール2杯'), [['ビール', 800]]); assert.deepStrictEqual(r('赤ワイン1本'), [['赤ワイン', 750]]); assert.deepStrictEqual(r('赤ワイン2杯'), [['赤ワイン', 240]]);
  assert.deepStrictEqual(r('ビール350mlと200mlの牛乳'), [['ビール', 350], ['牛乳', 200]]); assert.deepStrictEqual(r('ビール350ml、いや500ml'), [['ビール', 500]]);
});
test('さがす: 食べた人の言葉で、材料より先に食べる物が出る', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(2)');
  const top = q => { a.run(`fs.q=${JSON.stringify(q)};foodRows()`); const h = a.$('#flist').innerHTML, m = /data-act="(pick|build)" data-id="([^"]*)"/.exec(h); return m && (m[1] === 'build' ? '◎' + m[2] : a.run(`FOODS[FID.indexOf('${m[2]}')][0]`)); };
  for (const [q, w] of [['餃子', 'ぎょうざ'], ['お茶漬け', 'お茶漬け'], ['春巻き', '春巻き'], ['ピザ', 'ピザ(1切れ)'], ['牛丼', '牛丼(並)'], ['焼きそば', '焼きそば'], ['コーヒー', 'コーヒー(ブラック)'], ['ホットケーキ', 'ホットケーキ'], ['ナン', 'ナン'], ['キウイ', 'キウイ'], ['ぶりの照り焼き', 'ぶり照り焼き'], ['団子', 'みたらし団子'],
    ['サラダ', '◎salad'], ['寿司', '◎sushi'], ['焼肉', '◎yakiniku'], ['焼き鳥', '◎yakitori'], ['刺身', '◎sashimi'], ['天ぷら', '◎tempura'], ['ラーメン', '◎ramen'], ['カレー', '◎curry'], ['パエリア', '◎paella'], ['野菜炒め', '◎itame'], ['とんかつ定食', '◎teishoku'], ['ポテトサラダ', 'ポテトサラダ'], ['キーマカレー', 'キーマカレー'], ['キムチ鍋', '◎nabe'], ['味噌ラーメン', 'みそラーメン']]) assert.strictEqual(top(q), w, q);
  // 「唐揚げ定食」は、ご飯・味噌汁・唐揚げが1つずつ入った所から。ご飯は減らせる
  top('唐揚げ定食'); a.click('build', { id: 'teishoku' }); assert.deepStrictEqual(a.json("Object.keys(fs.bld.n).filter(i=>fs.bld.n[i]).map(i=>fs.bld.b[4][i][0])"), ['ご飯', '味噌汁', '唐揚げ']);
  a.click('bldsub', { i: '0' }); a.click('bldadd', { i: '2' }); a.click('bldgo'); assert.strictEqual(a.json('getDay(cur).foods[0].n'), '定食(味噌汁・唐揚げ2)');
});
const seek1 = (a, q) => { a.run(`fs.q=${JSON.stringify(q)};foodRows()`); return [...a.$('#flist').innerHTML.matchAll(/data-act="pick" data-id="([^"]*)"/g)].map(m => a.run(`FOODS[FID.indexOf('${m[1]}')][0]`)); };
test('さがす: ふだんの言い方・お正月の料理で、食べる物が先頭に出る(言いかえの表)', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(2)');
  for (const [q, w] of Object.entries({ 'ペヤング': 'ペヤング ソースやきそば(まるか食品)', 'うまかっちゃん': '袋麺(乾燥重量)', 'そば': 'かけそば', '蕎麦': 'かけそば', 'うどん': 'かけうどん', '年越しうどん': 'かけうどん', 'ゆで玉子': 'ゆで卵', '茹で玉子': 'ゆで卵', 'えび天ぷら': 'えび天(1本)', 'きな粉餅': '安倍川もち', 'きなこもち': '安倍川もち',
    '黒豆': '黒豆煮', '雑煮': 'お雑煮', 'すまし雑煮': 'お雑煮', '関東雑煮': 'お雑煮', 'おひたし': 'ほうれん草のおひたし', 'ほうれん草のおひたし': 'ほうれん草のおひたし', 'ねぎま': '焼き鳥ねぎま・塩(1本)', 'ポテトフライ': 'フライドポテト', 'ハーゲンダッツ': 'アイスクリーム', 'たい焼き': 'たい焼き', 'たいやき': 'たい焼き', '鯛焼き': 'たい焼き' })) assert.strictEqual(seek1(a, q)[0], w, q);
  assert.deepStrictEqual(seek1(a, 'ごまめ'), ['田作り(素材)'], '「まめ → 豆」で、たまご豆腐に当てない');
  assert(!seek1(a, 'ハーゲンダッツ バニラ').some(n => /エッセル|トップバリュ/.test(n)) && seek1(a, 'ハーゲンダッツ バニラ')[0] === 'アイスクリーム');
  assert(seek1(a, 'おでん ちくわ').some(n => /^おでん ちくわ\(/.test(n)), '打った名前そのものの商品は残す');
  // 乾いた麺・生の麺は、食べる料理より後ろ
  for (const [q, dish] of [['そば', 'ざるそば'], ['蕎麦', '天ぷらそば'], ['うどん', 'きつねうどん']]) { a.run('fs.lim=9999'); const all = a.json(`rankFoods(${JSON.stringify(q)},matchCtx(2)).map(x=>x.f[0])`), dry = all.findIndex(n => /^(そば|うどん)\((乾|生)\)$/.test(n)); assert(all.indexOf(dish) >= 0 && dry > all.indexOf(dish), q); }
  // 言いかえた先の品は、1食の量がある(100g が1食に見えない)
  assert.deepStrictEqual(a.json("['ペヤング','うまかっちゃん'].filter(w=>!unitOf(rankFoods(w,matchCtx(2))[0].f))"), []);
});
test('さがす: 0件のときだけ、量の言葉を外す・言葉を分けてさがし直す', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(2)'); const how = () => a.json(`(x=>[x.how,x.parts||null])(seekFoods(allFoods().map((f,i)=>[f,i]),fs.q))`), note = k => a.$('#flist').innerHTML.includes(a.run(`phr(t('food.search.${k}'))`));
  for (const [q, w] of Object.entries({ '天丼大盛り': '天丼', '天丼 大盛り': '天丼', '天丼特盛': '天丼', '大盛りごはん': 'ごはん(白米)', 'ご飯大盛り': 'ごはん(白米)', '生ビール中ジョッキ': 'ビール', 'ビール ジョッキ': 'ビール' })) { assert.strictEqual(seek1(a, q)[0], w, q); assert.strictEqual(how()[0], 'amt', q); assert(note('amt'), q); }
  assert.strictEqual(seek1(a, '牛丼並')[0], '牛丼(並)');
  for (const [q, w] of Object.entries({ 'おにぎり鮭': 'おにぎり 鮭', 'おにぎり梅': 'おにぎり 梅', 'おにぎり昆布': 'おにぎり 昆布' })) { assert.strictEqual(seek1(a, q)[0], w, q); assert.strictEqual(how()[0], 'cut', q); assert(note('cut'), q); }
  for (const q of ['セブン おにぎり 鮭', 'セブンおにぎり鮭']) assert(/しゃけ\(セブン-イレブン\)/.test(seek1(a, q)[0]), q);
  // その名前の物が無ければ、それぞれの食品と、まとめて入れる入口。見つからなかった言葉には、残す
  const both = seek1(a, 'かにうどん'); assert(both.includes('かけうどん') && both.some(n => /かに/.test(n)) && a.$('#flist').innerHTML.includes('data-act="bulkfrom"')); assert.strictEqual(a.run("foodFound('かにうどん')"), false);
  a.run("fs.cat='dish'"); assert(seek1(a, 'かにうどん').every(n => a.run(`FOODS.find(f=>f[0]===${JSON.stringify(n)})[1]`) === 'dish')); a.run("fs.cat='all'");
  // 店の名前は、食品と並べない。店を外して当たった物(その店の物ではない)は、見つからなかった言葉にも残す
  assert.strictEqual(seek1(a, 'ファミマ おにぎり 鮭')[0], 'おにぎり 鮭'); assert.strictEqual(a.run("foodFound('ファミマ おにぎり 鮭')"), false); assert.strictEqual(a.run("foodFound('おにぎり鮭')"), true, '画面で見つかる言葉は、見つからなかった言葉に残さない');
  // 店を言っていないのに会社の商品だけが当たったら、それぞれの食品を先に。商品はその後ろに残す
  const cs = seek1(a, 'コーヒー砂糖'); assert.deepStrictEqual(cs.slice(0, 2), ['コーヒー(ブラック)', '砂糖']); assert(cs.some(n => /豆乳飲料/.test(n)));
  assert.strictEqual(seek1(a, '生うどん')[0], 'うどん(生)', '生と言ったら、生の麺を後ろにしない'); assert.deepStrictEqual(seek1(a, 'うどん湯'), [], '後ろの1字を、途中に入っているだけの物に当てない');
  // もう出ている言葉はそのまま。知らない言葉は、無理に当てない
  for (const q of ['牛丼', 'おにぎり 鮭', 'ラーメン']) { seek1(a, q); assert.deepStrictEqual(how(), ['', null], q); assert(!note('amt') && !note('cut'), q); }
  for (const q of ['なぞの汁', 'ぬぬぬうどん', 'オニカマス']) assert.deepStrictEqual(seek1(a, q), [], q);
});
test('まとめて入れる: 「うどん1玉」「そば200g」は麺、「うどん」は食べる料理', () => {
  const a = load({ guide: 1 }), r = q => a.json(`parseBulk(${JSON.stringify(q)},2).map(l=>[l.f[0],l.g])`);
  assert.deepStrictEqual(r('うどん1玉'), [['うどん(ゆで)', 230]]); assert.deepStrictEqual(r('うどん2玉'), [['うどん(ゆで)', 460]]); assert.deepStrictEqual(r('そば200g'), [['そば(ゆで)', 200]]);
  assert.strictEqual(r('茹でそば')[0][0], 'そば(ゆで)'); assert.strictEqual(r('茹でうどん')[0][0], 'うどん(ゆで)'); assert.strictEqual(r('うどん')[0][0], 'かけうどん'); assert.strictEqual(r('うどん1杯')[0][0], 'かけうどん');
});
test('動くブロッコZ: こまは元(build_icons.py と iconsim.html)と同じ。押すとダッシュ、続けて5回でプンプン。さわらないと描くのをやめる。絵は、右上のブロミーと左下のZの1人ずつ', () => {
  require('child_process').execFileSync('node', [path.join(__dirname, '..', 'tools', 'build_run.js'), '--check'], { stdio: 'pipe' });
  const a = load({ guide: 1 }), Z = a.json('ZRUN'), n = Z.art.split('~').length - 1;
  for (const k of ['run', 'stand', 'mad', 'call', 'good', 'joy', 'sad', ...a.json('ZJOYS')]) assert(Z[k].length >= 2 && Z[k].every(f => f.length === n && f.every(Number.isFinite)), k);
  a.run(`var RAF=[],NOW=1e12,oldQ=document.querySelector.bind(document);Date.now=()=>NOW;innerHeight=700;requestAnimationFrame=f=>{RAF.push(f);return 1};
    var UP={innerHTML:'',dataset:{k:'joy'},getBoundingClientRect:()=>({top:10,bottom:60})};document.querySelector=q=>q==='#view .zline .logo'?UP:q==='#view .coach .logo'?null:oldQ(q);$('#sheet').inert=true;zOn=false;zS=[null,null];zx=null;zSeen=0;var step=ms=>{NOW+=ms;const L=RAF;RAF=[];L.forEach(f=>f())}`);
  assert.deepStrictEqual((a.view().match(/data-who="[^"]+"/g) || []), ['data-who="mi"', 'data-who="z"'], '1画面に、同じキャラは1人');
  a.run("UP.dataset.k='call';zWake();step(0);step(40)"); assert.strictEqual(a.run('zS[1].k'), 'call'); assert(/<mask/.test(a.run('UP.innerHTML')) && a.run('UP.innerHTML').includes('id="zline"') && !/~|NaN|undefined/.test(a.run('UP.innerHTML')));
  a.run("UP.dataset.k='joy';step(40)");
  // 3食そろった時のおどり:印(joy:1)の付いた物を、n 回ずつ順に回す。どれも星が出て、形がくずれない
  assert(a.json('ZJOYS').length >= 6 && a.json('ZJOYS').every(k => a.run(`ZMODE['${k}'].n>0&&!!ZRUN[ZMODE['${k}'].pose]`)), 'おどりは6種より多く、形と回数がある');
  a.run("var SEEN={};for(let i=0;i<3600;i++){zSeen=NOW;step(33);SEEN[zS[1].k]=1;if(/NaN|undefined|~/.test(UP.innerHTML))SEEN.bad=1;if(!UP.innerHTML.includes('var(--gold)'))SEEN.nostar=1}zSeen=0");
  assert.deepStrictEqual(Object.keys(a.json('SEEN')).sort(), a.json('ZJOYS').sort(), '全部のおどりが順に出る');
  a.run("UP.dataset.k='good';zWake();step(40)");
  a.run('zPoke();step(40)'); assert.strictEqual(a.run('zS[1].k'), 'dash'); a.run('for(let i=0;i<50;i++)step(33)'); assert.strictEqual(a.run('zS[1].k'), 'good', 'ダッシュは短い間だけで、元の姿にもどる');
  a.run('NOW+=4000;for(let i=0;i<5;i++){NOW+=200;zPoke()}step(40)'); assert.strictEqual(a.run('zS[1].k'), 'mad', '3秒に5回でプンプン'); assert(!/~|NaN|undefined/.test(a.run('UP.innerHTML')));
  a.run('zPoke();step(40)'); assert.strictEqual(a.run('zS[1].k'), 'mad', 'プンプンの途中で押しても、切らない');
  a.run('for(let i=0;i<60;i++)step(33)'); assert.strictEqual(a.run('zS[1].k'), 'good', 'プンプンも、元の姿にもどる');
  a.run('for(let i=0;i<3000&&RAF.length;i++)step(33)'); assert.deepStrictEqual(a.json('[zOn,RAF.length]'), [false, 0], '1分ほどで休む');
  a.run('zWake(false);step(33)'); assert.strictEqual(a.run('zOn'), false, '画面を作り直しただけでは、起きない');
  a.run('zWake();step(33)'); assert.strictEqual(a.run('zOn'), true);
  a.run("$('#sheet').inert=false;step(33)"); assert.strictEqual(a.run('zOn'), false, '窓を開いている間は描かない');
  // 左下のブロッコZ:ジョグ→(ダッシュか一息)→ジョグ…を、ずっとくり返す。さわらないと、立った形で休む
  a.run("UP.dataset={k:'stand',who:'z'};$('#sheet').inert=true;zx=null;zJ=null;zOn=false;zS=[null,null];RAF=[];zWake();var LOG=[];for(let i=0;i<4000;i++){zSeen=NOW;step(33);const k=zS[1].k;if(LOG[LOG.length-1]!==k)LOG.push(k)}");
  { const L = a.json('LOG'); assert(L[0] === 'jog' && L.length > 12 && L.every((k, i) => i % 2 ? k === 'dash' || k === 'stand' : k === 'jog') && L.includes('dash'), L.join()); }
  a.run('NOW+=45001;step(33)'); assert.strictEqual(a.run('zS[1].k'), 'stand'); a.run('for(let i=0;i<14;i++)step(33)'); assert.strictEqual(a.run('zOn'), false);
  a.run('zPoke();step(40)'); assert.strictEqual(a.run('zS[1].k'), 'dash'); a.run('for(let i=0;i<45;i++)step(33)'); assert.strictEqual(a.run('zS[1].k'), 'jog', '押した後は、ジョグにもどる');
  a.run("UP.dataset={k:'stand',who:'toku'};zJ=null;for(let i=0;i<200;i++)step(33)"); assert.strictEqual(a.run('zS[1].k'), 'stand', 'トックリーは走らない');
  a.run("$('#sheet').inert=true;UP=null;zPoke();step(33)"); assert.deepStrictEqual(a.json('[zOn,RAF.length]'), [false, 0], '絵が出ない画面で押しても、こわれない');
  a.run("matchMedia=()=>({matches:true});zx=null;zOn=false;RAF=[];zWake();zPoke()"); assert.deepStrictEqual(a.json('[zx,zOn,RAF.length]'), [null, false, 0], '動きを減らす設定では、動かない');
});
test('一覧の「＋」: 量の画面を通らずに、書いてある量のまま1回で入る', () => {
  const a = load({ guide: 1 }); a.run("foodSheet(1);fs.q='納豆';foodRows()"); const id = a.run("FID[FOODS.findIndex(f=>f[0]==='納豆')]");
  assert(a.$('#flist').innerHTML.includes(`data-act="qadd" data-id="${id}"`)); a.click('qadd', { id });
  assert.deepStrictEqual(a.json('getDay(cur).foods.map(f=>[f.n,f.g,f.m,f.fid])'), [['納豆', 45, 1, id]]); assert.strictEqual(a.run('fs.q'), '', '打った言葉を消して、次を打てる');
  a.run("fs.sort=IX.p;foodRows()"); assert(!a.$('#flist').innerHTML.includes('data-act="qadd"'), '100gあたりで並べているときは出さない');
  // 下の主なボタンは、×の横にも出る。画面を足したら HGO にも足す
  const H = a.json('HGO'), src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), acts = [...src.matchAll(/class="go [^>]*data-act="([a-z]+)"/g)].map(m => m[1]).concat([...src.matchAll(/setFoot\(st,'.','([a-z]+)'/g)].map(m => m[1]));
  assert.deepStrictEqual(acts.filter(x => !H[x] && !['papply', 'termsok', 'wnext', 'wstart', 'wid', 'cshare', 'update', 'aiparse', 'snsstep', 'cstart', 'snsprosave'].includes(x)), []); // cstart は「みんな」の画面の中のボタン(窓ではない)。snsprosave は、見出しの右に自分の「保存して戻る」を持つ
});
test('具のある料理: おでんをさがすと具を選べて、押した数だけ入り、1品の記録になる', () => {
  const a = load({ guide: 1 }), B = a.json('BUILDS'), html = () => a.$('#fbody').innerHTML, q = x => { a.run(`foodSheet(2);fs.q=${JSON.stringify(x)};foodRows()`); return a.$('#flist').innerHTML; };
  for (const w of ['おでん', '鍋', '味噌汁', 'みそしる', '豚汁', 'すきやき', 'しゃぶしゃぶ', 'オデン']) assert(/^<button class="pick bldp" data-act="build"/.test(q(w)), w);
  for (const w of ['卵', '鍋焼きうどん', 'お']) assert(!q(w).includes('data-act="build"'), w);
  assert(!q('おでん').includes('おでんのもと'), '料理の素は、食べた物ではない'); assert(q('おでんのもと').includes('おでんのもと'), '名前でさがせば出る');
  a.click('build', { id: 'oden' }); assert(html().includes('disabled')); assert(!html().includes('<input'), 'キーボードを出さない');
  const at = n => B[0][4].findIndex(p => p[0] === n), tap = (n, k = 1) => { while (k--) a.click('bldadd', { i: String(at(n)) }); };
  tap('大根', 3); tap('卵'); tap('もち巾着'); a.click('bldsub', { i: String(at('大根')) }); a.click('bldgo');
  const f = a.json('getDay(cur).foods'); assert.strictEqual(f.length, 1); assert.strictEqual(f[0].n, 'おでん(大根2・卵・もち巾着)'); assert.strictEqual(f[0].m, 2); assert.strictEqual(f[0].g, 250);
  const kc = a.run("[['jp-1337',160],['jp-0153',50],['jp-1247',15],['jp-0319',25]].reduce((s,[i,g])=>s+foodOf(i)[IX.kcal+FV]*g/100,0)"); assert(Math.abs(f[0].v[0] * 2.5 - kc) < .05, 'カロリーは具の足し算');
  assert(q('おでん').includes('大根2'), '次からは、同じ中身を1回で入れられる');
  // みそ汁は、だしと味噌がはじめから入る。具の名前には出さない。長い名前は40字まで
  a.run("foodSheet(0);fs.q='みそ汁';foodRows()"); a.click('build', { id: 'miso' }); const M = B.find(b => b[0] === 'miso'); assert(html().includes('だし・味噌'));
  M[4].forEach((p, i) => { if (!p[3]) a.click('bldadd', { i: String(i) }); }); a.click('bldgo');
  const m = a.json('getDay(cur).foods').pop(); assert(m.n.length <= 40 && /ほか\)$/.test(m.n), m.n); assert(m.g > 162); assert(!/だし|味噌・/.test(m.n));
  assert.deepStrictEqual(B.flatMap(b => b[4].flatMap(p => p[2].map(x => x[0]))).filter(id => a.run(`foodOf('${id}')==null`)), []);
});
test('AIにまかせる: 見つからない物とカロリーだけの画面から、名前と個数を「AI待ち」で残せる。あとから個数を直せる', () => {
  const a = load({ guide: 1 }), asks = () => a.json("(getDay(cur).notes||[]).filter(n=>n.ask!=null).map(n=>[n.text,n.ask])"), html = () => a.$('#fbody').innerHTML;
  const fill = (n, q) => a.run(`$('#aq-n').value=${JSON.stringify(n)};$('#aq').value=${JSON.stringify(q)}`); // 試験の画面は、作った欄の値を持たないので入れる
  a.run("food(0,ideal(),{m:1});foodSheet(0);fs.q=' 八つ橋 '"); a.click('nfask'); assert.strictEqual(asks().length, 0, '個数を聞くまでは、まだ入れない');
  assert(html().includes('value="八つ橋"') && html().includes('id="aq"') && html().includes('data-u="粒"') && html().includes('data-act="pad"'));
  fill('八つ橋', '1'); a.click('pad', { k: '3' }); assert.strictEqual(a.run("$('#aq').value"), '3', '最初の1字は、前の数と入れかわる');
  a.click('asku', { u: '枚' }); a.click('askok'); assert.deepStrictEqual(asks(), [['八つ橋 3枚', 0]]);
  a.run("foodSheet(2);roughForm('八つ橋')"); assert(html().includes('data-act="roughask"'));
  a.run("$('#rg-n').value='  '"); a.click('roughask'); assert(html().includes('id="rg-n"'), '空では進まない');
  a.run("$('#rg-n').value='団子2本'"); a.click('roughask'); assert(html().includes('value="団子"') && html().includes('id="aq-u">本<'), '名前に書いた数を読む');
  fill('団子', ''); a.click('askok'); assert.deepStrictEqual(asks()[1], ['団子', 2], '数が空なら、名前だけ'); assert(a.view().includes('団子'));
  const id = a.run("getDay(cur).notes.find(n=>n.text==='団子').id"); a.click('askedit', { id }); fill('団子', '0.5'); a.click('asku', { u: 'g' }); a.click('asku', { u: '本' }); a.click('askok');
  assert.deepStrictEqual(asks(), [['八つ橋 3枚', 0], ['団子 0.5本', 2]], '同じ1件を直す');
  a.click('askedit', { id }); assert(html().includes('value="0.5"')); a.click('askbulk'); assert(html().includes('id="bulk"'));
  a.click('askedit', { id }); a.run(`getDay(cur).notes.find(n=>n.id==='${id}').done=true`); fill('べつ', '1'); a.click('askok'); assert.deepStrictEqual(asks()[1][0], '団子 0.5本', 'AIが済ませたあとは書きかえない');
  assert.deepStrictEqual(a.json("['ビール 500ml','ピルクル400','2個','ビタミンC 2粒','パン 1.5袋'].map(askSplit)").map(x => [x.n, x.q, x.u]), [['ビール', '500', 'ml'], ['ピルクル400', '1', '個'], ['2個', '1', '個'], ['ビタミンC', '2', '粒'], ['パン', '1.5', '袋']]);
  a.run("foodSheet(0);fs.bulk={text:'',lines:[{}]};roughForm('x',0)"); assert(!html().includes('roughask'), '読み取りの途中の1行には出さない');
});

test('一本化: 上限と決め打ちの数は LIMITS に理由つきで置く', () => {
  const body = APPSRC.match(/^const LIMITS=\{\n([\s\S]*?)^\};/m)[1];
  const items = body.split('\n').filter(l => /^\s+\w+:/.test(l));
  assert(items.length > 25);
  assert.deepStrictEqual(items.filter(l => !/\/\/ .+/.test(l)), [], '1行ごとに理由を書く');
  const rest = APPSRC.replace(body, '');
  assert.deepStrictEqual(rest.split('\n').filter(l => /(TEXTMAX|LINEMAX|CHATMAX|SETMAX|SETITEMS|AISEEN|CMMAX|PLANMAX|PARTLY|FLOWN|CLOUDKEEP)\s*=\s*\d/.test(l)
    || /\*1\.05\*|\/60\*1\.05|\[300,500,800\]|-60\)|,20000\)|one\((960|320)\)/.test(l)).map(l => l.slice(0, 100)), []);
});

test('一本化: 日ごとの行(今日と履歴)は dayLine と dayRow の1か所で作り、同じ日は同じ数と色になる', () => {
  assert.strictEqual((APPSRC.match(/class="hrow"/g) || []).length, 1, '行の形は dayRow の1か所');
  const a = load({ guide: 1 });
  a.run('food(0,ideal(),{m:0});food(1,ideal().map(x=>x*1.6),{m:0});food(2,ideal().map(x=>x*.7),{m:1});food(3,vec({kcal:100}),{m:0});exr(1,300);exr(4,200);rest(5);food(5,ideal(),{m:0});plan(2,500);S.span=7');
  const rows = html => Object.fromEntries([...html.matchAll(/<button class="hrow" data-act="goto" data-k="([^"]+)">([\s\S]*?)<\/button>/g)].map(m => [m[1], [...m[2].matchAll(/<b class="num" style="color:([^"]+)">([^<]*)<\/b>/g)].map(x => x.slice(1)).join()]));
  const now = rows(a.view()), hist = (a.run("tab='history'"), rows(a.view()));
  assert.strictEqual(Object.keys(now).length, 7); assert.strictEqual(Object.keys(hist).length, 14);
  for (const k of Object.keys(now)) { assert(now[k], k); assert.strictEqual(now[k], hist[k], k); }
  assert(new Set(Object.values(now).map(x => x.split(',')[0])).size >= 4, '範囲内・多め・少なめ・灰色が全部ある');
  // 1か所にしたので、くらべるだけでは気づけない所:おやすみの色、予定の分だけ右へ動く帯、棒の右の端
  // 帯は、その日に出ていた目安(dayRanges)の所。予定の分も右へ動く
  const row = x => a.run(`dayRow({k:day(5),food:true,rest:false,st:'ok',net:2100,lo:2000,hi:2400,ex:0,eat:2100,...${JSON.stringify(x)}},4000,{head:'',sub:''})`), band = h => +h.match(/class="band" style="left:([\d.]+)%/)[1];
  assert(!/color:var\(--(ok|over|low)\)/.test(row({ rest: true, st: 'rest', eat: 3000 })) && /color:var\(--over\)/.test(row({ st: 'over', eat: 3000 })), 'おやすみの日は灰色');
  assert.strictEqual(band(row({ lo: 2400, hi: 2800 })) - band(row({})), 10); assert.strictEqual(a.run('Math.round(lineTop({ex:0,hi:2900}))'), 3190);
  assert.strictEqual(a.run("(v=>v.lo-targets()[0][0])(dayVerdict(day(2),k=>[targets()[0][0]+planUp(k),9999]))"), 500, '予定の分');
});
test('一本化: 栄養素の不足・多めの線は LIMITS の1か所。変えると、とるとよいものと3行のまとめが両方変わる', () => {
  assert.deepStrictEqual(APPSRC.split('\n').filter(l => /[<>]\s*\w+\s*\*\s*(0?\.9|1\.05)\b/.test(l)).map(l => l.slice(0, 100)), []);
  const a = load({ guide: 1 });
  a.run('S.pins=[IX.fe];for(let k=1;k<7;k++)food(k,ideal().map((x,i)=>i===IX.fe?targets()[i][0]*.85:i===IX.salt?targets()[i][1]*1.1:x),{m:0});cur=day(1);S.span=7');
  const look = () => a.json('(()=>{const V=viewStats(),A=advise(V);return [A.tips.some(x=>x.i===IX.fe),A.over.some(x=>x[0]===IX.salt),sum3()[1][1]]})()');
  const [low, high, care] = look();
  assert(low && high && care.includes(a.run('N[IX.salt][1]')), care);
  a.run('LIMITS.overLine=1.2'); const b = look();
  assert(b[0] && !b[1] && b[2].includes(a.run('N[IX.fe][1]')), b[2]);
  a.run('LIMITS.shortLine=.8'); const c = look();
  assert(!c[0] && !c[1] && c[2] === a.run("t('hist.care.none')"), c[2]);
});
test('一本化: 運動の目安を数える日は goalDays の1か所。おやすみと、はじめての記録より前は数えない', () => {
  assert.strictEqual((APPSRC.match(/foods\.length\|\|S\.days\[\w+\]\.ex\.length\)\.sort\(\)\[0\]/g) || []).length, 1, 'はじめて記録した日をさがすのは1か所');
  assert.strictEqual((APPSRC.match(/\bgoalDays\(/g) || []).length, 3, '作る所と、読む所2つ(今日の画面・wkStat)');
  const a = load({ guide: 1 }), week = 'goalDays([0,1,2,3,4,5,6].map(day),day(0))';
  assert.strictEqual(a.run(week), 1, '記録が無くても、終わりの日は数える');
  a.run('exr(3,100)'); assert.strictEqual(a.run(week), 4);
  a.run('rest(1)'); assert.strictEqual(a.run(week), 3); assert.strictEqual(a.run('wkStat(0).gd'), 3);
  a.run('rest(0)'); assert.strictEqual(a.run(week), 2, '終わりの日でも、おやすみなら数えない');
});
test('一本化: ふつうのメモかを見分けるのは isMemo の1か所(おやすみ・予定・食べなかった・日記をよける)', () => {
  assert.strictEqual((APPSRC.match(/\.skip==null/g) || []).length, 1);
  const a = load({ guide: 1 });
  assert.deepStrictEqual(a.json("[{},{rest:true},{plan:300},{skip:0},{post:'m0'},{re:'day',ai:true},{chat:true}].map(x=>isMemo({id:'a',text:'x',...x}))"), [true, false, false, false, false, false, false]);
});
test('一本化: 文の中の数字は LIMITS から差しこむ。数を変えると文も変わり、表の文には数を書かない', () => {
  const a = load({ guide: 1 }), W = a.json('WORDS');
  for (const [k, re] of [['settings.kcalBand', /200/], ['pace.note', /7,?200|3,?300/], ['settings.span.days', /30|90/], ['burn.basis', /4/], ['burn.avg', /4/], ['burn.needWeight', /2/], ['burn.howto', /2週間|2\+/],
    ['hist.narashi.note', /30/], ['hist.mets.note', /(^|[^2])3(メッツ| METs)/], ['hist.mets.over3', /3/], ['settings.exRate.example', /300/], ['settings.exRate.exampleNone', /300/]])
    assert.deepStrictEqual(W[k].filter(x => re.test(x)), [], k);
  assert.deepStrictEqual(a.json('[LIMITS.burnDays%7,LIMITS.burnMin%7]'), [0, 0], '「○週間」と出すので、7で割り切れる数にする');
  a.run('S.weights={[TODAY()]:80};S.goalW=70');
  const settings = () => (a.run("tab='goals'"), plain(a.view()));
  assert(settings().includes('この数字の±200') && (a.click('paceopen'), plain(a.sheet()).includes('体重1kgを約7,200kcalとして')));
  a.run('LIMITS.kcalBand=150;LIMITS.kcalPerKg=7700');
  assert(settings().includes('この数字の±150') && (a.click('paceopen'), plain(a.sheet()).includes('体重1kgを約7,700kcalとして')));
  assert.deepStrictEqual(a.json('targets()[IX.kcal]'), [2144 - 150, 2144 + 150], '目安の幅も同じ数から');
  // 体重のグラフの日数、3メッツの線:計算の側も同じ数を読む
  a.run("S.weights={[day(40)]:71,[day(60)]:72,[day(0)]:70};S.hideW=false"); const pts = n => (a.run(`wRange=${n};weightCard()`).match(/<circle/g) || []).length;
  assert.deepStrictEqual([pts(90), pts(61), pts(60), pts(40)], [3, 3, 2, 0], 'ちょうど端の日も入る');
  a.run("S.days={};exr(0,100,{mets:3,min:60});exr(1,100,{mets:2.9,min:60})"); const mid = n => (a.run(`LIMITS.metsMid=${n};exMetsRow()[1]`).match(/以上は ([\d.]+) です/) || [])[1];
  assert.deepStrictEqual([mid(3), mid(3.1), mid(2.9)], ['3.0', '0.0', undefined], 'ちょうど3メッツは入り、2.9は入らない。全部が入れば、分けて書かない');
});

test('一本化: アプリと受け口で同じでないといけない決めごと', () => {
  const ts = fs.readFileSync(path.join(__dirname, '..', 'server', 'mcp.ts'), 'utf8');
  const build = fs.readFileSync(path.join(__dirname, '..', 'tools', 'build_foods.js'), 'utf8');
  const a = load();
  const lit = (src, name) => vm.runInNewContext('(' + src.match(new RegExp('\\bconst [^;\\n]*?\\b' + name + '(?:: [^=]+)? = (\\[[^\\]]*\\]|\\{.*?\\}(?=;)|/.*?/(?=[,;]))'))[1] + ')');
  const same = (x, y, msg) => assert.strictEqual(JSON.stringify(x), JSON.stringify(y), msg);
  // 食事の名前と順番
  same(a.json('MEALS'), lit(ts, 'MEALS'), '食事の名前');
  assert.strictEqual(lit(ts, 'MEAL_EN').length, a.json('MEALS').length);
  same(lit(ts, 'MEAL_EN'), ['breakfast', 'lunch', 'dinner', 'snack']);
  same(a.json('MEALS'), require('../tools/build_foods.js').MEALNAMES, 'build_foods の食事の名前(ui.csv の term.meal)');
  const pin = +build.match(/const PINMAX = (\d+)/)[1];
  assert.strictEqual(a.run('PINMAX'), pin, 'いつも見る項目の数');
  // 投稿の場所と時刻の形
  assert.strictEqual(a.run('SLOTRE.source'), lit(ts, 'SLOT').source);
  assert.strictEqual(a.run('ATRE.source'), ts.match(/\bAT = \/(.*?)\/;/)[1].replace(/\//g, '\\/'));
  // 反応の鍵
  same(a.json('FEELS.map(f=>f[0])'), Object.keys(lit(ts, 'FEELS')), '気持ちの鍵');
  // 数
  const L = lit(ts, 'LIMITS');
  for (const [k, v] of Object.entries(L)) same(a.json('LIMITS.' + k), v, 'LIMITS.' + k);
  same(a.json('EXRATES'), lit(ts, 'EXRATES'), '差し引く割合');
  const bare = ts.split('\n').filter(l => !/^const (LIMITS|EXRATES) =/.test(l)).join('\n');
  assert(!/(kg|kc|k|m) [<>]=? (20|300|1440|10000)\b|Math\.min\(5000|\.length > 400|maxLength: (20|400)\b|(by|name), (20|40)\)|maximum: (300|1440|5000|10000)\b|1 to 400/.test(bare), '受け口に数を直書きしない');
  // 記録の番号の頭
  for (const p of ['hk-', 'w-']) { assert(APPSRC.includes("m['" + p + "'+k]"), p); assert(ts.includes('"' + p + '" + d'), p); }
  // 受け口が読む設定は、アプリが送っている
  const sent = a.json('Object.keys(settingsOut())');
  const read = [...new Set([...ts.matchAll(/(?<![\w.$])s\.([a-zA-Z]\w*)\b(?!\()/g)].map(m => m[1]))];
  assert(read.includes('targets') && read.length >= 5, String(read));
  same(read.filter(k => !sent.includes(k)), [], '受け口が読むのに、送っていない設定');
  // 食べた量の数を100gあたりに直す丸め方。AIの答えを貼っても、AIが書きこんでも、同じ数になる
  const per = ts.match(/x == null \? null : (Math\.round\(x \* 100 \/ g \* 100\) \/ 100)/); assert(per, '受け口の丸め方');
  for (const [x, g] of [[123, 37], [7.7, 210], [0.05, 460], [400, 180]]) same(a.json(`aiParse('{"foods":[{"name":"そば","g":${g},"kcal":${x}}]}').foods[0].v[IX.kcal]`), vm.runInNewContext(per[1], { x, g }), `${x}/${g}`);
});
test('はじめに: 画面を作る関数は、記録を変えない。「出している」の印は render が付ける', () => {
  const a = load(); a.run('S.guide=0'); const was = a.run('JSON.stringify(S)');
  a.run('vWelcome()'); assert.strictEqual(a.run('JSON.stringify(S)'), was); a.run('render()'); assert.strictEqual(a.run('S.guide'), 2);
});

test('色: 画像カードは :root の変数だけを使う', () => {
  const rootCss = HTML.match(/:root\{([\s\S]*?)\n\}/)[1];
  const vars = Object.fromEntries([...rootCss.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2].toUpperCase()]));
  const a = load(); a.run(cardSeed); a.run('S.weights={[TODAY()]:66.6}');
  const used = a.json(`[...new Set(cardLayout(cardData(TODAY(),Object.assign(cardDefault(),{weight:true})),${measure},0).ops.map(o=>o.color).filter(Boolean))]`);
  assert(used.includes('food') && used.includes('move'), String(used));
  assert.strictEqual(used.filter(c => !vars[c]).join(), '', ':root に無い色');
  assert.strictEqual((APPSRC.match(/'#[0-9A-Fa-f]{6}'/g) || []).join(), '', 'プログラムに色を直接書かない');
});

test('アイコン: 試す道具(iconsim.html)と元(build_icons.py)の、体の決まった点が同じ', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'tools', f), 'utf8'), py = read('build_icons.py'), sim = read('iconsim.html');
  const nums = x => (x.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const pick = (src, re) => { const m = src.match(re); assert(m, String(re)); return nums(m[1]); };
  for (const [a, b] of [[/SHIFT = \[(.*?)\]/, /SHIFT, NECK = \((.*?)\), \(/], [/NECK = \[(.*?)\]/, /SHIFT, NECK = \(.*?\), \((.*?)\)/],
    [/STEM = \[(.*?)\];/, /STEM = \[(.*?)\]\n/], [/FLO = \[(.*?)\], LOW/, /FLO = \[(.*?)\]\n/], [/LOW = \[(.*?)\];/, /LOW = \[(.*?)\]\n/]])
    assert.deepStrictEqual(pick(py, b), pick(sim, a), String(a));
});

test('ロゴ: アプリの中のロゴと logo.svg は、元(build_icons.py)と同じ', () => {
  require('child_process').execFileSync('python3', [path.join(__dirname, '..', 'tools', 'build_icons.py'), '--check'], { stdio: 'pipe' });
  const a = load();
  assert(a.view().includes('<svg class="logo"'), 'はじめの案内にロゴ');
  a.run("tab='settings'");
  assert(/class="about"><svg class="logo"/.test(a.view()), '設定にロゴ');
  a.run(cardSeed);
  assert.strictEqual(a.json(`cardLayout(cardData(TODAY(),cardDefault()),${measure},0).ops.filter(o=>o.op==='logo').length`), 1);
  assert(!/<polygon/.test(APPSRC.split('\n').filter(l => !l.startsWith('const CHARA=')).join('\n')), 'ロゴの図形を手で書かない(CHARA=ほかのキャラクターの絵は別)');
  // 名前の Z は、いつも光の入った図形。元は build_icons.py の1か所
  const py = fs.readFileSync(path.join(__dirname, '..', 'tools', 'build_icons.py'), 'utf8'), z = ['Z_PATH', 'Z_GLINT'].map(n => py.match(new RegExp('^' + n + ' = "(.*)"', 'm'))[1]).join('');
  assert.strictEqual(a.json('LOGOZ').d, z);
  assert.strictEqual(a.json('LOGOZ').name, py.match(/^NAME_PATH = "(.*)"/m)[1]);
  assert.strictEqual(HTML.split(z).length, 2, 'Z の図形は1か所');
  a.run("tab='settings'"); assert(a.view().includes('<path d="' + z + '"'), '設定の名前の Z');
  assert(load().view().includes('<path d="' + z + '"'), 'はじめの案内の名前の Z');
  assert.strictEqual(a.json(`cardLayout(cardData(TODAY(),cardDefault()),${measure},0).ops.filter(o=>o.wm).length`), 1);
  assert(!fs.readFileSync(path.join(__dirname, '..', 'tools', 'broccoli.html'), 'utf8').includes(z.slice(0, 20)), 'アニメーションに図形の写しを置かない');
  const root = path.join(__dirname, '..'), icons = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8')).icons, sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const i of icons) {
    const png = fs.readFileSync(path.join(root, i.src));
    assert.strictEqual(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, i.sizes, i.src);
    assert(sw.includes(`'${i.src}'`), 'オフライン用の控えに ' + i.src);
  }
  assert(icons.filter(i => i.purpose === 'maskable').every(i => icons.every(o => o === i || o.src !== i.src)), '丸用は四角と別の画像');
});

test('言葉: おもな画面と確認の窓の文字が、見本と同じ', () => {
  const file = path.join(__dirname, 'fixtures', 'screens.txt');
  const now = require('./screens.js').snapshot(load);
  assert(!/^error: /m.test(now), (now.match(/^error: .*$/m) || [])[0]);
  if (process.env.UPDATE_SCREENS) fs.writeFileSync(file, now);
  const want = fs.readFileSync(file, 'utf8').split('\n'), got = now.split('\n'), i = got.findIndex((l, j) => l !== want[j]);
  if (i < 0 && got.length === want.length) return;
  const l = got[i] || '', w = want[i] || '';
  let at = 0;
  while (at < l.length && l[at] === w[at]) at++;
  assert.fail(`${i + 1}行目が見本と違います\n見本: …${w.slice(Math.max(0, at - 40), at + 80)}\n今  : …${l.slice(Math.max(0, at - 40), at + 80)}\n(わざと変えたときは UPDATE_SCREENS=1 node tests/run.js)`);
});

/* ===== 画面の言葉の辞書(データ/元/ui.csv → WORDS。呼ぶのは t(鍵)) ===== */
/* 鍵を組み立てて呼ぶ所は、ここに「前の部分」と「後ろに来るもの」を書く。書いていない組み立ては、テストが落ちる */
const KEYFAMILIES = {
  'settings.lv.': "['more','most']",
  'term.meal.': '[0,1,2,3]', 'grp.': 'GROUPS.map(g=>g[0])', 'cat.': 'Object.values(CAT).concat(CATS)', 'nut.': 'N.map(n=>n[0])', 'ex.': 'EXMET.map(e=>e[0]).concat(DIRECTK)',
  'exg.': "['walk','run','bike','water','gym','body','sport','life']", 'date.': "['full','md','d','slash','slashw','w']", 'date.w.': '[0,1,2,3,4,5,6]',
  'unit.': "['steps.one','steps.other']", 'ai.who.': "['claude','muse']", 'aitip.': "AITIPS.flatMap(k=>[k,k+'.say'])",
  'sns.demo.name.': 'SNSDEMO.people.map(p=>p[0])', 'sns.demo.bio.': 'SNSDEMO.people.map(p=>p[0])', 'sns.demo.say.': 'SNSDEMO.posts.map((p,i)=>i)', 'sns.gone.': "['mute','block','report','none']",
  'sns.face.': 'Object.keys(ZCAST)', // 右上の当番の名前
  'cheer.yay.': "DAYSTEPS.flatMap(n=>[n+'.soft',n+'.hard'])", 'cheer.say.': "DAYSTEPS.flatMap(n=>[n+'.soft',n+'.hard'])", 'cheer.grow.': "['soft','hard']",
};
const literalKeys = () => [...APPSRC.matchAll(/(?<![\w$.])t\(\s*'([\w.]+)'\s*[,)]/g)].map(m => m[1]);
const builtKeys = () => [...APPSRC.matchAll(/(?<![\w$.])t\(\s*'([\w.]+\.)'\+/g)].map(m => m[1]);
test('言葉: 欠けが無い(コードが呼ぶ鍵は、全部が表にある)', () => {
  const a = load(), words = a.json('WORDS'), has = k => k in words || k + '.other' in words;
  assert.deepStrictEqual(literalKeys().filter(k => !has(k)), [], '表に無い鍵');
  const odd = APPSRC.split('\n').filter(l => !/^function t\(|^const fmtUnit=/.test(l) && /(?<![\w$.])t\((?!\s*'[\w.]+'\s*[,)]|\s*'[\w.]+\.'\+)/.test(l));
  assert.deepStrictEqual(odd.map(l => l.slice(0, 100)), [], "t() の鍵は 't(\\'a.b\\')' か、決まった前の部分 + の形で書く");
  assert.deepStrictEqual([...new Set(builtKeys())].filter(p => !(p in KEYFAMILIES)), [], '組み立てる鍵は KEYFAMILIES に書く');
  for (const [prefix, members] of Object.entries(KEYFAMILIES))
    assert.deepStrictEqual(a.json(members).map(m => prefix + m).filter(k => !(k in words)), [], prefix);
});
test('言葉: 余りが無い(表の鍵は、全部使われている)', () => {
  const a = load(), used = new Set(literalKeys());
  for (const [prefix, members] of Object.entries(KEYFAMILIES)) for (const m of a.json(members)) used.add(prefix + m);
  assert.deepStrictEqual(Object.keys(a.json('WORDS')).filter(k => !used.has(k) && !used.has(k.replace(/\.(one|two|few|many|other)$/, ''))), []);
});
test('言葉: 差しこみ {…} は、日本語と英語で同じ。移した言葉には、全部に英語がある', () => {
  const words = load().json('WORDS'), ph = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join();
  assert.deepStrictEqual(Object.entries(words).filter(([, [ja, en]]) => en && ph(ja) !== ph(en)).map(x => x[0]), []);
  assert.deepStrictEqual(Object.entries(words).filter(([, [, en]]) => !en || /[\u3041-\u30ff\u4e00-\u9fff]/.test(en)).map(x => x[0]), []);
});
test('言葉: 手書きの日本語が増えていない(上限は tests/fixtures/ja-baseline.txt)', () => {
  const file = path.join(__dirname, 'fixtures', 'ja-baseline.txt');
  const max = +fs.readFileSync(file, 'utf8'), now = require('../tools/ja_count.js').count(HTML).length;
  assert(now <= max, `手書きの日本語が ${now - max} か所増えました(${max} → ${now})。画面の言葉は データ/元/ui.csv に足して t() で呼びます`);
  assert(now >= max, `手書きの日本語が ${max - now} か所減りました。${path.relative(path.join(__dirname, '..'), file)} を ${now} にしてください(次に増やさないため)`);
});
test('言葉: 数え方は、注記と生成ブロックを数えず、文字列と HTML の日本語を数える', () => {
  const { count } = require('../tools/ja_count.js');
  const html = '<style>/* 注 */ a::after{content:"印"}</style><nav>今日</nav><script>\n// 注\n/* 注 */\n// ▼表から作る:X\nconst X="表";\n// ▲表から作る:X\nconst a=`<b title="題">${x?\'中\':/[注]/}字</b>`,b="one"/2;\n</script>';
  assert.deepStrictEqual(count(html).map(x => x[2]).sort(), ['中', '今日', '印', '字', '題'].sort());
});
test('言葉: 書き出し・AIに渡す文・取り込みの中身は、見本(tests/fixtures/exports.txt)と 1 字も違わない', () => {
  const file = path.join(__dirname, 'fixtures', 'exports.txt'), now = require('./exports.js')(load);
  if (process.env.UPDATE_EXPORTS) fs.writeFileSync(file, now);
  const want = fs.readFileSync(file, 'utf8').split('\n'), got = now.split('\n');
  const i = got.findIndex((l, k) => l !== want[k]);
  assert(i < 0 && got.length === want.length, `${i + 1}行目が見本と違います\n見本: ${want[i]}\n今  : ${got[i]}\n(わざと変えたときは UPDATE_EXPORTS=1 node tests/run.js)`);
});
test('言葉: HTML に直接書いた題名は、辞書の app.title と同じ。下の切り替えは、HTML に言葉を持たない', () => {
  const a = load(), title = a.run("t('app.title',{app:APPNAME,sub:t('app.sub')})"), desc = a.run("t('app.desc')"), meta = k => HTML.match(new RegExp(`(?:name|property)="${k}" content="([^"]*)"`))[1];
  assert.deepStrictEqual([HTML.match(/<title>(.*?)<\/title>/)[1], meta('og:title'), meta('description'), meta('og:description')], [title, title, desc, desc]);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8')).description, desc);
  assert(!/[\u3041-\u30ff\u4e00-\u9fff]/.test(HTML.match(/<nav>([\s\S]*?)<\/nav>/)[1]));
});
test('言葉: t は差しこみ、数の形、英語が空なら日本語、知らない鍵は鍵のまま', () => {
  const a = load();
  a.run("WORDS['x.a']=['{n}と{n}と{m}','']; WORDS['x.p.one']=['{n}個','{n} item']; WORDS['x.p.other']=['{n}個','{n} items']");
  assert.strictEqual(a.run("t('x.a',{n:1,m:'$&'})"), '1と1と$&');
  assert.strictEqual(a.run("t('x.a',{n:2},'en')"), '2と2と{m}');
  assert.deepStrictEqual(a.json("[t('x.p',{n:1,count:1},'en'),t('x.p',{n:2,count:2},'en'),t('x.p',{n:1,count:1})]"), ['1 item', '2 items', '1個']);
  assert.strictEqual(a.run("t('x.none')"), 'x.none');
  assert.deepStrictEqual(a.json("[t('term.meal.0'),t('term.meal.0',null,'en')]"), ['朝食', 'Breakfast']);
});
test('言葉: 英語で出すと、移した言葉は英語になる(切りかえは画面に無い)', () => {
  const a = load(undefined, undefined, undefined, 'en');
  assert.deepStrictEqual(a.json('[MEALS[0],WORD.over,catName(CAT.dish),N[IX.p][1],EX[2][0],DIRECT[5],label(TODAY()),stepsTxt(1),stepsTxt(1234)]'),
    ['Breakfast', 'High', 'Dishes', 'Protein', 'Jogging', 'Pedometer', 'Sun, 3/15', '1 step', '1,234 steps']);
  a.run("S.guide=1; food(0,ideal(),{m:0})");
  const v = a.view(), food = (a.run('foodSheet(1)'), a.$('#fbody').innerHTML);
  assert(v.includes('Breakfast') && v.includes('Protein') && !v.includes('たんぱく質</span>'), '今日の画面');
  assert(food.includes('>Dishes</button>') && !food.includes('>料理</button>'), '分類のボタン');
  require('./screens.js').snapshot((s, e, sc) => load(s, e, sc, 'en')); // 英語でも、どの画面も止まらずに開ける
  assert(!load().run('typeof KARADA_LANG!=="undefined"'), 'ふつうに開くと日本語');
});
test('言葉: t という名前は、辞書を引く関数だけに使う', () => {
  const out = require('child_process').execFileSync(process.execPath, ['--expose-internals', path.join(__dirname, '..', 'tools', 'check_t.js')], { encoding: 'utf8' });
  assert.deepStrictEqual(JSON.parse(out), [], 't という名前の変数がある');
});

test('入力: 数にならないほど大きい数と、自分の食品のマイナスは入れない', () => {
  const a = load({ guide: 1 });
  assert(Number.isNaN(a.run("pf('1e999')")) && Number.isNaN(a.run("pf('Infinity')")));
  a.change({ id: '', value: '1e999', dataset: { t: '1', j: '0' } });
  assert.deepStrictEqual(a.json('S.my'), {}, '目標に無限大');
  for (const [kcal, per] of [['-1', ''], ['20000', ''], ['1e307', '0.001']]) {
    a.run('foodSheet(0);newFoodForm(null)'); a.$('#nf-n').value = 'x'; a.$('#nf-0').value = kcal; a.$('#nf-per').value = per; a.click('savefood'); a.run('closeSheet()');
    assert(a.json('S.myFoods').every(r => r[1] >= 0 && r[1] <= 1e9), `${kcal}/${per}: ${a.json('S.myFoods.map(r=>r[1])')}`);
  }
});
test('入力: 目標の欄は 10000 まで。こえたら、理由を出して元の値に戻す', () => {
  const a = load({ guide: 1 }), max = a.run('LIMITS.targetMax');
  assert(a.json('targets()').flat().every(v => v == null || v < max / 2), '初めの値は、上限よりずっと小さい');
  for (const [i, v] of [[0, '22000'], [1, '10001'], [1, '-1'], [1, 'abc'], [0, '0'], [0, '']]) {
    const el = Object.assign(element(), { value: v, dataset: { t: String(i), j: '1' } });
    a.handlers.change.forEach(f => f({ target: el })); // 欄そのものを渡す(アプリが値を書き直すため)
    assert.deepStrictEqual(a.json('S.my'), {}, `${i}: ${v}`);
    assert.strictEqual(el.value, a.json('targets()')[i][1], '元の値に戻る');
    assert(el._bad && el._bad.textContent.includes('10000'), '欄の下に理由が出る');
  }
  a.change({ id: '', value: '10000', dataset: { t: '0', j: '0' } });
  assert.deepStrictEqual(a.json('S.my[0]'), [10000, 10000], '片方を合わせるときも、上限をこえない');
  a.run("useSettings({course:'std',my:{0:[2000,22000],1:[90,1e9]}},null)");
  assert.deepStrictEqual(a.json('S.my'), { 0: [2000, 2400], 1: [90, null] }, '同期と読み込みでも、幅の外の数は入れない');
});
test('入力: 自分の食品の栄養素も、上限をこえたら理由を出して保存しない', () => {
  const a = load({ guide: 1 }), max = a.run('LIMITS.nutMax');
  assert(a.run('FOODS.reduce((m,f)=>f.slice(FV).reduce((x,v)=>Math.max(x,v||0),m),0)') < max, '表の食品は、どれも入る');
  const put = v => { a.run('foodSheet(0);newFoodForm(null)'); a.$('#nf-n').value = 'x'; a.$('#nf-0').value = '100'; a.$('#nf-per').value = ''; a.$('#nf-1').value = v; a.click('savefood'); };
  put(String(max + 1)); assert.strictEqual(a.run('S.myFoods.length'), 0); assert(a.$('#nf-1')._bad.textContent.includes(String(max)));
  put(String(max)); assert.strictEqual(a.run('S.myFoods[0][2]'), max);
});
test('一本化: 端末の保存を読む所は readStored の1か所。使っていない関数や変数が無い', () => {
  const code = APPSRC.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.strictEqual((code.match(/localStorage\.getItem\((KEY|CKEY|key)\)/g) || []).join(), 'localStorage.getItem(key)');
  const names = new Set([...code.matchAll(/(?:const|let|function|,)\s*([A-Za-z_$][\w$]*)\s*(?:=(?!=)|\()/g)].map(m => m[1])), count = {};
  for (const w of HTML.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/ .*$/gm, '').match(/[A-Za-z_$][\w$]*/g)) count[w] = (count[w] || 0) + 1;
  assert.deepStrictEqual([...names].filter(n => count[n] === 1), []);
});
test('食品を決める: 店の名前と品を続けて言う・打つ。大きさは、公式の数字がある品に替える', () => {
  const a = load({ guide: 1 }), one = s => a.json('parseBulk(' + JSON.stringify(s) + ',0).map(l=>l.f?l.f[0]+" "+l.g:"(なし)")').join(' + ');
  for (const [s, want] of Object.entries({
    'すき家の牛丼': '牛丼 並盛(すき家) 100', 'すき家の牛丼大盛': '牛丼 大盛(すき家) 100', 'すき家の牛丼特盛': '牛丼 特盛(すき家) 100', '松屋の牛めし小盛': '牛めし 小盛(松屋) 100',
    'セブンのツナマヨおにぎり': '手巻おにぎり ツナマヨネーズ(セブン-イレブン) 100', 'ローソンの肉まん': '肉まん(ローソン) 100',
    '牛丼': '牛丼(並) 384', '家でカレー': 'カレーライス 460', '定食': '(なし)',
  })) assert.strictEqual(one(s), want, s);
  for (const [q, want] of [['セブンのおにぎり', '手巻おにぎり'], ['ローソンのサンドイッチ', 'サンド(ローソン)'], ['ファミマのおでん', 'おでん 大根(ファミリーマート)'], ['すき家', '牛丼 並盛(すき家)']]) {
    a.run('foodSheet(0);fs.q=' + JSON.stringify(q) + ';foodRows()'); assert(a.$('#flist').innerHTML.includes(want), q);
  }
});
test('入力: 食品の量は 5000g まで(足すときも直すときも)', () => {
  const a = load({ guide: 1 });
  a.run('foodSheet(0);foodDetail(0)'); a.$('#g').value = '99999999'; a.click('addfood');
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0);
  a.$('#g').value = '5000'; a.click('addfood'); a.run('closeSheet()');
  assert.strictEqual(a.run('getDay(TODAY()).foods[0].g'), 5000);
  a.run('editFood(getDay(TODAY()).foods[0].id)'); a.$('#g').value = '5001'; a.click('upfood');
  assert.strictEqual(a.run('getDay(TODAY()).foods[0].g'), 5000);
});
test('入力: 運動の時間は1日ぶんまで。自分で打った運動の名前も40字まで', () => {
  const a = load({ guide: 1 });
  a.run('exSheet();exDetail(0)'); a.$('#min').value = '99999'; a.click('addex');
  a.$('#dk').value = '100'; a.$('#dm').value = '99999'; a.click('adddirect');
  assert.strictEqual(a.run('getDay(TODAY()).ex.length'), 0);
  a.run('closeSheet();exSheet()'); a.$('#dk').value = '100'; a.$('#dm').value = '1440'; a.$('#dn').value = 'あ'.repeat(99); a.click('adddirect');
  assert.strictEqual(a.run('getDay(TODAY()).ex.length'), 0, '長すぎる名前は切らずに、理由を出して止める'); a.$('#dn').value = 'あ'.repeat(40); a.click('adddirect');
  assert.strictEqual(a.run('getDay(TODAY()).ex[0].n.length'), 40);
  a.run('editEx(getDay(TODAY()).ex[0].id)'); a.$('#em').value = '2000'; a.$('#ek').value = '50'; a.click('upex');
  assert.strictEqual(a.run('getDay(TODAY()).ex[0].min'), 1440);
});
test('読み込み: 欄の幅の外の設定は入れない(とても大きい span で画面が固まらない)', () => {
  const a = load({ guide: 1 });
  assert.deepStrictEqual(a.json("(c=>[c.span,c.kcal,c.exGoal,c.weight])(cleanState({days:{},span:1e8,kcal:-5000,exGoal:-1,weight:-3}))"), [2, 2144, 300, 67]);
  assert.deepStrictEqual(a.json("(c=>[c.span,c.kcal,c.exGoal,c.weight])(cleanState({days:{},span:7,kcal:800,exGoal:0,weight:300}))"), [7, 800, 0, 300]);
});
test('読み込み: 暦に無い日の体重とヘルスケアは入れない', () => {
  const a = load({ guide: 1 });
  const c = a.json("cleanState({days:{},weights:{'2026-13-45':60,'2026-02-30':60,'2026-02-28':60},hk:{'2026-13-45':{steps:1}},hkDone:{'2026-13-45':1}})");
  assert.deepStrictEqual([c.weights, c.hk, c.hkDone], [{ '2026-02-28': 60 }, {}, {}]);
});
test('読み込み: 名前の無い自分の食品は入れず、カロリーの無いものは「null」と出さない', () => {
  const a = load({ guide: 1 });
  assert.deepStrictEqual(a.json("cleanState({days:{},myFoods:[1,[null],[''],['a']]}).myFoods.map(f=>f[0])"), ['a']);
  a.run("S.myFoods=cleanState({days:{},myFoods:[['a']]}).myFoods;foodSheet(0);fs.cat=CAT.mine;foodList()");
  clean(a.els['#flist'].innerHTML, 'マイ食品');
});
test('体重: サーバーと読み込みからも、20〜300kgの外は入れない', () => {
  const a = load({ guide: 1 });
  a.run("putLocal('w-2026-03-01',{day:'2026-03-01',kind:'weight',data:{kg:1e9}});putLocal('w-2026-03-02',{day:'2026-03-02',kind:'weight',data:{kg:64}})");
  assert.deepStrictEqual(a.json('S.weights'), { '2026-03-02': 64 });
  assert.deepStrictEqual(a.json("cleanState({days:{},weights:{'2026-03-01':5,'2026-03-02':301,'2026-03-03':20}}).weights"), { '2026-03-03': 20 });
});

test('見た目: 切れ目の無い長い名前や細い画面でも、横にはみ出さない決まりがある', () => {
  // 実際の幅は内蔵ブラウザで測る(テストのやり方.md)。ここでは消されないことだけを見る
  const css = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert(/\.sh-b\{[^}]*overflow-wrap:anywhere/.test(css), 'シートの中の長い名前');
  assert(/\.wkl\{[^}]*minmax\(0,1fr\)[^}]*white-space:nowrap/.test(css) && /max-width:359px\)\{\.wkl:not\(\[style\]\) span:nth-child\(odd\)\{visibility:hidden/.test(css), '週の目もり');
  assert(/\n\.link\{[^}]*min-width:40px/.test(css), '短い言葉の押す所');
});

/* ===== 今日のまとめ:大きい数字は「食べた量」と「何%」、その下に「あと何kcal」、棒は1本(経緯 2026-12-28) ===== */
const heroOf = a => { const v = a.view(); return v.slice(v.indexOf('class="hero"'), v.indexOf('class="card move-card"')); };
test('今日: 大きい数字は食べた量と%。その下に、上限まであと何kcalか。食べた+あと=食べられる量になる', () => {
  for (const [kcal, pct, head] of [[500, 21, 'あと 1844 kcal 食べられます'], [2000, 85, 'ちょうどよい範囲です。あと 344 kcal 食べられます'], [2600, 111, '目安より 256 kcal 多めです。']]) {
    const a = load({ guide: 1 });
    a.run(`food(0,vec({kcal:${kcal}}))`);
    const card = heroOf(a), text = plain(card);
    for (const s of [`食べた${kcal}`, '/ 2344 kcal', pct + '%', head]) assert(text.replace(/\s/g, '').includes(s.replace(/\s/g, '')), s + ' / ' + text);
    assert.strictEqual((card.match(/class="bar[ "]/g) || []).length, 1);
    assert(card.includes('class="band"') && (card.match(/<u /g) || []).length === 2, '目安の位置');
    assert(!a.view().includes('class="ring"') && !text.includes('運動の分'), '運動が無いときは、足す分を出さない');
  }
});
test('今日: 運動の分は「食べられる量」に足し、棒の帯も同じだけ右へ動く。「数字を隠す」では数字を出さない', () => {
  const a = load({ guide: 1 }), nums = () => { const t = heroOf(a); return [+t.match(/<p class="rem"><b class="num">(\d+)/)[1], +t.match(/class="of num">\/ (\d+)/)[1], +t.match(/class="rem-left">[\s\S]*?class="num"[^>]*>(\d+)/)[1]]; };
  const band = () => +heroOf(a).match(/class="band" style="left:([\d.]+)%/)[1] * Math.max(nums()[1] * 1.15, nums()[0]) / 100;
  a.run("food(0,vec({kcal:2000}))"); const lo = band();
  a.run("exr(0,300)");
  assert.deepStrictEqual(nums(), [2000, 2644, 644]); assert(Math.abs(band() - lo - 300) < 1, '帯は300だけ右'); assert(plain(heroOf(a)).includes('運動の分'));
  a.run('S.exRate=50'); assert.deepStrictEqual(nums(), [2000, 2494, 494]);
  a.run('S.exRate=0'); assert.deepStrictEqual(nums(), [2000, 2344, 344]);
  a.run('S.exRate=100;S.hideK=true');
  assert(!/\d{3}/.test(textOf(heroOf(a).replace(/<div class="mtd">[\s\S]*?<span class="tx">[\s\S]*?(?=<div class="why"|<button class="why"|<button class="wtop"|<p)/, ''))) && heroOf(a).replace(/<div class="mtd">[\s\S]*?<span class="tx">[\s\S]*?(?=<div class="why"|<button class="why"|<button class="wtop"|<p)/, '').includes('class="band"'), textOf(heroOf(a).replace(/<div class="mtd">[\s\S]*?<span class="tx">[\s\S]*?(?=<div class="why"|<button class="why"|<button class="wtop"|<p)/, '')));
});
test('今日: 食べた物の行に、量の横で栄養素を3つ出す。いつも見る項目(★)の順で、データが無い物は書かない', () => {
  const a = load({ guide: 1 }), row = () => plain(a.view().match(/<div class="item fd[\s\S]*?class="mbtn"/)[0]).replace(/\s/g, '');
  a.run("food(0,vec({kcal:100,p:2.14,f:0,c:18.6}))"); const g = a.run('getDay(TODAY()).foods[0].g'), v = x => a.run(`(x=>x>=1?r0(x):r1(x))(${x}*${g}/100)`);
  assert(row().includes(`たんぱく質${v(2.14)}g脂質0g炭水化物${v(18.6)}g`), row()); assert.strictEqual(row().split('kcal').length, 2, 'カロリーは右に1回だけ');
  a.run("getDay(TODAY()).foods[0].v[IX.f]=null"); assert(!row().includes('脂質'), row());
  a.run("S.pins=[0,IX.c,IX.p]"); assert(/炭水化物.*たんぱく質/.test(row()), row());
});
test('今日の運動: すすめる量は、多くても1日の目安まで。前の日までの足りない分を、1日に集めない', () => {
  for (const span of [2, 3, 7]) for (const done of [0, 100, 300, 900]) {
    const a = load({ guide: 1 }); a.run(`S.exGoal=300;S.span=${span};for(let i=0;i<7;i++)food(i,vec({kcal:1500}));${done ? `exr(0,${done})` : ''}`);
    const now = a.run('exRoom(300*S.span,totals(getDay(TODAY())).ex)'); assert.strictEqual(now, Math.max(0, 300 - done), span + '日 ' + done);
    const t = plain(a.view()).replace(/\s/g, ''), said = (t.match(/今日はあと(\d+)kcal/) || [])[1]; // 数日の合計で届いている日(900 のとき)は、何も足りない
    if (now) assert.strictEqual(+said, now, span + '日 ' + done); else assert.strictEqual(said, undefined);
  }
  const a = load(); a.run('S.weight=60'); const m = a.run('walkMin(300)'), k = a.run("exKcal(EXMET.find(e=>e[0]==='walk_brisk')[1],walkMin(300))");
  assert(k >= 300 && a.run(`exKcal(EXMET.find(e=>e[0]==='walk_brisk')[1],${m - 5})`) < 300, '早歩きの分は、5分きざみで足りる所');
});

/* ===== 食べなかった(経緯 2026-12-25) ===== */
test('食べなかった: 押したときだけ付き、元に戻せる。開いて閉じるだけでは付かない。間食には出ない', () => {
  const a = load({ guide: 1 });
  let v = a.view();
  assert.strictEqual((v.match(/data-act="skip"/g) || []).length, 3);
  a.click('food', { m: '0' }); a.click('close'); a.click('skip', { m: '3' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).notes||[]'), []);
  a.click('skip', { m: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).notes'), [{ id: 'skip-2026-03-15-m0', text: '朝食は食べていません', skip: 0 }]);
  v = a.view();
  assert(plain(v).includes('食べなかった') && plain(v).includes('元に戻す') && !v.includes('AIからのコメント'));
  a.click('skip', { m: '0' });
  assert.deepStrictEqual(a.json('getDay(TODAY()).notes'), []);
  a.run('cur=shift(TODAY(),1)'); a.click('skip', { m: '0' });
  assert(!a.run('(getDay(cur).notes||[]).length'), '先の日には付けない');
});
test('食べなかった: 3食がそろった日は、少なくても付け忘れにしない。平均・カレンダー・日の並びも同じ', () => {
  const a = load({ guide: 1 });
  a.run("S.span=2; food(1,vec({kcal:600}),{m:2}); food(0,ideal(),{m:0})");
  const state = () => a.json('[counted(day(1),targets()[0][0]),win().length,forgot(day(1),600,targets()[0][0]),wkStat(0).n]');
  assert.deepStrictEqual(state(), [false, 1, true, 1]); // 週の1日は今日
  a.run('cur=day(1)'); a.click('skip', { m: '0' });
  assert.deepStrictEqual(state().slice(0, 1), [false]); // 昼がまだ分からない
  a.click('skip', { m: '1' });
  a.run('cur=TODAY()');
  assert.deepStrictEqual(state(), [true, 2, false, 2]);
  assert(a.run("calCard()").includes('class="d num under"'), 'カレンダーは付け忘れでなく少なめ');
  assert(a.run("dayStrip(TODAY())").includes('class="full"'));
  // あとで食べ物を足せば、印は無いものとみる。消せば戻る
  a.run("food(1,vec({kcal:100}),{m:0,id:'x1'})");
  assert.strictEqual(a.run('skipped(day(1),0)'), false);
  a.run("rec(1).foods=rec(1).foods.filter(e=>e.id!=='x1')");
  assert.strictEqual(a.run('skipped(day(1),0)'), true);
});
test('食べなかった: 3食とも食べなかった日は、0kcalの日として数える。書き出しとAIに渡す文にも出る', () => {
  const a = load({ guide: 1 });
  a.run('cur=day(1)');
  for (const m of ['0', '1', '2']) a.click('skip', { m });
  assert.deepStrictEqual(a.json('[logged(day(1)),counted(day(1),targets()[0][0]),spanStats(7).ks.length]'), [true, true, 1]);
  a.run('cur=TODAY()'); for (const m of ['0', '1', '2']) a.click('skip', { m });
  assert.strictEqual(a.run('counted(TODAY(),targets()[0][0])'), true, '今日も、3食がそろえば数える');
  for (const code of ['aiText()', 'mdText(30)', 'csvText(30)']) assert(a.run(code).includes('食べなかった'), code);
  assert(!a.run('mdText(30)').includes('食べていません'), '同じことをメモとして2回出さない');
});
test('食べなかった: 同期と読み込みで残り、受け口も同じに数える(1食だけの印では、付け忘れのまま)', () => {
  const a = load({ guide: 1 });
  a.click('skip', { m: '1' });
  assert.deepStrictEqual(a.json('cleanState(JSON.parse(JSON.stringify(S))).days[TODAY()].notes'), a.json('S.days[TODAY()].notes'));
  const b = load({ guide: 1 });
  Object.entries(a.json('localEntries()')).forEach(([id, e]) => b.run(`putLocal(${JSON.stringify(id)},${JSON.stringify(e)})`));
  assert(b.run('skipped(TODAY(),1)'));
  assert.strictEqual(a.json("cleanNote({text:'t',skip:3}).skip ?? null"), null);
  const server = serverCounting();
  assert.strictEqual(server.counted(Object.values(a.json('localEntries()')), true, 1944, 100), false);
});

/* ===== 前の日の食事をまるごと(経緯 2026-12-25) ===== */
test('前の日の食事をまるごと: 食事の欄ごとに入り、元に戻せる。記録のある日には出ず、「食べなかった」の欄には入れない', () => {
  const a = load({ guide: 1 });
  assert(!a.view().includes('data-act="copyday"'), '前の日に記録が無ければ出ない');
  a.run("food(1,vec({kcal:400}),{m:0,id:'y0'}); food(1,vec({kcal:600}),{m:2,id:'y2',rough:true})");
  let v = a.view();
  assert(plain(v).includes('昨日の食事をまとめて入れる2品・1000kcal'), plain(v).slice(0, 400));
  a.click('copyday');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(e=>[e.m,e.rough===true])'), [[0, false], [2, true]]);
  assert.strictEqual(a.run('getDay(day(1)).foods.length'), 2);
  v = a.view();
  assert(plain(v).includes('2品を入れました元に戻す') && !v.includes('data-act="copyday"'));
  a.click('copyday');
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 2, '二重に入らない');
  a.click('uncopyday');
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 0);
  a.click('skip', { m: '2' }); a.click('copyday');
  assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(e=>e.m)'), [0]);
  a.run('cur=shift(TODAY(),1)');
  assert(!a.view().includes('data-act="copyday"'), '先の日には出ない');
});

/* ===== 量の欄は、入ったら全部選ぶ(経緯 2026-12-25) ===== */
test('量の欄: 入ると前の数字を選ぶ。ほかの欄では選ばない', () => {
  const a = load({ guide: 1 });
  let n = 0;
  const el = q => ({ matches: s => s.split(',').includes(q), select: () => n++, addEventListener() {}, removeEventListener() {} });
  for (const q of ['#g', '#min', '[data-bg]', '[data-si]']) a.focusin(el(q));
  assert.strictEqual(n, 4);
  a.focusin(el('#q'));
  assert.strictEqual(n, 4);
});

/* ===== さがす欄の「まとめて入れる」(経緯 2026-12-25) ===== */
test('さがす欄: 品がいくつも並んでいたら、言葉を持ったまま「まとめて入れる」へ。1品のときは出ない', () => {
  const a = load({ guide: 1 });
  a.click('food', { m: '0' });
  const q = v => { a.input({ id: 'q', value: v }); return a.$('#flist').innerHTML; };
  for (const v of ['ごはん', 'ごはん、', '鶏むね 皮なし', 'ないものないもの']) assert(!q(v).includes('data-act="bulkfrom"'), v);
  for (const v of ['ごはん、納豆', 'ごはん,納豆,卵', 'ごはんと味噌汁それから納豆']) assert(q(v).includes('data-act="bulkfrom"'), v);
  q('ごはん、納豆'); a.click('bulkfrom');
  assert.strictEqual(a.run('fs.bulk.text'), 'ごはん、納豆');
  assert.strictEqual(a.run('fs.bulk.lines.length'), 2);
  assert.strictEqual(a.run('getDay(cur).foods.length'), 0, '押しただけでは記録しない');
  assert.strictEqual(a.run('fs.q'), '');
});

/* ===== 長い名前を黙って切らない(経緯 2026-12-25) ===== */
test('長さの上限: 欄は打つ手を止めず、こえたまま保存すると理由を出して、保存しない(黙って切らない)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const id of ['sn', 'bulk', 'ptx', 'padd', 'ctx', 'rg-n', 'dn']) assert(!new RegExp(`id="${id}"[^>]*maxlength`).test(html), id);
  const a = load({ guide: 1 }), long = 'あ'.repeat(41);
  a.run("food(0,vec({kcal:100}),{m:0,id:'f1'}); S.sets=[]");
  a.click('saveset', { m: '0' });
  assert(a.$('#fbody').innerHTML.includes('data-max="40"'));
  a.input({ id: 'sn', value: long }); a.click('setsave');
  assert.strictEqual(a.run('S.sets.length'), 0);
  assert(a.$('#smsg').textContent.startsWith('40字までです'));
  a.input({ id: 'sn', value: 'い'.repeat(40) }); a.click('setsave');
  assert.deepStrictEqual(a.json('S.sets.map(s=>s.n)'), ['い'.repeat(40)]);
  a.run(`foodSheet(0); setOpen(null); fs.set.n='${long}'; fs.set.items=[{n:'卵',g:50,v:vec({kcal:1})}]; setSave()`);
  assert.strictEqual(a.run('S.sets.length'), 1);
  assert(a.$('#smsg').textContent.startsWith('40字までです'));
  a.run(`exSheet(); exsOpen(null); xs.set.n='x'; xs.set.items=[{n:'${'う'.repeat(41)}',mets:null,min:null,kcal:5}]; exsSave()`);
  assert(a.$('#smsg').textContent.startsWith('40字までです'));
  a.run("foodSheet(0); roughForm()");
  a.$('#rg-n').value = 'え'.repeat(41); a.$('#rg-0').value = '100';
  assert.strictEqual(a.run('roughRead()'), null);
  a.input({ id: 'rg-n', value: 'え'.repeat(41), dataset: { max: '40' } });
  assert.strictEqual(a.$('#rg-n-c').textContent, '41/40字', '字数の所は数だけ(理由の文は、欄の下に1回だけ)');
  assert(a.$('#rg-n-c').classList.contains('over'), 'こえたことは色で知らせる');
});
test('セットに保存: 今日の食事の段から。その食事の物が入った形で、作る窓(修正と同じ窓)が開く。外して保存。記録は減らない。上限まで。終わると窓を閉じる', () => {
  const a = load({ guide: 1 }), max = a.run('LIMITS.setItems'), body = () => a.$('#fbody').innerHTML;
  a.run("for(let i=0;i<4;i++)food(0,vec({kcal:100+i}),{m:0,id:'s'+i,n:'品'+i});S.sets=[]");
  a.click('saveset', { m: '0' });
  assert.deepStrictEqual(a.json('fs.set.items.map(e=>e.n)'), ['品0', '品1', '品2', '品3']); assert.strictEqual(a.run('fs.set.n'), '朝食セット');
  assert.strictEqual(body().split('data-act="setrm"').length - 1, 4); assert(body().includes(tx(a, 'food.set.fromNote', { meal: '朝食' })) && body().includes('data-act="setadd"'));
  a.input({ id: 'sn', value: 'いつもの' }); a.click('setrm', { j: '0' }); a.click('setrm', { j: '0' });
  assert.strictEqual(a.$('#sn') && a.run('fs.set.n'), 'いつもの', '外しても、打った名前はそのまま');
  a.click('setsave'); assert.deepStrictEqual(a.json('S.sets.map(s=>[s.n,s.items.map(e=>e.n)])'), [['いつもの', ['品2', '品3']]]);
  assert.strictEqual(a.run('getDay(cur).foods.length'), 4, '記録は減らない');
  assert(!a.run("$('#sheet').classList.contains('show')") || a.run('!fs||!fs.set'), '今日の画面から開いた時は、終わると閉じる');
  // 全部外すと、保存しない
  a.click('saveset', { m: '0' }); for (let i = 0; i < 4; i++) a.click('setrm', { j: '0' });
  a.click('setsave'); assert.strictEqual(a.run('S.sets.length'), 1); assert.strictEqual(a.$('#smsg').textContent, tx(a, 'food.set.needFood'));
  // 上限より多い食事は、上限までを入れて、そう知らせる
  a.run(`for(let i=0;i<${max + 1};i++)food(0,vec({kcal:1}),{m:1,id:'t'+i})`);
  a.click('saveset', { m: '1' }); assert.strictEqual(a.run('fs.set.items.length'), max); assert(body().includes(tx(a, 'set.name.over', { n: max })));
  // 作る窓は1つ(古い「選ぶ窓」は無い)
  for (const w of ['saveSetSheet', 'savesetgo', 'sspick']) assert(!APPSRC.includes(w), w);
});
test('AI の印: 「AI推定」は、AI が書いた記録のうち、食品の番号(fid)の無い物だけ。AI が書いた記録の一覧と、まだ見ていない数は変えない', () => {
  const a = load({ guide: 1 });
  a.run("const d=mutDay();d.foods.push({id:'ai-t1',m:0,n:'表の卵',g:50,v:vec({kcal:150}),fid:FID[0]},{id:'ai-t2',m:0,n:'見積もりの丼',g:100,v:vec({kcal:600})},{id:'f-t3',m:0,n:'自分で入れた',g:100,v:vec({kcal:100})});save()");
  assert.deepStrictEqual(a.json("getDay(cur).foods.filter(e=>/t[123]$/.test(e.id)).map(e=>[isAI(e),aiGuess(e),aiTag(e)!==''])"), [[true, false, false], [true, true, true], [false, false, false]]);
  assert.strictEqual(a.run("aiDay(cur).filter(x=>/^ai-t/.test(x.e.id)).length"), 2, '設定の「AIが書いた記録」には、どちらも出る');
  assert.strictEqual(a.run("aiNew(cur).filter(i=>/^ai-t/.test(i)).length"), 2, 'まだ見ていない数にも、どちらも入る');
  const csv = a.run('csvText(30)').split('\n'), md = a.run('mdText(30)').split('\n'), word = tx(a, 'common.aiGuess');
  assert(!csv.find(l => l.includes('表の卵')).includes(word) && csv.find(l => l.includes('見積もりの丼')).includes(word), '書き出し(CSV)も同じ式');
  assert(!md.find(l => l.includes('表の卵')).includes(word) && md.find(l => l.includes('見積もりの丼')).includes(word), '書き出し(Markdown)も同じ式');
  assert.strictEqual((APPSRC.match(/common\.aiGuess'\)|export\.aiMark'\)/g) || []).length, 4, '札を出す所が増えたら、aiGuess(e) を通す');
  assert.strictEqual((APPSRC.match(/aiGuess\(e\)\?/g) || []).length, 4);
});
test('セットを作る窓: 「保存する」は1つだけ見せる。ふだんは下、キーボードの間は上。説明の文は、キーボードの間たたむ', () => {
  const a = load({ guide: 1 }), body = () => a.$('#fbody').innerHTML;
  a.run('foodSheet(0)'); a.click('newset');
  assert(/<button class="go f"[^>]*data-act="setsave" data-kbtop>/.test(body()), body().slice(-400)); assert(body().includes('<p class="note kbhide">'));
  assert(APPSRC.includes("const c='fbar'+(g?' act':'')+(g&&kbTop(g)?' kbtop':'')"), '帯は、写したボタンに data-kbtop があれば kbtop(テストの画面は、ボタンをさがせないので、式を見る)');
  assert(HTML.includes('body:not(.kb) .hgo.dup{display:none}') && HTML.includes('body.kb .fbar.kbtop{display:none}') && HTML.includes('body.kb .sh-b .go[data-kbtop],body.kb .sh-b .kbhide{display:none}'));
  assert(APPSRC.includes("(b.classList.contains('inbar')?' dup':'')"), '上のボタンは、帯が同じボタンを写している時だけ dup(版259から、どの画面でも)');
});
test('セットの入口: 札「セット」を押すと、作ったセットだけが並ぶ。押すと入る。直す・消す・作るもここ。0個の時は案内。行の部品は1つ', () => {
  const a = load({ guide: 1 }), list = () => a.$('#flist').innerHTML, body = () => a.$('#fbody').innerHTML;
  a.run("S.sets=[];foodSheet(1)");
  assert(body().includes('data-act="cat" data-c="set"'), '札がある'); assert(a.json('CATS')[1] === 'set' && tx(a, 'cat.set') === 'セット');
  assert(!body().includes('class="link" style="display:block;min-height:40px;margin-left:auto" data-act="newset"'), '小さい文字のリンクは、やめた');
  a.click('cat', { c: 'set' });
  assert(list().includes(tx(a, 'food.set.none')) && list().includes('data-act="newset"') && !list().includes('data-from="meal"'), list());
  assert(!list().includes('data-act="pick"') && !list().includes('data-act="qadd"'), '食品の行は出さない');
  // 空から作る:記録には入らない事を言う
  a.click('newset'); assert(body().includes(tx(a, 'food.set.note')) && a.run('fs.set.items.length') === 0);
  a.input({ id: 'sn', value: 'あさ' }); a.run("fs.set.items=[{n:'卵',g:50,v:vec({kcal:150})},{n:'パン',g:60,v:vec({kcal:250})}]"); a.click('setsave');
  assert.strictEqual(a.run('S.sets.length'), 1); assert.strictEqual(a.run('fs.cat'), 'set', '作った後は、同じ札にもどる');
  a.run("S.sets.push({id:'st-x',n:'よる',items:[{n:'肉',g:100,v:vec({kcal:200})}]});foodList()");
  assert.strictEqual(list().split('data-act="useset"').length - 1, 4, '名前と緑の「+」'); assert.strictEqual(list().split('data-act="editset"').length - 1, 2); assert.strictEqual(list().split('data-act="delset"').length - 1, 2);
  // 字を打つと、名前でしぼる
  a.run("fs.q='よる';foodRows()"); assert.strictEqual(list().split('data-act="useset"').length - 1, 2);
  a.run("fs.q='zzz';foodRows()"); assert(list().includes(tx(a, 'food.set.noHit'))); a.run("fs.q='';foodRows()");
  // 押すと入る
  a.click('useset', { id: a.run('S.sets[0].id') }); assert.deepStrictEqual(a.json('getDay(cur).foods.map(e=>[e.n,e.m])'), [['卵', 1], ['パン', 1]]);
  // 行を作る所は1つ
  assert.strictEqual(APPSRC.split('data-act="useset"').length - 1, 1); assert.strictEqual(APPSRC.split("dedit('editset'").length - 1, 1);
});
test('セットの入口: 2品より多く入れると「入れた◯品でセットを作る」がボタンで出る(一覧の上・確認の画面・セットの札)。押すと、入れた物が入った窓。やめても作っても、入れた物は残って、元の画面にもどる', () => {
  const a = load({ guide: 1 }), mk = () => a.$('#fmk').innerHTML, body = () => a.$('#fbody').innerHTML;
  a.run("S.sets=[];foodSheet(1)"); assert.strictEqual(mk(), '');
  a.run("addCopies([{n:'ラーメン',g:500,v:vec({kcal:90})}],1)"); assert.strictEqual(mk(), '', '1品では出さない');
  a.run("addCopies([{n:'ぎょうざ',g:120,v:vec({kcal:200})}],1)");
  assert(mk().includes('class="mkset"') && mk().includes('data-act="newset" data-from="meal"') && plain(mk()).includes(plain(tx(a, 'food.set.fromMeal', { meal: '昼食', n: 2 }))), mk());
  a.run('mealOpen()'); assert(body().includes('data-from="meal"'), '確認の画面にも出る'); a.click('back');
  a.click('cat', { c: 'set' }); assert(a.$('#flist').innerHTML.includes('data-from="meal"') && mk() === '', '札の中では、下の1つだけ'); a.click('cat', { c: 'all' }); assert(mk() !== '');
  // 押す → 入れた物が入った窓。名前は初めから入っている
  a.click('newset', { from: 'meal' });
  assert.deepStrictEqual(a.json('fs.set.items.map(e=>[e.n,e.g])'), [['ラーメン', 500], ['ぎょうざ', 120]]); assert.strictEqual(a.run('fs.set.n'), '昼食セット');
  assert(body().includes('ラーメン') && body().includes('ぎょうざ') && body().includes('data-act="setadd"') && body().split('data-act="setrm"').length - 1 === 2);
  // やめる → 元の一覧。入れた物は残る
  a.click('back'); assert.strictEqual(a.run('S.sets.length'), 0); assert.strictEqual(a.run('getDay(cur).foods.length'), 2); assert(a.run('fs.set===null&&fs.added.length===2') && mk() !== '');
  // 作る → 元の一覧。入れた物は残る。記録は変わらない
  a.click('newset', { from: 'meal' }); a.click('setrm', { j: '1' }); a.click('setsave');
  assert.deepStrictEqual(a.json('S.sets.map(s=>[s.n,s.items.map(e=>e.n)])'), [['昼食セット', ['ラーメン']]]);
  assert.deepStrictEqual(a.json('getDay(cur).foods.map(e=>e.n)'), ['ラーメン', 'ぎょうざ']); assert(a.run('fs.set===null&&fs.added.length===2'));
  // 出す線は1か所
  assert.strictEqual(a.run('SETFROM'), 2); assert.strictEqual(APPSRC.split('data-from="meal"').length - 1, 1);
});
test('長さの上限: 日記とひとことは、こえた文を切って保存せず、残したまま知らせる', () => {
  const a = load({ guide: 1 });
  a.run('chatSheet()'); a.$('#ctx').value = 'あ'.repeat(a.run('TEXTMAX') + 1); a.run('saveChat()');
  assert.strictEqual(a.run('chatsOf(TODAY()).length'), 0);
  assert(a.$('#pnote').textContent.includes('字までです'));
  a.run("closeSheet(); postSheet('m0')"); a.$('#ptx').value = 'あ'.repeat(a.run('TEXTMAX') + 1); a.run('savePost()');
  assert(!a.run("postOf(TODAY(),'m0')"));
});
test('長さの上限: まとめて入れるは、こえた品を捨てずに次に出す。AIの返事の長い名前は、短くしたと言う', () => {
  const a = load({ guide: 1 }), max = a.run('LIMITS.bulkLines');
  a.run(`foodSheet(0); fs.bulk={text:'',lines:parseBulk(Array(${max + 3}).fill('ごはん 100g').join('、'),0)}`);
  a.run('bulkDraw()');
  assert(plain(a.$('#blist').innerHTML).includes('残りの3品は'));
  a.click('bulkadd');
  assert.strictEqual(a.run('fs.bulk.lines.length'), 3);
  assert.strictEqual(a.run('getDay(TODAY()).foods.length'), max);
  assert.strictEqual(a.run(`aiParse('{"foods":[{"name":"${'お'.repeat(41)}","kcal":1}]}').short`), true);
  assert.strictEqual(a.run(`aiParse('{"foods":[{"name":"そば","kcal":1}]}').short`), undefined);
});

/* ===== 幅の外の数は、理由を出して断る(経緯 2026-12-25) ===== */
test('幅の外の数: 欄のすぐ下に理由が出て、記録も設定も変わらない(窓は出さない)', () => {
  const a = load({ guide: 1 });
  const why = () => { const x = a.lastCreated && a.lastCreated.textContent; a.lastCreated = null; return x; };
  const click = (sheet, vals, act, want) => {
    a.run('closeSheet();' + sheet);
    for (const [q, v] of Object.entries(vals)) { a.$(q).value = v; a.$(q)._bad = null; }
    a.click(act); assert.strictEqual(why(), want, act + ' ' + JSON.stringify(vals));
  };
  click('foodSheet(0);foodDetail(0);padOn("g")', { '#g': '5001' }, 'addfood', '量は、0より大きく5000gまでの数を入れてください。');
  click('foodSheet(0);foodDetail(0);padOn("g")', { '#g': '-5' }, 'addfood', '量は、0より大きく5000gまでの数を入れてください。'); // マイナスの理由にもなる言い方
  click('exSheet();exDetail(0)', { '#min': '1441' }, 'addex', '時間は1440分までの数を入れてください。');
  click('exSheet()', { '#dk': '', '#dm': '' }, 'adddirect', 'カロリーは1〜9999kcalで入れてください。');
  click("foodSheet(0);newFoodForm(null)", { '#nf-n': '' }, 'savefood', '名前を入れてください。');
  click('planSheet()', { '#plankc': '999999' }, 'saveplan', `カロリーは1〜${a.run('PLANMAX')}kcalで入れてください。`);
  assert.deepStrictEqual(a.json('[getDay(TODAY()).foods.length,getDay(TODAY()).ex.length,S.myFoods.length,planOf(TODAY())]'), [0, 0, 0, 0]);
  for (const [t, want] of [[{ id: 'gw', value: '5' }, '体重は20〜300kgで入れてください。'], [{ id: 'kc', value: '99' }, '1日の目安は800〜5000kcalで入れてください。'], [{ id: 'xg', value: '-1' }, '運動の目安は0〜5000kcalで入れてください。']]) {
    a.change(t); assert.strictEqual(why(), want);
  }
  assert.deepStrictEqual(a.json('[S.weight,S.kcal,S.exGoal]'), [67, 2144, 300]);
  assert.strictEqual(a.alerts.length, 0);
});

/* ===== ニックネームと、内部の人の番号(経緯 2026-12-25) ===== */
test('ニックネーム: はじめにの画面と設定で同じ欄。空でも進め、長すぎると切らずに理由を出す。AIに渡す文に入る', () => {
  const a = load();
  assert(a.view().includes('id="nick"'));
  a.run("setRef('y',1985);setRef('sex','m')"); a.input({ id: 'nick', value: 'あ'.repeat(21), dataset: { max: '20' } }); a.click('wnext');
  assert.strictEqual(a.run('wstep'), 1, '長すぎるときは進まずに知らせる');
  assert.strictEqual(a.run('S.nick'), '');
  a.input({ id: 'nick', value: ' たろ\n' }); a.click('wnext');
  assert.deepStrictEqual(a.json('[S.nick,wstep]'), ['たろ', 2]);
  assert(a.view().includes('たろさん'));
  a.click('wstart'); a.run("tab='settings'");
  assert(a.view().includes('value="たろ"'));
  assert(a.run('aiText()').includes('【呼び名】たろ'));
  a.change({ id: 'nick', value: '' });
  assert.strictEqual(a.run('S.nick'), '');
  assert(!a.run('aiText()').includes('呼び名'));
  assert.strictEqual((APPSRC.match(/id="nick"/g) || []).length, 1, '欄の部品は1つ');
});
test('人の番号: 1回だけ作り、ニックネームを変えても同じ。画面にもAIに渡す文にも出ず、IDとは別', () => {
  const a = load({ guide: 1 });
  assert.strictEqual(a.run('S.pid'), '');
  a.run('save()');
  const id = a.run('S.pid');
  assert(/^[A-Za-z0-9-]{8,40}$/.test(id));
  a.change({ id: 'nick', value: 'はな' });
  assert.strictEqual(load(a.store['karada.v1']).run('S.pid'), id);
  assert.strictEqual(a.run('S.pid'), id);
  a.run("tab='settings'");
  for (const out of [a.view(), (a.run("tab='goals'"), a.view()), a.run('aiText()'), a.run('mdText(30)'), a.run('csvText(0)')]) assert(!out.includes(id));
  const b = load({ guide: 1 }); b.run('save()');
  assert.notStrictEqual(b.run('S.pid'), id);
});
test('人の番号: 2台をつないでも1つになる(クラウドに先にあるほうを使う)。知らない版が送った設定では消えない', () => {
  const a = load({ guide: 1, pid: 'aaaaaaaa-first', nick: 'はな' });
  const b = load({ guide: 1, pid: 'bbbbbbbb-second' });
  a.run('globalThis').__sv = JSON.stringify(a.json('settingsOut()'));
  b.run(`C={token:'t',known:{},queue:[]}; applyServer({entries:[],settings:${a.run('__sv')},rev:1},true)`);
  assert.deepStrictEqual(b.json('[S.pid,S.nick]'), ['aaaaaaaa-first', 'はな']);
  // つないだ後の合わせ方でも、手元で違う番号よりクラウドの番号
  b.run("S.pid='cccccccc-local'; C.sent='{}'"); b.run(`mergeSettings(${a.run('__sv')})`);
  assert.strictEqual(b.run('S.pid'), 'aaaaaaaa-first');
  // 前の版が送った設定(番号もニックネームも無い)
  b.run('var old=settingsOut(); delete old.pid; delete old.nick; C.sent=JSON.stringify(settingsOut()); mergeSettings(old); useSettings(old,null)');
  assert.deepStrictEqual(b.json('[S.pid,S.nick]'), ['aaaaaaaa-first', 'はな']);
  // 前の版の読み方:知らない項目は落とすだけ
  b.run(`var x=${a.run('__sv')}; x.pid='<bad>'; useSettings(x,null)`);
  assert.strictEqual(b.run('S.pid'), 'aaaaaaaa-first');
});

/* ===== 性別と年齢を選んだら、カロリーの目安の見直しを聞く(経緯 2026-12-25) ===== */
test('カロリーの見直し: 選んだだけでは変わらない。受けると変わり、三大栄養素も動く。断ると変わらない。手で直した目標は残る', () => {
  const a = load({ guide: 1 }); a.run("tab='goals'; S.my={3:[10,20]}");
  const p = () => a.json('[S.kcal,targets()[IX.kcal],targets()[IX.p]]'), before = p();
  a.change({ id: 'by', value: '1970' });
  assert(!a.view().includes('class="kask"'), '年齢だけでは聞かない(数字の行は性別を選ぶまで変わらない)');
  a.click('myref', { k: 'sex', v: 'm' });
  assert.deepStrictEqual(p(), before);
  assert(plain(a.view()).includes('2650') && a.view().includes('data-act="kapply" data-v="2650"'));
  a.click('kact', { v: '0' });
  assert(a.view().includes('data-v="2250"'));
  a.click('kkeep');
  assert.deepStrictEqual(p(), before);
  assert(!a.view().includes('class="kask"'));
  a.click('myref', { k: 'sex', v: 'f' }); a.click('kapply', { v: '1950' });
  assert.deepStrictEqual(a.json('[S.kcal,targets()[IX.kcal],S.my[3]]'), [1950, [1750, 2150], [10, 20]]);
  assert(a.run('targets()[IX.p][0]') < before[2][0], 'たんぱく質はカロリーの割合で動く');
});
test('カロリーの見直し: 性別だけなら30〜49歳。75歳以上は「高い」が無い。減量が目的・自分で直したカロリーには、入れるボタンを出さない', () => {
  const a = load({ guide: 1 }); a.run("tab='goals'");
  a.click('myref', { k: 'sex', v: 'f' });
  assert(a.view().includes('data-v="2050"'));
  a.change({ id: 'by', value: '1950' });
  assert.strictEqual((a.view().match(/data-act="kact"/g) || []).length, 2);
  a.run("S.type=cleanType({goal:'lose'})");
  assert(a.view().includes('class="kask"') && !a.view().includes('data-act="kapply"'));
  a.run("S.type=cleanType({}); S.my={0:[1500,1700]}");
  assert(!a.view().includes('data-act="kapply"'));
});
test('カロリーの見直し: はじめにの画面でも同じ部品が出る。表は energy.csv から作る', () => {
  const a = load(); a.view();
  a.click('myref', { k: 'sex', v: 'm' }); a.run('wstep=2');
  assert(a.view().includes('class="kask"'));
  assert.deepStrictEqual(a.json('[REF.kcal.m[1],REF.kcal.f[4]]'), [[2350, 2750, 3150], [1450, 1750, null]]);
  assert.strictEqual((APPSRC.match(/function kcalOffer\(/g) || []).length, 1);
});

/* ===== 運動を差し引く割合の80%(おすすめ。経緯 2026-12-25) ===== */
test('割合: まっさらな端末だけ80%。前からある記録・ファイル・クラウドの設定に割合が無ければ100%のまま。選んだ値は変わらない', () => {
  assert.strictEqual(load().run('S.exRate'), 80);
  assert.strictEqual(load({ guide: 1 }).run('S.exRate'), 100, '前からある保存に割合が無い');
  assert.strictEqual(load({ guide: 1, exRate: 50 }).run('S.exRate'), 50);
  const a = load();
  assert.strictEqual(a.run("cleanState({days:{}}).exRate"), 100);
  a.run("useSettings({course:'std',kcal:2000})");
  assert.strictEqual(a.run('S.exRate'), 100, '割合の無いクラウドの設定');
  a.run('S.exRate=80; useSettings({})');
  assert.strictEqual(a.run('S.exRate'), 80, '設定が空なら初めのまま');
  const m = load({ guide: 1 }); m.run("C={sent:JSON.stringify({course:'std'})}; mergeSettings({course:'std',exRate:50})");
  assert.strictEqual(m.run('S.exRate'), 50, '割合が無い版で合わせた控え:この端末は変えていないので、クラウドの選び方を使う');
  assert.strictEqual(load().json('settingsOut()').exRate, 80, 'クラウドと受け口には必ず値を送る');
});
test('割合: 80%の計算と、おすすめの印、例の文。前から使っている人には「おすすめは80%です」', () => {
  const a = load({ guide: 1, exRate: 100 }); a.run("tab='goals'");
  let v = plain(a.view());
  assert(v.includes('おすすめ80%') && v.includes('おすすめは80%です') && v.includes('100%なら300kcal分'));
  a.run('S.exRate=80'); v = plain(a.view());
  assert(v.includes('80%なら240kcal分') && a.view().includes('id="exrec" hidden'));
  a.run('S.exRate=0');
  assert(plain(a.view()).includes('食べてよい分には足しません'));
  assert.strictEqual(a.run('S.exRate=80; exCut(301)'), 241);
  a.run("tab='today'; nutSheet(IX.kcal)");
});

/* 前の版のおすすめ 75 は、どこから来ても 80 として扱う(100 に落とさない) */
test('割合: 75 は、端末の保存・別のタブ・クラウド・ファイルのどれから来ても 80', () => {
  const a = load({ guide: 1, exRate: 75 });
  assert.strictEqual(a.run('S.exRate'), 80, '端末の保存');
  assert.strictEqual(a.json('settingsOut()').exRate, 80, '送る値');
  assert.strictEqual(a.run("cleanState({days:{},exRate:75}).exRate"), 80, 'ファイル');
  assert.strictEqual(a.run("cleanState({days:{},exRate:'75'}).exRate"), 80);
  a.run("useSettings({course:'std',exRate:75})");
  assert.strictEqual(a.run('S.exRate'), 80, 'クラウドから');
  a.run('S.exRate=75; migrate()');
  assert.strictEqual(a.run('S.exRate'), 80, '別のタブの保存を読んだあと');
});
test('割合: 75 から 80 への読みかえは、同期で1回送れば落ち着き、ほかの端末で選んだ値を消さない', () => {
  // 前の版で合わせた控えは 75。端末の値は読みかえで 80
  const start = () => { const a = load({ guide: 1, exRate: 75 }); a.run("C={token:'t',known:{},queue:[],sent:JSON.stringify({...settingsOut(),exRate:75})}"); return a; };
  for (const [cloud, want] of [[50, 50], [0, 0], [100, 100], [75, 80], [80, 80]]) {
    const a = start();
    a.run(`mergeSettings({...settingsOut(),exRate:${cloud}})`);
    assert.strictEqual(a.run('S.exRate'), want, `クラウドが ${cloud}`);
    // 送ったあと、同じものが返ってきても、値も控えも動かない
    a.run('C.sent=JSON.stringify(settingsOut())');
    const before = a.run('C.sent');
    a.run('mergeSettings(JSON.parse(C.sent))');
    assert.strictEqual(a.run('C.sent'), before);
    assert.strictEqual(a.run('JSON.stringify(settingsOut())'), before, '送り直しは起きない');
  }
  // 取りこむだけのときは、控えも 80 になり、送る理由が残らない
  const b = start();
  b.run('applyServer({entries:[],rev:2,ai:false,settings:{...settingsOut(),exRate:75}})');
  assert.strictEqual(b.run('S.exRate'), 80);
  assert.strictEqual(b.run('!C.sdirty && JSON.stringify(settingsOut())===C.sent'), true);
});
test('割合: 受け口も 75 を 80 として数え、知らない値は 100。文に前の数字が残っていない', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const ts = read('server/mcp.ts'), a = load();
  const nums = ts.match(/const EXREC = (\d+), EXOLD = (\d+);/), line = ts.match(/exRate = (s\.exRate[^;]*);/)[1];
  assert.deepStrictEqual([+nums[1], +nums[2]], a.json('[EXREC,EXOLD]'));
  const server = v => vm.runInNewContext(line, { s: { exRate: v }, EXRATES: a.json('EXRATES'), EXREC: +nums[1], EXOLD: +nums[2] });
  for (const v of [100, 80, 75, 50, 0, 33, undefined]) {
    const app = load(); app.run(`S.exRate=${v}; migrate()`);
    assert.strictEqual(server(v), app.run('exRate()'), `割合 ${v}`);
  }
  assert.strictEqual(server(75), 80);
  for (const f of ['index.html', 'server/mcp.ts', 'データ/元/ui.csv', 'README.md']) assert(!/75\s*[%％]/.test(read(f)), f);
  for (const lang of ['ja', 'en']) {
    const b = load(undefined, {}, undefined, lang); b.run("tab='goals'");
    const v = plain(b.view());
    assert(v.includes('80%') && !v.includes('75%') && !v.includes('{rate}'), lang);
    b.run("tab='today'; food(0,vec({kcal:500})); nutSheet(IX.kcal)");
    const sheet = plain(b.$('#sheet').innerHTML);
    assert(sheet.includes('80%') && !sheet.includes('{rate}'), lang);
  }
});

test('表の道具: 列の数が見出しと違う行は、行の番号と鍵を出して止まる', () => {
  const L = require('../tools/foods_lib.js'), os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karada-csv-')), file = path.join(dir, 'ui.csv');
  const read = body => { fs.writeFileSync(file, '\ufeffkey,ja,en,メモ\r\n' + body); return L.readTable(file); };
  try {
    assert.strictEqual(read('a.one,一,"Yes, one",\r\n').rows[0].en, 'Yes, one', '引用符で囲んだコンマは通る');
    assert.throws(() => read('a.one,一,One,\r\na.two,二,Yes, two,\r\n'), /ui\.csv 3行目\(key=a\.two\).*見出し 4 列、この行 5 列/, '列が多い');
    assert.throws(() => read('a.one,一\r\n'), /2行目\(key=a\.one\).*この行 2 列/, '列が足りない');
    // 文の中の改行や空の行があっても、行の番号はファイルのとおり
    assert.throws(() => read('a.one,"一\r\n二",One,\r\n\r\na.two,二\r\n'), /5行目\(key=a\.two\)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('0 と空欄の道具: 成分表が「-」で表が 0 のマスだけを空欄の候補にする', () => {
  const C = require('../tools/check_blanks.js');
  const ids = m => Object.fromEntries(Object.entries(m).map(([k, id]) => [id, '1']));
  const row = o => ({ ...ids(C.MAIN), CHOAVLM: '-', 'CHOAVLDF-': '1', ...o });
  const food = o => ({ ...Object.fromEntries(Object.keys({ ...C.MAIN, ...C.FAT }).map(k => [k, 1])), sug: 1, ...o });
  const fats = o => new Map([['00001', { FASAT: '1', FAPUN3: '1', FAPUN6: '1', ...o }]]);
  const one = m => new Map([['00001', row(m)]]);
  // 「-」は空欄の候補。0・Tr・(0) は変えない
  const j = C.judge(food({ bio: 0, iod: 0, se: 0, cr: 0, sat: 0, sug: 1 }), one({ BIOT: '-', ID: '0', SE: 'Tr', CR: '(0)' }), fats({ FASAT: '-' }));
  assert.deepStrictEqual([j.blank, j.kept, j.noFat], [['bio', 'sat'], [], []]);
  assert.deepStrictEqual(j.marks.sort(), ['(0)', 'Tr']);
  // 目安に使う値は変えない
  assert.deepStrictEqual(C.judge(food({ f: 0 }), one({ 'FAT-': '-' }), fats()).kept, ['f']);
  // 値のある所が「-」や別の数なら、同じ食品と見ない
  for (const m of [{ CA: '-' }, { CA: '2' }]) assert.deepStrictEqual(C.judge(food({}), one(m), fats()).matched, []);
  // 相手が2行あって割れるマスは変えない
  const two = new Map([['00001', row({ BIOT: '-' })], ['00002', row({ BIOT: '0' })]]);
  const k = C.judge(food({ bio: 0 }), two, new Map([...fats(), ['00002', fats().get('00001')]]));
  assert.deepStrictEqual([k.blank, k.kept], [[], ['bio']]);
  // 脂肪酸編に行が無ければ、数だけ知らせる
  assert.deepStrictEqual(C.judge(food({ sat: 0 }), one({}), new Map()).noFat, ['sat']);
  // 糖質は、単糖当量と差引き法の両方が「-」のときだけ
  assert.deepStrictEqual(C.judge(food({ sug: 0 }), one({}), fats()).blank, []);
  assert.deepStrictEqual(C.judge(food({ sug: 0 }), one({ 'CHOAVLDF-': '-' }), fats()).blank, ['sug']);
});

test('アルコールの例外: 成分表が「-」でも 0 のまま(表でも 0。割った飲み物のアルコールが消えない)', () => {
  const C = require('../tools/check_blanks.js'), L = require('../tools/foods_lib.js');
  // ほかの列が全部合う1行で、アルコールとビオチンを「-」にする。空欄の候補はビオチンだけ
  const main = new Map([['00001', { ...Object.fromEntries(Object.values(C.MAIN).map(id => [id, '1'])), ALC: '-', BIOT: '-' }]]);
  const food = { ...Object.fromEntries(Object.keys(C.MAIN).map(k => [k, 1])), alc: 0, bio: 0 };
  const j = C.judge(food, main, new Map());
  assert.deepStrictEqual([j.blank, j.kept], [['bio'], []]);
  // 道具を通さずに空欄にしても気づく: 成分表が「-」のよく食べる物は 0、お酒を割った飲み物は値がある
  const t = L.readTable(L.FILES.foods), alc = t.head.find(h => h.startsWith('alc:')), of = n => t.rows.find(r => r['名前'] === n)[alc];
  for (const n of ['ごはん(白米)', '卵', '牛乳', 'ウーロン茶', '緑茶']) assert.strictEqual(of(n), '0', n);
  for (const n of ['ウーロンハイ', '緑茶ハイ', 'カシスオレンジ']) assert.ok(Number(of(n)) > 0, n);
});

test('飲み物の例外(食物繊維・ビタミンE・B12): 「飲み物・他」だけ、一覧の物は外す', () => {
  const C = require('../tools/check_blanks.js');
  const main = new Map([['00001', { ...Object.fromEntries(Object.values(C.MAIN).map(id => [id, '1'])), 'FIB-': '-', TOCPHA: '-', VITB12: '-' }]]);
  const food = { ...Object.fromEntries(Object.keys(C.MAIN).map(k => [k, 1])), fib: 0, ve: 0, b12: 0 };
  const blank = who => C.judge(food, main, new Map(), who).blank.sort();
  assert.deepStrictEqual(blank({ cat: 'drink', id: 'jp-9999' }), []);
  assert.deepStrictEqual(blank({ cat: 'veg', id: 'jp-9999' }), ['b12', 'fib', 've']);
  // 外す一覧は列ごと。一覧の物は、その列だけ空欄の候補になる
  for (const k of ['fib', 've', 'b12']) assert.ok(blank({ cat: 'drink', id: C.ZERO_OK[k].except[0] }).includes(k), k);
});

test('ご飯とお茶だけの7日: 食物繊維・ビタミンE・B12・アルコールに「※」も「−」も出ない', () => {
  const a = load({ guide: 1 });
  a.run(`for (let k = 0; k < 7; k++) for (const n of ['ごはん(白米)', '卵', '牛乳', '緑茶', 'コーヒー(ブラック)', '麦茶', 'ウーロン茶']) food(k, FOODS.find(f => f[0] === n).slice(2), { n, g: 150 });
    S.pins = [IX.fib, IX.ve, IX.b12, IX.alc];`);
  const view = a.view();
  for (const key of ['fib', 've', 'b12', 'alc']) {
    const i = a.run(`IX.${key}`), row = view.match(new RegExp(`<button class="nut[^>]*data-i="${i}">[\\s\\S]*?</button>`));
    assert.ok(row, key);
    assert.ok(!/[※−]/.test(textOf(row[0])), `今日の行 ${key}: ${textOf(row[0])}`);
    assert.strictEqual(a.run(`spanStats(7).miss[${i}]`), false, key);
    a.run(`nutSheet(${i}, 7)`);
    assert.ok(!/[※−]/.test(textOf(a.sheet())), `7日の内訳 ${key}`);
    assert.ok(!a.sheet().includes(a.run(`t('nutsheet.body.noValue', { list: '' })`).slice(0, 6)), `値の無い食品 ${key}`);
  }
});

test('0 と空欄の道具: Excel(xlsx)の1枚目を読む。ふりがなは数えない', () => {
  const C = require('../tools/check_blanks.js'), os = require('os'), zlib = require('zlib');
  // 目録(zip)を手で組む
  const zip = files => {
    const head = [], tail = []; let at = 0;
    for (const [name, text] of files) {
      const n = Buffer.from(name), d = zlib.deflateRawSync(Buffer.from(text)), l = Buffer.alloc(30), c = Buffer.alloc(46);
      l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(d.length, 18); l.writeUInt16LE(n.length, 26);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
      head.push(l, n, d); tail.push(c, n); at += 30 + n.length + d.length;
    }
    const e = Buffer.alloc(22), size = tail.reduce((t, b) => t + b.length, 0);
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(size, 12); e.writeUInt32LE(at, 16);
    return Buffer.concat([...head, ...tail, e]);
  };
  const file = path.join(os.tmpdir(), `mext-${process.pid}.xlsx`);
  fs.writeFileSync(file, zip([
    ['xl/sharedStrings.xml', '<sst><si><t>成分識別子</t><rPh><t>セイブン</t></rPh></si><si><r><t>CA</t></r></si><si><t>-</t></si></sst>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="D1" t="s"><v>0</v></c><c r="E1" t="s"><v>1</v></c></row><row r="2"><c r="B2"><v>01001</v></c><c r="C2" s="1"/><c r="E2" t="s"><v>2</v></c></row></sheetData></worksheet>'],
  ]));
  try {
    const b = C.readBook(C.readSheet(file));
    assert.deepStrictEqual([...b.foods], [['01001', { 成分識別子: '', CA: '-' }]]);
  } finally { fs.rmSync(file, { force: true }); }
});

/* ===== 減らすペースと「まずは1品」 ===== */
const PACESEED = "S.guide=1; tab='goals'; S.ref={sex:'m',age:'30'}; S.weights={[TODAY()]:80}; S.weight=80; S.goalW=70";
const paceApp = (more = '') => { const a = load({ guide: 1 }); a.run(PACESEED + ';' + more); return a; };

test('ペース: 1日に引く量は、体重1kg=7200kcalの式から260と510。定数は1か所', () => {
  const a = load({ guide: 1 });
  assert.deepStrictEqual(a.json('LIMITS.paces.map(paceCut)'), [260, 510]);
  assert.deepStrictEqual(a.json('LIMITS.paces.map(k=>Math.round(k*LIMITS.kcalPerKg/70)*10)'), [260, 510]);
  const code = APPSRC.replace(/\/\*[\s\S]*?\*\/|\s\/\/.*$/gm, '');
  assert.strictEqual((code.match(/7200/g) || []).length, 1, '7200 は、コードでは LIMITS.kcalPerKg だけ');
  assert.deepStrictEqual(a.json('LIMITS.kcalFloor'), { m: 1500, f: 1200 });
});

const paceOpened = (more, kg, act) => { const a = paceApp(more); a.click('paceopen'); if (kg) a.click('pace', { v: kg }); if (act) a.click('pact', { v: act }); return a; };

test('ペース: 目標体重が無い・今と同じ・重い・体重の記録が無いときは出さない。画面には1行だけで、選ぶのは窓', () => {
  for (const more of ['S.goalW=null', 'S.goalW=80', 'S.goalW=90', 'S.weights={}'])
    assert(!paceApp(more).view().includes('data-act="paceopen"'), more);
  const a = paceApp(), before = a.view();
  assert(before.includes('data-act="paceopen" aria-label="減らすペース 決めない"') && !before.includes('data-act="pace"'));
  a.click('paceopen');
  assert.strictEqual((a.sheet().match(/data-act="pace"/g) || []).length, 3);
  assert(a.sheet().includes('data-act="pace" data-v="0" aria-pressed="true"') && !a.sheet().includes('data-act="papply"'), 'はじめは「決めない」');
  a.click('pace', { v: '0.25' }); a.click('pact', { v: '2' });
  assert.strictEqual(a.view(), before, '選んでいる間、後ろの画面は変わらない');
  a.click('close'); assert.strictEqual(a.view(), before); assert.strictEqual(a.run('S.kcal'), 2144, '閉じるだけなら、何も変わらない');
  a.click('paceopen'); assert(a.sheet().includes('data-v="0" aria-pressed="true"'), '決めずに閉じた選び方は、残さない');
});

test('ペース: 性別を選ぶまでは計算しない。生活の動きは、選ぶまで「ふつう」。押すまで変わらず、何回決めても二重に引かれない', () => {
  const a = paceOpened("S.ref={sex:'',age:''}", '0.25');
  assert(plain(a.sheet()).includes('性別を選ぶと') && a.sheet().includes('data-act="myref"') && !a.sheet().includes('data-act="papply"'));
  a.click('myref', { k: 'sex', v: 'm' });
  assert(/data-act="pact" data-v="1" aria-pressed="true">✓ ふつう/.test(a.sheet()), '選ぶ前は「ふつう」に印');
  assert(plain(a.sheet()).includes('2144kcal→変えたあと2490kcal') && plain(a.sheet()).includes('このペースにする(1日2490kcal)') && plain(a.sheet()).includes('いまの目安より多くなります'));
  a.click('pact', { v: '0' }); assert(plain(a.sheet()).includes('変えたあと2090kcal') && !plain(a.sheet()).includes('いまの目安より多くなります'), '低い:必要量2350 − 260');
  a.click('pact', { v: '1' }); assert.strictEqual(a.run('S.kcal'), 2144, '押すまで変わらない');
  a.click('papply'); assert.strictEqual(a.run('S.kcal'), 2490, '必要量2750 − 260');
  assert(!a.run("document.body.classList.contains('open')"), '決めたら窓を閉じる');
  assert(plain(a.view()).includes('1日の目安は2490kcalです') && a.view().includes('aria-label="減らすペース 週に約0.25kg"'));
  a.click('paceopen'); assert(a.sheet().includes('data-v="0.25" aria-pressed="true"') && plain(a.sheet()).includes('いまのペースです') && !a.sheet().includes('data-act="papply"'));
  a.click('papply'); assert.strictEqual(a.run('S.kcal'), 2490);
  a.click('paceopen'); a.click('pace', { v: '0.5' }); a.click('papply');
  assert.strictEqual(a.run('S.kcal'), 2240, 'いまの目安からではなく、必要量から引く');
});

test('ペース: 開き直しても残る。やめると、決める前の目安に戻る。目安を別の数にしたら「決めない」に見える', () => {
  const a = paceOpened('', '0.25', '0'); a.click('papply');
  assert.deepStrictEqual(a.json('S.pace'), { kg: 0.25, act: 0, kcal: 2090, from: 2144 });
  const b = load(a.store['karada.v1']); b.run("tab='goals'");
  assert(b.view().includes('aria-label="減らすペース 週に約0.25kg"'));
  b.click('paceopen'); assert(/data-act="pact" data-v="0" aria-pressed="true"/.test(b.sheet()), '生活の動きも、決めたときのまま');
  b.click('pace', { v: '0.5' }); b.click('papply'); assert.strictEqual(b.run('S.pace.from'), 2144, '戻す先は、いちばん初めの目安');
  b.click('paceopen'); b.click('pace', { v: '0' });
  assert(plain(b.sheet()).includes('ペースをやめる(1日2144kcalに戻す)')); b.click('papply');
  assert.deepStrictEqual(b.json('[S.kcal,S.pace]'), [2144, null]); assert(b.view().includes('aria-label="減らすペース 決めない"'));
  for (const change of ['S.kcal=2000', 'S.my={[IX.kcal]:[1500,1700]}', 'S.weights={[TODAY()]:69}']) { const c = load(a.store['karada.v1']); c.run(change); assert.strictEqual(c.run('paceNow()'), null, change); }
  // クラウド:決めた・やめたが、ほかの端末に渡る。おかしい値は入れない
  assert.deepStrictEqual(a.json('settingsOut().pace'), a.json('S.pace')); assert.strictEqual(b.json('settingsOut()').pace, null);
  assert.deepStrictEqual(a.json('[{kg:9,act:1,kcal:2000,from:2000},{kg:.5,act:5,kcal:2000,from:2000},{kg:.5,act:1,kcal:2000},"x",null].map(v=>cleanPace(v)===undefined?"なし":v)'), ['なし', 'なし', 'なし', 'なし', null]);
  const d = paceApp("C={token:'t',known:{},queue:[],sent:JSON.stringify(settingsOut())}"); d.run(`mergeSettings(${JSON.stringify(a.json('settingsOut()'))})`);
  assert.deepStrictEqual(d.json('[S.kcal,S.pace&&S.pace.kg]'), [2090, 0.25]);
  d.run('C.sent=JSON.stringify(settingsOut())'); d.run(`mergeSettings(${JSON.stringify(b.json('settingsOut()'))})`); assert.deepStrictEqual(d.json('[S.kcal,S.pace]'), [2144, null]);
});

test('ペース: 下限に当たったら下限にして理由を出し、75歳以上には相談を添える', () => {
  const a = paceOpened("S.ref={sex:'f',age:'75'}", '0.5', '0'), v = plain(a.sheet());
  assert(v.includes('下限の1200kcal') && v.includes('75歳以上の方は') && v.includes('18歳未満'));
  a.click('papply'); assert.strictEqual(a.run('S.kcal'), 1200);
  const b = paceOpened("S.ref={sex:'m',age:'75'}", '0.5', '0'); b.click('papply');
  assert.strictEqual(b.run('S.kcal'), 1500);
  // 必要量が下限より低くても、必要量より増やさない
  const c = paceOpened("S.ref={sex:'f',age:'75'}; LIMITS.kcalFloor.f=1600", '0.25', '0'); c.click('papply');
  assert.strictEqual(c.run('S.kcal'), 1450);
});

test('ペース: カロリーを自分で直した行があれば変えない。隠す表示では数字を出さない', () => {
  const a = paceOpened('S.my={[IX.kcal]:[1500,1700]}', '0.25', '1');
  assert(plain(a.sheet()).includes('自分で直してある') && !a.sheet().includes('data-act="papply"'));
  a.click('papply'); assert.strictEqual(a.run('S.kcal'), 2144);
  const row = x => plain(x.view().split('class="field pace"')[1].split('</div>')[0]);
  for (const [hide, bad] of [['S.hideK=true', /\d{3}/], ['S.hideW=true', /kg/], ['S.hideK=S.hideW=true', /\d{3}|kg/]]) {
    const k = paceOpened(hide, '0.25', '1'), seen = () => plain(k.sheet()).replace(/75歳|18歳/g, '');
    assert(!bad.test(seen()), hide + seen()); k.click('papply'); assert.strictEqual(k.run('S.pace.kg'), 0.25); assert(!bad.test(row(k)), hide + row(k));
    k.click('paceopen'); k.click('pace', { v: '0' }); assert(!bad.test(seen()), hide + seen());
  }
  const n = load(); n.view(); n.run("setRef('y',1985);setRef('sex','m')"); n.click('wnext'); n.run('S.hideW=true; S.goalW=70');
  assert(!/id="gw"[^>]*value="70"/.test(n.view()), '体重を隠すと、「はじめに」の目標体重の数字も出さない');
});

test('はじめに: 目標体重の欄とペースは「目標」と同じ部品。聞く理由が1文ずつ出る', () => {
  const a = load(); let v = a.view();
  assert(v.includes('id="gw"') && plain(v).includes('運動の計算と'));
  a.run("setRef('y',1985);setRef('sex','m')"); a.click('wnext'); v = a.view();
  assert(!v.includes('data-act="paceopen"') && plain(v).includes('目標の数字を決めるのに'));
  a.change({ id: 'gdw', value: '80' }); a.change({ id: 'gw', value: '70' }); a.run('keepRender()');
  assert.strictEqual((a.view().match(/data-act="paceopen"/g) || []).length, 1);
  assert.strictEqual((APPSRC.match(/goalWInput\(/g) || []).length, 2, '「はじめに」と「目標」で同じ欄');
  assert.strictEqual((APPSRC.match(/\$\{paceRow\(\)\}/g) || []).length, 2);
});

test('はじめに: 2歩目のペースの窓で、性別と年齢も選べる。「目標」では、性別をまだ選んでいないときだけ', () => {
  const a = load(); a.view(); a.run("setRef('y',1985)"); a.run('wstep=2');
  a.change({ id: 'gdw', value: '70.5' }); a.change({ id: 'gw', value: '65' }); a.run('keepRender()');
  a.click('paceopen'); assert(!a.sheet().includes('data-act="myref"'), 'ペースを選ぶまでは出さない');
  a.click('pace', { v: '0.5' });
  let v = a.sheet();
  assert.strictEqual((v.match(/data-act="myref" data-k="sex"/g) || []).length, 2, '男性・女性。「選ばない」は無い');
  assert(v.includes('id="byp"'));
  assert(plain(v).includes('性別を選ぶと、計算できます') && !v.includes('data-act="papply"') && !v.includes('data-act="pact"'));
  a.click('myref', { k: 'sex', v: 'f' }); v = a.sheet();
  assert(/data-k="sex" data-v="f" aria-pressed="true"/.test(v) && v.includes('data-act="pact"') && v.includes('data-act="papply"'));
  a.change({ id: 'by', value: '1970' });
  assert.deepStrictEqual(a.json('cleanRef(S.ref)'), { sex: 'f', age: '50', iron: '', y: 1970 });
  assert(/id="byp"[^>]*value="1970"/.test(a.sheet()), '生まれた年もその場で入る');
  assert.strictEqual((APPSRC.match(/data-act="myref"/g) || []).length, 1, '選ぶボタンを作る所は1つ');
  a.click('papply'); assert(isWelcome(a.view()) && a.run('S.pace.kg') === 0.5, '決めても「はじめに」のまま');
  a.click('wstart'); assert(!isWelcome(a.view()) && a.run('paceNow().kg') === 0.5);
  assert(!paceOpened('', '0.5').sheet().includes('data-act="myref"') && paceOpened("S.ref={sex:'',age:''}", '0.5').sheet().includes('data-act="myref"'));
});
test('性別と年齢: 性別だけ選んだときは、どの年齢で計算しているかを添える。生活の動きの印は、上の箱と下のペースで同じ', () => {
  const a = paceApp("S.ref={sex:'m',age:''}; tab='goals'");
  let v = plain(a.view());
  assert(v.includes('男性(年齢は30〜49歳として計算)') && v.includes('生まれた年が入っていないので、30〜49歳として計算しています'));
  a.run("S.ref={sex:'m',age:'30'}");
  v = plain(a.view());
  assert(!v.includes('として計算') && v.includes('男性30〜49歳'));
  a.run("S.ref={sex:'',age:'30'}");
  assert(plain(a.view()).includes('選んでいません'));
  // 生活の動き:見直しの箱(kact)とペース(pact)で、同じものに印が付く
  a.run("S.ref={sex:'m',age:'30'}"); a.click('myref', { k: 'sex', v: 'm' }); a.click('paceopen'); a.click('pace', { v: '0.25' });
  const marks = () => [...(a.run('paceDraw()'), a.view() + a.sheet()).matchAll(/data-act="(kact|pact)" data-v="(\d)" aria-pressed="true"/g)].map(m => m[1] + m[2]).sort();
  assert.deepStrictEqual(marks(), ['kact1', 'pact1'], '選ぶ前は、どちらも「ふつう」');
  a.click('pact', { v: '2' }); assert.deepStrictEqual(marks(), ['kact2', 'pact2']);
  a.click('kact', { v: '0' }); assert.deepStrictEqual(marks(), ['kact0', 'pact0']);
  assert.strictEqual((APPSRC.match(/list\[actPick\]/g) || []).length, 1, '印の元は actNow の1か所');
});
test('日数の切りかえ: 記録が1日分のうちは、ボタンの代わりに1行。2日分になると、見出しとボタンが出る', () => {
  const a = load({ guide: 1 });
  assert(!plain(a.view()).includes('まとめて見'), '記録が無いときは、どちらも出さない');
  a.run('food(0,vec({kcal:500}),{m:0})');
  let v = a.view();
  assert(plain(v).includes('記録が2日分になると、数日をまとめて見られます。') && !v.includes('data-act="span"'));
  a.run('food(1,vec({kcal:500}),{m:0})');
  v = a.view();
  assert(/<b aria-hidden="true"[^>]*>まとめて見る日数<\/b>:[^<]+<\/p><div class="chips" role="group" aria-label="まとめて見る日数"/.test(v), '見出しは目に見え、読み上げは二重にしない');
  assert(v.includes('data-act="span"') && !v.includes('記録が2日分になると'), '2日分あれば、1行は出さない');
  assert.strictEqual((APPSRC.match(/t\('today\.span\.aria'\)/g) || []).length, 2, '見出しと読み上げの名前は、同じ言葉');
});
test('食べ物を足して閉じたら、その日の栄養へ行く。足していない・取り消して残っていない・日記から来た時は、元の所へ戻る', () => {
  const a = load({ guide: 1 });
  a.run("var went=0; nutGo=()=>{went++}; tab='today'; render()");
  const put = () => a.run("addCopies([{n:'納豆',g:45,v:vec({kcal:80})}],2)");
  a.run('foodSheet(2); closeSheet()'); assert.strictEqual(a.run('went'), 0, '何も足していない');
  a.run('foodSheet(2)'); put(); a.run('closeSheet()'); assert.strictEqual(a.run('went'), 1, '足した');
  a.run('foodSheet(2)'); put(); a.run('fs.added.forEach(x=>x.gone=true); closeSheet()'); assert.strictEqual(a.run('went'), 1, '足した物が残っていない');
  a.run("tab='goals'; render(); foodSheet(2)"); put(); a.run('closeSheet()'); assert.deepStrictEqual([a.run('went'), a.run('tab')], [2, 'today'], 'ほかの画面から足しても、その日の栄養へ');
  a.run("foodSheet(2); dlink={day:cur}; dlinkBack=()=>{}"); put(); a.run('closeSheet()'); assert.strictEqual(a.run('went'), 2, '日記から来た時は日記へ');
});
test('窓を閉じたら、開く前の位置に戻る(雑談を保存しても、いちばん上に飛ばない)。指でさわったら・別の画面へ移ったら戻さない', () => {
  const a = load({ guide: 1 });
  a.run('var T=[]; setTimeout=(f,ms)=>(T.push(f),T.length); var moves=[]; scrollTo=(x,y)=>{moves.push(y);scrollY=y}; render()');
  const fire = () => a.run('T.splice(0).forEach(f=>f())');
  a.run('scrollY=900; chatSheet()');
  a.$('#ctx').value = 'こんにちは';
  a.run('scrollY=1000');           // iPhone は、欄に入ると後ろの画面を少し動かす
  a.run('saveChat()');
  assert.strictEqual(a.run('chatsOf(TODAY()).length'), 1);
  assert.strictEqual(a.run('scrollY'), 900, '閉じたときに、開く前の位置へ');
  a.run('scrollY=0'); fire();      // キーボードが下がるときに、いちばん上へ送られる
  assert.strictEqual(a.run('scrollY'), 900, '少しあとにも、そろえ直す');
  // 指でさわったあとは、戻さない
  a.run('scrollY=700; chatSheet(); closeSheet()');
  (a.handlers.touchstart || []).forEach(f => f({}));
  a.run('scrollY=0'); fire();
  assert.strictEqual(a.run('scrollY'), 0);
  // 別の画面へ移ったあとは、戻さない
  a.run("scrollY=700; chatSheet(); closeSheet(); tab='history'; render(); scrollY=0"); fire();
  assert.strictEqual(a.run('scrollY'), 0);
});
test('食品をさがす: 字を打っている間は、上のボタン2つと並べ替えの列をたたむ。消すと戻る。並べ替えを選んでいれば残す', () => {
  const a = load({ guide: 1 });
  a.run('foodSheet(0)');
  const st = () => ['#ftwo', '#fsort', '#fquick'].map(q => !!a.$(q).hidden);
  assert(a.$('#fbody').innerHTML.includes('id="ftwo"') && a.$('#fbody').innerHTML.includes('id="fsort"'));
  assert.deepStrictEqual(st(), [false, true, false], '並べ替えは、ボタンで開くまでたたむ');
  a.click('sortopen');
  assert.deepStrictEqual(st(), [false, false, false]);
  a.input({ id: 'q', value: 'たま' });
  assert.deepStrictEqual(st(), [true, true, true]);
  a.input({ id: 'q', value: ' ' });
  assert.deepStrictEqual(st(), [false, false, false], '空白だけなら、打っていないのと同じ');
  a.run("fs.sort=IX.p; fs.q='たま'; foodRows()");
  assert.deepStrictEqual(st(), [true, false, true], '並べ替えを選んでいるときは、外せるように残す');
  assert(/\[hidden\]\{display:none!important\}/.test(HTML), 'display を決めてある部品も hidden で消える');
});
test('キーボード: 出ている間は、見えている範囲を CSS に渡して body.kb を付ける。閉じたら外す。拡大のときは付けない', () => {
  const a = load({ guide: 1 });
  a.run('kbFit()');                                     // visualViewport の無い環境では、何もしない
  assert(!a.run("document.body.classList.contains('kb')"));
  a.run("var vars={}; document.body.style.setProperty=(k,v)=>{vars[k]=v}; innerHeight=714; visualViewport={height:376,offsetTop:48,scale:1}; kbFit()");
  assert(a.run("document.body.classList.contains('kb')"));
  assert.deepStrictEqual(a.json('vars'), { '--kb': '290px', '--vvt': '48px', '--vvh': '376px' });
  a.run('visualViewport={height:714,offsetTop:0,scale:1}; kbFit()');
  assert(!a.run("document.body.classList.contains('kb')"), 'キーボードが下がったら外す');
  a.run('visualViewport={height:650,offsetTop:0,scale:1}; kbFit()');
  assert(!a.run("document.body.classList.contains('kb')"), 'Safari の帯が動いただけ(120px 以下)では付けない');
  a.run('visualViewport={height:357,offsetTop:100,scale:2}; kbFit()');
  assert(!a.run("document.body.classList.contains('kb')"), '指で拡大しているときは、キーボードではない');
  // CSS:シートは見えている範囲に収め、主なボタン(足す・読み取る・はじめる)を下に出す。いちばん下には押す所を置かない
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert(/body\.kb \.sheet\{top:calc\(var\(--vvt,0px\) \+ 6px\);bottom:auto;height:calc\(var\(--vvh,86vh\) - 6px\);padding-bottom:10px\}/.test(css));
  assert(/body\.kb \.sh-b \.go,body\.kb \.sh-b \.kbstick\{position:sticky;bottom:0/.test(css));
  assert(/body\.kb \.wl-foot\{bottom:var\(--kb,0px\);padding-bottom:22px\}/.test(css));
  assert(/class="btn[^"]* kbstick"[^>]*data-act="bulkread"/.test(APPSRC), '「読み取る」も下に出す');
  assert.strictEqual((APPSRC.match(/visualViewport\.addEventListener\(e,kbFit\)/g) || []).length, 1);
});
test('元に戻すの帯: 消える前にうすくなり、その間も帯が押す所をふさぐ。量の欄は長いと字を小さくし、ニックネームに自動入力を出さない', () => {
  const a = load({ guide: 1 });
  a.run("var T=[]; setTimeout=(f,ms)=>(T.push([f,ms]),T.length); clearTimeout=i=>{if(T[i-1])T[i-1][0]=()=>{}}; var gone=0; food(0,vec({kcal:100}),{m:0,id:'f1',n:'卵'}); render()");
  a.run("delRecs(TODAY(),[{key:'foods',id:'f1'}])");
  const bar = a.lastCreated;
  if (bar && bar.className === 'undo') {
    assert.strictEqual(a.run('T[T.length-1][1]'), a.run('UNDOMS'));
    a.run('T[T.length-1][0]()');
    assert(bar.classList.contains('out'), 'まず、うすくする');
    assert(a.run('!!undoIt'), 'うすい間も「元に戻す」は効く');
    assert.strictEqual(a.run('T[T.length-1][1]'), a.run('UNDOFADE'));
    a.run('T[T.length-1][0]()');
    assert(!a.run('!!undoIt'), 'そのあとで消える');
  } else assert.fail('帯が出ていません');
  assert(/\.undo\.out\{opacity:0;transition:opacity \.5s\}/.test(HTML) && !/\.undo\.out\{[^}]*pointer-events/.test(HTML));
  // 量の欄
  a.run('foodSheet(0); foodDetail(0)');
  const g = a.$('#g');
  a.input(Object.assign(g, { id: 'g', value: '4999.99' })); assert(g.classList.contains('long'));
  a.input(Object.assign(g, { id: 'g', value: '150' })); assert(!g.classList.contains('long'));
  a.input(Object.assign(g, { id: 'g', value: '-5' }));
  assert(!/>-\d/.test(a.$('#prev').innerHTML), 'マイナスを打っている間、下の栄養をマイナスで出さない');
  // ニックネーム
  assert(/id="nick"[^>]*autocomplete="off"/.test(a.run('nickField()')) || /autocomplete="off"/.test(a.run('nickField()')));
  assert(!APPSRC.includes('autocomplete="nickname"'));
});
test('まずは1品: 今日の画面に、この行は出さない(2026-12-30。記録の入口が3つあった)。印も保存しない', () => {
  for (const act of ['wstart', 'wskip']) {
    const a = load(); a.view(); a.click(act);
    assert(!/wfirst|まずは1品/.test(a.view()) && a.view().includes('class="mrow"'), '入口は、食事のボタンと右下の＋');
    assert(!('firstHint' in JSON.parse(a.store['karada.v1'])));
  }
  assert(!/firstHint|firstLine|welcome\.first/.test(HTML));
  const old = load({ guide: 1, firstHint: 1 }); assert(!/wfirst/.test(old.view()) && old.run('broken') === undefined, '前の版の印が残っていても、こわれた物としない');
});

test('セットの量の欄: 数でない字を打ったまま作り直しても、画面に NaN を出さない', () => {
  const a = load({ guide: 1 });
  a.run("foodSheet(0); fs.set={name:'',items:[{n:'卵',g:'NaN',v:vec({kcal:100})}]}; setForm()");
  const html = a.run("$('#fbody').innerHTML");
  assert(html.includes('data-si="0"') && !html.includes('value="NaN"'));
});

/* ===== 押したときの動き(プルルン) ===== */
/* 偽の画面に、さがし方ごとの部品を置く。rebuild() は「画面を作り直した」(部品が新しくなった)のまね。CSS の変数は index.html から読む */
const CSSVAR = n => { const m = HTML.match(new RegExp(n + ':([^;]+);')); return m ? m[1].trim() : ''; };
const JLDOM = `
var EL = {}, mk = q => ({ q, style: {}, dataset: {}, setAttribute() {}, classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); }, toggle(c, on) { on ? this.s.add(c) : this.s.delete(c); } } });
document.querySelectorAll = q => /^(nav button\\[|#view \\.sum\\[|#view \\.rem|#fgo$)/.test(q) ? [EL[q] || (EL[q] = mk(q))] : [];
var rebuild = () => { EL = {}; };
var moving = () => Object.keys(EL).filter(q => EL[q].classList.s.has('jl') || EL[q].classList.s.has('jr')).map(q => q + ' ' + [...EL[q].classList.s].join('.') + ' ' + EL[q].style.animationDelay);
var VARS = ${JSON.stringify({ '--jl-t': CSSVAR('--jl-t'), '--jr-t': CSSVAR('--jr-t'), '--jl-late': CSSVAR('--jl-late') })};
getComputedStyle = () => ({ getPropertyValue: n => VARS[n] || '' });
`;
test('動き: 数字は CSS の1か所だけ。長さは 0.6秒以内で、大きさ・位置・透明度だけを動かし、くり返さない', () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1];
  const sec = v => (/ms$/.test(v) ? parseFloat(v) / 1000 : parseFloat(v));
  for (const n of ['--jl-t', '--jr-t', '--jl-late', '--up-t', '--press-t', '--run-t', '--crown-t']) assert(sec(CSSVAR(n)) > 0 && sec(CSSVAR(n)) <= 0.6, n + '=' + CSSVAR(n));
  assert(sec(CSSVAR('--jl-late')) + sec(CSSVAR('--jr-t')) <= 1, '待ちを入れても1秒以内');
  for (const k of ['jl', 'jr', 'jd', 'upin', 'runin', 'namein']) {
    const frames = css.match(new RegExp('@keyframes ' + k + '\\{((?:[^{}]*\\{[^{}]*\\})+)\\}'));
    assert(frames && css.split('@keyframes ' + k + '{').length === 2, k + ' は1つだけ');
    const props = [...frames[1].matchAll(/\{([^{}]*)\}/g)].flatMap(m => m[1].split(';').filter(Boolean).map(d => d.split(':')[0].trim()));
    assert(props.length && props.every(x => ['scale', 'translate', 'opacity'].includes(x)), k + ': ' + props.join(','));
  }
  assert(css.includes('.jl{animation:jl var(--jl-t) ease-out}') && css.includes('.jr{animation:jr var(--jr-t) ease-out}') && css.includes('.jd{animation:jd var(--jr-t) ease-out}'));
  assert(!/animation:[^;}]*\b(jl|jr|jd|upin|runin|namein)\b[^;}]*(infinite|\d)/.test(css), '長さを別に書かない・くり返さない');
  assert(/\.undo\{[^}]*animation:upin var\(--up-t\) var\(--spring\)\}/.test(css));
  assert(css.includes('button:active{transform:scale(var(--press-s))}') && css.includes('.add:active,nav button:active svg{scale:var(--press)}'));
  assert(/@media \(prefers-reduced-motion:reduce\)\{\*:not\(\.zm \*\),\*::before,\*::after\{transition:none!important;animation:none!important\}\}/.test(css), '動きを減らす設定では、全部止める(「キャラを動かす」を選んだ人の、キャラの箱の中だけは別)');
  // スクリプトには、動きの長さを書かない(class を付けるのは jlPut だけ)
  assert.strictEqual(APPSRC.split("classList.add(j.c)").length, 2);
  assert(!/classList\.add\('j[lrd]'\)|animation\s*=|\.animate\(/.test(APPSRC));
  // 入力の欄・消すボタン・多め の表示には付けない:付ける相手は、このさがし方だけ
  const targets = [...APPSRC.matchAll(/jelly\(([^)]*)\)/g)].map(m => m[1]).filter(x => x && !/^q,c/.test(x));
  assert.deepStrictEqual(targets.filter(x => x !== "'#view .zline span','jr'"), ["`#view .sum[data-ms=\"${m}\"]`,'jr',late", "S.hideK?'#view .rem-word':'#view .rem b',S.hideK?'jr':'jl',late", "snsFoQ(who,id", "snsBtnQ(who,id,'snsgb',r.gb", "'#view .snsfol','jr'", "'#snsnew','jr'", "'#fgo'", "'#fbar p b'", '`#fbody .qa[data-id="${id}"]`', "'#fgo'", '`.bldt:has([data-i="${i}"]', '`nav button[data-v="${d.v}"] svg`', "'#view .coach span','jr'"]);
});
test('動き: さがして「＋」を押すと、その「＋」がぷるんとして、終わってから言葉が消える。打ち直したら消さず、続けて押したら待ち直す', () => {
  const a = load({ guide: 1 });
  a.run(JLDOM); const T = timers(a);
  a.click('food', { m: '2' });
  a.run("fs.q='ビール'; foodRows()");
  const id = a.run("rowKey(allFoods().find(f=>f[0]==='ビール'))"), n = () => a.run("getDay(cur).foods.length");
  const last = () => a.run('T.filter(x=>x[1]===cssMs("--jl-t")).slice(-1)[0][0]()');
  a.click('qadd', { id });
  assert.strictEqual(n(), 1); assert.strictEqual(a.run('fs.q'), 'ビール', '動いている間は、一覧を残す');
  assert(a.json('jlNow.map(j=>j.q)').includes(`#fbody .qa[data-id="${id}"]`), '押した「＋」が動く');
  a.run("fs.q='ビール 黒'"); last(); assert.strictEqual(a.run('fs.q'), 'ビール 黒', '打ち直した言葉は消さない');
  a.run("fs.q='ビール'"); a.click('qadd', { id }); const c = a.run('T.length'); a.click('qadd', { id });
  a.run(`T[${c - 1}][0]()`); assert.strictEqual(a.run('fs.q'), 'ビール', '続けて押したら、前の待ちは無くなる');
  last(); assert.strictEqual(a.run('fs.q'), '', '終わったら消える');
});
test('グー・ブー: 絵は小さく(気持ちの絵と同じくらい)、押す前は字も線と同じグレー。グーは弾み、ブーは沈む', () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1], a = load();
  const size = a.json('GBSHAPE').size; assert(size >= 36 && size <= 40, '絵の幅 ' + size); // 36 より小さいと、字が 10px を切る
  assert(/\n\.gbb\{[^}]*color:var\(--edge\);min-width:44px;min-height:44px\}/.test(css), '押す前の字はグレー。押す所は 44px');
  assert(/\.gbf\{fill:var\(--card\);stroke:var\(--edge\)/.test(css) && /\.gbt\{fill:currentColor\}/.test(css), '線と字は、同じグレー');
  assert(css.includes('.gbb .gbi.on{--gc:var(--goo);color:var(--gc)}') && css.includes('.gbi.on.boo{--gc:var(--boo)}') && css.includes('.gbi.on .gb2 .gbf{stroke:var(--bg)}'), '押すと、線が二重になり、グーは赤、ブーは青');
  assert(APPSRC.includes("jelly(snsBtnQ(who,id,'snsgb',r.gb),r.gb>0?'jl':'jd')"), 'グーは弾み、ブーは沈む');
  assert(/@keyframes jd\{[^\n]*translate:0 4px/.test(css), '沈むのは下へ');
});
test('動き: 下のメニューは、押した絵だけが1回弾む。作り直しではくり返さず、途中なら新しい部品で続きから。日を移る・別の所から移るときは動かない', () => {
  const a = load({ guide: 1 });
  a.run(JLDOM);
  a.click('tab', { v: 'history' });
  assert.deepStrictEqual(a.json('moving()'), ['nav button[data-v="history"] svg jl 0ms']);
  assert.strictEqual(a.run('tab'), 'history');
  a.run("EL['nav button[data-v=\"history\"] svg'].classList.remove('jl'); jlNow[0].t-=200; rebuild(); render()"); // 0.2秒後に作り直された
  assert.deepStrictEqual(a.json('moving()'), ['nav button[data-v="history"] svg jl -200ms'], '続きから');
  a.run('render(); keepRender()');
  assert.deepStrictEqual(a.json('moving()'), ['nav button[data-v="history"] svg jl -200ms'], '同じ部品に付け直さない');
  a.run("jlNow[0].t-=400; rebuild(); render(); render()"); // 長さを過ぎた
  assert.deepStrictEqual(a.json('moving()'), []);
  assert.strictEqual(a.run('jlNow.length'), 0, '過ぎたら忘れる');
  a.click('day', { n: '-1' }); a.click('goto', { k: a.run('TODAY()') }); a.run('render(); softRender()');
  assert.deepStrictEqual(a.json('moving()'), []);
  assert.strictEqual(a.run('jlNow.length'), 0);
  // 終わったら印を外す
  const el = { classList: { gone: [], remove(c) { this.gone.push(c); } }, style: { animationDelay: '-3ms' } };
  a.handlers.animationend.forEach(f => { f({ animationName: 'jl', target: el }); f({ animationName: 'pop', target: el }); });
  assert.deepStrictEqual(el.classList.gone, ['jl']); assert.strictEqual(el.style.animationDelay, '');
  // おかしな値では、さがさない
  a.click('tab', { v: 'x"] *,[y="' });
  assert.strictEqual(a.run('jlNow.length'), 0);
});
test('色: 選んだ印と体重の線に、運動の色(--move)を使わない', () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1];
  const on = css.match(/(?:\.chip(?:\.s)?\.on|\.course\.on|\.rb\[aria-pressed="true"\])\{[^}]*\}/g);
  assert(on.length >= 3, String(on));
  assert.deepStrictEqual(on.filter(r => /--move/.test(r)), []);
  assert(!/<polyline[^>]*--move/.test(APPSRC));
});
const realDlg = a => a.run('ask=askReal; tell=tellReal; askText=askTextReal');
test('確認の窓: 自前の黒い窓で聞く。はいのときだけ進み、やめると何も変わらない', () => {
  assert(!/(^|[^\w.])(confirm|alert|prompt)\(/m.test(APPSRC), 'ブラウザの白い窓を使わない');
  const a = load(); realDlg(a);
  const box = () => a.$('#dlg').innerHTML;
  a.run("S.my={0:[1,2]}"); a.click('myreset');
  assert(box().includes('初期値に戻します') && box().includes('data-act="dlgno"') && a.$('#dlg').hidden === false && a.$('main').inert && a.$('nav').inert && a.$('#sheet').inert);
  a.click('dlgno'); assert.deepStrictEqual(a.json('S.my'), { 0: [1, 2] }); assert(a.$('#dlg').hidden && !a.$('main').inert);
  a.click('dlgok'); assert.deepStrictEqual(a.json('S.my'), { 0: [1, 2] }, '閉じたあとに押しても進まない');
  a.click('myreset'); a.click('dlgok'); a.click('dlgok'); assert.deepStrictEqual(a.json('S.my'), {});
  // 消す操作は赤いボタン。下から出る窓の中からでも、閉じたあとは元の窓に戻る
  a.run("S.sets=[{n:'<b>朝',items:[]}]; foodSheet(0)"); a.click('delset', setId(a, 'sets', '<b>朝'));
  assert(box().includes('btn del') && box().includes('&lt;b&gt;朝') && !box().includes('<b>朝'), 'HTML として読ませない');
  a.click('dlgno'); assert(!a.$('#sheet').inert && a.$('main').inert, '下から出る窓は、まだ開いている');
  assert.strictEqual(a.run('S.sets.length'), 1);
  // お知らせが重なったら、順に出す
  a.run("tell('1つめ'); tell('2つめ')"); assert(box().includes('1つめ') && !box().includes('dlgno'));
  a.click('dlgok'); assert(box().includes('2つめ')); a.click('dlgok'); assert(a.$('#dlg').hidden);
  // Esc は、確認の窓だけを閉じる
  const key = (k, id) => a.handlers.keydown.forEach(f => f({ key: k, target: { id, blur() {} }, preventDefault() {} }));
  a.run("tell('x')"); key('Escape'); assert(a.$('#dlg').hidden && a.run("document.body.classList.contains('open')"));
});
test('確認の窓: IDは、形が違うと窓を閉じずに知らせる', () => {
  const a = load(); realDlg(a); a.click('cjoin');
  a.$('#dlgi').value = 'short'; a.click('dlgok');
  assert(!a.$('#dlg').hidden && a.$('#dlge').textContent.includes('形が違います') && a.$('#dlge').hidden === false);
  a.$('#dlgi').value = ' ' + CODE.toUpperCase() + ' '; a.click('dlgok');
  assert(a.$('#dlg').hidden && a.sheet().includes('data-act="cjoingo"'));
});
test('記録が消えにくくする知らせ: iPhone・iPad のブラウザで、記録がある人にだけ1行出し、×で消える', () => {
  const nav = { iphone: "navigator.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)'", ipad: "navigator.platform='MacIntel'; navigator.maxTouchPoints=5", mac: "navigator.platform='MacIntel'; navigator.maxTouchPoints=0", android: "navigator.userAgent='Mozilla/5.0 (Linux; Android 15)'", home: "navigator.userAgent='iPhone'; navigator.standalone=true" };
  for (const [k, code] of Object.entries(nav)) {
    const a = load({ guide: 1 }), on = k === 'iphone' || k === 'ipad'; a.run(code);
    assert(!a.view().includes('whome'), k + ': 記録が無いうちは出さない');
    a.run('flat(0,500)'); assert.strictEqual(a.view().includes('data-act="whome"'), on, k);
    a.run("tab='settings'"); assert.strictEqual(a.view().includes('id="homebox"'), on, k); a.run("tab='today'");
    const w = load(); w.run(code); assert(!w.view().includes('ホーム画面'), k + ': はじめの設定には出さない(2026-12-30)');
    if (on) { a.click('whomex'); assert(!a.view().includes('data-act="whome"')); assert.strictEqual(JSON.parse(a.store['karada.v1']).homeHint, 2); }
  }
  const p = load({ guide: 1 }); p.run("var n=0; navigator.storage={persisted:()=>({then:f=>{f(false);return {catch(){}}}}),persist:()=>{n++}}; keepStorage()");
  assert.strictEqual(p.run('n'), 0, '記録が無いうちは頼まない'); p.run('flat(0,500); keepStorage()'); assert.strictEqual(p.run('n'), 1);
  p.run("navigator.userAgent='Firefox/130'; keepStorage()"); assert.strictEqual(p.run('n'), 1);
});
/* us.html(アメリカ向けを試す入口)を、本物の部品で動かし、できあがった画面を返す */
async function usPage() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'us.html'), 'utf8').match(/<script>\n([\s\S]*)<\/script>/)[1]; let html = '';
  const ctx = { console: { error: e => { throw e; } }, fetch: async u => ({ ok: true, text: async () => fs.readFileSync(path.join(__dirname, '..', u), 'utf8') }),
    document: { open() {}, close() {}, write: x => { html += x; }, getElementById: () => ({}) } };
  await vm.runInNewContext(code, ctx);
  return html;
}
test('会社の商品のファイル: 番号が合うときだけつなぐ。無くても、ふつうの食品で動き、記録は変わらない', async () => {
  const B = require('../tools/build_foods.js'), r = B.generate();
  assert.strictEqual(COTEXT, r.co.text, 'foods-jp-co.js がずれています: node tools/build_foods.js --write');
  assert(HTML.includes(`<script src="foods-jp-co.js?v=${r.co.v}"></script>\n<script>`) && HTML.includes(`\nconst COV='${r.co.v}';`), '読む <script> の番号と、アプリが求める番号が同じ');
  const TEST = HTML.replace('const TERMS=1;', 'const TERMS=0;'), without = [scriptOf(TEST, ''), scriptOf(TEST, COTEXT.replace(`v:'${r.co.v}'`, "v:'old'"))], full = load({ guide: 1 });
  const co = r.rows.filter(x => x['会社']), n = full.run('FOODS.length'), maker = co.find(x => x['名前'].startsWith('白い恋人 ホワイト')), i = full.run(`FID.indexOf('${maker['番号']}')`);
  assert.strictEqual(n, r.foods.length); assert(i >= n - co.length, '会社の商品は後ろ'); assert.strictEqual(full.run(`FOODS[${i}][0]`), maker['名前']);
  for (const k of ['FID', 'YOMI', 'GRP', 'SHOW']) assert.strictEqual(full.run(k + '.length'), n, k);
  assert(full.run('NOWT.every(id=>UNIT[id])') && !full.run('coBar()'));
  // 会社の商品の記録とセットを持つ人が、読めなかった日に開く
  const e = { id: 'f1', n: maker['名前'], fid: maker['番号'], g: 20, m: 1, v: full.json(`rowV(FOODS[${i}])`) }, today = full.run('TODAY()');
  const state = { guide: 1, days: { [today]: { foods: [e], ex: [] } }, sets: [{ id: 's-1', n: 'おやつ', items: [{ ...e, id: undefined }] }], myFoods: [] };
  const kcal = load(state).run('totals(getDay(TODAY())).t[IX.kcal]');
  for (const sc of without) {
    const a = load(JSON.parse(JSON.stringify(state)), {}, sc), before = a.json('S.days');
    assert.strictEqual(a.run('FOODS.length'), n - co.length); assert(a.run('NOWT.every(id=>UNIT[id])'), '重さの無い食品の一覧に、読めていない物を残さない');
    assert.strictEqual(a.run('totals(getDay(TODAY())).t[IX.kcal]'), kcal); assert(a.view().includes(maker['名前']));
    for (const act of [() => a.click('mealview', { m: '1' }), () => a.click('editfood', { id: 'f1' }), () => { a.run('foodSheet(1)'); a.run("fs.q='ごはん';foodRows()"); }]) act();
    assert(listed(a).includes('ごはん(白米)')); assert(a.$('#flist').innerHTML.includes('data-act="coload"') && a.$('#flist').innerHTML.includes('会社の商品を、まだ読めていません'));
    a.run("fs.q='白い恋人';foodRows()"); assert(a.$('#flist').innerHTML.includes('data-act="coload"'), '見つからないときも、読めていないと分かる');
    a.click('useset', { id: 's-1' });
    const F = a.json('S.days[TODAY()].foods'); assert.strictEqual(F.length, 2); assert(F.every(x => x.fid === maker['番号'] && x.n === maker['名前']), '番号を落とさない'); assert.deepStrictEqual(F[0], before[today].foods[0]);
    // 読み直す:番号の合う物が届いたら開き直す。届かない・古いときは、知らせるだけ
    let reply = null; a.put({ fetch: async () => { if (!reply) throw new Error('net'); return { ok: true, text: async () => reply }; } });
    await a.run('coLoad()'); reply = COTEXT.replace(`v:'${r.co.v}'`, "v:'old'"); await a.run('coLoad()'); assert(!a.reloads && a.alerts.length === 2 && a.alerts[1].includes('まだ読めませんでした'));
    reply = COTEXT; await a.run('coLoad()'); assert.strictEqual(a.reloads, 1);
  }
});

/* sw.js を、偽の控えと通信で動かす。net は 住所 → { body } か、null(つながらない) */
function worker(net) {
  const store = new Map(), on = {}, base = 'https://x.test/karada/', log = [];
  const res = (body, status = 200) => ({ ok: status === 200, status, redirected: false, body, text: async () => body, clone() { return res(body, status); } });
  const abs = u => (typeof u === 'string' ? u : u.url), boxOf = n => store.get(n) || store.set(n, new Map()).get(n);
  const open = async n => { const m = boxOf(n); return { match: async u => m.has(abs(u)) ? m.get(abs(u)).clone() : undefined, put: async (u, r) => { m.set(abs(u), r); }, delete: async u => m.delete(abs(u)), keys: async () => [...m.keys()].map(url => ({ url })), addAll: async L => { for (const u of L) m.set(abs(u), await get(u)); } }; };
  const get = async u => { log.push(abs(u)); const b = net(abs(u)); if (b == null) throw new Error('net'); return b === 404 ? res('', 404) : res(b); };
  const ctx = { URL, Map, Promise, Error, AbortController, setTimeout: () => 0, clearTimeout() {}, fetch: get, Request: class { constructor(url) { this.url = url; } }, Response: class { constructor(b, o) { return res(b, o.status); } },
    caches: { open, keys: async () => [...store.keys()], delete: async n => store.delete(n), match: async (u, o) => (await open(o.cacheName)).match(u) },
    self: { location: base + 'sw.js', addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim() {} } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'), ctx);
  const fire = async (type, req) => { const wait = []; let out; on[type]({ request: req, waitUntil: p => wait.push(p), respondWith: p => { out = p; } }); const r = out ? await out : undefined; await Promise.all(wait); return r; };
  return { base, log, cached: () => [...[...store.values()].flatMap(m => [...m.keys()])].filter(u => u === base || u.includes('foods-jp-co')).map(u => u.slice(base.length)).sort(),
    install: () => fire('install').then(() => fire('activate')), page: async () => (await fire('fetch', { method: 'GET', mode: 'navigate', url: base })).text(), get: u => fire('fetch', { method: 'GET', mode: 'no-cors', url: base + u }) };
}
test('圏外の控え: 画面と会社の商品を組で控え、版が変わっても混ぜない', async () => {
  const page = v => `<body><script src="foods-jp-co.js?v=${v}"></script>\n<script>const COV='${v}'</script>`, co = v => `var FOODSCO={v:'${v}'}`; let off = false, now = 'aa', coNow = 'aa';
  const w = worker(u => off ? null : u.includes('foods-jp-co') ? (coNow === null ? null : co(coNow)) : u === 'https://x.test/karada/' ? page(now) : 'x'), F = 'foods-jp-co.js?v=';
  await w.install(); assert.deepStrictEqual(w.cached(), ['', F + 'aa']);
  assert.strictEqual(await (await w.get(F + 'aa')).text(), co('aa')); assert.strictEqual(w.log.filter(u => u.includes(F)).length, 1, '同じ番号なら、取り直さない');
  off = true; assert.strictEqual(await w.page(), page('aa')); assert((await w.get(F + 'aa')).ok, '圏外でも、組で開く');
  // 新しい画面が出たが、会社の商品がまだ古い(配っている途中)・つながらない:前の組を残す
  off = false; now = 'bb'; assert.strictEqual(await w.page(), page('bb')); assert.strictEqual((await w.get(F + 'bb')).ok, false, '番号のちがう中身は渡さない'); assert.deepStrictEqual(w.cached(), ['', F + 'aa']);
  coNow = null; await w.page(); off = true; assert.strictEqual(await w.page(), page('aa')); assert((await w.get(F + 'aa')).ok);
  // そろったら入れかわる。ひとつ前は残し、その前は消す
  off = false; coNow = 'bb'; await w.page(); assert.deepStrictEqual(w.cached(), ['', F + 'aa', F + 'bb']);
  now = coNow = 'cc'; await w.page(); assert.deepStrictEqual(w.cached(), ['', F + 'bb', F + 'cc']);
  off = true; assert.strictEqual(await w.page(), page('cc')); assert((await w.get(F + 'cc')).ok);
  // 会社の商品だけ取れない所で初めて入れても、画面は控える
  const n = worker(u => u.includes('foods-jp-co') ? 404 : u === 'https://x.test/karada/' ? page('aa') : 'x'); await n.install(); assert.deepStrictEqual(n.cached(), ['']);
});

test('アメリカ向けの入口: 食品・言葉・単位が替わり、ふだんの記録の置き場所は使わない。日本の画面は変わらない', async () => {
  const html = await usPage(); let flags = '';
  assert(!/'karada[.-](?!us)/.test(html.replaceAll("'karada-us", '')), 'ふだんの置き場所の名前が残っていない');
  assert.strictEqual((html.match(/'karada-us/g) || []).length, (HTML.match(/'karada[.-]/g) || []).length);
  const ctx = load(undefined, { 'karada.v1': 'さわらない' }, scriptOf(html.replace(/<head><script>(.*?)<\/script>/, (m, set) => { flags = set; return '<head>'; }).replace('<script>', () => '<script>' + flags + ';')));
  assert(flags); assert.deepStrictEqual(ctx.json('[REGION,LANG,WU.u,FID[0].slice(0,3),START.length]'), ['us', 'en', 'lb', 'us-', 4]);
  assert.strictEqual(ctx.run('FOODS.length'), ctx.run('FID.length')); assert(!html.includes('src="foods-jp-co') && !ctx.run('CO') && !ctx.run('coBar()'), '日本の会社の商品は混ざらない');
  assert(ctx.json('START.flat()').every(id => ctx.json('FID').includes(id)));
  assert.deepStrictEqual(ctx.json('[...new Set(FOODS.map(f=>f[1]))].filter(c=>!CATS.includes(c))'), []);
  // ポンドで入れて、kg で持ち、ポンドで見せる
  ctx.run('S.guide=1'); wput(ctx, ctx.run('TODAY()'), '150');
  assert.strictEqual(ctx.run('S.weight'), 68.039); assert(ctx.run('vGoals()').includes('<b class="num">150</b>'));
  for (let lb = 60; lb < 600; lb += 0.7) assert.strictEqual(ctx.run(`wShow(wRead(${lb.toFixed(1)}))`), +lb.toFixed(1));
  const find = q => ctx.json(`findFoods(FOODS.map((f,i)=>[f,i]),qForms('${q}')).slice(0,5).map(([f])=>f[0])`);
  assert(find('eggs').every(n => /\begg/i.test(n)) && find('egg').every(n => !/eggplant/i.test(n)));
  const said = Object.entries({ '2 eggs and toast': 'Egg, boiled or poached 100 + White toast 25', 'a slice of pizza': 'Cheese pizza slice 119', 'mac and cheese': 'Mac and cheese 230', 'peanut butter and jelly sandwich': 'Peanut butter sandwich 92', 'a glass of milk': 'Milk 244',
    'coffee with milk': 'Black coffee 240 + Milk 244', 'rice': 'White rice, cooked 158', 'greek yogurt': 'Yogurt, Greek, plain 150', 'chicken caesar salad': 'Caesar salad, no dressing 79 ?', 'cherry': 'Cherries 150' })
    .filter(([q, want]) => ctx.json(`parseBulk(${JSON.stringify(q)},1).map(l=>(l.f?l.f[0]+' '+Math.round(l.g):'×'+l.raw)+(l.unsure?' ?':''))`).join(' + ') !== want).map(x => x[0]);
  assert.deepStrictEqual(said, [], '英語の言い方');
  assert.strictEqual(ctx.store['karada.v1'], 'さわらない'); assert(ctx.store['karada-us.v1']);
  const jp = load(); assert.deepStrictEqual(jp.json('[REGION,WU.u,wShow(68.03),wRead(68.03)]'), ['jp', 'kg', 68.03, 68.03]);
});
test('はじめに: ブロッコ Z が走ってくるのは、開いて最初の1回だけ', () => {
  const a = load(), h = () => a.run('vWelcome()').includes('wl-name run');
  assert(a.$('#view').innerHTML.includes('wl-name run'), '開いたとき'); assert(!h(), '作り直し');
  a.run('wGo(2)'); assert(!h()); a.run('wGo(1)'); assert(!h(), '戻ったとき');
});
test('キャラクターの名前: 日本語の画面では、Z の前後に空白を入れない(ブロッコZ)', () => {
  const root = path.join(__dirname, '..');
  for (const f of ['データ/元/ui.csv', 'データ/ページ/about.html', 'index.html']) assert(!/ブロッコ Z|ブロッコZ /.test(fs.readFileSync(path.join(root, f), 'utf8')), f);
});
test('せりふ: しゃべるキャラは、1人に最低50個', () => {
  const rows = require('../tools/foods_lib.js').readTable(path.join(__dirname, '..', 'データ/元/neta.csv')).rows.filter(r => r['使う所'] !== '動画'), n = {};
  for (const r of rows) { const w = (r['場面'].match(/^(mi|sh|cd|ms|sake)\b/) || ['', 'z'])[1]; n[w] = (n[w] || 0) + 1; }
  for (const w of ['z', 'mi', 'sh', 'cd', 'ms', 'sake']) assert(n[w] >= 50, `${w} は ${n[w]}個`);
});
test('右上の当番:半分はブロミー、残りをシュガ・キャンディー・ムッシュで等分。大事な時はいつもブロミー', () => {
  const a = load({ guide: 1 }), box = () => (a.view().match(/<button class="coach( gasp)?"[\s\S]*?<\/button>/) || [''])[0], who = () => box().match(/data-who="(\w+)"/)[1], say = () => box().match(/<span>([^<]*)<\/span>/)[1];
  const n = {}; for (let i = 0; i < 600; i++) { const w = a.run(`zDraft(${(i + .5) / 600})`); n[w] = (n[w] || 0) + 1; } assert.deepStrictEqual(n, { mi: 300, shuga: 100, candy: 100, mash: 100 });
  a.run("LIMITS.nowMeal=[0,24,24];zDuty='shuga';render()"); assert.strictEqual(who(), 'mi', 'はじめての人には、ブロミーが何をするかを言う');
  a.run("S.days[day(1)]={foods:[{id:'y1',n:'卵',g:50,m:0,v:vec({kcal:70})}],ex:[]}");
  for (const [w, k] of [['shuga', 'sh'], ['candy', 'cd'], ['mash', 'ms']]) {
    a.run(`zDuty='${w}';S.days[TODAY()]={foods:[],ex:[]};coachOn=coachK=null;coachTap=0`);
    assert.strictEqual(who(), w); assert(a.json(`ZN['${k}.ask']`).includes(say())); assert(box().includes('data-act="coach"'), '食事を聞く時も、押すと言葉が変わる(入力は、すぐ下の「＋」。阿部さん 2027-01-01)');
    a.run("rec(0).foods.push({id:'a',n:'卵',g:50,m:1,v:vec({kcal:70})})"); const got = [say()]; for (let i = 0; i < 2; i++) { a.click('coach'); got.push(say()); }
    assert.strictEqual(who(), w); a.click('coach'); assert.strictEqual(who(), { shuga: 'candy', candy: 'mash', mash: 'mi' }[w], '3回押すと、次の人に替わる'); a.run(`zDuty='${w}'`); assert(a.json(`ZN['${k}.good'].concat(ZN['${k}.still'])`).includes(got[0]), '1回目は、ほめる言葉'); assert(a.json(`ZN['${k}.tip']`).includes(got[1]), '2回目は、豆知識'); assert(a.json(`ZN['${k}.any']`).includes(got[2]), '3回目は、いつもの一言'); assert.strictEqual(new Set(got).size, 3);
    assert(box().includes(tx(a, 'sns.face.' + w)), '読み上げは、その人の名前');
    a.run("rec(0).foods.push({id:'b',n:'山もり',g:900,m:1,v:vec({kcal:9000})})"); a.view(); assert.strictEqual(who(), 'mi', '目安をこえた瞬間は、ブロミー'); a.click('coach'); assert.strictEqual(who(), 'mi', '続きも、ブロミーのまま');
    a.run('coachOn=coachK=null;coachGasp=false;coachTap=0'); assert.strictEqual(who(), w); assert(a.json(`ZN['${k}.much'].concat(ZN['${k}.still'])`).includes(say()));
  }
  // 1分より長くはなれて戻ると、くじを引き直す。すぐ戻った時は変わらない
  a.run("Math.random=()=>.6;zDuty='candy'"); const see = (h, ms) => { a.run(`document.hidden=${h};var w0=Date.now();Date.now=()=>w0+${ms}`); (a.handlers.visibilitychange || []).forEach(f => f()); };
  see(true, 0); see(false, 3e4); assert.strictEqual(a.run('zDuty'), 'candy'); see(true, 0); see(false, 61e3); assert.strictEqual(a.run('zDuty'), 'shuga');
  const e = load({ guide: 1 }, undefined, undefined, 'en'); e.run("zDuty='shuga';S.days[day(1)]={foods:[{id:'y1',n:'x',g:50,m:0,v:vec({kcal:70})}],ex:[]}"); assert(!/data-who="(shuga|candy|mash)"/.test(e.view()), '英語のせりふが無い間は、ブロミー');
});

test('ひとこと: 右上はブロミー(様子に合うやさしい言葉。押すと次、時々おすすめ)、左下はブロッコZ(押すと次の話、たまに当たり)。今日だけ。隠せる', () => {
  const a = load({ guide: 1 }), get = c => { const m = a.view().match(new RegExp('<button class="' + c + '"[\\s\\S]*?<span>([^<]*)</span>')); return m && m[1]; }, mi = () => get('coach'), say = () => get('zline'), M = a.json('ZMI'), Z = { ...a.json('ZLINES'), fact: a.json('ZFACT'), nudge: a.json('ZNUDGE') };
  assert(Object.values(Z).flat().concat(Object.values(M).flat()).every(x => x && !/^z\./.test(x) && x.length <= 40), '短い言葉(場面ごとの線は tools/neta.js)');
  assert(Object.entries(M).every(([k, l]) => l.length >= (k === 'gasp' ? 8 : 20)), 'ブロミーの言葉は、どの場面にもある(gasp=目安をこえた瞬間だけの言葉)');
  const only = (got, ...ks) => { const ok = ks.concat('any', 'fact', 'rare').flatMap(k => Z[k]); assert.deepStrictEqual(got.filter(x => !ok.includes(x)), []); for (const k of ks.concat('any', 'fact', 'rare')) assert.deepStrictEqual(Z[k].filter(x => !got.includes(x)), [], k + ' が全部出る'); };
  // 食事を聞いている間(押すと入力へ行く)は、言葉を回さない
  a.run('LIMITS.nowMeal=[0,24,24];render()'); const ask = mi(); assert.strictEqual(ask, tx(a, 'mi.first'), '記録がまだ無い人には、何をするかを言う'); a.run('coachTap=3;render()'); assert.strictEqual(mi(), ask); a.run('coachTap=0');
  // ほめている時:押すと、次の言葉。3回に1回は、足りない栄養素とおすすめ
  a.run("food(0,FOODS[foodAt('jp-0317')].slice(FV),{m:0});render()"); const first = mi(), z0 = say(); assert(M.done0.includes(first), first);
  assert.strictEqual(mi(), first, '作り直しただけでは変わらない');
  const tip = a.run('coachTip()'), got = []; for (let i = 0; i < 9; i++) { a.click('coach'); a.run("zDuty='mi'"); got.push(mi()); }
  assert(tip && got[0] === tip && got[3] === tip && got[6] === tip, '1・4・7回目は、おすすめ: ' + got.join(' / '));
  assert([2, 5, 8].every(i => M.done0.includes(got[i])) && [1, 4, 7].every(i => M.tip.concat(M.any).includes(got[i])) && new Set(got).size >= 6, got.join(' / ')); assert.strictEqual(say(), z0, 'ブロミーを押しても、Zの話は変わらない');
  a.click('znext'); assert(say() !== z0 && mi() === got[8], 'Zを押すと、Zだけ次の話');
  // 全部が出るかは、画面を作り直さずに言葉だけ回す(1000個あるので)
  const all = st => a.json(`(()=>{const k=zTap,o=new Set();for(zTap=0;zTap<${Math.max(...Object.values(Z).map(l => l.length)) * 8};zTap++)o.add(zText('${st}'));zTap=k;return [...o]})()`);
  a.run('S.days={};coachTap=0;zTap=0'); only(all('under'), 'none', 'nudge');
  a.run('flat(0,9000)'); only(all('over'), 'over', 'nudge'); a.run('exr(0,100)'); only(all('over'), 'over', 'move'); a.run('rest(0)'); only(all('over'), 'rest');
  a.run('coachTap=0;zTap=0;render()'); assert(M.rest.includes(mi()), mi()); for (let i = 0; i < 6; i++) { a.click('znext'); assert(Z.rest.concat(Z.any, Z.fact, Z.rare, a.json('ZTOKU')).includes(say()), say()); }
  // 開くたびに、昨日の続きでなく、離れた所から始まる(1日に40回押しても、次の日と重ならない)。阿部さんの案は「当たり」にある
  const day40 = back => { a.run(`cur=shift(TODAY(),-${back})`); const l = a.json("(()=>{const o=[];for(zTap=0;zTap<40;zTap++)o.push(zText('over'));zTap=0;return o})()"); a.run('cur=TODAY()'); return l.filter(x => Z.any.includes(x) || Z.fact.includes(x) || Z.rare.includes(x)); };
  const d0 = day40(0), d1 = day40(1); assert(d0.length > 20 && d0.filter(x => d1.includes(x)).length <= 2, '昨日と同じ話: ' + d0.filter(x => d1.includes(x)).join(' / '));
  assert(['Zとは最強。Zとは究極。…そう信じている。', '転んだら、また立ち上がればいい。前に進め。記録しろ。'].every(x => Z.rare.includes(x)));
  a.run('S.days={}'); const n = a.json(`(()=>{let n=0;for(zTap=0;zTap<800;zTap++)n+=ZFACT.includes(zText('under'));zTap=0;return n})()`); assert(n > 200 && n < 330, '3回に1回は、栄養などの話: ' + n);
  // お酒を記録した日:トックリー → 止めるZ → いつもの話
  assert(!a.run('drank()')); a.run("food(0,FOODS[FOODS.findIndex(f=>f[0]==='ビール')].slice(FV),{m:2});zTap=0;render()"); const who = () => a.view().match(/class="zline"[\s\S]*?data-who="(\w+)"/)[1];
  assert(who() === 'toku' && a.json('ZSAKE.concat(ZTOKU)').includes(say())); a.click('znext'); assert(who() === 'z' && a.json('ZWAIT').includes(say())); a.click('znext'); assert(who() === 'z' && Object.values(Z).flat().includes(say()));
  assert(!/死|一気|イッキ/.test(a.json('ZSAKE.concat(ZWAIT,ZTOKU)').join()), 'お酒と死をつなぐ言葉・一気飲みは言わない');
  // お酒の記録が無い日:9回に1回だけトックリー。お酒の言葉は言わない。Zの話は1つも抜けない
  a.run('S.days={};zTap=0;render()'); const T = a.json('ZTOKU'), seen = a.json("(()=>{const o=[];for(zTap=0;zTap<9*ZTOKU.length;zTap++){const h=zLine('under');o.push([/data-who=\"toku\"/.test(h),h.match(/<span>([^<]*)<\\/span>/)[1]])}zTap=0;return o})()");
  assert(T.length >= 10 && !/酒|飲|一杯|ビール|盃|徳利/.test(T.join()), 'お酒をすすめない'); const tk = seen.filter(x => x[0]); assert(tk.length === T.length && new Set(tk.map(x => x[1])).size === T.length && tk.every(x => T.includes(x[1])), 'トックリーの言葉が全部出る');
  const zs = seen.filter(x => !x[0]).map(x => x[1]); assert.deepStrictEqual(zs, a.json(`(()=>{const o=[];for(let i=0;i<${zs.length};i++)o.push(zText('under',i));return o})()`), 'Zの話は、とばない');
  a.run('cur=day(1)'); assert(mi() === null && say() === null, '前の日には出さない'); a.run('cur=TODAY()');
  a.click('hide', { k: 'hideZ' }); assert(mi() === null && say() === null);
});
test('ブロッコ Z のひとこと: 言い方「ビシッと」を選ぶと、命令形の言葉だけになる。AIに渡す好みにも入る', () => {
  const a = load({ guide: 1 }), say = () => a.view().match(/<button class="zline"[\s\S]*?<span>([^<]*)<\/span>/)[1], H = a.json('ZHARD'), all = Object.values(H).flat(), fact = a.json('ZFACT.concat(ZNUDGE)');
  assert(all.every(x => x && !/^zs\./.test(x) && x.length <= 30), '短い言葉');
  assert.deepStrictEqual(all.filter(x => /デブ|太|痩|体重|食うな|食べるな|だめ|ダメ/.test(x)), [], '体のことと、食べないことは言わない');
  assert(!all.includes(say()), '選ぶ前は、ふつう');
  a.run("S.type=cleanType({tone:'hard'})");
  for (const set of ["", "flat(0,9000)", "exr(0,100)", "rest(0)"]) { a.run(set || '0'); for (let i = 0; i < 60; i++) { assert(all.concat(fact, a.json('ZTOKU')).includes(say()), say()); a.click('znext'); } }
  assert(a.json('typeLines()').some(x => x.includes('ビシッと')));
  a.run("S.type=cleanType({tone:'soft'})"); assert(!all.includes(say()));
});
test('ネタ帳: 表に間違いが無く、番号は1回ずつ。動画の列は、動画の表にある物。アプリに出す物は、いまの表と同じ', () => {
  const r = require('../tools/neta.js').fromApp(), rows = r.rows;
  assert.deepStrictEqual(r.errors, []); assert(rows.length >= 1000); assert.strictEqual(new Set(rows.map(x => x['番号'])).size, rows.length);
  const a = load(); assert.deepStrictEqual(a.json('ZN'), JSON.parse(JSON.stringify(r.app)));
  const movies = fs.readFileSync(path.join(__dirname, '..', 'データ', 'ページ', '動画.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => l.split(',')[0]); assert.deepStrictEqual(rows.filter(x => x['動画'] && !movies.includes(x['動画'])).map(x => x['番号']), []);
});
test('ブロッコ Z の豆知識: 出どころが書いてあり、数字の話は、いまの食品の表と合っている', () => {
  // 新しい話は「確かめ方」や入れる数字を持ち、道具(tools/neta.js)が照らす。ここで見るのは、その前からある話
  const rows = require('../tools/foods_lib.js').readTable(path.join(__dirname, '..', 'データ', '元', 'neta.csv')).rows.filter(r => r['場面'] === 'fact').map(r => ({ ...r, ja: r['日本語'] }));
  assert(rows.length >= 30); assert.deepStrictEqual(rows.filter(r => !r['出どころ']).map(r => r['番号']), []);
  const a = load(), v = (name, k) => { const x = a.json(`(FOODS.find(f=>f[0]===${JSON.stringify(name)})||[])[2+N.findIndex(n=>n[0]===${JSON.stringify(k)})]`); assert(typeof x === 'number', name + ' ' + k); return x; };
  const r = (k, x, y) => v(x, k) / v(y, k), near = (x, y, d) => Math.abs(x - y) <= d;
  const facts = {
    'ゆでると、俺': r('vc', 'ブロッコリー(ゆで)', 'ブロッコリー(生)') < .5 && r('vc', 'ブロッコリー(レンジ)', 'ブロッコリー(生)') > .9,
    '赤パプリカ': r('vc', '赤パプリカ', 'ピーマン') > 2, 'いちご': near(r('vc', 'いちご', 'みかん'), 1.9, .1),
    '鶏もも': near(r('kcal', '鶏もも(皮なし)', '鶏もも(皮あり)'), .6, .03), '納豆': r('fib', '納豆', 'ごぼう') > 1,
    'マヨネーズ': near(v('マヨネーズ', 'f'), 75, 3), 'すいか': r('kcal', 'すいか', 'バナナ') < .5, 'オリーブ油': near(r('kcal', 'オリーブオイル', 'サラダ油'), 1, .02),
    '玄米': near(r('kcal', '玄米ごはん', 'ごはん(白米)'), 1, .04) && r('b1', '玄米ごはん', 'ごはん(白米)') > 2, '焼きのり': near(v('焼きのり', 'p'), 40, 3),
    '枝豆': near(r('p', '枝豆', '卵'), 1, .1), 'クロワッサン': near(r('kcal', 'クロワッサン', '食パン'), 1.6, .05), 'ミニトマト': near(r('vc', 'ミニトマト', 'トマト'), 2, .2),
    'じゃがいもは、チップス': near(r('kcal', 'ポテトチップス', 'じゃがいも'), 9, .4), 'そば': near(r('p', 'そば(ゆで)', 'うどん(ゆで)'), 1.8, .06), '乾いた高野豆腐': near(v('高野豆腐(乾)', 'p'), 50, 3),
    '減塩しょうゆ': near(r('salt', '減塩しょうゆ', '醤油'), .6, .05), '木綿豆腐': r('p', '木綿豆腐', '絹ごし豆腐') > 1, '芽キャベツ': r('vc', '芽キャベツ(ゆで)', 'キャベツ') > 2,
    'ダブチと': v('ダブルチーズバーガー', 'kcal') + v('マックフライポテトM', 'kcal') + v('マクドナルドのコーラM', 'kcal') === 1015, 'ポテトM': near(r('kcal', 'マックフライポテトM', 'ダブルチーズバーガー'), .9, .02),
    '木綿豆腐は1丁': v('木綿豆腐', 'p') * 3 === 21, '鶏むね100g': near(v('鶏むね(皮なし)', 'p'), 23, .5), '枝豆は小鉢': near(v('枝豆', 'p') * .45, 5, .3), '卵1個と納豆': v('卵', 'p') * .5 + v('納豆', 'p') * .45 > 13,
    '卵1個、鶏むね': near(v('卵', 'p') * .5 + v('鶏むね(皮なし)', 'p') + v('木綿豆腐', 'p') * 3, 50, .5), 'ツナ缶': near(r('kcal', 'ツナ缶(水煮)', 'ツナ缶(油漬)'), .25, .03), 'ビタミンCは1日': v('赤パプリカ', 'vc') * .7 > 100, 'レンジの俺': v('ブロッコリー(レンジ)', 'vc') * .8 > 100, 'ビタミンDは1日': v('生鮭(白鮭)', 'd') * .8 > 9,
    'ご飯1杯': (v('ごはん(白米)', 'c') - v('ごはん(白米)', 'fib')) * 1.5 > 50 && v('ごはん(白米)', 'sug') * 1.5 > 50, 'しらたき': v('しらたき', 'fib') / v('しらたき', 'c') > .9, 'おからパウダー': near(v('おからパウダー', 'fib') / v('おからパウダー', 'c'), .8, .05),
  };
  assert.deepStrictEqual(Object.keys(facts).filter(k => !facts[k]), [], '表の数字と合わない話');
  const fromTable = rows.filter(x => x['出どころ'].includes('foods.csv') && !x['確かめ方'] && !/\{\w/.test(x.ja)); assert.deepStrictEqual(fromTable.filter(x => !Object.keys(facts).some(k => x.ja.startsWith(k))).map(x => x.ja), [], '確かめ方の無い話');
  // 宣伝の動画(tools/short.html)に出す数字も、同じ表と照らす
  const sh = fs.readFileSync(path.join(__dirname, '..', 'tools', 'short.html'), 'utf8'), { SET, CARB } = new Function(sh.match(/const SET = [^\n]+/)[0] + ';return {SET,CARB}')();
  assert.deepStrictEqual(SET.map(x => x[1]), ['ダブルチーズバーガー', 'マックフライポテトM', 'マクドナルドのコーラM'].map(n => v(n, 'kcal'))); assert(sh.includes(`'${SET.reduce((s, x) => s + x[1], 0).toLocaleString('en-US')}だ。'`));
  assert.deepStrictEqual(CARB.map(x => x.slice(1)), CARB.map(x => [v(x[0], 'c'), v(x[0], 'fib')]));
  const LIST = new Function(sh.match(/const LIST = [^\n]+/)[0] + ';return LIST')();
  for (const [k, , list, , sum] of Object.values(LIST)) { let t = 0; for (const [n, val, , of] of list) { const x = of.reduce((s, [f, g]) => s + v(f, k) * g / 100, 0); t += x; assert(near(x, val, .0501), `${n}: 表では ${x}`); } if (sum) assert.strictEqual(Math.round(t), sum); }
});
test('AIにまかせる: 文が「AI待ち」で残り、合計に入らず、直せて、消せて、元に戻せる', () => {
  const a = load({ guide: 1 }), asks = () => a.json("(getDay(cur).notes||[]).filter(n=>n.ask!=null)");
  a.run("S.days={};foodSheet(1);bulkAct('bulk',{})");
  assert(!a.$('#fbody').innerHTML.includes('data-act="bulkask"'), 'AIをつないでいないときは、ボタンを出さない');
  a.run("C={token:'t'.repeat(48),known:{},queue:[],ai:true};cstat='ok';bulkDraw()");
  assert(a.$('#fbody').innerHTML.includes('data-act="bulkask"'));
  a.run("$('#bulk').value='  ';bulkAct('bulkask',{})"); assert.strictEqual(asks().length, 0, '空では残さない');
  a.run("$('#bulk').value='あ'.repeat(LIMITS.bulkText+1);bulkAct('bulkask',{})"); assert.strictEqual(asks().length, 0, '長すぎる文は切らずに止める');
  a.run("toggleSkip(1);foodSheet(1);bulkAct('bulk',{});$('#bulk').value='鶏むね肉を手のひらくらい<b>';bulkAct('bulkask',{})");
  let [n] = asks(); assert.strictEqual(asks().length, 1); assert.strictEqual(n.ask, 1); assert(/^ask-[A-Za-z0-9]{1,30}$/.test(n.id)); assert(/^\d\d:\d\d$/.test(n.at));
  assert.strictEqual(a.run('skipped(cur,1)'), false, '「食べなかった」は外れる');
  assert.strictEqual(a.run('totals(getDay(cur)).t[0]'), 0); assert(a.view().includes('AI待ち') && a.view().includes('&lt;b&gt;') && !a.view().includes('くらい<b>'));
  assert.deepStrictEqual(a.json('getDay(cur).notes.filter(isMemo)'), [], 'ふつうのメモには出さない');
  a.click('askedit', { id: n.id }); a.click('askbulk'); a.run("$('#bulk').value='ごはん軽く1杯';bulkAct('bulkask',{})");
  assert.deepStrictEqual(asks().map(x => [x.id, x.text]), [[n.id, 'ごはん軽く1杯']], '直しても1件のまま');
  a.click('askdel', { id: n.id }); assert.strictEqual(asks().length, 0); a.click('undo'); assert.strictEqual(asks()[0].id, n.id);
  // 自分で読み取って入れたら、待ちは消える
  a.click('askedit', { id: n.id }); a.click('askbulk'); a.run("$('#bulk').value='ごはん150g';bulkAct('bulkread',{});fs.bulk.lines.forEach(l=>l.unsure=false);bulkAct('bulkadd',{})");
  assert.strictEqual(asks().length, 0); assert.strictEqual(a.run('getDay(cur).foods.length'), 1);
  // 直している間にAIが済ませたら、書きかえない
  a.run("getDay(cur).notes.push({id:'ask-z',text:'もと',ask:1,at:'12:00'});render()"); a.click('askedit', { id: 'ask-z' }); a.click('askbulk');
  a.run("getDay(cur).notes.find(n=>n.id==='ask-z').done=true;$('#bulk').value='べつ';bulkAct('bulkask',{})");
  assert.deepStrictEqual(asks().map(x => [x.text, x.done]), [['もと', true]]); assert(a.view().includes('もとの文'));
  // 600字まで、同期と読み込みで切れない
  const long = 'あ'.repeat(a.run('LIMITS.bulkText')); assert.strictEqual(a.json(`cleanNote({text:'${long}',ask:0,at:'09:00'})`).text.length, long.length);
  assert.deepStrictEqual(a.json("cleanNote({text:'x',ask:9,done:true})"), { text: 'x' });
});
test('動き: 「視差効果を減らす」では、何も付けない', () => {
  const a = load({ guide: 1 });
  a.run(JLDOM + 'matchMedia = q => ({ matches: /reduced-motion/.test(q) });');
  a.click('tab', { v: 'history' });
  a.run("foodSheet(1); addCopies([{n:'卵',g:100,v:vec({kcal:viewStats().lo+10})}],1); closeSheet()");
  assert.deepStrictEqual(a.json('moving()'), []);
  assert.strictEqual(a.run('jlNow.length'), 0);
});
test('動き: 食品を足すと、下の帯のボタンが弾み、閉じると、その食事の合計が弱く動く。「少なめ → 範囲内」のときだけ大きい数字も動き、その日に1回まで', () => {
  const a = load({ guide: 1 });
  a.run(JLDOM);
  const late = parseFloat(CSSVAR('--jl-late')) * 1000 + 'ms';
  assert.strictEqual(a.run('heroState()'), 'under');
  for (const m of [0, 1, 2, 3]) assert(a.view().includes(`class="sum num" data-ms="${m}"`), '食事の合計に目印');
  a.run('foodSheet(1)');
  assert.deepStrictEqual(a.json('moving()'), [], '開いただけでは動かない');
  a.run("addCopies([{n:'卵',g:100,v:vec({kcal:50})}],1)");
  assert.deepStrictEqual(a.json('moving()'), ['#fgo jl 0ms']);
  a.run("EL['#fgo'].classList.s.clear(); unadd(0)"); // 戻すと、ボタンの形が書きかわる(動きの途中なら続ける)
  assert.deepStrictEqual(a.json('moving()'), ['#fgo jl 0ms']);
  a.run('rebuild(); jlNow=[]; closeSheet()');
  assert.deepStrictEqual(a.json('moving()'), [], '全部戻して閉じたら、動かない');
  // 少なめのまま
  a.run("foodSheet(2); addCopies([{n:'卵',g:100,v:vec({kcal:50})}],2); rebuild(); jlNow=[]; closeSheet()");
  assert.deepStrictEqual(a.json('moving()'), [`#view .sum[data-ms="2"] jr ${late}`]);
  // 少なめ → 範囲内
  a.run("rebuild(); jlNow=[]; foodSheet(1); addCopies([{n:'ごはん',g:100,v:vec({kcal:viewStats().lo})}],1); rebuild(); jlNow=[]; closeSheet()");
  assert.strictEqual(a.run('heroState()'), 'ok');
  assert.deepStrictEqual(a.json('moving()').sort(), [`#view .rem b jl ${late}`, `#view .sum[data-ms="1"] jr ${late}`]);
  assert(a.view().includes('<p class="rem"><b class="num"'));
  // 同じ日の2回目(消して、また入れた)は、大きい数字を動かさない
  a.run("S.days[cur].foods=S.days[cur].foods.filter(e=>e.n!=='ごはん'); rebuild(); jlNow=[]; keepRender()");
  assert.deepStrictEqual(a.json('moving()'), [], '消したとき・作り直しただけでは動かない');
  a.run("foodSheet(1); addCopies([{n:'ごはん',g:100,v:vec({kcal:viewStats().lo})}],1); rebuild(); jlNow=[]; closeSheet()");
  assert.deepStrictEqual(a.json('moving()'), [`#view .sum[data-ms="1"] jr ${late}`]);
  // 「多め」になったときは、大きい数字を動かさない
  const b = load({ guide: 1 });
  b.run(JLDOM + "foodSheet(0); addCopies([{n:'ごちそう',g:100,v:vec({kcal:viewStats().hi+500})}],0); rebuild(); jlNow=[]; closeSheet()");
  assert.strictEqual(b.run('heroState()'), 'over');
  assert.deepStrictEqual(b.json('moving()'), [`#view .sum[data-ms="0"] jr ${late}`]);
  // カロリーを隠している人は、言葉を弱く
  const c = load({ guide: 1 });
  c.run(JLDOM + "S.hideK=true; foodSheet(3); addCopies([{n:'ごはん',g:100,v:vec({kcal:viewStats().lo})}],3); rebuild(); jlNow=[]; closeSheet()");
  assert.deepStrictEqual(c.json('moving()').sort(), [`#view .rem-word jr ${late}`, `#view .sum[data-ms="3"] jr ${late}`]);
  // 直す・消す・運動の窓では動かない
  const d = load({ guide: 1 });
  d.run(JLDOM + "food(0,vec({kcal:100}),{m:0,id:'f1',n:'卵'}); render(); delRecs(TODAY(),[{key:'foods',id:'f1'}])");
  d.click('undo'); d.click('ex'); d.click('close');
  assert.deepStrictEqual(d.json('moving()'), []);
  assert.strictEqual(d.run('jlNow.length'), 0);
});

/* ===== みんなの日記(SNS。試し)の土台 =====
   設計は 調査/SNS_最初の版の設計.md(合格の線は 9章)。裏側は、アプリの中の見本(snsMock)。返事の形は server/draft_sns.sql の頭の一覧。 */
const snsCall = (a, fn, args, as) => a.json(`snsMock.call(${JSON.stringify(fn)},${JSON.stringify(args || {})}${as ? ',' + JSON.stringify(as) : ''})`);
const snsErr = (a, fn, args, as) => a.run(`(()=>{try{snsMock.call(${JSON.stringify(fn)},${JSON.stringify(args || {})}${as ? ',' + JSON.stringify(as) : ''});return ''}catch(e){return e.message}})()`);
/* スイッチを入れて、参加した人 */
const snsIn = state => { const a = load({ guide: 1, snsTry: true, ...state }); a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'テストの人',p_agree:true}))"); return a; };
/* 流れを最後まで読む */
const snsAll = (a, tab, same, as) => { const out = []; let next = null, n = 0; do { const r = snsCall(a, 'sn_flow', { p_tab: tab || 'all', p_same: !!same, p_next: next }, as); out.push(...r.items); next = r.next; assert(++n < 20); } while (next); return out; };
const snsIds = L => L.map(e => e.id);

test('SNS: IDの無い人にも「みんな」は出る。案内だけで、見本の人は出さない。裏側を呼ばず、保存も増えない', async () => {
  let calls = 0; const a = load({ guide: 1 }); a.put({ fetch: () => { calls++; return Promise.reject(new Error('net')); } });
  a.run(RICH); a.run("note(0,{id:postId(day(0),'m1'),text:'ひるごはん',post:'m1',at:'12:00'})");
  assert.strictEqual((HTML.match(/<nav>([\s\S]*?)<\/nav>/)[1].match(/data-v="sns"/g) || []).length, 1, '下のメニューに、いつも1つある');
  assert.strictEqual(a.run('snsOn()'), false); a.run('save()');
  const before = [a.json('localEntries()'), a.json('settingsOut()')];
  a.run("putPost(day(0),'m1','ひるごはん',false,null,'flow')");   // 出し方を渡しても、付かない
  assert.strictEqual(a.run("postOf(day(0),'m1').pub"), undefined);
  assert.deepStrictEqual([a.json('localEntries()'), a.json('settingsOut()')], before);
  a.click('tab', { v: 'sns' }); await tick(); const v = a.view(); assert.strictEqual(a.run('tab'), 'sns'); clean(v, 'みんなの案内');
  assert(v.includes(tx(a, 'sns.join.needId')) && v.includes('data-act="cstart"') && v.includes('data-act="cjoin"') && !v.includes('data-act="snsstep"') && !v.includes('(見本)') && !v.includes(tx(a, 'sns.demoNote')), 'IDを作る・ログインする、だけ');
  assert.strictEqual(await a.run("snsApi.flow().then(()=>'ok',e=>e.message)"), 'off', '裏側を呼ばない');
  assert.strictEqual(await a.run("snsApi.join('なまえ',true).then(()=>'ok',e=>e.message)"), 'off');
  assert.strictEqual(a.run('snsMember()'), false); assert.strictEqual(calls, 0);
  assert.deepStrictEqual(Object.keys(a.store).filter(k => k.includes('sns')), [], 'SNS の保存を作らない');
  a.run("tab='settings'"); const set = a.view(); assert(!set.includes('試している') && !set.includes('data-act="snsset"'), '設定に、試しの欄は無い');
});

test('SNS: IDを作ると、その場で参加の説明に変わる。つなぐ途中は呼ばない。やめると案内に戻る。前の版の試しの印(snsTry)は消える', async () => {
  const a = load(undefined, { 'karada.v1': JSON.stringify({ guide: 1, days: {}, weights: {}, snsTry: true }) }), sent = [];
  assert(!('snsTry' in a.json('S')) && a.run('snsOn()') === false, '前の印が残っていても、見本は出ない');
  a.put({ fetch: async u => { const f = String(u).split('/').pop(); sent.push(f); return { ok: true, status: 200, text: async () => JSON.stringify(f === 'sn_me' ? { member: false, closed: false } : null) }; } });
  a.run("tab='sns';C={token:'" + 'a'.repeat(48) + "',known:{},queue:[]};cjoin=C;render()"); await tick(); assert.deepStrictEqual(sent, [], 'つなぐ途中は、まだ呼ばない'); assert(!a.view().includes('data-act="cstart"'));
  a.run('cjoin=null;render()'); await tick(); await tick(); assert(sent.includes('sn_me') && !sent.some(f => /^sn_/.test(f) && f !== 'sn_me'), sent.join()); const v = a.view();
  assert(v.includes('data-act="snsstep"') && !v.includes('data-act="cstart"') && !v.includes(tx(a, 'sns.join.needId')));
  a.run('C.gone=1;render()'); assert(a.view().includes(tx(a, 'cloud.gone')) && !a.view().includes('data-act="snsstep"'), '使えなくなったID');
  a.run('C=null;render()'); assert(a.view().includes('data-act="cstart"') && a.run('SNSME') === null);
  const m = snsIn({}); m.run("tab='settings'"); assert(m.view().includes('data-act="snsset"'), '参加中の人は、設定から「みんなの日記の設定」を開ける');
});

test('SNS: 見本の状態は、記録にもクラウドの形にも入らない', async () => {
  const a = load({ guide: 1, snsTry: true });
  a.run(RICH); a.run('save()');
  const before = [a.json('localEntries()'), a.json('settingsOut()')];
  a.click('tab', { v: 'sns' }); const v = a.$('#view').innerHTML; clean(v, 'みんな'); assert(v.includes(a.run("t('sns.title')")));
  assert.strictEqual((await a.run("snsApi.join('なまえ',true)")).member, true);
  await a.run("snsApi.follow('demo-mame')"); await a.run("snsApi.react('demo-mame','demo-0',1,'joy')");
  assert(a.store['karada.sns'] && a.store['karada.sns.mock'], '端末の、記録とは別の名前に置く');
  a.run("S.nick=''"); assert.deepStrictEqual([a.json('localEntries()'), a.json('settingsOut()')], before, '同期の形は変わらない(名前は1つなので、参加した名前だけは記録に残る)');
  const S1 = { ...JSON.parse(a.store['karada.v1']), nick: '' }; // 名前は1つ(nick)
  assert(!JSON.stringify(S1).includes('demo-mame') && !JSON.stringify(S1).includes('なまえ'), '見本の状態を、記録 S に混ぜない');
  const b = load(undefined, { ...a.store }); assert.strictEqual(b.run('snsMember()'), true, '開き直しても、参加したまま');
  assert.strictEqual((await b.run('snsApi.me()')).name, 'なまえ');
});

test('SNS: 上限・気持ちの絵・通報の理由・見本の人は、定義が1か所。数はサーバーの下書きと同じ', () => {
  const a = load({ guide: 1 });
  const feels = a.json('SNSFEELS'), whys = a.json('SNSWHYS'), demo = a.json('SNSDEMO'), L = a.json('LIMITS');
  assert.strictEqual(feels.length, 5); assert.strictEqual(new Set(feels.map(f => f[0])).size, 5);
  assert(feels.every(f => /^[a-z]{1,12}$/.test(f[0]) && f[1] && f[2]));
  assert.deepStrictEqual(whys.map(w => w[0]), ['harass', 'starve', 'ad', 'other']);
  for (const name of ['SNSFEELS', 'SNSWHYS', 'SNSDEMO', 'snsApi', 'snsBack', 'snsMock']) assert.strictEqual((APPSRC.match(new RegExp(`const ${name}=`, 'g')) || []).length, 1, name);
  assert.strictEqual((APPSRC.match(/snsMock\./g) || []).length, 2, '見本の裏側を呼ぶのは snsBack の1か所(send と put)');
  assert.strictEqual((APPSRC.match(/\.pub=[^=]/g) || []).length, 4, '出し方を付けるのは setPub と、読みこみの postX と、サーバーの返事に合わせる noteSend と、ぶつかった日記を狭い方に合わせる cfPick の中だけ');
  assert.strictEqual((APPSRC.match(/SNSDEMOKEY/g) || []).length, 3, '見本で動かす印は、決める・見る(snsOn)・片づける、だけ。画面からは立てない'); assert.strictEqual((APPSRC.match(/snsTry/g) || []).length, 1, '前の版の印は、片づけるだけ');
  // 見本の人:作り物と分かる名前、タイプはばらばら
  assert(demo.people.length >= 10 && demo.people.length <= 14);
  const types = a.json('TYPES'), vals = k => types.find(x => x[0] === k)[2].map(c => c[0]);
  for (const [k, goal, pace, tags] of demo.people) {
    assert(vals('goal').includes(goal) && vals('pace').includes(pace) && tags.every(x => vals('tags').includes(x)), k);
    assert(a.run(`t('sns.demo.name.${k}')`).includes('見本') && a.run(`t('sns.demo.name.${k}',null,'en')`).includes('sample'), k);
    assert(a.run(`Array.from(t('sns.demo.name.${k}')).length`) <= L.snsName);
    for (const lang of ['ja', 'en']) { const bio = a.run(`t('sns.demo.bio.${k}',null,'${lang}')`); assert(bio && !bio.includes('\n') && Array.from(bio).length <= L.snsBio, '見本の自己紹介は1行で上限まで: ' + k + ' ' + lang); }
  }
  assert(new Set(demo.people.map(p => p[1])).size >= 4, '目的が4つとも出てくる');
  const fid = new Set(a.json('FID')), ex = new Set(a.json('EXMET').map(e => e[0])), who = new Set(demo.people.map(p => p[0]));
  demo.posts.forEach(([k, ago, slot, at, items, pub], i) => {
    assert(a.run(`Array.from(t('sns.demo.say.${i}')).length`) <= L.snsSay, 'ひとことは上限まで: ' + i);
    assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(at), i);
    if (!k) return;
    assert(who.has(k) && /^(m[0-3]|x|chat)$/.test(slot) && ['flow', 'page'].includes(pub) && ago >= 0, i);
    assert(items.every(x => (slot === 'x' ? ex : fid).has(x)), '食べ物・運動の番号がある: ' + i);
  });
  demo.reports.forEach(([i, k, why]) => assert(demo.posts[i][0] && who.has(k) && whys.some(w => w[0] === why)));
  // 数は、サーバーの下書きと同じ(下書きがある間)
  const file = path.join(__dirname, '..', 'server', 'draft_sns.sql');
  if (fs.existsSync(file)) {
    const sql = fs.readFileSync(file, 'utf8'), lim = k => +sql.match(new RegExp(`when '${k}'\\s+then (\\d+)`))[1];
    const same = { sn_page: 'snsPage', sn_say: 'snsSay', sn_lines: 'lineMax', sn_name: 'snsName', sn_names: 'snsNames', sn_photo_days: 'snsPhotoDays', sn_first: 'snsFirst', sn_rep_days: 'snsRepDays', sn_rep_n: 'snsRepN', sn_follow_max: 'snsFollowMax', sn_report_day: 'snsReportDay', sn_admin: 'snsAdmin', sn_chat: 'chatMax', sn_out_day: 'snsOutDay', sn_hide_max: 'snsHideMax', sn_bio: 'snsBio', sn_bio_lines: 'snsBioLines', sn_review: 'snsReview', sn_suggest: 'snsSuggest', sn_sug_days: 'snsSugDays', sn_sug_start: 'snsSugStart', sn_ties: 'snsTies' };
    for (const [s, k] of Object.entries(same)) assert.strictEqual(L[k], lim(s), `${k} と ${s}`);
    assert.deepStrictEqual([...sql.matchAll(/when '(sn_\w+)'/g)].map(m => m[1]).filter(k => !(k in same)), [], '下書きに足した数は、ここにも足す');
    const api = APPSRC.match(/\nconst snsApi=\{[\s\S]*?\n\};/)[0], fns = [...api.matchAll(/snsCall\('(sn_\w+)'(?:,\{([^}]*)\})?/g)];
    assert.strictEqual(fns.length, 21); const fsql = fs.readFileSync(path.join(__dirname, '..', 'server', 'draft_face.sql'), 'utf8'), nsql = fs.readFileSync(path.join(__dirname, '..', 'server', 'draft_nut.sql'), 'utf8');
    assert.deepStrictEqual([...fsql.match(/function public\._sn_faces\(\)[\s\S]*?select array\[([^\]]*)\]/)[1].matchAll(/'([^']*)'/g)].map(m => m[1]), a.json('SNSFACES.map(f=>f[0])'), '顔の絵の番号は、下書きと同じ');
    for (const [, f, args] of fns) {   // 呼ぶ関数と、渡す名前は、下書きの関数の頭と同じ
      const head = ((/^sn_face_/.test(f) ? fsql : /^sn_nut/.test(f) ? nsql : sql).match(new RegExp(`function public\\.${f}\\(([^)]*)\\)`)) || [])[1];
      assert(head !== undefined, '下書きに無い関数: ' + f);
      assert.deepStrictEqual(['p_token', ...(args || '').split(',').filter(Boolean).map(x => x.split(':')[0].trim())], head.split(',').map(x => x.trim().split(' ')[0]), f);
    }
  }
});

test('SNS: 見本の裏側。参加する・名前・決まりの印・新しい参加を止める・やめる', () => {
  const a = load({ guide: 1, snsTry: true });
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  assert.deepStrictEqual(snsCall(a, 'sn_me'), { member: false, closed: false });
  assert.strictEqual(snsErr(a, 'sn_flow'), 'not_member');
  assert.strictEqual(snsErr(a, 'sn_join', { p_name: 'なまえ', p_agree: false }), 'bad_agree');
  assert.strictEqual(snsErr(a, 'sn_join', { p_name: '   ', p_agree: true }), 'bad_name');
  assert.strictEqual(snsErr(a, 'sn_join', { p_name: 'あ'.repeat(21), p_agree: true }), 'bad_name');
  assert.strictEqual(snsErr(a, 'sn_nothing'), 'bad_arg'); assert.strictEqual(snsErr(a, 'constructor'), 'bad_arg');
  snsCall(a, 'sn_admin_gate', { p_closed: true, p_why: '見きれない' });
  assert.strictEqual(snsErr(a, 'sn_join', { p_name: 'なまえ', p_agree: true }), 'closed', '止めている間は、だれも参加できない');
  assert.deepStrictEqual(snsCall(a, 'sn_me'), { member: false, closed: true });
  assert(snsAll(a, 'all', false, 'demo-mame').length > 20, '今いる人は、今までどおり使える');
  snsCall(a, 'sn_admin_gate', { p_closed: false });
  a.run("S.type=cleanType({goal:'lose',pace:'easy',tags:['veg'],tone:'hard'})");
  const me = snsCall(a, 'sn_join', { p_name: '  な\u0000ま   え ', p_agree: true });
  assert.deepStrictEqual(Object.keys(me), ['member', 'who', 'name', 'bio', 'face', 'nut', 'state', 'joined_at', 'cleared', 'type', 'n', 'news']);
  assert.deepStrictEqual([me.member, me.name, me.state, me.cleared, me.type], [true, 'なま え', 'on', false, { goal: 'lose', pace: 'easy', tags: ['veg'] }]);
  assert.strictEqual(a.run('S.pid===' + JSON.stringify(me.who)), false, '人の番号は、端末の pid とは別');
  assert.deepStrictEqual(snsCall(a, 'sn_join', { p_name: 'べつ', p_agree: true }), me, '2回押しても1人。名前も変わらない');
  assert.strictEqual(snsCall(a, 'sn_rename', { p_name: 'あたらしい' }).name, 'あたらしい');
  assert.strictEqual(snsErr(a, 'sn_rename', { p_name: '' }), 'bad_name');
  snsCall(a, 'sn_follow', { p_who: 'demo-mame' }); snsCall(a, 'sn_block', { p_who: 'demo-kome' }); snsCall(a, 'sn_react', { p_who: 'demo-niku', p_id: 'demo-1', p_gb: 1 });
  assert.deepStrictEqual(snsCall(a, 'sn_leave'), { ok: true }); assert.deepStrictEqual(snsCall(a, 'sn_leave'), { ok: true });
  assert.strictEqual(snsCall(a, 'sn_me').member, false); assert.strictEqual(snsErr(a, 'sn_flow'), 'not_member');
  const T = a.json('snsMock.tables()');
  assert.deepStrictEqual([T.follow.length, T.react.length, T.block.length], [0, 0, 1], 'フォローと反応は消える。ブロックの行は残る');
  const again = snsCall(a, 'sn_join', { p_name: 'もどった', p_agree: true });
  assert.deepStrictEqual([again.who, again.joined_at, again.name], [me.who, me.joined_at, 'もどった'], '入り直しても、同じ人');
  assert(!snsIds(snsAll(a)).some(id => ['demo-3', 'demo-14', 'demo-25'].includes(id)), '入り直しても、ブロックは効いたまま');
  // 運営が止める
  snsCall(a, 'sn_admin_rule', { p_who: me.who, p_id: null, p_verdict: 'stop' });
  assert.strictEqual(snsCall(a, 'sn_me').state, 'stopped'); assert.strictEqual(snsErr(a, 'sn_flow'), 'stopped'); assert.strictEqual(snsErr(a, 'sn_join', { p_name: 'x', p_agree: true }), 'stopped');
  snsCall(a, 'sn_admin_rule', { p_who: me.who, p_id: null, p_verdict: 'restore' });
  assert.strictEqual(snsCall(a, 'sn_me').state, 'on');
  a.run('snsMock.reset()'); assert.deepStrictEqual(snsCall(a, 'sn_me'), { member: false, closed: false });
});

test('SNS: 流れを作る決まり。新しい順・20件ずつ・ページだけ・最初の3件・通報2人・フォロー中・同じタイプ・古い写真', () => {
  const a = snsIn({ type: { goal: 'lose', pace: '', tags: [] } }), L = a.json('LIMITS');
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  const first = snsCall(a, 'sn_flow'), all = snsAll(a), ids = snsIds(all);
  assert.strictEqual(first.items.length, L.snsPage); assert(first.next && all.length > L.snsPage);
  assert.strictEqual(new Set(all.map(e => e.who + '|' + e.id)).size, all.length, '続きを読んでも、同じ日記が2回出ない');
  assert.deepStrictEqual(all.map(e => e.out_at), all.map(e => e.out_at).sort().reverse(), '新しく出した順');
  assert(all.every(e => e.pub === 'flow'), '「ページだけ」は流れに出ない');
  assert(!ids.includes('demo-13') && !ids.includes('demo-19'));
  assert(!all.some(e => e.who === 'demo-shin'), '最初の3件がたまるまで、流れに出ない');
  assert(!ids.includes('demo-29'), '2人が通報した日記は、3人目の画面に出ない');
  const keys = ['who', 'name', 'face', 'type', 'id', 'day', 'slot', 'at', 'text', 'ats', 'names', 'photo', 'pub', 'out_at', 'nth', 'mark', 'mine', 'nut', 'my'];
  for (const e of all) { assert.deepStrictEqual(Object.keys(e), keys); assert.deepStrictEqual(Object.keys(e.my), ['gb', 'em']); assert(e.text && Array.from(e.text.split('\n')[0]).length <= L.snsSay && /^\d{4}-\d\d-\d\d$/.test(e.day)); }
  clean(JSON.stringify(all).replace(/null/g, ''), '流れ');
  assert(all.some(e => e.slot === 'x' && e.names.length === 1) && all.some(e => e.slot === 'chat' && !e.names.length) && all.some(e => /^m[0-3]$/.test(e.slot) && e.names.length > 1));
  const two = all.find(e => e.id === 'demo-30'); assert.deepStrictEqual([two.ats, two.text.split('\n').length], [['18:50', '20:30'], 2], '継ぎ足しは、同じ1件の中');
  const old = all.find(e => e.id === 'demo-26'); assert(old.photo === null && old.text, '30日をすぎた写真は返らない。文は残る');
  assert(all.find(e => e.id === 'demo-0').photo.startsWith('data:image/svg+xml,'));
  assert(all.every(e => e.day <= a.run('TODAY()') && Date.parse(e.out_at) <= NOW), '先の時刻の日記は無い');
  // 同じタイプ=目的が同じ人だけ
  const same = snsAll(a, 'all', true); assert(same.length && same.every(e => e.type.goal === 'lose') && same.length < all.length);
  a.run('S.type=cleanType()'); assert.deepStrictEqual(snsAll(a, 'all', true), [], '自分の目的が空なら、自分の日記だけ');
  // フォロー中
  assert.deepStrictEqual(snsAll(a, 'follow'), []);
  assert.deepStrictEqual(snsCall(a, 'sn_follow', { p_who: 'demo-mame' }), { ok: true, following: true });
  snsCall(a, 'sn_follow', { p_who: 'demo-mame' }); assert.strictEqual(a.run('snsMock.tables().follow.length'), 1, '2回送っても1件');
  const fl = snsAll(a, 'follow'); assert(fl.length && fl.every(e => e.who === 'demo-mame'));
  assert.deepStrictEqual(snsCall(a, 'sn_people').follows, [{ who: 'demo-mame', name: a.run("t('sns.demo.name.mame')"), face: 'z:pink', following: true }]);
  assert.deepStrictEqual(snsCall(a, 'sn_follow', { p_who: 'demo-mame', p_on: false }), { ok: true, following: false }); assert.deepStrictEqual(snsAll(a, 'follow'), []);
  assert.strictEqual(snsErr(a, 'sn_follow', { p_who: 'demo-none' }), 'cannot'); assert.strictEqual(snsErr(a, 'sn_follow', { p_who: a.run('SNSME.who') }), 'cannot');
  assert.strictEqual(snsErr(a, 'sn_flow', { p_tab: 'x' }), 'bad_arg'); assert.strictEqual(snsErr(a, 'sn_flow', { p_next: { at: 'x' } }), 'bad_arg');
  // 運営が「問題なし」にすると戻る。隠すと消える
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-soto', p_id: 'demo-29', p_verdict: 'ok' }); assert(snsIds(snsAll(a)).includes('demo-29'));
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-soto', p_id: 'demo-29', p_verdict: 'hide' }); assert(!snsIds(snsAll(a)).includes('demo-29'));
  for (const id of ['demo-27', 'demo-28']) snsCall(a, 'sn_admin_rule', { p_who: 'demo-shin', p_id: id, p_verdict: 'ok' });
  assert(!snsAll(a).some(e => e.who === 'demo-shin'), '2件では、まだ出ない');
  const list = snsCall(a, 'sn_admin_list'); assert(list.ok && list.counts.on === 13 && Array.isArray(list.wait));
  // 止められた人の日記は、どこにも出ない
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-kin', p_id: null, p_verdict: 'stop' });
  assert(!snsAll(a).some(e => e.who === 'demo-kin')); assert.strictEqual(snsErr(a, 'sn_page', { p_who: 'demo-kin' }), 'not_found');
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-kin', p_id: null, p_verdict: 'restore' }); assert(snsAll(a).some(e => e.who === 'demo-kin'));
});

test('SNS: ブロック・ミュート・ブー・気持ちの絵・通報は、自分の画面にだけ効く。2回送っても1件', () => {
  const a = snsIn(), has = (id, as) => snsIds(snsAll(a, 'all', false, as)).includes(id), rows = k => a.run(`snsMock.tables().${k}.length`);
  const other = () => snsIds(snsAll(a, 'all', false, 'demo-yuru')), base = other();
  // ブー:自分の流れから消える。ほかの人の流れは変わらない。ページでは見えて、外せる
  assert(has('demo-0'));
  assert.deepStrictEqual(snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_gb: -1, p_em: 'joy' }), { ok: true, gb: -1, em: 'joy' });
  snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_gb: -1, p_em: 'joy' }); assert.strictEqual(rows('react'), 1, '同じ反応を2回送っても1件');
  assert(!has('demo-0')); assert.deepStrictEqual(other(), base);
  const pg = snsCall(a, 'sn_page', { p_who: 'demo-mame' });
  assert.deepStrictEqual(Object.keys(pg.person), ['who', 'name', 'face', 'bio', 'type', 'me', 'following', 'muted']);
  assert.deepStrictEqual(pg.items.find(e => e.id === 'demo-0').my, { gb: -1, em: 'joy' });
  assert.deepStrictEqual(snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_gb: 0 }), { ok: true, gb: null, em: 'joy' }, 'グー・ブーだけ外す。気持ちの絵は残る'); assert(has('demo-0'));
  assert.deepStrictEqual(snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_em: '' }), { ok: true, gb: null, em: null }); assert.strictEqual(rows('react'), 0, '両方とも無しなら、行を消す');
  assert.strictEqual(snsErr(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_gb: 2 }), 'bad_arg'); assert.strictEqual(snsErr(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_em: 'YUM!' }), 'bad_arg');
  assert.strictEqual(snsErr(a, 'sn_react', { p_who: 'demo-mame', p_id: 'nai', p_gb: 1 }), 'not_found'); assert.strictEqual(snsErr(a, 'sn_react', { p_who: 'demo-soto', p_id: 'demo-29', p_gb: 1 }), 'not_found', '隠れている日記には付けられない');
  // 気持ちの絵は、相手に届く(相手の画面の got)
  const got = () => snsCall(a, 'sn_page', {}, 'demo-mame').items.find(e => e.id === 'demo-12').got.love || 0, g0 = got();
  snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-12', p_em: 'love' }); assert.strictEqual(got(), g0 + 1);
  // ミュート:流れから消える。ページでは見える
  assert.deepStrictEqual(snsCall(a, 'sn_mute', { p_who: 'demo-niku' }), { ok: true, muted: true }); snsCall(a, 'sn_mute', { p_who: 'demo-niku' }); assert.strictEqual(rows('mute'), 1);
  assert(!snsAll(a).some(e => e.who === 'demo-niku')); assert(snsCall(a, 'sn_page', { p_who: 'demo-niku' }).person.muted && snsCall(a, 'sn_page', { p_who: 'demo-niku' }).items.length);
  assert.deepStrictEqual(other(), base);
  snsCall(a, 'sn_mute', { p_who: 'demo-niku', p_on: false }); assert(snsAll(a).some(e => e.who === 'demo-niku'));
  // ブロック:どの切りかえでも出ない。たがいのフォローも消える。相手からも見えない
  snsCall(a, 'sn_follow', { p_who: 'demo-kome' });
  assert.deepStrictEqual(snsCall(a, 'sn_block', { p_who: 'demo-kome' }), { ok: true, blocked: true }); snsCall(a, 'sn_block', { p_who: 'demo-kome' }); assert.strictEqual(rows('block'), 1);
  for (const [tab, same] of [['all', false], ['all', true], ['follow', false]]) assert(!snsAll(a, tab, same).some(e => e.who === 'demo-kome'), tab);
  assert.strictEqual(rows('follow'), 0); assert.strictEqual(snsErr(a, 'sn_page', { p_who: 'demo-kome' }), 'not_found'); assert.strictEqual(snsErr(a, 'sn_follow', { p_who: 'demo-kome' }), 'cannot');
  assert.strictEqual(snsErr(a, 'sn_page', { p_who: a.run('SNSME.who') }, 'demo-kome'), 'not_found', 'ブロックは両方から見えない');
  assert.deepStrictEqual(snsCall(a, 'sn_people').blocks.map(p => p.who), ['demo-kome']);
  assert.deepStrictEqual(other(), base);
  snsCall(a, 'sn_block', { p_who: 'demo-kome', p_on: false }); assert(snsAll(a).some(e => e.who === 'demo-kome'));
  // 通報:自分の画面からはすぐ消える(流れもページも)。参加したばかりの1人では、ほかの人の画面は変わらない
  assert.deepStrictEqual(snsCall(a, 'sn_report', { p_who: 'demo-ama', p_id: 'demo-6', p_why: 'other' }), { ok: true }); snsCall(a, 'sn_report', { p_who: 'demo-ama', p_id: 'demo-6', p_why: 'ad' });
  assert.strictEqual(rows('report'), 3, '見本の2件と、自分の1件(同じ日記を何回通報しても1件)');
  assert(!has('demo-6') && !snsIds(snsCall(a, 'sn_page', { p_who: 'demo-ama' }).items).includes('demo-6')); assert.deepStrictEqual(other(), base);
  assert.strictEqual(snsErr(a, 'sn_report', { p_who: 'demo-ama', p_id: 'demo-18', p_why: 'Bad!' }), 'bad_arg');
  // 参加から7日以上の、ちがう2人が通報すると、3人目の画面から消える。運営が「問題なし」にすると戻る
  snsCall(a, 'sn_report', { p_who: 'demo-ama', p_id: 'demo-18', p_why: 'harass' }, 'demo-mame'); assert(has('demo-18', 'demo-yuru'), '1人では隠れない');
  snsCall(a, 'sn_report', { p_who: 'demo-ama', p_id: 'demo-18', p_why: 'harass' }, 'demo-saba'); assert(!has('demo-18', 'demo-yuru') && !has('demo-18'));
  assert.strictEqual(snsCall(a, 'sn_page', {}, 'demo-ama').items.find(e => e.id === 'demo-18').state, 'hidden', '本人には「今ほかの人に見えていません」');
  const w = snsCall(a, 'sn_admin_list').wait.find(e => e.id === 'demo-18'); assert.deepStrictEqual([w.hidden, w.reports], [true, [{ why: 'harass', n: 2 }]]);
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-ama', p_id: 'demo-18', p_verdict: 'ok' }); assert(has('demo-18', 'demo-yuru') && has('demo-18'));
  assert(!has('demo-18', 'demo-mame'), '通報した人の画面には、戻らない');
});

test('SNS: 日記1件の出し方 pub。写しを作らず、自分の日記が流れに入る。運動の4件目からは、自動でページだけ', () => {
  const a = snsIn(), L = a.json('LIMITS'), pub = k => a.run(`(postOf(day(0),'${k}')||{}).pub`);
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  a.run("food(0,vec({kcal:300}),{m:1,n:'カレー'});food(0,vec({kcal:50}),{m:1,n:'サラダ'});food(0,vec({kcal:90}),{m:0,n:'バナナ'})");
  a.run("putPost(day(0),'m1','ひるごはん',false,null,'flow')"); assert.strictEqual(pub('m1'), 'flow');
  a.run("putPost(day(0),'m0','あさごはん',false,null,'page')"); assert.strictEqual(pub('m0'), 'page');
  a.run("putPost(day(0),'m2','よるごはん',false,null,'')"); assert.strictEqual(pub('m2'), undefined, '無し=自分だけ');
  a.run("putPost(day(0),'m3','おやつ',false,null,'everyone')"); assert.strictEqual(pub('m3'), undefined, '知らない値は付けない');
  const mine = () => snsAll(a).filter(e => e.mine), flow = mine();
  assert.deepStrictEqual(flow.map(e => [e.id, e.slot, e.text, e.names, e.pub, e.state, e.got]), [[a.run("postId(day(0),'m1')"), 'm1', 'ひるごはん', ['カレー', 'サラダ'], 'flow', 'wait', {}]], '流れには flow だけ。最初の3件は「待ち」');
  assert.deepStrictEqual(Object.keys(flow[0]), ['who', 'name', 'face', 'type', 'id', 'day', 'slot', 'at', 'text', 'ats', 'names', 'photo', 'pub', 'out_at', 'nth', 'mark', 'mine', 'nut', 'state', 'got']);
  assert.strictEqual(snsAll(a)[0].id, flow[0].id, '今出した日記が、いちばん上');
  assert(!snsIds(snsAll(a, 'all', false, 'demo-mame')).includes(flow[0].id), '運営が見るまで、ほかの人の流れには出ない');
  assert.deepStrictEqual(snsIds(snsCall(a, 'sn_page').items).sort(), ['m0', 'm1', 'm2', 'm3'].map(k => a.run(`postId(day(0),'${k}')`)).sort(), '自分のページには、非公開の日記も出る');
  assert.deepStrictEqual(snsCall(a, 'sn_page').items.filter(e => !e.pub).map(e => [e.state, e.got]), [['private', {}], ['private', {}]]);
  assert(snsIds(snsCall(a, 'sn_page', { p_who: a.run('SNSME.who') }, 'demo-mame').items).length === 2, '最初の3件の間も、ページには出る');
  // 直すと、そのまま流れも直る(写しが無い)。出した時刻は上げ直さない
  const at = flow[0].out_at;
  a.run("putPost(day(0),'m1','ひるごはん。おいしかった',false,null)"); assert.deepStrictEqual([mine()[0].text, mine()[0].out_at, pub('m1')], ['ひるごはん。おいしかった', at, 'flow']);
  a.run("putPost(day(0),'m1','ひるごはん',false,null,'page');putPost(day(0),'m1','ひるごはん',false,null,'flow')"); assert.strictEqual(mine()[0].out_at, at, '外して出し直しても、上に上がらない');
  // 長さ:1回 80字まで。こえた文は、保存はできるが、出ない
  a.run(`putPost(day(0),'m1','${'あ'.repeat(L.snsSay)}',false,null,'flow')`); assert.strictEqual(pub('m1'), 'flow');
  a.run(`putPost(day(0),'m1','${'あ'.repeat(L.snsSay + 1)}',false,null)`); assert.deepStrictEqual([pub('m1'), a.run("postOf(day(0),'m1').text.length")], [undefined, L.snsSay + 1], '長くすると、自分だけに戻る');
  assert.deepStrictEqual(mine(), []);
  a.run(`putPost(day(0),'m1','${'あ'.repeat(L.snsSay)}\\n${'い'.repeat(L.snsSay)}',false,['12:00','13:00'],'flow')`); assert.strictEqual(pub('m1'), 'flow', '継ぎ足しは、1回ごとに 80字');
  // 運動:その日の4件目からは、自動で「ページだけ」。あとで本人が変えられる
  a.run("[1,2,3,4,5].map(i=>exr(0,100,{id:'ex'+i,n:'うんどう'+i})).forEach(e=>putPost(day(0),'x:'+e.id,'やった',false,null,'flow'))");
  assert.deepStrictEqual([1, 2, 3, 4, 5].map(i => pub('x:ex' + i)), ['flow', 'flow', 'flow', 'page', 'page']);
  assert.strictEqual(mine().filter(e => e.slot === 'x').length, L.snsExFlow); assert.deepStrictEqual(mine().find(e => e.slot === 'x').names.length, 1);
  a.run("putPost(day(0),'x:ex4','やった',false,null,'flow')"); assert.strictEqual(pub('x:ex4'), 'flow');
  a.run("exr(1,100,{id:'ey1',n:'きのう'});putPost(day(1),'x:ey1','きのう',false,null,'flow')"); assert.strictEqual(a.run("postOf(day(1),'x:ey1').pub"), 'flow', '数えるのは、その日の分だけ');
  // 保存・読み直し・同期の形に残る。知らない値は落ちる
  a.run('save()'); const b = load(undefined, { ...a.store });
  assert.strictEqual(b.run("postOf(day(0),'m0').pub"), 'page'); assert.strictEqual(b.json('localEntries()')[a.run("postId(day(0),'m0')")].data.pub, 'page');
  assert.deepStrictEqual(a.json("[{post:'m0',pub:'flow'},{chat:true,pub:'page'},{post:'m0',pub:'all'},{re:'m0',ai:true,pub:'flow'},{rest:true,pub:'flow'}].map(x=>cleanNote({text:'a',...x}).pub)"), ['flow', 'page', null, null, null], 'AIのコメントやメモには付かない');
  // 3件を運営が「問題なし」にすると、ほかの人の流れにも出る
  for (const k of ['m1', 'm0', 'x:ex1']) snsCall(a, 'sn_admin_rule', { p_who: a.run('SNSME.who'), p_id: a.run(`postId(day(0),'${k}')`), p_verdict: 'ok' });
  assert.strictEqual(snsCall(a, 'sn_me').cleared, true); assert(mine().every(e => e.state === 'out'));
  assert(snsIds(snsAll(a, 'all', false, 'demo-mame')).includes(a.run("postId(day(0),'m1')")));
  // 日記を消すと、流れからも消える。やめると、印が全部外れる(日記は残る)
  snsCall(a, 'sn_react', { p_who: a.run('SNSME.who'), p_id: a.run("postId(day(0),'m1')"), p_em: 'joy' }, 'demo-mame'); assert.deepStrictEqual(mine().find(e => e.slot === 'm1').got, { joy: 1 });
  a.run("dropDiary(day(0),'m1');save()"); assert(!mine().some(e => e.slot === 'm1')); assert.strictEqual(a.run('snsMock.tables().react.length'), 0, '付いていた反応も消える');
  const n = a.run('diaryNotes(day(0)).length');
  a.run("snsTook('sn_leave',snsMock.call('sn_leave'))");
  assert.strictEqual(a.run('snsMember()'), false); assert.strictEqual(a.run('diaryNotes(day(0)).length'), n);
  assert.strictEqual(a.run("Object.values(S.days).flatMap(D=>D.notes||[]).filter(n=>'pub' in n).length"), 0);
  a.run("putPost(day(0),'m2','よるごはん',false,null,'flow')"); assert.strictEqual(pub('m2'), undefined, '参加していない時は、付かない');
});

/* --- SNS の画面(設計 4章)。画面は snsApi の返事を出すだけ。返事は約束(Promise)なので、押したあとに tick() で待つ --- */
const tick = async () => { for (let i = 0; i < 12; i++) await null; };
const snsView = a => a.$('#view').innerHTML;
const snsOpen = async state => { const a = snsIn(state); a.run("tab='sns'"); a.view(); await tick(); return a; };   // 参加ずみで「みんな」を開いた所
const escH = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const leftTx = a => a.$('#pleft').innerHTML + a.$('#aleft').innerHTML; // 「あと◯字」は、欄のすぐ下(版185)
const tx = (a, k, v) => a.run(`t(${JSON.stringify(k)}${v ? ',' + JSON.stringify(v) : ''})`);

test('SNS 画面: 参加の流れ。説明 → 名前 → タイプの確かめ → 決まりと年齢の印 → 参加。招待は無い', async () => {
  const a = load({ guide: 1, snsTry: true });
  a.run("tab='sns'"); a.view(); await tick();
  let v = snsView(a); clean(v, '説明');
  assert(v.includes(tx(a, 'sns.join.lead', { e: a.run('feelEg()') })) && v.includes('data-act="snsstep" data-v="1"') && !/招待|invite/.test(v));
  assert(a.json('SNSFEELS').every(f => v.includes(f[1])), '気持ちの絵を、説明に見せる');
  a.click('snsstep', { v: '1' }); v = snsView(a);
  assert(v.includes('id="snsname"') && v.includes(tx(a, 'sns.join.name.note', { n: 20 })));
  a.click('snsstep', { v: '2' }); v = snsView(a);
  assert.strictEqual(a.run('snsV.step'), 1, '名前が空なら、進まない'); assert(v.includes(tx(a, 'sns.join.name.need')));
  a.input({ id: 'snsname', value: 'あ'.repeat(21) }); a.click('snsstep', { v: '2' });
  assert.strictEqual(a.run('snsV.step'), 1, '長い名前では、進まない(切って入れない)');
  a.input({ id: 'snsname', value: 'テスト<b>の人' }); a.click('snsstep', { v: '2' }); v = snsView(a);
  assert.strictEqual(a.run('snsV.step'), 2);
  assert(v.includes('data-k="goal"') && v.includes('data-k="pace"') && v.includes('data-k="tags"') && !v.includes('data-k="tone"'), '人に見える3つの分類だけ');
  a.click('mytype', { k: 'goal', v: 'lose' }); assert.strictEqual(a.run('S.type.goal'), 'lose', '設定のタイプを、そのまま直す(写しを持たない)');
  a.click('snsstep', { v: '3' }); v = snsView(a);
  assert(v.includes(tx(a, 'sns.join.agree', { n: 16 })) && [1, 2, 3].every(i => v.includes(tx(a, 'sns.join.rule.' + i))), '決まり3行と、年齢の印');
  a.click('snsjoin'); await tick();
  assert.strictEqual(a.run('snsMember()'), false, '印が無ければ、参加しない'); assert(snsView(a).includes(tx(a, 'sns.join.needAgree')));
  a.click('snsagree'); a.click('snsjoin'); a.click('snsjoin'); await tick();
  assert.strictEqual(a.run('snsMember()'), true);
  assert.strictEqual(a.run('SNSME.name'), 'テスト<b>の人');
  assert.strictEqual(snsCall(a, 'sn_admin_list').counts.on, a.json('SNSDEMO').people.length + 1, '2回押しても1人');
  v = snsView(a); clean(v, '流れ');
  assert(!v.includes('<b>の人') && a.run('snsV.tab') === 'all' && a.run('snsV.same') === true, 'はじめは「みんな」を、同じタイプでしぼった形');
  assert(a.json('snsV.items').length && a.json('snsV.items').every(e => e.type.goal === 'lose'));
  // 途中で閉じたら、次は説明から(サーバーには何も残っていない)
  const b = load({ guide: 1, snsTry: true }); b.run("tab='sns'"); b.view(); await tick(); b.click('snsstep', { v: '1' }); b.input({ id: 'snsname', value: 'とちゅう' });
  const c = load(undefined, { ...b.store }); c.run("tab='sns'"); c.view(); await tick();
  assert.strictEqual(c.run('snsV.step'), 0); assert.strictEqual(c.run('snsMember()'), false);
  // 新しい参加を止めている間は、待ってもらう
  b.run("snsMock.call('sn_admin_gate',{p_closed:true,p_why:''})"); b.click('snsstep', { v: '3' }); b.click('snsagree'); b.click('snsjoin'); await tick();
  assert(snsView(b).includes(tx(b, 'sns.closed')) && !b.run('snsMember()'));
});

test('SNS 画面: 流れる画面。カードは 名前・タイプ・日付と欄・写真・ひとこと・食べた物の名前。「続きを読む」を作らない。フォロー中・みんな・同じタイプ・続き・0件', async () => {
  const a = await snsOpen({ type: { goal: 'lose', pace: '', tags: [] } });
  let v = snsView(a); clean(v, '流れ');
  const first = a.json('snsV.items[0]');
  for (const s of [first.name, first.text.split('\n')[0], first.names[0], 'data-act="snsfeel"', 'data-act="snsgb"', 'data-act="snsmenu"', 'data-act="snsnew"', 'id="snspull"'])
    assert(v.includes(s), '流れに無い: ' + s);
  assert(!/続きを読む|kcal|\dg</.test(plain(v)), '量とカロリーは出さない。「続きを読む」は作らない');
  assert.strictEqual((v.match(/<article /g) || []).length, a.run('snsV.items.length'));
  assert((v.match(/data-act="snsfeels"[^>]*aria-expanded="false"/g) || []).length === a.run('snsV.items.length') && !/class="snsfs"[^>]*[^n]>(?=<button)/.test(v.replace(/ hidden>/g, 'hidden')), '気持ちの絵は、はじめはしまってある(顔のボタンで開く)');
  assert((v.match(/data-act="snsfeel"/g) || []).length === a.json('SNSFEELS').length * a.run('snsV.items.length'), '気持ちの絵は、SNSFEELS の数だけ');
  // 同じタイプを外すと、みんな。20件ずつ、下へ続き
  a.click('snssame'); await tick(); v = snsView(a);
  assert.strictEqual(a.run('snsV.items.length'), 20); assert(v.includes('data-act="snsmore"'));
  a.click('snsmore'); await tick();
  const all = a.json('snsV.items').map(e => e.who + e.id);
  assert(all.length > 20 && new Set(all).size === all.length && !a.run('snsV.next'), '続きは、重ならない');
  assert.deepStrictEqual(all, snsAll(a, 'all', false).map(e => e.who + e.id), '画面は、口の返事をそのまま並べる');
  assert(!snsView(a).includes('data-act="snsmore"'));
  // フォロー中:だれもいなければ、言葉で案内する
  a.click('snstab', { v: 'follow' }); await tick(); v = snsView(a);
  assert(v.includes(tx(a, 'sns.empty.follow', { all: tx(a, 'sns.tab') })) && !v.includes('data-act="snssame"'));
  await a.run("snsApi.follow('demo-mame')"); a.click('snsnew'); await tick();
  assert(a.json('snsV.items').length && a.json('snsV.items').every(e => e.who === 'demo-mame'));
  // 自分の目的が空:「同じタイプだけ」の切りかえを出さない。押す口を直に呼んでも、効かない(自分の日記だけの流れにしない)
  const b = await snsOpen({}); assert(!snsView(b).includes('data-act="snssame"') && b.json('snsV.items').length > 5);
  b.click('snssame'); await tick();
  assert(b.run('snsV.same') === false && b.json('snsV.items').length > 5 && !snsView(b).includes(tx(b, 'sns.empty.same', { same: tx(b, 'sns.flow.same') })));
  // 目的を選んだ後で外した人(同じタイプの印が残っている)にも、効かせない
  const b2 = await snsOpen({ type: { goal: 'lose', pace: '', tags: [] } }); assert.strictEqual(b2.run('snsV.same'), true);
  b2.run("S.type=cleanType({});snsV.items=null;render()"); await tick();
  assert(!snsView(b2).includes('data-act="snssame"') && b2.json('snsV.items').some(e => e.type.goal !== 'lose'), '目的を外すと、みんなの流れ');
  // 見本の人が1人もいなくても、動く(0人)
  const c = await snsOpen({}); c.run('SNSDEMO.people.length=0;SNSDEMO.posts.length=0;SNSDEMO.reports.length=0'); c.click('snsnew'); await tick();
  assert(snsView(c).includes(tx(c, 'sns.empty.all')));
});

test('SNS 画面: 圏外。前に読んだ分を出して、言葉で知らせる。画面はこわれない', async () => {
  const a = await snsOpen({}); const n = a.run('snsV.items.length'); assert(n > 0);
  assert(JSON.parse(a.store['karada.sns']).last.items.length === n, '読んだ分の写しは、端末の SNS の置き場だけ');
  assert(!a.store['karada.v1'].includes('demo-'), '記録には混ぜない');
  a.run("snsBack.send=()=>Promise.reject(new Error('Failed to fetch'))");
  a.click('snsnew'); await tick();
  let v = snsView(a); clean(v, '圏外');
  assert(v.includes(tx(a, 'sns.off')) && a.run('snsV.items.length') === n && a.alerts.length === 0);
  // 開き直して圏外でも、前に読んだ分が出る
  const b = load(undefined, { ...a.store }); b.run("snsBack.send=()=>Promise.reject(new Error('Failed to fetch'));tab='sns'"); b.view(); await tick();
  v = snsView(b); assert(v.includes(tx(b, 'sns.off')) && (v.match(/<article /g) || []).length === n);
  b.click('snsfeel', { who: b.run('snsV.items[0].who'), id: b.run('snsV.items[0].id'), v: 'joy' }); await tick();
  assert.deepStrictEqual(b.alerts, [tx(b, 'sns.fail')], '送れなかった反応は、付けたふりをしない');
  assert.strictEqual(b.run('snsV.items[0].my.em'), null);
  b.click('snspage', { who: 'demo-mame' }); await tick(); clean(snsView(b), '圏外のページ'); assert(snsView(b).includes(tx(b, 'sns.off.none')));
  // 読んだ分が無い時
  const c = snsIn({}); c.run("snsBack.send=()=>Promise.reject(new Error('x'));tab='sns'"); c.view(); await tick();
  assert(snsView(c).includes(tx(c, 'sns.off.none')));
  assert(!snsView(c).includes(tx(c, 'sns.off')) && !snsView(b).includes(tx(b, 'sns.off')), '前に読んだ分が無い時は、「前に読んだ分を出しています」の帯を出さない(下のカードの言葉と食いちがう)');
});

test('SNS 画面: 気持ちの絵は相手に届く(1つだけ)。グー・ブーは見せない。ブーした日記は、その場で流れから外れ、元に戻せる', async () => {
  const a = await snsOpen({}); const e = a.json('snsV.items').find(x => !x.mine), at = { who: e.who, id: e.id };
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  a.click('snsfeel', { ...at, v: 'joy' }); await tick();
  assert.strictEqual(a.run(`snsFind('${e.who}','${e.id}').my.em`), 'joy');
  let v = snsView(a);
  assert(v.includes(tx(a, 'sns.feel.sent', { name: e.name, feel: tx(a, 'sns.feel.joy') })), 'だれに何を届けたかを出す');
  a.click('snsfeel', { ...at, v: 'love' }); await tick(); assert.strictEqual(a.run(`snsFind('${e.who}','${e.id}').my.em`), 'love', '1つだけ');
  a.click('snsfeel', { ...at, v: 'love' }); await tick(); assert.strictEqual(a.run(`snsFind('${e.who}','${e.id}').my.em`), null, 'もう一度押すと外れる');
  a.click('snsfeel', { ...at, v: 'nolist' }); await tick(); assert.strictEqual(a.run(`snsFind('${e.who}','${e.id}').my.em`), null, '一覧に無い絵は付かない');
  a.click('snsgb', { ...at, v: '1' }); await tick();
  assert.strictEqual(a.run(`snsFind('${e.who}','${e.id}').my.gb`), 1);
  assert(!/data-act="snsgb"[^>]*>[^<]*\d/.test(snsView(a)), '数を出さない');
  a.click('snsgb', { ...at, v: '-1' }); await tick(); v = snsView(a);
  assert(v.includes(tx(a, 'sns.gb.booed')) && !v.includes('data-act="snsundo"') && v.includes(escH(e.text.split('\n')[0])) && /class="card snsc[^"]* booed"/.test(v), 'ブーした日記は、消えずに、うすく細くなる');
  assert(snsAll(a, 'all', false, 'demo-yasai').some(x => x.id === e.id) || e.who === 'demo-yasai', 'ほかの人の流れは変わらない');
  a.click('snsgb', { ...at, v: '-1' }); await tick(); v = snsView(a);
  assert(v.includes(escH(e.text.split('\n')[0])) && !v.includes(' booed') && a.run(`snsFind('${e.who}','${e.id}').my.gb`) === null, '元に戻せる');
  a.click('snsgb', { ...at, v: '-1' }); await tick(); a.click('snsnew'); await tick();
  assert(!a.json('snsV.items').some(x => x.id === e.id) && !snsView(a).includes('data-act="snsundo"'), '読み直すと、流れに出ない');
  // 自分の日記には、反応のボタンを出さない。届いた気持ちの数だけ
  a.run("putPost(TODAY(),'m1','じぶんの昼',false,null,'flow')"); a.click('snsnew'); await tick();
  const mine = a.json('snsV.items[0]'); assert(mine.mine);
  const card = snsView(a).split('<article ')[1];
  assert(!card.includes('data-act="snsfeel"') && card.includes('data-act="snsmenu"') && card.includes(tx(a, 'sns.state.wait')));
  a.click('snsfeel', { who: mine.who, id: mine.id, v: 'joy' }); a.click('snsgb', { who: mine.who, id: mine.id, v: '1' }); await tick(); assert.deepStrictEqual(a.alerts, []);
});

test('SNS 画面: 人のページ(日ごと)・フォローと外す・「…」から通報(理由4つ)・流れに出さない・見えなくする', async () => {
  const a = await snsOpen({});
  a.click('snspage', { who: 'demo-mame' }); await tick();
  let v = snsView(a); clean(v, '人のページ');
  const P = a.json('snsV.page'); assert(P.person.name && P.items.every(e => e.who === 'demo-mame'));
  assert.strictEqual((v.match(/class="snsday"/g) || []).length, new Set(P.items.map(e => e.day)).size, '日ごとの見出し');
  assert(v.includes(tx(a, 'sns.follow.go')) && v.includes('data-act="snsback"') && !v.includes('data-act="snspage"'));
  a.click('snsfollow'); a.click('snsfollow'); a.click('snsfollow'); await tick();
  assert(a.run('snsV.page.person.following') === true && snsView(a).includes(tx(a, 'sns.following')));
  assert.strictEqual(snsCall(a, 'sn_people').follows.length, 1, '何回押しても、組で1行');
  a.click('snsfollow'); await tick(); assert(a.run('snsV.page.person.following') === false && snsCall(a, 'sn_people').follows.length === 0, '外す');
  a.click('snsback'); assert(a.run('snsV.who') === '' && snsView(a).includes('data-act="snstab"'));
  // 通報:理由を選ぶまで送らない。送ると、その日記は自分の画面から消える(戻せない)
  const e = a.json('snsV.items').find(x => x.who === 'demo-kome');
  a.click('snsmenu', { who: e.who, id: e.id }); let sh = a.sheet(); clean(sh, 'メニュー');
  assert.strictEqual((sh.match(/data-act="snswhy"/g) || []).length, 4);
  assert(sh.includes('data-act="snsmute"') && sh.includes('data-act="snsblock"') && sh.includes('data-act="snsreport"'));
  a.click('snsreport'); await tick(); assert.strictEqual(a.$('#pnote').textContent, tx(a, 'sns.report.need'));
  a.click('snswhy', { k: 'nope' }); assert.strictEqual(a.run('snsM.why'), '');
  a.click('snswhy', { k: 'ad' }); assert(a.sheet().includes('aria-pressed="true"'));
  a.click('snsreport'); await tick(); v = snsView(a);
  assert(v.includes(tx(a, 'sns.gone.report')) && !v.includes(`data-act="snsundo" data-who="${e.who}"`) && !a.run('document.body.classList.contains("open")'));
  assert.strictEqual(a.json('snsMock.tables()').report.filter(r => r[2] === e.id).length, 1);
  a.click('snsnew'); await tick(); assert(!a.json('snsV.items').some(x => x.id === e.id));
  // 流れに出さない(ミュート):その人の日記が流れから外れる。ページでは見える。戻せる
  const m = a.json('snsV.items').find(x => x.who === 'demo-niku');
  a.click('snsmenu', { who: m.who, id: m.id }); a.click('snsmute'); await tick(); v = snsView(a);
  assert(v.includes(tx(a, 'sns.gone.mute', { name: m.name })) && a.json('snsV.items').filter(x => x.who === m.who).length === 1);
  a.click('snspage', { who: m.who }); await tick();
  assert(a.run('snsV.page.person.muted') === true && a.run('snsV.page.items.length') > 0 && snsView(a).includes(tx(a, 'sns.page.muted')));
  a.click('snsmenu', { who: m.who }); assert(a.sheet().includes(tx(a, 'sns.mute.off')) && !a.sheet().includes('data-act="snsreport"'));
  a.click('snsmute'); await tick(); assert(a.run('snsV.page.person.muted') === false && snsCall(a, 'sn_people').mutes.length === 0);
  // 見えなくする(ブロック):ページを閉じて、流れに戻る。設定から戻せる
  a.click('snsmenu', { who: m.who }); a.click('snsblock'); await tick();
  assert(a.run('snsV.who') === '' && !(a.json('snsV.items') || []).some(x => x.who === m.who));
  a.click('snsnew'); await tick(); assert(!a.json('snsV.items').some(x => x.who === m.who));
  a.click('snspage', { who: m.who }); await tick(); assert(snsView(a).includes(tx(a, 'sns.page.none')), '見えなくした人のページは開かない');
  a.click('snsback'); a.click('snscfg'); await tick(); sh = a.sheet(); clean(sh, '設定');
  assert(sh.includes(m.name) && sh.includes('data-act="snsoff" data-k="block"'));
  a.click('snsoff', { k: 'evil', who: m.who }); a.click('snsoff', { k: 'block', who: m.who }); await tick();
  assert(snsCall(a, 'sn_people').blocks.length === 0 && !a.sheet().includes('data-act="snsoff"'));
});

test('SNS 画面: 人のページの上の箱に、丸い顔・名前・自己紹介・タイプ。顔はカードと同じ物', async () => {
  const a = await snsOpen({});
  const e = a.json('snsV.items').find(x => !x.mine), bio = a.run(`t('sns.demo.bio.${e.who.slice(5)}')`);
  const card = a.view().match(new RegExp(`data-who="${e.who}">(<i class="snsface"[\\s\\S]*?</i>)`))[1];
  a.click('snspage', { who: e.who }); await tick();
  const box = a.view().match(/<div class="card snsp">[\s\S]*?<div class="snspa">/)[0];
  assert(box.includes(`<div class="snswho">${card}<h2>`), '丸い顔は、流れのカードと同じ');
  assert(box.indexOf('</h2>') < box.indexOf('snsbio') && box.indexOf('snsbio') < box.indexOf('class="note"') && box.includes(`<p class="snsbio">${bio}</p>`), '名前 → 自己紹介 → タイプ');
  assert(!a.view().replace(box, '').includes(bio) && !JSON.stringify(a.json('snsV.items')).includes(bio), '自己紹介は、流れには出さない');
});

test('SNS 画面: 自己紹介を書く・直す・消す。長すぎる時は保存しない。HTML は文字として出る。記録には入れない', async () => {
  const a = await snsOpen({}), now = () => a.run('SNSME.bio');
  a.click('snspage', {}); await tick(); assert(!snsView(a).includes('class="snsbio"'), '書く前は、行を出さない');
  a.click('snsset'); await tick(); assert(a.sheet().includes('id="snsbio"') && a.sheet().includes('data-act="snsprosave"'));
  const put = async v => { if (!a.run('!!snsS')) { a.click('snsset'); await tick(); } a.input({ id: 'snsbio', value: v }); a.click('snsprosave'); await tick(); };
  await put('  朝型です。 <b>よろしく</b> \n\n\n夜は\u0007軽く  ');
  assert.strictEqual(now(), '朝型です。 <b>よろしく</b>\n夜は軽く', '空の行と、制御文字は落とす');
  assert(a.view().includes('<p class="snsbio">朝型です。 &lt;b&gt;よろしく&lt;/b&gt;\n夜は軽く</p>'), '自分のページに出る。タグは文字');
  assert(!a.store['karada.v1'].includes('朝型'), '自己紹介は、記録に入れない');
  await put('あ'.repeat(81)); assert(now().startsWith('朝型'), '長い文は、切らずに断る');
  assert.strictEqual(snsErr(a, 'sn_bio', { p_bio: 'あ'.repeat(81) }), 'bad_bio', '裏側も断る');
  await put('あ'.repeat(79) + '🍙'); assert.strictEqual(Array.from(now()).length, 80);
  assert.strictEqual(snsCall(a, 'sn_bio', { p_bio: '1\n2\n3\n4\n5\n6\n7' }).bio, '1\n2\n3\n4\n5 6 7', '行は5つまで');
  await put(''); assert.strictEqual(now(), ''); assert(!snsView(a).includes('class="snsbio"'), '空にすると消える');
  await put('また書く'); a.run('confirm=m=>true'); a.run('closeSheet()'); a.click('snscfg'); await tick(); a.click('snsleave'); await tick();
  assert.strictEqual(a.run('snsMock.tables().me.bio'), '', 'やめると、自己紹介は消える');
  assert.strictEqual(snsErr(a, 'sn_bio', { p_bio: 'x' }), 'not_member');
});

test('SNS 自己紹介: ブロックした相手は、ページごと見えない。通報した人の自己紹介は、自分に返さない。ほかの人には見える。止められた人は変えられない', async () => {
  const a = await snsOpen({}), L = a.json('snsV.items').filter(e => !e.mine), e = L[0], f = L.find(x => x.who !== e.who), bioOf = (who, as) => snsCall(a, 'sn_page', { p_who: who }, as).person.bio;
  assert(bioOf(e.who) && bioOf(f.who));
  a.click('snspage', { who: e.who }); await tick();
  a.click('snsmenu', { who: e.who, id: e.id }); a.click('snswhy', { k: 'ad' }); a.click('snsreport'); await tick();
  assert(!snsView(a).includes('class="snsbio"'), '通報した直後の画面から消える');
  assert.strictEqual(bioOf(e.who), ''); assert(bioOf(e.who, 'demo-mame' === e.who ? 'demo-kome' : 'demo-mame'), 'ほかの人には見える');
  snsCall(a, 'sn_block', { p_who: f.who }); assert.strictEqual(snsErr(a, 'sn_page', { p_who: f.who }), 'not_found');
  const me = a.run('SNSME.who'); snsCall(a, 'sn_admin_rule', { p_who: me, p_verdict: 'stop' });
  assert.strictEqual(snsErr(a, 'sn_bio', { p_bio: 'x' }), 'stopped');
});

test('SNS 顔の絵: 3とおりを snsFace で出す。一覧に無い値は、表示名の1字。ブロッコリーは、ロゴの緑を色に入れかえた物', async () => {
  const a = await snsOpen({}), L = a.json('SNSFACES'), face = v => a.run(`snsFace({who:'demo-mame',name:'まめ',face:${JSON.stringify(v)}})`);
  assert.strictEqual(L.length, 25); assert.strictEqual(new Set(L.map(f => f[0])).size, 25);
  assert(L.every(f => /^(|[zc]:[a-z]+|e:\d+)$/.test(f[0]) && f[2]), '番号は短い文字。名前がある');
  for (const v of ['', 'z:red', undefined, '"><b>']) assert(face(v).includes('style="--av:') && face(v).endsWith('>ま</i>'), '一覧に無い値: ' + v);
  assert(face('e:1').endsWith('>🍙</i>') && !face('e:1').includes('--av'));
  const vars = Object.fromEntries(L.filter(f => f[0].startsWith('z:') && f[1]).map(f => ['--' + f[1], CSSVAR('--' + f[1])]));
  assert(Object.values(vars).length === 4 && Object.values(vars).every(c => /^#[0-9A-F]{6}$/.test(c)), '色は :root の変数');
  a.run(`getComputedStyle=()=>({getPropertyValue:n=>(${JSON.stringify(vars)})[n]||''})`);
  const art = v => decodeURIComponent(face(v).match(/data:image\/svg\+xml,([^"]*)/)[1]), logo = a.run('LOGO'), green = a.run('LOGOZ.c');
  assert.strictEqual(art('z:green'), logo, '緑は、ロゴそのまま');
  for (const [k, name] of L.filter(f => f[0].startsWith('z:') && f[0] !== 'z:green')) { const c = vars['--' + name]; assert(c.toLowerCase() !== green, k); assert.strictEqual(art(k), logo.split(green).join(c), k); assert(!art(k).includes(green), k); }
  const faces = a.json('SNSDEMO.people.map(p=>p[7])');
  assert(faces.every(v => L.some(f => f[0] === v)) && ['', 'z', 'e'].every(k => faces.some(v => v.charAt(0) === k)), '見本の人に、3とおりの顔');
  a.click('snsnew'); await tick();
  const e = a.json('snsV.items').find(x => x.face.startsWith('z:'));
  assert(snsView(a).includes(a.run(`snsFace(${JSON.stringify(e)})`)), 'タイムラインのカードも同じ関数');
});

test('SNS 顔の絵: 設定の窓で選ぶと保存され、プロフィールと日記に出る。一覧に無い値は断る。やめると消える。止められた人は変えられない', async () => {
  const a = await snsOpen({});
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow')");
  a.click('snsset'); await tick();
  assert.strictEqual((a.sheet().match(/data-act="snsface"/g) || []).length, 25);
  assert(a.sheet().includes('data-v="" aria-pressed="true"'), 'はじめは、表示名の1字');
  a.click('snsface', { v: 'e:2' }); await tick();
  assert.strictEqual(a.run('SNSME.face'), 'e:2'); assert(a.sheet().includes('data-v="e:2" aria-pressed="true"'));
  assert(!a.store['karada.v1'].includes('e:2'), '顔の絵は、記録に入れない');
  a.run('closeSheet()'); a.click('snspage', {}); await tick();
  assert.strictEqual((snsView(a).match(/<i class="snsface" aria-hidden="true">🍎<\/i>/g) || []).length, 1, 'プロフィールの上の箱');
  assert.strictEqual(a.json('snsV.page.items')[0].face, 'e:2', '自分の日記にも付く');
  for (const v of ['z:red', 'e:11', null]) assert.strictEqual(snsErr(a, 'sn_face', { p_face: v }), 'bad_face', String(v));
  a.run("snsApi.face('z:red').catch(()=>{})"); await tick();
  assert.strictEqual(a.run('snsMock.tables().me.face'), 'e:2');
  const me = a.run('SNSME.who'); snsCall(a, 'sn_admin_rule', { p_who: me, p_verdict: 'stop' });
  assert.strictEqual(snsErr(a, 'sn_face', { p_face: 'e:1' }), 'stopped');
  snsCall(a, 'sn_admin_rule', { p_who: me, p_verdict: 'restore' });
  snsCall(a, 'sn_leave');
  assert.strictEqual(a.run('snsMock.tables().me.face'), '', 'やめると消える');
  assert.strictEqual(snsErr(a, 'sn_face', { p_face: 'e:1' }), 'not_member');
});

test('SNS 画面: 自分のページと設定。名前を変える。やめる時は確かめてから(日記は残り、出し方の印だけ外れる)', async () => {
  const a = await snsOpen({});
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow');putPost(TODAY(),'m2','よる',false,null,'page')");
  a.click('snspage', {}); await tick();
  let v = snsView(a); clean(v, '自分のページ');
  assert(a.run('snsV.page.person.me') === true && a.run('snsV.page.items.length') === 2 && v.includes('data-act="snsset"') && !v.includes('data-act="snsfollow"'));
  assert(v.includes(tx(a, 'sns.state.wait')) && v.includes(tx(a, 'sns.state.out')), '今の状態を出す');
  assert(v.includes('data-act="snscfg"'), '右上に歯車の「設定」');
  a.click('snscfg'); await tick(); assert(a.sheet().includes('data-act="snsleave"') && a.sheet().includes('data-act="snsvis"') && !a.sheet().includes('id="snsnm"'), '歯車は、公開の決め方・人の一覧・やめる');
  a.click('snsset'); await tick(); assert(a.sheet().includes('id="snsnm"') && !a.sheet().includes('data-act="snsleave"'), '鉛筆は、名前・顔・自己紹介');
  a.input({ id: 'snsnm', value: '' }); a.click('snsprosave'); await tick(); assert.strictEqual(a.run('SNSME.name'), 'テストの人');
  a.input({ id: 'snsnm', value: 'あ'.repeat(21) }); a.click('snsprosave'); await tick(); assert.strictEqual(a.run('SNSME.name'), 'テストの人', '長い名前は、切らずに断る');
  a.run("globalThis.__say=[];snsSay=x=>{globalThis.__say.push(x)}"); a.input({ id: 'snsnm', value: 'あたらしい名前' }); a.click('snsprosave'); await tick();
  assert.strictEqual(a.run('snsS'), null, '保存できたら、窓を閉じて前の画面へ戻る'); assert(a.json('globalThis.__say').includes(tx(a, 'sns.set.saved')), '保存しましたと知らせる');
  assert.strictEqual(a.run('SNSME.name'), 'あたらしい名前'); assert(snsView(a).includes('あたらしい名前'), 'ページの名前も、返事で新しくなる');
  assert.strictEqual(a.run('S.nick'), 'あたらしい名前', '名前は1つ:AIに渡す文・あいさつも、同じ名前'); assert(a.run('aiText()').includes('【呼び名】あたらしい名前'));
  a.run("tab='settings'"); { const w = a.view(); assert(w.includes('id="setsnsnm"') && !w.includes('id="nick"'), '設定に出る名前の欄は1つだけ'); } a.run("tab='sns'"); a.view(); await tick();
  // 設定の「名前とID」からも、同じ表示名を見て、変えられる(入口は2つ、確かめて送る所は snsNameSend の1つ)
  assert(a.run('snsNameSet()').includes('id="setsnsnm"') && a.run('snsNameSet()').includes('value="あたらしい名前"') && a.run('snsNameSet()').includes(tx(a, 'sns.join.name.h')));
  a.input({ id: 'setsnsnm', value: '' }); a.click('snsrenameset'); await tick(); assert.strictEqual(a.run('SNSME.name'), 'あたらしい名前', '空の名前は断る');
  a.input({ id: 'setsnsnm', value: 'せっていから' }); a.click('snsrenameset'); await tick();
  assert.strictEqual(a.run('SNSME.name'), 'せっていから'); assert.strictEqual(a.run('snsNmDraft'), null); assert(a.run('snsNameSet()').includes('value="せっていから"'));
  assert.strictEqual(load({ guide: 1 }).run('snsNameSet()'), '', '参加していない人には、出さない');
  assert.strictEqual((APPSRC.match(/snsApi\.rename\(/g) || []).length, 1, '名前を送る所は1つ');
  // やめる:確かめの窓で「やめない」なら、何も消えない
  a.run('confirm=()=>false'); a.click('snsleave'); await tick(); assert(a.run('snsMember()') && a.run("pubOf(postOf(TODAY(),'m0'))") === 'flow');
  a.run('confirm=m=>{__asked=m;return true}'); a.click('snsleave'); await tick();
  assert.strictEqual(a.run('__asked'), tx(a, 'sns.leave.confirm'));
  assert(!a.run('snsMember()') && a.run('tab') === 'today');
  assert.deepStrictEqual(a.json("[postOf(TODAY(),'m0').text,postOf(TODAY(),'m0').pub,postOf(TODAY(),'m2').pub]"), ['あさ', null, null], '日記は残り、印だけ外れる');
  assert(!JSON.parse(a.store['karada.sns']).last, '読んだ分の写しも消す');
  a.run("tab='sns'"); a.view(); await tick(); assert(snsView(a).includes(tx(a, 'sns.join.lead', { e: a.run('feelEg()') })), 'やめた後は、参加の説明に戻る');
});

test('SNS 画面: 日記の入力の「非公開にする」。参加中の人にだけ出る。出す時は80字までで、残りの字数を出す。出した日記に「公開中」', async () => {
  const off = load({ guide: 1 }); off.run("postSheet('m0')");
  assert(!off.sheet().includes('pubsel'), '参加していない人には出さない');
  const tried = load({ guide: 1, snsTry: true }); tried.run("postSheet('m0')"); assert(!tried.sheet().includes('pubsel'), 'スイッチだけで、参加していない人にも出さない');
  const a = snsIn({});
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  a.run("snsTook('sn_me',snsMock.call('sn_me'))"); // 端末が覚えている「確かめが済んだか」も合わせる
  a.run("postSheet('m0')"); let sh = a.sheet();
  assert.strictEqual((sh.match(/data-act="pubsel"/g) || []).length, 2, '「みんなに公開」と「自分だけ」の2つ');
  assert(/data-act="pubsel" data-v="" aria-pressed="false"/.test(sh) && sh.includes(tx(a, 'sns.pub.hide')) && a.run('pd.want') === 'flow', 'はじめは公開(設定の初めの値)');
  // 決まりが変わった(見直し2周目の小3、2026-12-30):非公開のスイッチと説明は、ひとことのすぐ下(写真より上)。キーボードが出ている間も見えるように
  assert(sh.indexOf('id="ptx"') < sh.indexOf('id="pubbox"') && sh.indexOf('id="pubbox"') < sh.indexOf('id="phbox"'), 'ひとこと → 非公開のスイッチ → 写真');
  a.click('pubsel', { v: 'evil' }); assert.strictEqual(a.run('pd.want'), 'flow');
  a.click('pubsel', { v: 'flow' }); assert(leftTx(a).includes(tx(a, 'sns.pub.left', { n: 80 })));
  a.$('#ptx').value = 'あ'.repeat(30); a.input({ id: 'ptx', value: 'あ'.repeat(30) });
  assert(leftTx(a).includes(tx(a, 'sns.pub.left', { n: 50 })), '残りの字数');
  a.$('#ptx').value = 'あ'.repeat(85); a.input({ id: 'ptx', value: 'あ'.repeat(85) });
  assert(leftTx(a).includes(tx(a, 'sns.pub.over', { max: 80, n: 5 })));
  a.click('psave');
  assert(a.run("postOf(TODAY(),'m0')") === undefined && a.$('#pnote').textContent === tx(a, 'sns.pub.tooLong', { n: 80, hide: tx(a, 'sns.pub.hide') }), 'こえたら、切らずに断る(保存しない)');
  a.click('pubsel', { v: '' }); a.click('psave');
  assert.deepStrictEqual(a.json("[postOf(TODAY(),'m0').text.length,postOf(TODAY(),'m0').pub]"), [85, null], '出さない日記は、今の400字のまま');
  // 出す
  a.run("postSheet('m1')"); a.click('pubsel', { v: 'flow' }); a.$('#ptx').value = 'ひるごはん'; a.click('psave');
  assert.strictEqual(a.run("postOf(TODAY(),'m1').pub"), 'flow');
  a.run("tab='today'"); let v = a.view();
  assert(v.includes(`<span class="pubtag wait">${tx(a, 'sns.state.wait')}</span>`), '今日の画面の小さい印。最初の3件が済むまでは「確かめ待ち」(自分のページと同じ言葉)');
  assert.strictEqual((v.match(/class="pubtag/g) || []).length, 2, '非公開の日記にも印が付く(食事の箱)'); assert.strictEqual((readAll(a).match(/class="pubtag/g) || []).length, 2, '読む窓にも付く');
  assert(v.includes(`<span class="pubtag private">${tx(a, 'sns.pub.none')}</span>`));
  snsClear(a); a.run('snsApi.me()'); await tick(); v = a.view();
  assert(v.includes(`<span class="pubtag">${tx(a, 'sns.state.out')}</span>`), '3件が済んだら、小さく「公開中」');
  a.run("postSheet('m1')"); assert(/data-act="pubsel" data-v="" aria-pressed="false"/.test(a.sheet()), '開き直すと、今の公開・非公開');
  a.click('pubsel', { v: 'page' }); a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m1').pub"), 'page');
  assert(a.view().includes(tx(a, 'sns.state.out')), '前の版の「ページだけ」は、画面では「公開中」');
  a.run("postSheet('m1')"); a.click('pubsel', { v: '' }); a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m1').pub"), undefined, '外せる');
  // 雑談も同じ
  a.run('chatSheet()'); assert(a.sheet().includes('pubsel')); a.click('pubsel', { v: 'flow' });
  a.$('#ctx').value = 'い'.repeat(81); a.click('csave'); assert.strictEqual(a.run('chatsOf(TODAY()).length'), 0, '長い雑談は、出せない');
  a.$('#ctx').value = 'ひとこと'; a.click('csave'); assert.strictEqual(a.run('chatsOf(TODAY())[0].pub'), 'flow');
  // 運動:その日の4件目からは、選ぶ時に知らせて、保存で「ページだけ」になる
  a.run("for(let i=0;i<4;i++)exr(0,100,{id:'e'+i,n:'うんどう'+i});for(let i=0;i<3;i++)putPost(TODAY(),'x:e'+i,'やった',false,null,'flow')");
  a.run("postSheet('x:e3')"); a.click('pubsel', { v: 'flow' });
  assert(a.$('#pubbox').innerHTML.includes(tx(a, 'sns.pub.exAuto', { n: 3 })));
  a.$('#ptx').value = '4件目'; a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'x:e3').pub"), 'page');
  a.run("postSheet('x:e3')"); a.click('pubsel', { v: 'flow' }); assert(!a.$('#pubbox').innerHTML.includes('1日'), '本人が変える時は、止めない');
  a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'x:e3').pub"), 'flow');
  // 流れに、自分の日記が入る(写しではなく、同じ1件)
  a.run("tab='sns'"); a.view(); await tick();
  assert(a.json('snsV.items').filter(e => e.mine).length >= 4 && snsView(a).includes('ひとこと'));
});

test('SNS 画面: 裏側が返した名前・文・写真の置き場所が HTML の形でも、逃がして出す。スイッチ無しでは、押しても何も起きない', async () => {
  const a = await snsOpen({});
  const X = '<img src=x onerror=1>"\'';
  a.run(`snsV.items=[{who:${JSON.stringify(X)},name:${JSON.stringify(X)},type:{goal:${JSON.stringify(X)}},id:${JSON.stringify(X)},day:TODAY(),slot:'m9',at:${JSON.stringify(X)},text:${JSON.stringify(X)},ats:null,names:[${JSON.stringify(X)}],photo:'javascript:alert(1)',pub:'flow',out_at:'x',mine:false,my:{gb:null,em:${JSON.stringify(X)}}}];snsV.gone={}`);
  let v = a.view(); clean(v, '意地悪な返事');
  assert(!v.includes('<img src=x') && !v.includes('javascript:') && !/"'/.test(v.replace(/="[^"]*"/g, '')), '逃がす');
  a.click('snsmenu', { who: X, id: X }); assert(!a.sheet().includes('<img src=x'));
  a.run(`closeSheet();snsV.gone[snsKey(${JSON.stringify(X)},${JSON.stringify(X)})]='mute'`); assert(!a.view().includes('<img src=x'));
  a.run(`snsV.who='x';snsV.page={person:{who:${JSON.stringify(X)},name:${JSON.stringify(X)},type:{goal:'lose',tags:'x'},me:false,following:false,muted:true},items:snsV.items,next:null}`);
  v = a.view(); assert(!v.includes('<img src=x'));
  // スイッチ無し
  const b = load({ guide: 1 }); const before = b.store['karada.v1'];
  for (const act of b.json('Object.keys(SNSACTS)').concat('pubsel')) b.click(act, { v: '1', who: 'demo-mame', id: 'demo-0', k: 'ad' });
  await tick();
  assert.deepStrictEqual([b.alerts, Object.keys(b.store).filter(k => k.includes('sns')), b.store['karada.v1'], b.run('tab'), b.run('document.body.classList.contains("open")')], [[], [], before, 'today', false]);
});

/* ===== SNS の合格の線(設計 調査/SNS_最初の版の設計.md の9章)。1本ずつ、見本の裏側(snsMock)に対して =====
   上の「SNS: …」「SNS 画面: …」は作りの確かめ。ここは、線を1本ずつ、見る人を全員に広げて確かめる。 */
const snsWho = a => a.json('SNSDEMO.people').map(p => 'demo-' + p[0]);   // 見本の人の番号
const SNSSWITCH = [['all', false], ['all', true], ['follow', false]];     // 流れの切りかえ(みんな・同じタイプだけ・フォロー中)
const snsFlows = (a, as) => SNSSWITCH.flatMap(([tab, same]) => snsAll(a, tab, same, as));
/* 断られた時は、断る言葉を返す */
const snsTry = (a, fn, args, as) => { try { return snsCall(a, fn, args, as); } catch (e) { return e.message; } };
/* 人のページを最後まで読む。開けない時は、断る言葉 */
const snsPageAll = (a, who, as) => { const out = []; let next = null, n = 0; try { do { const r = snsCall(a, 'sn_page', { p_who: who, p_next: next }, as); out.push(...r.items); next = r.next; n++; } while (next && n < 60); } catch (e) { return e.message; } assert(n < 60, 'ページの続きが終わらない'); return out; };
/* 自分を「最初の3件は済んだ人」にする(運営の「問題なし」を3件ぶん) */
const snsClear = a => { for (const i of [1, 2, 3]) snsCall(a, 'sn_admin_rule', { p_who: a.run('SNSME.who'), p_id: 'seen-' + i, p_verdict: 'ok' }); };
/* 並べて確かめる:見本の裏側の表に、抜け・重複・相手のいない行・一覧に無い鍵・食い違いが無いか(見つけた物を文で返す)。決まりは tests/sns_lineup.js の1か所 */
const LINEUP = require('./sns_lineup.js');
const snsAudit = a => LINEUP.problems(a.json(LINEUP.COLLECT));

test('SNS 合格の線: スイッチを入れていない人は、通信が0回。入れて、参加して、出して、切った後の画面も、入れた事の無い人と1字も同じ。見本は外へつながない', async () => {
  let calls = 0;
  const mk = () => { const a = load({ guide: 1 }); a.put({ fetch: () => { calls++; return Promise.reject(new Error('net')); } }); a.run(RICH); a.run("note(0,{id:postId(day(0),'m1'),text:'ひるごはん',post:'m1',at:'12:00'});save()"); return a; };
  const a = mk(), b = mk(), TABS = ['today', 'history', 'sns', 'goals', 'settings'];
  const shots = x => [...TABS.map(v => (x.run(`tab='${v}'`), x.view())), (x.run("tab='today';cur=TODAY();render();postSheet('m1')"), x.sheet()), (x.run('closeSheet();chatSheet()'), x.sheet()), (x.run("closeSheet();postSheet('m0')"), x.sheet())].map(h => (x.run('closeSheet()'), h));
  // 入れていない人:全部の画面を開いて、SNS の押す所を全部押しても、通信は0回
  const before = shots(a);
  for (const act of a.json('Object.keys(SNSACTS)').concat('pubsel')) a.click(act, { v: '1', who: 'demo-mame', id: 'demo-0', k: 'ad' });
  for (const type of ['scroll', 'touchstart', 'touchmove', 'touchend']) assert.strictEqual((a.handlers[type] || []).length, (b.handlers[type] || []).length, '聞き耳を足さない: ' + type);
  await tick(); assert.strictEqual(calls, 0, 'スイッチ無しで通信した');
  assert.deepStrictEqual(before, shots(b), '同じ記録の2人の画面は同じ(くらべ方の確かめ)');
  assert(before.every(h => !/data-act="(sns|pubsel)/.test(h)), 'スイッチ無しの画面に、SNS の押す所が無い');
  // 入れて、参加して、出して、反応して、開いて回る。見本は、外へ1回もつながない
  a.run('snsSwitch(true)'); await tick();
  await a.run("snsApi.join('なまえ',true)"); a.run("putPost(day(0),'m1','ひるごはん',false,null,'flow')"); b.run("putPost(day(0),'m1','ひるごはん',false,null,'flow')");
  assert.deepStrictEqual([a.run("postOf(day(0),'m1').pub"), b.run("postOf(day(0),'m1').pub")], ['flow', undefined]);
  a.run("tab='sns'"); a.view(); await tick(); a.click('snsmore'); await tick();
  await a.run("Promise.all([snsApi.follow('demo-mame'),snsApi.react('demo-mame','demo-0',1,'joy'),snsApi.mute('demo-niku'),snsApi.block('demo-kome'),snsApi.report('demo-ama','demo-6','ad'),snsApi.people(),snsApi.page('demo-mame'),snsApi.rename('べつの名前'),snsApi.me()])");
  a.click('snspage', { who: 'demo-mame' }); await tick(); a.click('snsback'); a.click('snsset'); await tick(); a.run('closeSheet()');
  assert(a.run('snsV.items.length') > 20, '(くらべ方の確かめ)流れを読めている');
  assert.strictEqual(calls, 0, '見本の裏側が、外へつないだ');
  // 切る:画面は、入れた事の無い人と同じに戻る(日記の印は残るが、出ない)
  assert.strictEqual(a.run('S.nick'), 'べつの名前'); a.run("S.nick='';nickDraft=null;save()"); // 名前は1つ:参加した名前だけは残る。ほかは同じ
  a.run('snsSwitch(false)'); await tick();
  const [sa, sb] = [shots(a), shots(b)];
  sa.forEach((h, i) => assert.strictEqual(h, sb[i], '切った後の画面が、入れた事の無い人とちがう: ' + (TABS[i] || 'シート' + (i - 3))));
  for (const type of ['scroll', 'touchstart', 'touchmove', 'touchend', 'touchcancel']) (a.handlers[type] || []).forEach(f => f({ target: {}, touches: [{ clientY: 0 }] }));
  await tick(); assert.strictEqual(calls, 0);
  const sets = x => ({ ...x.json('settingsOut()'), pid: '' });   // 端末ごとの人の番号だけは、もともと別
  assert.deepStrictEqual(sets(a), sets(b), '送る設定の形は同じ');
  const strip = L => JSON.stringify(L).replace(/,"pub":"flow"/, '');
  assert.strictEqual(strip(a.json('localEntries()')), JSON.stringify(b.json('localEntries()')), '送る記録のちがいは、自分で出した1件の印だけ');
});

test('SNS 合格の線: 出す印の無い日記・「ページだけ」の日記は、だれの流れにも1件も出ない。印を外した後・消した後・やめた後・入り直した後も', () => {
  const a = snsIn({ type: { goal: 'lose', pace: '', tags: [] } }), me = a.run('SNSME.who'), people = snsWho(a);
  snsClear(a);                                                             // 最初の3件は済んだ人(=flow の日記は、ほかの人の流れに出る)
  for (const p of people) snsCall(a, 'sn_follow', { p_who: me }, p);         // 全員が自分をフォローしている(フォロー中の流れにも出る形)
  a.run(`food(0,vec({kcal:300}),{m:0,n:'ZZひみつの食べ物'});food(0,vec({kcal:300}),{m:1,n:'ZZページの食べ物'});food(0,vec({kcal:300}),{m:2,n:'ZZ流れの食べ物'});
    putPost(day(0),'m0','ZZ自分だけの朝',true,null,'');putPost(day(0),'m1','ZZページだけの昼',true,null,'page');putPost(day(0),'m2','ZZ流れに出す夜',false,null,'flow');
    note(1,{id:'chat-'+day(1)+'-0',text:'ZZ雑談',chat:true,at:'09:00'});note(1,{id:'cm1',text:'ZZAIのコメント',re:'day',ai:true});note(1,{id:'n9',text:'ZZメモ'});rest(2);save()`);
  const flowOf = as => JSON.stringify(snsFlows(a, as)), pageOf = as => JSON.stringify(snsPageAll(a, as ? me : null, as));
  const PRIVATE = ['ZZ自分だけ', 'ZZひみつ', 'ZZ雑談', 'ZZAI', 'ZZメモ', 'おやすみ'], PAGE = ['ZZページだけ', 'ZZページの食べ物'], FLOW = ['ZZ流れに出す夜', 'ZZ流れの食べ物'];
  const none = (s, L, where) => L.forEach(x => assert(!s.includes(x), `${where}: ${x} が出ている`)), some = (s, L, where) => L.forEach(x => assert(s.includes(x), `${where}: ${x} が出ていない`));
  const everyone = (inFlow, inPage, when) => {
    for (const p of [undefined, ...people]) {
      const f = flowOf(p), g = pageOf(p), w = `${when}(${p || '自分'})`;
      none(f, PRIVATE.concat(PAGE), w + 'の流れ'); (inFlow ? some : none)(f, FLOW, w + 'の流れ'); some(g, PAGE, w + 'のページ');
      if (p) { none(g, PRIVATE, w + 'のページ'); (inPage ? some : none)(g, FLOW, w + 'のページ'); }
      else { some(g, ['ZZ自分だけ', 'ZZひみつ', 'ZZ雑談'], w + 'のページ(非公開の日記は、自分には見える)'); none(g, ['ZZAI', 'ZZメモ', 'おやすみ'], w + 'のページ'); }
    }
    assert(!JSON.stringify(a.json('snsMock.tables().posts')).match(/ZZ(自分だけ|ひみつ|雑談|AI|メモ)/), when + ': 裏側の表に、出していない日記がある');
  };
  everyone(true, true, '出した');
  assert.deepStrictEqual(snsAll(a, 'all', false, 'demo-mame').filter(e => e.who === me).map(e => e.pub), ['flow']);
  // 「ページだけ」に変える → 流れから外れる(ページには残る)。「自分だけ」に変える → どこにも出ない
  a.run("putPost(day(0),'m2','ZZ流れに出す夜',false,null,'page')"); everyone(false, true, 'ページだけにした');
  a.run("putPost(day(0),'m2','ZZ流れに出す夜',false,null,'')"); everyone(false, false, '印を外した');
  assert(pageOf(undefined).includes('ZZ流れに出す夜'), '非公開にした日記は、自分のページには残る');
  a.run("putPost(day(0),'m2','ZZ流れに出す夜',false,null,'flow')"); everyone(true, true, '出し直した');
  // 文を直しても、印の無い日記は出ない。雑談に印を付けると出る、外すと消える
  a.run("putPost(day(0),'m0','ZZ自分だけの朝。直した',true,null)"); everyone(true, true, '印の無い日記を直した');
  a.run("setPub(day(1),chatsOf(day(1))[0],'flow');save()"); assert(flowOf('demo-mame').includes('ZZ雑談'), '(くらべ方の確かめ)雑談も、印を付ければ出る');
  a.run("setPub(day(1),chatsOf(day(1))[0],'');save()"); everyone(true, true, '雑談の印を外した');
  // 日記を消す → どこにも出ない
  a.run("dropDiary(day(0),'m2');save()"); everyone(false, false, '消した');
  a.run("putPost(day(0),'m2','ZZ流れに出す夜',false,null,'flow')"); everyone(true, true, '書き直した');
  // やめる → だれの流れにも、ページにも出ない。フォローしていた人の一覧からも消える
  a.run("snsTook('sn_leave',snsMock.call('sn_leave'))");
  for (const p of people) {
    none(flowOf(p), PRIVATE.concat(PAGE, FLOW), 'やめた後の流れ ' + p);
    assert.strictEqual(snsPageAll(a, me, p), 'not_found', 'やめた人のページは開かない');
    assert(!JSON.stringify(snsCall(a, 'sn_people', {}, p)).includes(me), 'フォローの一覧に残っている');
  }
  assert(!JSON.stringify(a.json('snsMock.tables().posts')).includes('ZZ'), 'やめた後、裏側の表に日記が残っている');
  assert.strictEqual(a.run("Object.values(S.days).flatMap(D=>D.notes||[]).filter(n=>n.pub!==undefined).length"), 0);
  assert.strictEqual(a.run("postOf(day(0),'m2').text"), 'ZZ流れに出す夜', '日記そのものは残る');
  // 入り直しても、前の日記は、勝手に出ない(1件ずつ、選び直す)
  a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'もどった',p_agree:true}))");
  for (const p of [undefined, ...people]) none(flowOf(p), PRIVATE.concat(PAGE, FLOW), '入り直した後の流れ');
  for (const p of people) none(pageOf(p), PRIVATE.concat(PAGE, FLOW), '入り直した後のページ');
  assert(snsPageAll(a, null).every(e => e.pub === null && e.state === 'private'), '入り直した後の、自分のページは全部が非公開');
  assert.deepStrictEqual(snsAudit(a), []);
});

for (const PUT of ['kr_save', 'sn_put']) test('SNS 本物: IDのある人は、本物の裏側へ送る。公開の番号と名前を添え、断られたら端末の印も外す。IDの無い人は見本だけで、外へ送らない(' + (PUT === 'kr_save' ? '番号を添える送り方' : '関数が無いサーバー') + ')', async () => {
  const TOKEN = 'c0ffee12'.repeat(6), sent = [], wait = () => new Promise(r => setTimeout(r, 40)); let refuse = false, n = 0;
  const a = load({ guide: 1, snsTry: true }, { 'karada.cloud': JSON.stringify({ token: TOKEN, known: {}, queue: [], rev: 1 }) });
  a.put({ fetch: (u, o) => { const fn = String(u).split('/rpc/')[1], b = JSON.parse(o.body); sent.push([fn, b]);
    const r = fn === 'sn_me' ? { member: true, who: 'w1', name: 'わたし', bio: '', face: '', state: 'on', epoch: 77, cleared: true, type: {} } : fn === PUT && (PUT === 'sn_put' || b.p_kind === 'note') ? { seq: 50 + n, pub: refuse ? null : b.p_data.pub || null, pubn: ++n, pube: 77, kept: false }
      : (fn === 'kr_save' || fn === 'kr_drop') && PUT === 'kr_save' ? { seq: 9 } : fn === 'kr_join' ? { rev: 1, entries: [], settings: {} } : fn === 'kr_pull' ? { rev: 1, same: true } : fn === 'sn_flow' ? { items: [], next: null, today: 0 } : null;
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r), text: () => Promise.resolve(JSON.stringify(r)) }); } });
  a.run('snsFit()'); await a.run('snsApi.me()'); assert(a.run('snsMember()&&snsLive()')); sent.length = 0;
  a.run("food(0,vec({kcal:300}),{m:1,n:'カレー'});putPost(day(0),'m1','ひる',false,null,'flow');save()"); await wait();
  const p = sent.filter(x => x[0] === PUT && x[1].p_id.startsWith('post-')); assert(p.length >= 1, '日記は PUT で送る: ' + sent.map(x => x[0]));
  const b = p[p.length - 1][1]; assert.strictEqual(b.p_token, TOKEN); assert.strictEqual(b.p_data.pube, 77); assert.deepStrictEqual(b.p_names.map(x => x.n), ['カレー']); assert(!sent.some(x => x[0] === 'kr_put' && x[1].p_kind === 'note'));
  assert.strictEqual(a.run("postOf(day(0),'m1').pub"), 'flow');
  sent.length = 0; a.run("food(0,vec({kcal:50}),{m:1,n:'サラダ'});save()"); await wait();
  const q = sent.filter(x => x[0] === PUT && x[1].p_id.startsWith('post-')); assert(q.length === 1 && q[0][1].p_names.length === 2 && q[0][1].p_data.pubn === n - 1, '後から足した食べ物の名前も、番号を添えて送り直す: ' + JSON.stringify(q));
  sent.length = 0; a.run('save()'); await wait(); assert(!sent.some(x => x[0] === PUT && x[1].p_id.startsWith('post-')), '変わっていなければ送らない');
  refuse = true; a.run("putPost(day(0),'m2','よる',false,null,'flow');save()"); await wait(); assert(!a.run("postOf(day(0),'m2').pub"), '断られたら、端末でも非公開に戻す');
  a.run("tab='sns';render()"); assert(!a.view().includes(tx(a, 'sns.demoNote')));
  const d = snsIn({}); let out = 0; d.put({ fetch: () => { out++; return Promise.reject(new Error('net')); } }); d.run("tab='sns';render()"); await wait(); assert(d.view().includes(tx(d, 'sns.demoNote')) && out === 0, 'IDの無い人は、見本だと書いて、外へ送らない');
});
for (const PUT of ['kr_save', 'sn_put']) test('SNS 本物: 見本で付けた公開は、IDにつないでも持ちこまない。圏外で公開→非公開・消した物は、一度も公開で送らない。受け取っただけでは送り直さない(' + (PUT === 'kr_save' ? '番号を添える送り方' : '関数が無いサーバー') + ')', async () => {
  const TOKEN = 'c0ffee13'.repeat(6), wait = () => new Promise(r => setTimeout(r, 40)); let sent = [], off = false, st = { rev: 5, entries: [], settings: {} }, put = b => ({ seq: 9, pub: b.p_data.pub || null, pubn: (b.p_data.pubn || 0) + 1, pube: 77, kept: false });
  const net = (u, o) => { const fn = String(u).split('/rpc/')[1], b = JSON.parse(o.body); if (off) return Promise.reject(new Error('net')); sent.push([fn, b]);
    const r = fn === 'sn_me' ? { member: true, who: 'w1', name: 'わたし', bio: '', face: '', state: 'on', epoch: 77, cleared: true, type: {} } : fn === PUT && (PUT === 'sn_put' || b.p_kind === 'note') ? put(b) : (fn === 'kr_save' || fn === 'kr_drop') && PUT === 'kr_save' ? { seq: 9 } : fn === 'kr_join' ? st : fn === 'kr_pull' ? (b.p_rev == null ? st : { rev: 5, same: true }) : fn === 'sn_flow' ? { items: [], next: null, today: 0 } : null;
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r), text: () => Promise.resolve(JSON.stringify(r)) }); };
  const pubs = () => sent.filter(x => x[0] === PUT && x[1].p_data && x[1].p_data.pub); // 関数が無いサーバーでは、はじめに kr_save を1回ためす
  const a = snsIn({}); a.put({ fetch: net }); a.run("food(0,vec({kcal:300}),{m:1,n:'ないしょ'});putPost(day(0),'m1','見本だけ',false,null,'flow');save()"); assert.strictEqual(a.run("postOf(day(0),'m1').pub"), 'flow');
  await a.run(`cloudStart('${TOKEN}')`); await wait(); await a.run('snsApi.me()'); a.run("food(0,vec({kcal:50}),{m:1,n:'あと'});save()"); await wait(); await wait();
  assert.strictEqual(pubs().length, 0, '見本の公開は、本物へ出ない: ' + JSON.stringify(pubs())); assert(!a.run("postOf(day(0),'m1').pub"));
  assert.strictEqual(a.run("postOf(day(0),'m1').text"), '見本だけ', '日記そのものは残る');
  off = true; sent = []; a.run("putPost(day(0),'m2','ひみつ',false,null,'flow');save()"); await wait(); a.run("setPub(day(0),postOf(day(0),'m2'),null);save()"); await wait(); a.run("putPost(day(0),'m0','けす',false,null,'flow');save()"); await wait(); a.run("getDay(day(0)).notes=getDay(day(0)).notes.filter(n=>n.post!=='m0');save()"); await wait();
  off = false; a.run('cloudPush()'); await wait(); await wait(); assert(sent.some(x => x[0] === PUT && x[1].p_id.startsWith('post-'))); assert.strictEqual(pubs().length, 0, '非公開にした物を、一度も公開で送らない');
  a.run("putPost(day(0),'m2','だす',false,null,'flow');save()"); for (let i = 0; i < 50 && !pubs().length; i++) await wait(); assert.strictEqual(pubs().length, 1); const e = pubs()[0][1];
  st = { rev: 6, settings: {}, entries: [{ id: e.p_id, day: e.p_day, kind: 'note', data: { ...e.p_data, pubn: 3, pubf: {} } }] };
  const b = load({ guide: 1, snsTry: true }, { 'karada.cloud': JSON.stringify({ token: TOKEN, known: {}, queue: [] }) }); b.put({ fetch: net }); sent = [];
  await b.run('cloudPull(true)'); await b.run('snsApi.me()'); b.run('cloudPush()'); await wait(); assert.strictEqual(sent.filter(x => x[0] === PUT && x[1].p_id.startsWith('post-')).length, 0, '受け取っただけの日記は送り直さない');
  put = b => ({ seq: 9, pub: null, pubn: 9, pube: 77, kept: false }); b.run("setTimeout=f=>{f();return 0};globalThis.__t=[];tell=x=>{globalThis.__t.push(x)};putPost(day(0),'m2','だす2',false,null,'flow');save()"); await wait(); assert(b.json('globalThis.__t').includes(tx(b, 'sns.moved')), 'ほかの端末で変わった時に、回数の上限とは言わない');
});
test('SNS 合格の線: 引き継ぎ用のID・端末の人の番号・AIの鍵・呼び名・体重は、流れ・人のページ・一覧の返事のどこにも入っていない', async () => {
  const TOKEN = 'c0ffee11'.repeat(6), AIK = 'aik-HIMITSU-0123456789';
  const a = load({ guide: 1, snsTry: true, nick: 'ZZ呼び名', type: { goal: 'lose', pace: 'easy', tags: ['veg'], tone: 'hard' } }, { 'karada.cloud': JSON.stringify({ token: TOKEN, known: {}, queue: [], ai: true, aik: AIK }) });
  a.put({ fetch: () => Promise.reject(new Error('net')) });
  a.run('snsBack.send=(fn,args)=>Promise.resolve(snsMock.call(fn,args));snsFit()'); // IDのある人は本物につながるので、ここだけ見本の返事で見る
  a.run("S.weights={[day(0)]:67.4};S.goalW=61.5;save()");
  assert.strictEqual(a.run('C.token'), TOKEN); assert.strictEqual(a.run('S.type.tone'), 'hard'); const pid = a.run('S.pid'); assert(pid && pid.length > 8);
  a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'公開の名前',p_agree:true}))"); snsClear(a);
  const me = a.run('SNSME.who'), people = snsWho(a);
  assert(me !== pid && !me.includes(TOKEN) && !TOKEN.includes(me), '公開の人の番号は、引き継ぎID・端末の番号と別の物');
  a.run("food(0,vec({kcal:300}),{m:1,n:'カレー'});putPost(day(0),'m1','ひるごはん',false,null,'flow');putPost(day(0),'m2','よる',false,null,'page')");
  for (const p of people.slice(0, 3)) { snsCall(a, 'sn_follow', { p_who: me }, p); snsCall(a, 'sn_react', { p_who: me, p_id: a.run("postId(day(0),'m1')"), p_gb: 1, p_em: 'joy' }, p); }
  await a.run("Promise.all([snsApi.follow('demo-mame'),snsApi.mute('demo-niku'),snsApi.block('demo-kome'),snsApi.react('demo-saba','demo-4',1,'love')])");
  // ほかの人が受け取る返事の全部(流れの3つの切りかえ・自分のページ・その人のページ・一覧・フォロー・ミュート)
  const theirs = people.flatMap(p => [snsFlows(a, p), snsPageAll(a, me, p), snsPageAll(a, null, p), snsCall(a, 'sn_people', {}, p), ...['sn_follow', 'sn_mute'].map(f => snsTry(a, f, { p_who: me, p_on: true }, p))]);
  theirs.push(snsCall(a, 'sn_page', { p_who: me }, 'demo-mame'));
  const admin = snsCall(a, 'sn_admin_list');
  // 自分が受け取る返事(口を通して)
  const mine = JSON.parse(await a.run("Promise.all([snsApi.me(),snsApi.flow('all',false),snsApi.flow('follow'),snsApi.page(),snsApi.page('demo-mame'),snsApi.people(),snsApi.rename('公開の名前')]).then(x=>JSON.stringify(x))"));
  const SECRETS = [[TOKEN, '引き継ぎ用のID'], [TOKEN.slice(0, 12), '引き継ぎ用のIDの頭'], [TOKEN.slice(-12), '引き継ぎ用のIDの終わり'], ['EMZ-', 'IDの頭の字'], [pid, '端末の人の番号'], [AIK, 'AIの鍵'], ['ZZ呼び名', '呼び名'], ['67.4', '体重'], ['61.5', '目標の体重'], ['"tone"', '言い方(人に見せない分類)'], ['"hard"', '言い方']];
  for (const [what, L] of [['ほかの人への返事', theirs], ['運営の一覧', admin], ['自分への返事', mine], ['端末の SNS の置き場', [a.store['karada.sns'], a.store['karada.sns.mock']]], ['裏側の表', a.json('snsMock.tables()')]])
    for (const [s, name] of SECRETS) assert(!JSON.stringify(L).includes(s), `${what}に、${name}が入っている`);
  assert(JSON.stringify(theirs).includes(me) && JSON.stringify(theirs).includes('公開の名前') && JSON.stringify(theirs).includes('ひるごはん'), '(くらべ方の確かめ)公開の番号・名前・出した日記は入っている');
  // 返事の鍵は、決めた物だけ(足した時は、ここと server/draft_sns.sql の頭の一覧に足す)
  const KEYS = new Set(['nut', 'who', 'name', 'face', 'bio', 'type', 'goal', 'pace', 'tags', 'id', 'day', 'slot', 'at', 'text', 'ats', 'names', 'photo', 'pub', 'out_at', 'nth', 'mark', 'mine', 'my', 'gb', 'em', 'state', 'got', 'person', 'me', 'following', 'muted', 'items', 'next', 'today', 'follows', 'blocks', 'mutes', 'ok', 'member', 'joined_at', 'cleared', 'closed', 'followers', 'feels', 'fresh', 'n', 'news', 'fol',
    ...a.json('SNSFEELS').map(f => f[0])]);
  const ADMIN = ['gate', 'why', 'counts', 'on', 'stopped', 'out', 'reported', 'wait', 'hidden', 'first', 'ruled', 'edited', 'reports', 'n'];   // 運営の一覧だけにある鍵
  const walk = (v, out) => { if (Array.isArray(v)) v.forEach(x => walk(x, out)); else if (v && typeof v === 'object') for (const k of Object.keys(v)) { out.add(k); walk(v[k], out); } return out; };
  assert.deepStrictEqual([...walk([theirs, mine], new Set())].filter(k => !KEYS.has(k)), [], '知らない鍵が返事にある');
  assert.deepStrictEqual([...walk(admin, new Set())].filter(k => !KEYS.has(k) && !ADMIN.includes(k)), [], '運営の一覧に、知らない鍵がある');
  // グー・ブーは、相手に見せない:日記の持ち主への返事に gb が無い(届くのは、気持ちの絵の数だけ)
  const own = snsCall(a, 'sn_page', {}, 'demo-saba'); assert(own.items.every(e => e.mine && !('my' in e)) && !JSON.stringify(own).includes('"gb"'));
  assert(own.items.find(e => e.id === 'demo-4').got.love >= 1);
});

test('SNS 合格の線: 同じ参加・フォロー・反応・ミュート・ブロック・通報を、口から2回(同時にも)送っても1件。返事も同じ', async () => {
  const a = load({ guide: 1, snsTry: true });
  const rows = () => a.json("(T=>({people:T.people.length,follow:T.follow.length,block:T.block.length,mute:T.mute.length,react:T.react.length,report:T.report.length}))(snsMock.tables())"), base = rows();
  const twice = async (code, want) => {   // 同時に2回 → もう1回。3つの返事が同じで、行の数が want
    const [x, y] = JSON.parse(await a.run(`Promise.all([${code},${code}]).then(x=>JSON.stringify(x))`)), z = JSON.parse(await a.run(`${code}.then(x=>JSON.stringify(x))`));
    assert.deepStrictEqual([y, z], [x, x], code); if (want) assert.deepStrictEqual(rows(), { ...base, ...want }, code); assert.deepStrictEqual(snsAudit(a), [], code); return x;
  };
  const P = { people: base.people + 1 }, R = base.report + 1;
  const me = await twice("snsApi.join('なまえ',true)", P); assert(me.member && me.who);
  assert.deepStrictEqual(await twice("snsApi.follow('demo-mame')", { ...P, follow: 1 }), { ok: true, following: true });
  assert.deepStrictEqual(await twice("snsApi.react('demo-mame','demo-0',1,'joy')", { ...P, follow: 1, react: 1 }), { ok: true, gb: 1, em: 'joy' });
  assert.deepStrictEqual(await twice("snsApi.react('demo-mame','demo-0',-1,null)", { ...P, follow: 1, react: 1 }), { ok: true, gb: -1, em: 'joy' }, 'グーからブーに変えても、人と日記の組で1行');
  assert.deepStrictEqual(await twice("snsApi.mute('demo-niku')", { ...P, follow: 1, react: 1, mute: 1 }), { ok: true, muted: true });
  assert.deepStrictEqual(await twice("snsApi.report('demo-ama','demo-6','ad')", { ...P, follow: 1, react: 1, mute: 1, report: R }), { ok: true });
  assert.deepStrictEqual(await twice("snsApi.report('demo-ama','demo-6','other')", { ...P, follow: 1, react: 1, mute: 1, report: R }), { ok: true }, '理由を変えて送っても1件');
  assert.strictEqual(a.json('snsMock.tables().report').filter(r => r[0] === me.who)[0][3], 'ad', '理由は、はじめの物のまま');
  assert.deepStrictEqual(await twice("snsApi.block('demo-mame')", { ...P, follow: 0, react: 1, mute: 1, report: R, block: 1 }), { ok: true, blocked: true });
  // 外すのも、2回送って同じ
  assert.deepStrictEqual(await twice("snsApi.block('demo-mame',false)", { ...P, react: 1, mute: 1, report: R }), { ok: true, blocked: false });
  assert.deepStrictEqual(await twice("snsApi.react('demo-mame','demo-0',0,'')", { ...P, mute: 1, report: R }), { ok: true, gb: null, em: null });
  assert.deepStrictEqual(await twice("snsApi.mute('demo-niku',false)", { ...P, report: R }), { ok: true, muted: false });
  assert.deepStrictEqual(await twice("snsApi.follow('demo-mame',false)", { ...P, report: R }), { ok: true, following: false });
  // 画面のボタンを続けて押しても同じ
  a.run("tab='sns'"); a.view(); await tick();
  const e = a.json('snsV.items').find(x => x.who === 'demo-yasai'), at = { who: e.who, id: e.id }, mine = k => a.json(`snsMock.tables().${k}`).filter(r => r[0] === me.who && r[2] === e.id);
  a.click('snsgb', { ...at, v: '1' }); a.click('snsgb', { ...at, v: '1' }); a.click('snsgb', { ...at, v: '1' }); await tick();
  assert.deepStrictEqual(mine('react').map(r => r[3]), [1], '続けて3回押しても、グーが1件');
  a.click('snsfeel', { ...at, v: 'joy' }); a.click('snsfeel', { ...at, v: 'joy' }); await tick();
  assert.deepStrictEqual(mine('react').map(r => [r[3], r[4]]), [[1, 'joy']], '気持ちの絵を続けて押しても、同じ行に1つ');
  a.click('snsmenu', at); a.click('snswhy', { k: 'other' }); a.click('snsreport'); a.click('snsreport'); await tick();
  assert.strictEqual(mine('report').length, 1, '通報を続けて押しても1件');
  a.click('snspage', { who: 'demo-saba' }); await tick(); a.click('snsfollow'); a.click('snsfollow'); await tick();
  assert.strictEqual(a.json('snsMock.tables().follow').filter(r => r[0] === me.who && r[1] === 'demo-saba').length, 1, 'フォローを続けて押しても1件');
  assert.deepStrictEqual(await twice('snsApi.leave()'), { ok: true });
  assert.deepStrictEqual(snsAudit(a), []);
});

test('SNS 合格の線: ブロックした相手の日記は、みんな・同じタイプ・フォロー中・ページ・反応・通報・圏外の写しの、どこにも出ない。相手からも見えない', async () => {
  const TY = { type: { goal: 'lose', pace: '', tags: [] } }, X = 'demo-kome';   // kome は、目的が同じ(lose)人
  const a = await snsOpen(TY), me = a.run('SNSME.who');
  snsClear(a); a.run("putPost(TODAY(),'m1','ZZ自分の昼',false,null,'flow')");
  await a.run(`snsApi.follow('${X}')`); snsCall(a, 'sn_follow', { p_who: me }, X);
  for (const [tab, same] of SNSSWITCH) assert(snsAll(a, tab, same).some(e => e.who === X), `(くらべ方の確かめ)ブロックの前は出ている: ${tab} ${same}`);
  assert(snsAll(a, 'all', false, X).some(e => e.who === me) && snsAll(a, 'follow', false, X).some(e => e.who === me));
  a.click('snsnew'); await tick();
  const e = a.json('snsV.items').find(x => x.who === X), name = e.name, texts = snsPageAll(a, X).map(x => escH(x.text.split('\n')[0]));
  assert(texts.length > 1 && JSON.parse(a.store['karada.sns']).last.items.some(x => x.who === X), '(くらべ方の確かめ)前に読んだ分に入っている');
  const others = () => snsWho(a).filter(p => p !== X).map(p => snsIds(snsAll(a, 'all', false, p))), base = others();
  a.click('snsmenu', { who: e.who, id: e.id }); a.click('snsblock'); await tick();
  // 裏側:どの切りかえでも、ページでも、反応でも、通報でも
  for (const [tab, same] of SNSSWITCH) assert(!snsAll(a, tab, same).some(x => x.who === X), `ブロックの後に出ている: ${tab} ${same}`);
  assert.strictEqual(snsPageAll(a, X), 'not_found');
  assert.strictEqual(snsErr(a, 'sn_react', { p_who: X, p_id: e.id, p_em: 'joy' }), 'not_found'); assert.strictEqual(snsErr(a, 'sn_report', { p_who: X, p_id: e.id, p_why: 'ad' }), 'not_found');
  assert.strictEqual(snsErr(a, 'sn_follow', { p_who: X }), 'cannot'); assert.deepStrictEqual(snsCall(a, 'sn_people').follows, []);
  // 相手から:自分の日記が、流れにもページにも出ない。フォローも反応もできない
  assert(!snsFlows(a, X).some(x => x.who === me)); assert.strictEqual(snsPageAll(a, me, X), 'not_found');
  assert.strictEqual(snsErr(a, 'sn_follow', { p_who: me }, X), 'cannot'); assert.strictEqual(snsErr(a, 'sn_react', { p_who: me, p_id: a.run("postId(TODAY(),'m1')"), p_em: 'joy' }, X), 'not_found');
  assert.deepStrictEqual(snsCall(a, 'sn_people', {}, X).follows.filter(p => p.who === me), []);
  assert.deepStrictEqual(others(), base, 'ほかの人の流れは変わらない');
  // 画面:相手の文がどこにも無い。読み直しても、切りかえても
  const shown = () => texts.filter(x => snsView(a).includes(x));
  assert.deepStrictEqual(shown(), [], 'ブロックした直後の画面');
  for (const step of [() => a.click('snsnew'), () => a.click('snssame'), () => a.click('snsmore'), () => a.click('snstab', { v: 'follow' }), () => a.click('snstab', { v: 'all' }), () => a.click('snssame')]) {
    step(); await tick(); assert(!a.json('snsV.items').some(x => x.who === X)); assert.deepStrictEqual(shown(), []); assert(!snsView(a).includes(`data-who="${X}"`));
  }
  a.click('snspage', { who: X }); await tick(); assert(snsView(a).includes(tx(a, 'sns.page.none')) && !snsView(a).includes(escH(name))); a.click('snsback');
  // 圏外の写し:ブロックした後、読み直せないまま閉じて、圏外で開き直しても出ない
  const b = await snsOpen(TY), eb = b.json('snsV.items').find(x => x.who === X);
  b.click('snsmenu', { who: eb.who, id: eb.id }); b.click('snsblock'); await tick();
  assert(!JSON.parse(b.store['karada.sns']).last.items.some(x => x.who === X), '前に読んだ分の写しに、ブロックした人の日記が残っている');
  const c = load(undefined, { ...b.store }); c.run("snsBack.send=()=>Promise.reject(new Error('Failed to fetch'));tab='sns'"); c.view(); await tick();
  assert(c.run('snsV.off') === true && c.run('snsV.items.length') > 0, '(くらべ方の確かめ)圏外で、前に読んだ分が出ている');
  assert(!c.json('snsV.items').some(x => x.who === X) && !snsView(c).includes(escH(eb.name)), '圏外で開き直すと、ブロックした人の日記が出る');
  // 通報した日記・ブーした日記・流れに出さない人も、圏外の写しに残さない
  const d = await snsOpen({}), L = d.json('snsV.items').filter(x => !x.mine), whos = [...new Set(L.map(x => x.who))], [r, g, m] = whos.slice(0, 3).map(w => L.find(x => x.who === w));
  d.click('snsmenu', { who: r.who, id: r.id }); d.click('snswhy', { k: 'ad' }); d.click('snsreport'); await tick();
  d.click('snsgb', { who: g.who, id: g.id, v: '-1' }); await tick();
  d.click('snsmenu', { who: m.who, id: m.id }); d.click('snsmute'); await tick();
  const last = JSON.parse(d.store['karada.sns']).last.items;
  assert(!last.some(x => x.who === r.who && x.id === r.id), '通報した日記が、写しに残っている'); assert(!last.some(x => x.who === g.who && x.id === g.id), 'ブーした日記が、写しに残っている'); assert(!last.some(x => x.who === m.who), '流れに出さない人の日記が、写しに残っている');
  assert(last.length > 0 && last.length < 20);
  const f = load(undefined, { ...d.store }); f.run("snsBack.send=()=>Promise.reject(new Error('Failed to fetch'));tab='sns'"); f.view(); await tick();
  assert(f.run('snsV.items.length') === last.length && !snsView(f).includes(escH(r.text.split('\n')[0])) && !snsView(f).includes(escH(g.text.split('\n')[0])), '圏外で開き直すと、通報・ブーした日記が出る');
});

test('SNS 合格の線: 通報で隠れるのは、参加7日以上の、ちがう2人から。参加したばかりの人・止められた人の通報は数えない。運営が「問題なし」にすると戻る', () => {
  const a = snsIn(), L = a.json('LIMITS'), T = 'demo-ama', ID = 'demo-6';
  const sees = (as, id = ID) => snsIds(snsAll(a, 'all', false, as)).includes(id), rep = (as, id = ID, who = T) => snsCall(a, 'sn_report', { p_who: who, p_id: id, p_why: 'harass' }, as);
  const days = Object.fromEntries(a.json('SNSDEMO.people').map(p => ['demo-' + p[0], p[4]]));
  assert.deepStrictEqual([L.snsRepDays, L.snsRepN], [7, 2]); assert(days['demo-shin'] < 7 && ['demo-mame', 'demo-saba', 'demo-kin', 'demo-hashi', 'demo-yasai'].every(p => days[p] >= 7));
  assert(sees('demo-yasai'), '(くらべ方の確かめ)通報の前は出ている');
  // 参加したばかりの2人(自分=今日、しん入り=1日)では、隠れない
  rep(); rep('demo-shin'); assert(sees('demo-yasai'), '参加7日未満の2人で隠れた'); assert(!sees() && !sees('demo-shin'), '通報した本人の画面からは、すぐ消える');
  // 7日以上が1人+ばかりが2人でも、隠れない。7日以上の2人目で、隠れる
  rep('demo-mame'); rep('demo-mame'); assert(sees('demo-yasai'), '7日以上は、まだ1人(同じ人の2回は1人)');
  rep('demo-saba'); assert(!sees('demo-yasai') && !sees('demo-kin'), '7日以上の2人で、3人目の画面から消える');
  assert(!snsIds(snsPageAll(a, T, 'demo-yasai')).includes(ID), 'ページからも消える'); assert.strictEqual(snsErr(a, 'sn_react', { p_who: T, p_id: ID, p_em: 'joy' }, 'demo-yasai'), 'not_found');
  assert.strictEqual(snsPageAll(a, null, T).find(e => e.id === ID).state, 'hidden', '本人には見えていて、「今ほかの人に見えていません」');
  assert(snsAll(a, 'all', false, T).some(e => e.id === ID), '本人の流れには出る');
  assert(snsAll(a, 'all', false, 'demo-yasai').some(e => e.who === T), 'その人の、ほかの日記は出たまま');
  // 運営が「問題なし」→ 戻る(通報した人の画面には戻らない)。同じ通報を送り直しても、もう数えない
  snsCall(a, 'sn_admin_rule', { p_who: T, p_id: ID, p_verdict: 'ok' });
  assert(sees('demo-yasai') && sees('demo-kin')); assert(!sees('demo-mame') && !sees('demo-saba') && !sees());
  rep('demo-mame'); rep('demo-saba'); assert(sees('demo-yasai'), '判断より前の通報は、数え直さない');
  // 判断の後に、別の7日以上の2人が通報すると、また隠れる
  rep('demo-kin'); assert(sees('demo-yasai'), '判断の後の通報が、まだ1人なのに隠れた'); rep('demo-hashi'); assert(!sees('demo-yasai'));
  // 通報した人が止められると、その人の通報は数えない
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-hashi', p_id: null, p_verdict: 'stop' }); assert(sees('demo-yasai'), '止められた人の通報を数えている');
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-hashi', p_id: null, p_verdict: 'restore' }); assert(!sees('demo-yasai'));
  // 運営が「隠す」にすると、通報が無くても出ない
  snsCall(a, 'sn_admin_rule', { p_who: T, p_id: ID, p_verdict: 'ok' }); assert(sees('demo-yasai'), '2回目の「問題なし」で戻らない');
  snsCall(a, 'sn_admin_rule', { p_who: T, p_id: ID, p_verdict: 'hide' }); assert(!sees('demo-yasai') && !sees('demo-yuru'));
  // 自分も、参加から7日たてば数える(今日の通報は数えず、8日後の通報は数える)
  rep('demo-mame', 'demo-3', 'demo-kome'); assert(sees('demo-yasai', 'demo-3'));
  rep(undefined, 'demo-18'); rep('demo-mame', 'demo-18'); assert(sees('demo-yasai', 'demo-18'), '参加した日の通報は数えない');
  a.run('{const t0=Date.now();Date.now=()=>t0+8*864e5}');
  assert(sees('demo-yasai', 'demo-3') && sees('demo-yasai', 'demo-18'), '日がたっても、参加した日の通報は数えない');
  rep(undefined, 'demo-3', 'demo-kome'); assert(!sees('demo-yasai', 'demo-3'), '7日たった人の通報を数えていない');
  assert.deepStrictEqual(snsAudit(a), []);
});

test('SNS 合格の線: ブーした日記は、自分の流れ(どの切りかえでも)に出ない。ほかの全員の流れは変わらない。持ち主にも伝わらない', () => {
  const a = snsIn({ type: { goal: 'lose', pace: '', tags: [] } }), people = snsWho(a), ID = 'demo-0', W = 'demo-mame';   // mame は、目的が同じ人
  snsCall(a, 'sn_follow', { p_who: W });
  const theirs = () => people.map(p => SNSSWITCH.map(([tab, same]) => snsIds(snsAll(a, tab, same, p)))), base = theirs(), owner = () => JSON.stringify(snsPageAll(a, null, W)), own0 = owner();
  for (const [tab, same] of SNSSWITCH) assert(snsIds(snsAll(a, tab, same)).includes(ID), '(くらべ方の確かめ)ブーの前は出ている');
  const n = snsAll(a).length;
  snsCall(a, 'sn_react', { p_who: W, p_id: ID, p_gb: -1 });
  for (const [tab, same] of SNSSWITCH) assert(!snsIds(snsAll(a, tab, same)).includes(ID), `ブーした日記が出ている: ${tab} ${same}`);
  assert.strictEqual(snsAll(a).length, n - 1, '消えるのは、その1件だけ');
  assert.deepStrictEqual(theirs(), base, 'ほかの人の流れが変わった'); assert.strictEqual(owner(), own0, '持ち主への返事が変わった(ブーが伝わる)');
  assert.deepStrictEqual(snsPageAll(a, W).find(e => e.id === ID).my, { gb: -1, em: null }, 'ページを開けば見えて、外せる');
  snsCall(a, 'sn_react', { p_who: W, p_id: ID, p_gb: 1 }); assert(snsIds(snsAll(a)).includes(ID), 'グーに変えると戻る');
  assert.deepStrictEqual(theirs(), base); assert.strictEqual(owner(), own0, 'グーも伝わらない');
});

test('SNS 合格の線: 流れに出す運動は1日3件まで。4件目からは「ページだけ」。食事と雑談は数えない。日ごとに数える', () => {
  const a = snsIn(), L = a.json('LIMITS'), me = a.run('SNSME.who'); snsClear(a);
  assert.strictEqual(L.snsExFlow, 3);
  const pub = (k, d = 0) => a.run(`(postOf(day(${d}),'${k}')||{}).pub`), post = (k, want, d = 0) => a.run(`putPost(day(${d}),'${k}','やった',false,null,'${want}')`);
  a.run("for(let i=1;i<=6;i++)exr(0,100,{id:'ex'+i,n:'うんどう'+i});exr(1,100,{id:'ey1',n:'きのう'})");
  for (const k of ['m0', 'm1', 'm2', 'm3']) post(k, 'flow');   // 食事は数えない
  a.run("chatSheet();$('#ctx').value='ひとこと';pubPick('flow');saveChat()"); assert.strictEqual(a.run('chatsOf(TODAY())[0].pub'), 'flow');
  for (const i of [1, 2, 3, 4, 5]) post('x:ex' + i, 'flow');
  assert.deepStrictEqual([1, 2, 3, 4, 5].map(i => pub('x:ex' + i)), ['flow', 'flow', 'flow', 'page', 'page']);
  assert.deepStrictEqual(['m0', 'm1', 'm2', 'm3'].map(k => pub(k)), ['flow', 'flow', 'flow', 'flow']);
  const others = () => snsAll(a, 'all', false, 'demo-mame').filter(e => e.who === me);
  assert.strictEqual(others().filter(e => e.slot === 'x').length, 3, 'ほかの人の流れに出る運動は3件'); assert.strictEqual(others().length, 8, '食事4件・雑談1件・運動3件');
  assert.strictEqual(snsPageAll(a, me, 'demo-mame').filter(e => e.slot === 'x').length, 5, 'ページには全部');
  post('x:ey1', 'flow', 1); assert.strictEqual(pub('x:ey1', 1), 'flow', '前の日は、別に数える');
  // 1件を外すと、次の1件は流れに出せる。直すだけでは、出し方は変わらない
  post('x:ex2', ''); post('x:ex6', 'flow'); assert.strictEqual(pub('x:ex6'), 'flow');
  a.run("putPost(day(0),'x:ex4','やった。直した',false,null)"); assert.strictEqual(pub('x:ex4'), 'page');
  post('x:ex2', 'flow'); assert.strictEqual(pub('x:ex2'), 'page', 'もう3件あるので、出し直しは「ページだけ」');
  // 運動の日記を消すと、流れからも消える
  a.run("dropDiary(day(0),'x:ex1');save()");
  assert.strictEqual(others().filter(e => e.slot === 'x' && e.day === a.run('day(0)')).length, 2);
});

test('SNS 合格の線: 新しい人の最初の3件は、運営が見るまで、だれの流れにも出ない(フォローしていても)。3件めの「問題なし」で出る', () => {
  const a = snsIn({ type: { goal: 'lose', pace: '', tags: [] } }), me = a.run('SNSME.who'), people = snsWho(a), L = a.json('LIMITS');
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  assert.strictEqual(L.snsFirst, 3);
  for (const p of people) snsCall(a, 'sn_follow', { p_who: me }, p);
  a.run("['m0','m1','m2','m3'].forEach((k,i)=>putPost(day(0),k,'ZZ新しい人'+i,false,null,'flow'))");
  const ids = ['m0', 'm1', 'm2', 'm3'].map(k => a.run(`postId(day(0),'${k}')`));
  const seenBy = () => people.filter(p => snsFlows(a, p).some(e => e.who === me)), ok = (id, v = 'ok') => snsCall(a, 'sn_admin_rule', { p_who: me, p_id: id, p_verdict: v });
  assert.deepStrictEqual(seenBy(), [], '運営が見る前に、流れに出た');
  assert.deepStrictEqual(snsAll(a).filter(e => e.mine).map(e => e.state), ['wait', 'wait', 'wait', 'wait'], '自分には出て、「待ち」');
  assert.strictEqual(snsPageAll(a, me, 'demo-mame').length, 4, 'ページを開けば見える');
  assert.strictEqual(snsCall(a, 'sn_me').cleared, false);
  assert.deepStrictEqual(snsCall(a, 'sn_admin_list').wait.filter(e => e.who === me).map(e => e.first), [true, true, true, true], '運営の一覧に並ぶ');
  ok(ids[0]); ok(ids[1]); ok(ids[1]); assert.deepStrictEqual(seenBy(), [], '2件(同じ日記の2回は1件)では、まだ出ない');
  ok(ids[2], 'hide'); assert.deepStrictEqual(seenBy(), [], '隠した日記は、数えない');
  ok(ids[2]); assert.deepStrictEqual(seenBy(), people, '3件めで、全員の流れに出る');
  assert.strictEqual(snsCall(a, 'sn_me').cleared, true);
  assert.strictEqual(snsAll(a, 'all', false, 'demo-mame').filter(e => e.who === me).length, 4, 'まだ見ていない4件めも、出る');
  assert(snsAll(a).filter(e => e.mine).every(e => e.state === 'out'));
  // 見本の「しん入り」も同じ線
  assert(!people.some(p => p !== 'demo-shin' && snsFlows(a, p).some(e => e.who === 'demo-shin')) && !snsFlows(a).some(e => e.who === 'demo-shin'));
  assert(snsPageAll(a, 'demo-shin').length >= 2 && snsAll(a, 'all', false, 'demo-shin').some(e => e.mine && e.state === 'wait'));
});

test('SNS 合格の線: 出す日記は80字をこえて出せない(切らずに断る。絵文字も1字)。出さない日記は400字のまま。長い文は、同期で届いても流れに出ない', async () => {
  const a = snsIn(), L = a.json('LIMITS'), me = a.run('SNSME.who'); snsClear(a);
  assert.deepStrictEqual([L.snsSay, L.textMax], [80, 400]);
  const now = key => a.json(`(n=>n?[Array.from(n.text).length,n.pub||'']:null)(postOf(TODAY(),'${key}'))`);
  const write = (key, text, want) => { a.run(`closeSheet();postSheet('${key}')`); a.$('#padd').value = ''; a.click('pubsel', { v: want }); a.$('#ptx').value = text; a.input({ id: 'ptx', value: text }); a.click('psave'); return now(key); };
  for (const want of ['flow', 'page']) {
    assert.strictEqual(write('m0', 'あ'.repeat(81), want), null, want + ': 81字が保存された');
    assert.strictEqual(a.$('#pnote').textContent, tx(a, 'sns.pub.tooLong', { n: 80, hide: tx(a, 'sns.pub.hide') }));
    assert.strictEqual(a.$('#ptx').value.length, 81, '書いた文は、切らずに残す');
  }
  assert.deepStrictEqual(write('m0', 'あ'.repeat(80), 'flow'), [80, 'flow']);
  assert.deepStrictEqual(write('m1', '🍣'.repeat(80), 'flow'), [80, 'flow'], '絵文字は1字と数える');
  assert.strictEqual(write('m2', '🍣'.repeat(81), 'flow'), null);
  // 出さない日記:400字まで。401字は、今までどおり断る
  assert.deepStrictEqual(write('m2', 'い'.repeat(400), ''), [400, '']);
  assert.deepStrictEqual(write('m3', 'う'.repeat(401), ''), null); assert.strictEqual(a.$('#pnote').textContent, tx(a, 'diary.tooLong', { n: 400 }));
  // 出している日記を長く直す時:出したままでは保存できない。「自分だけ」にすれば保存できる
  assert.deepStrictEqual(write('m0', 'あ'.repeat(120), 'flow'), [80, 'flow'], '長く直した物が、出たまま保存された');
  assert.deepStrictEqual(write('m0', 'あ'.repeat(120), ''), [120, '']);
  // 継ぎ足し:1回ごとに80字。足した分が長い時も断る
  a.run("closeSheet();postSheet('m1')"); a.$('#ptx').value = a.run("postOf(TODAY(),'m1').text"); a.click('padd'); a.$('#padd').value = 'え'.repeat(81); a.click('psave');
  assert.strictEqual(a.run("postOf(TODAY(),'m1').text.split('\\n').length"), 1, '81字の継ぎ足しが保存された');
  a.$('#padd').value = 'え'.repeat(80); a.click('psave'); assert.deepStrictEqual(a.json("[postOf(TODAY(),'m1').text.split('\\n').length,postOf(TODAY(),'m1').pub]"), [2, 'flow']);
  // 長い文に印が付いた形で届いても(古い版・ほかの端末)、だれにも出ない
  a.run(`putLocal('post-'+day(1)+'-m1',{day:day(1),kind:'note',data:{text:'${'か'.repeat(200)}',post:'m1',at:'12:00',pub:'flow'}});putLocal('post-'+day(1)+'-m2',{day:day(1),kind:'note',data:{text:'ZZ届いた短い文',post:'m2',at:'19:00',pub:'flow'}});save()`);
  const seen = JSON.stringify([snsFlows(a, 'demo-mame'), snsPageAll(a, me, 'demo-mame'), snsFlows(a), snsPageAll(a, null)]);
  assert(!seen.includes('かかかか'), '長い文が出ている'); assert(seen.includes('ZZ届いた短い文'), '(くらべ方の確かめ)短い文は出る');
  for (const e of snsFlows(a, 'demo-mame').concat(snsFlows(a))) assert(e.text.split('\n').every(l => Array.from(l).length <= 80), '流れに、80字をこえる行がある');
});

test('SNS 合格の線: 人が0人・1人・200人(仮のデータ)でも、流れる画面と人のページが動く。重ならず、新しい順で、最後まで読める', async () => {
  const demo = (a, people, posts) => a.run(`{const G=['lose','muscle','keep','health'];SNSDEMO.people.length=0;SNSDEMO.posts.length=0;SNSDEMO.reports.length=0;
    for(let i=0;i<${people};i++)SNSDEMO.people.push(['p'+i,G[i%4],'easy',i%3?[]:['veg'],30,3,40+i%50]);
    for(let i=0;i<${posts};i++)SNSDEMO.posts.push(['p'+(i%${people || 1}),i%9,i%5===4?'x':i%11===10?'chat':'m'+(i%4),String(i%24).padStart(2,'0')+':'+String(i*7%60).padStart(2,'0'),i%5===4?['jog']:i%11===10?[]:[FID[i%FID.length]],i%7?'flow':'page',i%3?'':'🍙',1+(i%${people || 1})%3])}`);   // 終わりの2つ(人の「記録◯日目」と、その日の印)は、同じ人なら同じ値
  const readAll = async a => { let n = 0; while (a.run('!!snsV.next')) { a.click('snsmore'); await tick(); assert(++n < 80, '続きが終わらない'); } return a.json('snsV.items'); };
  const check = (a, L, want, where) => {
    assert.strictEqual(L.length, want, where + ': 件数'); assert.strictEqual(new Set(L.map(e => e.who + '|' + e.id)).size, L.length, where + ': 同じ日記が2回');
    assert.deepStrictEqual(L.map(e => e.out_at), L.map(e => e.out_at).sort().reverse(), where + ': 新しい順');
    const v = snsView(a); clean(v, where); assert.strictEqual((v.match(/<article /g) || []).length, want, where + ': カードの数'); assert(!v.includes('data-act="snsmore"'), where + ': 続きのボタンが残っている');
  };
  // 0人:自分もまだ出していない → 0件の言葉。自分だけが出している → 自分の1件
  const z = await snsOpen({}); demo(z, 0, 0); z.click('snsnew'); await tick();
  assert(z.run('snsV.same') === false && snsView(z).includes(tx(z, 'sns.empty.all'))); check(z, z.json('snsV.items'), 0, '0人');
  z.click('snstab', { v: 'follow' }); await tick(); assert(snsView(z).includes(tx(z, 'sns.empty.follow', { all: tx(z, 'sns.tab') })));
  z.run("putPost(TODAY(),'m1','ひとりめ',false,null,'flow')"); z.click('snstab', { v: 'all' }); await tick(); check(z, z.json('snsV.items'), 1, '0人+自分');
  z.click('snspage', {}); await tick(); assert.strictEqual(z.run('snsV.page.items.length'), 1); clean(snsView(z), '0人の自分のページ');
  z.click('snscfg'); await tick(); clean(z.sheet(), '0人の設定'); assert(!z.sheet().includes('data-act="snsoff"')); z.run('closeSheet()');
  // 1人
  const o = await snsOpen({}); demo(o, 1, 3); o.click('snsnew'); await tick();
  check(o, await readAll(o), 2, '1人');   // 3件のうち1件は「ページだけ」
  o.click('snspage', { who: 'demo-p0' }); await tick(); assert.strictEqual(o.run('snsV.page.items.length'), 3); clean(snsView(o), '1人のページ');
  o.click('snsfollow'); await tick(); o.click('snsback'); o.click('snstab', { v: 'follow' }); await tick(); check(o, o.json('snsV.items'), 2, '1人をフォロー');
  // 200人・600件
  const a = await snsOpen({ type: { goal: 'lose', pace: '', tags: [] } }); demo(a, 200, 600);
  const t0 = Date.now(); assert.strictEqual(a.run('snsV.same'), true); a.click('snssame'); await tick();
  assert.strictEqual(a.run('snsV.items.length'), 20, '1回に20件ずつ');
  const all = await readAll(a), flow = 600 - Math.ceil(600 / 7);
  check(a, all, flow, '200人'); assert.strictEqual(new Set(all.map(e => e.who)).size, 200);
  assert(all.every(e => e.pub === 'flow'));
  a.click('snssame'); await tick(); const same = await readAll(a);
  assert(same.length > 100 && same.length < flow && same.every(e => e.type.goal === 'lose'), '同じタイプだけ: ' + same.length);
  a.click('snspage', { who: 'demo-p7' }); await tick(); assert.strictEqual(a.run('snsV.page.items.length'), 3); clean(snsView(a), '200人のページ');
  for (let i = 0; i < 200; i++) snsCall(a, 'sn_follow', { p_who: 'demo-p' + i });
  a.click('snsback'); a.click('snstab', { v: 'follow' }); await tick(); check(a, await readAll(a), flow, '200人をフォロー');
  a.click('snspage', {}); await tick(); a.click('snscfg'); await tick(); clean(a.sheet(), '200人の設定');
  assert.strictEqual((a.sheet().match(/data-act="snsoff" data-k="follow"/g) || []).length, 200);
  assert(JSON.parse(a.store['karada.sns']).last.items.length <= 20, '端末に置く写しは、最初の1回ぶんだけ');
  assert(a.store['karada.sns'].length + a.store['karada.sns.mock'].length < 200000, '端末に置く量');
  assert.deepStrictEqual(snsAudit(a), []);
  const sec = (Date.now() - t0) / 1000; assert(sec < 120, `200人で遅すぎる: ${sec}秒`);
});

/* SNS の画面を、ひととおり開いて集める([名前, HTML] の並び)。幅と押す所の点検、言葉の点検で使う */
async function snsScreens(lang) {
  const out = [], a = load({ guide: 1, snsTry: true, type: { goal: 'lose', pace: 'easy', tags: ['veg'] } }, undefined, undefined, lang);
  const shot = (k, h) => out.push([k, h === undefined ? snsView(a) : h]);
  a.run("tab='settings'"); a.view(); { const g = load({ guide: 1 }, undefined, undefined, lang); g.run("tab='sns'"); shot('IDの無い人の案内', g.view()); }
  a.run("tab='sns'"); a.view(); await tick(); shot('参加:説明');
  a.click('snsstep', { v: '1' }); shot('参加:名前'); a.click('snsstep', { v: '2' }); shot('参加:名前が空');
  a.input({ id: 'snsname', value: 'Tester' }); a.click('snsstep', { v: '2' }); shot('参加:タイプ'); a.click('snsstep', { v: '3' }); shot('参加:決まり');
  a.click('snsjoin'); await tick(); shot('参加:印が無い'); a.click('snsagree'); a.click('snsjoin'); await tick(); assert(a.run('snsMember()'));
  shot('流れ:同じタイプ');
  a.run("food(0,vec({kcal:300}),{m:1,n:'Curry'});putPost(TODAY(),'m1','Lunch',false,null,'flow');putPost(TODAY(),'m2','Dinner',false,null,'page')");
  a.click('snssame'); await tick(); shot('流れ:みんな');
  const L = a.json('snsV.items').filter(e => !e.mine), who = [...new Set(L.map(e => e.who))], of = w => L.find(e => e.who === w), at = e => ({ who: e.who, id: e.id });
  assert(who.length >= 5);
  a.click('snsfeel', { ...at(of(who[0])), v: 'joy' }); await tick(); a.click('snsgb', { ...at(of(who[1])), v: '-1' }); await tick();
  a.click('snsmenu', at(of(who[2]))); shot('「…」のメニュー', a.sheet()); a.click('snsreport'); await tick(); a.click('snswhy', { k: 'ad' }); shot('「…」のメニュー:通報', a.sheet()); a.click('snsreport'); await tick();
  a.click('snsmenu', at(of(who[3]))); a.click('snsmute'); await tick();
  a.click('snsmenu', at(of(who[4]))); a.click('snsblock'); await tick(); shot('流れ:届けた・外した');
  a.click('snszoom', at(L.find(e => e.photo && e.who === who[0]) || L.find(e => e.photo))); shot('写真', a.sheet()); a.run('closeSheet()');
  a.click('snshint'); a.click('snstab', { v: 'follow' }); await tick(); shot('流れ:フォロー中が0人');
  a.click('snspage', { who: who[0] }); await tick(); shot('人のページ'); a.click('snsfollow'); await tick(); shot('人のページ:フォロー中');
  a.click('snsmenu', { who: who[0] }); shot('人のメニュー', a.sheet()); a.run('closeSheet()');
  a.click('snspage', { who: who[3] }); await tick(); shot('人のページ:流れに出していない人'); a.click('snspage', { who: who[4] }); await tick(); shot('人のページ:開けない');
  a.click('snsback'); a.click('snspage', {}); await tick(); shot('自分のページ'); a.click('snsset'); await tick(); shot('設定の窓', a.sheet()); a.click('snscfg'); await tick(); shot('歯車の窓', a.sheet());
  a.input({ id: 'snsnm', value: '' }); a.click('snsprosave'); await tick(); a.run('closeSheet()');
  a.run("snsBack.send=()=>Promise.reject(new Error('Failed to fetch'))"); a.click('snsback'); a.click('snsnew'); await tick(); shot('圏外');
  a.run("tab='today';cur=TODAY();render();postSheet('m1')"); shot('日記の入力', a.sheet()); a.click('pubsel', { v: 'flow' }); shot('日記の入力:出し方', a.$('#pubbox').innerHTML);
  a.run('closeSheet();chatSheet()'); shot('雑談の入力', a.sheet()); a.run('closeSheet()');
  shot('今日の画面の「公開中」', (a.view().match(/<span class="pubtag[^>]*>[^<]*<\/span>/g) || []).join(''));
  for (const [k, h] of out) assert(h && h.length > 30, '画面を集められていない: ' + k);
  return { a, out };
}

test('SNS 合格の線: 375px で横にはみ出さない決まりと、押す所 40px 以上(SNS の画面に出る、押す所の全部)', async () => {
  // 実際の幅は内蔵ブラウザで測る(テストのやり方.md)。ここでは、決まりが CSS にあり、消されていない事を見る
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1], { out } = await snsScreens();
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].flatMap(m => m[1].split(',').map(s => [s.trim(), m[2]]));
  const px = (d, k) => { const m = d.match(new RegExp(`(?:^|;)\\s*${k}:\\s*(\\d+(?:\\.\\d+)?)px`)); return m ? +m[1] : null; };
  const html = out.map(x => x[1]).join('\n'), used = new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap(m => m[1].split(/\s+/)));
  /* その部品に当たる決まりのうち、高さ(min-height・height。無ければ 上下の余白+字の高さ)がいちばん大きい物 */
  const tall = (tag, classes) => Math.max(0, ...rules.map(([sel, d]) => {
    const parts = sel.split(/[\s>+~]+/), last = parts.pop(), lc = [...last.matchAll(/\.([\w-]+)/g)].map(m => m[1]), lt = (last.match(/^[a-z]+/) || [''])[0];
    if (/:|\[/.test(last)) return 0;
    if (!(lc.length ? lc.every(c => classes.includes(c)) && (!lt || lt === tag) : lt === tag)) return 0;
    if (!parts.every(p => !/^body\b/.test(p) && [...p.matchAll(/\.([\w-]+)/g)].every(m => used.has(m[1])))) return 0;
    const h = Math.max(px(d, 'min-height') || 0, px(d, 'height') || 0), pad = (d.match(/(?:^|;)\s*padding:\s*(\d+)px/) || [])[1], fs = px(d, 'font-size');
    return Math.max(h, pad != null && fs ? 2 * pad + fs * 1.5 + (/border:\s*1px/.test(d) ? 2 : 0) : 0);
  }));
  const small = []; let n = 0;
  for (const [where, h] of out) for (const m of h.matchAll(/<(button|summary|input|textarea)\b([^>]*)>/g)) {
    const act = (m[2].match(/data-act="([^"]*)"/) || [])[1] || '', id = (m[2].match(/\bid="([^"]*)"/) || [])[1] || '';
    if (/(^|\s)hidden(\s|$)/.test(m[2]) || !(/^(sns|pubsel|mytype|close$)/.test(act) || /^sns/.test(id) || (m[1] === 'summary' && where.includes('メニュー')))) continue;   // SNS が足した押す所だけ
    const cls = ((m[2].match(/class="([^"]*)"/) || [])[1] || '').split(/\s+/).filter(Boolean), t0 = tall(m[1], cls); n++;
    if (t0 < 40) small.push(`${where}: <${m[1]} class="${cls.join(' ')}" data-act="${act}"> ${t0}px`);
  }
  assert.deepStrictEqual([...new Set(small)], [], '40px に足りない(かもしれない)押す所');
  assert(n > 150, '(くらべ方の確かめ)押す所を集められている: ' + n);
  // 横にはみ出さない決まり:長い名前・長い食べ物の名前・切れ目の無い文・細い画面
  const rule = (sel, re, why) => assert(rules.some(([s, d]) => s === sel && re.test(d)), `${why}: ${sel}`);
  rule('.snsc .snswho', /position:relative/, '顔の基準は、いつも名前のボタン。押した時だけ基準が変わると、顔が逃げてページが開かない(本物の指の動きは tests/press.js)'); rule('.snsc .snswho:active', /transform:none/, '押しても動かさない');
  rule('.snswho', /min-width:0/, '名前の押す所は、ちぢむ'); rule('.snswho b', /overflow:hidden[^}]*text-overflow:ellipsis[^}]*white-space:nowrap/, '長い名前は、…で切る');
  rule('.snstx', /min-width:0/, 'ひとことの箱は、ちぢむ'); rule('.snsnames', /overflow:hidden[^}]*overflow-wrap:anywhere/, '食べた物の名前は、2行まで');
  rule('.snstabs', /flex-wrap:wrap/, '切りかえは、細い画面で折り返す'); rule('.snsr', /flex-wrap:wrap/, '反応の列は、折り返す');
  rule('.snsph', /width:100%[^}]*min-height:44px[^}]*aspect-ratio:4\/3[^}]*max-height:260px/, '写真は文の下に、そこそこ大きめ(阿部さん 2026-12-30)'); rule('.snsp h2', /overflow-wrap:anywhere/, 'ページの名前');
  rule('.snsprow span', /min-width:0[^}]*overflow-wrap:anywhere/, '設定の一覧の名前'); rule('.snsc.snsx .note', /min-width:0/, '外した行');
  rule('.pubsel .chip', /flex:1/, '出し方の3つは、等分'); rule('.pubtag', /white-space:nowrap/, '「公開中」');
  rule('.snsbar h1', /min-width:0/, '人のページの題');
  assert(rules.some(([s, d]) => /(^|\s)\.dtx$/.test(s) && /overflow-wrap:anywhere|word-break:break-(word|all)/.test(d)), 'ひとことの文は、切れ目が無くても折り返す');
  // 反応の列は1段:左に気持ちの絵(40px ずつ、すきま4px)、右にグー・ブー(GBSHAPE の幅とすきま)。375px の流れの幅(わく無し)に、間を8px空けて入る
  const A0 = load(), feels = A0.json('SNSFEELS').length, gbs = A0.json('GBSHAPE'), inner = 375 - 2 * 14;
  assert(/\nmain\{[^}]*padding:10px 14px/.test(css) && /\n\.snsc\{[^}]*padding:10px 0 6px/.test(css), '余白を変えたら、下の式も直す');
  const gbw = Math.max(40, gbs.size); // 絵が 40px より小さくても、押す所は .gbb の 40px
  rule('.gbb', /min-width:44px;min-height:44px/, 'グー・ブーの押す所は 40px 以上');
  assert(40 * feels + 4 * (feels - 1) + 8 + gbw * 2 + gbs.gap <= inner, `反応の列が1段に入らない: ${40 * feels + 4 * (feels - 1) + 8 + gbw * 2 + gbs.gap}px / ${inner}px`);
  assert(/class="snsface"[^\n]*\$\{esc\(\[\.\.\.String\(p\.name/.test(APPSRC) && /\n\.snsface\{[^}]*width:40px;height:40px/.test(css), '丸い顔は、名前の1字(逃がして出す)');
  assert(/\.snsfaces button\{width:48px;height:48px/.test(css), '顔を選ぶ所は、40px 以上');
  // 下のメニュー:5つにしても、1つが 40px より広い(375px を等分)
  assert(/\nnav button\{[^}]*flex:1/.test(css) || /\nnav\{[^}]*display:flex/.test(css), '下のメニューは等分');
});

test('追加の窓の下の段: 「−」「＋」は 44px 以上で、すぐ下のボタンと間がある(G22)。大きさは :root の1か所', () => {
  const px = k => { const m = new RegExp('--' + k + ':(\\d+)px').exec(HTML); assert(m, k); return +m[1]; };
  assert(px('fstep') >= 44, '押す所は 44px 以上'); assert(px('fstep-gap') + 10 >= 20, '下のボタンまで 20px 以上(帯の線 1px と、帯の上の余白 8px を足す)');
  assert(HTML.includes('.fadd li .step button{min-height:var(--fstep)}') && HTML.includes('.fadd li .step .sm,.fadd li .step .sp{width:var(--fstep)'), '大きさは変数から');
  assert(HTML.includes('.fadd{padding:6px 16px var(--fstep-gap)}')); assert(/\.fbar\{[^}]*padding:8px 16px/.test(HTML), '帯の上の余白が変わったら、--fstep-gap も見直す');
  // 320px でも、名前の分が残る:左右の余白 32、間 8、枠 2、「−」「＋」、量(最大 104)
  assert(320 - 32 - 8 - 2 - px('fstep') * 2 - 104 >= 60, '320px で、名前に 60px 以上');
  const a = load({ guide: 1 }); a.run('foodSheet(2)'); a.click('qadd', { id: a.run("rowKey(allFoods().find(f=>f[0]==='ビール'))") });
  const h = a.$('#fadd').innerHTML; assert(h.includes('data-act="stepsub"') && h.includes('data-act="stepadd"') && h.includes('class="step"'), '下の段に「−」「＋」が出る');
});

test('下のメニュー: 丸く浮いた帯。大きさは :root の --nav-* の1か所で、「＋」・元に戻す・画面の下の余白は、そこから計算する', () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1], bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const v = k => { const m = bare.match(new RegExp('--' + k + ':([^;]+);')); assert(m, '--' + k + ' が無い'); return m[1].trim(); };
  const h = parseFloat(v('nav-h')), gap = parseFloat(v('nav-gap'));
  assert(h >= 40 && gap >= 6, `帯の高さ ${h}px、すき間 ${gap}px`);
  assert(/env\(safe-area-inset-bottom\)/.test(v('nav-low')) && v('nav-b') === 'max(var(--nav-gap),var(--nav-low))', 'iPhone の下の余白を見る。余白が無い端末でも、すき間は残る');
  assert.strictEqual(v('nav-top'), 'calc(var(--nav-h) + var(--nav-b))');
  const nav = bare.match(/\nnav\{([^}]*)\}/)[1], btn = bare.match(/\nnav button\{([^}]*)\}/)[1];
  assert(/position:fixed/.test(nav) && /bottom:var\(--nav-b\)/.test(nav) && /height:var\(--nav-h\)/.test(nav), '帯の場所と高さは --nav-* から');
  assert(/border-radius:calc\(var\(--nav-h\)\/2\)/.test(nav) && /box-shadow:/.test(nav) && !/border-top:/.test(nav), '角は丸く、少し浮く(下にはり付けない)');
  assert(/left:max\(var\(--nav-gap\),env\(safe-area-inset-left\)\)/.test(nav) && /right:max\(var\(--nav-gap\),env\(safe-area-inset-right\)\)/.test(nav), '左右も浮かせる');
  // 透ける所。ぼかしが効かない端末では、読める濃さ(0.9 以上)の地。効く端末だけ、うすくする
  const a0 = +(nav.match(/background:rgba\(\d+,\d+,\d+,([\d.]+)\)/) || [])[1];
  assert(a0 >= .9 && !/backdrop-filter/.test(nav), `ぼかしが無い時の地の濃さ: ${a0}`);
  const sup = bare.match(/@supports \(\(-webkit-backdrop-filter:blur\(1px\)\) or \(backdrop-filter:blur\(1px\)\)\)\{nav\{([^}]*)\}\}/);
  assert(sup, 'ぼかしは @supports の中');
  const a1 = +(sup[1].match(/background:rgba\(\d+,\d+,\d+,([\d.]+)\)/) || [])[1];
  assert(a1 >= .5 && a1 <= .8 && /-webkit-backdrop-filter:blur\(/.test(sup[1]) && /[^-]backdrop-filter:blur\(/.test(sup[1]), `透ける時の地の濃さ: ${a1}`);
  // 押す所:5つ(みんなを入れた時)でも、320px で 40px 以上。高さは帯いっぱい
  const pad = parseFloat((nav.match(/padding:0 (\d+)px/) || [])[1]), w5 = (320 - 2 * gap - 2 * pad - 2) / 5;
  assert(w5 >= 40 && /flex:1/.test(btn) && /min-width:40px/.test(btn) && /height:100%/.test(btn), `320px で5つ: 1つ ${w5}px`);
  assert(h - 2 >= 40, '押す所の高さ');
  // 帯の高さに合わせる物は、数字を写さずに --nav-top から
  const decl = sel => { const m = bare.match(new RegExp('(?:^|[\\n} ])' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}')); assert(m, sel); return m[1]; };
  assert(/padding:env\(safe-area-inset-top\) 0 calc\(var\(--nav-top\) \+ \d+px\)/.test(decl('body')), '画面の下の余白(一番下の中身が、帯にかくれない)');
  assert(/bottom:calc\(var\(--nav-top\) \+ \d+px\)/.test(decl('.fab')), '右下の「＋」');
  assert(/bottom:calc\(var\(--nav-top\) \+ \d+px\)/.test(decl('.undo')), '「元に戻す」の帯');
  assert(/calc\(var\(--nav-top\) \+ \d+px\);overflow:auto/.test(decl('.fabm')), '「＋」のメニュー');
  assert(!/\d+px \+ env\(safe-area-inset-bottom\)\)[^}]*\}/.test([decl('body'), decl('.fab'), decl('.undo'), decl('.fabm')].join('}') + '}'), '帯の高さの数字を、ほかの所に写さない');
  // 重なりの順:帯 <「＋」< 後ろの暗い幕 < 窓 <「＋」のメニュー < 確かめの窓
  const z = sel => +decl(sel).match(/z-index:(\d+)/)[1];
  const order = [+nav.match(/z-index:(\d+)/)[1], z('.fab'), z('.scrim'), +bare.match(/\n\.sheet\{[^}]*z-index:(\d+)/)[1], z('.fabm'), z('.dlg')];
  assert.deepStrictEqual(order, [...order].sort((a, b) => a - b), '重なりの順: ' + order);
  assert.strictEqual(new Set(order.slice(0, 5)).size, 5, '同じ順の物が無い');
  // 動きは足していない(動きを減らす設定の人にも、同じ形)。「はじめに」の間は出さない
  assert(!/transition|animation/.test(nav) && /body\.welcome nav\{display:none\}/.test(bare));
});

test('SNS 合格の線: 日本語と英語の言葉が全部ある。英語で開くと、SNS の画面に日本語が残らない', async () => {
  const a = load({ guide: 1 }), W = a.json("Object.fromEntries(Object.entries(WORDS).filter(([k])=>k.startsWith('sns.')))"), JA = /[\u3041-\u30ff\u4e00-\u9fff]/;
  const keys = Object.keys(W); assert(keys.length > 100, 'SNS の言葉の数: ' + keys.length);
  const holes = s => (s.match(/\{[a-zA-Z]+\}/g) || []).sort().join();
  for (const k of keys) {
    const [ja, en] = W[k];
    assert(ja && ja.trim() && en && en.trim(), '空の言葉: ' + k); assert(!JA.test(en), '英語の列に日本語: ' + k);
    assert.strictEqual(holes(ja), holes(en), '差しこむ所が、日本語と英語でちがう: ' + k);
  }
  // 画面に出る一覧(気持ちの絵・通報の理由・出し方・見本の人と日記)は、どれも言葉の表から
  for (const lang of ['ja', 'en']) {
    const b = load({ guide: 1 }, undefined, undefined, lang === 'en' ? 'en' : undefined), i = lang === 'en' ? 1 : 0;
    b.json('SNSFEELS').forEach(f => assert.strictEqual(f[2], W['sns.feel.' + f[0]][i])); b.json('SNSWHYS').forEach(w => assert.strictEqual(w[1], W['sns.why.' + w[0]][i]));
    assert.deepStrictEqual(b.json('SNSPUBS').map(p => p[0]), ['flow', 'page', '']); // 値の一覧。画面の言葉は sns.pub.flow / none
    b.json('SNSDEMO.people').forEach(p => assert(W['sns.demo.name.' + p[0]] && W['sns.demo.bio.' + p[0]], '見本の人の名前か自己紹介が無い: ' + p[0])); b.json('SNSDEMO.posts').forEach((p, n) => assert(W['sns.demo.say.' + n], '見本のひとことが無い: ' + n));
  }
  assert.strictEqual(keys.filter(k => k.startsWith('sns.demo.say.')).length, a.json('SNSDEMO.posts').length, '使っていない見本のひとことが残っている');
  assert.strictEqual(keys.filter(k => k.startsWith('sns.demo.name.')).length, a.json('SNSDEMO.people').length, '使っていない見本の名前が残っている');
  assert.strictEqual(keys.filter(k => k.startsWith('sns.demo.bio.')).length, a.json('SNSDEMO.people').length, '使っていない見本の自己紹介が残っている');
  // 日本語:どの画面にも、鍵のままの言葉・差しこみ忘れ・変な値が無い
  const KEYLEAK = /.{0,20}(\bsns\.[a-z]+\.[a-zA-Z.]+|\{[a-zA-Z]+\}).{0,20}/;
  const ja = await snsScreens();
  for (const [where, h] of ja.out) { clean(h, where); const m = (textOf(h) + attrsOf(h)).match(KEYLEAK); assert(!m, `${where}: 鍵のまま・差しこみ忘れ「${m && m[0].trim()}」`); }
  assert.deepStrictEqual(ja.a.alerts.filter(m => /undefined|NaN|\bsns\./.test(m)), []);
  // 英語:食べた物の名前(食品の表の言葉)のほかに、日本語が残らない
  const en = await snsScreens('en');
  assert.strictEqual(en.out.length, ja.out.length);
  for (const [where, h] of en.out) {
    clean(h, where + '(英語)');
    const body = h.replace(/<p class="snsnames">[\s\S]*?<\/p>/g, ''), s = textOf(body) + attrsOf(body), m = s.match(/.{0,30}[\u3041-\u30ff\u4e00-\u9fff].{0,20}/), k = s.match(KEYLEAK);
    assert(!m, `${where}(英語): 日本語が残っている「${m && m[0].trim()}」`); assert(!k, `${where}(英語): 鍵のまま・差しこみ忘れ「${k && k[0].trim()}」`);
  }
  assert.deepStrictEqual(en.a.alerts.filter(m => JA.test(m)), [], 'お知らせの文に日本語');
});

/* --- 点検で見つかった不具合の直し(2026-12-28 夜)。1件ずつ、その不具合を見つけるテスト --- */
test('SNS 直し: 参加した時に、日記に残っていた古い出し方の印を外す(参加しただけでは、1件も出ない)。参加ずみの人がもう一度呼んでも外さない', async () => {
  const a = load({ guide: 1, snsTry: true });
  a.run("note(0,{id:postId(day(0),'m0'),text:'むかしの',post:'m0',at:'08:00',pub:'flow'});note(1,{id:postId(day(1),'m1'),text:'ページ',post:'m1',at:'12:00',pub:'page'});save()");
  a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'テストの人',p_agree:true}))");
  assert.strictEqual(a.run('snsMember()'), true);
  assert.strictEqual(a.run("Object.values(S.days).flatMap(D=>D.notes||[]).filter(n=>'pub' in n).length"), 0, '前の書き出し・同期で入ってきた印は、参加の時に外す');
  assert.strictEqual(a.run("Object.values(S.days).flatMap(D=>D.notes||[]).length"), 2, '日記そのものは残る');
  const me = a.run('SNSME.who');
  assert(snsPageAll(a, null).every(e => e.pub === null && e.state === 'private'), '自分のページには、非公開として出るだけ');
  assert.deepStrictEqual(snsPageAll(a, me, 'demo-mame'), []); assert(!snsFlows(a, 'demo-mame').some(e => e.who === me));
  assert(!a.store['karada.v1'].includes('"pub"'));
  // 参加ずみの人が、もう一度 sn_join の返事を受けても(2回押し)、選んだ印は外さない
  a.run("putPost(TODAY(),'m2','よる',false,null,'flow')"); a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'べつ',p_agree:true}))");
  assert.strictEqual(a.run("postOf(TODAY(),'m2').pub"), 'flow');
  // 2台めの端末:参加を知らないまま「参加する」を押しても、1台めで選んだ印は外さない(先に sn_me で確かめて、sn_join を呼ばない)
  a.run("SNSME={member:false,closed:false};tab='sns';snsV.name='べつ';snsV.agree=true;snsJoin()"); await tick(); await tick();
  assert.strictEqual(a.run('snsMember()'), true); assert.strictEqual(a.run('SNSME.name'), 'テストの人');
  assert.strictEqual(a.run("postOf(TODAY(),'m2').pub"), 'flow', '2台めで参加の流れを通っても、出している日記はそのまま');
  // やめて、入り直した時も同じ(やめた後に、印の付いた日記が入ってきていても)
  a.run("snsTook('sn_leave',snsMock.call('sn_leave'))"); a.run("postOf(TODAY(),'m2').pub='flow';save()");
  a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'テストの人',p_agree:true}))");
  assert.strictEqual(a.run("postOf(TODAY(),'m2').pub"), undefined); assert.deepStrictEqual(snsPageAll(a, a.run('SNSME.who'), 'demo-mame'), []);
});

test('SNS 直し: スイッチを切った端末・参加を知らない端末で、出している日記を直すと、出し方の印が外れる(直した文が、そのまま出ない)', () => {
  const a = snsIn({});
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow');putPost(TODAY(),'m1','ひる',false,null,'flow')");
  a.run('snsSwitch(false)'); a.run("postSheet('m0')");
  assert(!a.sheet().includes('pubsel'), 'スイッチを切った端末には、出し方の欄が出ない');
  a.$('#ptx').value = 'ひみつ'; a.click('psave');
  assert.deepStrictEqual(a.json("[postOf(TODAY(),'m0').text,postOf(TODAY(),'m0').pub]"), ['ひみつ', null], '直した日記は「自分だけ」に戻る');
  assert.strictEqual(a.run("postOf(TODAY(),'m1').pub"), 'flow', '直していない日記の印には、さわらない');
  assert(!JSON.stringify(a.json('localEntries()')).includes('ひみつ","pub') && !/"text":"ひみつ"[^}]*"pub"/.test(a.store['karada.v1']));
  a.run('snsSwitch(true)'); a.run("snsTook('sn_me',snsMock.call('sn_me'))");
  const other = snsPageAll(a, a.run('SNSME.who'), 'demo-mame');
  assert(!other.some(e => e.text === 'ひみつ') && other.some(e => e.text === 'ひる') && snsPageAll(a, null).find(e => e.text === 'ひみつ').state === 'private');
  // 2台目(スイッチを入れていない)に、印の付いた日記が同期で来ている時。雑談も同じ
  const b = load({ guide: 1 });
  b.run("note(0,{id:postId(day(0),'m0'),text:'あさ',post:'m0',at:'08:00',pub:'flow'});note(0,{id:'chat-'+day(0)+'-0',text:'ざつだん',chat:true,at:'09:00',pub:'flow'});save()");
  b.run("postSheet('m0')"); b.$('#ptx').value = 'なおした'; b.click('psave');
  b.run("chatSheet('chat-'+day(0)+'-0')"); b.$('#ctx').value = 'なおした雑談'; b.click('csave');
  assert.deepStrictEqual(b.json("[postOf(TODAY(),'m0').pub,chatsOf(TODAY())[0].pub,chatsOf(TODAY())[0].text]"), [null, null, 'なおした雑談']);
});

test('SNS 直し: ブロック・ミュート・通報・ブーで外した日記は、圏外用の写し(端末の last)からも外れる。圏外で開き直しても出ない', async () => {
  for (const kind of ['block', 'mute', 'report', 'boo']) {
    const a = await snsOpen({}); const e = a.json('snsV.items[0]'), at = { who: e.who, id: e.id };
    if (kind === 'boo') a.click('snsgb', { ...at, v: '-1' });
    else { a.click('snsmenu', at); await tick(); if (kind === 'report') { a.click('snswhy', { k: 'ad' }); a.click('snsreport'); } else a.click('sns' + kind); }
    await tick();
    const last = JSON.parse(a.store['karada.sns']).last.items, hit = x => kind === 'block' || kind === 'mute' ? x.who === e.who : x.who === e.who && x.id === e.id;
    assert(last.length > 0 && !last.some(hit), kind + ': 端末の写しから外れる');
    const b = load(undefined, { ...a.store }); b.run("snsBack.send=()=>Promise.reject(new Error('Failed to fetch'));tab='sns'"); b.view(); await tick();
    assert(b.run('snsV.items.length') > 0 && !b.json('snsV.items').some(hit), kind + ': 圏外で開き直しても出ない');
  }
});

test('まとめて入れる: 量を言葉に戻しても、読み直すと同じ量になる', () => {
  const a = load();
  for (const x of ['卵2個', 'バナナ3本', 'ご飯150g', '牛乳200ml', '豆腐半分', '牛丼大盛', '牛丼少なめ', '食パン1.5枚', 'ビール350mlを2本', 'りんご1個の半分']) {
    const [f, g] = a.json(`(()=>{const l=parseBulk(${JSON.stringify(x)},1),m=parseBulk(bulkText(l),1),v=q=>q.map(o=>[o.f&&o.f[0],o.g]);return [v(l),v(m)]})()`);
    assert.deepStrictEqual(g, f, x);
  }
});
test('まとめて入れる: 1行を×にしても量が消えない。書き足した分は、読み直してから入れる', () => {
  const a = load({ guide: 1 }), T = () => a.run('fs.bulk.text'), foods = () => a.json("getDay(cur).foods.map(e=>[e.n,e.g])");
  const read = x => { a.run(`foodSheet(1);bulkAct('bulk',{});$('#bulk').value=${JSON.stringify(x)};bulkAct('bulkread',{});fs.bulk.lines.forEach(l=>l.unsure=false)`); };
  read('卵2個、バナナ3本、納豆'); a.run("bulkAct('bulkdel',{i:2})"); assert.strictEqual(T(), '卵2個、バナナ3本');
  const g = a.run('fs.bulk.lines[1].g'); a.run("bulkAct('bulkread',{})"); assert.strictEqual(a.run('fs.bulk.lines[1].g'), g, '読み直しても同じ量');
  read('卵2個'); a.run("fs.bulk.lines[0].g='77';fs.bulk.text+='、納豆';bulkAct('bulkadd',{})");
  assert.strictEqual(foods().length, 0, '書き足した分を見せるまで、入れない'); assert.strictEqual(a.run('fs.bulk.lines.length'), 2); assert.strictEqual(a.run('fs.bulk.lines[0].g'), '77', '直した量は、そのまま');
  a.run("fs.bulk.lines.forEach(l=>l.unsure=false);bulkAct('bulkadd',{})"); assert.strictEqual(foods().length, 2);
});
test('AI待ちの文: 一部を手で入れると、文は残りの分だけになる。取り消すと文も戻る。AIが先に入れていたら、二重に入れない', () => {
  const a = load({ guide: 1 }), notes = () => a.json("(getDay(cur).notes||[]).filter(n=>n.ask!=null).map(n=>n.text)"), n = () => a.run('getDay(cur).foods.length');
  const open = x => { a.run(`mutDay().foods=[];mutDay().notes=[{id:'ask-1',text:${JSON.stringify(x)},ask:1,at:'12:00'}];foodSheet(1);fs.bulk={text:${JSON.stringify(x)},lines:null,ask:'ask-1'};bulkDraw();$('#bulk').value=fs.bulk.text;bulkAct('bulkread',{});if(fs.bulk.lines[0].f)fs.bulk.lines[0].unsure=false`); };
  open('卵2個、なぞのたべもの'); a.run("bulkAct('bulkadd',{})"); assert.strictEqual(n(), 1); assert.deepStrictEqual(notes(), ['なぞのたべもの']);
  a.run('unadd(fs.added.length-1)'); assert.strictEqual(n(), 0); assert.deepStrictEqual(notes(), ['卵2個、なぞのたべもの'], '取り消すと、文も元に戻る');
  a.run('readd(fs.added.length-1)'); assert.strictEqual(n(), 1); assert.deepStrictEqual(notes(), ['なぞのたべもの']);
  open('卵2個'); a.run("bulkAct('bulkadd',{})"); assert.deepStrictEqual(notes(), []); a.run('unadd(fs.added.length-1)'); assert.deepStrictEqual(notes(), ['卵2個']);
  open('卵2個'); a.run("getDay(cur).notes[0].done=1;bulkAct('bulkadd',{})"); assert.strictEqual(n(), 0, 'AIが入れた後は、入れない');
});
test('保存がいっぱい: 記録が書けない間は、クラウドの控えも進めない(開き直した後に「消した」と送らない)', () => {
  const a = load({ guide: 1 }), T = 'c'.repeat(48);
  a.run(`cloudFlush=()=>{};C={token:'${T}',known:{},queue:[],rev:1};food(0,vec({kcal:100}),{m:0,n:'一つめ'});save()`);
  const before = a.store['karada.cloud'];
  a.run("globalThis.realSet=localStorage.setItem;localStorage.setItem=function(k,v){if(k===KEY)throw new Error('full');return realSet.call(localStorage,k,v)};food(0,vec({kcal:200}),{m:0,n:'二つめ'});save()");
  assert.strictEqual(a.run('unsaved'), true); assert.strictEqual(a.store['karada.cloud'], before, '控えは、書けた記録と同じ時の物');
  const b = load(undefined, { ...a.store }); b.run('cloudFlush=()=>{}'); b.run('cloudPush()');
  assert(!b.json('C.queue').some(x => x.op === 'del'), 'クラウドから消さない');
  a.run('localStorage.setItem=realSet;save()'); assert(a.store['karada.cloud'] !== before, '空きができたら、控えも書く');
  const c = load({ guide: 1 }); c.run(`cloudFlush=()=>{};globalThis.realSet=localStorage.setItem;localStorage.setItem=function(k,v){if(k===KEY)throw new Error('full');return realSet.call(localStorage,k,v)};food(0,vec({kcal:200}),{m:0,n:'三つめ'});save();C={token:'${T}',known:{x:1},queue:[],rev:3};csave()`);
  assert.deepStrictEqual(JSON.parse(c.store['karada.cloud']), { token: T, known: {}, queue: [] }, 'はじめてつないだIDは失わない');
});
test('食べた物: セットを作りかけの時に「いま入れた1つ」を押すと、消える前に聞く', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:1,n:'そば'});foodSheet(1);globalThis.asked=0;ask=()=>{asked++};setOpen(null,mealIts())");
  const id = a.run("getDay(cur).foods[0].id"); a.click('mealedit', { id }); assert.strictEqual(a.run('asked'), 1); assert(a.run('!!fs.set'));
});
/* 写真の置き場所のまね(IndexedDB)。store は、開き直しても残す入れ物 */
const fakeIDB = (sb, boxes) => { sb.indexedDB = {
  open(name) { const q = {}; setTimeout(() => { const isNew = !boxes[name]; boxes[name] = boxes[name] || {}; const m = boxes[name];
    const one = (trx, v) => { const o = { result: v }; setTimeout(() => trx.oncomplete && trx.oncomplete(), 0); return o; };
    q.result = { createObjectStore() {}, close() {}, transaction: () => { const trx = { objectStore: () => ({ get: k => one(trx, m[k]), put: (v, k) => { m[k] = v; return one(trx); }, delete: k => { delete m[k]; return one(trx); }, getAllKeys: () => one(trx, Object.keys(m)) }) }; return trx; } };
    if (isNew && q.onupgradeneeded) q.onupgradeneeded(); q.onsuccess(); }, 0); return q; },
  deleteDatabase(name) { delete boxes[name]; } }; };
test('写真: ログアウトした後、次の人の日記に、前の人の写真を出さない。同じIDに戻ると、また出る', async () => {
  const boxes = {}, A = 'a'.repeat(48), B = 'b'.repeat(48), wait = () => new Promise(ok => setTimeout(ok, 60));
  const at = (st, tok) => { const a = load(undefined, st ? { ...st } : undefined); a.run('globalThis.__idb=x=>{globalThis.indexedDB=x}'); const h = {}; fakeIDB(h, boxes); a.run('__idb')(h.indexedDB); a.run('cloudFlush=()=>{};cloudPush=()=>{}'); if (tok) a.run(`C={token:'${tok}',known:{},queue:[]}`); return a; };
  const id = 'post-2026-12-31-m0';
  let a = at(null, A); await a.run(`photoPut('${id}',{full:'赤い写真'})`); a.run('deviceClear()');
  a = at(a.store, B); await a.run(`phEnter('${B}')`); assert.strictEqual(await a.run(`photoGet('${id}')`), undefined, '次の人には出ない');
  await a.run(`photoPut('${id}',{full:'青い写真'})`); a.run('deviceClear()');
  assert(!JSON.stringify(a.store['karada.phbox']).includes(A.slice(0, 12)), 'IDそのものは残さない');
  a = at(a.store); await a.run("photoPut('post-2026-12-30-m1',{full:'前に書いた'})"); a.run(`C={token:'${A}',known:{},queue:[]}`); await a.run(`phEnter('${A}')`); await wait();
  assert.strictEqual((await a.run(`photoGet('${id}')`)).full, '赤い写真', '同じIDに戻ると出る');
  assert.strictEqual((await a.run("photoGet('post-2026-12-30-m1')")).full, '前に書いた', 'ログインの前に書いた日記の写真は、持って行く');
  assert.strictEqual(Object.keys(boxes).length, 2, 'うつし終えた箱は片づける');
  a.run('deviceClear()'); a = at(a.store, B); await a.run(`phEnter('${B}')`); assert.strictEqual((await a.run(`photoGet('${id}')`)).full, '青い写真');
});

test('SNS 直し: この端末の記録を片づける時・IDを切りかえる時に、SNSの「自分」の写しと見本の状態も消す(保存先1つに1人)', () => {
  const a = snsIn({}); snsCall(a, 'sn_follow', { p_who: 'demo-mame' });
  assert(a.store['karada.sns'] && a.store['karada.sns.mock']);
  a.run('deviceClear()');
  assert(!('karada.sns' in a.store) && !('karada.sns.mock' in a.store), '端末の2つの置き場を消す');
  assert.strictEqual(a.reloads, 1);
  const b = load(undefined, { ...a.store }); assert.strictEqual(b.run('snsOn()'), false);
  b.run('snsSwitch(true)'); assert.deepStrictEqual(snsCall(b, 'sn_me'), { member: false, closed: false }, '次の保存先でスイッチを入れても、前の人の名前で参加中にならない');
  // スイッチを入れていない人が片づけても、こわれない
  const c = load({ guide: 1 }); c.run('deviceClear()'); assert.strictEqual(c.reloads, 1);
});

test('SNS 直し: 出す日記の80字は、改行でぬけられない(1回ぶんで数える)。継ぎ足しは、1回ぶんごとに80字・5回まで。字数の案内は1つ', async () => {
  const a = snsIn({}), F = (t, ats) => a.run(`snsFits(${JSON.stringify(t)}${ats ? ',' + JSON.stringify(ats) : ''})`);
  assert.strictEqual(F('あ'.repeat(80)), true); assert.strictEqual(F('あ'.repeat(40) + '\n' + 'い'.repeat(39)), true, '改行も1字');
  assert.strictEqual(F('あ'.repeat(40) + '\n' + 'い'.repeat(40)), false, '改行で分けても、1回は1回');
  assert.strictEqual(F(Array.from({ length: 5 }, () => 'あ'.repeat(80)).join('\n')), false, '80字×5行を、1回で出せない');
  assert.strictEqual(F('あ'.repeat(80) + '\n' + 'い'.repeat(80), ['08:00', '09:00']), true, '継ぎ足し(時刻つき)は、1回ぶんごとに80字');
  assert.strictEqual(F('あ'.repeat(80) + '\n' + 'い'.repeat(81), ['08:00', '09:00']), false);
  assert.strictEqual(F('あ\nい\nう\nえ\nお\nか', ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00']), false, '6回ぶんは出せない');
  assert.strictEqual(F('あ\nい\nう', ['08:00', '', '']), true, '時刻の無い行は、前の1回ぶんの続き');
  // 画面:2行で 81字は、保存できない(流れに出す)。残りの字数は、行ごとではなく、全部で数える
  a.run("postSheet('m0')"); a.click('pubsel', { v: 'flow' });
  assert.strictEqual(a.$('#pcntp').hidden, true, '出す時は、400字・140字の案内をしまう(字数の案内は「あと◯字」の1つ)');
  const two = 'あ'.repeat(30) + '\n' + 'い'.repeat(30); a.$('#ptx').value = two; a.input({ id: 'ptx', value: two });
  assert(leftTx(a).includes(tx(a, 'sns.pub.left', { n: 19 })), '2行で61字 → あと19字');
  const long = Array.from({ length: 4 }, () => 'あ'.repeat(80)).join('\n'); /* 80字×4行=323字(出さない日記の400字には入る) */ a.$('#ptx').value = long; a.input({ id: 'ptx', value: long });
  assert(leftTx(a).includes(tx(a, 'sns.pub.over', { max: 80, n: 243 })));
  a.click('psave');
  assert.strictEqual(a.run("postOf(TODAY(),'m0')"), undefined, '80字×4行は、1回の保存で出せない');
  assert.strictEqual(a.$('#pnote').textContent, tx(a, 'sns.pub.tooLong', { n: 80, hide: tx(a, 'sns.pub.hide') }));
  assert(!(a.$('#pubnote').innerHTML + leftTx(a)).replace(/<[^>]*>/g, '').includes('80') /* 見える文字だけ。見本の顔の色(hsl の数)が 80・180 の時に、まちがえて落ちていた(版243) */, '同じ事を2回言わない(保存で断った時は、出し方の欄の「80字まで」を引っこめる)');
  a.input({ id: 'ptx', value: long }); assert(leftTx(a).includes(tx(a, 'sns.pub.over', { max: 80, n: 243 })), '打ち直すと、残りの字数に戻る');
  a.click('pubsel', { v: '' }); assert.strictEqual(a.$('#pcntp').hidden, false, '出さない日記は、今の案内のまま');
  a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m0').text.length"), 323, '出さない日記は、今までどおり保存できる');
  // 雑談も同じ
  a.run('chatSheet()'); a.click('pubsel', { v: 'flow' }); assert.strictEqual(a.$('#ccnt').hidden, true);
  a.$('#ctx').value = 'あ'.repeat(40) + '\n' + 'い'.repeat(40); a.click('csave'); assert.strictEqual(a.run('chatsOf(TODAY()).length'), 0);
  // 継ぎ足し:前の分が80字でも、足す1回ぶんは80字まで書ける。前の分が長い(出していなかった)日記は、短い継ぎ足しでも出せない
  a.run("putPost(TODAY(),'m1','" + 'あ'.repeat(80) + "',false,null,'flow')"); a.run("postSheet('m1')");
  a.$('#ptx').value = 'あ'.repeat(80); a.click('padd'); assert(leftTx(a).includes(`<b class="num">${tx(a, 'sns.pub.left', { n: 80 })}</b>`), '継ぎ足しの欄は、新しい1回ぶん');
  a.$('#ptx').value = 'あ'.repeat(80); a.$('#padd').value = 'い'.repeat(80); a.input({ id: 'padd', value: 'い'.repeat(80) });
  assert(leftTx(a).includes(tx(a, 'sns.pub.left', { n: 0 }))); a.click('psave');
  assert.deepStrictEqual(a.json("[postOf(TODAY(),'m1').pub,postOf(TODAY(),'m1').ats.length,Array.from(postOf(TODAY(),'m1').text).length]"), ['flow', 2, 161]);
  a.run("postSheet('m0')"); a.$('#ptx').value = a.run("postOf(TODAY(),'m0').text"); a.click('padd');   // 偽の画面は、欄の中身を作り直さないので、本物と同じ値を入れておく
  a.click('pubsel', { v: 'flow' }); assert(leftTx(a).includes(tx(a, 'sns.pub.over', { max: 80, n: 243 })), '前に書いた分が長い時も、理由が出る');
  a.$('#padd').value = 'みじかい'; a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m0').pub"), undefined);
  // 同期で届いた「改行で長くした日記」は、だれにも出ない
  a.run("postOf(TODAY(),'m0').pub='flow';save()"); assert(!snsPageAll(a, null).some(e => e.slot === 'm0') && snsPageAll(a, null).some(e => e.slot === 'm1'));
});

test('SNS 直し: 「新しい参加を待ってもらっています」「止められた」は、「みんな」を開くたびに確かめ直す(運営が戻したら、開き直さなくても進める)', async () => {
  const a = load({ guide: 1, snsTry: true }); a.run('snsBoot()'); await tick();
  snsCall(a, 'sn_admin_gate', { p_closed: true, p_why: 'こんでいる' });
  a.click('tab', { v: 'sns' }); await tick(); a.run("snsV.name='なまえ';snsV.agree=true;snsJoin()"); await tick();
  assert.strictEqual(a.run('SNSME.closed'), true); assert(snsView(a).includes(tx(a, 'sns.closed')));
  snsCall(a, 'sn_admin_gate', { p_closed: false });
  a.click('tab', { v: 'today' }); a.click('tab', { v: 'sns' }); await tick();
  assert.strictEqual(a.run('SNSME.closed'), false, '弁が開いた事を、開き直さなくても知る');
  assert(snsView(a).includes('data-act="snsstep"') && !snsView(a).includes(tx(a, 'sns.closed')));
  // 止められた人も同じ
  const b = await snsOpen({}); const me = b.run('SNSME.who');
  snsCall(b, 'sn_admin_rule', { p_who: me, p_verdict: 'stop' }); b.click('snsnew'); await tick();
  assert.strictEqual(b.run('SNSME.state'), 'stopped'); assert(snsView(b).includes(tx(b, 'sns.stopped')));
  snsCall(b, 'sn_admin_rule', { p_who: me, p_verdict: 'restore' });
  b.click('tab', { v: 'today' }); b.click('tab', { v: 'sns' }); await tick(); b.view(); await tick();
  assert.strictEqual(b.run('snsMember()'), true); assert(!snsView(b).includes(tx(b, 'sns.stopped')));
});

test('SNS 直し: はじめて出した時刻は、日記の番号(日と欄)に付く。消して同じ欄に書き直しても、上に上げ直さない。ブーは、外して出し直しても残る', () => {
  const a = snsIn({}); snsClear(a); const me = a.run('SNSME.who'), id = a.run("postId(TODAY(),'m0')");
  const at = () => snsPageAll(a, null).find(e => e.id === id).out_at;
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow')"); const t0 = at();
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_gb: -1, p_em: 'joy' }, 'demo-mame'); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_gb: 1, p_em: 'love' }, 'demo-kome');
  assert(!snsIds(snsAll(a, 'all', false, 'demo-mame')).includes(id) && snsIds(snsAll(a, 'all', false, 'demo-kome')).includes(id));
  a.run("dropDiary(TODAY(),'m0');save()"); assert.deepStrictEqual(snsPageAll(a, null), []);
  a.run("Date.now=(f=>()=>f()+5*60*1000)(Date.now)");   // 5分後に、同じ欄へ書き直す
  a.run("putPost(TODAY(),'m0','かきなおし',false,null,'flow')");
  assert.strictEqual(at(), t0, '消して書き直しても、出した時刻は前のまま(流れの上に上げ直せない)');
  assert(!snsIds(snsAll(a, 'all', false, 'demo-mame')).includes(id), 'ブーした人の流れには、書き直しても戻らない');
  assert(snsIds(snsAll(a, 'all', false, 'demo-kome')).includes(id));
  const rows = a.json('snsMock.tables().react').filter(r => r[1] === me && r[2] === id);
  assert.deepStrictEqual(rows.map(r => [r[0], r[3], r[4]]), [['demo-mame', -1, null]], '気持ちの絵とグーは消え、ブーの行だけ残る');
  a.run("putPost(TODAY(),'m0','かきなおし',false,null,'')"); a.run("putPost(TODAY(),'m0','かきなおし',false,null,'flow')");
  assert(!snsIds(snsAll(a, 'all', false, 'demo-mame')).includes(id) && at() === t0, '外して出し直しても同じ');
  assert.deepStrictEqual(snsAudit(a), []);
});

test('SNS 直し: 今日の画面の小さい印は、裏側の状態を見る(確かめ待ち・今は見えていません)。状態 → 言葉は1か所', async () => {
  const a = await snsOpen({}); const me = a.run('SNSME.who'), id = a.run("postId(TODAY(),'m0')");
  a.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  a.run("snsTook('sn_me',snsMock.call('sn_me'))"); // 端末が覚えている「確かめが済んだか」も合わせる
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow');putPost(TODAY(),'m1','ひる',false,null,'page')");
  a.run("tab='today'"); let v = a.view();
  assert(v.includes(`<span class="pubtag wait">${tx(a, 'sns.state.wait')}</span>`) && v.includes(`<span class="pubtag">${tx(a, 'sns.state.out')}</span>`), '前の版の「ページだけ」は、待たない。「公開中」');
  snsClear(a); a.click('tab', { v: 'sns' }); await tick(); a.click('snsnew'); await tick();
  assert.strictEqual(a.run('SNSME.cleared'), true, '読んだ返事に合わせる');
  a.run("tab='today'"); assert(a.view().includes(`<span class="pubtag">${tx(a, 'sns.state.out')}</span>`));
  // 2人に通報されて隠れた日記
  snsCall(a, 'sn_report', { p_who: me, p_id: id, p_why: 'ad' }, 'demo-mame'); snsCall(a, 'sn_report', { p_who: me, p_id: id, p_why: 'ad' }, 'demo-kome');
  a.click('tab', { v: 'sns' }); await tick(); a.click('snspage', {}); await tick();
  assert(snsView(a).includes(tx(a, 'sns.state.hidden')));
  a.run("tab='today'"); v = a.view();
  assert(v.includes(`<span class="pubtag hidden">${tx(a, 'sns.state.hidden')}</span>`), '今日の画面でも「今は見えていません」');
  assert.strictEqual((APPSRC.match(/t\('sns\.state\.(out|wait|hidden)'\)/g) || []).length, 3, '状態の言葉を引くのは snsStateTx の1か所');
});

test('字数を見る欄(data-max)には、字数の表示(countBox)がある。無いと、打った字がアプリに届かなかった(版121の「名前が変わらない」)', () => {
  const ids = [...APPSRC.matchAll(/<(?:input|textarea)[^>]*\bid="([a-z-]+)(\$\{i\})?"[^>]*data-max=/g)].map(m => m[1]);
  assert(ids.length >= 10 && ids.includes('snsnm') && ids.includes('snsname') && ids.includes('snsbio'), ids.join());
  for (const id of ids) assert(new RegExp("countBox\\(['`]" + id + "['`$]").test(APPSRC), `字数の表示が無い欄: ${id}`);
  assert(/if\(c\)\{c\.textContent=countTx/.test(APPSRC), '表示が無くても、入力は止めない');
});

test('SNS 直し: グー・ブーの定義、人に見えるタイプの分類、参加の段階の数は、それぞれ1か所', () => {
  assert.strictEqual((APPSRC.match(/\[1,'👍'/g) || []).length, 1); assert.strictEqual((APPSRC.match(/'👎'/g) || []).length, 1);
  assert.strictEqual((APPSRC.match(/const GBS=/g) || []).length, 1); assert.strictEqual((APPSRC.match(/const SNSSTEPS=/g) || []).length, 1);
  const a = snsIn({ type: { goal: 'lose', pace: 'easy', tags: ['veg'], tone: 'hard' } });
  assert.deepStrictEqual(Object.keys(snsCall(a, 'sn_me').type), a.json('SNSTYPEKEYS'), '見本の返事の type は、SNSTYPEKEYS の分類だけ(言い方 tone は出ない)');
  assert.deepStrictEqual(snsCall(a, 'sn_me').type, { goal: 'lose', pace: 'easy', tags: ['veg'] });
  const b = load({ guide: 1, snsTry: true }); b.run("snsTook('sn_me',snsMock.call('sn_me'));tab='sns';snsV.name='なまえ'");
  for (let n = 1; n <= b.run('SNSSTEPS'); n++) { b.run(`snsStep(${n})`); assert(b.view().includes(tx(b, 'sns.join.step', { n, all: b.run('SNSSTEPS') })), '段階 ' + n); }
  assert(b.view().includes('data-act="snsjoin"'), '最後の段階に「参加する」');
  b.run('snsStep(SNSSTEPS+1)'); assert.strictEqual(b.run('snsV.step'), b.run('SNSSTEPS'));
});

test('SNS 直し 画面: やめる確かめの窓の取り消しは「やめる」にしない。「みんな」では右下の「＋」を出さない。カードの1行目は名前だけ', async () => {
  const a = await snsOpen({});
  a.run('ask=askReal'); a.click('snscfg'); await tick(); a.click('snsleave');
  const box = a.$('#dlg').innerHTML;
  assert(box.includes(`data-act="dlgno">${tx(a, 'sns.leave.no')}</button>`) && box.includes(`data-act="dlgok">${tx(a, 'sns.leave.go')}</button>`));
  assert(!box.includes(`>${tx(a, 'common.cancel')}<`), '問いが「やめますか」なので、取り消しを「やめる」と書かない');
  assert.strictEqual(a.run('snsMember()'), true);
  // ほかの確かめの窓は、今までどおり
  const c = load({ guide: 1 }); c.run("ask=askReal;ask('x',()=>{})"); assert(c.$('#dlg').innerHTML.includes(`data-act="dlgno">${tx(c, 'common.cancel')}</button>`));
  // 右下の「＋」
  const b = await snsOpen({}); assert.strictEqual(b.run("document.body.classList.contains('sns')"), true);
  b.click('tab', { v: 'today' }); assert.strictEqual(b.run("document.body.classList.contains('sns')"), false);
  assert(/body\.sns \.fab\{display:none\}/.test(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')));
  const off = load({ guide: 1 }); off.view(); assert.strictEqual(off.run("document.body.classList.contains('sns')"), false);
  // カード:日付・欄・時刻は、名前の下の行(名前の幅を取らない)
  b.click('tab', { v: 'sns' }); await tick(); const v = snsView(b), e = b.json('snsV.items[0]');
  assert(!v.includes('class="snswhen"'), '流れのカードの1行目に、日付と時刻を置かない');
  assert(v.includes(`<b>${escH(e.name)}</b><small>`) && /<button class="snswho"[^>]*><i class="snsface"[^>]*>(?:<img[^>]*>|[^<]*)<\/i><b>[^<]*<\/b><small>[^<]*<span class="num">\d\d:\d\d<\/span>/.test(v), '名前の下に、日付・欄・時刻');
  b.click('snspage', { who: e.who }); await tick(); assert(snsView(b).includes('class="snswhen wide"'), '人のページは、今までどおり');
});

test('SNS 直し 見本の裏側: 1日に新しく出せる数・ブロックとミュートの数・ブロックで消える気持ちの絵・運営の一覧の並び', () => {
  const a = snsIn({}), L = a.json('LIMITS'), me = a.run('SNSME.who');
  // 1日に新しく出せる数
  a.run(`for(let i=0;i<${L.snsOutDay + 2};i++)putPost(day(i),'m0','にっき'+i,false,null,'flow')`);
  assert.strictEqual(a.run("Object.values(S.days).flatMap(D=>D.notes||[]).filter(n=>n.pub).length"), L.snsOutDay, 'こえた分は、出ない(保存はできる)');
  assert.strictEqual(a.run("Object.values(S.days).flatMap(D=>D.notes||[]).length"), L.snsOutDay + 2);
  a.run("putPost(day(0),'m0','なおした',false,null,'page')"); assert.strictEqual(a.run("postOf(day(0),'m0').pub"), 'page', '前に出した日記は、数に入れない');
  // ブロックすると、相手が付けていた気持ちの絵が、届いた数から消える
  const id = a.run("postId(day(0),'m0')");
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'joy' }, 'demo-mame'); snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_em: 'love', p_gb: 1 });
  assert.deepStrictEqual(snsPageAll(a, null).find(e => e.id === id).got.joy, 1);
  snsCall(a, 'sn_block', { p_who: 'demo-mame' });
  assert.strictEqual(snsPageAll(a, null).find(e => e.id === id).got.joy, undefined);
  assert.strictEqual(a.json('snsMock.tables().react').filter(r => r[0] === me && r[1] === 'demo-mame').length, 0);
  // ブロック・ミュートの数の上限
  a.run(`LIMITS.snsHideMax=2`); snsCall(a, 'sn_block', { p_who: 'demo-kome' });
  assert.strictEqual(snsErr(a, 'sn_block', { p_who: 'demo-niku' }), 'busy'); assert.deepStrictEqual(snsCall(a, 'sn_block', { p_who: 'demo-kome' }), { ok: true, blocked: true }, 'もう付いている人は、数えない');
  snsCall(a, 'sn_mute', { p_who: 'demo-saba' }); snsCall(a, 'sn_mute', { p_who: 'demo-yasai' }); assert.strictEqual(snsErr(a, 'sn_mute', { p_who: 'demo-ama' }), 'busy');
  // 運営の一覧:確かめ待ちが100件をこえていても、通報の付いた日記が先に出る
  const b = snsIn({});
  b.run('LIMITS.snsReview=1'); // 「確かめ待ち」を入にして見る(初めの値は切。切の時は「確かめ待ち 切」の項目)
  b.run(`for(let i=0;i<${L.snsAdmin + 5};i++)note(i,{id:postId(day(i),'m1'),text:'まち'+i,post:'m1',at:'12:00',pub:'flow'});save()`);
  snsCall(b, 'sn_report', { p_who: 'demo-niku', p_id: 'demo-1', p_why: 'ad' });
  const r = snsCall(b, 'sn_admin_list');
  assert.strictEqual(r.wait.length, L.snsAdmin);
  assert.deepStrictEqual([r.wait[1].id, r.wait[1].reports], ['demo-1', [{ why: 'ad', n: 1 }]], '後から来た通報が、古い確かめ待ちに埋もれない');
  assert(r.wait[0].id === 'demo-29' && r.counts.reported === 2 && r.counts.first >= L.snsAdmin + 5, '通報の付いた物どうしは古い順。数は、切る前の数');
  assert(r.wait.slice(2).every(e => e.reports.length === 0 && e.first === true));
});

test('SNS 直し 下書き: サーバーの下書きに、点検の直しが入っている(番号の形・1回ぶんの字数・印と列の食い違い・ブーを残す・鍵の順・運営の一覧)', () => {
  const file = path.join(__dirname, '..', 'server', 'draft_sns.sql'); if (!fs.existsSync(file)) return;
  const sql = fs.readFileSync(file, 'utf8'), fn = name => { const m = sql.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n(?:end )?\\$\\$;`)); assert(m, name + ' が無い'); return m[0]; };
  const pub = fn('_sn_pub');
  assert(/'\^m\[0-3\]\$' and p_id = 'post-'/.test(pub) && pub.includes("'^chat-'") && pub.includes('-x-[A-Za-z0-9_-]{1,40}$'), '日記の番号は、日と欄で決まる形だけを出す');
  assert(pub.includes('o.id <> p_id') && pub.includes("_kr_lim('sn_out_day')") && pub.includes('_sn_fits(p_data)'));
  assert(fn('_sn_fits').includes("p_data->'ats'") && !/char_length\(l\.v\) > public\._kr_lim\('sn_say'\)/.test(sql), '1行ごとではなく、1回ぶんで数える');
  const put = fn('_kr_put');
  assert(put.includes("d := d - 'pub'") && /values \(s,p_id,p_day,p_kind,d,p_src/.test(put), '出せない時は data.pub も落とす(data.pub と列 pub は同じ)');
  assert(put.includes('insert into public.sn_out') && put.includes('coalesce(excluded.pub_at, t.pub_at)') && !put.includes('_sn_unreact('), '非公開にする時は、反応を消さない(かくすだけ)');
  assert(fn('_sn_entry_gone').includes('perform public._sn_unreact(old.space, old.id);') && !fn('sn_leave').includes('sn_react where space = s'), '消すのは日記を消した時だけ');
  assert(/delete from public\.sn_react where space = s and entry = p_entry and gb is distinct from -1/.test(fn('_sn_unreact')), 'ブーの行は残す');
  assert(!/sn_react[\s\S]{0,700}references public\.kr_entry\(space, id\) on delete cascade/.test(sql.slice(sql.indexOf('create table public.sn_react'), sql.indexOf('create table public.sn_report'))), '日記を消しても、ブーが一緒に消えない');
  assert(sql.includes('create trigger sn_entry_gone after delete on public.kr_entry'));
  const leave = fn('sn_leave');
  assert(leave.indexOf('from public.kr_space where id = s for update') > 0 && leave.indexOf('from public.kr_space where id = s for update') < leave.indexOf('if exists (select 1 from public.kr_entry'), '先に保存先の行に鍵をかけてから、印を外す');
  const react = fn('sn_react');
  assert(react.indexOf('from public.sn_member where id = me for update') < react.indexOf('select c.gb, c.em into g, e') && react.includes("exception when foreign_key_violation then"), '同じ人の反応は順に。失敗の説明で、保存先の番号を返さない');
  assert(fn('sn_block').includes("_kr_lim('sn_hide_max')") && fn('sn_mute').includes("_kr_lim('sn_hide_max')") && fn('sn_block').includes('delete from public.sn_react'));
  const list = fn('sn_admin_list');
  assert(list.includes('order by x.rep desc, x.pub_at, x.id') && list.includes("'reported', v_rep") && list.includes("'edited', w.edited"), '通報の付いた日記を先に。数も返す');
  assert.strictEqual((sql.match(/\$\$/g) || []).length % 2, 0, '関数の本体の囲みが、開いたままになっていない');
});

test('SNS 直し: 設定の窓の返事を待つ間にスイッチを切っても、落ちない(窓は開かない)', async () => {
  const a = await snsOpen();
  a.run("snsSetSheet();snsSwitch(false)"); await tick(); await tick();
  assert.strictEqual(a.run('SNSME'), null); assert.ok(!a.sheet().includes(tx(a, 'sns.set.title')), '切った後に、設定の窓は開かない');
  // 切らなければ、開く
  const b = await snsOpen(); b.run('snsSetSheet()'); await tick(); assert.ok(b.sheet().includes(`<h3>${tx(b, 'sns.mine')}</h3>`));
});

/* ===== 記録の日数と、その日の星(G19・G20) ===== */
test('記録の日数: 記録◯日目・使い始めて◯日目・記録した回数・その日の星は、記録から数える(数を保存しない)。休んでも減らない', () => {
  const a = load({ guide: 1 });
  a.run("S.days={}"); assert.deepStrictEqual(a.json('recStats()'), { days: 0, since: 0, got: 0, of: 0, run: 0, times: 0, mark: '000' });
  assert(!a.view().includes('recline'), '記録が無い人には出さない');
  // 20日前に1食、10日前に3食、3日前に3食+運動、今日は間食だけ。間の日は何も無い
  a.run("food(20,vec({kcal:300}),{m:0});for(const m of [0,1,2])food(10,vec({kcal:300}),{m});for(const m of [0,1,2])food(3,vec({kcal:300}),{m});exr(3,100,{});food(0,vec({kcal:100}),{m:3});food(0,vec({kcal:50}),{m:3})");
  assert.deepStrictEqual(a.json('[20,19,10,3,0].map(k=>dayStars(day(k)))'), ['100', '000', '111', '111', '000'], '星は朝・昼・夕の3字。運動と間食は星にしない');
  assert.deepStrictEqual(a.json('[20,19,10,3,0].map(k=>dayStep(day(k)))'), [1, 0, 2, 3, 1], 'ごほうびの段(画面には出さない)');
  assert.deepStrictEqual(a.json('recStats()'), { days: 4, since: 21, got: 4, of: 21, run: 1, times: 1 + 3 + 3 + 1 + 1, mark: '000' }, '日の数は、間があいても減らない。回数は、食べ物を入れた欄の数+運動の件数');
  assert.deepStrictEqual(a.json('[25,20,11,10,3,0].map(k=>recNth(day(k)))'), [0, 1, 1, 2, 3, 4]);
  // 運動だけの日・雑談だけの日は「食事を記録した日」に数えない。使い始めの日には数える
  a.run("exr(30,100,{});note(5,{id:'chat-'+day(5)+'-0',text:'a',chat:true})");
  assert.deepStrictEqual(a.json('[recStats().days,recStats().since,dayStars(day(30)),dayStars(day(5)),dayStep(day(30))]'), [4, 31, '000', '000', 0]);
  // 今ある数え方と同じ日を見る:記録した日=logged、3食=星3つ(王冠が出る日)。「食べなかった」でそろった日も入る
  a.run("food(7,vec({kcal:300}),{m:0});note(7,{id:'skip-'+day(7)+'-m1',skip:1});note(7,{id:'skip-'+day(7)+'-m2',skip:2})");
  assert.strictEqual(a.run('dayStars(day(7))'), '111', '「食べなかった」も星(食事の星と同じ)');
  assert(a.json("Object.keys(S.days).every(k=>dayStars(k)===mealsIn(k).map(x=>x?1:0).join('')&&JSON.stringify(starsOn(dayStars(k)))===JSON.stringify(mealsIn(k))&&JSON.stringify(crownOf(k).on)===JSON.stringify(mealsIn(k)))"), '星の判定は mealsIn の1か所(日付の列・食事のボタン・王冠と同じ)');
  assert(a.json("Object.keys(S.days).every(k=>(dayStep(k)>0)===logged(k)&&(dayStep(k)>=2)===(dayStars(k)==='111')&&(k>TODAY()||isRest(k)||(dayStep(k)>=2)===!!crownOf(k).c))"), 'logged・mealsIn・王冠と食い違わない');
  assert.strictEqual(APPSRC.split('mealsIn(k).map(').length - 1, 1, '星を字にする所は dayStars の1か所'); assert(!/dayMark|DAYMARKS|class="pips"|\.pips/.test(HTML), '段の丸は残っていない');
  assert.deepStrictEqual(a.json("[0,1,2,3,'1','10','1111','abc',null,undefined,[1,1,1],'２２２'].map(x=>starsOn(x))"), Array(12).fill(null), '形がちがう物(古い版の数など)は星にしない');
  assert.deepStrictEqual(a.json("[0,2,'2','<i>',null].map(x=>markTag(x))"), ['', '', '', '', '']);
  // 先の日の記録(予定)は数えない
  a.run("food(-2,vec({kcal:300}),{m:0})"); assert.strictEqual(a.run('recStats().days'), 5);
  // 保存する記録に、数を持たない
  const before = a.run('JSON.stringify(S)'); const v = a.view(); assert.strictEqual(a.run('JSON.stringify(S)'), before);
  assert(!/"(nth|mark|recDays|streak)"/.test(before));
  // 今日の画面の小さい1行。今日だけ。「連続」「切れた」は出さない
  const line = plain((v.match(/<p class="recline">.*?<\/p>/) || [''])[0]);
  assert(line.startsWith('今日の星') && line.endsWith('あと3食で、3つそろいます') && !/記録|使い始めて|3食そろった/.test(line), line);
  // ◯/◯日 記録・記録◯回は、王冠の窓に1か所(2026-12-30)
  a.click('crown'); { const sum = plain((a.sheet().match(/<p class="recsum">.*?<\/p>/) || [''])[0]); assert.strictEqual(sum, '5/31日記録記録11回'); } a.run('closeSheet()');
  assert.strictEqual(APPSRC.split("t('rec.of'").length - 1, 1); assert(!APPSRC.includes("t('rec.since'"), '「使い始めて◯日目」は、◯/◯ の分母と同じ事を言うので出さない');
  assert(!/連続|切れ|つづ/.test(line));
  { // 今日は間食だけ:星は空が3つ(日付の列と同じ絵)。言葉は出さない
    const rl = v.match(/<p class="recline">.*?<\/p>/)[0], strip = v.match(/<button class="here tdy"[^>]*>.*?<\/button>/)[0], row = h => (h.match(/<span class="mpip" aria-hidden="true">.*?<\/span>/) || [''])[0];
    assert(row(rl) && row(rl) === row(strip), '今日の画面の小さい行の星は、日付の列の星と同じ物');
    assert.strictEqual((rl.match(/<svg class="star"/g) || []).length, 3); assert(!rl.includes('star on') && rl.includes(`aria-label="${a.run("t('rec.mark.none')")}"`), rl); }
  // 朝と夕だけ:左と右の星。読み上げは、星が付いた食事の名前
  a.run("food(0,vec({kcal:300}),{m:0});food(0,vec({kcal:300}),{m:2})");
  { const rl = a.view().match(/<p class="recline">.*?<\/p>/)[0];
    assert.deepStrictEqual((rl.match(/<svg class="star( on)?"/g) || []).map(x => x.includes(' on')), [true, false, true]);
    assert(rl.includes('aria-label="星が付いた食事: 朝食・夕食"') && !plain(rl).includes('3食') && plain(rl).endsWith('あと1食で、3つそろいます'), rl); }
  // 休みの日は、日付の列と同じで、星を出さない
  a.run("note(0,{id:'rest-x',rest:true})"); assert(a.run('isRest(TODAY())') && !a.view().includes('recline'), '星を出さない日は、行ごと出さない'); a.run("S.days[TODAY()].notes=[]");
  a.run("S.days[TODAY()].foods=S.days[TODAY()].foods.filter(f=>f.m===3)");
  a.run("cur=day(3)"); assert(!a.view().includes('recline'), '前の日を見ている時は出さない');
  // 今日が3食+運動になると、星が3つ。言葉は「3つ、そろいました」だけ(運動は星にも言葉にもしない)
  a.run("cur=TODAY();for(const m of [0,1,2])food(0,vec({kcal:300}),{m});exr(0,50,{})");
  { const rl = a.view().match(/<p class="recline">.*?<\/p>/)[0];
    assert.strictEqual(plain(rl), '今日の星3つ、そろいました', rl);
    assert.strictEqual((rl.match(/<svg class="star on"/g) || []).length, 3); assert(!/<i class="on">|pips/.test(rl)); }
  // 英語
  const en = load({ guide: 1 }, null, null, 'en'); en.run("S.days={};food(0,vec({kcal:300}),{m:0})");
  const el = plain((en.view().match(/<p class="recline">.*?<\/p>/) || [''])[0]);
  assert(el.includes('Today’sstars') && el.includes('2moremealsforall3') && !/[぀-ヿ一-鿿]/.test(el), el);
  en.click('crown'); { const es = plain((en.sheet().match(/<p class="recsum">.*?<\/p>/) || [''])[0]); assert(es.includes('Logged1of1days') && es.includes('Logged1time') && !es.includes('times') && !/[぀-ヿ一-鿿]/.test(es), es); }
});

test('SNS 記録の日数: カードの一番上は「記録◯日目」とその日の星。カロリーは出さない。見本の人は定義の作り物、自分の日記は記録から数える', async () => {
  const a = snsIn({ type: { goal: 'lose', pace: '', tags: [] } }); snsClear(a);
  a.run("S.days={};food(9,vec({kcal:300}),{m:0});for(const m of [0,1,2])food(0,vec({kcal:777}),{m,n:'ごはん'});exr(0,456,{});putPost(day(0),'m1','ひる',false,null,'flow');putPost(day(9),'m0','あさ',false,null,'flow');const x=getDay(day(0)).ex[0];putPost(day(0),'x:'+x.id,'うごいた',false,null,'flow')");
  const flow = snsAll(a, 'all'), mine = flow.filter(e => e.mine), demo = flow.filter(e => !e.mine);
  assert.deepStrictEqual(mine.map(e => [e.slot, e.nth, e.mark]).sort(), [['m0', 1, '100'], ['m1', 2, '111'], ['x', 2, '111']], '自分の日記:その日までの日数と、その日の星(今の記録から。運動は星にしない)');
  assert(demo.length > 10 && demo.every(e => Number.isInteger(e.nth) && e.nth >= 1 && /^[01]{3}$/.test(e.mark)), '見本の人にも、作り物の日数と星');
  const D = a.json('SNSDEMO');
  assert(D.people.every(p => p.length === 8 && p[6] >= 1 && typeof p[7] === 'string') && D.posts.every(p => !p[0] || /^[01]{3}$/.test(p[7])), '見本の定義1か所に持つ');
  assert.strictEqual(demo.find(e => e.id === 'demo-0').nth, D.people.find(p => p[0] === 'mame')[6]);
  // 数を持たない:記録を足すと、同じ日記の数が変わる
  a.run("food(4,vec({kcal:300}),{m:0})"); assert.strictEqual(snsAll(a, 'all').find(e => e.mine && e.slot === 'm1').nth, 3);
  // 画面:カードの一番上。kcal・点数・順位は無い
  a.run("tab='sns'"); a.view(); await tick(); const v = snsView(a), cards = v.split('<article').slice(1).map(c => c.split('</article>')[0]);
  const L0 = a.json('snsV.items'), again = i => i > 0 && L0[i - 1].who === L0[i].who && L0[i - 1].day === L0[i].day; // すぐ上が同じ人の同じ日なら、くり返さない
  assert(cards.length > 10 && cards.length === L0.length && cards.every((c, i) => /^[^>]*><p class="snsrec"><b class="nw">/.test(c) === !again(i)), 'カードの一番上が「記録◯日目」(同じ人の同じ日が続く時は、1枚目だけ)');
  const my = cards.find(c => c.includes('ひる'));
  assert(plain(my).includes('記録3日目') && plain(my).includes('3食そろった') && !plain(my).includes('3食+運動') && (my.match(/<p class="snsrec">.*?<\/p>/)[0].match(/<svg class="star on"/g) || []).length === 3 && !/pips|crown/.test(my));
  { // 星の絵は、日付の列と同じ starRow。3つそろっていない日は、星だけ(言葉なし)
    const recs = cards.map(c => (c.match(/<p class="snsrec">.*?<\/p>/) || [''])[0]).filter(Boolean);
    assert(recs.every(r => (r.match(/<span class="mpip" aria-hidden="true">/g) || []).length === 1 && (r.match(/<svg class="star( on)?"/g) || []).length === 3), '星は3つ、1回だけ');
    assert(recs.every(r => plain(r).includes('3食そろった') === ((r.match(/<svg class="star on"/g) || []).length === 3)), '言葉は、3つそろった時だけ');
    assert(recs.some(r => (r.match(/<svg class="star on"/g) || []).length < 3) && !/記録した|運動|王冠|crown/.test(plain(recs.join(''))), '王冠・段の言葉は出さない');
    const old = a.run("snsRec({nth:1,mark:'100'})"); assert(old.includes(a.run('starRow([true,false,false])')) && old.includes('aria-label="星が付いた食事: 朝食"'), old); }
  // 古い版の数の mark(0〜3)が残っていても落ちない。星を出さないだけ(「記録◯日目」は出る)
  assert.deepStrictEqual(a.json("[0,1,2,3,'2',null,undefined].map(m=>snsRec({nth:5,mark:m})).map(h=>[h.includes('記録'),/star|daymk/.test(h)])"), Array(7).fill([true, false]));
  assert.strictEqual(a.run("snsRec({nth:0,mark:2})"), ''); { const none = a.run("snsRec({nth:0,mark:'000'})"); assert(none.includes('aria-label="星はまだありません"') && none.includes(a.run('starRow([false,false,false])')) && !none.includes('star on'), '運動だけの日は、空の星3つ(日付の列と同じ)'); }
  const bad = plain(cards.map(c => c.replace(/^[^>]*>/, '')).join('')).match(/.{0,12}(kcal|カロリー|777|456).{0,12}/); assert(!bad, String(bad));
  assert(true && !/位|点/.test(plain(cards.map(c => (c.match(/<p class="snsrec">.*?<\/p>/) || [''])[0]).join(''))), 'カロリー・点数・順位を出さない');
  // 人のページでも同じ
  a.click('snspage', { who: 'demo-mame' }); await tick();
  { const pv = snsView(a), days = new Set(a.json('snsV.page.items').map(e => e.day)).size;
    assert(days > 0 && (pv.match(/<div class="snsdayh"><h2 class="snsday">[^<]*<\/h2><p class="snsrec"><b class="nw">/g) || []).length === days, '人のページ:日付の見出しの横に、日ごとに1回');
    assert(pv.split('<article').slice(1).every(c => !c.split('</article>')[0].includes('class="snsrec"')), '人のページ:カードの中には出さない'); }
  // 裏側が変な値を返しても、そのまま HTML に入れない
  a.run("snsV.who='';snsV.items=[Object.assign({},snsV.items[0],{nth:'<b>x',mark:'<i>'}),Object.assign({},snsV.items[1],{nth:-3,mark:9})];render()");
  assert(!snsView(a).includes('<b>x') && !snsView(a).includes('class="snsrec"'));
});

test('SNS 記録の日数: 流れる画面の上に「今日は◯人が記録しました」。順位は無い。圏外・0人の時は出さない', async () => {
  const a = await snsOpen({ type: { goal: 'lose', pace: '', tags: [] } });
  const n = a.run('snsV.today'), want = new Set(a.json('snsMock.tables().posts').filter(e => e.day === a.run('TODAY()') && e.who.startsWith('demo-')).map(e => e.who)).size;
  assert(n === want && n >= 1, '見本:今日の日記がある人の数 ' + n + '/' + want);
  assert(plain(snsView(a)).includes(`今日は${n}人が記録しました`) && !/位|ランキング/.test(plain((snsView(a).match(/<p class="snstoday">.*?<\/p>/) || [''])[0])));
  // 自分が今日の食事を記録すると、1人ふえる(出したかどうかは見ない)
  a.run("food(0,vec({kcal:300}),{m:0})"); a.click('snsnew'); await tick(); assert.strictEqual(a.run('snsV.today'), n + 1);
  // 「同じタイプだけ」でも、数は同じ(しぼりこみで変えない)
  assert.strictEqual(snsCall(a, 'sn_flow', { p_tab: 'all', p_same: true }).today, n + 1);
  // 圏外:前の数を出さない
  a.put({ navigator: { onLine: false } }); a.run("snsBack.send=()=>Promise.reject(new Error('net'))"); a.click('snsnew'); await tick();
  assert(a.run('snsV.off') === true && !snsView(a).includes('snstoday'));
  // 0人
  const c = await snsOpen({}); c.run('SNSDEMO.people.length=0;SNSDEMO.posts.length=0;SNSDEMO.reports.length=0'); c.click('snsnew'); await tick();
  assert(c.run('snsV.today') === 0 && !snsView(c).includes('snstoday'));
  // 英語:1人と2人で形が変わる
  assert(tx(a, 'sns.flow.today', { n: 1, count: 1 }) && a.run("t('sns.flow.today',{n:1,count:1},'en')").includes('person') && a.run("t('sns.flow.today',{n:2,count:2},'en')").includes('people'));
});

test('SNS あすけんと照らした直し: 出し方の説明・参加の説明・気持ちの絵の一覧と並び・「届けました」は押した直後だけ・下書きの返事の形', async () => {
  const a = await snsOpen({});
  // 直し4:並びは、続ける事へのほめが先。中身への絵は最後
  assert.deepStrictEqual(a.json('SNSFEELS.map(f=>f[0])'), ['joy', 'love', 'sad', 'shock', 'good']);
  // 直し3:「絵+名前」の一覧(SNSFEELS から作る部品1つ)。出すのは、参加の説明だけ
  const list = a.run('snsFeelList()'), F = a.json('SNSFEELS');
  assert(F.every(f => list.includes(f[1]) && list.includes(f[2])) && snsView(a).includes(`rhint snshint">`) && !snsView(a).includes(list), '流れの上の帯は文だけ(2026-12-29 の点検:帯が高くなり、1画面に1件しか入らなかった)');
  a.click('snshint'); assert(!snsView(a).includes('rhint'), '「わかった」の後は出さない');
  const j = load({ guide: 1, snsTry: true }); j.run("tab='sns'"); j.view(); await tick(); const jv = snsView(j);
  assert(jv.includes(j.run('snsFeelList()')) && jv.includes(tx(j, 'sns.join.p4')) && jv.includes(tx(j, 'sns.join.lead', { e: j.run('feelEg()') })), '参加の説明にも同じ一覧');
  assert(/ほめ合う/.test(tx(j, 'sns.join.lead', { e: j.run('feelEg()') })) && !/見せ合う/.test(tx(j, 'sns.join.lead', { e: j.run('feelEg()') })), '芯の言葉');
  assert.strictEqual(APPSRC.split('SNSFEELS.map(').length - 1, 2, '気持ちの絵を並べる所は、「絵+名前」の一覧と、カードの押す行の2つだけ');
  // 直し6:「届けました」の行は、押した直後のカードだけ
  const [e1, e2] = a.json('snsV.items').filter(x => !x.mine), sent = e => tx(a, 'sns.feel.sent', { name: e.name, feel: tx(a, 'sns.feel.sad') });
  a.click('snsfeel', { who: e1.who, id: e1.id, v: 'sad' }); await tick(); assert(snsView(a).includes(sent(e1)));
  a.run('render()'); assert(snsView(a).includes(sent(e1)), '作り直しただけでは消えない');
  a.click('snsfeel', { who: e2.who, id: e2.id, v: 'sad' }); await tick();
  assert.strictEqual(a.run('snsV.sent'), e2.who + '|' + e2.id);
  a.run('render()'); assert(snsView(a).includes(sent(e2)) && !snsView(a).includes(sent(e1)), '前のカードの行は、しまう');
  assert((snsView(a).match(/class="rb" data-act="snsfeel"[^>]*aria-pressed="true"/g) || []).length === 2, '絵の色(押した印)は、両方に残る');
  a.click('snsnew'); await tick(); assert(!snsView(a).includes(sent(e2)) && a.run(`snsFind('${e2.who}','${e2.id}').my.em`) === 'sad', '読み直した後は、色の付いた絵だけ');
  a.click('snsfeel', { who: e1.who, id: e1.id, v: 'sad' }); await tick(); assert(snsView(a).includes(tx(a, 'sns.feel.undone')) && !snsView(a).includes(sent(e1)), '外した時は「届けました」を出さず、「取り消しました」');
  // 直し1:出し方の説明に、出る物・出ない物(流れに出す・ページだけ、の両方。自分だけには出さない)
  a.run("food(0,vec({kcal:300}),{m:1});tab='today';render();postSheet('m1')"); const what = tx(a, 'sns.pub.what');
  assert(/量・カロリー・体重・写真は出ません/.test(what) && a.sheet().includes(what), '初めは公開。何が出るかを書く');
  assert.strictEqual(a.run('pubWant(pd)'), 'flow', '公開の設定の初めの値は、公開');
  a.run("S.snsPriv=true;postSheet('m1')"); assert(a.run('pubWant(pd)') === '' && !a.sheet().includes(what), '設定が非公開なら、非公開で開く。その時は出さない');
  a.click('pubsel', { v: 'flow' }); assert(a.$('#pubbox').innerHTML.includes(what) && a.$('#pubbox').innerHTML.includes(tx(a, 'sns.pub.flow.note')));
  a.click('pubsel', { v: 'page' }); assert(a.$('#pubbox').innerHTML.includes(what) && a.$('#pubbox').innerHTML.includes(tx(a, 'sns.pub.page.note')));
  a.click('pubsel', { v: '' }); assert(!a.$('#pubbox').innerHTML.includes(what));
  assert.strictEqual(APPSRC.split("t('sns.pub.what')").length - 1, 1, '同じ文は1か所でつなぐ');
  // 下書きの返事の形にも、同じ鍵
  const sql = fs.readFileSync(path.join(__dirname, '..', 'server', 'draft_sns.sql'), 'utf8');
  assert(sql.includes("'nth', public._sn_nth(p_space, p_day), 'mark', public._sn_mark(p_space, p_day)") && sql.includes("'today', (select count(*)") && sql.includes('out_at, nth, mark, mine') && sql.includes('{items:[日記1件…], next, today}'));
  assert(!/kcal/.test(sql.slice(sql.indexOf('function public._sn_item'), sql.indexOf('revoke all on function public._sn_item'))), '下書きも、カロリーを返さない');
});

test('SNS 並べる: 見本の初めの状態は、どの時刻に開いても、抜け・重複・相手のいない行・一覧に無い鍵・食い違いが0件。同じ人の同じ日の「記録◯日目」と印は1つ', () => {
  for (const hm of ['00:05', '07:20', '12:00', '12:20', '19:10', '23:55']) {
    const snaps = LINEUP.startSnap(hm);
    assert.strictEqual(snaps.length, 2);
    for (const [name, snap] of snaps) {
      const res = LINEUP.lineup(snap);
      assert.deepStrictEqual(res.issues, [], `${hm} ${name}`);
      assert.deepStrictEqual(res.sheets.map(s => s.key), LINEUP.SHEETS.map(s => s.key), '全部の表が並ぶ');
      const n = k => res.sheets.find(s => s.key === k).rows.length;
      assert.strictEqual(n('people'), 12 + (name.includes('直後') ? 1 : 0), name); assert.strictEqual(n('me'), name.includes('直後') ? 1 : 0, name);
      assert.strictEqual(n('posts'), 31); assert.strictEqual(n('report'), 2); assert.strictEqual(n('gate'), 1);
      res.sheets.forEach(s => s.rows.forEach(r => assert.deepStrictEqual(Object.keys(r), s.cols, s.key + ': 行の列が、定義と同じ')));
    }
  }
});

test('SNS 並べる: ひととおり使った後(フォロー・ブロック・ミュート・反応・通報・判断・消す・やめる・入り直す)も0件。知らせは、決まりどおり残る行だけ', () => {
  const a = snsIn(), who = "'demo-mame'", audit = when => { const res = LINEUP.lineup(a.json(LINEUP.COLLECT)); assert.deepStrictEqual(res.issues, [], when); return res; };
  snsClear(a);
  a.run("flat(0,200,{m:1,n:'おにぎり'});putPost(day(0),'m1','ひる',false,null,'flow');putPost(day(0),'m2','よる',false,null,'page');save()");
  const me = a.run('SNSME.who'), mine = a.run("postId(day(0),'m1')");
  snsCall(a, 'sn_follow', { p_who: 'demo-mame' }); snsCall(a, 'sn_follow', { p_who: 'demo-kome' }); snsCall(a, 'sn_mute', { p_who: 'demo-niku' });
  snsCall(a, 'sn_react', { p_who: 'demo-mame', p_id: 'demo-0', p_gb: 1, p_em: 'love' }); snsCall(a, 'sn_react', { p_who: 'demo-saba', p_id: 'demo-4', p_gb: -1 });
  snsCall(a, 'sn_react', { p_who: me, p_id: mine, p_em: 'sad' }, 'demo-kome'); snsCall(a, 'sn_react', { p_who: me, p_id: mine, p_gb: -1 }, 'demo-saba');
  snsCall(a, 'sn_follow', { p_who: me }, 'demo-kome'); snsCall(a, 'sn_report', { p_who: me, p_id: mine, p_why: 'other' }, 'demo-yasai');
  snsCall(a, 'sn_report', { p_who: 'demo-ama', p_id: 'demo-6', p_why: 'starve' });
  snsCall(a, 'sn_admin_rule', { p_who: me, p_id: mine, p_verdict: 'hide' }); snsCall(a, 'sn_admin_rule', { p_who: me, p_id: mine, p_verdict: 'ok' });
  snsCall(a, 'sn_admin_rule', { p_who: 'demo-kin', p_id: null, p_verdict: 'stop' }); snsCall(a, 'sn_admin_gate', { p_closed: true, p_why: 'こんでいます' });
  let res = audit('使った後');
  const n = k => res.sheets.find(s => s.key === k).rows.length;
  assert.deepStrictEqual(['follow', 'mute', 'react', 'out', 'stop'].map(n), [3, 1, 4, 2, 1]);
  snsCall(a, 'sn_block', { p_who: 'demo-mame' }); res = audit('ブロックの後');
  assert.deepStrictEqual(['follow', 'block', 'react'].map(n), [2, 1, 3], 'ブロックで、たがいのフォローと気持ちの絵が消える');
  a.run("dropDiary(day(0),'m1');save()"); res = audit('日記を消した後');
  assert(res.notes.some(x => x.sheet === 'react' && /ブー/.test(x.msg)) && res.notes.some(x => x.sheet === 'out') && res.notes.some(x => x.sheet === 'report'), '消した日記へのブー・時刻・通報は、知らせに数える');
  a.run("snsTook('sn_leave',snsMock.call('sn_leave',{}))"); res = audit('やめた後');
  assert.deepStrictEqual(['follow', 'mute', 'block'].map(n), [0, 0, 1], 'やめると、フォローとミュートは消え、ブロックは残る');
  snsCall(a, 'sn_admin_gate', { p_closed: false });
  a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'もどった',p_agree:true}))"); audit('入り直した後');
});

test('SNS 並べる: わざと入れた抜け・重複・相手のいない行・一覧に無い鍵・食い違いを、種類ごとに見つける(点検そのものの点検)', () => {
  const base = LINEUP.startSnap()[1][1], me = base.tables.me.who;
  const hit = (name, kind, sheet, change) => { const s = JSON.parse(JSON.stringify(base)); change(s.tables, s);
    const got = LINEUP.lineup(s).issues; assert(got.some(i => i.kind === kind && i.sheet === sheet), `${name}: ${kind}(${sheet})が出ない → ${JSON.stringify(got).slice(0, 300)}`); };
  assert.deepStrictEqual(LINEUP.lineup(base).issues, []);
  hit('名前が空', '抜け', 'people', T => { T.people[0].name = ''; });
  hit('出した時刻が空', '抜け', 'posts', T => { T.posts[0].out = null; });
  hit('gb も em も空', '抜け', 'react', T => { T.react.push([me, 'demo-mame', 'demo-0', null, null, 5]); });
  hit('やめた時刻が空', '抜け', 'me', T => { T.me.state = 'left'; T.people.find(p => p.who === me).state = 'left'; });
  hit('同じ人が2行', '重複', 'people', T => { T.people.push(T.people[0]); });
  hit('同じ日記が2行', '重複', 'posts', T => { T.posts.push(T.posts[0]); });
  hit('同じ欄に2件', '重複', 'posts', T => { T.posts.push({ ...T.posts[0], id: 'demo-99' }); });
  hit('同じフォローが2行', '重複', 'follow', T => { T.follow.push([me, 'demo-mame', 5], [me, 'demo-mame', 6]); });
  hit('同じ反応が2行', '重複', 'react', T => { T.react.push([me, 'demo-mame', 'demo-0', 1, null, 5], [me, 'demo-mame', 'demo-0', null, 'joy', 6]); });
  hit('同じ通報が2行', '重複', 'report', T => { T.report.push(T.report[0]); });
  hit('同じ判断が続けて2つ', '重複', 'ruling', T => { T.ruling.push(['demo-mame', 'demo-0', 'hide', 5], ['demo-mame', 'demo-0', 'hide', 6]); });
  hit('いない人へのフォロー', '相手なし', 'follow', T => { T.follow.push([me, 'demo-inai', 5]); });
  hit('いない人のブロック', '相手なし', 'block', T => { T.block.push(['demo-inai', me, 5]); });
  hit('無い日記への気持ちの絵', '相手なし', 'react', T => { T.react.push([me, 'demo-mame', 'demo-999', null, 'joy', 5]); });
  hit('いない人からの通報', '相手なし', 'report', T => { T.report.push(['demo-inai', 'demo-mame', 'demo-0', 'ad', 5]); });
  hit('いない人への判断', '相手なし', 'ruling', T => { T.ruling.push(['demo-inai', 'x', 'ok', 5]); });
  hit('持ち主のいない日記', '相手なし', 'posts', T => { T.posts.push({ ...T.posts[0], who: 'demo-inai', id: 'demo-98' }); });
  hit('元の日記が無い、自分の日記', '相手なし', 'posts', T => { T.posts.push({ ...T.posts[0], who: me, id: 'post-2026-03-15-m0' }); });
  hit('無い食品の番号', '相手なし', 'posts', T => { T.posts[0].names = T.posts[0].names.slice(1); });
  hit('一覧に無い気持ちの絵', '一覧に無い', 'react', T => { T.react.push([me, 'demo-mame', 'demo-0', null, 'zzz', 5]); });
  hit('一覧に無い理由', '一覧に無い', 'report', T => { T.report[0][3] = 'zzz'; });
  hit('一覧に無い出し方', '一覧に無い', 'posts', T => { T.posts[0].pub = 'all'; });
  hit('一覧に無い状態', '一覧に無い', 'people', T => { T.people[0].state = 'gone'; });
  hit('一覧に無い目的', '一覧に無い', 'people', T => { T.people[0].type.goal = 'zzz'; });
  hit('一覧に無い判断', '一覧に無い', 'ruling', T => { T.ruling.push(['demo-mame', 'demo-0', 'ban', 5]); });
  hit('ブロックした相手とのフォロー', '食い違い', 'follow', T => { T.follow.push([me, 'demo-mame', 5]); T.block.push(['demo-mame', me, 6]); });
  hit('自分あてのミュート', '食い違い', 'mute', T => { T.mute.push([me, me, 5]); });
  hit('止めた印だけがある', '食い違い', 'stop', T => { T.stop.push('demo-mame'); });
  hit('同じ日なのに、記録◯日目がちがう', '食い違い', 'posts', T => { T.posts.push({ ...T.posts[0], id: 'demo-97', slot: 'x', nth: T.posts[0].nth + 1 }); });
  hit('同じ日なのに、印がちがう', '食い違い', 'posts', T => { T.posts.push({ ...T.posts[0], id: 'demo-96', slot: 'x', mark: T.posts[0].mark === '111' ? '110' : '111' }); });
  hit('出し方の印の付いた日記が、表に無い', '抜け', 'posts', (T, s) => { s.notes.push({ id: 'post-2026-03-15-m0', day: '2026-03-15', pub: 'flow' }); });
});

test('SNS 並べる: でたらめ操作(monkey.js --sns)の後の表も0件。行がいちばん多かった時と、終わりの、両方を並べる', () => {
  const m = LINEUP.monkeySnaps(1, 400);
  assert(m.ok, 'でたらめ操作が失敗: ' + m.out.slice(-600));
  assert.strictEqual(m.snaps.length, 2);
  let rows = 0;
  for (const [name, snap] of m.snaps) { const res = LINEUP.lineup(snap); assert.deepStrictEqual(res.issues, [], name); rows += res.sheets.filter(s => ['follow', 'block', 'mute', 'react'].includes(s.key)).reduce((n, s) => n + s.rows.length, 0); }
  assert(rows > 0, 'でたらめ操作で、フォロー・反応の行が1つもできていない(点検が空振り)');
});

test('SNS 並べる: 見本の列と、サーバーの下書きの列の対応表に、食い違いが無い。流れの図の表は、道具が作った物と同じ。CSV は、リポジトリの中に書かない', () => {
  const sql = LINEUP.DRAFTS.map(f => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');
  const base = fs.readFileSync(path.join(__dirname, '..', 'server', 'schema.sql'), 'utf8');   // kr_entry の、前からある列
  assert.deepStrictEqual(LINEUP.mapProblems(sql, base), []);
  assert(LINEUP.sqlColumns(sql).includes('sn_react.em') && LINEUP.sqlColumns(sql).includes('kr_entry.pub_at'), '下書きの列を読めていない');
  assert(LINEUP.mapProblems(sql.replace('  why text not null check', '  reason text not null check'), base).length >= 2, '下書きの列の名前が変わったら、知らせる');
  assert(LINEUP.mapProblems(sql.replace('  entry text not null,\n  gb smallint', '  entry text not null,\n  seen boolean,\n  gb smallint'), base).some(x => x.includes('sn_react.seen')), '下書きに列が増えたら、知らせる');
  const doc = fs.readFileSync(path.join(__dirname, '..', '流れの図.md'), 'utf8');
  assert(doc.includes(LINEUP.mapTable()), '流れの図.md の 10-0b の表が古い(node tests/sns_lineup.js --map の出力を入れ直す)');
  // 見本の表の列は、tables() の行の形と同じ数(列を足したら、SHEETS にも足す)
  const T = snsIn().json('snsMock.tables()'), cols = k => LINEUP.SHEETS.find(s => s.key === k).cols.length;
  assert.deepStrictEqual(Object.keys(T).sort(), LINEUP.SHEETS.map(s => s.key).sort(), '見本の表の一覧');
  assert.deepStrictEqual(Object.keys(T.me), LINEUP.SHEETS.find(s => s.key === 'me').cols.map(c => c.k));
  assert.deepStrictEqual(Object.keys(T.posts[0]), LINEUP.SHEETS.find(s => s.key === 'posts').cols.map(c => c.k));
  assert.deepStrictEqual(Object.keys(T.gate), LINEUP.SHEETS.find(s => s.key === 'gate').cols.map(c => c.k));
  assert.strictEqual(T.report[0].length, cols('report')); assert.strictEqual(T.ruling[0].length, cols('ruling'));
  // 点検の SQL は、読むだけ(下書きの「並べて確かめる点検」の中に、書きかえる文が無い)
  const own = fs.readFileSync(path.join(__dirname, '..', 'server', 'draft_sns.sql'), 'utf8'), audit = own.slice(own.indexOf('-- 並べて確かめる点検'));
  assert(audit.length > 2000 && !/\b(insert|update|delete|drop|alter|truncate|create|grant)\b/i.test(audit.replace(/--.*$/gm, '')), '点検の SQL に、書きかえる文がある');
  const inList = col => (audit.match(new RegExp(col + " not in \\(([^)]*)\\)")) || ['', ''])[1].replace(/'/g, '').split(',');
  const app = snsIn();
  assert.deepStrictEqual(inList('em'), app.json('SNSFEELS.map(x=>x[0])'), '点検の SQL の気持ちの絵の一覧が、アプリとちがう');
  assert.deepStrictEqual(inList('why'), app.json('SNSWHYS.map(x=>x[0])'), '点検の SQL の理由の一覧が、アプリとちがう');
  for (const tb of ['sn_member', 'sn_out', 'sn_follow', 'sn_block', 'sn_mute', 'sn_react', 'sn_report', 'sn_ruling', 'sn_gate', 'sn_photo', 'kr_entry']) assert(audit.includes('public.' + tb), '点検の SQL が見ていない表: ' + tb);
  const csv = LINEUP.toCsv(LINEUP.lineup(snsIn().json(LINEUP.COLLECT)));
  assert(csv.all.startsWith('\ufeff') && LINEUP.SHEETS.every(s => csv.all.includes('\r\n' + s.key + ',') || csv.all.startsWith('\ufeff' + s.key + ',')), 'CSV に全部の表');
  assert.throws(() => LINEUP.writeCsv(LINEUP.lineup(snsIn().json(LINEUP.COLLECT)), path.join(__dirname, 'fixtures'), 'x'), /リポジトリの外/);
});

test('記録の日数: 「◯/◯日 記録」は、数え始めた日から今日までのうち、食事を記録した日。今日は入れるまで分母に入れない。おやすみは引く。設定の「今日から数え直す」', () => {
  const a = load({ guide: 1 }), sp = () => a.json('(r=>[r.got,r.of,r.run])(recStats())'), sum = () => { a.run("tab='today';render()"); a.click('crown'); const x = plain((a.sheet().match(/<p class="recsum">.*?<\/p>/) || [''])[0]); a.run('closeSheet()'); return x; };
  // 9日前から、きのうまでの9日のうち、7日に記録(5日前と2日前は無し)。今日は、まだ
  a.run("S.days={};for(const k of [9,8,7,6,4,3,1])food(k,vec({kcal:300}),{m:0})");
  assert.deepStrictEqual(sp(), [7, 9, 1], '今日は、記録を入れるまで分母に入れない'); assert.strictEqual(sum(), '7/9日記録記録7回', '連続は 3日から');
  // おやすみの日は、分母から引く。おやすみの日に記録があれば、分子にも分母にも入れる
  a.run("note(5,{id:'rest-'+day(5),rest:true})"); assert.deepStrictEqual(sp(), [7, 8, 1]);
  a.run("note(4,{id:'rest-'+day(4),rest:true})"); assert.deepStrictEqual(sp(), [7, 8, 1]);
  // 今日1品入れる → 分子・分母が1ずつ増える。連続は、きのう・今日の2日(2日前は穴)
  a.run("food(0,vec({kcal:100}),{m:3})"); assert.deepStrictEqual(sp(), [8, 9, 2]);
  // 2日前を、おやすみにする → 連続は、穴を飛ばしてつながる(4・3・1・0 と、その前の 9〜6 も、5日前のおやすみを飛ばして)
  a.run("note(2,{id:'rest-'+day(2),rest:true})"); assert.deepStrictEqual(sp(), [8, 8, 8]); assert.strictEqual(sum(), '8/8日記録8日つづけて記録記録8回');
  // 数え直す:確かめの窓で「はい」を押すまで、変わらない。記録・星・記録◯日目は、そのまま
  const stars = a.run('starSum()'), nth = a.run('recNth(TODAY())'), days = a.run('JSON.stringify(S.days)');
  realDlg(a); a.run("tab='settings';openG.add('setview');render()"); assert(a.view().includes('data-act="recfrom"') && !a.view().includes('data-act="recfromoff"'));
  a.click('recfrom'); assert.strictEqual(a.run('S.recFrom'), null, '窓を閉じただけでは変わらない'); a.click('dlgno');
  a.click('recfrom'); a.click('dlgok');
  assert.strictEqual(a.run('S.recFrom===TODAY()'), true); assert.deepStrictEqual(sp(), [1, 1, 1]);
  assert.deepStrictEqual([a.run('starSum()'), a.run('recNth(TODAY())'), a.run('JSON.stringify(S.days)')], [stars, nth, days], '記録・星・記録◯日目は変わらない');
  assert.strictEqual(a.json('settingsOut()').recFrom, a.run('TODAY()'), '2台で同じ数になるように、クラウドに送る');
  assert(a.view().includes('data-act="recfromoff"') && plain(a.view()).includes('から数えています'));
  // 元にもどす → 前の数
  a.click('recfromoff'); assert.strictEqual(a.run('S.recFrom'), null); assert.deepStrictEqual(sp(), [8, 8, 8]); assert.strictEqual(a.json('settingsOut()').recFrom, null);
  // 先の日付・最初の記録より前の日付・形のちがう物は、見ない(今までどおり、最初の記録の日から)
  for (const v of ['day(-3)', 'day(30)', "'2026-13-40'", "'<b>'", '5']) { a.run(`S.recFrom=${v}`); assert.deepStrictEqual(sp(), [8, 8, 8], v); }
  assert.deepStrictEqual(a.json("['2026-13-40','<b>',5,{},undefined].map(v=>SETTINGS.recFrom.clean(v)??'x')"), ['x', 'x', 'x', 'x', 'x'], '壊れた値は持ちこまない'); assert.strictEqual(a.run("SETTINGS.recFrom.clean('2026-12-01')"), '2026-12-01'); assert.strictEqual(a.run('SETTINGS.recFrom.clean(null)'), null);
  // 途中の日から数える
  a.run('S.recFrom=day(3)'); assert.deepStrictEqual(sp(), [3, 3, 3]); a.run('S.recFrom=null');
  // 分子は、分母をこえない。連続も、分子をこえない(でたらめな200日ぶん)
  a.run("S.days={};let z=7;const rnd=n=>(z=z*1103515245+12345&0x7fffffff)%n;for(let k=200;k>=0;k--){const w=rnd(4);if(w<2)food(k,vec({kcal:300}),{m:rnd(4)});if(rnd(5)===0)note(k,{id:'rest-'+day(k),rest:true});if(rnd(6)===0)exr(k,50,{})}");
  for (const f of ['null', 'day(150)', 'day(40)', 'day(0)']) { a.run(`S.recFrom=${f}`); const [g, o, r] = sp(); assert(g <= o && r <= g && g >= 0, `${f}: ${g}/${o} ${r}`); }
  // 保存の記録に、数を持たない
  assert(!/"(got|of|run|nth)"/.test(a.run('JSON.stringify(S)')));
});

/* ===== 点検の指摘の直し(2026-12-29。ONLY='点検の直し' node tests/run.js) ===== */
test('点検の直し: ヘルスケアの1日の合計(hkauto)は、運動に数えない(その日の印・記録した回数・使い始めの日・ごほうびの段)', () => {
  const a = cheerApp(); a.run("S.hkAuto=true;S.hk={[T]:{kcal:210,steps:5000},[shift(T,-30)]:{kcal:50,steps:900}};hkSync();render()");
  assert(a.run('getDay(T).ex.length===1&&isHk(getDay(T).ex[0])&&S.days[shift(T,-30)].ex.length===1'), 'ヘルスケアの分が、運動の所に入っている');
  assert.deepStrictEqual(a.json('recStats()'), { days: 0, since: 0, got: 0, of: 0, run: 0, times: 0, mark: '000' }, 'ヘルスケアの記録だけの人は、まだ使い始めていない');
  a.run('fd(0);fd(1);fd(2)');
  assert.strictEqual(a.run('dayStep(T)'), 2, '3食だけなら「3食そろった」');
  assert.deepStrictEqual(a.json('recStats()'), { days: 1, since: 1, got: 1, of: 1, run: 1, times: 3, mark: '111' });
  assert.deepStrictEqual(a.json('gots.map(x=>x.slice(0,3))'), ['1:0', '1:1', '2:2'], 'ごほうびは 2段目(3段目へ飛ばない)');
  // 押して入れた分(hkadd)も同じ記録(hkauto-日付)。運動には数えない
  const b = cheerApp(); b.run("S.hk={[T]:{kcal:210,steps:5000}};fd(0);fd(1);fd(2)"); b.click('hkadd');
  assert(b.run('getDay(T).ex.some(isHk)') && b.run('dayStep(T)') === 2 && b.run('recStats().times') === 3);
  // 自分で運動を入れたら、3段目。回数も1つ増える(ヘルスケアの分は増やさない)
  a.run('S.hkAuto=false;xd()'); assert.strictEqual(a.run('dayStep(T)'), 3); assert.strictEqual(a.run('recStats().times'), 4);
  assert(/^3::x:/.test(a.json('gots')[3]));
  // みんなの日記のカードの星は、運動を見ない(食事の星だけ)。下書きの _sn_mark も、運動の行を読まない
  assert.strictEqual(APPSRC.split('exOwn(').length - 1, 3, '運動を数える所は、dayStep と recStats だけ');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'server', 'draft_sns.sql'), 'utf8'), mk = sql.slice(sql.indexOf('function public._sn_mark'), sql.indexOf('function public._sn_nth'));
  assert(/returns text/.test(mk) && !/kind = 'ex'/.test(mk) && /function public\._sn_logged/.test(mk), '下書きの _sn_mark は、朝・昼・夕の3字。運動は星にしない');
  assert.strictEqual(a.run("hkId('x')"), 'hkauto-x');
});
test('点検の直し: 自分で終わった聞き手は micOld に残さない(次のマイクを、途中で止めて始め直さない)', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(2)'); a.run(MICFAKE); a.run('prep()');
  const redo = () => a.run('T.filter(x=>x[1]===LIMITS.micRedoMs).length');
  // (1) 聞いている間に、アプリを後ろへ回した
  a.click('mic', { for: 'q' }); a.run('document.hidden=true;end(SRs[0])');
  assert.strictEqual(a.run('mic'), null); assert.strictEqual(a.run('micOld'), null, '終わった聞き手を置かない');
  a.run('document.hidden=false;T=[]'); a.click('mic', { for: 'q' });
  assert.strictEqual(redo(), 0, '始め直しの時計を立てない'); a.run('runT(LIMITS.micRedoMs);runT(LIMITS.micEndMs)');
  assert.strictEqual(a.run('SRs.length'), 2); assert.strictEqual(a.json('SRs[1].calls').join(), 'start', '聞いている最中の物を止めない');
  assert.strictEqual(a.run("hear('枝豆')"), true); assert.strictEqual(a.run("$('#q').value"), '枝豆');
  // (2) すぐ終わるのが3回続いて、キーボードの案内へ
  a.click('mic', { for: 'q' }); a.run('end(SRs[1]);T=[]'); a.click('mic', { for: 'q' }); a.run('end(SRs[2]);end(SRs[2]);end(SRs[2])');
  assert.strictEqual(a.run('mic'), null); assert.strictEqual(a.run('micOld'), null);
  a.run('T=[]'); a.click('mic', { for: 'q' }); assert.strictEqual(redo(), 0);
  // (3) 1分 何も聞こえずに止まった
  a.run('Date.now=()=>' + (NOW + 61000) + ';end(SRs[3])'); assert.strictEqual(a.run('mic'), null); assert.strictEqual(a.run('micOld'), null);
  assert.strictEqual(a.run('said[said.length-1]'), a.run("t('mic.nothing')"));
  // 自分で止めた時(まだ終わっていない)は、前のとおり micOld に置く
  a.run('T=[]'); a.click('mic', { for: 'q' }); a.click('mic', { for: 'q' }); assert(a.run('micOld===SRs[4]')); a.click('mic', { for: 'q' }); assert.strictEqual(redo(), 1);
  // 始め直した聞き手(onend → start)は、また「聞いている」物。止めたら micOld に置く
  const b = load({ guide: 1 }); b.run('foodSheet(2)'); b.run(MICFAKE); b.run('prep()');
  b.click('mic', { for: 'q' }); b.run("hear('あ');Date.now=()=>" + (NOW + 5000) + ";end(SRs[0])"); assert(b.run('mic===SRs[0]') && b.json('SRs[0].calls').join() === 'start,start');
  b.click('mic', { for: 'q' }); assert(b.run('micOld===SRs[0]'));
});
test('点検の直し: ほかの画面で立ったごほうびの印が残っていても、貼りつけたAIの記録・読みこみ・ほかのタブの保存の分は、ほめない', () => {
  // 貼りつけたAIの記録(aiadd)
  const a = cheerApp(); a.run("tab='history';render();copyFood(E,0)");
  a.run("ai={date:T,foods:[{n:'ごはん',g:150,m:1,v:[250]},{n:'魚',g:80,m:2,v:[150]}],ex:[{n:'歩く',mets:null,min:null,kcal:50}]}"); a.click('aiadd');
  assert.strictEqual(a.run('dayStep(T)'), 3); assert.deepStrictEqual(a.json('gots'), ['1:0:m0'], '手で入れた朝食だけ(3段目を出さない)');
  // ファイルの読みこみ
  const imp = (x, o) => { x.put({ FileReader: class { readAsText(f) { this.result = f.text; this.onload(); } } }); x.change({ id: 'imp', files: [{ text: JSON.stringify(o) }], value: '' }); };
  const full = cheerApp(); full.run('raw(0);raw(1);raw(2);save()'); const out = JSON.parse(full.store['karada.v1']);
  const b = cheerApp(); b.run("tab='history';render();copyFood(E,0);save()"); imp(b, out); b.run("tab='today';render()");
  assert.strictEqual(b.run('dayStep(T)'), 2, '読みこみの後'); assert.deepStrictEqual(b.json('gots'), ['1:0:m0'], '読みこみで入った昼・夕は、ほめない(手で入れた朝食の1段目だけ。2段目を出さない)');
  // ほかのタブでの保存(storage)
  const c = cheerApp(); c.run("tab='history';render();copyFood(E,0);save()"); const mine = JSON.parse(c.store['karada.v1']);
  mine.days[c.run('T')].foods.push({ id: 'o1', n: '卵', g: 50, m: 1, v: [70] }, { id: 'o2', n: '卵', g: 50, m: 2, v: [70] });
  c.handlers.storage.forEach(f => f({ key: 'karada.v1', newValue: JSON.stringify(mine) })); c.run("tab='today';render()");
  assert.strictEqual(c.run('dayStep(T)'), 2, 'ほかのタブの保存の後'); assert.deepStrictEqual(c.json('gots'), ['1:0:m0'], 'この端末で手で入れた朝食だけ');
  // 手で入れた時は、前のとおり(ほかの画面で3食を入れて戻ったら、2段目)
  const d = cheerApp(); d.run("tab='history';render();copyFood(E,0);copyFood(E,1);copyFood(E,2);tab='today';render()"); assert.deepStrictEqual(d.json('gots.map(x=>x.slice(0,1))'), ['2']);
});
test('点検の直し: 見本の人の今日の星は、まだ来ていない食事に付けない(昼食は正午から、夕食は夕食の日記が出てから)。出し方の説明に、その日の星。説明の帯は文だけ', async () => {
  const at = (h, m) => { const T = new Date(2026, 2, 15, h, m).getTime(), a = snsIn({});
    a.put({ Date: class extends Date { constructor(...x) { if (x.length) super(...x); else super(T); } static now() { return T; } } }); return a; };
  for (const [h, m] of [[7, 30], [12, 30], [18, 0], [19, 0], [23, 50]]) {
    const a = at(h, m), today = a.run('TODAY()'), P = a.json('snsMock.tables().posts').filter(e => e.who.startsWith('demo-'));
    const sup = new Set(P.filter(e => e.day === today && e.slot === 'm2').map(e => e.who)), tag = h + ':' + m;
    assert(P.some(e => e.day === today), tag); assert(P.every(e => /^[01]{3}$/.test(e.mark)), tag);
    assert.deepStrictEqual(P.filter(e => e.day === today && !sup.has(e.who) && e.mark[2] === '1').map(e => e.id), [], tag + ' 夕食の日記の前に、夕食の星');
    assert.deepStrictEqual(P.filter(e => e.day === today && h < 12 && e.mark[1] === '1').map(e => e.id), [], tag + ' 正午の前に、昼食の星');
    const by = {}; P.forEach(e => (by[e.who + e.day] || (by[e.who + e.day] = new Set())).add(e.mark)); assert(Object.values(by).every(x => x.size === 1), tag + ' 印は、人と日で1つ');
    assert.deepStrictEqual(a.json(LINEUP.COLLECT) && LINEUP.problems(a.json(LINEUP.COLLECT)), [], tag);
  }
  const am = at(7, 30).json('snsMock.tables().posts'), pm = at(19, 0).json('snsMock.tables().posts'), of = (L, id) => L.find(e => e.id === id);
  assert.strictEqual(of(am, 'demo-2').mark, '100', '朝の運動のカードは、朝食の星だけ');
  assert.strictEqual(of(am, 'demo-3').mark, '111', '前の日にずれた昼食は、終わった日の星');
  assert.strictEqual(of(pm, 'demo-30').mark, '111', '夕食の日記が出た後は、定義の星');
  assert.strictEqual(of(at(12, 30).json('snsMock.tables().posts'), 'demo-2').mark, '110', '正午を過ぎたら、昼食の星まで');
  // 出し方の説明
  const a = await snsOpen({}); assert(/その日の星/.test(tx(a, 'sns.pub.what')) && !/運動/.test(tx(a, 'sns.pub.what')) && /day’s stars/.test(a.run("t('sns.pub.what',{},'en')")));
  // 説明の帯は文だけ(絵の一覧は、参加の説明だけ)
  const v = snsView(a), list = a.run('snsFeelList()'); assert(v.includes('rhint snshint">') && !v.includes(list) && !v.includes('snsfl'));
  assert.strictEqual(APPSRC.split('snsFeelList()').length - 1, 1, '一覧を出すのは、参加の説明の1か所');
});

/* ===== 見た目の小さい直し(2026-12-29。版121。ONLY='見た目の直し' node tests/run.js) ===== */
test('見た目の直し: 同じ人の同じ日のカードが続く時、「記録◯日目」とその日の星は1回だけ(人のページは日付の横、流れは1枚目)。部品は1つ', async () => {
  const a = snsIn({}); snsClear(a);
  a.run("S.days={};for(const m of [0,1,2])food(0,vec({kcal:300}),{m});putPost(day(0),'m0','あさの分',false,null,'flow');putPost(day(0),'m1','ひるの分',false,null,'flow');putPost(day(0),'m2','よるの分',false,null,'flow')");
  a.run("tab='sns'"); a.view(); await tick();
  const L = a.json('snsV.items'), i0 = L.findIndex(e => e.mine); assert.strictEqual(L.filter(e => e.mine).length, 3);
  assert(i0 >= 0 && L.slice(i0, i0 + 3).every(e => e.mine), '自分の3件が、続けて並ぶ');
  const has = c => c.includes('class="snsrec"'), cards = () => snsView(a).split('<article').slice(1);
  assert.strictEqual(cards().length, L.length);
  assert.deepStrictEqual(cards().slice(i0, i0 + 3).map(has), [true, false, false], '流れ:1枚目だけ');
  assert(cards().every((c, i) => has(c) === !(i > 0 && L[i - 1].who === L[i].who && L[i - 1].day === L[i].day)), '流れ:ほかのカードは、今までどおり一番上に出る');
  // 人のページ:日付の見出しの横に1回。カードの中には出さない
  a.click('snspage'); await tick(); const pv = snsView(a), P = a.json('snsV.page');
  assert(P.person.me && P.items.length === 3);
  const heads = pv.match(/<div class="snsdayh">.*?<\/div>/g) || [];
  assert.strictEqual(heads.length, 1); assert(plain(heads[0]).includes('記録1日目') && plain(heads[0]).includes('3食そろった') && heads[0].includes('class="snsday"'), heads[0]);
  assert(pv.split('<article').slice(1).length === 3 && !pv.split('<article').slice(1).some(c => has(c.split('</article>')[0])), 'カードの中には出さない');
  assert.strictEqual((pv.match(/class="snsrec"/g) || []).length, 1, '同じ事を2回言わない');
  // 部品は今ある物(nthTag・markTag)を、1か所(snsRec)から使う
  assert.strictEqual(APPSRC.split('class="snsrec"').length - 1, 1, '「記録◯日目」の行を作る所は1か所');
  assert(/const snsRec=e=>\{const r=nthTag\(e\.nth\)\+markTag\(e\.mark\)/.test(APPSRC)); assert.strictEqual(APPSRC.split('starRow(').length - 1, 3, '星3つの列を描く所は、日付の列(7日・カレンダーの帯)と markTag だけ');
  // 見本の人:上のカードが細い行(ブー)になったら、下のカードに出す。元に戻すと、また1回だけ
  const T = new Date(2026, 2, 15, 20, 30).getTime(), b = snsIn({});
  b.put({ Date: class extends Date { constructor(...x) { if (x.length) super(...x); else super(T); } static now() { return T; } } });
  b.run("tab='sns'"); b.view(); await tick();
  const pair = () => { const M = b.json('snsV.items'); return [M, M.findIndex((e, i) => i > 0 && !e.mine && !M[i - 1].mine && M[i - 1].who === e.who && M[i - 1].day === e.day)]; };
  for (let k = 0; k < 6 && pair()[1] < 0 && b.run('!!snsV.next'); k++) { b.click('snsmore'); await tick(); }
  const [M, j] = pair(); assert(j > 0, '見本に、同じ人の同じ日が続く所がある');
  const bc = () => snsView(b).split(/<(?:article|div) class="card snsc/).slice(1), up = M[j - 1];
  assert.deepStrictEqual([has(bc()[j - 1]), has(bc()[j])], [true, false]);
  b.click('snsgb', { who: up.who, id: up.id, v: '-1' }); await tick();
  assert(/^[^>]*booed/.test(bc()[j - 1]) && has(bc()[j]), '上がうすくなったら、下のカードに出す');
  b.click('snsgb', { who: up.who, id: up.id, v: '-1' }); await tick();
  assert.deepStrictEqual([has(bc()[j - 1]), has(bc()[j])], [true, false], '元に戻すと、また1枚目だけ');
});

/* --- Twitter にそろえた仕組み(阿部さん 2026-12-30) --- */
test('SNS 公開: 確かめ待ちは切(初めの値)。参加したばかりでも、書いた日記がすぐ全員のタイムラインに出て、保存の後に、どこに出たかを一言出す', () => {
  const a = snsIn({}), me = a.run('SNSME.who');
  assert.strictEqual(a.json('LIMITS.snsReview'), 0); assert.strictEqual(snsCall(a, 'sn_me').cleared, true);
  a.run("globalThis.said=[];snsSay=x=>said.push(x)");
  a.run("postSheet('m1')"); a.$('#ptx').value = 'ひる'; a.click('psave');
  assert(snsAll(a, 'all', false, 'demo-mame').some(e => e.who === me && e.text === 'ひる'), 'すぐ出る');
  a.run("postSheet('m2')"); a.$('#ptx').value = 'よる'; a.click('pubsel', { v: '' }); a.click('pubsel', { v: 'flow' }); a.click('pubsel', { v: '' }); a.click('psave');
  assert.strictEqual(a.run("postOf(TODAY(),'m2').pub"), undefined);
  a.run('chatSheet()'); a.$('#ctx').value = 'ざつだん'; a.click('csave');
  assert.deepStrictEqual(a.json('said'), ['flow', 'private', 'flow'].map(k => tx(a, 'sns.said.' + k)));
  const off = load({ guide: 1 }); off.run("globalThis.said=[];snsSay=x=>said.push(x);postSheet('m1')"); off.$('#ptx').value = 'ひる'; off.click('psave');
  assert.deepStrictEqual(off.json('said'), ['保存しました。'], '参加していない人にも、保存した事だけは言う(出し先は言わない)');
});

test('SNS 公開: 出した後に、食事の箱とカードの「…」から「非公開にする/公開する」。自分のプロフィールには非公開の日記も出る', async () => {
  const a = await snsOpen({}), me = a.run('SNSME.who'), id = a.run("postId(TODAY(),'m0')");
  a.run("food(0,vec({kcal:300}),{m:0,n:'バナナ'});putPost(TODAY(),'m0','あさ',false,null,'flow');tab='today'");
  const others = () => snsAll(a, 'all', false, 'demo-mame').some(e => e.who === me && e.id === id);
  let v = a.view(); assert(v.includes('data-act="snspub"') && v.includes(tx(a, 'sns.pub.toPrivate')) && others());
  assert(v.includes(`data-id="${id}" data-to=""`), 'ボタンは「したい状態」を持つ');
  a.click('snspub', { day: a.run('TODAY()'), id, to: '' }); v = a.view();
  assert(!others() && a.run("pubOf(postOf(TODAY(),'m0'))") === '' && v.includes(`<span class="pubtag private">${tx(a, 'sns.pub.none')}</span>`) && v.includes(tx(a, 'sns.pub.toPublic')));
  a.click('tab', { v: 'sns' }); await tick(); a.click('snspage', {}); await tick();
  assert(snsView(a).includes('あさ') && snsView(a).includes(`<span class="pubtag private">${tx(a, 'sns.pub.none')}</span>`), '自分のプロフィールには出る');
  a.click('snsmenu', { who: me, id }); assert(a.sheet().includes(tx(a, 'sns.pub.toPublic')) && a.sheet().includes('data-act="snspub"'), '自分のカードの「…」');
  a.click('snspub', { day: a.run('TODAY()'), id, to: '' }); await tick(); assert(!others(), '画面が古いまま「非公開にする」を押しても、公開にはならない');
  a.click('snspub', { day: a.run('TODAY()'), id, to: 'flow' }); await tick(); if (!others()) a.click('snspubgo', { day: a.run('TODAY()'), id }); a.click('snspub', { day: a.run('TODAY()'), id, to: 'flow' }); await tick(); assert(others() && snsView(a).includes(tx(a, 'sns.state.out')));
  const off = load({ guide: 1 }); off.run("food(0,vec({kcal:300}),{m:0});putPost(TODAY(),'m0','あさ',false,null)");
  assert(!off.view().includes('data-act="snspub"') && !off.view().includes('pubtag'), '参加していない人の画面は、前のまま');
});

test('SNS 公開: ひとことも写真も無くても、参加中の人は記録がある欄の日記を保存できる(名前と星だけのカード)。記録が無くなったら並べない', () => {
  const a = snsIn({}), me = a.run('SNSME.who');
  a.run("food(0,vec({kcal:300}),{m:0,id:'f1',n:'バナナ'});postSheet('m0')"); a.click('psave');
  const card = () => snsAll(a, 'all', false, 'demo-mame').find(e => e.who === me);
  assert.deepStrictEqual([card().text, card().photo, card().names], ['', null, ['バナナ']]);
  assert(!a.view().includes('class="pline"'), '中身の無い日記に、空の行は出さない');
  a.run("delRecs(TODAY(),[{key:'foods',id:'f1'}])");
  assert.strictEqual(card(), undefined, '食べ物を消すと、空の日記はタイムラインから消える'); assert(!a.view().includes('data-act="snspub"'));
  a.run("closeSheet();postSheet('m2')"); a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m2')"), undefined, '記録の無い欄は、今までどおり断る');
  const off = load({ guide: 1 }); off.run("food(0,vec({kcal:300}),{m:0});postSheet('m0')"); off.click('psave');
  assert.strictEqual(off.run("postOf(TODAY(),'m0')"), undefined, '参加していない人は、今までどおり');
});

test('SNS 公開: 「食事を入れたら公開する」。参加の画面で選ぶ。今日の食事の1品目で出る。非公開にした物は戻さない。参加していない人・非公開の人・前の日には出さない', async () => {
  const j = load({ guide: 1, snsTry: true }); j.run("tab='sns';snsV.name='なまえ'"); j.view(); await tick(); j.run('snsStep(SNSSTEPS)');
  const v = j.view(); assert(v.includes(tx(j, 'sns.auto.what')) && v.includes('data-act="snsjauto"') && /data-v="0" aria-pressed="true"/.test(v), '何が出るかを書いて、選ぶ(初めは「自分で選んで公開する」。版259)');
  { const f = snsIn({}); f.run("tab='sns';render()"); await tick(); f.run('render()'); const h = f.view(); assert(h.includes(tx(f, 'sns.auto.brief')) && h.includes('class="snsaw"') && h.includes(tx(f, 'sns.auto.what')), '流れの上の箱:要点だけ見せて、全文は「くわしく」の中に残す'); assert(/量・カロリー・体重は出ません/.test(tx(f, 'sns.auto.brief')) && !v.includes('class="snsaw"'), '参加の画面は、たたまずに全文'); }
  assert(/後から足した物/.test(tx(j, 'sns.auto.what')) && /量・カロリー・体重・写真は出ません/.test(tx(j, 'sns.auto.what')));
  j.run('snsV.agree=true;snsJoin()'); await tick(); await tick(); assert.deepStrictEqual(j.json('[S.snsAuto,S.snsPriv]'), [false, false]);
  const a = snsIn({}), me = a.run('SNSME.who'), add = m => a.run(`copyFood({n:'バナナ',g:100,v:vec({kcal:90})},${m})`), posts = () => a.json("diaryNotes(TODAY()).filter(n=>n.post).map(n=>[n.post,n.pub||''])");
  add(0); assert.deepStrictEqual(posts(), [], 'まだ選んでいない人には出さない');
  a.run("tab='sns'"); a.view(); await tick(); assert(snsView(a).includes('data-act="snsautoset"'), 'タイムラインで1回だけ聞く');
  a.click('snsautoset', { v: '1' }); assert.strictEqual(a.run('S.snsAuto'), true); assert(!snsView(a).includes('data-act="snsautoset"'));
  add(1); assert.deepStrictEqual(posts(), [['m1', 'flow']]);
  assert.strictEqual(a.run('popId===getDay(TODAY()).foods[getDay(TODAY()).foods.length-1].id'), true, '足した行の印は、食べ物のまま');
  assert(snsAll(a, 'all', false, 'demo-mame').some(e => e.who === me && e.slot === 'm1' && e.text === '' && e.names.join() === 'バナナ'));
  add(1); assert.strictEqual(posts().length, 1, '2品目では増えない');
  a.run("pubToggle(TODAY(),postId(TODAY(),'m1'))"); add(1); assert.deepStrictEqual(posts(), [['m1', '']], '非公開にした物は戻さない');
  add(0); assert.deepStrictEqual(posts(), [['m1', '']], '前からある食事の2品目では作らない');
  a.run('S.snsPriv=true'); add(2); assert.strictEqual(posts().length, 1, '設定が非公開なら出さない');
  a.run('S.snsPriv=false;cur=shift(TODAY(),-1)'); add(3); assert.deepStrictEqual(a.json("diaryNotes(cur).filter(n=>n.post)"), [], '前の日には出さない');
  const off = load({ guide: 1 }); off.run("S.snsAuto=true;copyFood({n:'バナナ',g:100,v:vec({kcal:90})},0)"); assert.deepStrictEqual(off.json("diaryNotes(TODAY())"), [], '参加していない人');
});

test('SNS 公開: 「みんな」の右下の「日記を書く」。参加中の人にだけ出て、どれに書くかを選ぶと同じ窓が開く', async () => {
  const a = await snsOpen({});
  assert(snsView(a).includes('data-act="snswrite"') && snsView(a).includes(tx(a, 'diary.write')));
  a.click('snswrite'); let sh = a.sheet();
  for (const k of ['m0', 'm1', 'm2', 'm3', 'chat']) assert(sh.includes(`data-act="snspick" data-k="${k}"`), k);
  assert(sh.includes(tx(a, 'sns.write.exMore')));
  a.click('snspick', { k: 'm2' }); assert(a.sheet().includes('id="ptx"') && a.run('pd.key+"/"+pd.day') === 'm2/' + a.run('TODAY()'));
  a.run("closeSheet();exr(0,100,{id:'e1',n:'さんぽ'})"); a.click('snswrite'); assert(a.sheet().includes('data-k="x:e1"'));
  a.click('snspick', { k: 'chat' }); assert(a.sheet().includes('id="ctx"'));
  const j = load({ guide: 1, snsTry: true }); j.run("tab='sns'"); j.view(); await tick(); assert(!snsView(j).includes('data-act="snswrite"'), '参加前は出さない');
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert(/--beige:#[0-9A-Fa-f]{6};/.test(css) && /\.snsfab\{[^}]*width:68px;height:68px[^}]*background:var\(--beige\)/.test(css));
});

test('SNS 公開の設定: 非公開・「入れたら公開」は同期する設定。画像の窓は「保存する・送る」', async () => {
  const a = await snsOpen({}); a.click('snscfg'); await tick();
  assert(a.sheet().includes('data-act="snsvis"') && a.sheet().includes('data-act="snsautoset"'));
  a.click('snsvis', { v: '1' }); assert.strictEqual(a.run('S.snsPriv'), true); assert.strictEqual(a.json('settingsOut()').snsPriv, true);
  a.click('snsvis', { v: '0' }); assert.strictEqual(a.json('settingsOut()').snsPriv, false, 'false も書き残して、ほかの端末に届ける');
  assert.strictEqual(tx(a, 'card.share'), '保存する・送る'); assert(/写真に保存/.test(tx(a, 'card.shareHint')) && !/どこにも送りません/.test(tx(a, 'card.note', { day: 'x' })));
});

/* ===== 見直し2周目(みんなの日記)の小さい直し。紙は 調査/見直し2周目_みんなの日記_1230.md の 4-1 ===== */
test('見直し2 小1・小3・小4・小5: 日記を書く窓。出すボタンは下の1つで「みんなに出す/自分だけに保存する」。切りかえは、ひとことのすぐ下(写真より上)。写真の説明は1つ。うすい字の例', () => {
  const a = snsIn({}); a.run("food(0,vec({kcal:300}),{m:1,n:'おにぎり'});postSheet('m1')"); let sh = a.sheet();
  assert(sh.includes(`<button class="go f" id="pubgo" data-act="psave" data-solo>${tx(a, 'sns.pub.go')}</button>`), '公開の時は「みんなに出す」');
  assert.strictEqual((sh.match(/data-act="psave"/g) || []).length, 1); assert(!sh.includes(`>${tx(a, 'common.save')}<`), '「保存する」とは書かない');
  a.click('pubsel', { v: '' }); assert.strictEqual(a.$('#pubgo').textContent, tx(a, 'sns.pub.goPrivate'), '非公開を入れたら「自分だけに保存する」');
  a.click('pubsel', { v: 'flow' }); assert.strictEqual(a.$('#pubgo').textContent, tx(a, 'sns.pub.go'));
  assert.strictEqual(tx(a, 'sns.pub.go'), 'タイムラインでみんなに公開する'); assert.strictEqual(tx(a, 'sns.pub.goPrivate'), '自分だけに見えるように保存する');
  // 上の写し(見出しの横の #hgo)は、参加中の人の日記の窓では出さない(data-solo のボタンを写さない)
  assert(APPSRC.includes('goBtns().find(b=>b.dataset.solo===undefined)'));
  // 小3:ひとことの欄 → 切りかえと説明 → 写真
  assert(sh.indexOf('id="ptx"') < sh.indexOf('id="pubbox"') && sh.indexOf('id="pubbox"') < sh.indexOf('id="phbox"'), '切りかえは、ひとことのすぐ下(写真より上)');
  // 小4:写真の説明は1つ。出した日記の写真は人に見える(返事の photo。カードが出す)ので、「出るのは」の並びの「写真」は残す
  assert(sh.includes(tx(a, 'sns.photo.note')) && !sh.includes(tx(a, 'diary.photo.local')), '参加中の人には「この端末の中だけ」と言い切らない');
  assert(/この端末の中だけに残ります/.test(tx(a, 'sns.photo.note')) && /写真は出ません/.test(tx(a, 'sns.pub.what')), '写真を送る仕組みは、まだ無い。出るとは書かない');
  // 小5:うすい字の例(食事の日記だけ)
  assert(sh.includes(`placeholder="${tx(a, 'sns.write.ph')}"`)); assert.strictEqual(tx(a, 'sns.write.ph'), '例:おでんの大根がしみていました');
  a.run("closeSheet();exr(0,100,{id:'e1',n:'さんぽ'});postSheet('x:e1')"); assert(!a.sheet().includes('placeholder=') && a.sheet().includes(`<button class="go m" id="pubgo" data-act="psave" data-solo>`), '運動の日記には、おでんの例を出さない');
  a.run('closeSheet();chatSheet()'); sh = a.sheet(); assert(sh.includes(`<button class="go f" id="pubgo" data-act="csave" data-solo>${tx(a, 'sns.pub.go')}</button>`) && !sh.includes('placeholder='), '雑談も同じボタン');
  a.run("S.snsPriv=true;closeSheet();postSheet('m1')"); assert(a.sheet().includes(`data-solo>${tx(a, 'sns.pub.goPrivate')}</button>`), '設定が非公開なら、はじめから「自分だけに保存する」');
  // 参加していない人の窓は、前のまま(言葉・写真の説明・上の写し)
  const off = load({ guide: 1 }); off.run("food(0,vec({kcal:300}),{m:1});postSheet('m1')"); const o = off.sheet();
  assert(o.includes(`<button class="go f" id="pubgo" data-act="psave">${tx(off, 'common.save')}</button>`) && o.includes(tx(off, 'diary.photo.local')) && !o.includes('placeholder=') && !o.includes('pubbox') && !o.includes('data-solo'));
});

test('見直し2 小2: 「みんな」で日記を出した後は、流れのいちばん上へもどして、自分の日記を見せる。知らせは読み直した後に。名前の横に「あなた」', async () => {
  const a = await snsOpen({}); a.run("globalThis.said=[];snsSay=x=>said.push(x)");
  assert(!snsView(a).includes('class="snsyou"'), '人の日記には付けない');
  a.click('snspage', { who: 'demo-kome' }); await tick(); assert.strictEqual(a.run('snsV.who'), 'demo-kome');
  a.click('snswrite'); a.click('snspick', { k: 'm0' }); a.$('#ptx').value = 'あさ'; a.click('psave'); await tick();
  assert.strictEqual(a.run('snsV.who'), '', '人のページを閉じて、流れへ'); assert.strictEqual(a.run('backWant'), null, '窓を開く前の位置へは、戻さない');
  assert(a.run('snsV.items[0].mine') === true && a.run('snsV.items[0].text') === 'あさ', 'いちばん上が自分の日記');
  assert.deepStrictEqual(a.json('said'), [tx(a, 'sns.said.top')]); assert.strictEqual(tx(a, 'sns.said.top'), 'みんなの日記に出しました。いちばん上にあります。');
  assert.strictEqual((snsView(a).match(new RegExp(`<span class="snsyou">${tx(a, 'sns.you')}</span>`, 'g')) || []).length, 1, '自分の日記の名前の横に「あなた」');
  // 非公開で保存した時は、今の動きと言葉のまま
  a.click('snspage', { who: 'demo-kome' }); await tick(); a.click('snswrite'); a.click('snspick', { k: 'm2' }); a.$('#ptx').value = 'よる'; a.click('pubsel', { v: '' }); a.click('psave'); await tick();
  assert.strictEqual(a.run('snsV.who'), 'demo-kome'); assert.strictEqual(a.json('said')[1], tx(a, 'sns.said.private'));
  // 雑談も同じ。「フォロー中」を見ていた人は、そのまま(自分の日記は、どちらにも出る)
  a.click('snsback'); a.click('snstab', { v: 'follow' }); await tick(); a.click('snswrite'); a.click('snspick', { k: 'chat' }); a.$('#ctx').value = 'ざつだん'; a.click('csave'); await tick();
  assert(a.run('snsV.tab') === 'follow' && a.run('snsV.items[0].text') === 'ざつだん'); assert.strictEqual(a.json('said')[2], tx(a, 'sns.said.top'));
  // 前に出した日記を直した時は、上に上がらない(はじめて出した時刻のまま)ので、「いちばん上」とは言わない
  a.run("cur=TODAY();postSheet('m0')"); a.$('#ptx').value = 'あさ2'; a.click('psave'); await tick();
  assert(a.run('snsV.items[0].text') === 'ざつだん'); assert.strictEqual(a.json('said')[3], tx(a, 'sns.said.edit'), '直した時は「直しました」(版168)');
  // 読めなかった時も、今までの言葉
  a.run("snsBack.send=()=>Promise.reject(new Error('net'));postSheet('m3')"); a.$('#ptx').value = 'かん'; a.click('psave'); await tick();
  assert.strictEqual(a.json('said')[4], tx(a, 'sns.said.flow')); assert.strictEqual(a.run('snsV.told'), '');
  // 今日の画面から出した時は、今日の画面のまま(今までどおり)
  const b = snsIn({}); b.run("globalThis.said=[];snsSay=x=>said.push(x);tab='today';render();postSheet('m1')"); b.$('#ptx').value = 'ひる'; b.click('psave'); await tick();
  assert.strictEqual(b.run('tab'), 'today'); assert.deepStrictEqual(b.json('said'), [tx(b, 'sns.said.flow')]);
});

test('日記の窓から食事を入れて、日記に戻る: 書きかけの文・写真・出し方が残る。×で閉じても戻る。運動は、入れてからその運動の日記が開く', async () => {
  const a = await snsOpen({}), day = a.run('TODAY()');
  a.run("cur=TODAY();postSheet('m1')"); assert(a.sheet().includes('data-act="pfood"') && a.sheet().includes(tx(a, 'diary.foods.none')));
  a.$('#ptx').value = '書きかけ'; a.run("pd.want='';pd.nw={full:'F',thumb:'T'}"); a.click('pfood');
  assert.strictEqual(a.run('fs&&fs.m'), 1, '昼食に入れる窓'); assert.strictEqual(a.run('pd'), null);
  a.run("food(0,vec({kcal:300}),{m:1,n:'カレー'});closeSheet()");
  assert.deepStrictEqual(a.json('[pd.key,pd.day,pd.want,pd.nw.full,dlink]'), ['m1', day, '', 'F', null]); assert.strictEqual(a.$('#ptx').value, '書きかけ'); assert(a.sheet().includes('カレー') && a.sheet().includes(tx(a, 'diary.foods.more')));
  a.click('pfood'); a.click('close'); assert.strictEqual(a.run('pd&&pd.key'), 'm1', '何も入れずに×でも、日記へ戻る'); assert.strictEqual(a.$('#ptx').value, '書きかけ');
  a.run('closeSheet()'); assert.strictEqual(a.run('pd'), null, '日記を閉じたら、終わり'); assert(!a.run("document.body.classList.contains('open')"));
  // 運動:まだ無い日でも押せる。入れたら、その運動の日記が開く。入れなければ、書く物を選ぶ窓へ戻る
  a.click('snswrite'); a.click('snspick', { k: 'x' }); assert(a.run('!!xs')); a.run('closeSheet()'); assert(a.sheet().includes('data-act="snspick"'));
  a.click('snspick', { k: 'x' }); a.run("addEx({n:'散歩',mets:3.5,min:20,kcal:60});save();closeSheet()"); assert(a.run('pd.key').startsWith('x:') && a.sheet().includes('散歩'));
  a.run('closeSheet()'); a.click('snswrite'); assert(a.sheet().includes(tx(a, 'sns.write.exMore')));
});
test('みんなの日記: 自分の日記に「修正」の字のボタン。押すと、書いた時と同じ窓が、その日記の日で開く。ほかの人の日記・この端末に無い日記には出ない', async () => {
  const a = await snsOpen({}), id = a.run("postId(TODAY(),'m0')");
  a.run("food(0,vec({kcal:300}),{m:0,n:'バナナ'});putPost(TODAY(),'m0','あさ',false,null,'flow')"); a.click('snsnew'); await tick();
  const btn = () => (snsView(a).match(/data-act="snsedit"/g) || []).length, mine = () => a.json('snsV.items').filter(e => e.mine).length;
  assert(mine() > 0); assert.strictEqual(btn(), mine());
  a.click('snsedit', { day: a.run('TODAY()'), id }); assert.strictEqual(a.run('pd.id'), id); assert(a.sheet().includes('id="ptx"')); a.run('closeSheet()');
  a.run("globalThis.__k=S.days;S.days={}"); assert(!a.run("snsV.items.filter(e=>e.mine).map(snsMineRow).join('')").includes('snsedit'), 'この端末に無い日記は直せないので、出さない'); a.click('snsedit', { day: '2020-01-01', id: 'x' }); a.run("S.days=globalThis.__k");
});
test('見直し2 小6: 自分の公開中の日記の下に、届いた気持ちの絵の行。まだの時は、反応がここに出ると書く。数は返事の got(形は足さない)', async () => {
  const a = await snsOpen({}), me = a.run('SNSME.who'), id = a.run("postId(TODAY(),'m0')"), none = `<span class="snsgot none">${tx(a, 'sns.got.none', { e: a.run('feelEg()') })}</span>`;
  a.run("food(0,vec({kcal:300}),{m:0,n:'バナナ'});putPost(TODAY(),'m0','あさ',false,null,'flow')"); a.click('snsnew'); await tick();
  assert(snsView(a).includes(none)); assert(/反応/.test(none) && !/絵/.test(none), '「絵」とだけ書くと、食べ物の写真と思われる');
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_gb: null, p_em: 'love' }, 'demo-mame'); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_gb: 1, p_em: null }, 'demo-kome'); a.click('snsnew'); await tick();
  const v = snsView(a); assert(!v.includes(none) && /<span class="snsgot" role="group"[^>]*>.*?<b class="num">1<\/b>/.test(v), '届いたら、絵と数');
  assert.deepStrictEqual(a.json('snsV.items[0].got'), { love: 1 }, 'グーは、数にも入らない');
  a.run(`pubToggle(TODAY(),'${id}')`); a.click('snspage', {}); await tick();
  assert(snsView(a).includes('あさ') && !snsView(a).includes('snsgot'), '非公開の日記には、出さない(絵は届かない)');
});

test('見直し2 小7・小9: グー・ブーは気持ちの絵のすぐ右(右はしを空ける)。押す前の線は明るい灰色。グーを押した直後だけ「グーしました(相手には見えません)」。いちばん下に余白', async () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, '');
  assert(/\.snsgs\{margin-left:-4px;/.test(css) && !/\.snsgs\{margin-left:auto\}/.test(css), '右はしへ寄せない(丸いボタンの下に入りにくくする)');
  assert(/body\.sns main:has\(\.snsfab\)\{padding-bottom:var\(--fab-room\)\}/.test(css), '「日記を書く」の分の余白を、いちばん下に取る');
  assert(/\.snsgs \.gbb\{color:var\(--sub\)\}/.test(css) && /\.snsgs \.gbf\{stroke:var\(--sub\)\}/.test(css), '押す前の線と字');
  const a = await snsOpen({}), L = a.json('snsV.items').filter(e => !e.mine), e1 = L[0], e2 = L[1], said = `<p class="note snssent" role="status">${tx(a, 'sns.gb.said')}</p>`;
  assert.strictEqual(tx(a, 'sns.gb.said'), 'グーしました(相手には見えません)');
  const asOwner = () => snsCall(a, 'sn_page', { p_who: null }, e1.who).items.find(e => e.id === e1.id), before = asOwner();
  a.click('snsgb', { who: e1.who, id: e1.id, v: '1' }); await tick(); assert.strictEqual((snsView(a).match(new RegExp(said.replace(/[()]/g, '\\$&'), 'g')) || []).length, 1);
  // 「相手には見えません」は本当か:持ち主として読んでも、グーの前と後で返事が同じ(数にも名前にも出ない)
  assert(before.mine && a.json(`snsMock.tables().react`).some(r => r[1] === e1.who && r[2] === e1.id && r[3] === 1), '(確かめ方の確かめ)グーの行はある'); assert.deepStrictEqual(asOwner(), before);
  a.click('snsgb', { who: e2.who, id: e2.id, v: '1' }); await tick(); assert.strictEqual(a.run('snsV.liked'), e2.who + '|' + e2.id);
  a.run('render()'); assert.strictEqual((snsView(a).match(new RegExp(said.replace(/[()]/g, '\\$&'), 'g')) || []).length, 1, '前のカードの行は、しまう');
  a.click('snsgb', { who: e2.who, id: e2.id, v: '1' }); await tick(); assert(a.run('snsV.liked') === '' && !snsView(a).includes(said), '外した時は出さない');
  a.click('snsgb', { who: e1.who, id: e1.id, v: '-1' }); await tick(); assert(!snsView(a).includes(said), 'ブーには出さない');
  a.click('snsgb', { who: e2.who, id: e2.id, v: '1' }); await tick(); a.click('snsnew'); await tick(); assert(!snsView(a).includes(said) && a.run(`snsFind('${e2.who}','${e2.id}').my.gb`) === 1, '読み直した後は、色だけ');
  // はねる動きは、今ある jelly(動きを減らす設定の人には出さない)
  assert(/if\(r\.gb\)jelly\(snsBtnQ\(who,id,'snsgb',r\.gb\)/.test(APPSRC) && /function jelly\(q,c='jl',late=0\)\{if\(calm\(\)\)return;/.test(APPSRC));
});

test('見直し2 小8: 「今日は◯人が記録しました」は、自分が入っている/自分だけ/自分がまだ、で言葉を分ける。自分が入っているかは logged を読むだけ', async () => {
  const a = await snsOpen({}), n = a.run('snsV.today'), line = () => plain((snsView(a).match(/<p class="snstoday">.*?<\/p>/) || [''])[0]);
  assert.strictEqual(line(), `今日は${n}人が記録しました。あなたもどうぞ`);
  a.run("food(0,vec({kcal:300}),{m:0})"); a.run('render()'); assert.strictEqual(line(), `今日は${n}人が記録しました。あなたもどうぞ`, '数は返事の物。読み直すまでは、言葉も変えない(数と食いちがわせない)');
  a.click('snsnew'); await tick(); assert.strictEqual(line(), `今日は、あなたをふくめて${n + 1}人が記録しました`);
  a.run('SNSDEMO.people.length=0;SNSDEMO.posts.length=0;SNSDEMO.reports.length=0'); a.click('snsnew'); await tick(); assert.strictEqual(line(), '今日の1人目は、あなたです');
  assert.strictEqual(APPSRC.split('snsV.inToday=logged(TODAY())').length - 1, 1, '自分が入っているかは、今ある数え方を1か所で読む');
});

test('見直し2 小10: 「どれに書きますか」に食べた物の名前。無い欄は「まだ記録がありません」。雑談は「雑談(食事なし)」。書く窓に「いっしょに出る物」。名前の元は1か所', async () => {
  const a = await snsOpen({}), me = a.run('SNSME.who');
  a.run("food(0,vec({kcal:300}),{m:0,n:'ごはん'});food(0,vec({kcal:100}),{m:0,n:'<納豆>'})"); a.click('snswrite'); let sh = a.sheet();
  assert(sh.includes(`data-k="m0">${a.run('MEALS[0]')}<small>ごはん、&lt;納豆&gt;</small></button>`), '名前は逃がして出す');
  assert(sh.includes(`data-k="m1">${a.run('MEALS[1]')}<small class="none">${tx(a, 'sns.write.none')}</small></button>`)); assert.strictEqual(tx(a, 'sns.write.none'), 'まだ記録がありません');
  assert(sh.includes(`data-k="chat">${tx(a, 'sns.write.chat')}</button>`) && !sh.includes(`>${tx(a, 'common.chat')}<`)); assert.strictEqual(tx(a, 'sns.write.chat'), '雑談(食事なし)');
  a.click('snspick', { k: 'm0' }); const w = '<p class="snsnames">ごはん、&lt;納豆&gt;</p>';   // いっしょに出る名前は、出る形のカードの中(版185)
  assert(a.sheet().includes(w));
  a.click('pubsel', { v: '' }); assert(!a.$('#pubbox').innerHTML.includes('snsnames'), '非公開の時は、出る物は無い'); a.click('pubsel', { v: 'flow' }); assert(a.$('#pubbox').innerHTML.includes(w));
  a.click('psave'); await tick(); assert.deepStrictEqual(a.json('snsV.items[0].names'), a.json("slotNames(TODAY(),'m0')"), 'カードに出る名前と同じ');
  a.run("closeSheet();postSheet('m1')"); assert(!a.sheet().includes('snsnames'), '記録の無い欄には出さない');
  a.run("closeSheet();exr(0,100,{id:'e1',n:'さんぽ'})"); assert.deepStrictEqual(a.json("[slotNames(TODAY(),'x:e1'),slotNames(TODAY(),''),slotNames(TODAY(),'m3')]"), [['さんぽ'], [], []]);
  assert.strictEqual(APPSRC.split('.slice(0,LIMITS.snsNames)').length - 1, 1, '名前の並びを作る所は slotNames の1か所(見本の裏側も読む)');
  assert(APPSRC.includes('const names=slotNames(day,key);'));
});

test('見直し2 小12: タイプをまだ選んでいない時は「近い物があれば、選んでください」。食事を足した時の知らせは窓の上に。閉じた窓をキーボードの後ろに透かさない。設定のいちばん下に余白', async () => {
  const j = load({ guide: 1, snsTry: true }); j.run("tab='sns';snsV.name='なまえ'"); j.view(); await tick(); j.run('snsStep(2)');
  assert(j.view().includes(tx(j, 'sns.join.type.none')) && !j.view().includes(tx(j, 'sns.join.type.note')) && !/合っていますか/.test(tx(j, 'sns.join.type.none')) && /近い物があれば、選んでください/.test(tx(j, 'sns.join.type.none')));
  j.run("S.type=cleanType({goal:'lose'})"); assert(j.view().includes(tx(j, 'sns.join.type.note')) && !j.view().includes(tx(j, 'sns.join.type.none')), '選んである人には、今までの「合っていますか」');
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, '');
  assert(/\nbody\.open \.snsnote\{bottom:auto;top:calc\(env\(safe-area-inset-top\) \+ 10px\);right:16px\}/.test(css), '窓が開いている間の知らせは、上(個数を変える所に重ねない)');
  assert(/\nbody\.kb:not\(\.open\) \.sheet\{visibility:hidden\}/.test(css), '閉じた窓は、キーボードが出ている間、見せない');
  assert(/ main\{padding-bottom:var\(--fab-room\)\}/.test(css) && parseFloat(css.match(/--fab-room:([^;]+);/)[1]) >= 68 + 10 + 18, '設定のいちばん下は、右下の「＋」(68px)より上まで送れる');
});

test('眺める画面では、下へ送ると上下の帯が引っこみ、少し上へ戻すと出る。入れる画面・いちばん上・いちばん下・窓の間は出したまま', async () => {
  const a = await snsOpen({}); snsView(a);
  const go = (tab, ys, H = 5000) => a.run(`(()=>{tab=${JSON.stringify(tab)};const on=new Set(),C={toggle:(k,v)=>v?on.add(k):on.delete(k),contains:k=>on.has(k)},f=new Function('document','innerHeight','scrollY','tab','fabOn','S','READTABS','BARDOWN','BARUP','BARTOP','let barY=0,barAt=0;const barSet=off=>document.body.classList.toggle("readbar",off);'+barScroll.toString()+';return y=>{scrollY=y;barScroll();return document.body.classList.contains("readbar")}')({body:{classList:C},documentElement:{scrollHeight:${H}}},800,0,tab,false,S,READTABS,BARDOWN,BARUP,BARTOP);return ${JSON.stringify(ys)}.map(y=>f(y)?1:0).join('')})()`);
  assert.strictEqual(go('sns', [40, 79, 200, 400, 395, 380, 390, 430]), '00111001', '下へで消え、12px をこえて戻すと出て、また下へで消える');
  assert.strictEqual(go('history', [200, 400]), '11'); for (const t of ['today', 'goals', 'settings']) assert.strictEqual(go(t, [200, 400, 900]), '000', t);
  assert.strictEqual(go('sns', [300, 4200, 4300]), '100', 'いちばん下では出す(行きすぎて戻る動きでも)'); assert.strictEqual(go('sns', [300, 20, 0, -30]), '1000', 'いちばん上では出す');
  assert.strictEqual(go('sns', [30, 60, 90], 890), '000', '短い画面では消えない');
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1]; assert(/body\.readbar nav\{transform/.test(css) && /body\.readbar \.snsfab\{transform/.test(css.replace('body.readbar .fab,', '')), '書くボタンは残して下げる');
});
test('見た目の直し: 流れる画面の説明の帯は短い文と、同じ行の右の「わかった」(40px 以上)。大事な中身は落とさない。AIのコメントの説明は変えない', async () => {
  const a = await snsOpen({}), v = snsView(a), m = v.match(/<div class="note rhint snshint"><span>(.*?)<\/span><button class="link" data-act="snshint">(.*?)<\/button><\/div>/);
  assert(m, '文と「わかった」が、1つの行の部品に並ぶ(<br> で下に落とさない)'); assert.strictEqual(m[2], tx(a, 'react.ok'));
  const ja = tx(a, 'sns.hint', { e: a.run('feelEg()'), good: tx(a, 'react.good'), bad: tx(a, 'react.bad') }), en = a.run("t('sns.hint',{e:feelEg(),good:t('react.good',{},'en'),bad:t('react.bad',{},'en')},'en')");
  assert.strictEqual(m[1], ja);
  assert(ja.length <= 42, `日本語 ${ja.length}字(375px で2行まで)`); assert(en.length <= 95, `英語 ${en.length}字`);
  assert(/は相手に届きます/.test(ja) && /グーとブーは自分用です/.test(ja) && /ブーすると、うすくなります/.test(ja), ja);
  assert(/reach the writer/.test(en) && /Like and Dislike stay private/.test(en) && /Entries you Dislike fade and shrink/.test(en), en);
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, ''), d = (sel, pre = '\\n') => (css.match(new RegExp(pre + sel.replace(/[.]/g, '\\.') + '\\{([^}]*)\\}')) || [])[1] || '';
  assert(/display:flex/.test(d('.snshint')) && /align-items:center/.test(d('.snshint')) && /flex:none/.test(d('.snshint .link', ' ')) && /white-space:nowrap/.test(d('.snshint .link', ' ')));
  assert(/min-height:40px/.test(d('.link')) && /min-width:40px/.test(d('.link')), '押す所は 40px 以上');
  a.click('snshint'); assert(!snsView(a).includes('snshint'));
  // AIのコメントの説明(スイッチ無しの人にも出る)は、前の形のまま
  assert(APPSRC.includes("`<div class=\"note rhint\">${t('react.hint',{good:t('react.good'),bad:t('react.bad')})}<br><button class=\"link\" data-act=\"rhint\">"));
  assert.strictEqual(d('.rhint'), 'margin:0 0 8px;padding:8px 12px 4px;border-radius:12px;background:var(--field)');
});

test('見た目の直し: 「みんな」の画面は「＋」の分の余白を取らない。帯の下のすき間は、黒へ消える地でおおう(下の余白が無い端末では出さない)', () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1], bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const v = k => { const m = bare.match(new RegExp('--' + k + ':([^;]+);')); assert(m, '--' + k + ' が無い'); return m[1].trim(); };
  // 3:「＋」の分の余白は :root の1か所。「＋」を出さない「みんな」の画面では 0(一番下の中身は、body の余白で帯にかくれない)
  assert(parseFloat(v('fab-room')) >= 68 + 10, '「＋」(68px)がかくさない高さ');
  assert(/ main\{padding-bottom:var\(--fab-room\)\}/.test(bare) && /body\.sns main\{padding-bottom:0\}/.test(bare) && /body\.sns \.fab\{display:none\}/.test(bare));
  assert(!/padding-bottom:104px/.test(bare), '数字を写さない');
  assert(/(?:^|[\n} ])body\{[^}]*calc\(var\(--nav-top\) \+ \d+px\)/.test(bare), '帯の分は body が取る');
  // 4:帯の下の地
  assert.strictEqual(v('nav-low'), 'calc(env(safe-area-inset-bottom) - 8px)');
  const f = (bare.match(/\nbody::after\{([^}]*)\}/) || [])[1]; assert(f, 'body::after');
  assert(/position:fixed/.test(f) && /left:0;right:0;bottom:0/.test(f) && /pointer-events:none/.test(f), '画面の下のはしまで。押す事のじゃまをしない');
  assert(/height:calc\(max\(0px,var\(--nav-low\)\)\*[\d.]+\)/.test(f), '高さは下の余白から。余白が無い端末では 0');
  assert(/background:linear-gradient\(to bottom,transparent,var\(--bg\)/.test(f), '黒ベースの地の色へ、薄く消える');
  const zn = +bare.match(/\nnav\{[^}]*z-index:(\d+)/)[1], zf = +f.match(/z-index:(\d+)/)[1]; assert(zf < zn && zf > 0, '帯の後ろ、中身の前');
  assert(/body\.welcome::after\{display:none\}/.test(bare), '「はじめに」の間は、帯と一緒に出さない');
  assert.strictEqual((bare.match(/body[.\w]*::?after\{/g) || []).length, 2, 'body の ::after を使う所は、ここだけ'); assert.strictEqual((bare.match(/body[.\w]*::?before\{/g) || []).length, 1, 'body の ::before は、上のふちの地だけ');
});

test('見た目の直し: 英語の読み直し(数が2つ以上でもおかしくない・自然な言い回し)', () => {
  const a = load({ guide: 1 }), en = (k, v) => a.run(`t(${JSON.stringify(k)},${JSON.stringify(v || {})},'en')`);
  assert.strictEqual(en('cheer.got', { n: 2 }), 'Stars earned: 2'); assert(!/\bstar!/.test(en('cheer.got', { n: 3 })));
  assert.strictEqual(en('sns.feel.sad'), 'That sounds hard');
  assert(!/\bamounts\./.test(en('sns.join.p2')) && !/—/.test(en('sns.join.lead')));
  assert(/the feelings you sent/.test(en('sns.leave.confirm')));
  for (const k of ['sns.pub.over', 'sns.pub.tooLong']) assert(/^Notes on public entries can be up to /.test(en(k, { max: 80, n: 80, none: 'x' })), k);
});

/* ===== 無かった食べ物を、知らせる(下書き。流れの図.md の 11)===== */
const reqApp = () => { const a = load({ guide: 1 });
  a.run("var sentLog=[];const _rs=reqBack.send;reqBack.send=x=>{sentLog.push(x);return _rs(x)};var D=n=>shift(TODAY(),-n);var put=(n,o)=>{(S.days[D(n)]||(S.days[D(n)]={foods:[],ex:[]})).foods.push({id:uid(),g:100,m:0,v:cleanV([123]),...o})}");
  return a; };
const reqSentNow = a => a.json('sentLog.flat()');
test('知らせる: 送るのは言葉と種類だけ。食品の表にある物・今日の分・古い分は送らない', async () => {
  const a = reqApp();
  a.run("put(1,{n:'謎のぬぬ菓子'});put(1,{n:'枝豆'});put(1,{n:'外食',rough:true});put(1,{n:'Eating out',rough:true});put(1,{n:'ぬぬ弁当',rough:true});put(0,{n:'今日のぬぬ'});put(LIMITS.reqDays,{n:'古いぬぬ'});put(2,{n:'自分のぬぬ',fid:'xm-000000000001'});put(2,{n:'表の品',fid:FID[0]})");
  a.run("S.miss=[{w:'ぬぬもなか',n:3,d:D(1)},{w:'今日のもなか',n:1,d:TODAY()},{w:'枝豆',n:1,d:D(1)}]");
  await a.run('reqFlush()');
  const got = reqSentNow(a);
  assert.deepStrictEqual(got.map(x => [x.word, x.kind]).sort(), [['ぬぬもなか', 'search'], ['ぬぬ弁当', 'name'], ['自分のぬぬ', 'name'], ['謎のぬぬ菓子', 'name']].sort());
  got.forEach(x => assert.deepStrictEqual(Object.keys(x).sort(), ['kind', 'word']));
  assert.strictEqual(a.run('S.reqSent.h.length'), 4);
  assert(a.run('S.reqSent.h').every(h => /^[0-9]{12}$/.test(h)), '印に、言葉そのものは持たない');
});
test('知らせる: 1人が同じ言葉を2回数えない。かな・カナの違いも同じ。何人以上の言葉だけが一覧に出る', async () => {
  const a = reqApp();
  a.run("put(1,{n:'ヌヌもなか'});S.miss=[{w:'ぬぬもなか',n:1,d:D(2)}]");
  await a.run('reqFlush()'); await a.run('reqFlush()');
  assert.strictEqual(reqSentNow(a).length, 1);
  a.run("put(3,{n:'ぬぬもなか'})"); await a.run('reqFlush()'); assert.strictEqual(reqSentNow(a).length, 1);
  assert.deepStrictEqual(a.json('reqMock.list()'), [], '1人では出ない');
  a.run("reqMock.send([{word:'ぬぬもなか',kind:'search'}])"); assert.deepStrictEqual(a.json('reqMock.list()'), [], '2人でも出ない');
  a.run("reqMock.send([{word:'ぬぬもなか',kind:'search'},{word:'ヌヌモナカ',kind:'name'}])");
  const L = a.json('reqMock.list()'); assert.strictEqual(L.length, 1); assert.strictEqual(L[0].people, a.run('LIMITS.reqPeople'), '1回の中の同じ言葉は1回'); assert.strictEqual(L[0].searched + L[0].named, 3);
  assert(!/pid|token|day|date|kcal|"g"/.test(a.run('localStorage.getItem(REQKEY)')), '裏側は、言葉と人数だけ');
});
test('知らせる: 個人の情報らしい物は送らず、長さに上限がある', () => {
  const a = load({ guide: 1 }), w = x => a.run(`reqWord(${JSON.stringify(x)})`);
  for (const x of ['a@example.com', 'https://example.com', 'www.example.com', '090-1234-5678', '０９０１２３４５６７８', 'あ', '  ', '']) assert.strictEqual(w(x), '', x);
  assert.strictEqual(w('  ぬぬ\nもなか  '), 'ぬぬ もなか'); assert.strictEqual(Array.from(w('ぬ'.repeat(99))).length, a.run('LIMITS.nameMax')); assert.strictEqual(w('ヤクルト1000'), 'ヤクルト1000');
});
test('知らせる: 数が多いときは分けて送る。失敗した分は、印を付けずに次の機会に送る', async () => {
  const a = reqApp();
  a.run("for(let i=0;i<LIMITS.reqBatch+5;i++)put(1,{n:'ぬぬ'+String.fromCharCode(0x4e00+i)})");
  a.run("var ok1=reqBack.send;reqBack.send=()=>Promise.reject(new Error('net'))"); await a.run('reqFlush()'); assert.strictEqual(a.run('S.reqSent'), undefined);
  a.run('reqBack.send=ok1'); await a.run('reqFlush()');
  assert.deepStrictEqual(a.json('sentLog.map(x=>x.length)'), [a.run('LIMITS.reqBatch'), 5]);
});
test('知らせる: 設定ははじめから入。切ると何も送らず、ためない。入れ直しても、切の間の分は送らない', async () => {
  const a = reqApp();
  a.run("tab='settings';render()"); const v = a.view();
  assert.strictEqual(a.run('REQLIVE'), false); assert(!v.includes('data-act="foodreq"') && v.includes('無かった食べ物を、知らせる') && v.includes(tx(a, 'foodreq.soon')), '準備中は、切りかえを出さない(版259)'); assert.strictEqual(a.run('reqOn()'), true);
  a.click('foodreq'); assert.strictEqual(a.run('S.foodReq'), false);
  a.run("put(1,{n:'切のぬぬ'});S.miss=[{w:'切のもなか',n:1,d:D(1)}]"); await a.run('reqFlush()');
  assert.deepStrictEqual(reqSentNow(a), []); assert.strictEqual(a.run('S.reqSent'), undefined); assert.strictEqual(a.run('localStorage.getItem(REQKEY)'), null);
  a.click('foodreq'); assert.strictEqual(a.run('S.foodReq'), true); assert.strictEqual(a.run('S.foodReqFrom===TODAY()'), true);
  await a.run('reqFlush()'); assert.deepStrictEqual(reqSentNow(a), []);
  a.run("S.foodReqFrom=D(5);put(1,{n:'入のぬぬ'})"); await a.run('reqFlush()'); assert(reqSentNow(a).some(x => x.word === '入のぬぬ'));
});
test('知らせる: 送った印とスイッチは端末をまたいで合わせる。裏側を差しかえたら印は使わない', () => {
  const a = load({ guide: 1 }), j = (x, y) => a.json(`joinReqSent(${JSON.stringify(x)},${JSON.stringify(y)})`);
  assert.deepStrictEqual(j({ box: 0, h: ['1'] }, { box: 0, h: ['2', '1'] }), { box: 0, h: ['1', '2'] });
  assert.deepStrictEqual(j({ box: 0, h: ['1'] }, { box: 1, h: ['2'] }), { box: 1, h: ['2'] });
  a.run("S.reqSent={box:0,h:['000000000002']};var o=settingsOut();o.course=[];o.reqSent={box:0,h:['000000000001']};o.foodReq=false;useSettings(o,null)");
  assert.deepStrictEqual(a.json('S.reqSent.h'), ['000000000001', '000000000002']); assert.strictEqual(a.run('reqOn()'), false);
  a.run("C={token:'x',sent:JSON.stringify(settingsOut())};S.reqSent.h.push('000000000003');var sv=settingsOut();sv.course=[];sv.reqSent={box:0,h:['000000000004']};mergeSettings(sv)");
  assert.deepStrictEqual(a.json('S.reqSent.h'), ['000000000004', '000000000001', '000000000002', '000000000003']);
  assert.strictEqual(a.run("S.reqSent={box:reqBack.box+1,h:['000000000001']};reqSentList().length"), 0);
});
test('知らせる: 数はサーバーの下書き・受け口と同じ。裏側を呼ぶのは1か所', () => {
  const a = load({ guide: 1 }), L = a.json('LIMITS'), root = path.join(__dirname, '..'), sql = path.join(root, 'server/draft_foodreq.sql');
  assert.strictEqual(L.reqDays, +/const MISSDAYS = (\d+)/.exec(fs.readFileSync(path.join(root, 'server/mcp.ts'), 'utf8'))[1]);
  if (fs.existsSync(sql)) { const q = fs.readFileSync(sql, 'utf8'), n = k => +new RegExp(`when '${k}'\\s+then (\\d+)`).exec(q)[1];
    assert.deepStrictEqual([n('req_people'), n('req_batch'), n('req_len'), n('req_rows')], [L.reqPeople, L.reqBatch, L.nameMax, L.reqRowsMax]); }
  assert.strictEqual((APPSRC.match(/reqMock\.send\(/g) || []).length, 1); assert.strictEqual((APPSRC.match(/reqBack\.send\(/g) || []).length, 1);
  assert.strictEqual((APPSRC.match(/S\.foodReq!==false/g) || []).length, 1);
});

/* ===== 今日の画面をたたむ(2026-12-30。版136。ONLY='今日をたたむ' node tests/run.js) ===== */
test('今日をたたむ: 入れた食事の中身は、たたんで出す。見出しは食べた物の名前と品数。開いた事は、その日だけ覚える。AI待ちと日記のひとことは外', () => {
  const a = load({ guide: 1 });
  a.run("food(0,vec({kcal:100}),{n:'なっとう',m:0});food(0,vec({kcal:200}),{n:'ごはん',m:0});food(0,vec({kcal:300}),{n:'ラーメン',m:1});putPost(TODAY(),'m0','あさのひとこと');render()");
  const folds = () => a.view().match(/<details class="mfold"[^]*?<\/details>/g) || [];
  let F = folds(); assert.strictEqual(F.length, 2, '入れた食事だけ(朝と昼)');
  assert(F.every(f => !/<details[^>]* open/.test(f)), '初めは、たたんである');
  const sum = f => plain(f.match(/<summary>[^]*?<\/summary>/)[0]);
  assert.strictEqual(sum(F[0]), plain('なっとう' + tx(a, 'common.listSep') + 'ごはん' + '2品修正閉じる')); assert.strictEqual(sum(F[1]), plain('ラーメン1品修正閉じる'));
  // 中に、品物の行・食事を見る・セットにする。外に、日記のひとこと
  assert.strictEqual((F[0].match(/class="item fd/g) || []).length, 2); assert(F[0].includes('data-act="daynut"') && F[0].includes('data-act="saveset"') && !F[1].includes('data-act="saveset"'));
  assert(!F.some(f => f.includes('あさのひとこと')) && a.view().includes('あさのひとこと'), '日記のひとことは、たたまない');
  assert.strictEqual((a.view().match(/class="item fd/g) || []).length, 3, '品物の行は、たたみの中だけ');
  assert.strictEqual(a.view().split('class="item fd').length - 1, F.join('').split('class="item fd').length - 1);
  // 合計のカロリーは、たたんでも見出しの横に出たまま
  assert(/data-ms="0">[^]*?300/.test(a.view().split('<details class="mfold"')[0]), '朝食の合計は、たたみの外');
  // 開くと覚える(描き直しても開いたまま)。ほかの日は、たたんだ形から
  const og = F[0].match(/data-og="([^"]+)"/)[1]; assert.strictEqual(og, 'meal0@' + a.run('TODAY()'));
  a.handlers.toggle.forEach(f => f({ target: { open: true, dataset: { og } } })); a.run('render()');
  F = folds(); assert(/<details[^>]* open/.test(F[0]) && !/<details[^>]* open/.test(F[1]), '開いた段だけ、開いたまま');
  a.run("cur=day(1);food(1,vec({kcal:100}),{n:'きのうの朝',m:0});render()");
  assert(folds().length === 1 && !/<details[^>]* open/.test(folds()[0]), 'ほかの日は、たたんだ形から');
  a.run('cur=TODAY();render()'); a.handlers.toggle.forEach(f => f({ target: { open: false, dataset: { og } } })); a.run('render()');
  assert(folds().every(f => !/<details[^>]* open/.test(f)));
  // 直す入口は、鉛筆つきのボタンの形(版178)。日記の入口は、鉛筆でなく本の印
  const pico = a.run('PICO'), nico = a.run('NICO');
  assert(F.every(f => /<span class="mo mbtn"><svg/.test(f) && f.match(/<span class="mo mbtn">[^]*?<\/span>/)[0].includes(pico)), '修正は鉛筆つき'); assert(/\.mbtn\{[^}]*height:40px/.test(HTML));
  const pb = a.run("postBtn('m0','x',null)"); assert(pb.includes(nico) && !pb.includes(pico), '日記の入口に鉛筆を付けない');
  // 作る所は1か所
  assert.strictEqual(APPSRC.split('class="mfold"').length - 1, 1); assert.strictEqual(APPSRC.split('mealFoldHead(').length - 1, 1, '使う所は、食事のカードの1か所');
  // AI待ちの文は、たたみの外
  assert(/'<\/details>':''\)\+askRows\(mi\)\+postLine\(cur,'m'\+mi\)/.test(APPSRC));
});
test('版229 足りない物を「今日の分+前の日の分」に分ける: 足すと「あと」の数。1日だけの時は分けない。前にとりすぎた時は引き算。4つの場所が同じ言葉', () => {
  const mk = (span, prev) => { const a = load({ guide: 1 }); a.run(`S.span=${span};for(let k=1;k<=2;k++){food(k,vec({kcal:1800,p:${prev}}))}cur=TODAY();food(0,vec({kcal:500,p:20}));tab='today';render()`); return a };
  const word = (a, i) => a.run(`((v)=>splitWord(${i},v.T,needOf(${i},v.T,v.sum,v.k,v.t),v.k,v.t,t('common.today')))(viewStats())`);
  const split = (a, i) => a.json(`((v)=>{const n=needOf(${i},v.T,v.sum,v.k,v.t);return {s:needSplit(${i},v.T,n,v.k,v.t),n:String(fmt(n,${i}))}})(viewStats())`);
  const P = load({}).run('IX.p');
  const lack = mk(3, 40), s = split(lack, P); assert(s.s && s.s.b > 0 && s.s.n === 2, JSON.stringify(s)); assert(Math.abs(s.s.a + s.s.b - Number(s.n)) < 1e-6, JSON.stringify(s));
  assert(/^今日[\d.]+g\+前の2日分[\d.]+g$/.test(word(lack, P)), word(lack, P));
  const v = lack.view(), w = plain(word(lack, P)); assert(plain(v.match(/<button class="lack"[^]*?<\/button>/)[0]).includes(w)); assert(v.split('<div class="card').some(c => c.includes('とるとよいもの</h2>') && plain(c).includes(w)), '「とるとよいもの」の段'); assert(plain(v).split(w).length - 1 >= 3, '栄養の行にも');
  const much = mk(3, 90), m = split(much, P); assert(m.s && m.s.b < 0, JSON.stringify(m)); assert(Math.abs(m.s.a + m.s.b - Number(m.n)) < 1e-6); assert(/^今日[\d.]+g−前の2日の多い分[\d.]+g$/.test(word(much, P)), word(much, P));
  const ok = mk(3, 40); ok.run("food(0,vec({kcal:300,p:65}));render()"); assert(/^今日の分はOK。前の2日分[\d.]+g$/.test(word(ok, P)), word(ok, P));
  assert.strictEqual(word(mk(1, 40), P), '', '1日だけの時');
  // どの栄養素・どの食べ方でも、分けた2つを足すと「あと」の数
  for (const pv of [0, 15, 33, 61, 88, 140]) { const a = mk(3, pv); a.json('N.map((_,i)=>i)').forEach(i => { if (a.run(`targets()[${i}][0]==null`)) return; const x = split(a, i); if (x.s) { assert(x.s.a >= 0, i + JSON.stringify(x)); assert(Math.abs(x.s.a + x.s.b - Number(x.n)) < 1e-6, i + JSON.stringify(x)) } }) }
});
test('今日をたたむ: カロリーの段のすぐ下に「足りない物」の1行。とるとよいものと同じ答え。おやすみ・記録なし・足りている時は出さない。押すと栄養素の段へ', () => {
  const a = load({ guide: 1 }), row = () => (a.view().match(/<button class="lack"[^]*?<\/button>/) || [''])[0];
  assert.strictEqual(row(), '', '記録なしでは出さない');
  a.run("food(0,FOODS[foodAt('jp-0317')].slice(FV));render()");
  const tips = a.json('advise(viewStats()).tips.map(x=>({nm:N[x.i][1],need:fmt(x.need,x.i),u:N[x.i][2]}))'), top = tips.length;
  assert.strictEqual(top, 3, '出す数は、advise がしぼる数(3つ)と同じ');
  const r = row(); assert(r.includes('data-act="tonut"') && plain(r).startsWith(plain(tx(a, 'today.lack.lead'))), r);
  assert.strictEqual((r.match(/class="nw"/g) || []).length, top);
  tips.slice(0, top).forEach(x => assert(plain(r).includes(plain(tx(a, 'today.lack.item', { name: x.nm, n: x.need + x.u }))), x.nm + ' / ' + plain(r)));
  a.json('advise(viewStats()).tips.map(x=>x.c[0]&&x.c[0].n)').forEach(f => assert(!f || plain(r).includes(plain(tx(a, 'today.lack.food', { food: f }))), '何を食べるとよいかも、1つ言う: ' + f));
  // 下の「とるとよいもの」と同じ順・同じ数字
  const card = a.view().split('<div class="card').find(x => x.includes('とるとよいもの</h2>')), adv = card.split('<div class="adv">').slice(1, 1 + top).map(plain);
  tips.slice(0, top).forEach((x, i) => assert(adv[i].startsWith(plain(x.nm)) && adv[i].includes(x.need + plain(x.u)), adv[i]));
  // 場所:カロリーの段のすぐ下で、食事の段より上
  const v = a.view(); assert(v.indexOf('class="hero"') < v.indexOf('class="lack"') && v.indexOf('class="lack"') < v.indexOf('data-ms="0"'));
  // 計算は1回だけ。押すと栄養素の段へ
  assert.strictEqual(APPSRC.split('advise(vs)').length - 1, 1, 'vToday の中で advise を呼ぶ所は1か所');
  assert.strictEqual(v.split('id="nutcard"').length - 1, 1);
  let went = 0; a.$('#nutcard').scrollIntoView = () => went++; a.click('tonut'); assert.strictEqual(went, 1);
  // おやすみの日は出さない
  a.click('rest'); assert(a.run('isRest(cur)')); assert.strictEqual(row(), '', 'おやすみの日');
  // 足りている時は出さない
  const b = load({ guide: 1 }); b.run("food(0,targets().map(x=>x[0]==null?0:x[0]*1.05),{n:'ぜんぶ',m:0,g:100});render()");
  if (!b.json('advise(viewStats()).tips').length) assert.strictEqual((b.view().match(/class="lack"/g) || []).length, 0);
});

test('SNS グー・ブー(版263): 押しても指の形と GOO・BOO の字のまま。線が二重になり、グーは赤、ブーは青。もう一度押すと戻る。届く「いいね」は👍', async () => {
  const a = await snsOpen({}), e = a.json('snsV.items').find(e => !e.mine), n = c => (snsView(a).match(new RegExp(`class="gbi on${c}"`, 'g')) || []).length, at = { who: e.who, id: e.id };
  assert.strictEqual(a.run("SNSFEELS.find(f=>f[0]==='good')[1]"), '👍'); assert.strictEqual(n('') + n(' boo'), 0);
  a.click('snsgb', { ...at, v: '1' }); await tick(); assert.strictEqual(n(''), 1); assert(!/<text[^>]*>グー/.test(snsView(a)), 'カタカナにしない');
  assert.strictEqual((snsView(a).match(/class="gbk"/g) || []).length, 3, '星は3つ(光る時だけ見える)'); assert(/\.gbk\{[^}]*opacity:0/.test(HTML) && /\.gbi\.jl \.gbk\{animation/.test(HTML));
  a.click('snsgb', { ...at, v: '1' }); await tick(); assert.strictEqual(n(''), 0);
  a.click('snsgb', { ...at, v: '-1' }); await tick(); assert.strictEqual(n(' boo'), 1); a.click('snsgb', { ...at, v: '-1' }); await tick(); assert.strictEqual(n(' boo'), 0);
  assert(/--goo:#FF/.test(HTML) && /--boo:#5/.test(HTML) && /\.gbi\.on\.boo\{--gc:var\(--boo\)\}/.test(HTML), 'グーは赤、ブーは青');
});
test('ブロミーのおどり(版187): 手をふる・ほめる間に、全部のおどりが順に出て♪が付き、元の姿にもどる。お休みの日はゆるい動きだけ。しおれている時はどちらも無い', () => {
  const a = load({ guide: 1 });
  a.run(`var RAF=[],NOW=1e12,oldQ=document.querySelector.bind(document);Date.now=()=>NOW;innerHeight=700;requestAnimationFrame=f=>{RAF.push(f);return 1};
    var UP={innerHTML:'',dataset:{k:'call',who:'mi'},getBoundingClientRect:()=>({top:10,bottom:60})};document.querySelector=q=>q==='#view .coach .logo'?UP:q==='#view .zline .logo'?null:oldQ(q);$('#sheet').inert=true;zOn=false;zS=[null,null];zx=null;zSeen=0;zDan=0;
    var step=ms=>{NOW+=ms;zSeen=NOW;const L=RAF;RAF=[];L.forEach(f=>f())},go=(k,n)=>{UP.dataset.k=k;const o=[];zWake();for(let i=0;i<n;i++){step(33);if(o[o.length-1]!==zS[0].k)o.push(zS[0].k);if(/NaN|undefined|~/.test(UP.innerHTML))o.push('bad')}return o}`);
  const o = a.json("go('call',ZDANCES.length*520)"), D = a.json('ZDANCES'), I = a.json('ZIDLES'); assert(D.length >= 10 && I.length >= 3);
  assert.deepStrictEqual(o.slice(0, 4 * D.length), D.flatMap((k, i) => ['call', k, 'call', I[i % I.length]]), '手をふる → おどり → 手をふる → ゆるい動き');
  a.run("go('good',5)"); assert.strictEqual(a.run('zS[0].k'), 'good', '食事を入れたら、おどりを切って、すぐほめる');
  a.run("zDan=0;go('good',150)"); assert(a.run('!!ZMODE[zS[0].k].dance&&UP.innerHTML.includes("var(--mi)")&&!UP.innerHTML.includes("var(--gold)")'), '♪は出て、星は出ない');
  assert.deepStrictEqual(a.json("go('sad',600)"), ['sad']);
  const st = a.json("go('stand',1400)"); assert(I.every(k => st.includes(k)) && !st.some(k => D.includes(k)), 'お休みの日は、ゆるい動きだけ');
});
test('ブロミーの手足の長さ(版188): どの姿も、元のアイコンの長さから大きくはみ出さない', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'build_run.js'), 'utf8'), P = new Function('require', '__dirname', 'process', 'console', src.replace(/^#!.*/, '').replace(/^const art = [\s\S]*$/m, '') + '\nreturn {POSES,SH};')(require, path.join(__dirname, '..', 'tools'), { argv: [] }, console);
  const up = Math.max(P.SH.abl, P.SH.afl), n = (o, d) => Math.abs(o['a' + d + 'a'] + o['a' + d + 'b']);
  for (const [k, L] of Object.entries(P.POSES)) if (k !== 'run') for (const [o] of L) for (const d of ['b', 'f']) { assert(o['a' + d + 'l'] <= up * (n(o, d) > 100 ? 1.61 : 1.26), k + ' うで'); assert(o['l' + d + 'l'] <= 75, k + ' 足'); }
});
test('くらべて直した所(版183): 一覧から、もう入っている品を押して半分にすると、足されずに直る。無い品は足す。＋は足す', () => {
  const a = load({ guide: 1 }); a.run("render();foodSheet(1)"); const id = a.run("rowKey(FOODS.find(f=>unitOf(f)&&!cntOf(rowKey(f))&&!WASTE[rowKey(f)]))");
  a.click('pick', { id }); assert(a.$('#fbody').innerHTML.includes('data-act="addfood"')); assert.strictEqual(a.$('#fadd').hidden, true); a.$('#g').value = '90'; a.click('addfood');
  a.click('pick', { id }); const h = a.$('#fbody').innerHTML; assert(h.includes('data-act="upfood"') && !h.includes('data-act="addfood"') && h.includes('もう入っています'), h.slice(0, 300));
  a.$('#g').value = '45'; a.click('upfood'); assert.deepStrictEqual(a.json("getDay(TODAY()).foods.map(e=>[e.g,e.m])"), [[45, 1]]);
});
test('くらべて直した所(版182): 体重の書きかえ・セットの削除は戻せる。直す窓は「変えずに閉じる」。日記に「修正」。写真の印。「…」の削除で書く窓を開かない', () => {
  const a = load({ guide: 1 }), bar = () => a.lastCreated.innerHTML; realDlg(a);
  a.run("render();setWeight(TODAY(),60);save()"); wput(a, a.run('TODAY()'), '71');
  assert.strictEqual(a.run('S.weights[TODAY()]'), 71); assert(bar().includes('60') && bar().includes('71') && bar().includes('直しました')); a.click('undo'); assert.strictEqual(a.run('S.weights[TODAY()]'), 60);
  a.run("S.sets=[{id:'s1',n:'朝セット',items:[]},{id:'s2',n:'昼セット',items:[]}];foodSheet(0);setDrop('sets','s1',foodList)"); a.click('dlgok');
  assert.deepStrictEqual(a.json('S.sets.map(x=>x.id)'), ['s2']); assert(bar().includes('朝セット')); a.click('undo'); assert.deepStrictEqual(a.json('S.sets.map(x=>x.id)'), ['s1', 's2'], '同じ場所へ戻る');
  a.run("var qa0=document.querySelectorAll;document.querySelectorAll=q=>q.includes('.go[data-act]')?[{dataset:{act:'upfood'}}]:qa0.call(document,q);leaveAsk(()=>{})"); let h = a.$('#dlg').innerHTML; assert(h.includes('変えずに閉じる') && !h.includes('消して閉じる')); a.click('dlgno');
  a.run("document.querySelectorAll=q=>q.includes('.go[data-act]')?[{dataset:{act:'savefood'}}]:qa0.call(document,q);leaveAsk(()=>{});document.querySelectorAll=qa0"); assert(a.$('#dlg').innerHTML.includes('消して閉じる')); a.click('dlgno');
  a.run("mutDay().ex.push({id:'e1',n:'ジョギング',min:30,kcal:200});putPost(TODAY(),'m0','一つ目',true);putPost(TODAY(),'x:e1','走った',false);pd={id:'p',ph:true,nw:undefined};phBox()");
  h = a.run("diaryRead(TODAY(),'m0');$('#sheet').innerHTML") + a.run("diaryRead(TODAY(),'x:e1');$('#sheet').innerHTML"); assert.strictEqual((h.match(/class="mbtn" data-act="post"/g) || []).length, 2, '食事と運動の日記に「修正」'); assert(a.$('#phbox').innerHTML.includes('自分だけに見えます'));
  a.run("pd=null;var nn=postOf(TODAY(),'m0');nn.text='一つ目\\n二つ目';nn.ats=['08:00','09:00']"); h = a.run("postLine(TODAY(),'m0')"); assert(h.includes('二つ目') && h.includes('ほか1つ') && !h.includes('一つ目'), h);
  a.run("$('#sheet').innerHTML='そのまま';snsDelMine(TODAY(),nn.id)"); a.click('dlgno'); assert.strictEqual(a.sheet(), 'そのまま'); assert(a.run("!!postOf(TODAY(),'m0')"));
});
test('直す窓: 名前のすぐ下に、どの食事か(押すと移せる)と「削除」。食事を移すと、行き先を言って、行き先の枠が開く', () => {
  const a = load({ guide: 1 }); a.run("mutDay().foods.push({id:'t1',n:'なっとう',g:45,m:0,v:vec({kcal:200})})"); a.run("editFood('t1')");
  const h = a.$('#sheet').innerHTML; assert(h.indexOf('data-act="emeal"') < h.indexOf('id="g"') && h.indexOf('data-act="editdel"') < h.indexOf('id="g"'), '量の欄より上'); assert.strictEqual(h.split('data-act="editdel"').length, 2, '削除は1つ');
  a.$('#g').value = '45'; a.click('emeal', { m: '1' }); a.click('upfood'); assert.strictEqual(a.run('getDay(TODAY()).foods[0].m'), 1);
  assert(plain(a.lastCreated.innerHTML).includes(a.run('MEALS[1]') + 'へ移しました')); assert(a.run("openG.has('meal1@'+TODAY())"));
  a.click('undo'); assert.strictEqual(a.run('getDay(TODAY()).foods[0].m'), 0);
});
test('まとめて書く: 1行に1品の欄。文は1つ(#bulk)だけで、行はそれを分けて見せる。さがした行は「−」「＋」で個・杯のまま直せて、1より下は半分ずつ', () => {
  const a = load({ guide: 1 }), rows = () => (a.$('#fbody').innerHTML.match(/data-br="\d+"[^>]*value="[^"]*"/g) || []).map(x => x.match(/value="([^"]*)"/)[1]);
  a.run('foodSheet(0)'); a.click('bulk'); assert.deepStrictEqual(rows(), ['', '', '', ''], '空の行が4つ'); assert(/<textarea id="bulk"[^>]* hidden/.test(a.$('#fbody').innerHTML));
  assert.deepStrictEqual(a.json("bulkRows('ごはん、みそ汁\\n\\n りんご半分 ')"), ['ごはん', 'みそ汁', 'りんご半分']); assert.deepStrictEqual(a.json("bulkRows('ごはん1,000グラム')"), ['ごはん1,000グラム']);
  a.$('#bulk').value = 'ごはん\n目玉焼き2個\nりんご半分'; a.click('bulkread');
  assert.strictEqual(a.json('fs.bulk.lines.length'), 3); const n = i => a.run(`bulkN(fs.bulk.lines[${i}])`), g = i => a.run(`pf(fs.bulk.lines[${i}].g)`), one = a.run('bulkUnit(fs.bulk.lines[2])[1]');
  assert(n(1).startsWith('2'), n(1)); assert.strictEqual(g(2), one / 2);
  a.click('bulkinc', { i: '2' }); assert.strictEqual(g(2), one, '半分の次は1つ'); a.click('bulkinc', { i: '2' }); assert.strictEqual(g(2), one * 2);
  for (const w of [1, .5, .25, .125, .125]) { a.click('bulksub', { i: '2' }); assert.strictEqual(g(2), Math.round(one * w * 100) / 100); }
  assert.strictEqual(a.json('getDay(TODAY()).foods.length'), 0, '記録するを押すまで、入らない'); a.click('bulkadd'); assert.strictEqual(a.json('getDay(TODAY()).foods.length'), 3);
});
test('まとめて入れる: 書く欄のすぐ上に、押した後に何が起きるかを書く(食品の表からさがす・確かめてから記録・AIには送らない)。ボタンは「食べ物をさがす」', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(3)'); a.click('bulk'); const h0 = a.$('#fbody').innerHTML; assert(plain(h0).includes(plain(tx(a, 'food.bulk.leadRow'))) && tx(a, 'food.bulk.leadRow').includes('AIには送りません')); a.click('bulkform'); const h = a.$('#fbody').innerHTML;
  const lead = tx(a, 'food.bulk.lead'); assert(lead.includes('AIには送りません') && lead.includes('確かめてから記録'));
  assert(plain(h).includes(plain(lead)) && h.indexOf('id="bulk"') > 0 && plain(h).indexOf(plain(lead)) < plain(h).indexOf(plain(tx(a, 'food.bulk.note'))), '説明は、書く欄より上');
  assert(h.split('<textarea')[0].includes('food.bulk.lead') || plain(h.split('<textarea')[0]).includes(plain(lead)));
  assert.strictEqual(tx(a, 'food.bulk.read'), '食べ物をさがす'); assert(!tx(a, 'food.bulk.note').includes('端末の中だけ'), '同じ事を2回言わない');
});

test('入れる画面のセット: 開いた時に上に出すのは、新しい物から2つまで(直す・消すは出さない)。残りは「セットをすべて見る」から札の中へ。名前は40字まで、一覧では1行', () => {
  const a = load({ guide: 1 }), q = () => a.$('#fbody').innerHTML.split('<div id="fquick">')[1].split('<div class="catrow">')[0];
  a.run("S.sets=[1,2,3,4].map(i=>({id:'st-t'+i,n:'セット'+i,items:[{n:'卵',g:50,v:vec({kcal:100})}]}));foodSheet(0)");
  assert.strictEqual(a.json('LIMITS.setQuick'), 2); assert.deepStrictEqual((q().match(/data-act="useset" data-id="([^"]+)" style/g) || []).map(x => x.match(/st-t\d/)[0]), ['st-t4', 'st-t3'], '新しい物から');
  assert(!q().includes('data-act="editset"') && !q().includes('data-act="delset"'), '直す・消すは、札の中だけ');
  assert(q().includes(`data-act="cat" data-c="set"`) && plain(q()).includes(plain(tx(a, 'food.set.all', { n: 4 }))));
  a.click('cat', { c: 'set' }); const l = a.$('#flist').innerHTML; assert.strictEqual(l.split('data-act="useset"').length - 1, 8, '名前と緑の「+」'); assert.strictEqual(l.split('data-act="editset"').length - 1, 4);
  a.run("S.sets=S.sets.slice(0,2);fs.cat='all';foodList()"); assert(!q().includes('data-act="cat"') && q().split('data-act="useset"').length - 1 === 4, '2つまでなら、リンクは出さない');
  assert.strictEqual(a.json('LIMITS.setName'), 40); assert(/\.quick b\.el1\{white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/.test(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')) && q().includes('<b class="el1">'));
});
test('欄を空にする×: セットの名前の欄の右はしに出る。押すと、字を全部消して、打った時と同じ所を通る(字数の表示・作りかけの名前も空になる)。カーソルは欄に残す。部品は1つ', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:1,n:'麺'});food(0,vec({kcal:100}),{m:1,n:'飯'});foodSheet(1)"); a.click('newset', { from: 'meal' });
  const h = a.$('#fbody').innerHTML; assert(/<div class="clrw"><input id="sn"[^>]*placeholder="[^"]+"[^>]*><button type="button" class="clrb" data-act="clr" data-for="sn" aria-label="[^"]+">×<\/button><\/div>/.test(h), h.slice(0, 900));
  assert.strictEqual(a.run('fs.set.n'), '昼食セット'); let focused = 0; const el = a.$('#sn'); el.value = '昼食セット'; el.id = 'sn'; el.dataset = { max: '40' }; el.focus = () => focused++; // 試しの欄は、番号と上限を持たないので付ける
  a.click('clr', { for: 'sn' }); assert.strictEqual(el.value, ''); assert.strictEqual(a.run('fs.set.n'), ''); assert.strictEqual(focused, 1); assert.strictEqual(a.$('#sn-c').textContent, '0/40字');
  assert.strictEqual(a.run('fs.set.items.length'), 2, '中身は消さない');
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); assert(/\.clrb\{[^}]*width:44px;height:44px/.test(HTML) && HTML.includes('.clrw>input:placeholder-shown+.clrb{display:none}'), '押す所は40px以上。字が無い時は出さない');
  ['sn', 'nick', 'snsname', 'snsnm', 'setsnsnm', 'rg-n', 'nf-n', 'aq-n', 'dn'].forEach(i => assert(APPSRC.includes(`clrWrap('${i}',`), '名前を入れる欄には、全部消す×: ' + i)); assert(APPSRC.includes("clrWrap('xn'+i,"));
  for (const m of APPSRC.matchAll(/clrWrap\([^`]*`(<input[^`]*)/g)) assert(m[1].includes('placeholder='), '×を出す欄には placeholder が要る: ' + m[1].slice(0, 80));
  assert.strictEqual(APPSRC.split('class="clrb"').length - 1, 1); a.run('exSheet();exsOpen(null)'); assert(a.$('#xbody').innerHTML.includes('data-act="clr" data-for="sn"'), '運動のセットの名前にも、同じ部品');
});
test('メーター: 食事を入れると、今日ここまでが食事ごとに積まれて出る。糖質・脂質は「あと◯まで」だけで、増やすことをすすめない。数字をかくす人にカロリーを出さない', () => {
  const a = load({ guide: 1 }), m = i => a.json('meterOf()').find(x => x.i === a.run(i)), b = () => a.$('#fbody').innerHTML;
  a.run("food(0,vec({kcal:500,p:20,f:10,c:80}),{m:0,n:'朝のごはん'});food(0,vec({kcal:300,p:10,f:5,c:40}),{m:1,n:'昼のめん'});foodSheet(1)");
  assert.strictEqual(m('IX.kcal').v, 800); assert.deepStrictEqual(m('IX.kcal').parts.slice(0, 3), [500, 300, 0]); assert.strictEqual(m('IX.p').v, 30); assert.strictEqual(m('IX.p').st, 'under');
  assert(a.$('#fbar').innerHTML.includes('class="mtm"'), '入れる窓の帯に、小さいメーター'); assert(/たんぱく質\s*10\s*g/.test(plain(a.$('#fbar').innerHTML)), '棒だけでなく、この食事の分の数も出す: ' + plain(a.$('#fbar').innerHTML));
  a.click('mealview', { m: '1' }); assert(plain(b()).includes('しっかりめに') && a.run('LIMITS.mealP') === 40, '1食で40gより多くは、すすめない'); assert(b().indexOf('class="mtc"') === 0 || b().indexOf('class="mtc"') < b().indexOf('class="mtl"'), '入れた物の一覧より上');
  assert(!a.$('#fbar').innerHTML.includes('class="mtm"'), '確認の画面では、2つ出さない'); assert(plain(b()).includes('たんぱく質が、あと'));
  assert(plain(a.run("meterTx(meterOf().find(x=>x.i===IX.f))")).includes('まで'));
  assert(a.run('eggP()') > 5 && a.run('eggP()') < 8, '卵1個のたんぱく質'); assert(/卵で約\s*\d+\s*個ぶん/.test(plain(b())) && plain(b()).includes('夕食は'), '足りない分を、食べ物の数でも言う');
  a.run('S.hideK=true;mealDraw()'); const c = b().slice(b().indexOf('class="mtc"'), b().indexOf('class="mtl"')); assert(!c.includes('800') && !c.includes('kcal') && !c.includes('500'), c.slice(0, 400));
  a.run("S.hideK=false;food(0,vec({kcal:9000}),{m:2,n:'夕の山'});fs.m=2;mealDraw()"); assert.strictEqual(m('IX.kcal').st, 'over'); assert(plain(b()).includes('少しずつならせます') && !/食べすぎ|ダメ/.test(b()));
  a.run("S.days[cur].foods=[];mealDraw()"); assert(!b().includes('class="mtc"'), '1品も無い時は出さない');
});
test('食事ごとのかたより: 3食そろった日が14日たまると、履歴に出る。お酒の日・朝昼が軽い日の夜の多さは、4日ずつ・150kcal から。責めない言い方', () => {
  const a = load({ guide: 1 }), fill = (n, f) => a.run(`S.days={};for(let i=1;i<=${n};i++){const k=shift(TODAY(),-i);S.days[k]={foods:(${f})(i).map((v,m)=>({id:'b'+i+'-'+m,n:'x',g:100,m,v})),ex:[]}}`);
  fill(13, 'i=>[vec({kcal:400}),vec({kcal:600}),vec({kcal:700})]'); assert.strictEqual(a.run('mealBias()'), null, '13日では出さない');
  fill(20, 'i=>[vec({kcal:500}),vec({kcal:600}),vec({kcal:700})]'); let b = a.json('mealBias()'); assert.deepStrictEqual([b.n, b.pct[2], b.drink, b.light], [20, 39, 0, 0]); a.run("tab='history';render()"); assert(plain(a.view()).includes('大きなかたよりはありません'));
  fill(20, 'i=>[vec({kcal:300}),vec({kcal:500}),vec(i%2?{kcal:1300,alc:10}:{kcal:800})]'); b = a.json('mealBias()'); assert.strictEqual(b.drink, 500); assert(b.pct[2] >= 45); a.run('render()'); const v = plain(a.view()); assert(/お酒の日の夜は、飲まない日より\s*500\s*kcal\s*多め/.test(v), v.slice(0, 600)); assert(!/取りすぎ|食べすぎ|ダメ/.test(v));
  fill(20, 'i=>i%2?[vec({kcal:100}),vec({kcal:300}),vec({kcal:1200})]:[vec({kcal:500}),vec({kcal:700}),vec({kcal:700})]'); assert.strictEqual(a.json('mealBias()').light, 500);
  fill(20, 'i=>i<4?[vec({kcal:300}),vec({kcal:500}),vec({kcal:1300,alc:10})]:[vec({kcal:300}),vec({kcal:500}),vec({kcal:800})]'); assert.strictEqual(a.json('mealBias()').drink, 0, 'お酒の日が3日では言わない');
  fill(20, 'i=>[vec({kcal:300}),vec({kcal:500})]'); assert.strictEqual(a.run('mealBias()'), null, '夕食の無い日(付け忘れ)は数えない');
  a.run('S.hideK=true'); fill(20, 'i=>[vec({kcal:300}),vec({kcal:500}),vec(i%2?{kcal:1300,alc:10}:{kcal:800})]'); assert(!/500|kcal/.test(plain(a.run('biasCard()'))));
});

test('切りかえ: 印の無い端末では、保存の名前も画面も前と同じ。印のある端末では、置き場所ごとに記録が分かれる', () => {
  const a = load({ guide: 1 }); assert.deepStrictEqual(a.json('[SLOTS,SLOT,KEY,slotBar()]'), [false, 0, 'karada.v1', '']); assert(!a.view().includes('slotb'));
  a.run('slotGo(1)'); assert(!a.reloads && !('karada.slot' in a.store), '印が無ければ、切りかわらない');
  const old = load({ guide: 1 }, { 'karada.slot': '2' }); assert.strictEqual(old.run('SLOT'), 0, '印が外れたら、メインに戻る');
  const m = load({ guide: 1 }, { 'karada.slots': '1' }), main = m.store['karada.v1'];
  let put = ''; m.$('#view .datebar h1').insertAdjacentHTML = (w, h) => { put = h; }; m.view();
  assert(/data-act="slot" data-v="1"/.test(put) && plain(put).trim() === 'メイン' && (put.match(/<s/g) || []).length === 4 && put.includes('<s class="on"></s><s>'), '日付の下に、今の名前と点。押すと次へ: ' + put);
  m.click('slot', { v: '1' }); assert(m.reloads && m.store['karada.slot'] === '1');
  const t1 = load(undefined, { 'karada.slots': '1', 'karada.slot': '1', 'karada.v1': main });
  assert.deepStrictEqual(t1.json('[SLOT,KEY,CKEY,SNSKEY]').map(x => String(x).replace(/^[^~]*(~|$)/, '$1')), ['', '~1', '~1', '~1']);
  t1.run("S.guide=1;S.nick='てすと';save()"); assert(t1.store['karada.v1~1'].includes('てすと')); assert.strictEqual(t1.store['karada.v1'], main, 'メインの記録には、さわらない');
});
test('切りかえ: 上の帯(今日の日付もふくむ)を横に引くと、次か前へ。端まで行ったら回る。画面の端から・たてに動いた・窓が開いている時は動かない。引いた指で、押した事にはならない', () => {
  const mk = n => { const a = load(undefined, { 'karada.v1': '{"guide":1}', ['karada.v1~' + n]: '{"guide":1}', 'karada.slots': '1', 'karada.slot': String(n) }); a.put({ innerWidth: 375 }); return a; };
  const pull = (a, x0, x1, y1 = 20, on = true) => { const f = (k, e) => (a.handlers[k] || []).forEach(h => h(e)), tg = { closest: q => on && q.includes('.datebar') ? {} : null }; f('touchstart', { touches: [{ clientX: x0, clientY: 20 }], target: tg }); f('touchend', { changedTouches: [{ clientX: x1, clientY: y1 }], target: tg }); return a.store['karada.slot']; };
  assert.strictEqual(pull(mk(1), 250, 120), '2', '左へ=次'); assert.strictEqual(pull(mk(1), 120, 250), '0', '右へ=前'); assert.strictEqual(pull(mk(3), 250, 120), '0', '最後の次は、はじめ'); assert.strictEqual(pull(mk(0), 120, 250), '3', 'はじめの前は、最後');
  assert.strictEqual(pull(mk(1), 10, 200), '1', '端からは、iPhone の「戻る」'); assert.strictEqual(pull(mk(1), 250, 120, 120), '1', 'たてに動いた'); assert.strictEqual(pull(mk(1), 250, 120, 20, false), '1', '帯の外'); assert.strictEqual(pull(mk(1), 250, 210), '1', '少しだけ');
  const o = mk(1); o.run("document.body.classList.add('open')"); assert.strictEqual(pull(o, 250, 120), '1', '窓が開いている');
  const b = mk(1); pull(b, 120, 250); b.click('slot', { v: '2' }); assert.strictEqual(b.store['karada.slot'], '0', '引いた直後の「押した」は数えない');
  const c = mk(1); c.click('slot', { v: '2' }); assert.strictEqual(c.store['karada.slot'], '2');
});
test('切りかえ: 「新しい人」は、入るたびにまっさら。そこで作ったIDだけを、ほかへ移ってから消す', async () => {
  const id = 'a'.repeat(48), used = 'b'.repeat(48);
  const a = load({ guide: 1 }, { 'karada.slots': '1', 'karada.v1~3': '{"guide":1}', 'karada.v1~1': '{"guide":1}' });
  a.run('slotGo(3)'); assert(!('karada.v1~3' in a.store) && 'karada.v1~1' in a.store && 'karada.v1' in a.store, '新しい人の分だけ空にする');
  const n = load(undefined, { 'karada.slots': '1', 'karada.slot': '3' }); n.run(`slotMade('${id}')`); assert.deepStrictEqual(JSON.parse(n.store['karada.slotdel']), [id]);
  a.run(`slotMade('${used}')`); assert(!('karada.slotdel' in a.store), 'ほかの置き場所で作ったIDは、消す物に入れない');
  const b = load({ guide: 1 }, { 'karada.slots': '1', 'karada.slotdel': JSON.stringify([id, used]), 'karada.cloud~2': JSON.stringify({ token: used }) });
  b.run('var did=[];crpc=async(f,x)=>{did.push([f,x.p_token])}'); await b.run('slotClean()');
  assert.deepStrictEqual(b.json('did'), [['kr_delete', id]], 'どこかで使っているIDは消さない'); assert.deepStrictEqual(JSON.parse(b.store['karada.slotdel']), []);
  const c = load({ guide: 1 }, { 'karada.slots': '1', 'karada.slotdel': JSON.stringify([id]) }); c.run("crpc=async()=>{throw Error('net')}"); await c.run('slotClean()');
  assert.deepStrictEqual(JSON.parse(c.store['karada.slotdel']), [id], '圏外なら、次の時にもう一度');
});
test('目標: 1つだけ初期値に戻せる。カロリーは、変える前の数を覚えて戻せる。変えていない時は出さない', () => {
  const a = load({ guide: 1, kcal: 2100 }); a.run("tab='goals'"); const p = a.run('IX.p');
  assert(!a.view().includes('data-act="my1"') && !a.view().includes('data-act="kc0"'));
  a.run(`S.my={[${p}]:[90,150],[IX.f]:[30,50]};save()`); const v = a.view(); assert.strictEqual((v.match(/data-act="my1"/g) || []).length, 2); assert(/初期値\s*[\d.]+〜[\d.]+\s*に戻す/.test(plain(v)));
  a.click('my1', { i: String(p) }); assert.deepStrictEqual(Object.keys(a.json('S.my')), [String(a.run('IX.f'))], '押した1つだけ');
  a.change({ id: 'kc', value: '1900' }); assert.deepStrictEqual(a.json('[S.kcal,S.kcal0]'), [1900, 2100]); a.change({ id: 'kc', value: '1800' }); assert.strictEqual(a.run('S.kcal0'), 2100, '2回変えても、はじめの数');
  assert(plain(a.view()).replace(/\s/g, '').includes('前の2100kcalに戻す')); a.click('kc0'); assert.deepStrictEqual(a.json('[S.kcal,S.kcal0]'), [2100, null]);
  assert(/ label\.mine input\{/.test(HTML) && !/[ }]\.mine input\{/.test(HTML), '変えた行の欄を、22px に縮めない');
});
test('みんなの日記: 自分の日記は「修正」と「…」の「この日記を削除」でいつでも直せる・消せる。食べた記録は残る', async () => {
  const a = await snsOpen({}), id = a.run("postId(TODAY(),'m0')"), day = a.run('TODAY()');
  a.run("food(0,vec({kcal:300}),{m:0,n:'バナナ'});putPost(TODAY(),'m0','あさ',false,null,'flow')"); a.click('snsnew'); await tick();
  const e = a.json('snsV.items').find(x => x.id === id), foods = a.json('getDay(TODAY()).foods'); assert(foods.length && snsView(a).includes('data-act="snsedit"'));
  a.run(`snsOwnSheet(${JSON.stringify(e)})`); assert(a.sheet().includes('data-act="snsdel"'));
  a.click('snsdel', { day, id }); assert.strictEqual(a.run(`!!noteById('${day}','${id}')`), false); assert.deepStrictEqual(a.json('getDay(TODAY()).foods'), foods, '食べた記録は残る');
});
/* ===== 判定と、入れた瞬間の画面(経緯 2026-12-31) ===== */
test('判定: 同じ日は、今日の画面・日ごとの行・カレンダー・王冠・画像のどれで見ても同じ(繰り越しで目安が動いた日も)', () => {
  const a = load({ guide: 1 }); a.run('S.span=3;for(let k=1;k<13;k++)flat(k,k%4===1?3200:k%4===2?1500:2050);food(13,vec({kcal:200}));');
  const cal = a.run('calCard()'), cls = { over: 'over', ok: 'ok', under: 'under', part: 'miss' }, col = { over: 'over', ok: 'ok', under: 'low', part: 'sub' }, seen = new Set();
  a.run("tab='history'"); const hist = a.view(); a.run("tab='today'");
  let moved = 0;
  for (let k = 1; k <= 13; k++) {
    const V = a.json(`dayVerdict(day(${k}))`), key = a.run(`day(${k})`); seen.add(V.st); if (V.lo !== a.run('targets()[0][0]')) moved++;
    assert(new RegExp(`class="d num ${cls[V.st]}" data-act="goto" data-k="${key}"`).test(cal), key + ' カレンダー ' + V.st);
    assert(new RegExp(`class="hrow" data-act="goto" data-k="${key}"[\\s\\S]*?<b class="num" style="color:var\\(--${col[V.st]}\\)">`).exec(hist)[0].split('hrow').length === 2, key + ' 行');
    assert.strictEqual(a.run(`crownOf('${key}').state`), V.st);
    a.run(`cur='${key}'`); assert(a.view().includes(`class="pc num" style="color:var(--${col[V.st]})"`), key + ' 今日の画面');
    const c = a.json(`cardData('${key}',cardDefault()).total`); assert.deepStrictEqual([c.lo, c.hi], [V.lo, V.hi], key + ' 画像の目安');
  }
  assert(moved > 5 && ['over', 'ok', 'under', 'part'].every(x => seen.has(x)), [...seen] + ' ' + moved);
});
test('判定: 今日は、下限に届くまで「少なめ」と言わない(行・カレンダー・数字をかくす人の画面)。届けば範囲内、こえれば多め', () => {
  const a = load({ guide: 1 }), cal = () => a.run('calCard()').match(/class="d num ([a-z]*) today"/)[1], row = () => a.run("dayRow(dayLine(TODAY()),4000,{head:'',sub:''})"), low = a.run('WORD.under');
  a.run('food(0,vec({kcal:234}),{m:0})'); assert.strictEqual(cal(), 'going'); assert(!row().includes(low) && !row().includes('--low'));
  a.run('food(0,vec({kcal:1286}),{m:1})'); assert.strictEqual(cal(), 'going'); assert(!row().includes(low));
  a.run('S.hideK=true'); assert(!textOf(heroOf(a).split('class="mtd"')[0]).includes(low) && !row().includes(low)); a.run('S.hideK=false');
  a.run('food(0,vec({kcal:600}),{m:2})'); assert.strictEqual(cal(), 'ok'); a.run('food(0,vec({kcal:2000}),{m:2})'); assert.strictEqual(cal(), 'over');
  a.run('food(1,vec({kcal:1500}))'); assert.strictEqual(a.run('dayVerdict(day(1)).st'), 'under', '過ぎた日は、少なめと言う');
});
test('判定: 目安(dayRanges)は、どの日でも、その日を開いた画面(viewStats)と同じ。数えない日・記録の無い日・おやすみ・予定・30日のあき・先の日も', () => {
  const same = (a, name) => { for (const sp of [1, 2, 3, 7]) { a.run(`S.span=${sp}`); for (let k = 14; k >= -3; k--) { const q = a.json(`(cur=day(${k}),[dayRanges()(cur),(v=>[v.lo,v.hi])(viewStats())])`); assert.deepStrictEqual(q[0], q[1], `${name} span${sp} ${k}日前`); } } a.run('S.span=3;cur=day(4)'); };
  let a = load({ guide: 1 }); a.run('for(let k=2;k<13;k++)flat(k,3200);S.days[day(4)]={foods:[],ex:[]};food(4,vec({kcal:300}));delete S.days[day(6)];rest(8);flat(0,2100)'); same(a, '多めの後');
  assert(a.run('viewStats().adj') > 0 && a.run('dayVerdict(cur).st') === 'part'); const c = a.json('cardData(cur,cardDefault()).total'); assert.deepStrictEqual([c.lo, c.hi], a.json('[viewStats().lo,viewStats().hi]'), '少しだけの日の画像');
  a = load({ guide: 1 }); a.run('for(let k=1;k<9;k++)flat(k,1400);food(0,vec({kcal:300}))'); same(a, '少なめの後');
  a = load({ guide: 1 }); a.run('flat(40,4000);flat(41,4000);flat(5,3000)'); same(a, 'あいた後');
});
test('栄養素の一覧のカロリーの行: 数字をかくす人の今日は、途中なら「少なめ」と言わない。過ぎた日は「あと◯kcal」と言わない', () => {
  const a = load({ guide: 1 }), row = () => textOf(a.run('nutRows(viewStats(),"X").row(IX.kcal).h')); a.run('food(0,vec({kcal:500}));food(1,vec({kcal:1500}))');
  a.run('S.hideK=true'); assert(row().includes(a.run("t('day.going')"))); a.run('cur=day(1)'); assert(row().includes(a.run('WORD.under'))); a.run('S.hideK=false'); assert(!/あと/.test(row()), row());
});
test('過ぎた日: 「あと◯食べられます」「明日で足せます」と言わない。次に食べる物もすすめない', () => {
  for (const kcal of [100, 1500, 2000, 3000]) for (const hide of [false, true]) {
    const a = load({ guide: 1 }); a.run(`food(1,vec({kcal:${kcal},p:20,f:10,c:60}),{m:0});S.hideK=${hide};cur=day(1)`);
    const hero = textOf(heroOf(a)); assert(!/食べられます|あと\s*\d/.test(hero) && !hero.includes(a.run("t('today.lack.lead')")), hero);
    a.click('mealview', { m: '0' }); const c = textOf(a.$('#fbody').innerHTML.split('class="mtl"')[0]); assert(!/食べられます|あと\s*\d|明日|夕食で/.test(c), c);
    if (hide) assert(!c.includes('kcal') && !hero.split('糖質')[0].includes(String(kcal)));
  }
  const a = load({ guide: 1 }); a.run('food(0,vec({kcal:500}));cur=day(3)'); assert(!textOf(heroOf(a)).includes('食べられます'), '記録の無い日'); a.run('cur=TODAY()'); assert(textOf(heroOf(a)).includes('食べられます'));
});
test('画像: 運動を引く割合が100%でない時は、引いた分も書く。食べた − 引いた分 = 差し引き', () => {
  const a = load(); a.run('food(0,vec({kcal:1031}));exr(0,125);S.exRate=80'); const t = a.json('cardData(TODAY(),cardDefault()).total');
  assert.strictEqual(t.eat - t.off, t.net); assert(new RegExp(`125kcal[^|]*${t.off}kcal`).test(drawn(a)), drawn(a));
  a.run('S.exRate=100'); assert.strictEqual(a.json('cardData(TODAY(),cardDefault()).total').off, null);
});
test('おやすみの日: 食べた量と3つの数は出す。判定の色・言葉・ほめ言葉は出さない', () => {
  const a = load({ guide: 1 }); a.run('food(0,vec({kcal:3170,p:90,f:100,c:500}),{m:0});rest(0)');
  const h = heroOf(a); assert(textOf(h).includes('3170') && textOf(h).includes('たんぱく質') && !/class="mtr (over|under|ok)/.test(h) && !/多め|少なめ|あと\s*\d/.test(textOf(h.split('class="wtop"')[0])), textOf(h));
  assert.strictEqual(a.run('meterSay(meterOf(),0)'), a.run("t('today.msg.rest')"));
});
test('数字の無い栄養素: カロリーだけの日は 0 でなく「—」で、「あと」を言わない。一部だけ無い時は「以上」。ほめ言葉も出さない', () => {
  const a = load({ guide: 1 }), mt = () => textOf(heroOf(a).match(/<div class="mtd">[\s\S]*?<\/div><\/div>/)[0]);
  a.run('food(0,vec({kcal:800}),{m:2})'); assert(mt().includes('—') && !/0\s*g|あと|※/.test(mt()), mt());
  assert.notStrictEqual(a.run('meterSay(meterOf(),2)'), a.run("t('meter.say.ok')"));
  a.run('food(0,vec({kcal:200,p:20,f:5,c:10,sug:9,fib:1}),{m:1})'); assert(/20\s*g以上/.test(mt()) && !mt().includes('※'), mt());
  a.run("foodSheet(2)"); assert(textOf(a.$('#fbar').innerHTML).includes('—')); a.run('foodSheet(1)'); assert(!/—|以上/.test(textOf(a.$('#fbar').innerHTML)), '数字のそろった食事には付けない');
  a.run('S.days={};food(0,vec({kcal:800,p:0,f:0,c:0,sug:0,fib:0}),{m:2})'); assert(!mt().includes('—'), '本当の0は0');
});
test('まとめて入れる: 入れる前に、合計のカロリー・糖質・たんぱく質が下の帯に出て、量を変えると変わる', () => {
  const a = load({ guide: 1 }); a.run("foodSheet(0);fs.bulk={text:'ごはん150グラム、納豆1パック',lines:null};bulkDraw();fs.bulk.lines=parseBulk(fs.bulk.text,0);bulkList()");
  const nums = () => [...a.run('bulkSum(bulkReady())').matchAll(/<b class="num">([\d.]+)/g)].map(m => +m[1]), n = nums(), want = a.json('(x=>[r0(x.t[IX.kcal]),x.t[IX.sug],x.t[IX.p]])(totals({foods:bulkReady().map(bulkRec),ex:[]}))');
  assert.strictEqual(n.length, 3); n.forEach((v, i) => assert(Math.abs(v - want[i]) <= .5, n + ' / ' + want));
  a.run("fs.bulk.lines[0].g='300'"); assert(nums().every((v, i) => v > n[i])); a.run('S.hideK=true'); assert(!a.run('bulkSum(bulkReady())').includes('kcal'));
  assert(/g\.dataset\.act==='bulkadd'\?bulkSum\(bulkReady\(\)\)/.test(APPSRC), '「記録する」と同じ帯に出す(いつも見える)');
});
test('入れた合図: ＋で入れた瞬間に、下の帯に、もう記録した事が言葉で出る', () => {
  const a = load({ guide: 1 }), bar = () => textOf(a.$('#fbar').innerHTML), say = a.run("t('meal.logged',{meal:MEALS[0]})");
  a.run('foodSheet(0)'); assert(!bar().includes(say)); a.run("addCopies([{n:'x',g:50,v:vec({kcal:100})}],0)"); assert(bar().includes(say), bar());
});
test('見た目: 背の低い画面だけ、3つの栄養素を横に並べて、目安の行より上に置く', () => { // 本当の位置は Chrome で測った(375×667・390×664・320×568)
  const m = HTML.match(/@media \(max-height:700px\)\{\n([\s\S]*?)\n\}/)[1]; assert(/\.mtd\{display:grid;grid-template-columns:repeat\(3/.test(m) && /\.hero>\.bar-l\{order:2\}/.test(m) && /\.mrow button\{min-height:44px\}/.test(m));
});
/* ===== 通しの点検で見つけた数字と英語の直し(版160のあと) ===== */
test('会社の調味料・漬物・粉: 100gのままにせず、同じ仲間の一般の食品の量がはじめに入る。100gも選べる', () => {
  const a = load();
  for (const [id, like] of [['jp-12305', 'jp-0598'], ['jp-6062', 'jp-2031'], ['jp-5871', 'jp-2031'], ['jp-9466', 'jp-2024'], ['jp-5973', 'jp-0405'], ['jp-12703', 'jp-0405'], ['jp-12704', 'jp-0405'],
    ['jp-12118', 'jp-0233'], ['jp-12701', 'jp-0226'], ['jp-12216', 'jp-0195'], ['jp-5976', 'jp-0186'], ['jp-6010', 'jp-0186'], ['jp-5912', 'jp-0659'], ['jp-12282', 'jp-1171'],
    ['jp-12283', 'jp-1170'], ['jp-12284', 'jp-1170'], ['jp-12286', 'jp-1170'], ['jp-12287', 'jp-1170'], ['jp-12289', 'jp-1170'], ['jp-12293', 'jp-0359']]) {
    assert.deepStrictEqual(a.json(`UNIT['${id}']`), a.json(`UNIT['${like}']`), id);
    assert(a.json(`UNIT2['${id}']`).some(u => u[1] === 100), id + ' の100g');
  }
});
test('お酒の付くセット: アルコールの量が入り、公式のカロリーと合う', () => {
  const a = load();
  for (let n = 5653; n <= 5657; n++) {
    const v = a.json(`(f=>['kcal','p','f','c','alc'].map(k=>f[2+N.findIndex(x=>x[0]===k)]))(FOODS[FID.indexOf('jp-${n}')])`), [kcal, p, f, c, alc] = v;
    assert(alc > 0 && Math.abs(4 * p + 9 * f + 4 * c + 7 * alc - kcal) < 1, `jp-${n} ${v}`);
    assert(a.run(`FOODS[FID.indexOf('jp-${n}')][0]`).includes('お酒'), '名前でお酒入りと分かる ' + n);
  }
});
test('大戸屋の牡蠣フライ2個: 空白の違いだけの、同じ名前は無い', () => {
  const names = load().json("FOODS.map(f=>f[0]).filter(n=>n.includes('牡蠣フライ')&&n.includes('大戸屋'))");
  assert.strictEqual(new Set(names.map(n => n.replace(/\s/g, ''))).size, names.length, names.join());
});
test('会社の商品: 糖質が炭水化物より多い行は、道具がエラーにする', () => {
  const B = require('../tools/build_foods.js'), LIB = require('../tools/foods_lib.js'), f = path.join(require('os').tmpdir(), `sug-${process.pid}.csv`);
  const src = fs.readFileSync(LIB.FILES.foods, 'utf8'), head = src.replace(/^\uFEFF/, '').split(/\r?\n/)[0].split(',');
  const at = head.indexOf('sug:糖質(g)'), lines = src.split('\n'), i = lines.findIndex(l => l.startsWith('jp-11218,'));
  const cells = lines[i].split(','); assert(at > 0 && cells.length === head.length && cells[at] === '');
  cells[at] = '999'; lines[i] = cells.join(',');
  fs.writeFileSync(f, lines.join('\n'));
  const errors = B.generate({ foods: f }).errors;
  fs.unlinkSync(f);
  assert(errors.some(e => /糖質.*炭水化物/.test(e)), errors.join('\n'));
});
test('英語: 1つのときは単数形。文どうしのあいだは空ける。「食べなかった」を押すボタンと、付いた印は別の言葉', () => {
  const a = load({ guide: 1 }, {}, undefined, 'en');
  for (const k of ['meal.fold.count', 'hist.week.meals', 'weight.goal.weeks', 'weight.goal.toYear', 'cloud.who.last', 'meter.egg']) {
    const [one, two] = a.json(`[1,2].map(n=>t('${k}',{n,count:n,day:'x'}))`);
    assert(one !== two.replace('2', '1'), k + ' ' + one);
  }
  a.run('S.days={};food(0,vec({kcal:100}),{m:0})');
  assert(/>1 item<\/span><span class="mo mbtn"><svg[^]*?<\/svg>[A-Z]/.test(a.view()), '今日の画面の1品');
  a.run("tab='goals'"); assert(!/\)\.\S/.test(textOf(a.view())), '目標の画面');
  assert(a.run("joinSentences('A.','B.')") === 'A. B.' && a.run("t('nutsheet.body.eatenMark')").startsWith(' '));
  a.run("tab='settings';C={token:'K',gone:1,known:{},queue:[]}"); assert(!/[a-z]\.[A-Z]/.test(textOf(a.view())), '使えないIDの知らせ'); a.run('C=null');
  assert.notStrictEqual(a.run("t('skip.btn')"), a.run("t('skip.label')"));
  assert.strictEqual(load().run("joinSentences('あ。','い。')"), 'あ。い。');
});

test('SNS 顔の絵: キャラクター9人。ミーは今日の画面と同じ絵(写しを持たない)。ほかの8人は CHARA', async () => {
  const a = await snsOpen({}), L = a.json('SNSFACES').filter(f => f[0].startsWith('c:')), face = v => a.run(`snsFace({who:'x',name:'あ',face:'${v}'})`);
  assert.deepStrictEqual(L.map(f => f[1]).filter(k => k !== 'mi').sort(), a.json('Object.keys(CHARA)').sort());
  L.forEach(f => assert(face(f[0]).includes('<svg') && !/undefined|NaN/.test(face(f[0])), f[0])); assert(!('mi' in a.json('CHARA')) && face('c:mi').includes('data-who="mi"'));
});
test('SNS 自分の写真のアイコン: 送ると番号だけが顔に付き、絵は別にまとめて読む。形のちがう物・大きすぎる物は送らない。読めない時は表示名の1字', async () => {
  const a = await snsOpen({}), jpg = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(300);
  for (const bad of ['', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,/9j/"><b>', 'data:image/jpeg;base64,/9j/' + 'A'.repeat(40000)]) assert.strictEqual(await a.run(`snsApi.facePut(${JSON.stringify(bad)}).then(()=>'ok',e=>e.message)`), 'bad_arg');
  await a.run(`snsApi.facePut('${jpg}')`); const f = a.run('SNSME.face'); assert(/^p:[0-9a-f]{8}$/.test(f)); assert(!a.store['karada.v1'].includes(jpg), '記録には入れない');
  assert(a.run('snsFace(SNSME)').includes('--av:'), '届くまでは1字'); await tick(); await tick();
  assert(a.run('snsFace(SNSME)').includes(`<img alt="" src="${jpg}">`)); a.run(`FACEIMG.set('${f}',null)`); assert(a.run('snsFace(SNSME)').includes('--av:'), '知らせた写真は、もう出さない');
  await a.run("snsApi.face('c:mf')"); assert.deepStrictEqual(snsCall(a, 'sn_face_imgs', { p_whos: [a.run('SNSME.who')] }), [], 'ほかを選ぶと、写真は消える');
});
test('写真を合わせる: 大きさは1〜4。どこへ動かしても、丸の中に絵の外(白い所)が出ない', () => {
  const a = load({ guide: 1 }), box = o => a.json(`(f=>[fcBox(f),f])(${JSON.stringify(o)})`);
  for (const [w, h] of [[1200, 800], [300, 1200], [50, 50]]) for (const z of [1, 2.5, 4]) for (const x of [-3, 0, .5, 1, 9]) for (const y of [-3, .5, 9]) {
    const [[X, Y, d]] = box({ src: { width: w, height: h }, z, x, y }); assert(X >= -1e-6 && Y >= -1e-6 && X + d <= w + 1e-6 && Y + d <= h + 1e-6 && Math.abs(d - Math.min(w, h) / z) < 1e-6, [w, h, z, x, y].join());
  }
});

test('ブロミー: 目安をこえた瞬間だけとり乱し、押すと落ち着く。開き直した時・下がった時は、おどろかない', () => {
  const a = load({ guide: 1 }), line = st => a.run(`coachLine('${st}')`);
  a.run('coachOn=null'); assert(!line('over').includes('gasp'), '開いた時にもう多めなら、いつもの言葉');
  a.run('coachOn=null'); line('ok'); assert(line('over').includes('coach gasp')); assert(line('over').includes('coach gasp'), '描き直しても同じ');
  a.run('coachTap=1'); assert(!line('over').includes('gasp')); line('ok'); a.run('coachTap=0'); assert(line('over').includes('gasp'), '一度もどって、またこえた');
  assert(a.json('ZMI.gasp').length >= 8);
});
test('みんなの日記: 開いてすぐ、人の日記。決めてもらう事と説明は、その後ろ', async () => {
  const a = await snsOpen({}), h = snsView(a), card = h.indexOf('class="card snsc'), auto = h.indexOf('snsauto'), hint = h.indexOf('snshint');
  assert(card > 0 && auto > card && hint > card, [card, auto, hint].join());
});

/* ===== 点検2回目の直し(版165):公開・書きかけ・修正・削除 ===== */
/* 窓の下のボタンと欄を、×の時に読めるようにする(run.js の画面は、一覧でさがす物を持たないため) */
const typedIn = (a, act, v, solo) => a.run(`document.querySelectorAll=q=>q.includes('.go[data-act]')?[{dataset:{act:'${act}'${solo ? ",solo:''" : ''}},classList:{contains:()=>false}}]:q.includes('textarea')?[{type:'textarea',value:'${v}',defaultValue:''}]:[]`);
const isOpen = a => a.run("document.body.classList.contains('open')");
const NANA1 = "{n:'バナナ',g:100,v:vec({kcal:90})}";
test('版165 公開: 日記の窓から食べ物を入れても、保存するまで公開しない。「自分だけ」を選んでいれば、非公開で残る', async () => {
  const a = await snsOpen({}); a.run("S.snsAuto=true;cur=TODAY();postSheet('m1')"); a.click('pubsel', { v: '' }); a.$('#ptx').value = 'ひみつ';
  a.click('pfood'); a.run(`addCopies([${NANA1}],1)`);
  assert.strictEqual(a.run("postOf(TODAY(),'m1')"), undefined, '入れただけでは、日記を作らない');
  a.click('close'); assert.deepStrictEqual(a.json('[pd.key,pd.want]'), ['m1', '']); a.click('psave');
  assert.deepStrictEqual(a.json("[postOf(TODAY(),'m1').text,pubOf(postOf(TODAY(),'m1'))]"), ['ひみつ', '']);
  a.run("postSheet('m2')"); a.click('pfood'); a.run(`addCopies([${NANA1}],2)`); a.click('close'); a.run('closeSheet()'); assert.strictEqual(a.run("postOf(TODAY(),'m2')"), undefined, '保存せずに閉じたら、出さない');
  a.run(`foodSheet(0);addCopies([${NANA1}],0)`); assert.strictEqual(a.run("postOf(TODAY(),'m0').pub"), 'flow', '日記の窓を通らない時は、今までどおり');
});
test('版165 公開: 食べ物を全部消す・移すと、文の無い公開の日記も外れる。「元に戻す」で戻る。「自分で選ぶ」に変えた後は公開されない', async () => {
  const mk = async () => { const a = await snsOpen({}); a.run(`S.snsAuto=true;cur=TODAY();foodSheet(1);addCopies([${NANA1}],1)`); assert.strictEqual(a.run("postOf(TODAY(),'m1').pub"), 'flow'); return a; };
  const post = a => a.run("pubOf(postOf(TODAY(),'m1'))"), id = "getDay(TODAY()).foods[0].id";
  let a = await mk(); a.run(`closeSheet();delRecs(TODAY(),[{key:'foods',id:${id}}])`); assert.strictEqual(a.run("postOf(TODAY(),'m1')"), undefined);
  a.click('undo'); assert.strictEqual(post(a), 'flow', '元に戻す'); assert.strictEqual(a.run("getDay(TODAY()).notes.filter(n=>n.post==='m1').length"), 1);
  a.run(`delRecs(TODAY(),[{key:'foods',id:${id}}]);S.snsAuto=false;foodSheet(1);addCopies([${NANA1}],1)`); assert.strictEqual(post(a), '', '自分で選ぶ');
  a = await mk(); a.run('unadd(0)'); assert.strictEqual(a.run("postOf(TODAY(),'m1')"), undefined, '入れる窓で消した時'); a.run('readd(0)'); assert.strictEqual(post(a), 'flow', 'もう一度入れる');
  a = await mk(); a.run(`closeSheet();editFood(${id})`); a.click('emeal', { m: '2' }); a.$('#g').value = '100'; a.click('upfood'); assert.deepStrictEqual(a.json("[getDay(TODAY()).foods[0].m,!!postOf(TODAY(),'m1')]"), [2, false], '別の食事へ移した時');
  // ほかの端末やAIが食べ物だけを消した:残った印で、だまって公開しない
  a = await mk(); a.run(`closeSheet();getDay(TODAY()).foods.length=0;S.snsAuto=false;foodSheet(1);addCopies([${NANA1}],1)`); assert.strictEqual(post(a), '');
  a = await mk(); a.run(`globalThis.said=[];snsSay=x=>said.push(x);closeSheet();getDay(TODAY()).foods.length=0;foodSheet(1);addCopies([${NANA1}],1)`); assert.deepStrictEqual([post(a), a.json('said')], ['flow', [tx(a, 'sns.said.flow')]], '公開のままなら、知らせる');
  // 文を書いた日記は、今までどおり残る
  a = await mk(); a.run(`closeSheet();putPost(TODAY(),'m1','ひるごはん',false,null,'flow');delRecs(TODAY(),[{key:'foods',id:${id}}])`); assert.strictEqual(post(a), 'flow');
});
test('版165 公開: 窓を開いている間に、ほかの端末で「自分だけ」になった・消えた日記は、保存しても公開に戻らない。窓で押した時だけ公開', async () => {
  for (const [open, save, key, box] of [["postSheet('m1')", 'psave', "postOf(TODAY(),'m1')", '#ptx'], ["chatSheet('c1')", 'csave', "chatsOf(TODAY())[0]", '#ctx']]) {
    const mk = async () => { const a = await snsOpen({}); a.run(`cur=TODAY();food(0,vec({kcal:300}),{m:1});note(0,{id:postId(TODAY(),'m1'),text:'ひる',post:'m1',pub:'flow'});note(0,{id:'c1',text:'ひる',chat:true,pub:'flow'});${open}`); a.$(box).value = 'ひる'; return a; };
    const pub = a => a.run(`pubOf(${key})`);
    let a = await mk(); a.click(save); assert.strictEqual(pub(a), 'flow', '変わっていなければ、公開のまま');
    a = await mk(); a.run(`delete ${key}.pub`); a.$(box).value = 'ひる2'; a.click(save); assert.deepStrictEqual([pub(a), a.run(key + '.text')], ['', 'ひる2']);
    a = await mk(); a.run(`delete ${key}.pub`); a.click('pubsel', { v: 'flow' }); a.click(save); assert.strictEqual(pub(a), 'flow', 'この窓で押したら、公開');
    a = await mk(); a.run("S.days[TODAY()].notes=[]"); a.click(save); assert.strictEqual(pub(a), '', '消えていた時も、公開では出し直さない');
    a = await mk(); a.click('pubsel', { v: '' }); a.click(save); assert.strictEqual(pub(a), '');
  }
  const b = await snsOpen({}); b.run("cur=TODAY();postSheet('m0')"); b.$('#ptx').value = 'あさ'; b.click('psave'); assert.strictEqual(b.run("pubOf(postOf(TODAY(),'m0'))"), 'flow', '新しい日記は、窓のとおり');
});
test('版165 雑談: 直していない文は、窓を開いている間に届いた新しい文を、古い文に戻さない', async () => {
  const a = await snsOpen({}); a.run("cur=TODAY();note(0,{id:'c1',text:'古い',chat:true});chatSheet('c1');chatsOf(TODAY())[0].text='新しい'"); a.$('#ctx').value = '古い'; a.click('csave');
  assert.strictEqual(a.run('chatsOf(TODAY())[0].text'), '新しい');
  a.run("chatSheet('c1')"); a.$('#ctx').value = '直した'; a.click('csave'); assert.strictEqual(a.run('chatsOf(TODAY())[0].text'), '直した');
});
test('版165 書きかけ: 参加中の人の日記も、×・窓の外で閉じる前に聞く。写真・出し方の変更も。何も変えていなければ聞かない', async () => {
  const a = await snsOpen({}), asked = () => { a.click('close'); const y = a.run('!!dlg'); if (y) a.run('dlgClose(false)'); return y; };
  a.run("ask=askReal;cur=TODAY();postSheet('m1')"); typedIn(a, 'psave', '', true); assert.strictEqual(asked(), false); assert(!isOpen(a), '空なら、そのまま閉じる');
  a.run("postSheet('m1')"); typedIn(a, 'psave', '書きかけ', true); assert.strictEqual(asked(), true); assert(isOpen(a), '「やめる」で、窓が残る');
  a.run('sheetAt=0'); a.click('shade'); assert(a.run('!!dlg'), '窓の外'); a.run('dlgClose(true)'); assert(!isOpen(a));
  a.run("chatSheet()"); typedIn(a, 'csave', 'ざつだん', true); assert.strictEqual(asked(), true, '雑談'); a.run('closeSheet()');
  a.run("postSheet('m1');pd.nw={full:'F',thumb:'T'}"); typedIn(a, 'psave', '', true); assert.strictEqual(asked(), true, '選んだ写真'); a.run('pd.nw=undefined;closeSheet()');
  a.run("note(0,{id:postId(TODAY(),'m1'),text:'ひる',post:'m1',pub:'flow'});postSheet('m1')"); assert.strictEqual(asked(), false); a.run("postSheet('m1')"); a.click('pubsel', { v: '' }); assert.strictEqual(asked(), true, '「自分だけ」を押して、保存していない');
});
test('版165 修正: 「修正」から開くと、前の文が欄に入っていて、直しても1行のまま。「日記」から開いた時も同じ(版185)', async () => {
  const a = await snsOpen({}); a.run("food(0,vec({kcal:300}),{m:1});note(0,{id:postId(TODAY(),'m1'),text:'おいしい',post:'m1',at:'12:00',pub:'flow'})"); const id = a.run("postId(TODAY(),'m1')"), day = a.run('TODAY()');
  a.click('snsedit', { day, id }); let sh = a.sheet(); assert(!sh.includes('id="padd"') && !sh.includes('class="pedit"') && />おいしい<\/textarea>/.test(sh));
  a.$('#ptx').value = 'おいしかった'; a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m1').text"), 'おいしかった');
  a.click('snsedit', { day, id }); a.$('#ptx').value = 'なおし中'; a.click('pfood'); a.click('close'); assert(!a.sheet().includes('id="padd"') && a.$('#ptx').value === 'なおし中', '食べ物を足して戻っても、修正のまま'); a.run('closeSheet()');
  a.click('post', { k: 'm1' }); assert(a.sheet().includes('data-act="padd"') && />なおし中<\/textarea>|>おいしかった<\/textarea>/.test(a.sheet()));
});
test('版165 日記の削除: 消した知らせと「元に戻す」が出て、文・公開・AIのコメントが戻る。雑談も', async () => {
  const a = await snsOpen({}); a.run("cur=TODAY();food(0,vec({kcal:300}),{m:1});note(0,{id:postId(TODAY(),'m1'),text:'ひる',post:'m1',pub:'flow'});note(0,{id:'r1',text:'いいね',re:'m1',ai:true});note(0,{id:'c1',text:'ざつだん',chat:true})");
  const n = () => a.json("getDay(TODAY()).notes.map(n=>[n.id,n.text,n.pub||'']).sort()"), was = n();
  a.run("postSheet('m1')"); a.click('pdel'); assert.strictEqual(n().length, 1); assert(!isOpen(a) && a.run('undoIt.name').length > 0 && a.lastCreated.innerHTML.includes('data-act="undo"') && a.lastCreated.innerHTML.includes(a.run('undoIt.name')));
  a.click('undo'); assert.deepStrictEqual(n(), was); assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 1);
  a.run("chatSheet('c1')"); a.click('cdel'); assert.strictEqual(n().length, 2); a.click('undo'); assert.deepStrictEqual(n(), was);
});
test('版165 運動: 一覧を開いた時は、上に「記録する」を出さない(いちばん下の「そのまま入れる」を写さない)。運動を選ぶと出る', () => {
  const a = load({ guide: 1 }); a.run('exSheet()'); const btn = h => [...h.matchAll(/<button class="go[^>]*>/g)].map(m => m[0]), L = btn(a.sheet() + a.$('#xbody').innerHTML);
  assert(L.length === 1 && L[0].includes('adddirect') && L[0].includes('data-solo'), L.join());
  a.run('exDetail(0)'); assert(btn(a.$('#xbody').innerHTML).some(x => x.includes('data-act="addex"') && !x.includes('data-solo')));
});

let failed = 0;
const all = [];
(async () => {
// node tests/run.js 1/3 のように渡すと、3つに分けた1つめだけを回す(3つを同時に回せば、全部を見たことになる)
/* ===== 直す・消す・戻るの直し(2026-12-31。版167。ONLY='戻る側の直し' node tests/run.js) ===== */
const bar167 = a => a.run('undoIt?undoIt.list.map(r=>r.e&&r.e.id):null');
test('戻る側の直し: 続けて消しても、押すたびに1つずつ、消した順の逆に戻せる', () => {
  const a = load({ guide: 1 }); a.run("['a','b','c'].forEach(x=>food(0,vec({kcal:100}),{m:0,id:x,n:x}));render()");
  const ids = () => a.json('getDay(TODAY()).foods.map(e=>e.id)');
  ['a', 'c', 'b'].forEach(id => a.click('delfood', { id })); assert.deepStrictEqual(ids(), []);
  a.click('undo'); assert.deepStrictEqual(ids(), ['b']); a.click('undo'); assert.deepStrictEqual(ids(), ['b', 'c']); a.click('undo'); assert.deepStrictEqual(ids(), ['a', 'b', 'c'], '並びも元どおり');
  assert(a.run('!!undoIt&&!!undoIt.re'), '全部戻したら、「元に戻す」は出ない(版185から、最後の1回の「やり直す」が出る)');
  a.click('delfood', { id: 'a' }); a.run('openSheet()'); assert(!a.run('!!undoIt'), '窓を開いたら終わり');
});
test('戻る側の直し: 食べた物を別の日へ移せる。番号は同じで、元に戻せる', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵'});food(0,vec({kcal:50}),{m:1,id:'b',n:'豆'});render()");
  const at = n => a.json(`getDay(shift(TODAY(),${n})).foods.map(e=>[e.id,e.m,e.g])`);
  a.run("editFood('a')"); assert(a.$('#sheet').innerHTML.includes('id="ed" type="date"'));
  const y = a.run('shift(TODAY(),-1)'), g = a.run("findRec('foods','a').g"); a.$('#g').value = String(g); a.run('editWas()');
  a.$('#ed').value = a.run('shift(TODAY(),3)'); a.click('upfood'); assert.strictEqual(at(0).length, 2, '先の日へは移せない'); assert(isOpen(a));
  a.$('#ed').value = y; a.click('emeal', { m: '2' }); a.click('upfood');
  assert(!isOpen(a)); assert.deepStrictEqual(at(0).map(x => x[0]), ['b']); assert.deepStrictEqual(at(-1), [['a', 2, g]]);
  assert(a.lastCreated.innerHTML.includes('へ移しました'));
  a.click('undo'); assert.deepStrictEqual(at(0), [['a', 0, g], ['b', 1, a.run("findRec('foods','b').g")]], '日も食事も元どおり'); assert.deepStrictEqual(at(-1), []);
});
test('戻る側の直し: 運動も別の日へ移せる。日記のある運動には、日の欄を出さない', () => {
  const a = load({ guide: 1 }); a.run("mutDay().ex.push({id:'x1',n:'歩く',mets:null,min:30,kcal:200});save();render();editEx('x1')");
  a.$('#em').value = '30'; a.$('#ek').value = '200'; a.$('#ed').value = a.run('shift(TODAY(),-2)'); a.click('upex');
  assert.deepStrictEqual(a.json('[getDay(TODAY()).ex.length,getDay(shift(TODAY(),-2)).ex.map(e=>[e.id,e.min,e.kcal])]'), [0, [['x1', 30, 200]]]);
  a.click('undo'); assert.strictEqual(a.run('getDay(TODAY()).ex.length'), 1);
  a.run("putPost(cur,'x:x1','走った',false);editEx('x1')"); assert(!a.$('#sheet').innerHTML.includes('id="ed"'));
});
test('戻る側の直し: 直す窓を開いている間に、ほかの端末が直した数は、さわっていなければ戻さない。消えていたら知らせる', () => {
  const a = load({ guide: 1 }); realDlg(a); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵',g:50});mutDay().ex.push({id:'x1',n:'歩く',mets:null,min:30,kcal:200});save();render()");
  a.run("editEx('x1')"); a.run("Object.assign(findRec('ex','x1'),{min:60,kcal:400})"); a.$('#em').value = '30'; a.$('#ek').value = '200'; a.click('upex');
  assert.deepStrictEqual(a.json("[findRec('ex','x1').min,findRec('ex','x1').kcal]"), [60, 400]);
  a.run("editEx('x1')"); a.$('#em').value = '60'; a.$('#ek').value = '300'; a.click('upex'); assert.strictEqual(a.run("findRec('ex','x1').kcal"), 300, 'さわった時は、その数');
  a.run("editFood('a')"); a.$('#g').value = '50'; a.run("editWas();Object.assign(findRec('foods','a'),{g:80,m:2})"); a.click('upfood'); assert.deepStrictEqual(a.json("[findRec('foods','a').g,findRec('foods','a').m]"), [80, 2]);
  a.run("editFood('a')"); a.run("S.days[cur].foods=[]"); a.$('#g').value = '70'; a.click('upfood'); assert(!a.$('#dlg').hidden && plain(a.$('#dlg').innerHTML).includes('変更は入っていません')); a.click('dlgok');
  a.run("editEx('x1')"); a.run("S.days[cur].ex=[]"); a.$('#em').value = '10'; a.$('#ek').value = '20'; a.click('upex'); assert(!a.$('#dlg').hidden, '運動も知らせる');
});
test('戻る側の直し: 前回の食事とセットは、2回目を押すと聞く。戻した後なら聞かない', () => {
  const a = load({ guide: 1 }); realDlg(a); a.run("food(1,vec({kcal:100}),{m:0,id:'p',n:'卵'});food(1,vec({kcal:50}),{m:0,id:'q',n:'豆'});S.sets=[{id:'st-000000000001',n:'朝',items:[{n:'肉',g:10,v:vec({kcal:9})},{n:'米',g:10,v:vec({kcal:9})}]}];save();foodSheet(0)");
  const n = () => a.run('getDay(TODAY()).foods.length'), set = a.run('S.sets[0].id');
  a.click('copymeal'); assert.strictEqual(n(), 2); a.click('copymeal'); assert.strictEqual(n(), 2, 'まだ入らない'); a.click('dlgno'); assert.strictEqual(n(), 2);
  a.click('copymeal'); a.click('dlgok'); assert.strictEqual(n(), 4, '入れると答えたら、入る');
  a.click('useset', { id: set }); assert.strictEqual(n(), 6); a.click('unadd', { i: a.run('String(fs.added.length-1)') }); assert.strictEqual(n(), 4); a.click('useset', { id: set }); assert.strictEqual(n(), 6, '戻した後は、聞かずに入る');
});
test('戻る側の直し: 「新しい人」のIDは、自動では消さない。押した時だけ消す', async () => {
  const id = 'a'.repeat(48), used = 'b'.repeat(48);
  assert(!/setTimeout\(slotClean/.test(APPSRC), '4秒後に消す道が無い');
  const a = load({ guide: 1 }, { 'karada.slots': '1', 'karada.slotdel': JSON.stringify([id, used]), 'karada.cloud~2': JSON.stringify({ token: used }) });
  realDlg(a); a.run('var did=[];crpc=async(f,x)=>{did.push(x.p_token)}'); assert.deepStrictEqual(a.json('slotOld()'), [id]); assert(plain(a.run('slotOldBox()')).includes('1件を消す'));
  a.click('slotdel'); assert.deepStrictEqual(a.json('did'), []); assert(a.$('#dlg').innerHTML.includes('••••aaaa')); a.click('dlgok'); await new Promise(r => setTimeout(r, 20)); assert.deepStrictEqual(a.json('did'), [id]); assert.strictEqual(a.run('slotOldBox()'), '');
  assert.strictEqual(load({ guide: 1 }, { 'karada.slotdel': JSON.stringify([id]) }).run('slotOldBox()'), '', 'ふつうの人には出ない');
});
test('戻る側の直し: 切りかえで記録が消える時は、先に聞く', () => {
  const a = load({ guide: 1 }, { 'karada.slots': '1', 'karada.v1~3': '{"guide":1,"days":{"2026-12-30":{"foods":[],"ex":[]}}}' });
  realDlg(a); a.click('slot', { v: '3' }); assert(!a.reloads && 'karada.v1~3' in a.store && !a.$('#dlg').hidden); a.click('dlgno'); assert(!a.reloads);
  a.click('slot', { v: '3' }); a.click('dlgok'); assert(a.reloads && !('karada.v1~3' in a.store));
  const b = load({ guide: 1 }, { 'karada.slots': '1' }); realDlg(b); b.run('unsaved=true'); b.click('slot', { v: '1' }); assert(!b.reloads && plain(b.$('#dlg').innerHTML).includes('まだ保存できていない')); b.click('dlgok'); assert(b.reloads);
});
/* ===== 戻る側の直し その2(2026-12-31。版168。ONLY='戻る側その2' node tests/run.js) ===== */
test('戻る側その2: 量や食事を直した後も、元に戻せる。何も変えていなければ帯は出ない', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵',g:50});food(0,vec({kcal:100}),{m:0,id:'b',n:'豆',g:50});mutDay().ex.push({id:'x1',n:'歩く',mets:null,min:30,kcal:200});save();render()");
  const was = a.json('getDay(TODAY()).foods');
  a.run("editFood('a')"); a.$('#ed').value = a.run('cur'); a.$('#g').value = '50'; a.run('editWas()'); a.click('upfood'); assert(!a.run('!!undoIt'));
  a.run("editFood('a')"); a.$('#ed').value = a.run('cur'); a.$('#g').value = '50'; a.run('editWas()'); a.$('#g').value = '80'; a.click('emeal', { m: '2' }); a.click('upfood');
  assert.deepStrictEqual(a.json("[findRec('foods','a').g,findRec('foods','a').m]"), [80, 2]); assert(a.lastCreated.innerHTML.includes('夕食へ移しました'));
  a.click('undo'); assert.deepStrictEqual(a.json('getDay(TODAY()).foods'), was);
  a.run("editEx('x1')"); a.$('#ed').value = a.run('cur'); a.$('#em').value = '40'; a.$('#ek').value = '300'; a.click('upex'); a.click('undo'); assert.deepStrictEqual(a.json("[findRec('ex','x1').min,findRec('ex','x1').kcal]"), [30, 200]);
});
test('戻る側その2: 体重を空にした時・予定・AIの伝言を消した時も、元に戻せる', () => {
  const a = load({ guide: 1, weights: {} }); const T = a.run('TODAY()');
  a.run(`setWeight('${T}',60);save()`); a.click('wopen', { k: T }); a.click('wdel'); assert.strictEqual(a.run(`S.weights['${T}']`), undefined); a.click('undo'); assert.strictEqual(a.run(`S.weights['${T}']`), 60);
  a.run('setPlan(500)'); a.click('delplan'); assert(!a.run('getDay(cur).notes.some(n=>n.plan)')); a.click('undo'); assert(a.run('getDay(cur).notes.some(n=>n.plan===500)'));
  a.run("mutDay().notes.push({id:'n1',text:'よく食べました'});save();render()"); a.click('delnote', { id: 'n1', k: T }); assert(!a.run("getDay(cur).notes.some(n=>n.id==='n1')")); a.click('undo'); assert(a.run("getDay(cur).notes.some(n=>n.id==='n1')"));
});
test('戻る側その2: 前の日をまとめて入れた後、直した物は「元に戻す」で消えない', () => {
  const a = load({ guide: 1 }); a.run("food(1,vec({kcal:100}),{m:0,id:'p',n:'卵',g:50});food(1,vec({kcal:50}),{m:1,id:'q',n:'豆',g:50});save();render()");
  a.click('copyday'); assert.strictEqual(a.run('getDay(cur).foods.length'), 2); a.run('getDay(cur).foods[0].g=99;save()'); assert(plain(a.run('copyRow()')).includes('1品'));
  a.click('uncopyday'); assert.deepStrictEqual(a.json('getDay(cur).foods.map(e=>[e.n,e.g])'), [['卵', 99]]);
});
test('戻る側その2: 読みこみは、消える記録とセットの数を出す。窓の間に増えたら、聞き直す', () => {
  const a = load({ guide: 1 }); realDlg(a);
  a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵'});save();var F=JSON.parse(JSON.stringify(S));food(0,vec({kcal:100}),{m:0,id:'b',n:'豆'});S.sets=[{id:'st-000000000001',n:'朝',items:[{n:'肉',g:10,v:vec({kcal:9})}]}];save();impAsk(F,impPlan(F))");
  const box = () => plain(a.$('#dlg').innerHTML); assert(box().includes('記録1件は消えます') && box().includes('食品とセット1件'));
  a.run("food(0,vec({kcal:100}),{m:0,id:'c',n:'米'})"); a.click('dlgok'); assert(box().includes('記録2件は消えます'), '聞き直す'); assert.strictEqual(a.run('getDay(cur).foods.length'), 3);
  a.click('dlgok'); assert.deepStrictEqual(a.json('getDay(cur).foods.map(e=>e.id)'), ['a']); assert.strictEqual(a.run('S.sets.length'), 0);
});
test('戻る側その2: 文から入れる欄の書きかけは、開き直しても残る。自分で閉じたら消える', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(0)'); a.click('bulk'); a.input({ id: 'bulk', value: '卵 2個' }); assert.strictEqual(a.store['karada.bulk'], '卵 2個');
  const b = load({ guide: 1 }, { 'karada.bulk': '卵 2個' }); b.run('foodSheet(0);closeSheet();foodSheet(0)'); b.click('bulk'); assert.strictEqual(b.run('fs.bulk.text'), '卵 2個'); b.run('closeSheet()'); assert(!('karada.bulk' in b.store));
});
test('戻る側その2: つないでいる途中で開き直しても、IDの控えを消さない', async () => {
  const a = load({ guide: 1 }), id = 'c'.repeat(48); a.run("crpc=async()=>{pageGone=true;throw Error('net')}"); await a.run(`cloudStart('${id}')`); assert(a.store['karada.cloud'].includes(id));
  const b = load({ guide: 1 }); b.run("crpc=async()=>{throw Error('net')}"); await b.run(`cloudStart('${id}')`); assert(!(b.store['karada.cloud'] || '').includes(id), 'ふつうにつながらなかった時は、前と同じ');
});
test('戻る側その2: AIの答えを2回貼ったら聞く。5000gをこえたら、理由を出す', () => {
  const a = load({ guide: 1 }); const put = () => { a.run("ai={date:TODAY(),foods:[{n:'ごはん',g:150,m:1,v:vec({kcal:250})}],ex:[]}"); a.click('aiadd'); };
  put(); assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 1); realDlg(a); put(); assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 1); a.click('dlgok'); assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 2);
  a.run("food(0,vec({kcal:1}),{m:0,id:'big',n:'鍋',g:4990});foodSheet(0);stepRec('big',1)"); assert(plain(a.$('#dlg').innerHTML).includes('5000')); assert.strictEqual(a.run("findRec('foods','big').g"), 4990);
});
test('言葉: BuyMemoZ の名前は、いつも「買い物メモアプリ」とセットで出す(阿部さん 2026-12-31。名前だけでは、何のアプリか分からない)', () => {
  const hit = fs.readFileSync(path.join(__dirname, '../データ/元/neta.csv'), 'utf8').split('\n').filter(x => x.includes('BuyMemoZ')); assert(hit.length >= 12);
  hit.forEach(x => assert(/買い物メモアプリの、?BuyMemoZ/.test(x), x));
});
/* ===== 点検2回目の残り(2026-12-31。版170。ONLY='点検2の残り' node tests/run.js) ===== */
test('点検2の残り: 体重に入らない数字を打つと、打った字を残して、わけを出す。保存はしない', () => {
  const a = load({ guide: 1 }); a.click('wopen', { k: a.run('TODAY()') }); const el = a.$('#wn'); el.value = '582'; a.click('wsave');
  assert.strictEqual(el.value, '582'); assert.strictEqual(a.run('(S.weights||{})[TODAY()]'), undefined);
});
test('点検2の残り: 運動と体重を今日の分に入れると、短い一言が出る。続けて入れたら、まとめて1回', () => {
  const a = load({ guide: 1 }); a.run("var said=[],Q=[];cheerOn=()=>false;undoBar=u=>said.push(u.tx);setTimeout=f=>(Q.push(f),Q.length);clearTimeout=i=>{if(i)Q[i-1]=()=>{}};addEx({n:'歩く',kcal:100});addEx({n:'走る',kcal:50});Q.forEach(f=>f())");
  assert.deepStrictEqual(a.json('said'), ['いいですね。150kcal 動きました。昼食の記録も楽しみにしています。']); // 版246:まだの食事の一言
  a.run("said=[];Q=[];cur=shift(TODAY(),-1);addEx({n:'歩く',kcal:100});Q.forEach(f=>f())"); assert.deepStrictEqual(a.json('said'), [], '過去の日は言わない');
});
test('点検2の残り: 書きかけを閉じる時は「書きつづける」が目立つ。直す窓で食事だけ変えた時も聞く', () => {
  const a = load({ guide: 1 }); realDlg(a); a.run("askLeave('x',()=>{})"); const h = a.$('#dlg').innerHTML;
  assert(/class="btn" id="dlgn"[^>]*>書きつづける/.test(h) && /class="btn ghost" id="dlgy"[^>]*>消して閉じる/.test(h)); a.click('dlgno');
  a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵',g:50});render();editFood('a')"); assert(!a.run('fixMeal()')); a.click('emeal', { m: '1' }); assert(a.run('fixMeal()'));
});
test('点検2の残り: 「AIの前に戻す」の後も、帯で今の内容へ戻せる', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵',g:300});mutDay().notes=[{id:'undo-1',text:'',undo:{act:'edit',id:'a',kind:'food',on:TODAY(),data:{n:'卵',g:100,m:0,v:vec({kcal:100})}}}];undoBack(cur,'undo-1')");
  assert.strictEqual(a.run("findRec('foods','a').g"), 100); a.click('undo'); assert.strictEqual(a.run("findRec('foods','a').g"), 300); assert(a.run("getDay(cur).notes.some(n=>n.id==='undo-1')"));
});
test('点検2の残り: 見えない字だけの日記と名前は空と同じ。空の行は1つまで', () => {
  const a = load({ guide: 1 }); assert.strictEqual(a.run("diaryTx('\\u200b\\u3164 \\n')"), ''); assert.strictEqual(a.run("cleanNick('\\u200b\\u200d')"), '');
  assert.strictEqual(a.run("diaryTx('あ\\n\\n \\n\\n\\nい\\nう')"), 'あ\n\nい\nう'); assert.strictEqual(a.run("diaryTx('👨\\u200d👩\\u200d👧')"), '👨\u200d👩\u200d👧', '絵文字のつなぎの字は残す');
});
test('点検2の残り: 消した後に別の日へ移って「元に戻す」と、戻した日を見せる', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵'});tab='today';render()"); a.click('delfood', { id: 'a' }); a.click('day', { n: '-1' }); a.click('undo');
  assert(a.run('cur===TODAY()')); assert.strictEqual(a.run('getDay(cur).foods.length'), 1);
});
test('点検2の残り: 圏外で送れていない公開の日記には、出したと書かない', () => {
  const a = snsIn({}); a.run("var P={id:'z1',text:'あ',post:'m0',pub:'flow'}"); assert(!a.run('pubWait(P)'));
  a.run("C={token:'a'.repeat(48),known:{},queue:[{op:'put',id:'z1'}]};cstat='off'"); assert.strictEqual(plain(a.run('pubTag(P)')), 'つながったら出します');
});
test('点検2の残り: 直す窓から消せて、帯で戻せる。自分で書いた運動は、名前も直せる', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵',g:50});mutDay().ex.push({id:'x1',n:'あるく',mets:null,min:30,kcal:200});save();render();editFood('a')");
  assert(a.$('#sheet').innerHTML.includes('data-act="editdel"')); a.click('editdel', { k: 'foods' }); assert(!isOpen(a)); assert.strictEqual(a.run('getDay(cur).foods.length'), 0); a.click('undo'); assert.strictEqual(a.run('getDay(cur).foods.length'), 1);
  a.run("editEx('x1')"); assert(a.$('#sheet').innerHTML.includes('id="en"')); a.$('#ed').value = a.run('cur'); a.$('#em').value = '30'; a.$('#ek').value = '200'; a.$('#en').value = '散歩'; a.click('upex'); assert.strictEqual(a.run("findRec('ex','x1').n"), '散歩');
  a.click('undo'); assert.strictEqual(a.run("findRec('ex','x1').n"), 'あるく');
});
test('点検2の残り: AI待ちの文を、さわらずに保存しても「1個」を足さない。読み取った行があれば、そこへ戻る', () => {
  const a = load({ guide: 1 }); a.run("mutDay().notes=[{id:'ask-1',text:'母の煮物 少なめ',ask:0}];save();foodSheet(0);askForm('母の煮物 少なめ','ask-1')");
  a.$('#aq-n').value = '母の煮物 少なめ'; a.$('#aq').value = '1'; a.click('askok'); assert.strictEqual(a.run("getDay(cur).notes.find(n=>n.id==='ask-1').text"), '母の煮物 少なめ');
  a.run("foodSheet(0);fs.bulk={text:'卵',read:'卵',lines:parseBulk('卵',0)};askForm('謎の煮物')"); a.$('#aq-n').value = '謎の煮物'; a.$('#aq').value = '2'; a.click('askok');
  assert(isOpen(a) && a.run('fs.bulk.lines.length') === 1); assert(a.run("getDay(cur).notes.some(n=>n.ask===0&&n.text.startsWith('謎の煮物'))"));
});
test('点検2の残り: 切りかえは、送り待ちを送ってから。こわれた控えも「新しい人」で消える', async () => {
  const a = load({ guide: 1 }, { 'karada.slots': '1', 'karada.v1~3.broken-x': '{' }); a.run("var F=0;cloudFlush=async()=>{F++};C={token:'a'.repeat(48),known:{},queue:[{op:'put',id:'z'}]};cstat='ok';slotGo(3)"); assert(!a.reloads); await tick(); assert(a.reloads && a.run('F') === 1); assert(!('karada.v1~3.broken-x' in a.store));
});
test('点検2の残り: 別のタブで切りかえても、書いている窓を閉じるまで開き直さない', () => {
  const a = load({ guide: 1 }, { 'karada.slots': '1' }); a.run("var Q=[];setTimeout=f=>(Q.push(f),Q.length);foodSheet(0);slotMoved()"); assert(!a.reloads); a.run('closeSheet();Q.forEach(f=>f())'); assert(a.reloads);
});
test('版175 量: 1/2本が1つ分の物は、まるごと1本を元に数える。何分の1のボタンも1本が元', () => {
  const a = load({ guide: 1 }); assert.deepStrictEqual(a.json("wholeOf(['1/2本',100])"), ['1本', 200]); assert.deepStrictEqual(a.json("wholeOf(['カップ1/2杯',100])"), ['カップ1杯', 200]); assert.deepStrictEqual(a.json("wholeOf(['2枚',100])"), ['2枚', 100]);
  assert.strictEqual(a.run("partSay('1/2本')"), '1本の半分'); assert.strictEqual(a.run("partSay('1/4束')"), '1束の4分の1'); assert.strictEqual(a.run("partSay('1枚')"), '1枚');
  assert.strictEqual(a.run("amtN({g:160},['1/2本',100])"), '0.8本'); assert.strictEqual(a.run("amtN({g:100},['1/2本',100])"), '0.5本'); assert.strictEqual(a.run("amtN({g:150},['1/2本',100])"), '0.75本'); assert.strictEqual(a.run("amtN({g:200},['1/2本',100])"), '1本');
  assert(!a.json('Object.values(UNIT).filter(u=>/\\d\\/\\d/.test(u[0])).map(u=>amtN({g:u[1]},u))').some(x => !x || x.includes('/')), '分数の1つ分は、どれも数で出る');
  a.run("foodSheet(0);foodDetail(foodAt('jp-1200'))"); const h = a.$('#fbody').innerHTML;
  assert(h.includes('1本</b> = <span class="num">200</span>g') && !h.includes('1/2本')); for (const [g, l] of [[20, '1/10'], [40, '1/5'], [50, '1/4'], [66.7, '1/3'], [100, '半分'], [200, '1本']]) assert(h.includes(`data-g="${g}">${l}<`), l);
});
test('版175 ×は2段階: 行の×だけでは消えない。直す印と「削除」がある', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:100}),{m:0,id:'a',n:'卵',g:50});mutDay().ex.push({id:'x1',n:'あるく',mets:null,min:30,kcal:200});save();tab='today';render()"); const v = a.view();
  assert(v.includes('data-act="delarm"') && !/class="x" data-act="(delfood|delex|askdel)"/.test(v)); assert(/class="delb" data-act="delfood" data-id="a"/.test(v) && /class="delb" data-act="delex"/.test(v)); assert(/class="mbtn" data-act="editfood" data-id="a"/.test(v));
  a.click('delfood', { id: 'a' }); assert.strictEqual(a.run('getDay(cur).foods.length'), 0); a.click('undo'); assert.strictEqual(a.run('getDay(cur).foods.length'), 1);
});
test('版185 ほかの食品にする: 量を打ちかえてから選ぶ画面で×を押しても、聞いてから閉じる。何も変えていなければ聞かない', () => {
  const a = load({ guide: 1 }); a.run("render();var R=FOODS.find(f=>f[0]==='ごはん(白米)');mutDay().foods.push({id:'r',n:R[0],g:150,m:0,v:rowV(R),fid:ROWFID.get(R)});save()");
  const go = g => { a.run("editFood('r')"); a.$('#ed').value = a.run('cur'); a.$('#g').value = '150'; a.run('editWas()'); a.$('#g').value = g; a.click('swap'); return a.run('halfTyped()'); };
  assert.strictEqual(go('150'), false); assert.strictEqual(go('300'), true);
});
test('版185 はじめに: 性別と年齢に合う数が先に入り、「次へ」だけで決まる。確かめの窓は出ず、やせたい人の数は上がらない', () => {
  const set = (sex, y) => { const a = load({}); realDlg(a); a.run('S.terms=TERMS'); a.view(); a.click('myref', { k: 'sex', v: sex }); a.change({ id: 'by', value: String(y) }); a.run(`$('#by');`); a.click('wnext'); return a; };
  const a = set('f', 1945), n = a.run('REF.kcal.f[refAge(cleanRef(S.ref))][1]'); assert(n < 2144); assert.deepStrictEqual(a.json('[wstep,S.kcal]'), [2, n]);
  const v = plain(a.view()); assert(v.includes(`1日${n}kcalで始めます`) && !v.includes('いまの目安') && !a.view().includes('data-act="kapply"'), v);
  a.click('kact', { v: '0' }); assert.strictEqual(a.run('S.kcal'), a.run('REF.kcal.f[refAge(cleanRef(S.ref))][0]'));
  a.click('wnext'); assert.strictEqual(a.run('wstep'), 3, '窓を出さずに進む'); assert(!a.$('#dlg').innerHTML.includes('kcal'));
  const b = set('m', 1990); assert.strictEqual(b.run('S.kcal'), 2750); b.click('mytype', { k: 'goal', v: 'lose' }); assert.strictEqual(b.run('S.kcal'), 2144, 'やせたい人は上げない'); assert(plain(b.view()).includes('多くならない数'));
  b.click('wskip'); assert.deepStrictEqual(b.json('[S.kcal,S.guide,kcalAsk]'), [2144, 4, false]);
  const c = set('f', 2015); assert.strictEqual(c.run('S.kcal'), 2144, '18歳未満は変えない'); assert(!c.view().includes('class="kask"'));
  const d = load({ guide: 1, ref: { sex: 'f', age: '75', iron: '' } }); d.run('wstep=2;welcomeFit()'); assert.strictEqual(d.run('S.kcal'), 2144, '使っている人の目安は変えない');
});
test('版177 生まれた年: 一度入れれば、毎年の区分は自動。年が変わって区分が動いたら、開いた時に1回だけ聞く', () => {
  const a = load({ guide: 1, ref: { sex: 'f', age: '30', iron: '', y: 1976 }, kcal: 2050 }); // 今は2026年
  assert.strictEqual(a.run('S.ref.age'), '50'); const n = a.run('REF.kcal.f[2][1]'); assert(n !== 2050);
  const b = load(JSON.parse(a.store['karada.v1'])); assert.strictEqual(b.run('yearUp'), false, '2回目は聞かない');
  assert.strictEqual(a.run('S.kcal'), 2050, '押すまで変えない');
  realDlg(a); a.run('yearUp=true;yearSaid()'); assert(a.$('#dlg').innerHTML.includes('50〜64歳')); a.run('dlgClose(true)'); assert.strictEqual(a.run('S.kcal'), n);
  assert.deepStrictEqual(a.json("[1977,1976,1961,1951,2026].map(y=>cleanRef({y}).age)"), ['30', '50', '65', '75', '18']);
  for (const v of ['85', '2027', '1899', 'abc', '1985.5']) { a.change({ id: 'by', value: v }); assert.strictEqual(a.run('S.ref.y'), 1976, v); }
  a.change({ id: 'by', value: '' }); assert.deepStrictEqual(a.json('S.ref'), { sex: 'f', age: '', iron: '' });
  const c = load({ guide: 1, ref: { sex: 'm', age: '65', iron: '' } }); assert.strictEqual(c.run('S.ref.age'), '65', '前に区分を選んだ人は、そのまま'); c.run("tab='goals'"); assert(plain(c.view()).includes('前に選んだ「65〜74歳」'));
  const d = load({ guide: 1, ref: { sex: 'f', age: '', iron: '', y: 2010 }, goalW: 40, weights: { '2026-03-15': 50 }, weight: 50 }); assert.strictEqual(d.run('paceShown()'), false, '18歳未満には、減らすペースを出さない');
  const out = a.run("setRef('y',1980);JSON.stringify(settingsOut())"), e = load({ guide: 1 }); e.run(`useSettings(${out},null)`); assert.strictEqual(e.run('S.ref.y'), 1980, '別の端末に届く');
});
test('版176 ヘルスケア: 1台で消した運動は、別の端末で戻らない', () => {
  const H = "S.hkAuto=true;S.hk={[TODAY()]:{steps:8000,kcal:300}};", a = load({ guide: 1 }); a.run(H + 'hkSync()'); assert.strictEqual(a.run('getDay(cur).ex.length'), 1); a.click('delex', { id: a.run('hkId(TODAY())') });
  const out = a.run('JSON.stringify(settingsOut())'), b = load({ guide: 1 }); b.run(`useSettings(${out},null);${H}hkSync()`); assert.strictEqual(b.run('getDay(cur).ex.length'), 0);
  assert.deepStrictEqual(b.json("SETTINGS.hkDone.join({a:1,b:5},{b:2,c:3})"), { a: 1, b: 5, c: 3 });
});
/* ===== 体重の窓(版185。ONLY='版185' node tests/run.js) ===== */
test('版185 体重の窓: 押すと前の体重が入って開く。−0.1と+0.1。保存で入る。上書きは帯で戻せる。空や範囲外は断る', () => {
  const a = load({ guide: 1 }), W = () => a.json('S.weights'), T = a.run('TODAY()'), bar = () => a.lastCreated.innerHTML;
  a.run("setWeight(day(2),62);render()"); a.click('wtop'); assert(a.sheet().includes('id="wn"') && a.sheet().includes('data-act="wsave"') && a.sheet().includes('id="ed"'));
  assert.strictEqual(a.$('#wn').value, '62', '前の体重から'); assert(plain(a.$('#wnote').innerHTML).includes('前の体重')); assert.strictEqual(a.$('#wdel').hidden, true, 'まだ無い日は、消すを出さない'); assert.deepStrictEqual(Object.keys(W()).length, 1, '開いただけでは入らない');
  a.click('wstep', { d: '-1' }); assert.strictEqual(a.$('#wn').value, '61.9'); a.click('wstep', { d: '1' }); a.click('wstep', { d: '1' }); a.click('wsave'); assert.strictEqual(W()[T], 62.1);
  a.click('wopen', { k: T }); assert.strictEqual(a.$('#wn').value, '62.1', '数がある日は今の数'); assert.strictEqual(a.$('#wdel').hidden, false);
  a.$('#wn').value = '72.1'; a.click('wsave'); assert.strictEqual(W()[T], 72.1); assert(bar().includes('62.1') && bar().includes('72.1')); a.click('undo'); assert.strictEqual(W()[T], 62.1);
  for (const x of ['', '582']) { a.click('wopen', { k: T }); a.$('#wn').value = x; a.click('wsave'); assert.strictEqual(W()[T], 62.1, x); assert(a.run('!!wst'), '窓は閉じない'); a.run('closeSheet()'); }
  a.click('wopen', { k: T }); a.click('wdel'); assert.strictEqual(W()[T], undefined); a.click('undo'); assert.strictEqual(W()[T], 62.1);
  assert(a.view().includes('class="wbtn" data-act="wopen"') && !a.view().includes('id="wt"'), '欄は、押すと窓が開く行');
  a.run("delete S.weights[TODAY()]"); assert(a.view().includes('<em class="wadd">'), '丸い「＋」ボタンの class=add と重ねない(字がたてに並ぶ)'); a.run("setWeight(TODAY(),62.1)");
  realDlg(a); a.click('wopen', { k: T }); a.run("var qw=document.querySelectorAll;document.querySelectorAll=q=>q.includes('.go[data-act]')?[{dataset:{act:'wsave'}}]:qw.call(document,q);leaveAsk(()=>{});document.querySelectorAll=qw"); assert(a.$('#dlg').innerHTML.includes('変えずに閉じる'), '前からある数は「消して閉じる」と言わない'); a.click('dlgno'); a.run('closeSheet()');
  a.click('wopen', { k: T }); a.run("setWeight(TODAY(),59)"); a.click('wsave'); assert.strictEqual(W()[T], 59, '開いている間に他の端末が直した数を、打たずに押した「保存」で古い数へ戻さない'); a.click('wopen', { k: T }); a.run("setWeight(TODAY(),62.1)"); a.$('#wn').value = '61'; a.click('wsave'); assert.strictEqual(W()[T], 61, '自分で打った数は入る'); a.run("setWeight(TODAY(),62.1)");
  a.run("S.hideW=true"); a.click('wopen', { k: T }); assert(!a.sheet().includes('data-act="wstep"')); assert.strictEqual(a.$('#wn').value, ''); a.click('wsave'); assert.strictEqual(W()[T], 62.1, '打たずに保存しても変わらない');
});
test('版185 体重の窓の「日」: 数がある日は今の数を見せる。数があった日は移し、行き先の数は帯で戻せる', () => {
  const a = load({ guide: 1 }), W = () => a.json('S.weights'), T = a.run('TODAY()'), Y = a.run('day(1)'), B = a.run('day(2)'), go = d => { a.$('#ed').value = d; a.change({ id: 'ed', value: d }); }, note = () => plain(a.$('#wnote').innerHTML);
  a.run("setWeight(day(2),60);render()"); a.click('wopen', { k: T }); go(B); assert.strictEqual(a.$('#wn').value, '60'); assert(note().includes('60kg'), note()); go(Y); assert.strictEqual(a.$('#wn').value, '60'); a.$('#wn').value = '61'; a.click('wsave');
  assert.deepStrictEqual(W(), { [B]: 60, [Y]: 61 }, '数の無かった日から開いた時は、移さない');
  a.click('wopen', { k: Y }); go(B); assert.strictEqual(a.$('#wn').value, '61', '移す時は、数を持っていく'); assert(note().includes('移します') && note().includes('60kg') && note().includes('書きかわります'), note()); assert.strictEqual(a.$('#wdel').hidden, true);
  a.click('wsave'); assert.deepStrictEqual(W(), { [B]: 61 }); assert(a.lastCreated.innerHTML.includes('移しました')); a.click('undo'); assert.deepStrictEqual(W(), { [B]: 60, [Y]: 61 }, '両方の日が戻る');
  a.click('wopen', { k: Y }); go(B); go(''); assert(!note().includes('移します') && a.$('#wn').value === '61', '日を空にしたら、開いた日のまま'); a.click('wsave'); assert.deepStrictEqual(W(), { [B]: 60, [Y]: 61 });
  a.click('wopen', { k: Y }); go('2099-01-01'); a.click('wsave'); assert.deepStrictEqual(W(), { [B]: 60, [Y]: 61 }, '先の日には入れない');
});
test('版185 体重を入れていない時: 目標の画面に仮の体重を出さず、運動の画面は仮の数だと分かり、体重を入れて戻れる', () => {
  const a = load({ guide: 1 }); a.run("render();tab='goals'"); let v = a.view(); assert(!v.includes('id="w"') && /class="gtbox" data-act="wopen"[^>]*><small>今の体重<\/small><em>＋ 体重を入れる/.test(v), v.slice(0, 600));
  a.run("tab='today';exSheet()"); let h = a.$('#xbody').innerHTML; assert(h.includes('data-act="exweight"') && h.includes('仮の67kg'), h.slice(0, 500));
  a.click('exweight'); assert(a.sheet().includes('id="wn"')); assert.strictEqual(a.$('#wn').value, ''); a.click('close'); assert(a.sheet().includes('id="xbody"'), '閉じると運動へ戻る');
  a.click('exweight'); a.$('#wn').value = '52'; a.click('wsave'); h = a.$('#xbody').innerHTML; assert(a.sheet().includes('id="xbody"') && !h.includes('data-act="exweight"') && h.includes('体重 52kg'), h.slice(0, 500));
});
test('版185 目標の画面のいちばん上: 今の体重→目標の体重と、あと何kg・約何週間。栄養素の表はたたむ。隠す人には数字を出さない', () => {
  const a = load({ guide: 1 }); a.run("render();for(let i=20;i>=0;i-=2)setWeight(day(i),60+i*0.1);S.goalW=57;tab='goals'"); let v = a.view();
  assert(v.indexOf('class="card gtop"') < v.indexOf('data-og="type"'), 'いちばん上'); const top = v.slice(v.indexOf('class="card gtop"'), v.indexOf('data-og="type"'));
  assert(top.includes('<b class="num">60</b>') && top.includes('value="57"') && /あと <b class="num">\d+\.\d<\/b>kg・約/.test(top), top);
  assert(v.includes('data-og="tgtall"') && !v.includes('data-og="tgtall" open') && v.split('id="gw"').length === 2, '目標体重の欄は1つ');
  a.run('S.hideW=true'); v = a.view(); const h = v.slice(v.indexOf('class="card gtop"'), v.indexOf('data-og="type"')); assert(!/>\d/.test(h) && h.includes('value="57"') && !h.includes('あと'), '目標の欄だけは、消せるように数字を出す ' + h);
  a.run("S.hideW=false;S.goalW=null"); assert(a.view().includes('目標の体重を入れると'));
});
test('版185 ふり返り: 言うのは、ふだん見る物(★・カロリー・塩分)だけ。多い栄養は、いちばん多く入っていた食べ物の名前で言う', () => {
  const a = load({ guide: 1 }); a.run("var mo=N.findIndex(n=>n[0]==='mo');food(1,ideal().map((v,i)=>i===mo?99999:v),{n:'ふつうのごはん'})"); let r = a.json('sum3()').map(x => x[1]); assert(!r.join().includes(a.run('N[mo][1]')), r.join());
  a.run("S.pins=[...S.pins,mo]"); r = a.json('sum3()').map(x => x[1]); assert(r[1].includes(a.run('N[mo][1]')), r[1]);
  a.run("S.pins=S.pins.filter(i=>i!==mo);food(1,ideal().map((v,i)=>i===IX.salt?15:v),{n:'味の濃いみそ汁'});food(2,vec({salt:1,kcal:1500}),{n:'<b>パン'})"); r = a.json('sum3()').map(x => x[1]); assert.strictEqual(r[2], '「味の濃いみそ汁」を1回お休みしてみましょう', r.join());
  assert(a.json('sum3(true)')[2][1].includes('味の濃いみそ汁')); a.run("S.days[day(1)].foods.at(-1).rough=true"); r = a.json('sum3()').map(x => x[1]); assert.strictEqual(r[2], '塩分を少し控えめにしてみましょう', '食事まるごとの記録を「お休み」と言わない'); a.run("delete S.days[day(1)].foods.at(-1).rough;S.days[day(1)].foods.at(-1).n='夕食(多め)'"); assert(!a.json('sum3()')[2][1].includes('お休み')); a.run("S.days[day(1)].foods.at(-1).n='味の濃いみそ汁'");
  { const b = load({ guide: 1 }); b.run("food(1,ideal().map((v,i)=>i===IX.c?900:v),{n:'ごはん'});food(2,ideal().map((v,i)=>i===IX.c?900:v),{n:'ごはん'})"); const x = b.json('sum3()').map(y => y[1]); assert(/^(炭水化物|糖質)が/.test(x[1]) && /^(炭水化物|糖質)を少し控えめに/.test(x[2]), '主食を抜くすすめにしない ' + x.join()); } a.run("tab='history'"); assert(a.view().includes('味の濃いみそ汁'));
});
test('版185 体重のグラフ: 期間の札(1か月・3か月・1年・ぜんぶ)と、押した所に近い日の体重の窓', () => {
  const a = load({ guide: 1 }); a.run("render();[400,200,60,20,10,0].forEach((n,i)=>setWeight(day(n),70-i));cur=TODAY();tab='today'");
  let v = a.view(); assert(v.includes('data-act="wgraph"') && ['1か月', '3か月', '1年', 'ぜんぶ'].every(x => v.includes('>' + x + '<')) && v.includes('グラフを押すと'));
  assert(v.includes('4日ぶんの記録'), '3か月'); a.click('wrange', { n: '30' }); assert(a.view().includes('3日ぶんの記録')); a.click('wrange', { n: '0' }); v = a.view(); assert(v.includes('6日ぶんの記録') && v.includes(a.run('day(400)').slice(0, 4) + '/'), '年をまたぐ時は、年を出す');
  assert.deepStrictEqual(a.json('[weightAt(0),weightAt(1),weightAt((10+300*(200/400))/320)]'), a.json('[day(400),TODAY(),day(200)]'));
  a.click('wgraph'); assert(a.sheet().includes('id="wn"')); assert.strictEqual(a.$('#wn').value, '65'); a.run('closeSheet()');
  a.run("S.weights={};setWeight(day(100),60);setWeight(day(101),61)"); a.click('wrange', { n: '30' }); v = a.view(); assert(v.includes('この期間の記録は') && v.includes('data-act="wrange"') && !v.includes('data-act="wgraph"'));
});
test('版185 運動(naosu-6): 入れた直後の帯は、1件なら「修正」でその直す窓。2件以上なら「元に戻す」でまとめて消える', () => {
  const a = load({ guide: 1 }); a.run("var Q=[],cheer=false;cheerOn=()=>cheer;setTimeout=f=>(Q.push(f),Q.length);clearTimeout=i=>{if(i)Q[i-1]=()=>{}};var run=()=>Q.splice(0).forEach(f=>f())");
  a.run("addEx({n:'歩く',mets:null,min:30,kcal:100});save();render();run()"); let h = a.lastCreated.innerHTML; assert(h.includes('100kcal') && h.includes('修正') && !h.includes('元に戻す'), h);
  a.click('undo'); assert(isOpen(a) && a.$('#sheet').innerHTML.includes('data-act="upex"'), '直す窓が開く'); assert.strictEqual(a.run('getDay(cur).ex.length'), 1); a.run('closeSheet()');
  a.run("Q.length=0;exsUse({items:[{n:'走る',mets:null,min:10,kcal:80},{n:'泳ぐ',mets:null,min:10,kcal:70}]});run()"); h = a.lastCreated.innerHTML; assert(h.includes('150kcal') && h.includes('元に戻す') && !h.includes('修正'), h);
  a.click('undo'); assert.deepStrictEqual(a.json('getDay(cur).ex.map(e=>e.n)'), ['歩く'], '今入れた2件だけが消える');
  a.run("S.hideK=true;cheer=true;addEx({n:'跳ぶ',kcal:55});run()"); h = a.lastCreated.innerHTML; assert(h.includes('運動を記録しました。') && !h.includes('いいですね') && !h.includes('55') && h.includes('修正'), h);
  a.run("S.hideK=false;cheer=false;Q.length=0;addEx({n:'A',kcal:10});saidW();run();addEx({n:'B',kcal:20});run()"); h = a.lastCreated.innerHTML; assert(h.includes('20kcal') && h.includes('修正') && !h.includes('元に戻す'), '体重の一言で止まった分を、次の帯の「元に戻す」に混ぜない ' + h);
});
test('版185 運動(naosu-11): 日記のある運動は、「日」の欄を灰色で残して訳を言う。直しても日は変わらない', () => {
  const a = load({ guide: 1 }); a.run("mutDay().ex.push({id:'x1',n:'歩く',mets:null,min:30,kcal:200});putPost(cur,'x:x1','走った',false);editEx('x1')");
  const h = a.$('#sheet').innerHTML; assert(/<input type="date"[^>]*disabled>/.test(h) && h.includes('日記があるので、日は変えられません。') && !h.includes('id="ed"'), h);
  a.$('#em').value = '40'; a.$('#ek').value = '300'; a.click('upex'); assert.deepStrictEqual(a.json("[getDay(cur).ex.map(e=>e.kcal),postOf(cur,'x:x1').text]"), [[300], '走った']);
});
test('版185 運動(hoka-3): 運動の行に、食事と同じ形の「修正」ボタン。押すと直す窓。日記と×も残る', () => {
  const a = load({ guide: 1 }); a.run("mutDay().ex.push({id:'x1',n:'歩く',mets:null,min:30,kcal:200});save();tab='today';render()"); const v = a.view();
  const row = v.slice(v.indexOf('item exi')), b = row.match(/<button class="mbtn" data-act="editex" data-id="x1"[^>]*>(.*?)<\/button>/);
  assert(b && b[1].includes('<svg') && b[1].endsWith('修正') && b[0].includes('歩くを修正'), row.slice(0, 600)); assert(row.includes('data-k="x:x1"') && row.includes('data-act="delex" data-id="x1"'));
  a.click('editex', { id: 'x1' }); assert(a.$('#sheet').innerHTML.includes('data-act="upex"'));
});
test('版185 運動(naosu-10): 時間から計算する運動は、直す窓にも分の札。押すとカロリーを計算し直す。数字で入れた運動には出さない', () => {
  const a = load({ guide: 1 }); a.run("mutDay().ex.push({id:'x1',n:'歩く',mets:3,min:30,kcal:exKcal(3,30),auto:true},{id:'x2',n:'バイク',mets:null,min:30,kcal:200});save();render();editEx('x1')");
  const h = a.$('#sheet').innerHTML; assert(h.includes('class="big"><input id="em"') && h.includes('data-for="em" data-m="45"'), h);
  a.$('#em').value = '30'; a.$('#ek').value = String(a.run('exKcal(3,30)')); a.$('#ed').value = a.run('cur'); a.click('min', { for: 'em', m: '60' });
  assert.strictEqual(a.$('#em').value, '60'); assert.strictEqual(+a.$('#ek').value, a.run('exKcal(3,60)')); a.click('upex'); assert.deepStrictEqual(a.json("[findRec('ex','x1').min,findRec('ex','x1').kcal]"), [60, a.run('exKcal(3,60)')]);
  a.run("editEx('x2')"); assert(!a.$('#sheet').innerHTML.includes('data-act="min"'));
  a.run("closeSheet();exSheet();exDetail(0)"); assert(a.$('#xbody').innerHTML.includes('data-for="min" data-m="45"'));
});
test('版185 運動(hoka-7): さがす欄で名前・分類からさがせる。無ければ数字で入れる欄へ。分類の札で飛べる', () => {
  const a = load({ guide: 1 }); a.run("mutDay().ex.push({id:'x1',n:'庭仕事',mets:null,min:30,kcal:90});save();exSheet()");
  const h = a.$('#xbody').innerHTML; assert(h.indexOf('id="xq"') >= 0 && h.indexOf('id="xq"') < h.indexOf('data-act="reex"'));
  assert.strictEqual((h.match(/data-act="xjump"/g) || []).length, a.run('EXG.length')); assert(h.includes('id="xg7"'));
  const find = q => { a.input({ id: 'xq', value: q, dataset: {} }); return a.$('#xhit').innerHTML; };
  let r = find('すとれっち'); assert(r.includes('ストレッチ') && a.$('#xrest').hidden && !a.$('#xhit').hidden, r);
  assert.strictEqual((find('家事').match(/data-act="pickex"/g) || []).length, a.run('EXG[7][1].length'), '分類の名前でも出る');
  assert(find('庭仕事').includes('data-act="reex"'), '自分で入れた名前');
  r = find('ぼるだりんぐ'); assert(r.includes('見つかりません') && r.includes('data-act="xfree" data-n="ぼるだりんぐ"'), r);
  a.click('xfree', { n: 'ぼるだりんぐ' }); assert.strictEqual(a.$('#dn').value, 'ぼるだりんぐ'); assert(!a.$('#xrest').hidden && a.$('#xhit').hidden);
  find('ヨガ'); a.click('pickex', { i: '11' }); a.click('backex'); assert(a.$('#xbody').innerHTML.includes('value="ヨガ"') && a.$('#xrest').hidden, '戻っても、さがした字が残る');
});
test('版185 運動(hoka-12): 入れた直後の帯の「もう1つ入れる」で、運動を追加の窓がまた開く。セットの後も出る', () => {
  const a = load({ guide: 1 }); a.run("var Q=[];cheerOn=()=>false;setTimeout=f=>(Q.push(f),Q.length);clearTimeout=i=>{if(i)Q[i-1]=()=>{}};var run=()=>Q.splice(0).forEach(f=>f())");
  a.run("addEx({n:'歩く',kcal:100});save();render();run();tab='history'"); const h = a.lastCreated.innerHTML; assert(h.includes('data-act="exmore">もう1つ入れる') && h.includes('修正'), h);
  a.click('exmore'); assert(isOpen(a) && a.$('#xbody').innerHTML.includes('data-act="pickex"')); assert.deepStrictEqual(a.json('[tab,cur===TODAY(),getDay(cur).ex.length]'), ['today', true, 1]);
  a.run("Q.length=0;closeSheet();exsUse({items:[{n:'走る',kcal:80},{n:'泳ぐ',kcal:70}]});run()"); const s = a.lastCreated.innerHTML; assert(s.includes('data-act="exmore"') && s.includes('元に戻す'), s);
});
test('版185 日記: どこから開いても前の文が欄に入る。書き足しは「＋ 書き足す」を押した時だけ', () => {
  const a = load({ guide: 1 });
  a.run("postSheet('m0')"); assert(!a.sheet().includes('data-act="padd"') && !a.sheet().includes('id="padd"'), '新しい日記には、書き足すは出さない');
  a.$('#ptx').value = 'あさ'; a.click('psave'); a.run("postOf(TODAY(),'m0').at='08:10'");
  a.click('post', { k: 'm0' }); let sh = a.sheet();
  assert(/<textarea id="ptx"[^>]*>あさ<\/textarea>/.test(sh) && sh.includes('data-act="padd"') && !sh.includes('id="padd"') && !sh.includes('<details'));
  a.click('padd'); assert(a.$('#paddbox').innerHTML.includes('<textarea id="padd"')); assert.strictEqual(a.run('pd.add'), true);
  a.$('#padd').value = 'ひる'; a.click('padd'); assert.strictEqual(a.$('#padd').value, 'ひる', '2回押しても、打った字は残る');
  a.run("postOf(TODAY(),'m0').text='あさ(別の端末で直した)'"); a.$('#ptx').value = 'あさ'; a.click('psave'); // 前の文はさわっていない
  assert.strictEqual(a.run("postOf(TODAY(),'m0').text"), 'あさ(別の端末で直した)\nひる'); assert.deepStrictEqual(a.json("postOf(TODAY(),'m0').ats"), ['08:10', '12:00']);
  // 書き足しの欄を開いたまま、食べた物を入れて戻っても、欄と字は残る
  a.click('post', { k: 'm0' }); a.click('padd'); a.$('#padd').value = 'よる'; a.click('pfood'); a.run('closeSheet()'); assert.strictEqual(a.run('pd.add'), true); assert.strictEqual(a.$('#padd').value, 'よる');
});
test('版185 日記の保存: まだ保存できない間は、ボタンがうすい。押すと訳を言う(押せなくはしない)', () => {
  const a = load({ guide: 1 }); const off = () => a.$('#pubgo').classList.contains('off');
  a.run("postSheet('m0')"); assert(off(), '何も無い'); a.click('psave'); assert.strictEqual(a.$('#pmsg').textContent, a.run("t('diary.need')")); assert(a.run("document.body.classList.contains('open')"));
  a.$('#ptx').value = 'あさ'; a.input({ id: 'ptx', value: 'あさ' }); assert(!off());
  const long = 'あ'.repeat(401); a.$('#ptx').value = long; a.input({ id: 'ptx', value: long }); assert(off(), '長すぎる'); a.click('psave'); assert.strictEqual(a.run("postOf(TODAY(),'m0')"), undefined);
  a.run('closeSheet();chatSheet()'); assert(off()); a.$('#ctx').value = 'ざつ'; a.input({ id: 'ctx', value: 'ざつ' }); assert(!off());
});
test('版185 日記の書きかけ: 開き直しても欄に戻る。保存と「消して閉じる」で片づく。同期の記録には入れない', () => {
  const a = load({ guide: 1 }); a.run("postSheet('m0')"); a.$('#ptx').value = 'かきかけ'; a.input({ id: 'ptx', value: 'かきかけ' });
  const kept = () => Object.keys(a.store).filter(k => k.startsWith('karada.draft')); assert.strictEqual(kept().length, 1); assert(!a.store['karada.v1'] || !a.store['karada.v1'].includes('かきかけ'));
  const b = load({ guide: 1 }, { ...a.store }); b.run("postSheet('m0')"); assert.strictEqual(b.$('#ptx').value, 'かきかけ'); assert.strictEqual(b.$('#drnote').hidden, false);
  b.click('psave'); assert.strictEqual(b.run("postOf(TODAY(),'m0').text"), 'かきかけ'); assert(!Object.keys(b.store).some(k => k.startsWith('karada.draft')), '保存したら消える');
  // 「消して閉じる」
  b.run("closeSheet();chatSheet()"); b.$('#ctx').value = 'ざつ'; b.input({ id: 'ctx', value: 'ざつ' }); assert(Object.keys(b.store).some(k => k.startsWith('karada.draft')));
  b.run("document.querySelectorAll=q=>q.includes('.go[data-act]')?[{dataset:{act:'csave'},classList:{contains:()=>false}}]:q.includes('textarea')?[{type:'textarea',value:'ざつ',defaultValue:''}]:[]"); b.click('close'); assert(!Object.keys(b.store).some(k => k.startsWith('karada.draft')), '消して閉じたら消える');
  // 書いている間に、ほかの端末で直っていた時は、両方を残す
  const c = load({ guide: 1 }); c.run("putPost(TODAY(),'m0','まえ',false);postSheet('m0')"); c.$('#ptx').value = 'まえ+手元'; c.input({ id: 'ptx', value: 'まえ+手元' }); c.run("closeSheet();postOf(TODAY(),'m0').text='よその端末';save();postSheet('m0')");
  assert.strictEqual(c.$('#ptx').value, 'よその端末\nまえ+手元');
});
test('版185 写真: 外した・変えた後に「元に戻す」。前の写真が戻る。文は戻さない', async () => {
  const boxes = {}, h = {}, wait = () => new Promise(ok => setTimeout(ok, 40)); fakeIDB(h, boxes);
  const a = load({ guide: 1 }); a.run('globalThis.__idb=x=>{globalThis.indexedDB=x}'); a.run('__idb')(h.indexedDB);
  const id = a.run("postId(TODAY(),'m0')"), full = async () => (await a.run(`photoGet('${id}')`) || {}).full, ph = () => a.run("!!postOf(TODAY(),'m0').ph");
  await a.run(`photoPut('${id}',{full:'まえの写真'})`); a.run("putPost(TODAY(),'m0','あさ',true);postSheet('m0')"); a.$('#ptx').value = 'あさ'; a.click('phdel'); a.click('psave'); await wait();
  assert(!ph() && !await full()); assert.strictEqual(a.run('undoIt.tx'), a.run("t('diary.ph.removed')"));
  a.click('undo'); await wait(); assert(ph()); assert.strictEqual(await full(), 'まえの写真');
  a.run("postSheet('m0');pd.nw={full:'あたらしい写真',thumb:'t'}"); a.$('#ptx').value = 'ひる'; a.click('psave'); await wait();
  assert.strictEqual(await full(), 'あたらしい写真'); assert.strictEqual(a.run('undoIt.tx'), a.run("t('diary.ph.changed')"));
  a.click('undo'); await wait(); assert.strictEqual(await full(), 'まえの写真'); assert.strictEqual(a.run("postOf(TODAY(),'m0').text"), 'ひる');
});
test('版185 日記の流れ: 1件ずつの鉛筆で直す窓が開き、閉じると見ていた日に戻る。日付からは日記の所へ', () => {
  const a = load({ guide: 1 }); a.run("putPost(day(2),'m1','おとといの昼',false);note(2,{id:'c9',text:'ざつ',chat:true,at:'09:00'});tab='history';hview='flow';cur=TODAY();save()");
  const v = a.view(), id = a.run("postOf(day(2),'m1').id"), k = a.run('day(2)');
  assert(v.includes(`data-act="flowedit" data-k="${k}" data-id="${id}"`) && v.includes(`data-act="flowedit" data-k="${k}" data-id="c9"`));
  a.click('flowedit', { k, id }); assert(/>おとといの昼<\/textarea>/.test(a.sheet())); assert.strictEqual(a.run('cur'), k);
  a.$('#ptx').value = 'なおした'; a.click('psave'); assert.strictEqual(a.run("postOf(day(2),'m1').text"), 'なおした'); assert(a.run('cur===TODAY()&&tab==="history"'));
  a.click('flowedit', { k, id }); a.click('pfood'); a.run('closeSheet()'); a.run('closeSheet()'); assert(a.run('cur===TODAY()'), '食べ物を足して戻っても、見ていた日に戻る');
  let went = 0; a.$('#view .card.diary').scrollIntoView = () => went++; a.click('goto', { k }); assert.strictEqual(went, 1); assert(a.run('tab==="today"&&cur===day(2)'));
});
test('版185 人にどう見えるか: 出す時は、流れと同じ形の小さいカードが出て、打つと変わる。自分だけにすると消える', () => {
  const a = snsIn({}); a.run("food(0,vec({kcal:321}),{m:1,n:'おでん'});postSheet('m1')"); let sh = a.sheet();
  assert(sh.includes('pubcard') && sh.includes('<p class="snsnames">おでん</p>') && sh.includes('テストの人') && !sh.includes('321'), 'カロリーは出さない');
  a.$('#ptx').value = '<大根>がしみた'; a.input({ id: 'ptx', value: '<大根>がしみた' }); assert(a.$('#pubnote').innerHTML.includes('<p class="dtx">&lt;大根&gt;がしみた</p>'));
  a.click('pubsel', { v: '' }); assert(!a.$('#pubbox').innerHTML.includes('pubcard'));
});
test('版185 みんな: 気持ちを送った後は、同じボタンをもう一度押すと取り消し。ほかの絵は、横の下向きから', async () => {
  const a = await snsOpen({}); const e = a.run('snsV.items[0]'), at = { who: e.who, id: e.id }, my = () => a.run(`snsFind('${e.who}','${e.id}').my.em`);
  const card = () => a.run(`snsCard(snsFind('${e.who}','${e.id}'))`), main = h => h.match(/<button class="rb snsfo"[^>]*>/)[0];
  assert(main(card()).includes('data-act="snsfeels"'), '送る前は、絵を開くボタン'); assert(!card().includes('snsfv'));
  a.click('snsfeels', at); a.click('snsfeel', { ...at, v: 'joy' }); await tick(); assert.strictEqual(my(), 'joy');
  let h = card(); assert(main(h).includes('data-act="snsfeel"') && main(h).includes('data-v="joy"') && main(h).includes('aria-pressed="true"'), '送った後は、同じボタンが取り消し');
  assert(/class="rb snsfv" data-act="snsfeels"/.test(h) && h.includes('😄') && h.includes(tx(a, 'sns.feel.did')));
  a.click('snsfeels', at); assert(!/class="snsfs"[^>]*hidden/.test(card()), '下向きで、ほかの絵が開く'); a.click('snsfeel', { ...at, v: 'love' }); await tick(); assert.strictEqual(my(), 'love');
  a.click('snsfeel', { ...at, v: 'love' }); await tick(); h = card(); assert.strictEqual(my(), null); assert(h.includes(tx(a, 'sns.feel.undone')) && main(h).includes('data-act="snsfeels"'), '1回で取り消して、そう言う');
});
test('版185 みんな: 反応が届いたら下の「みんな」に丸。開いた1回だけ「新しく◯つ届きました」。どこまで見たかは端末だけ', async () => {
  const a = await snsOpen({}), me = a.run('SNSME.who'), id = a.run("postId(TODAY(),'m0')"), rows = () => (snsView(a).match(/data-act="snsnews"/g) || []).length;
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow')"); a.run("tab='today';render()"); a.click('tab', { v: 'sns' }); await tick(); a.view(); await tick();
  assert.strictEqual(rows(), 0, 'まだ何も届いていない');
  a.run("tab='today';render()");
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'joy' }, 'demo-mame'); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'good' }, 'demo-kome');
  a.run('snsNewsCheck()'); await tick(); assert.strictEqual(a.json('[SNSNEWS.n,SNSNEWS.shown]').join(), '2,false');
  assert(!('seen' in JSON.parse(a.store[a.run('SNSKEY')])), '見せる前は、見たことにしない');
  a.click('tab', { v: 'sns' }); await tick(); a.view(); await tick(); a.view(); assert.strictEqual(rows(), 1); assert(snsView(a).includes(tx(a, 'sns.news.got', { n: 2 })) && snsView(a).includes('😄') && snsView(a).includes('👍'));
  assert.deepStrictEqual(JSON.parse(a.store[a.run('SNSKEY')]).seen[id], { joy: 1, good: 1 });
  assert(!a.store['karada.v1'].includes('seen') && !JSON.stringify(a.json('[settingsOut(),Object.keys(localEntries())]')).includes('seen'), '記録にも、同期で送る物にも入れない');
  a.run("tab='today';render()"); a.click('tab', { v: 'sns' }); await tick(); a.view(); await tick(); assert.strictEqual(rows(), 0, '2回目は出さない');
  // 取り消して、また付けたら、また知らせる
  a.run("tab='today';render()"); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: '' }, 'demo-kome'); a.run('snsNewsCheck()'); await tick();
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'love' }, 'demo-kome'); a.run('snsNewsCheck()'); await tick(); assert.strictEqual(a.run('SNSNEWS.n'), 1);
  a.click('tab', { v: 'sns' }); await tick(); a.view(); await tick(); a.click('snsnews'); await tick(); await tick(); a.click('snsnewsd'); await tick(); a.view(); await tick();
  assert.strictEqual(a.run('snsV.who'), me, '一覧の「日記を見る」で、自分のページの、その日記へ'); assert(a.run(`!!snsFind('${me}','${id}')`) && a.run('SNSNEWS') === null);
});
test('版185 みんな: 非公開の間は反応をかくすだけ(人からは絶対に見えない)。公開に戻すと出る。消すのは日記を消した時だけ', () => {
  const a = snsIn({}); snsClear(a); const me = a.run('SNSME.who'), id = a.run("postId(TODAY(),'m0')");
  const rows = () => a.json('snsMock.tables().react').filter(r => r[1] === me && r[2] === id).map(r => [r[0], r[3], r[4]]).sort();
  const own = () => snsPageAll(a, null).find(e => e.id === id);
  a.run("putPost(TODAY(),'m0','ないしょの朝',false,null,'flow')");
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_gb: 1, p_em: 'joy' }, 'demo-mame'); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'good' }, 'demo-kome');
  const before = rows(), got = own().got;
  a.run(`pubToggle(TODAY(),'${id}','')`); assert.deepStrictEqual(rows(), before, '行は残る'); assert.deepStrictEqual(own().got, {}, '非公開の間は、自分にも数を出さない');
  for (const who of ['demo-mame', 'demo-kome', 'demo-niku']) {
    const seen = JSON.stringify([snsAll(a, 'all', false, who), snsAll(a, 'follow', false, who), snsPageAll(a, me, who)]);
    assert(!seen.includes(id) && !seen.includes('ないしょの朝'), who + ' からは見えない');
    for (const [fn, arg] of [['sn_react', { p_em: 'joy' }], ['sn_react', { p_gb: 0, p_em: '' }], ['sn_report', { p_why: 'ad' }]]) assert.throws(() => snsCall(a, fn, { p_who: me, p_id: id, ...arg }, who), /not_found/);
  }
  assert.deepStrictEqual(snsAudit(a), []);
  a.run(`pubToggle(TODAY(),'${id}','flow')`); assert.deepStrictEqual(own().got, got, '公開に戻すと、また出る');
  a.run(`pubToggle(TODAY(),'${id}','')`); a.run("dropDiary(TODAY(),'m0');save()"); snsPageAll(a, null); assert.deepStrictEqual(rows(), [], '日記を消した時だけ、消える(非公開のまま消しても)');
  assert.deepStrictEqual(snsAudit(a), []);
});
test('版185 みんな: 「入れたら公開」で出た帯に「自分だけにする」。最後の1品を消して日記も消えたら「みんなの日記からも消しました」', async () => {
  const a = await snsOpen({}); a.run("globalThis.said=[];snsSay=(x,own)=>said.push([x,own?own.id:'']);S.snsAuto=true;tab='today';render()");
  const add = () => a.run("foodSheet(0);addCopies([{n:'バナナ',g:100,v:vec({kcal:90})}],0);closeSheet()"), id = a.run("postId(TODAY(),'m0')"), note = () => a.json("postOf(TODAY(),'m0')||null");
  add(); assert.strictEqual(note().pub, 'flow'); assert.deepStrictEqual(a.json('said.at(-1)'), [tx(a, 'sns.said.flow'), id], '帯に、取り下げのボタンが付く');
  a.run("delRecs(cur,[{key:'foods',id:getDay(cur).foods[0].id}])"); assert.strictEqual(note(), null); assert.strictEqual(a.json('said.at(-1)')[0], tx(a, 'sns.said.removed'));
  a.click('undo'); assert.strictEqual(note().pub, 'flow', '元に戻すと、日記も戻る');
  a.click('snsown', { day: a.run('TODAY()'), id }); assert.strictEqual(note().pub, undefined); assert.strictEqual(a.json('said.at(-1)')[0], tx(a, 'sns.said.hidden'));
  a.click('snsown', { day: a.run('TODAY()'), id }); assert.strictEqual(note().pub, undefined, '2回押しても、非公開のまま');
  const n = a.run('said.length'); a.run("delRecs(cur,[{key:'foods',id:getDay(cur).foods[0].id}])"); assert.strictEqual(a.run('said.length'), n, '出ていない日記は、何も言わない');
});
test('版185 みんな: 圏外で非公開にした時は「つながったら、人から見えなくなります」と言い、印は「送り待ち」', () => {
  const a = snsIn({}); a.run("globalThis.said=[];snsSay=x=>said.push(x);tab='today';putPost(TODAY(),'m0','あさ',false,null,'flow')"); const id = a.run("postId(TODAY(),'m0')"), tag = () => plain(a.run("pubTag(postOf(TODAY(),'m0'))"));
  a.run(`C={token:'a'.repeat(48),known:{},queue:[],pf:{'${id}':'[]'}};cstat='off';cloudPush=()=>{};cloudSoon=()=>{}`);
  a.run("SNSSRC=snsSrc();snsFit=()=>{}");
  a.run(`pubToggle(TODAY(),'${id}','')`); assert.strictEqual(a.run('said.at(-1)'), tx(a, 'sns.said.hideWait')); assert.strictEqual(tag(), tx(a, 'sns.state.hideWait'));
  a.run("cstat='ok'"); assert.strictEqual(tag(), tx(a, 'sns.pub.none'), 'つながっている時は、今までどおり');
  a.run(`cstat='off';delete C.pf['${id}']`); assert.strictEqual(tag(), tx(a, 'sns.pub.none'), '送れた後・一度も出ていない日記は「非公開」');
  a.run(`C.pf={'${id}':'[]'};pnTook([{id:'${id}',day:TODAY(),data:{post:'m0',text:'あさ'}}])`); assert.strictEqual(a.run(`C.pf['${id}']`), undefined, 'ほかの端末で非公開にした日記の控えは消す');
  // 圏外になった直後(まだ1回も送りそこねていない)に、最後の1品を消した時も「消しました」と言い切らない
  a.run("cstat='ok';navigator.onLine=false;S.days[TODAY()].notes=[{id:postId(TODAY(),'m1'),post:'m1',text:'',at:'12:00',pub:'flow'}];dropBlankPub(TODAY())"); assert.strictEqual(a.run('said.at(-1)'), tx(a, 'sns.said.removedWait'));
});
test('版185 みんな: プロフィールの窓を×で閉じる時、名前か自己紹介が変わっていれば聞く。変えていなければ聞かない', async () => {
  const a = await snsOpen({}); realDlg(a);
  const open = async () => { a.click('snsset'); await tick(); }, shut = () => a.run('userClose()'), asked = () => a.$('#dlg').innerHTML.includes(tx(a, 'sns.set.leave'));
  await open(); shut(); assert(!isOpen(a) && !asked(), '変えていない');
  await open(); a.input({ id: 'snsbio', value: '納豆が好きです' }); shut(); assert(isOpen(a) && asked()); a.run('dlgClose(false)');
  a.input({ id: 'snsbio', value: '' }); a.input({ id: 'snsnm', value: 'べつの名前' }); shut(); assert(isOpen(a) && asked()); a.run('dlgClose(false)');
  a.click('snsface', { v: 'e:1' }); await tick(); assert.strictEqual(a.run('snsS.name'), 'べつの名前', '顔を押しても、打ちかけは残る'); a.click('snsset', { k: 'keep' }); await tick(); assert.strictEqual(a.run('snsS.name'), 'べつの名前');
  a.$('#dlg').innerHTML = ''; a.click('snsprosave'); await tick(); assert(!isOpen(a)); await open(); shut(); assert(!isOpen(a) && !asked(), '保存した後は聞かない');
});
test('版185 みんな: もう見られない日記に気持ちを送ると、その1件が「この日記は、もう見られません」になる', async () => {
  const a = await snsOpen({}); realDlg(a); const L = a.json('snsV.items.map(e=>[e.who,e.id])'), [w, id] = L[0], at = { who: w, id };
  a.run("var R=snsMock.call;snsMock.call=(fn,x)=>{if(fn==='sn_react'||fn==='sn_report')throw new Error('not_found');return R(fn,x)}");
  const card = k => plain(a.run(`snsCard(snsFind('${k[0]}','${k[1]}'))`));
  a.click('snsfeel', { ...at, v: 'joy' }); await tick(); assert(card(L[0]).includes(tx(a, 'sns.gone.none'))); assert(!a.run(`snsCard(snsFind('${w}','${id}'))`).includes('data-act'), '押す物は残さない');
  assert(!a.run(`SNSLAST.items.some(e=>e.who==='${w}'&&e.id==='${id}')`), '圏外用の写しからも外す'); assert(!a.$('#dlg').innerHTML.includes(tx(a, 'sns.cannot')));
  assert(a.run(`snsCard(snsFind('${w}','${id}'),true)`).includes(tx(a, 'sns.gone.none')), '人のページでも同じ');
  a.click('snsgb', { who: L[1][0], id: L[1][1], v: '1' }); await tick(); assert(card(L[1]).includes(tx(a, 'sns.gone.none')), 'グーでも同じ');
  const e3 = a.json('snsV.items.filter(e=>!e.mine&&!snsV.gone[snsKey(e.who,e.id)]).map(e=>[e.who,e.id])')[0];
  a.run(`snsMenuSheet('${e3[0]}','${e3[1]}');snsWhy(SNSWHYS[0][0]);snsReport()`); await tick(); assert(!isOpen(a) && card(e3).includes(tx(a, 'sns.gone.none')), '通報でも同じ。窓は閉じる');
});
test('版185 みんな: 公開中で文のある日記の食事が変わったら「みんなの日記も変わりました」と「文を直す」。0になったら「公開中のままです」と「自分だけにする」', async () => {
  const a = await snsOpen({}); a.run("globalThis.said=[];snsSay=(x,o)=>said.push([x,o?o.act||'snsown':'']);S.snsAuto=false;tab='today';food(0,vec({kcal:100}),{m:0,id:'f1',n:'納豆',g:50});save();render()");
  const last = () => a.json('said.at(-1)||null'), count = () => a.run('said.length'), id = a.run("postId(TODAY(),'m0')");
  a.run("putPost(TODAY(),'m0','納豆をたくさん食べました。',false,null,'flow')"); assert.strictEqual(count(), 0, '書いて出しただけでは言わない');
  a.run("getDay(cur).foods[0].g=100;save()"); assert.strictEqual(count(), 0, '量だけ変えても、人に見える物は同じ');
  a.run("food(0,vec({kcal:200}),{m:0,id:'f2',n:'ごはん(白米)',g:150});save()"); assert.deepStrictEqual(last(), [tx(a, 'sns.said.changed'), 'snsfix']);
  a.run("delRecs(cur,[{key:'foods',id:'f1'}])"); assert.strictEqual(count(), 2);
  a.run("delRecs(cur,[{key:'foods',id:'f2'}])"); assert.deepStrictEqual(last(), [tx(a, 'sns.said.still'), 'snsown']);
  a.click('snsfix', { day: a.run('TODAY()'), id }); assert(isOpen(a) && a.sheet().includes('id="ptx"'), '「文を直す」で、書く窓'); a.run('closeSheet()');
  a.click('snsown', { day: a.run('TODAY()'), id }); const n = count(); a.run("food(0,vec({kcal:100}),{m:0,id:'f3',n:'卵',g:50});save()"); assert.strictEqual(count(), n, '非公開の日記は、何も言わない');
  // 同期で届いた分・ほかの端末の分は、次の保存でまとめて言わない
  a.run(`postOf(cur,'m0').pub='flow';snsNamesKeep();recvEntries([]);getDay(cur).foods.push({id:'f4',n:'みそ汁',g:100,m:0,v:vec({kcal:30})});snsNamesKeep();save()`); assert.strictEqual(count(), n);
});
test('版185 みんな: 日記の窓から食べ物を足して「文を直す」を押したら、書きかけの日記へ戻る。「自分だけにする」は、開いている日記の窓にも効く', async () => {
  const a = await snsOpen({}); a.run("S.snsAuto=false;tab='today';food(0,vec({kcal:100}),{m:0,id:'f1',n:'納豆',g:50});save();putPost(TODAY(),'m0','納豆だけ',false,null,'flow');render()");
  const id = a.run("postId(TODAY(),'m0')"), at = { day: a.run('TODAY()'), id }, text = () => a.run("postOf(TODAY(),'m0').text");
  a.run("postSheet('m0')"); a.$('#ptx').value = '書きかけ'; a.click('pfood'); a.run("addCopies([{n:'バナナ',g:100,v:vec({kcal:90})}],0)"); assert(a.run('!!dlink'));
  a.click('snsfix', at); assert(isOpen(a) && a.run('dlink===null&&!fs&&!!pd')); assert.strictEqual(a.$('#ptx').value, '書きかけ', '書きかけが残る');
  a.$('#ptx').value = '納豆とバナナ'; a.click('psave'); assert.strictEqual(text(), '納豆とバナナ'); assert(!isOpen(a), '保存した後に、前の文の窓がまた出ない');
  a.run('foodSheet(0)'); a.click('snsfix', at); assert(a.run('!fs&&!!pd'), 'ふつうの食べ物の窓からは、閉じてから開く');
  a.click('snsown', at); assert.strictEqual(a.run("[pd.want,pd.had,postOf(TODAY(),'m0').pub].join()"), ',,', '窓の出し方も、自分だけ'); a.$('#ptx').value = 'ないしょ'; a.click('psave');
  assert.strictEqual(text(), 'ないしょ'); assert.strictEqual(a.run("postOf(TODAY(),'m0').pub"), undefined, '保存しても、公開に戻らない');
});
/* ===== 直す・消す・移すの直し(版185。ONLY='版185' node tests/run.js) ===== */
const three = () => { const a = load({ guide: 1 }); a.run("render();['a','b','c'].forEach((id,i)=>food(0,vec({kcal:100+i}),{m:0,id,n:'品'+id,g:50}));save();render()"); return a; };
const meals = a => a.json("getDay(TODAY()).foods.map(e=>[e.id,e.m])");
test('版185 選ぶ: はじめは印なし。全部えらぶ。ボタンに品数。まとめて削除して、「元に戻す」1回で同じ順に戻る', () => {
  const a = three(), bar = () => a.$('#selbar').innerHTML; assert(a.view().includes('data-act="selopen" data-m="0"'));
  a.click('selopen', { m: '0' }); assert(!a.$('#selbody').innerHTML.includes('aria-checked="true"')); assert.strictEqual((bar().match(/ disabled/g) || []).length, 2, '印が無い間は押せない');
  a.click('selone', { id: 'a' }); assert(bar().includes('1品を削除') && bar().includes('1品を移す'), bar()); a.click('selone', { id: 'a' }); assert(!bar().includes('1品'));
  a.click('selall'); assert(bar().includes('3品を削除')); assert(a.$('#selbody').innerHTML.includes('全部はずす'));
  a.click('seldel'); assert.deepStrictEqual(meals(a), []); assert(a.lastCreated.innerHTML.includes('3品を削除しました'));
  a.click('undo'); assert.deepStrictEqual(meals(a), [['a', 0], ['b', 0], ['c', 0]]);
});
test('版185 選ぶ: まとめて別の食事・別の日へ移して、「元に戻す」1回で全部戻る。同じ日の同じ食事は押せない', () => {
  const a = three(); a.click('selopen', { m: '0' }); a.click('selone', { id: 'a' }); a.click('selone', { id: 'c' }); a.click('selmove');
  assert(a.$('#selbar').innerHTML.includes('どこへ移しますか') && a.$('#selbar').innerHTML.includes('data-act="selto" data-m="1"'));
  a.$('#ed').value = a.run('TODAY()'); a.click('selto', { m: '0' }); assert.deepStrictEqual(meals(a), [['a', 0], ['b', 0], ['c', 0]]);
  a.click('selto', { m: '1' }); assert.deepStrictEqual(meals(a), [['a', 1], ['b', 0], ['c', 1]]); assert(a.lastCreated.innerHTML.includes('2品を昼食へ移しました'), a.lastCreated.innerHTML);
  a.click('undo'); assert.deepStrictEqual(meals(a), [['a', 0], ['b', 0], ['c', 0]]);
  a.click('selopen', { m: '0' }); a.click('selall'); a.click('selmove'); a.$('#ed').value = a.run('shift(TODAY(),-1)'); a.click('selto', { m: '2' });
  assert.deepStrictEqual(meals(a), []); assert.deepStrictEqual(a.json("getDay(shift(TODAY(),-1)).foods.map(e=>[e.id,e.m])"), [['a', 2], ['b', 2], ['c', 2]]); assert(a.lastCreated.innerHTML.includes('昨日の夕食'), a.lastCreated.innerHTML);
  a.click('undo'); assert.deepStrictEqual(meals(a), [['a', 0], ['b', 0], ['c', 0]]); assert.deepStrictEqual(a.json("getDay(shift(TODAY(),-1)).foods"), []);
});
test('版185 選ぶ: 日を選んだ後に印を足しても、選んだ日のまま。閉じた後の2度押しで落ちない。日を空にしたら札は今の日', () => {
  const a = three(), y = a.run('shift(TODAY(),-1)'), bar = () => a.$('#selbar').innerHTML; a.click('selopen', { m: '0' }); a.click('selone', { id: 'a' }); a.click('selmove');
  a.click('dpick', { d: y }); a.click('selone', { id: 'b' }); assert(bar().includes(`aria-label="日" value="${y}"`), bar()); a.click('selmove'); a.click('selmove'); assert(!bar().includes(`value="${y}"`), '開き直したら今の日から');
  a.click('seldel'); assert.deepStrictEqual(meals(a), [['c', 0]]); for (const x of ['seldel', 'selall', 'selmove', 'selto']) a.click(x, { m: '1' }); assert.deepStrictEqual(meals(a), [['c', 0]]);
  a.run("editFood('c')"); a.change({ id: 'ed', value: y }); assert.strictEqual(a.$('#daytx').textContent, '昨日'); a.change({ id: 'ed', value: '' }); assert.strictEqual(a.$('#daytx').textContent, '今日');
});
test('版185 やり直す: 足す窓の中で消した時も、窓の中を描き直す', () => {
  const a = three(); a.click('mealview', { m: '0' }); const body = () => a.$('#fbody').innerHTML; a.click('mealedit', { id: 'b' }); a.click('editdel', { k: 'foods' }); a.click('undo'); assert(body().includes('data-id="b"')); a.click('redo'); assert(!body().includes('data-id="b"'), '消えた物が残って見えない');
  a.click('undo'); assert(body().includes('data-id="b"'));
  const b = three(); b.run('foodSheet(0);var N0=0,DA=drawAdded;drawAdded=(...x)=>{N0++;return DA(...x)}'); b.run("mealEdit('b')"); b.click('editdel', { k: 'foods' }); b.click('undo'); b.run('N0=0'); b.click('redo'); assert(b.run('N0') > 0); assert(b.run('!!undoIt.draw'));
});
test('版185 日の札: 直す窓のいちばん上に日の札。昨日・今日を先に並べ、選んで変更すると移る。運動も同じ札', () => {
  const a = three(); a.run("editFood('a')"); const h = a.$('#sheet').innerHTML, y = a.run('shift(TODAY(),-1)');
  assert(h.indexOf('data-act="daytog"') < h.indexOf('id="g"') && h.indexOf('id="ed"') < h.indexOf('id="g"'), '量の欄より上');
  assert(h.indexOf(`data-d="${y}"`) < h.indexOf('data-d="' + a.run('TODAY()') + '"') && h.indexOf('data-d="' + a.run('TODAY()') + '"') < h.indexOf('id="ed"'), '昨日・今日・カレンダーの順');
  a.$('#daybox').hidden = true; a.click('daytog'); assert.strictEqual(a.$('#daybox').hidden, false);
  a.click('dpick', { d: y }); assert.strictEqual(a.$('#daytx').textContent, '昨日'); assert.strictEqual(a.$('#ed').value, y); assert.strictEqual(a.$('#daybox').hidden, true);
  a.$('#g').value = '50'; a.click('upfood'); assert.deepStrictEqual(a.json("getDay(shift(TODAY(),-1)).foods.map(e=>e.id)"), ['a']); assert(a.lastCreated.innerHTML.includes('昨日へ移しました'));
  a.run("mutDay().ex.push({id:'x1',n:'ジョギング',min:30,kcal:200});editEx('x1')"); assert(a.$('#sheet').innerHTML.includes('data-act="daytog"'));
});
test('版185 けたの確かめ: ふだんの10倍をこえた時だけ聞く。「直す」なら何も変わらない。帯に前と後の数', () => {
  const a = three(), dlg = () => a.$('#dlg').innerHTML; realDlg(a); const id = a.run("rowKey(FOODS.find(f=>unitOf(f)&&!cntOf(rowKey(f))))"), u = a.run(`unitOf(FOODS[foodAt(${JSON.stringify(id)})])[1]`);
  a.run(`food(0,vec({kcal:100}),{m:1,id:'z',n:FOODS[foodAt(${JSON.stringify(id)})][0],fid:${JSON.stringify(id)},g:${u}});save()`);
  a.run("editFood('z')"); a.$('#g').value = String(u * 10); a.click('upfood'); assert.strictEqual(a.run("findRec('foods','z').g"), u * 10, 'ちょうど10倍は聞かない'); assert(a.lastCreated.innerHTML.includes('→'), a.lastCreated.innerHTML);
  a.run("editFood('z')"); a.$('#g').value = String(u * 10 + 1); a.click('upfood'); assert.strictEqual(a.run("findRec('foods','z').g"), u * 10, '聞いている間は変えない'); assert(dlg().includes('合っていますか')); a.click('dlgok'); assert.strictEqual(a.run("findRec('foods','z').g"), u * 10 + 1);
  assert.deepStrictEqual(a.json("['大葉','醤油','卵'].map(n=>FOODS.find(f=>f[0].startsWith(n))).map(f=>{const e={n:f[0],...fidProp(ROWFID.get(f))},u=unitRec(e)[1];return [bigFood(e,u*12),bigFood(e,Math.max(u*10,LIMITS.bigFrom)+1)]})"), [[false, true], [false, true], [true, true]], '1枚・小さじ1の品は、11枚などでは聞かない');
  const b = three(); realDlg(b); b.run("editFood('a')"); b.$('#g').value = '4500'; b.click('upfood'); assert(b.$('#dlg').innerHTML.includes('合っていますか') && b.$('#dlg').innerHTML.includes('4500')); b.click('dlgno'); assert.strictEqual(b.run("findRec('foods','a').g"), 50);
  b.click('upfood'); b.click('dlgok'); assert.strictEqual(b.run("findRec('foods','a').g"), 4500);
  b.run("mutDay().ex.push({id:'x1',n:'ジョギング',min:45,kcal:300,mets:7});editEx('x1')"); b.$('#em').value = '450'; b.$('#ek').value = '3000'; b.click('upex'); assert(b.$('#dlg').innerHTML.includes('450分')); b.click('dlgok');
  assert(b.lastCreated.innerHTML.includes('45分→450分'), b.lastCreated.innerHTML);
  b.run('exSheet()'); b.run('xs.sel=0'); b.$('#min').value = '450'; const n = b.run('getDay(cur).ex.length'); b.click('addex'); assert(b.$('#dlg').innerHTML.includes('450分')); b.click('dlgno'); assert.strictEqual(b.run('getDay(cur).ex.length'), n);
});
test('版185 直す窓は1つ: 中身の窓から開いても、食事の札・日の札・削除があり、移すと「元に戻す」が出る。足す窓の食事は変わらない', () => {
  const a = three(), body = () => a.$('#fbody').innerHTML; a.click('mealview', { m: '0' });
  assert(a.run('fs.see') && body().indexOf('class="item mitem"') < body().indexOf('class="mtr '), '見に来た時は、品が上');
  a.click('mealedit', { id: 'a' }); for (const s of ['data-act="emeal"', 'data-act="daytog"', 'data-act="editdel"', 'data-act="upfood"']) assert(body().includes(s), s);
  a.$('#g').value = '50'; a.run('editWas()'); a.$('#ed').value = a.run('cur'); a.click('emeal', { m: '2' }); assert.strictEqual(a.run('fs.m'), 0); a.click('upfood');
  assert.deepStrictEqual(meals(a), [['a', 2], ['b', 0], ['c', 0]]); assert(a.lastCreated.innerHTML.includes('夕食へ移しました')); assert(body().includes('data-id="b"') && !body().includes('data-id="a"'), '中身の窓に戻る');
  a.click('undo'); assert.deepStrictEqual(meals(a), [['a', 0], ['b', 0], ['c', 0]]); assert(body().includes('data-id="a"'));
  a.click('mealedit', { id: 'b' }); a.click('editdel', { k: 'foods' }); assert.deepStrictEqual(a.run('[document.body.classList.contains("open"),fs.view].join()'), a.run('[document.body.classList.contains("open"),"meal"].join()')); assert.deepStrictEqual(meals(a), [['a', 0], ['c', 0]]); assert(!body().includes('data-id="b"'));
  a.click('undo'); assert(body().includes('data-id="b"'));
});
test('版185 中身の窓の削除は2段階: 最後の1つは×で「削除」が出る。下の帯は1回のまま', () => {
  const a = three();
  a.run('foodSheet(0)'); const one = a.run("(()=>{const f=FOODS.find(f=>unitOf(f));return [stepBox({id:'q',n:f[0],g:unitOf(f)[1],v:vec({}),fid:ROWFID.get(f)}),stepBox({id:'q',n:f[0],g:unitOf(f)[1],v:vec({}),fid:ROWFID.get(f)},0)]})()"), [meal, bar] = one;
  assert(meal.includes('data-act="delarm"') && /class="delb" data-act="stepsub" data-id="q"[^>]*>削除</.test(meal) && !/class="sm[^"]*" data-act="stepsub"/.test(meal), meal);
  assert(!bar.includes('delarm') && /class="sm rm" data-act="stepsub"/.test(bar), bar);
});
test('版185 やり直す: 「元に戻す」の後の帯の「やり直す」で、削除・直し・移し・まとめて・セット・体重・日記が、押す前の姿へ', () => {
  const a = three(), bar = () => a.lastCreated.innerHTML, snap = () => a.json("[getDay(TODAY()).foods.map(e=>[e.id,e.m,e.g]),getDay(shift(TODAY(),-1)).foods.map(e=>[e.id,e.m,e.g]),(getDay(TODAY()).notes||[]).map(n=>n.id)]");
  const round = name => { const after = snap(); a.click('undo'); const before = snap(); assert(bar().includes('やり直す') && bar().includes('元に戻しました'), name); assert.notDeepStrictEqual(before, after, name); a.click('redo'); assert.deepStrictEqual(snap(), after, name); assert(bar().includes('元に戻す'), name); a.click('undo'); assert.deepStrictEqual(snap(), before, name); };
  a.click('delfood', { id: 'a' }); round('削除');
  a.click('selopen', { m: '0' }); a.click('selall'); a.click('seldel'); round('まとめて削除');
  a.run("editFood('a')"); a.$('#ed').value = a.run('cur'); a.$('#g').value = '50'; a.run('editWas()'); a.$('#g').value = '80'; a.click('emeal', { m: '1' }); a.click('upfood'); round('直し');
  a.click('selopen', { m: '0' }); a.click('selall'); a.click('selmove'); a.$('#ed').value = a.run('shift(TODAY(),-1)'); a.click('selto', { m: '2' }); round('別の日へ'); assert.strictEqual(a.run('cur'), a.run('TODAY()'));
  a.run("putPost(TODAY(),'m0','朝の日記',true);var D0=getDay(TODAY()).notes.find(n=>n.post);save()"); a.run("var R=dropDiary(TODAY(),'m0');save();undoBar({list:[{day:TODAY(),...R}],name:'日記'})"); round('日記');
  a.run("S.sets=[{id:'s1',n:'朝セット',items:[]}];foodSheet(0);setDrop('sets','s1',foodList)"); a.click('dlgok'); a.click('undo'); a.click('redo'); assert.deepStrictEqual(a.json('S.sets'), []); a.click('undo'); assert.strictEqual(a.run('S.sets.length'), 1);
  a.run('setWeight(TODAY(),60);save()'); wput(a, a.run('TODAY()'), '71'); a.click('undo'); assert.strictEqual(a.run('S.weights[TODAY()]'), 60); a.click('redo'); assert.strictEqual(a.run('S.weights[TODAY()]'), 71);
});
test('版185 さっき消した物: 帯が消えても、今日のうちは戻せる。端末だけに置き、控えにも送る設定にも入らない。次の日には無い', () => {
  const a = three(), card = () => { const h = a.view(), i = h.indexOf('data-og="trash"'); return i < 0 ? '' : h.slice(i, h.indexOf('</details>', i)); };
  assert.strictEqual(card(), ''); a.click('delfood', { id: 'b' }); a.run('undoBar(null)'); assert(card().includes('さっき消した物 1件') && card().includes('data-act="untrash" data-id="b"'), card());
  assert(!a.store['karada.v1'].includes('"b"') && a.store['karada.trash'].includes('"b"')); assert(!a.run('JSON.stringify(settingsOut())').includes('trash'));
  const again = load(JSON.parse(a.store['karada.v1']), { 'karada.trash': a.store['karada.trash'] }); assert(again.view().includes('data-act="untrash"'), '開き直しても残る');
  a.click('untrash', { id: 'b' }); assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(e=>e.id)'), ['a', 'b', 'c']); assert.strictEqual(card(), ''); a.click('untrash', { id: 'b' }); assert.strictEqual(a.run('getDay(TODAY()).foods.length'), 3, '2回押しても1件');
  a.click('delfood', { id: 'a' }); a.click('undo'); assert.strictEqual(card(), '', '帯で戻した物は出ない');
  a.run("mutDay().ex.push({id:'x1',n:'ジョギング',min:30,kcal:200})"); a.click('delex', { id: 'x1' }); assert(card().includes('ジョギング'));
  const old = JSON.parse(a.store['karada.trash']); old.on = '2000-01-01'; const b = load(JSON.parse(a.store['karada.v1']), { 'karada.trash': JSON.stringify(old) }); assert(!b.view().includes('data-act="untrash"')); assert(!('karada.trash' in b.store));
  a.run('S.hideK=true'); assert(!/200\s*</.test(card()), card());
  a.run('sessionStorage.setItem=()=>{};deviceClear()'); assert(!('karada.trash' in a.store));
});
test('版185 AIが消した食事: その食事の枠の中に「AIがN品消しました 元に戻す」。押すと戻って、知らせが出る', () => {
  const a = load({ guide: 1 }); a.run("const u=(id,n,m)=>({id:'undo-'+id,text:'',undo:{act:'del',id,kind:'food',on:TODAY(),data:{n,g:100,m,v:vec({kcal:100})}}});mutDay().notes=[u('a','ごはん',0),u('b','卵',0),{id:'undo-x',text:'',undo:{act:'del',id:'x1',kind:'ex',on:TODAY(),data:{n:'ジョギング',min:30,kcal:200,mets:null}}}];save()");
  let v = a.view(); const meal = v.indexOf('data-act="aiback" data-m="0"'); assert(meal > 0 && meal < v.indexOf('data-og="aiundo"'), '食事の枠の中。下のカードは残る'); assert(v.includes('AIが2品消しました') && v.includes('ごはん、卵') && v.includes('AIが運動を1件消しました'), plain(v).slice(0, 600)); assert(!v.includes('data-act="aiback" data-m="1"'));
  const said = () => a.lastCreated.textContent; a.click('aiback', { m: '0' }); assert.deepStrictEqual(a.json('getDay(TODAY()).foods.map(e=>e.id)'), ['a', 'b']); assert.strictEqual(said(), '2件を戻しました'); v = a.view(); assert(!v.includes('data-act="aiback" data-m="0"'));
  a.click('aiback', { m: 'ex' }); assert.strictEqual(a.run('getDay(TODAY()).ex.length'), 1); assert.strictEqual(said(), '「ジョギング」を戻しました');
});
test('版185 はじめに: 目的で目安が変わる間は、「目標の数字は変わりません」と言わない。目標の画面では今までどおり', () => {
  const a = load({ guide: 1 }); a.run("S.guide=2;S.ref={sex:'m',y:1990};wGo(2)"); assert(a.view().includes('上のカロリーの目安が') && !a.view().includes('計算は変わりません'));
  a.run("S.guide=1;tab='goal'"); assert(a.run('typeBody()').includes('計算は変わりません'));
});
test('版185 自分の食品を消した直後に「元に戻す」で、食品が同じ番号のまま戻る。記録は消えない', () => {
  const a = load({ guide: 1 }); a.run("S.myFoods=[['ぼくのパン',...vec({kcal:200})],['ぼくの汁',...vec({kcal:50})]];giveIds(S);food(0,vec({kcal:200}),{n:'ぼくのパン',m:0,id:'r1'});save()");
  const id = a.run('MYID.id(S.myFoods[0])'); a.run('foodSheet(0);newFoodForm(0)'); a.click('delmy');
  assert.strictEqual(a.run('S.myFoods.length'), 1); assert.strictEqual(a.run('getDay(cur).foods[0].fid'), id);
  a.click('undo'); assert.deepStrictEqual(a.json('S.myFoods.map(f=>f[0])'), ['ぼくのパン', 'ぼくの汁']); assert.strictEqual(a.run('MYID.id(S.myFoods[0])'), id); assert.strictEqual(a.run('getDay(cur).foods.length'), 1);
  a.run('newFoodForm(0)'); a.click('delmy'); a.run("S.myFoods.push(MYID.withId(['ぼくのパン',...vec({kcal:1})],rndId(MYID.head)))"); a.click('undo');
  assert.strictEqual(a.run("S.myFoods.filter(f=>f[0]==='ぼくのパン').length"), 1, '同じ名前を作り直した後は、2つにしない'); assert(a.alerts.length, '理由を知らせる');
});
test('版185 セットの直しかけは、「一覧にもどる」でも×でも聞く。変えていなければ、すぐ戻る', () => {
  const a = load({ guide: 1 }); a.run("S.sets=[{n:'朝',items:[{n:'卵',g:50,v:vec({kcal:140})},{n:'食パン',g:60,v:vec({kcal:250})}]}];S.exSets=[{n:'朝運動',items:[{n:'あるく',mets:null,min:30,kcal:100}]}];giveIds(S)"); realDlg(a);
  const id = a.run('S.sets[0].id'), asked = () => a.$('#dlg').innerHTML.includes('保存していません');
  const open = () => { a.run("dlgClose(false);foodSheet(0)"); a.$('#dlg').innerHTML = ''; a.click('editset', { id }); };
  open(); a.click('back'); assert(!asked() && a.run('!fs.set'), '変えていなければ、そのまま戻る');
  for (const act of ['back', 'close']) {
    open(); a.click('setrm', { j: '0' }); a.click(act); assert(asked(), act); assert.strictEqual(a.run('fs.set.items.length'), 1, '聞いている間は、そのまま');
    a.run('dlgClose(true)'); assert(a.run('!fs||!fs.set'), act); assert.strictEqual(a.run('S.sets[0].items.length'), 2);
  }
  open(); a.input({ id: 'sn', value: '昼' }); a.click('back'); assert(asked()); a.run('dlgClose(false)'); assert.strictEqual(a.run('fs.set.n'), '昼', '直しつづける');
  a.run("dlgClose(false);closeSheet();exSheet()"); a.$('#dlg').innerHTML = ''; const x = a.run('S.exSets[0].id'); a.click('editexs', { id: x }); a.click('backex'); assert(!asked() && a.run('!xs.set'));
  a.click('editexs', { id: x }); a.click('exsrm', { j: '0' }); a.click('backex'); assert(asked()); a.run('dlgClose(true)'); assert.strictEqual(a.run('S.exSets[0].items.length'), 1); assert(a.run('!xs.set'));
});
test('版185 セットの行に緑の「+」、「修正」に鉛筆。×は残る。運動のセットも同じ', () => {
  const a = load({ guide: 1 }); a.run("S.sets=[{n:'朝',items:[{n:'卵',g:50,v:vec({kcal:140})}]}];S.exSets=[{n:'朝運動',items:[{n:'あるく',mets:null,min:30,kcal:100}]}];giveIds(S);foodSheet(0)");
  const id = a.run('S.sets[0].id'), pico = a.run('PICO');
  assert(a.$('#fbody').innerHTML.includes(`class="qa" data-act="useset" data-id="${id}"`), '開いた時の行にも「+」');
  a.run('fs.cat=CAT.set;foodRows()'); const h = a.$('#flist').innerHTML;
  assert(h.includes(`class="qa" data-act="useset" data-id="${id}"`) && h.includes(`data-act="editset" data-id="${id}"`) && h.includes(pico + a.run("t('common.edit')")) && h.includes('data-act="delset"'), h);
  a.run('closeSheet();exSheet()'); const e = a.$('#xbody').innerHTML; assert(e.includes('class="qa mv" data-act="useexs"') && e.includes(pico) && e.includes('data-act="delexs"'), e);
});
test('版185 まとめて書く: 「少し」の行は、量を直すか「この量でよい」を押すまで合計に入れない', () => {
  const a = load({ guide: 1 }); const run = tx => a.run(`foodSheet(0);fs.bulk={text:'${tx}',lines:parseBulk('${tx}',0),read:'${tx}'};bulkDraw()`);
  run('ごはん少し、卵2個'); assert.deepStrictEqual(a.json('fs.bulk.lines.map(l=>[l.ask,l.unsure,bulkIn(l)])'), [[true, true, false], [false, false, true]]);
  const h = a.$('#blist').innerHTML; assert(h.includes('この量でよい') && a.run("bulkReady().length") === 1, h);
  a.click('bulkok', { i: '0' }); assert.strictEqual(a.run('bulkReady().length'), 2); assert(!a.$('#blist').innerHTML.includes('この量でよい'));
  run('ごはん少し'); a.input({ value: '80', dataset: { bg: '0' } }); assert.deepStrictEqual(a.json('[+fs.bulk.lines[0].g,bulkIn(fs.bulk.lines[0])]'), [80, true]); assert(a.$('#bfoot').innerHTML.includes('bulkadd'));
  run('ごはん少し'); a.click('bulkinc', { i: '0' }); assert.strictEqual(a.run('bulkIn(fs.bulk.lines[0])'), true);
  run('ごはん少し'); a.input({ value: '', dataset: { bg: '0' } }); assert.strictEqual(a.run('bulkIn(fs.bulk.lines[0])'), false, '空にしただけでは、決まらない');
  run('ごはん150グラム'); assert.strictEqual(a.run('bulkIn(fs.bulk.lines[0])'), true, '量が読めた行は、そのまま');
});
test('版185 ほかの食品にする: 直す窓で取りかえる。数え方が同じなら同じ数、ちがえば1つ分から。食事は引きつぎ、「元に戻す」で戻る', () => {
  const a = load({ guide: 1 }); a.run("const F=n=>FOODS.find(f=>f[0]===n);food(0,rowV(F('卵')),{n:'卵',g:100,m:2,id:'r1',fid:ROWFID.get(F('卵'))});food(0,rowV(F('ごはん(白米)')),{n:'ごはん(白米)',g:300,m:0,id:'r2'});save()");
  const key = n => a.run(`rowKey(FOODS.find(f=>f[0]==='${n}'))`);
  a.click('editfood', { id: 'r1' }); assert(a.sheet().includes('data-act="swap"'));
  a.click('swap'); assert(a.$('#swapbody').innerHTML.includes('id="swq"') && a.$('#swlist').innerHTML.includes('data-act="swappick"'), a.$('#swlist').innerHTML);
  a.input({ id: 'swq', value: 'ごはん' }); a.click('swappick', { id: key('ごはん(白米)') }); assert(a.$('#swapbody').innerHTML.includes('数え方がちがう'));
  assert.deepStrictEqual(a.json("(e=>[e.n,e.g])(findRec('foods','r1'))"), ['卵', 100], '反映を押すまで変えない'); assert.strictEqual(a.run('fs.to.g'), a.run("unitOf(FOODS.find(f=>f[0]==='ごはん(白米)'))[1]"));
  assert(a.run('swapped()'));
  const g = a.run('fs.to.g'); a.$('#g').value = String(g); a.click('upfood');
  assert.deepStrictEqual(a.json("(e=>[e.n,e.g,e.m,e.fid])(findRec('foods','r1'))"), ['ごはん(白米)', g, 2, key('ごはん(白米)')]); assert.strictEqual(a.run('undoIt.tx'), '「卵」を「ごはん(白米)」に変えました', '食事を移すのと同時でも、変わった食品を言う');
  a.click('undo'); assert.deepStrictEqual(a.json("(e=>[e.n,e.g,e.m])(findRec('foods','r1'))"), ['卵', 100, 2]);
  assert.deepStrictEqual(a.json("swapAmount(findRec('foods','r2'),300,FOODS.find(f=>f[0]==='玄米ごはん')||FOODS.find(f=>f[0]==='ごはん(白米)'))"), { g: 300 }, '茶碗2杯は、2杯のまま');
});
test('版225 話し言葉の文:のせ・かけた・のセット・きんとんと・皿の中の個数', () => {
  const a = load({}), g = w => a.json(`parseBulk(${JSON.stringify(w)},0).map(l=>l.f?l.f[0]+' '+l.g:'?')`);
  assert.deepStrictEqual(g('トーストに目玉焼きのせ'), ['食パン(トースト) 55', '目玉焼き 50']);
  assert.deepStrictEqual(g('サラダにドレッシングかけた').map(x => x.split(' ')[0]), ['グリーンサラダ', '和風ドレッシング']);
  assert.deepStrictEqual(g('カツ丼とそばのセット').map(x => x.split(' ')[0]), ['カツ丼', 'かけそば']);
  assert.strictEqual(g('栗きんとんと黒豆').length, 2);
  assert.deepStrictEqual(g('たこ焼き8個'), ['たこ焼き(6個) 184']);
  assert.deepStrictEqual(g('コーヒー ミルク入り'), ['コーヒー(ミルク入り) 170']);
});
test('版226 話し言葉の文:締めに・スープ残した・半分こ・31のアイス', () => {
  const a = load({}), g = w => a.json(`parseBulk(${JSON.stringify(w)},0).map(l=>l.f?l.f[0]+' '+l.g:'?')`);
  assert.deepStrictEqual(g('お鍋、締めに雑炊').map(x => x.split(' ')[0]), ['寄せ鍋(1人前)', '雑炊(おじや)']);
  assert.strictEqual(g('ラーメン スープ残した').length, 1); assert.deepStrictEqual(g('チャーハン半分こ'), ['チャーハン 125']);
  assert.deepStrictEqual(g('カール'), g('コーンスナック')); assert(/^ジョア/.test(g('ジョア')[0]));
  assert.deepStrictEqual(g('31のアイス'), ['アイス(普通脂肪) 100']); assert.deepStrictEqual(g('お茶漬け(鮭)').map(x => x.split(' ')[0]), ['鮭茶漬け']);
  assert.deepStrictEqual(g('味噌汁 豆腐').map(x => x.split(' ')[0]), ['味噌汁(豆腐とわかめ)']);
});
test('版243 右上の2人: 3食そろった時だけ・運動の記録がまだ無い日だけの言葉が、ほかの時に出ない', () => {
  const a = load({ guide: 1 }), F = a.json("zPick('sh.full')"), S = a.json("zPick('sh.still')"), got = k => a.json(`(()=>{zDuty='shuga';return castSay({k:'${k}'})})()`), has = (l, x) => x.every(y => l.includes(y)), no = (l, x) => !x.some(y => l.includes(y));
  assert(F.length > 0 && S.length >= 3); a.run('S.days={}');
  assert(has(got('full'), F.concat(S)) && has(got('any'), S) && no(got('any'), F) && no(got('done0'), F), '運動がまだの日'); for (const k of ['ask0', 'ask1', 'ask2']) assert(no(got(k), F.concat(S)), k);
  a.run('exr(0,100)'); assert(has(got('full'), F) && no(got('full'), S) && no(got('any'), S), '運動した日'); a.run("zDuty='candy'"); assert(a.json("castSay({k:'any'})").includes('アナタのこと、アタシが守ってあげる。'));
});
test('版244 右上の豆知識: 2回目に話す。記録した後から開いた時は1回目も。おやすみの日・目安をこえた直後・はじめての人には出さない', () => {
  const a = load({ guide: 1 }), know = (k, w, x = '') => a.json(`(()=>{${x};return zKnow({k:'${k}'},'${w}',0)})()`), N = a.json('ZN'), set = (t, j = 'null', g = 'false') => a.run(`coachTap=${t};coachJust=${j};coachGasp=${g}`);
  for (const w of ['mi', 'sh', 'cd', 'ms']) {
    assert(N[w + '.tip'].length >= 15, w + ' の豆知識が足りない: ' + N[w + '.tip'].length);
    set(1, 0); assert.deepStrictEqual(know('done0', w).sort(), N[w + '.tip'].slice().sort()); set(0, 0); assert.deepStrictEqual(know('done0', w), [], '入れたその時は、ほめる');
    set(0); assert.strictEqual(know('done0', w).length, N[w + '.tip'].length, '後から開いた時'); assert.strictEqual(know('full', w).length, N[w + '.tip'].length); assert.deepStrictEqual(know('ask1', w), [], '食事を聞く時は、まず聞く');
    set(1); assert.deepStrictEqual(know('rest', w), []); set(1, 'null', 'true'); assert.deepStrictEqual(know('much', w), []);
  }
  set(1); assert.deepStrictEqual(a.json("zKnow({k:'ask0',text:'x'},'mi',0)"), []); const two = [0, 1].map(d => a.json(`(()=>{coachTap=2;return zKnow({k:'any'},'mi',${d})})()`)); assert(two[0].length === N['mi.any'].length && two[1].length === N['mi.tip'].length, 'ブロミーの3回目は、一言と豆知識が半々');
});
test('版242 外す時だけ確かめ・はじめての公開の前に見える形・公開中の日記を消す前の言葉・ブロミーのセリフ3つ', async () => {
  const asked = [], a = snsIn({ type: {} }), w = async () => { for (let i = 0; i < 5; i++) await tick(); }, T = (k, o) => a.run(`t(${JSON.stringify(k)},${JSON.stringify(o || {})})`); let yes = false;
  a.put({ confirm: m => { asked.push(m); return yes; } }); const fol = () => snsCall(a, 'sn_people').follows.map(p => p.who);
  // 人の行:付けるのは1回。外す時だけ聞く。「やめる」なら、そのまま
  const p = snsCall(a, 'sn_suggest').items[0]; a.run("tab='sns';render()"); await w(); a.view(); a.click('snspfol', { who: p.who }); await w(); assert.deepStrictEqual([asked.length, fol()], [0, [p.who]]);
  a.click('snspfol', { who: p.who }); await w(); assert.deepStrictEqual([asked, fol()], [[T('sns.follow.off.ask', { name: p.name })], [p.who]]); yes = true; a.click('snspfol', { who: p.who }); await w(); assert.deepStrictEqual(fol(), []);
  // 人のページも同じ
  a.click('snspage', { who: p.who }); await w(); asked.length = 0; a.click('snsfollow'); await w(); assert.deepStrictEqual([asked.length, fol()], [0, [p.who]]); yes = false; a.click('snsfollow'); await w(); assert.deepStrictEqual([asked.length, fol()], [1, [p.who]]); a.click('snsback');
  // 公開:公開中が1件も無い時だけ、見える形を見せる。押すまでは出さない
  a.run('Object.values(S.days).forEach(D=>{D.notes=[]})'); a.run("putPost(TODAY(),'m0','<b>あさ</b>',false,null,'');putPost(TODAY(),'m1','ひる',false,null,'')"); const id = k => a.run(`postId(TODAY(),'${k}')`), pub = k => a.run(`pubOf(noteById(TODAY(),'${id(k)}'))||''`), day = a.run('TODAY()');
  a.click('snspub', { day, id: id('m0'), to: 'flow' }); let sh = a.sheet(); clean(sh, '見える形'); assert(pub('m0') === '' && sh.includes(T('sns.pub.see')) && sh.includes('pubcard') && sh.includes('&lt;b&gt;あさ') && !sh.includes('<b>あさ'));
  a.run('closeSheet()'); assert.strictEqual(pub('m0'), '', '閉じたら出さない'); a.click('snspub', { day, id: id('m0'), to: 'flow' }); a.click('snspubgo', { day, id: id('m0') }); assert.strictEqual(pub('m0'), 'flow'); assert(!isOpen(a));
  a.click('snspub', { day, id: id('m1'), to: 'flow' }); assert(pub('m1') === 'flow' && !isOpen(a), '2件めからは、すぐ出す'); a.click('snspub', { day, id: id('m1'), to: '' }); assert.strictEqual(pub('m1'), '', '非公開に戻すのは、すぐ');
  // 消す前:公開中だけ、言葉を足す
  asked.length = 0; a.click('snsdel', { day, id: id('m1') }); a.click('snsdel', { day, id: id('m0') }); assert.deepStrictEqual(asked, [T('diary.post.confirmDelete'), T('sns.del.also', { ask: T('diary.post.confirmDelete') })]); assert(a.run(`!!noteById(TODAY(),'${id('m0')}')`), '「やめる」なら残る');
  for (const s of ['エヴァにだけは乗らんといてくださいよ。', 'あかん、おかん、ヤカン開かんわ。', 'なめたらあかん、人生なめずに、野菜をかんで。']) assert(a.run(`ZMI.any.includes(${JSON.stringify(s)})`), s);
});
test('版241 流れの途中にすすめる人・反応の知らせから「気持ちをくれた人」の一覧へ', async () => {
  const a = snsIn({ type: {} }), me = a.run('SNSME.who'), w = async () => { for (let i = 0; i < 5; i++) await tick(); }, T = (k, o) => a.run(`t(${JSON.stringify(k)},${JSON.stringify(o || {})})`);
  const box = v => { const i = v.indexOf('class="card snssug"'); return i < 0 ? -1 : (v.slice(v.indexOf('class="snslist'), i).match(/<article /g) || []).length; }, n = v => (v.match(/class="card snssug"/g) || []).length;
  const open = async () => { a.run("tab='today';render()"); a.click('tab', { v: 'sns' }); await w(); return a.view(); };
  // A:フォロー中が1人以上 → 3件めの後に1つだけ。押しても箱は動かず、行も残る
  const s = snsCall(a, 'sn_suggest').items; snsCall(a, 'sn_follow', { p_who: s[0].who }); a.run("snsTook('sn_me',snsMock.call('sn_me'))");
  let v = await open(); clean(v, '途中の箱'); assert.deepStrictEqual([n(v), box(v)], [1, 3]); assert(v.includes(T('sns.find.mid')) && !v.includes(T('sns.find.h')) && !v.slice(v.indexOf('card snssug')).split('</h2>')[1].split('snsfind')[0].includes(s[0].who), 'フォロー中の人は、すすめない');
  a.click('snspfol', { who: s[1].who }); await w(); v = a.view(); assert.deepStrictEqual([n(v), box(v)], [1, 3], '押しても動かない'); assert(v.includes('data-who="' + s[1].who + '" aria-pressed="true"'));
  a.click('snstab', { v: 'follow' }); await w(); assert.strictEqual(n(a.view()), 0, '「フォロー中」の側には出さない'); a.click('snstab', { v: 'all' }); await w();
  // 0人 → 流れの上。その回に1人フォローしても、上のまま(途中へ飛ばない)
  for (const p of snsCall(a, 'sn_people').follows) snsCall(a, 'sn_follow', { p_who: p.who, p_on: false }); a.run("snsTook('sn_me',snsMock.call('sn_me'))");
  v = await open(); assert(n(v) === 1 && v.indexOf('card snssug') < v.indexOf('class="snslist')); a.click('snspfol', { who: s[2].who }); await w(); v = a.view(); assert(n(v) === 1 && v.indexOf('card snssug') < v.indexOf('class="snslist'));
  // 短い流れ(1件)でも落ちない。0件・すすめる人が0人なら、途中の箱は無い
  a.run("snsV.sat='mid';snsV.items=snsV.items.slice(0,1)"); assert.strictEqual(box(a.view()), 1); a.run('snsV.items=[]'); assert.strictEqual(n(a.view()), 0); a.run('snsV.items=null;snsV.sug=[]'); a.view(); await w(); assert.strictEqual(n(a.view()), 0);
  // B:1つ → 名前だけの文。押すと一覧。そこから返せて、日記へも行ける
  a.run("putPost(TODAY(),'m0','あさ',false,null,'flow');tab='today';render()"); const id = a.run("postId(TODAY(),'m0')"), nm = x => a.run(`snsMock.tables().people.find(p=>p.who===${JSON.stringify(x)}).name`);
  await open(); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'joy' }, 'demo-mame'); v = await open(); clean(v, '知らせ1つ'); assert(v.includes(T('sns.news.got1', { name: nm('demo-mame') })) && !v.includes(T('sns.news.see')));
  a.click('snsnews'); await w(); let sh = a.sheet(); clean(sh, '知らせからの一覧'); assert(a.run('snsP.tab') === 'feels' && sh.includes('data-who="demo-mame"') && sh.includes('data-act="snsnewsd"') && a.run('SNSNEWS') === null && !a.view().includes('data-act="snsnews"'));
  a.click('snspfol', { who: 'demo-mame' }); await w(); assert(a.sheet().includes('data-who="demo-mame" aria-pressed="true"'), 'その場で返せる'); a.click('snsnewsd'); await w(); assert(a.run('snsV.who') === me && a.run(`!!snsFind('${me}','${id}')`));
  a.click('snsback'); a.run("snsPplSheet('feels')"); await w(); assert(!a.sheet().includes('snsnewsd'), '自分のページなどから開いた時は出さない'); a.run('closeSheet()');
  // 2つ → 数と、いちばん新しい人。見る前に全部外されていたら、日記へ。名前が読めなければ、今までの文
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'good' }, 'demo-kome'); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'love' }, 'demo-soto'); v = await open(); clean(v, '知らせ2つ');
  assert(v.includes(T('sns.news.got', { n: 2 })) && v.includes(T('sns.news.gotlast', { name: nm(snsCall(a, 'sn_people').feels[0].who) })));
  for (const x of ['demo-mame', 'demo-kome', 'demo-soto']) snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: '' }, x); a.click('snsnews'); await w(); assert.strictEqual(a.run('snsV.who'), me, '0人なら、日記へ'); a.click('snsback');
  a.run("tab='today';render();snsNewsCheck()"); await w(); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'joy' }, 'demo-kome'); a.run("globalThis.__p=snsApi.people;snsApi.people=()=>Promise.reject(new Error('net'))"); v = await open(); assert(v.includes(T('sns.news.got', { n: 1 })) && v.includes(T('sns.news.see'))); a.click('snsnews'); await w(); assert.strictEqual(a.run('snsV.who'), me);
});
test('版240 人とつながる:フォロー中が0人の人に、すすめる人が出る。人をさがす・つながりの一覧・フォローの知らせ。人の行の形は1つ', async () => {
  const a = snsIn({ type: { goal: 'lose' } }), me = a.run('SNSME.who'), ord = { type: 1, start: 2, recent: 3 }, rows = h => (h.match(/class="snspr"/g) || []).length;
  a.run(RICH); a.run("note(0,{id:postId(day(0),'m1'),text:'ひるごはん',post:'m1',at:'12:00',pub:'flow'});save()");
  // 見本の裏側:すすめる人(理由は1人1つ。理由の順。自分・フォロー中・非表示・ブロックは出ない)
  const s = snsCall(a, 'sn_suggest').items;
  assert(s.length > 3 && s.length <= a.json('LIMITS.snsSuggest')); assert.deepStrictEqual(Object.keys(s[0]).sort(), ['face', 'following', 'name', 'nth', 'type', 'who', 'why']);
  assert(s.every((p, i) => p.who !== me && ord[p.why] && p.nth >= 1 && p.following === false && (!i || ord[s[i - 1].why] <= ord[p.why])), '理由の順');
  assert(s[0].why === 'type' && s.filter(p => p.why === 'type').every(p => p.type.goal === 'lose') && s.filter(p => p.why !== 'type').every(p => p.type.goal !== 'lose'), '目的が同じ人が先');
  assert(snsCall(a, 'sn_suggest', {}, 'demo-yuru').items.every(p => p.who !== 'demo-yuru'));
  const [p1, p2, p3] = s.map(p => p.who);
  snsCall(a, 'sn_mute', { p_who: p2 }); snsCall(a, 'sn_block', { p_who: p3 });
  assert(!snsCall(a, 'sn_suggest').items.some(p => p.who === p2 || p.who === p3), '非表示・ブロックの人は出ない');
  snsCall(a, 'sn_mute', { p_who: p2, p_on: false }); snsCall(a, 'sn_block', { p_who: p3, p_on: false });
  assert.deepStrictEqual([snsCall(a, 'sn_me').n, snsCall(a, 'sn_me').news.fol], [{ follows: 0, followers: 0, got: snsCall(a, 'sn_me').n.got }, 0]);
  // 画面:フォロー中が0人 → 流れの上に3人。押すと、その場で「✓ フォロー中」になり、箱は残る
  a.run("snsTook('sn_me',snsMock.call('sn_me'));tab='sns';render()"); await tick(); await tick();
  let v = a.view(); clean(v, 'すすめる人の箱'); assert(v.includes('class="card snssug"') && rows(v) === 3 && v.includes('data-act="snsfind"'), '3人と、人をさがす');
  assert(v.includes(a.run("t('sns.sug.type')")) && v.includes('data-act="snspfol" data-who="' + p1 + '" aria-pressed="false"'));
  a.click('snspfol', { who: p1 }); await tick(); await tick(); v = a.view();
  assert(v.includes('data-act="snspfol" data-who="' + p1 + '" aria-pressed="true"') && rows(v) === 3, '押した結果が、その場で見える'); assert.strictEqual(a.run('SNSME.n.follows'), 1);
  a.click('snspfol', { who: 'evil' }); a.click('snspfol', { who: me }); await tick(); assert.strictEqual(snsCall(a, 'sn_people').follows.length, 1, 'おかしい番号は送らない');
  // 人をさがす:読み直すので、フォローした人は出ない。もどると、流れ
  a.click('snsfind'); await tick(); await tick(); v = a.view(); clean(v, '人をさがす');
  assert(a.run('snsV.find') && v.includes('<h1>' + a.run("t('sns.find.btn')") + '</h1>') && rows(v) === snsCall(a, 'sn_suggest').items.length && rows(v) > 3 && !v.includes('data-who="' + p1 + '"'));
  a.click('snspgo', { who: p2 }); await tick(); assert.strictEqual(a.run('snsV.who'), p2, '行を押すと、その人のページ'); a.click('snsback'); assert(a.run('snsV.find&&!snsV.who'), 'ページから戻ると、さがす画面');
  a.click('snsback'); assert(!a.run('snsV.find')); a.run("snsEnter(true);render()"); await tick(); await tick();
  v = a.view(); assert(v.includes('data-act="snsfind"') && !v.slice(0, v.indexOf('class="snslist')).includes('snssug'), '1人でもフォローしていれば、流れの上には出さない(途中に出す=版241)');
  // フォローの知らせ:相手がフォローすると、帯と丸。一覧を開くと消える。2回開いても同じ
  snsCall(a, 'sn_follow', { p_who: me }, p2); snsCall(a, 'sn_follow', { p_who: me }, p1);
  assert.deepStrictEqual(snsCall(a, 'sn_me').news, { fol: 2, name: a.run(`snsMock.tables().people.find(p=>p.who===${JSON.stringify(p1)}).name`) });
  a.run('snsMeNew()'); await tick(); await tick(); v = a.view(); clean(v, 'フォローの帯');
  assert(v.includes('data-act="snsppl" data-v="followers"'), '帯'); assert(v.includes(a.run("t('sns.news.foln',{n:2})")), '帯の言葉'); assert.strictEqual(a.run('snsFolNew()'), 2);
  a.click('snsppl', { v: 'followers' }); await tick(); await tick(); await tick();
  let sh = a.sheet(); clean(sh, 'つながりの窓'); assert(rows(sh) === 2 && (sh.match(/class="snsnew"/g) || []).length === 2 && (sh.match(/data-act="snsptab"/g) || []).length === 3, '3つの切りかえと、新しいの札');
  assert(sh.includes('data-who="' + p1 + '" aria-pressed="true"') && sh.includes('data-who="' + p2 + '" aria-pressed="false"'), 'こちらがフォロー中かが、行で分かる');
  assert.strictEqual(a.run('SNSME.news.fol'), 0); assert(!a.view().includes('data-v="followers"><span class="snsnf'), '帯が消える'); assert.deepStrictEqual(snsCall(a, 'sn_people').followers.map(p => p.fresh), [false, false]);
  assert.deepStrictEqual(snsCall(a, 'sn_seen').news, { fol: 0, name: '' });
  a.click('snspfol', { who: p2 }); await tick(); await tick(); assert(a.sheet().includes('data-who="' + p2 + '" aria-pressed="true"') && rows(a.sheet()) === 2, '一覧の中で返せる'); assert.strictEqual(snsCall(a, 'sn_me').n.follows, 2);
  a.click('snsptab', { v: 'follows' }); assert(rows(a.sheet()) === 2); a.click('snsptab', { v: 'evil' }); assert.strictEqual(a.run('snsP.tab'), 'follows');
  // 相手が、見る前に外す → 知らせは出ない。ブロック → どこにも出ない
  snsCall(a, 'sn_follow', { p_who: me }, p3); snsCall(a, 'sn_follow', { p_who: me, p_on: false }, p3); assert.strictEqual(snsCall(a, 'sn_me').news.fol, 0);
  snsCall(a, 'sn_follow', { p_who: me }, p3); snsCall(a, 'sn_block', { p_who: p3 }); assert.deepStrictEqual([snsCall(a, 'sn_me').news.fol, snsCall(a, 'sn_me').n.followers, snsCall(a, 'sn_people').followers.length], [0, 2, 2]);
  // 気持ちをくれた人:絵をくれた人だけ(グーだけの人は出ない)。非公開の間は、返さない
  const id = a.run("postId(day(0),'m1')"), before = snsCall(a, 'sn_people').feels.map(p => p.who);
  snsCall(a, 'sn_react', { p_who: me, p_id: id, p_gb: 1 }, 'demo-yuru'); snsCall(a, 'sn_react', { p_who: me, p_id: id, p_em: 'joy' }, 'demo-soto');
  const fe = snsCall(a, 'sn_people').feels; assert(fe.some(p => p.who === 'demo-soto' && p.em === 'joy') && (before.includes('demo-yuru') || !fe.some(p => p.who === 'demo-yuru')));
  assert.deepStrictEqual(Object.keys(fe[0]).sort(), ['em', 'face', 'following', 'name', 'who']); assert.strictEqual(snsCall(a, 'sn_me').n.got, Object.values(snsCall(a, 'sn_page').items.find(e => e.id === id).got).reduce((x, y) => x + y, 0), '数は、日記の got と同じ元');
  a.click('snsptab', { v: 'feels' }); assert(a.sheet().includes(a.run("t('sns.ppl.feels.note')")));
  a.run("closeSheet();snsPplSheet('feels')"); await tick(); await tick(); sh = a.sheet(); clean(sh, '気持ちをくれた人'); assert(rows(sh) === fe.length && sh.includes('class="snsem"'));
  a.run(`setPub(day(0),noteById(day(0),${JSON.stringify(id)}),'');save()`); assert.deepStrictEqual([snsCall(a, 'sn_people').feels, snsCall(a, 'sn_me').n.got], [[], 0]);
  // 自分のページ:人数は自分にだけ。人のページには出さない
  a.run('closeSheet()'); a.click('snspage', {}); await tick(); await tick(); await tick(); v = a.view(); clean(v, '自分のページ');
  assert(v.includes('class="snsties"') && (v.match(/data-act="snsppl"/g) || []).length === 3, '3つの数'); a.click('snsback');
  a.click('snspage', { who: p1 }); await tick(); await tick(); assert(a.run('snsV.page.person.me') === false && !a.view().includes('class="snsties"'), '人のページには、人数を出さない');
  // 下書きと同じ形:関数と列があり、返事の鍵がそろう
  const sql = fs.readFileSync(path.join(__dirname, '..', 'server', 'draft_sns.sql'), 'utf8');
  for (const k of ['function public.sn_suggest(p_token text)', 'function public.sn_seen(p_token text)', 'fol_seen_at timestamptz', "'followers'", "'feels'", "'news', jsonb_build_object('fol'"]) assert(sql.includes(k), k);
  assert.deepStrictEqual(Object.keys(snsCall(a, 'sn_people')).sort(), ['blocks', 'feels', 'followers', 'follows', 'mutes']);
  assert.deepStrictEqual(a.json('SNSSUGS.map(x=>x[0])'), [...sql.match(/case c\.why ([^)]*?) else/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]).concat('recent'), '理由の鍵は、下書きと同じ並び');
});
test('版239 フォローしてもらうリンクとQR:自分のページから出せて、受け取った人は参加の後にその人のページへ着く。引き継ぎのIDは入らない', async () => {
  const wait = () => new Promise(r => setTimeout(r, 20)), cloud = { 'karada.cloud': JSON.stringify({ token: CODE, known: {}, queue: [] }) }, ME = '11111111-2222-4333-8444-555555555555';
  const live = (state, hash) => { const a = load({ guide: 1, ...state }, state.noid ? {} : cloud, null, null, hash); return a; };
  // 出す側:参加中で、IDがある人だけ。見本の人(IDが無い)には出さない
  const d = snsIn({}); d.run("tab='sns';snsV.who=SNSME.who;snsV.page={person:{who:SNSME.who,name:'見本',me:true},items:[],next:null};render()"); assert(!d.view().includes('data-act="snslink"'), 'IDが無い人');
  const a = live({ snsTry: true }); a.run(`SNSME={member:true,state:'on',who:'${ME}',name:'テスト'};tab='sns';snsV.who=SNSME.who;snsV.page={person:{who:SNSME.who,name:'テスト',me:true},items:[],next:null};render()`);
  assert(a.view().includes('data-act="snslink"')); a.click('snslink'); const h = a.sheet();
  assert(h.includes('#u=' + ME) && h.includes('<svg viewBox="-4 -4 45 45"'), 'リンクとQR'); assert(!h.includes(CODE), '引き継ぎのIDは入らない'); assert.strictEqual(a.run("qrSvg('x'.repeat(85))"), '');
  // 受け取る側:IDが無い人は、作るかを聞かれるだけ。スイッチは入らず、控えは残る
  const n = live({ noid: 1 }, '#u=' + ME); assert.strictEqual(n.run('S.snsGo.who'), ME); assert(!n.run('snsOn()') && n.run('tab') === 'today');
  // IDがある人:参加の流れに「参加すると、ページが開く」。参加が終わると、そのページへ。控えは消える
  const b = live({}, '#u=' + ME); b.run("SNSME={member:false,closed:false}"); await wait(); b.run("SNSME={member:false,closed:false};render()");
  assert(b.run('snsOn()') && b.run('tab') === 'sns'); assert(b.view().includes(b.run("t('sns.link.wait')"))); assert.strictEqual(b.run('snsGo()'), false, '参加前は開かない'); assert(b.run('!!S.snsGo'));
  b.run(`snsApi.me=async()=>({member:false});snsApi.join=async()=>{SNSME={member:true,state:'on',who:'me',name:'わたし'};return SNSME};snsV.agree=true;snsV.busy=false;snsJoin()`); await wait();
  assert.strictEqual(b.run('snsV.who'), ME); assert(!b.run('!!S.snsGo'), '開いたら控えは消える');
  // 30日たった控え・おかしい番号は、使わない
  const c = live({ snsGo: { who: ME, day: '2020-01-01' } }); assert.strictEqual(c.run('snsWaits()'), ''); assert(!c.run('!!S.snsGo'));
  const x = live({}, '#u=<b>'); assert(!x.run('!!S.snsGo') && x.run('tab') === 'today');
});
test('版238 具を選ぶ:文の一覧の行からも選べて、その行だけが置きかわる。もつ鍋・火鍋・マーラータンの具', () => {
  const a = load({ guide: 1 }), html = () => a.$('#blist').innerHTML, q = x => { a.run(`foodSheet(2);fs.q=${JSON.stringify(x)};foodRows()`); return a.$('#flist').innerHTML; };
  for (const [w, id] of [['もつ鍋', 'motsu'], ['火鍋', 'hinabe'], ['マーラータン', 'mala'], ['キムチ鍋', 'nabe']]) assert(q(w).includes(`data-act="build" data-id="${id}"`), w);
  a.run("foodSheet(2)"); a.click('bulk', {}); a.run("$('#bulk').value='おでん3つ、ビール'"); a.click('bulkread', {});
  assert(/data-act="bulkbld" data-i="0"/.test(html()) && !/data-act="bulkbld" data-i="1"/.test(html()), 'おでんの行だけに出る');
  const tap = n => a.click('bldadd', { i: String(a.run(`fs.bld.b[4].findIndex(p=>p[0]==='${n}')`)) });
  a.click('bulkbld', { i: '0' }); assert(a.$('#fbody').innerHTML.includes('data-act="bldgo" disabled')); tap('卵'); a.click('back'); assert(a.$('#fbody').innerHTML.includes('id="blist"') && a.run('fs.inBulk&&!fs.bld'), '文の一覧へ戻る'); assert(html().includes('おでん(大根・卵・こんにゃく・ちくわ)') && !a.run('!!fs.bulk.lines[0].built'), '戻っただけなら、前のまま');
  a.click('bulkbld', { i: '0' }); tap('卵'); tap('こんにゃく'); tap('牛すじ'); assert.strictEqual(a.json('getDay(cur).foods').length, 0); a.click('bldgo');
  assert(html().includes('おでん(卵・こんにゃく・牛すじ)') && a.json('getDay(cur).foods').length === 0, '行が替わるだけで、まだ記録しない');
  a.click('bulkbld', { i: '0' }); assert.strictEqual(a.run('Object.values(fs.bld.n).reduce((x,y)=>x+y,0)'), 3, '選んだ数が残る'); a.click('back');
  a.click('bulkadd', {});
  const f = a.json('getDay(cur).foods'); assert.deepStrictEqual(f.map(x => x.n), ['おでん(卵・こんにゃく・牛すじ)', 'ビール']); assert.strictEqual(f[0].g, 120);
});
test('版255 麻辣湯の具:見出しで分かれ、飛ぶボタンに選んだ数が出る。見出しの無い料理は、今までどおり', () => {
  const a = load({ guide: 1 }), B = a.json('BUILDS'), html = () => a.$('#fbody').innerHTML, mala = B.find(b => b[0] === 'mala'), at = n => mala[4].findIndex(p => p[0] === n);
  a.run("foodSheet(1);fs.q='麻辣湯';foodRows()"); a.click('build', { id: 'mala' });
  const G = a.json('bldGroups(fs.bld.b)'), seen = G.flatMap(g => g[1]);
  assert.deepStrictEqual(seen, mala[4].map((p, i) => i).filter(i => mala[4][i][3] !== 1), 'どの具も、1回だけ出る'); assert(seen.length >= 80, String(seen.length));
  assert.strictEqual(new Set(G.map(g => g[0])).size, G.length, '同じ見出しは1つ'); assert(G.every(g => g[0]));
  G.forEach((g, k) => assert(html().includes(`data-act="bldjump" data-g="${k}"`) && html().includes(`id="bg${k}">${g[0]}<`), g[0]));
  for (const n of ['ロブスター団子', 'レインボー巻き', 'カニ風味団子', '魚卵入り団子', 'ブンモジャ', '鴨の血', 'エビ団子', '卵黄入りエビ団子']) assert(at(n) >= 0, n);
  assert(html().includes('<b class="lg">卵黄入りエビ団子</b>') && html().includes('<b>エビ団子</b>'), '8字の名前だけ、字を小さくする');
  assert.strictEqual(a.run("OLDNAME['マーラータンの具 えび団子']===rowKey(FOODS.find(f=>f[0]==='エビ団子'))"), true, '前の名前からも引ける');
  const k = G.findIndex(g => g[0] === '団子・練り物'); a.click('bldadd', { i: String(at('レインボー巻き')) }); a.click('bldadd', { i: String(at('レインボー巻き')) }); a.click('bldadd', { i: String(at('ロブスター団子')) });
  assert(html().includes(`data-g="${k}">団子・練り物 <b class="num">3</b>`), '選んだ数'); a.click('bldjump', { g: String(k) }); assert.strictEqual(a.run('Object.values(fs.bld.n).reduce((x,y)=>x+y,0)'), 3, '飛んでも、選んだ数は変わらない');
  a.click('bldgo'); const f = a.json('getDay(cur).foods'); assert.strictEqual(f.length, 1); assert.strictEqual(f[0].n, 'マーラータン(ロブスター団子・レインボー巻き2)'); assert.strictEqual(f[0].g, 104);
  for (const b of B.filter(b => !['mala', 'hinabe', 'tempura', 'oden', 'nabe', 'miso', 'motsu'].includes(b[0]))) assert(b[4].every(p => p.length === 4), b[1]);
  a.run("foodSheet(1);fs.q='すき焼き';foodRows()"); a.click('build', { id: 'suki' }); assert(!html().includes('bldjump') && !html().includes('bldh'));
});
test('版259 みんなの日記:条件と残りを最初に出す。公開の初めは「自分で選ぶ」。印が無い間は押せない', async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'server/draft_sns.sql'), 'utf8'), lim = k => +sql.match(new RegExp(`when '${k}'\\s+then (\\d+)`))[1];
  const a = load({ guide: 1 }); assert.deepStrictEqual([a.run('LIMITS.joinAge'), a.run('LIMITS.joinLog')], [lim('srv_join_age'), lim('srv_join_log')], 'サーバーと同じ数');
  assert.strictEqual(a.run('snsFresh().auto'), false, '初めは、自分で選んで公開する');
  a.run("tab='sns'"); let v = a.view(); assert(v.includes('class="jcond"') && v.includes(tx(a, 'sns.cond.noId')) && v.split(tx(a, 'sns.cond.noId')).length === 3 && v.includes('about.html#minna'), 'IDが無い時も、条件を出す');
  const open = (made, days) => { a.run(`C={token:'t',known:{},queue:[],rev:1};cjoin=null;S.days={};for(let i=0;i<${days};i++)S.days[shift(TODAY(),-i)]={foods:[{id:'f'+i,n:'x',g:1,m:1,v:[]}],ex:[]};SNSME={member:false,closed:false${made === null ? '' : `,wait:{age:${made},log:${3 - Math.min(3, days)}}`}};snsV=snsFresh()`); return a.run('snsJoinView()'); };
  v = open(2, 1); assert(v.split('あと2日<').length === 3 && /data-act="snsstep" data-v="1" disabled/.test(v), v.slice(-900));
  v = open(0, 3); assert(!/あと\d/.test(v.slice(v.indexOf('jcond'))) && !/data-v="1" disabled/.test(v), 'そろえば、始められる');
  v = open(null, 3); assert(!/data-v="1" disabled/.test(v) && !v.includes('あと'), '返事がまだの時は、日数では止めない'); assert(!/data-v="1" disabled/.test(open(null, 1))); // 端末では、入れた日が分からない。断るのはサーバー
  a.run(`C={token:'t',known:{},queue:[],rev:1};SNSME={member:false,closed:false,wait:{age:0,log:2}}`); v = a.run('snsJoinView()'); assert(v.includes('あと2日<') && /data-v="1" disabled/.test(v), 'さかのぼって何日分も入れていても、サーバーの数に合わせる(版266)');
  a.run('snsV.step=SNSSTEPS'); v = a.run('snsJoinView()'); assert(/data-act="snsjoin" disabled/.test(v) && v.includes(tx(a, 'sns.join.needAgree')) && /data-v="0" aria-pressed="true"/.test(v));
  a.run('snsV.agree=true'); v = a.run('snsJoinView()'); assert(!/data-act="snsjoin" disabled/.test(v)); a.run('snsV.busy=true'); v = a.run('snsJoinView()'); assert(/data-act="snsjoin" disabled/.test(v) && v.includes(tx(a, 'sns.join.going')));
});
test('版259 はじめの画面:使い方への入口、IDを作っている間の言葉', () => {
  const a = load(); let v = a.view(); assert(v.includes('href="about.html"') && v.includes('id="wmiss"'));
  a.run("S.terms=TERMS;wstep=3;wid=true;cjoin=C={token:'t',known:{},queue:[]}"); v = a.run('vWelcome()'); assert(v.includes(tx(a, 'id.making')) && !v.includes('data-act="wstart"'));
  a.run('C.kept=1'); assert(!a.run('vWelcome()').includes(tx(a, 'id.making')));
});
test('版258 キャンディーの包丁:ふだんの絵では見えず、包丁の話をする時だけ出したままにする', () => {
  const a = load({ guide: 1 }), line = a.json("zPick('cd.any')").find(x => x.includes('包丁を持ち歩いてるの'));
  assert(line && line.replace(/\u200b/g, '') === 'もちろん、私いつも包丁を持ち歩いてるの。もちろん料理するためよ。うふふ。', line);
  const see = l => a.run(`zDuty='candy';coachNow=()=>({k:'any'});ZN['cd.any']=[${JSON.stringify(l)}];ZN['cd.still']=[];coachTap=0;coachLine()`);
  assert(see(line).includes('cast candy say-hocho')); const h = see('うふふ。'); assert(h.includes('cast candy"') && !h.includes('say-hocho'), h.slice(0, 200));
  assert(a.run("charaPic('candy')").includes('<g class="hocho" opacity="0">'), '顔の絵などでは、見えない');
});
const dayOf = (a, x, m = 0) => a.json(`dayParts(${JSON.stringify(x)},${m}).map(p=>p.m+':'+p.tx.replace(/[、。,.\\n ]+$/,'').replace(/\\n/g,'/'))`).join(' | ');
test('版267 1日分:文を、食事ごとに分ける(見出し・話し言葉・続けて書いた時・食べてない・品の名前の中の言葉)', () => {
  const a = load({ guide: 1 }), want = {
    '朝は食パン2枚と目玉焼き、コーヒー。昼はきつねうどん。夜はごはん、焼き鮭。おやつにりんご': '0:食パン2枚と目玉焼き、コーヒー | 1:きつねうどん | 2:ごはん、焼き鮭 | 3:りんご',
    '朝バナナ昼そば夜カレー': '0:バナナ | 1:そば | 2:カレー', '朝はパンで昼はラーメン': '0:パン | 1:ラーメン',
    '朝:パン\n昼:そば\n夜:カレー': '0:パン | 1:そば | 2:カレー', '朝 パン\n昼 そば': '0:パン | 1:そば',
    '朝ごはん、納豆、ごはん。お昼ごはんはパスタ。晩ごはんは刺身': '0:納豆、ごはん | 1:パスタ | 2:刺身', '今朝はパン、昨日の夜はカレー、今夜はそば': '0:パン | 2:カレー、そば',
    '朝は食べてない。昼はラーメン': '1:ラーメン', '食パン、コーヒー': '0:食パン、コーヒー', '夕張メロン、昼はそば': '0:夕張メロン | 1:そば', '夜食にラーメン': '3:ラーメン', '3時のおやつにどら焼き': '3:どら焼き',
    '朝食りんごヨーグルト': '0:朝食りんごヨーグルト', '昼はパン、朝食りんごヨーグルト': '1:パン、朝食りんごヨーグルト', 'おやつりんご、夜カレー': '3:りんご | 2:カレー', '夜はんぺん': '2:はんぺん', '昼にんじん': '1:にんじん', '朝はパン1.5枚': '0:パン1.5枚', 'ごはん1,000グラム,昼はそば': '0:ごはん1,000グラム | 1:そば', '': '', '、。\n': '',
    '【昼食】\nラーメン\nおやつカルパス\n【間食】\nりんご': '1:ラーメン/おやつカルパス | 3:りんご', '【朝食】\nパン\n夜はカレー': '0:パン | 2:カレー' };
  const got = Object.fromEntries(Object.keys(want).map(x => [x, dayOf(a, x)])); assert.deepStrictEqual(got, want);
  assert.strictEqual(dayOf(a, 'ごはん', 2), '2:ごはん', '言葉が無ければ、開いた食事');
  const e = load({ guide: 1 }, null, null, 'en'); if (e.run('LANG') === 'en') assert.strictEqual(dayOf(e, 'Breakfast: toast, coffee. Lunch was ramen. For dinner I had rice'), '0:toast, coffee | 1:ramen | 2:rice');
});
test('版267 1日分:でたらめな文でも、こわれない。欄の形にして、文に戻しても、1品も減らず、食事も変わらない', () => {
  const a = load({ guide: 1 }), W = ['朝', '昼は', '夜に', '夜', '晩ごはん', 'おやつ', '間食:', '【昼食】', '【', '】', '、', '。', '\n', ',', ' ', 'と', 'は', 'ん', 'パン', 'そば', 'カレー', '卵2個', '1,000g', '1.5枚', '食べてない', 'なし', '<b>', '🍣', '"', '夕張メロン', '朝食りんごヨーグルト', '.'];
  let s = 7; const rnd = n => (s = s * 48271 % 2147483647) % n, xs = Array.from({ length: 400 }, () => Array.from({ length: 1 + rnd(12) }, () => W[rnd(W.length)]).join(''));
  a.run('foodSheet(0)'); const bad = a.json(`${JSON.stringify(xs)}.filter(x=>{const g=dayRows(x),h=dayRows(dayText(g)),f=dayRows(dayText(h));return g.some(L=>L.some(y=>!y.trim()))||JSON.stringify(h)!==JSON.stringify(f)||h.flat().length<g.flat().length})`);
  assert.deepStrictEqual(bad.slice(0, 5), [], `${bad.length}本`);
});
const DAYS = '【朝食】\n食パン2枚\n目玉焼き\n【昼食】\nきつねうどん\n【夕食】\nごはん\n納豆\n【間食】\nりんご', dayOpen = (S0 = {}, store) => { const a = load({ guide: 1, ...S0 }, store); a.run('dayAll()'); return a; };
const foodsOf = a => a.json('getDay(cur).foods.map(e=>e.m+e.n)'), dayRead = (a, x) => { a.$('#bulk').value = x; a.click('bulkread'); a.run('fs.bulk.lines.forEach(l=>{if(l.f){l.unsure=false;l.ask=false;l.why=""}})'); };
test('版267 1日分:4つの食事の欄 → 確かめる → それぞれの食事に入り、まとめて戻せる', () => {
  const a = dayOpen(), body = () => a.$('#fbody').innerHTML, list = () => a.$('#blist').innerHTML;
  assert(['0-0', '1-0', '2-0', '3-0'].every(k => body().includes(`id="br${k}"`)) && !body().includes('data-act="back"') && body().includes(tx(a, 'bulk.day.title')), '開いた所');
  a.run("bulkAct('bulkread',{})"); assert.strictEqual(a.run('fs.bulk.lines'), null, '空では進まない');
  dayRead(a, DAYS); a.run('bulkList()'); assert.deepStrictEqual(a.json('fs.bulk.lines.map(l=>l.m)'), [0, 0, 1, 2, 2, 3]); assert.strictEqual(list().split('class="bdh"').length, 5, '食事の見出しが4つ');
  assert(list().includes(tx(a, 'bulk.day.add', { n: 6, count: 6 }))); const sum = a.run('Math.round(bulkReady().reduce((x,l)=>x+lineKcal(l),0))');
  a.click('bulkadd'); assert(!opened(a), '全部入ったら閉じる'); assert.deepStrictEqual(foodsOf(a).map(x => x[0]), ['0', '0', '1', '2', '2', '3']); assert(Math.abs(a.run('kcalOf(getDay(cur).foods)') - sum) <= 3, '合計が同じ');
  assert(!('karada.bulkday' in a.store), '控えは消える'); assert(a.run('!!undoIt') && a.view().includes('data-act="uncopyday"')); a.run('applyUndo(undoIt)'); assert.deepStrictEqual(foodsOf(a), [], '帯から、全部戻る');
});
test('版267 1日分:もう入れた物は残り、戻しても消えない。後で直した物は戻さない。見つからない品は残り、2回に分けても、まとめて戻る', () => {
  const a = dayOpen(); a.run("closeSheet();foodSheet(0);addCopies([{n:'卵',g:50,v:vec({kcal:71})}],0,'x');closeSheet();dayAll()"); dayRead(a, DAYS + '\nなぞのたべもの'); a.click('bulkadd');
  assert(opened(a) && a.run('fs.bulk.lines.length') === 1); assert.strictEqual(a.run('fs.bulk.text'), '【間食】\nなぞのたべもの'); assert.strictEqual(a.store['karada.bulkday'], '【間食】\nなぞのたべもの');
  a.run("bulkAct('bulknfr',{i:0})"); assert.strictEqual(a.run('fs.m'), 3, '1行を直す画面では、その行の食事'); a.click('back'); assert.strictEqual(a.run('fs.m'), 0);
  dayRead(a, '【間食】\nバナナ'); a.click('bulkadd'); assert.strictEqual(foodsOf(a).length, 8); a.run("getDay(cur).foods[1].g=999"); a.run('uncopyDay()'); assert.deepStrictEqual(foodsOf(a), ['0卵', '0食パン']);
});
test('版267 1日分:書きかけが残る。1食分で書いた物は、その食事へ持っていく。欄の切りかえ・直し・移す・外すで、1品も消えない', () => {
  const a = load({ guide: 1 }); a.run('foodSheet(2)'); a.click('bulk'); a.$('#bulk').value = 'カレー、サラダ'; a.click('bulkday'); assert.strictEqual(a.run('fs.bulk.text'), '【夕食】\nカレー\nサラダ'); assert(!('karada.bulk' in a.store) && a.$('#fbody').innerHTML.includes('data-act="back"'));
  const b = load({ guide: 1 }, { 'karada.bulkday': '【昼食】\nそば' }); b.run('dayAll()'); assert.strictEqual(b.run('fs.bulk.text'), '【昼食】\nそば'); b.run('closeSheet()'); assert(!('karada.bulkday' in b.store), '自分で閉じたら消える');
  b.run('dayAll()'); b.$('#bulk').value = '朝はパンとコーヒー。昼は食べてない。夜はカレー'; b.click('bulkform'); b.click('bulkform'); assert.deepStrictEqual(b.json('dayRows(fs.bulk.text)'), [['パンとコーヒー'], [], ['カレー'], []]);
  b.click('bulkread'); const n = b.run('fs.bulk.lines.length'); assert.strictEqual(n, 3); b.run("bulkAct('bulkmeal',{i:0,m:3})"); assert.deepStrictEqual(b.json('fs.bulk.lines.map(l=>l.m)'), [0, 2, 3]); assert.strictEqual(b.run('bulkSync()'), false, '移しても、読み直さない');
  b.run("$('#bulk').value=fs.bulk.text;bulkAct('bulkread',{})"); assert.deepStrictEqual(b.json('fs.bulk.lines.map(l=>l.m)'), [0, 2, 3], '読み直しても同じ'); b.run("bulkAct('bulkdel',{i:1})"); assert.strictEqual(b.json('dayRows(fs.bulk.text)').flat().length, 2);
  b.$('#bulk').value = b.run('fs.bulk.text') + '\n夜は納豆'; b.run("fs.bulk.text=$('#bulk').value;bulkAct('bulkadd',{})"); assert.strictEqual(foodsOf(b).length, 0, '書き足した分を見せるまで、入れない'); assert.strictEqual(b.run('fs.bulk.lines.length'), 3);
});
test('版267 1日分の入口:今日の画面は、食べたはずの食事が2つ以上まだの時だけ。「記録」の一覧にはいつもある。先の日・おやすみの日には出さない', () => {
  const a = load({ guide: 1 }), on = () => a.view().includes('data-act="dayall"'); a.run('cur=day(1);render()'); assert(on(), '前の日'); a.click('dayall'); assert(opened(a) && a.run('fs.bulk.day&&cur===day(1)')); a.run('closeSheet()');
  a.run("getDay(cur).foods;mutDay().foods.push({id:'x1',n:'卵',g:50,m:0,v:vec({kcal:71})});render()"); assert(on()); a.run("mutDay().foods.push({id:'x2',n:'卵',g:50,m:1,v:vec({kcal:71})});render()"); assert(!on(), '残り1つなら、その食事の＋');
  a.run('cur=shift(TODAY(),1);render()'); assert(!on()); a.run('cur=TODAY();render()'); a.click('fab'); assert(a.$('#fabm').innerHTML.includes('data-v="all"')); a.click('fabgo', { v: 'all' }); assert(a.run('fs.bulk.day'));
});
test('版267 1日分をAIにまかせる:食事ごとに1つずつ頼む。「食べなかった」は外す', () => {
  const a = load({ guide: 1 }); a.run("C={token:'t'.repeat(48),known:{},queue:[],ai:true};cstat='ok';toggleSkip(1);dayAll()"); a.$('#bulk').value = '朝はパン。昼はカレー、サラダ'; a.click('bulkask');
  assert.deepStrictEqual(a.json("getDay(cur).notes.map(n=>[n.ask??-1,n.text||'',n.skip??-1])"), [[0, 'パン', -1], [1, 'カレー、サラダ', -1]]); assert(!opened(a));
});
test('版265 フォロー中:公開した日記がまだ無い人の名前を言う(フォローできていないように見えない)。ほかの切りかえ・見えなくした人・続きがある時は言わない。参加できたら言う', async () => {
  const a = await snsOpen({}), row = () => (a.view(), snsView(a).match(/id="snsquiet">([^]*?)<\/p>/) || [])[1] || '';
  const put = (follows, mutes = []) => a.run(`snsApi.people=()=>Promise.resolve({follows:${JSON.stringify(follows)},mutes:${JSON.stringify(mutes)},blocks:[]})`), go = async () => { a.run("snsV.tab='follow';snsV.items=null;snsV.next=null"); a.view(); await tick(); await tick(); };
  a.run("snsApi.flow=()=>Promise.resolve({items:[],next:null,today:0})"); put([{ who: 'u1', name: 'ミュ<b>' }, { who: 'u2', name: 'デュ' }], []); await go();
  assert(textOf(row()).includes('さん') && row().includes('ミュ&lt;b&gt;さん') && row().includes('デュさん') && !/ほか/.test(row()), row());
  put([{ who: 'u1', name: 'あ' }, { who: 'u2', name: 'い' }], [{ who: 'u2', name: 'い' }]); await go(); assert(row().includes('あさん') && !row().includes('いさん'), '見えなくした人は言わない');
  put(['あ', 'い', 'う', 'え', 'お'].map((name, i) => ({ who: 'u' + i, name }))); await go(); assert(row().includes('ほか2人') && !row().includes('えさん'), row());
  put([]); await go(); assert.strictEqual(row(), '');
  put([{ who: 'u1', name: 'あ' }]); await go(); a.run("snsV.tab='all'"); assert.strictEqual(row(), '', '「みんな」では言わない');
  a.run("snsApi.flow=()=>Promise.resolve({items:[],next:{at:'x'},today:0})"); await go(); assert.strictEqual(row(), '', '続きがある時は、まだ分からない');
  a.run('snsV.hi=true'); a.view(); assert(snsView(a).includes(tx(a, 'sns.join.done'))); a.run('snsEnter(true)'); a.view(); assert(!snsView(a).includes(tx(a, 'sns.join.done')), '次に開いた時は、もう言わない');
});
test('版264 操作テストの直し:量が0の時は今の欄に言い、打つと消える。「おにぎり(鮭)」で出る。冷ややっこはしょうゆ入り。お雑煮は餅の数を選べる。帯は画面の幅まで広がらない', () => {
  const a = load({ guide: 1 }), q = w => { a.run(`foodSheet(1);fs.q=${JSON.stringify(w)};foodRows()`); return a.$('#flist').innerHTML; };
  for (const w of ['おにぎり(鮭)', 'おにぎり(鮭)', 'おにぎり [鮭]']) assert(q(w).includes('おにぎり 鮭'), w); assert(q('()') !== undefined, 'かっこだけでも、止まらない');
  for (const w of ['冷ややっこ', '冷奴', 'ひややっこ']) assert(q(w).includes('冷ややっこ'), w);
  const h = a.run("FOODS.findIndex(f=>f[0]==='冷ややっこ')"); assert(a.run(`FOODS[${h}][IX.salt+FV]*UNIT[FID[${h}]][1]/100`) > .5, 'しょうゆの塩分が入る');
  a.run("foodSheet(1);foodDetail(FOODS.findIndex(f=>f[0]==='お雑煮'))"); assert.strictEqual(a.run('fs.pad'), 'gn', 'はじめは「杯」の欄');
  a.run('refuseAmt()'); assert(a.run("!!$('#gn')._bad&&!$('#g')._bad&&$('#gn')._bad.textContent.includes('杯')"), '「杯」の欄に、杯で言う'); assert.strictEqual(a.run('fs.pad'), 'gn');
  a.run("padKey('1')"); assert.strictEqual(+a.run("$('#g').value"), 390, '1は1杯。1gにならない'); assert(a.run("!$('#gn')._bad&&!$('#g')._bad"), '量を入れたら、赤い文は消える');
  const z = a.json('BUILDS').find(b => b[0] === 'zoni'), at = n => z[4].findIndex(p => p[0] === n); q('お雑煮'); a.click('build', { id: 'zoni' }); for (const n of ['もち', 'もち', 'すまし汁']) a.click('bldadd', { i: String(at(n)) }); a.click('bldgo');
  const f = a.json('getDay(cur).foods'); assert.strictEqual(f.length, 1); assert(f[0].n.includes('もち2'), f[0].n);
  assert(/\.undo\{position:fixed;left:max\(16px,calc\(50% - 264px\)\)/.test(HTML), 'パソコンでも、本文の幅まで');
});
test('版263 おでん・鍋・みそ汁・もつ鍋の具:見出しで分かれ、前からの具も残る。ヨコオのゼリーも、ふつうの言い方で出る', () => {
  const a = load({ guide: 1 }), B = a.json('BUILDS'), names = id => B.find(b => b[0] === id)[4].map(p => p[0]), html = () => a.$('#fbody').innerHTML;
  const OLD = { oden: '大根 卵 こんにゃく しらたき ちくわ はんぺん 厚揚げ がんもどき さつま揚げ ごぼう巻き もち巾着 牛すじ つみれ ちくわぶ 結び昆布 ウインナー じゃがいも たこ 焼き豆腐 つゆを飲んだ',
    nabe: '白菜 ねぎ 豆腐 鶏肉 豚バラ 豚ロース 鶏つくね しいたけ えのき しめじ 春菊 水菜 ニラ もやし にんじん たら 鮭 かき えび つみれ しらたき 油揚げ くずきり もち しめのうどん 雑炊のご飯 卵 キムチ ぽん酢 つゆを飲んだ',
    miso: 'だし 味噌 豆腐 わかめ 油揚げ ねぎ 大根 玉ねぎ じゃがいも なめこ しめじ えのき あさり しじみ 豚肉 にんじん ごぼう こんにゃく 里いも さつまいも キャベツ 白菜 ほうれん草 もやし なす お麩 卵',
    motsu: '牛もつ 豚もつ キャベツ ニラ もやし 豆腐 ごぼう にんにく えのき しめじ こんにゃく 油揚げ しめの麺 雑炊のご飯 卵 つゆを飲んだ' };
  for (const [id, old] of Object.entries(OLD)) {
    const n = names(id); assert.deepStrictEqual(old.split(' ').filter(x => !n.includes(x)), [], id + ': 前からの具'); assert(n.length > old.split(' ').length * 2, id + ': 増えた');
    a.run(`foodSheet(1);fs.q=${JSON.stringify(B.find(b => b[0] === id)[1])};foodRows()`); a.click('build', { id }); assert((html().match(/class="bldh/g) || []).length >= 5, id + ': 見出し'); assert(html().includes('bldjump'));
  }
  const q = w => { a.run(`foodSheet(1);fs.q=${JSON.stringify(w)};foodRows()`); return a.$('#flist').innerHTML; };
  for (const [w, n] of [['こんにゃくパークのりんごゼリー', '青森県産りんごこんにゃくミニゼリー'], ['こんにゃくシャーベット', 'スティックシャーベット'], ['飲むこんにゃくゼリー', '飲む']]) assert(q(w).includes(n), w);
  const id = a.run("FOODS.findIndex(f=>f[0].startsWith('飲む')&&f[0].includes('ゼリーりんご(ヨコオ'))"); assert(id >= 0); assert(Math.abs(a.run(`rowV(FOODS[${id}])[IX.kcal]`) * 1.5 - 29) < .2, '1個150gで29kcal');
});
test('版263 シュガの動き:体は動かさず、ムチ・目・かかとだけ。メーター:目安の帯に色を付けず、こえた分だけ赤。ブーの後も読める', () => {
  const a = load({ guide: 1 }), css = HTML;
  assert(!css.includes('zshuga'), '体をぶよぶよさせない'); for (const k of ['zmuchi', 'zbishi', 'zzan1', 'zzan2', 'zuzu', 'zhika', 'zpika', 'zkaka', 'zdosu']) assert(css.includes('@keyframes ' + k + '{') && css.includes('animation:' + k) || css.includes('animation-name:' + k), k);
  const P = a.run("charaPic('shuga','cast')"); for (const c of ['muchi', 'bishi', 'zan1', 'zan2', 'uzu', 'hikari', 'kakato', 'dosu']) assert(P.includes(`class="${c}"`), c);
  for (const c of ['bishi', 'zan1', 'zan2', 'uzu', 'hikari', 'dosu']) assert(new RegExp(`class="${c}"[^>]* opacity="0"`).test(P), c + ': 止まった絵では見えない');
  const row = (v, st) => a.run(`nutRow(IX.salt,{l:null,u:7.5,v:${v},st:'${st}',txt:''})`);
  assert(/class="nut over cut/.test(a.run(`nutRow(IX.f,{l:50,u:83,v:108,st:'over',txt:''})`)) && /class="nut over cut/.test(row(9, 'over')) && /class="ovr"/.test(row(9, 'over')), 'こえた分だけ赤'); assert(!/ovr|cut/.test(row(5, 'ok')) && !/ovr|cut/.test(row(5, 'over')), '今日だけの上限で「多め」の時は、棒ぜんぶ');
  assert(!/青緑の帯|黄色は多め/.test(JSON.stringify(a.json('WORDS'))), '言葉も、今の色に合わせる');
});
test('版262 天ぷらの具:山菜・野菜・魚介などを1個ずつさがせる。「天ぷら」で選ぶ画面は見出しで分かれ、前からの具も残る', () => {
  const a = load({ guide: 1 }), rows = q => { a.run(`foodSheet(1);fs.q=${JSON.stringify(q)};foodRows()`); return a.$('#flist').innerHTML; };
  for (const [q, n] of Object.entries({ 'たらの芽の天ぷら': 'たらの芽の天ぷら', 'タラの芽の天ぷら': 'たらの芽の天ぷら', 'たらの芽': 'たらの芽の天ぷら', 'ふきのとう': 'ふきのとうの天ぷら', '山菜の天ぷら': '山菜の天ぷら盛り合わせ', '卵天': '半熟卵の天ぷら', 'げそ天': 'いかげその天ぷら', 'さつまいも天': 'さつまいもの天ぷら(皮つき)', 'きすの天ぷら': 'きす天ぷら' })) assert(rows(q).includes(n), q);
  const t = a.json('BUILDS').find(b => b[0] === 'tempura'), G = a.json('bldGroups(BUILDS.find(b=>b[0]==="tempura"))'), at = n => t[4].findIndex(p => p[0] === n);
  assert.deepStrictEqual(G.map(g => g[0]), ['魚介', '野菜', '山菜', 'きのこ', 'かき揚げ', '肉・練り物', 'ほか', 'つゆ・ご飯']);
  for (const n of ['えび', 'いか', 'きす', 'ささみ', 'なす', 'さつまいも', 'しいたけ', 'しめじ', 'かき揚げ', '天つゆ', '大根おろし', 'ご飯', 'たらの芽', 'こごみ', 'かぼちゃ']) assert(at(n) >= 0, n);
  rows('天ぷら'); a.click('build', { id: 'tempura' }); for (const n of ['たらの芽', 'たらの芽', 'えび']) a.click('bldadd', { i: String(at(n)) });
  a.click('bldgo'); const f = a.json('getDay(cur).foods'); assert.strictEqual(f.length, 1); assert.strictEqual(f[0].n, '天ぷら(えび・たらの芽2)'); assert.strictEqual(f[0].g, 13 * 2 + 30);
  const bad = a.json("FOODS.filter(f=>/の天ぷら$/.test(f[0])).filter(f=>f[2]<100||f[2]>520).map(f=>f[0]+f[2])"); assert.deepStrictEqual(bad, ['焼きのりの天ぷら' + a.run("FOODS.find(f=>f[0]==='焼きのりの天ぷら')[2]")]);
});
test('版261 こんにゃくの田楽・味付き玉こんにゃく:ふつうの言い方で、料理も商品も出る。袋の数字と同じ', () => {
  const a = load({ guide: 1 }), rows = q => { a.run(`foodSheet(1);fs.q=${JSON.stringify(q)};foodRows()`); return a.$('#flist').innerHTML; };
  for (const q of ['こんにゃくの田楽', 'こんにゃく田楽']) assert(rows(q).includes('こんにゃくの田楽'), q);
  for (const q of ['田楽', 'こんにゃく味噌おでん']) assert(rows(q).includes('こんにゃくの田楽'), q);
  for (const q of ['こんにゃくの田楽', '田楽', '田楽みそおでん', '月のうさぎ']) assert(rows(q).includes('月のうさぎ 田楽みそおでん'), q);
  for (const q of ['味付き玉こんにゃく', '玉こんにゃく']) assert(rows(q).includes('味付き玉こんにゃく(ヤマコン食品)'), q);
  const v = a.json("(()=>{const f=FOODS.find(f=>f[0]==='月のうさぎ 田楽みそおでん(ヨコオデイリーフーズ)');return [f[2],f[3],f[4],f[5]].map(x=>Math.round(x*18)/10)})()"); assert.deepStrictEqual(v, [94, 2.2, 1.5, 20.3]);
});
test('版257 火鍋の具:マーラータンと同じ行を使い、見出しは肉が先・麺は後。前からの具も残り、たれとスープも選べる', () => {
  const a = load({ guide: 1 }), B = a.json('BUILDS'), hi = B.find(b => b[0] === 'hinabe'), mala = B.find(b => b[0] === 'mala'), at = n => hi[4].findIndex(p => p[0] === n), html = () => a.$('#fbody').innerHTML;
  a.run("foodSheet(1);fs.q='火鍋';foodRows()"); a.click('build', { id: 'hinabe' });
  const G = a.json('bldGroups(fs.bld.b)'); assert.deepStrictEqual(G.map(g => g[0]), ['肉', '魚介', '団子・練り物', '豆腐・卵', '野菜', 'きのこ', '麺・春雨', '点心・ほか', 'たれ・薬味', 'スープ']);
  assert.deepStrictEqual(a.json('bldGroups(BUILDS.find(b=>b[0]==="mala"))').map(g => g[0])[0], '麺・春雨', 'マーラータンの順は変わらない');
  assert.deepStrictEqual(G.flatMap(g => g[1]), hi[4].map((p, i) => i).filter(i => hi[4][i][3] !== 1), 'どの具も、1回だけ出る');
  for (const n of ['牛肉', 'ラム肉', 'ごまだれ', 'しめの中華めん', 'うずら卵', 'エビ団子', '卵黄入りエビ団子', 'エビのすり身', '干し豆腐', '揚げ湯葉ロール', '豚の脳', '旨辛だれ', 'スープを飲んだ']) assert(at(n) >= 0, n);
  for (const n of ['エビ団子', '豆腐', 'えのき', '干し豆腐', '刀削麺']) assert.deepStrictEqual(hi[4][at(n)], mala[4].find(p => p[0] === n), n + ' は、2つの料理で同じ');
  for (const n of ['牛肉', '牛肉', 'エビのすり身', 'ごまだれ']) a.click('bldadd', { i: String(at(n)) });
  a.click('bldgo'); const f = a.json('getDay(cur).foods'); assert.strictEqual(f.length, 1); assert.strictEqual(f[0].n, '火鍋(牛肉2・エビのすり身・ごまだれ)'); assert.strictEqual(f[0].g, 30 * 2 + 15 + 36 + 44);
});
test('版237 単位:1食が1皿の物も、量の画面は「1切れ」で数える。1食の量(＋1回・量を書かない文)は変えない。世界の料理', () => {
  const a = load({ guide: 1 }), pick = n => a.run(`foodSheet(2);foodDetail(FOODS.findIndex(f=>f[0]==='${n}'))`), gu = () => a.$('#fbody').innerHTML.match(/id="gu">([^<]*)/)[1], first = () => a.$('#fbody').innerHTML.match(/class="uline">(.*?)<\/p>/)[1].replace(/<[^>]*>/g, '');
  for (const [n, u, l] of [['鴨のロースト', '切れ', '1切れ = 14g'], ['カルビ焼き(1人前)', '切れ', '1切れ = 22g'], ['小籠包(4個)', '個', '1個 = 35.8g'], ['食パン', '枚', '6枚切り1枚 = 60g'], ['ビール', '缶', '350ml缶 = 350g']]) { pick(n); assert.strictEqual(gu(), u, n); assert(first().startsWith(l), first()); }
  const got = w => a.json(`parseBulk('${w}',0).map(l=>[l.f&&l.f[0],l.g])`)[0];
  assert.deepStrictEqual(got('鴨のロースト'), ['鴨のロースト', 129]); assert.deepStrictEqual(got('鴨のロースト4切れ'), ['鴨のロースト', 56]); assert.deepStrictEqual(got('カルビ3切れ'), ['カルビ焼き(1人前)', 66]); assert.deepStrictEqual(got('焼肉'), ['焼肉(1人前)', 200]);
  assert.deepStrictEqual(got('パンのプレッツェル'), ['プレーンプレッツェル(パン)', 65]); assert.deepStrictEqual(got('グリッシーニ3本'), ['グリッシーニ', 18]);
  // 記録の書き方:3切れだけなら「3切れ」、1皿・半皿なら、今までどおり
  const say = g => a.run(`amtFull({fid:rowKey(FOODS.find(f=>f[0]==='鴨のロースト')),n:'鴨のロースト',g:${g},v:[]})`);
  assert(say(42).startsWith('3切れ') && say(129).startsWith('1皿') && say(64.5).startsWith('0.5皿'));
});
test('版233 量の入った文:丼の半分・卵◯個の卵焼き・おでん◯つ・一口・ごはん抜き・つまみながら', () => {
  const a = load({}), g = w => a.json(`parseBulk(${JSON.stringify(w)},0).map(l=>l.f?l.f[0]+' '+l.g:'?')`);
  for (const [w, n] of Object.entries({ '牛丼半分': ['牛丼(並) 192'], '天丼半分': ['天丼 207'], 'ご飯丼1杯': ['ごはん(白米) 150'], '卵2個の卵焼き': ['厚焼き卵 110'], 'おでん3つ': ['おでん(大根・卵・こんにゃく・ちくわ) 195'], 'おでん': ['おでん(大根・卵・こんにゃく・ちくわ) 260'], 'カレー一口': ['カレーライス 20'], '一口カツ': ['ヒレカツ 40'],
    '枝豆つまみながらビール2杯': ['枝豆 45', 'ビール 800'], '生姜焼き定食ごはん抜き': ['豚の生姜焼き 189', '味噌汁(豆腐とわかめ) 216'], 'ピーナッツひとつかみ': ['ピーナッツ 20'], '牡蠣フライ5個': ['かきフライ 150'], 'ミニ天丼': ['天丼 207'] })) assert.deepStrictEqual(g(w), n, w);
  // 版235:会社の品の名前が「餃子 6個」でも、会社を言わなければ、ふつうの餃子を6個。瓶の大きさ・濃さ・残り・大小の言い方
  for (const [w, n] of Object.entries({ '餃子6個': ['ぎょうざ 120'], '餃子3個': ['ぎょうざ 60'], 'から揚げ5個': ['とりから揚げ 150'], '日高屋の餃子6個': ['餃子 6個(日高屋) 100'], 'やよい軒のから揚げ5個': ['から揚げ 5個(やよい軒) 100'], 'バーミヤンの小籠包3個': ['小籠包 3個(バーミヤン) 100'],
    'ビール中瓶2本': ['ビール 1000'], 'ビール大瓶1本と枝豆': ['ビール 633', '枝豆 45'], 'ハイボール濃いめ2杯': ['ハイボール 700'], '未来のレモンサワー濃いめ': ['未来のレモンサワー 濃いめ(アサヒビール) 350'], '冷やご飯で雑炊': ['雑炊(おじや) 387'], 'お弁当の残り': ['幕の内弁当 441'], 'ピザ半分': ['ピザ(1切れ) 316'],
    'オムライス大': ['オムライス 675'], 'ラーメン半チャーハンセット': ['しょうゆラーメン 357', 'チャーハン 125'], '社食のA定食': ['幕の内弁当 441'], '給食': ['学校給食(ごはんの日) 669'], 'チャーシュー麺': ['チャーシューメン ' + g('チャーシューメン')[0].split(' ').pop()] })) assert.deepStrictEqual(g(w), n, w);
});
test('版232 同じ名前の仲間は、カッコの無い名前が代表。お正月の言い方で、ちがう品を出さない', () => {
  const a = load({}), g = w => a.json(`parseBulk(${JSON.stringify(w)},0).map(l=>l.f?l.f[0]:'?')`);
  for (const [w, n] of Object.entries({ '煮しめ': '煮しめ', '田作り': '田作り', '栗きんとん': '栗きんとん', 'おしるこ': 'おしるこ(つぶあん)', '鯛の塩焼き': '鯛(焼き)', '紅白かまぼこ': 'かまぼこ', 'のし餅': 'もち', 'スーパーの寿司': 'にぎり寿司(1人前)', '赤飯おにぎり': 'おにぎり 赤飯', 'たこ': 'たこ(ゆで)', 'みず': '水' })) assert.deepStrictEqual(g(w), [n], w);
});
test('版223 名前の頭の漢数字(八つ頭・八つ橋・三つ葉)は、個数と読まない', () => {
  const a = load({}), g = w => a.json(`parseBulk(${JSON.stringify(w)},0).map(l=>[l.f&&l.f[0],l.g])`);
  assert.deepStrictEqual(g('八つ頭'), [['八つ頭(ゆで)', 60]]);
  assert.deepStrictEqual(g('八つ頭 2個'), [['八つ頭(ゆで)', 120]]);
  // 「えび餃子(3個)」をそのまま貼っても、残った「)」を見つからない品にしない
  assert.deepStrictEqual(g('えび餃子(3個)').map(x => x[0]), ['えび餃子(3個)']); assert.strictEqual(g('ぬぺぽげ').length, 1);
  assert.strictEqual(g('三つ葉')[0][0], 'みつば'); assert(/八つ橋/.test(g('八つ橋')[0][0]));
});
test('版246 データの総点検: 公式の表で1品の物は1行(廃止した側の名前の記録は、残した品につながる)。名前と言いかえのかっこは、そろっている', () => {
  const a = load({});
  for (const [old, keep] of [['カスタードクリーム(ミスド)', 'jp-1112'], ['チョコレート(ミスド)', 'jp-3131'], ['ミスド ブレンドコーヒー マグカップ(ミスド)', 'jp-11833'], ['ミスド アイスコーヒー(ミスド)', 'jp-11834'], ['ミスド カフェオレ マグカップ(ミスド)', 'jp-11837'], ['ミスド アイスカフェオレ(ミスド)', 'jp-11838'], ['チーズinハンバーグ ミニ(テーブルマーク)', 'jp-4277'], ['キリ クリーミーポーション(ポーションタイプ(伊藤ハム)', 'jp-17395']]) {
    assert.strictEqual(a.run(`FOODS.some(f=>f[0]===${JSON.stringify(old)})`), false, old);
    assert.strictEqual(a.run(`fidOf({n:${JSON.stringify(old)}})`), keep, old);
  }
  const odd = s => [['(', ')'], ['「', '」'], ['【', '】']].some(([o, c]) => s.split(o).length !== s.split(c).length);
  assert.deepStrictEqual(a.json('FOODS.map(f=>f[0]).concat(Object.keys(ALIAS))').filter(odd), []);
});
test('版246 流れの図の右上の当番: 4人で、押して ZTURN 回で次の人に替わると書いてある(前の「押しても変わらない」は残さない)', () => {
  const md = fs.readFileSync(path.join(__dirname, '..', '流れの図.md'), 'utf8'), sec = md.slice(md.indexOf('### 7-6.'), md.indexOf('### 旗が効く所'));
  assert(!sec.includes('押しても、当番は変わりません') && sec.includes('mi・shuga・candy・mash') && sec.includes('ZTURN') && sec.includes('coachTap'), sec);
});
test('版185 自分の食品を直したら、前の記録もいっしょに直すか聞く。1回の「元に戻す」で全部戻る', () => {
  const a = load({ guide: 1 }); a.run("S.myFoods=[['ぼくのパン',...vec({kcal:200}),50]];giveIds(S);food(0,vec({kcal:200}),{n:'ぼくのパン',g:50,m:0,id:'r1'});food(1,vec({kcal:200}),{n:'ぼくのパン',g:100,m:0,id:'r2'});food(0,vec({kcal:9}),{n:'ほか',m:0,id:'r3'});save()"); realDlg(a);
  const all = () => a.json("['r1','r2','r3'].map(id=>{const e=Object.values(S.days).flatMap(d=>d.foods).find(x=>x.id===id);return [e.n,e.g,e.v[IX.kcal]]})"), before = all();
  const edit = (name, per) => { a.run("foodSheet(0);newFoodForm(0)"); a.$('#nf-n').value = name; a.$('#nf-per').value = per; a.run("$('#nf-'+IX.kcal).value='150'"); a.click('savefood'); };
  edit('ぼくの食パン', '60'); assert(a.$('#dlg').innerHTML.includes('前の2件も直す') && a.$('#dlg').innerHTML.includes('このまま'), a.$('#dlg').innerHTML);
  assert.deepStrictEqual(all(), before, '答える前は変えない'); a.run('dlgClose(true)');
  assert.deepStrictEqual(all(), [['ぼくの食パン', 60, 250], ['ぼくの食パン', 120, 250], ['ほか', 100, 9]], '何食分かは同じ');
  a.run('S.days=JSON.parse(JSON.stringify(S.days))'); // その間に、同期で記録が入れかわった
  a.click('undo'); assert.deepStrictEqual(all(), before);
  a.$('#dlg').innerHTML = ''; edit('ぼくの食パン', '50'); a.run('dlgClose(false)'); assert.deepStrictEqual(all(), before, '「このまま」');
  a.run("S.days={};save()"); a.$('#dlg').innerHTML = ''; edit('ぼくの食パン', '40'); assert(!a.$('#dlg').innerHTML.includes('いっしょに直す'), '使っていなければ聞かない');
});
/* ===== 端末の「戻る」で、窓だけ閉じる(流れの図.md の 8-3)===== */
const backApp = (o, old) => { const a = withHistory(load({ guide: 1, ...o }), old); realDlg(a); return a; }, wins = a => a.json('[document.body.classList.contains("open"),fabOn,!!dlg]').filter(Boolean).length;
const fit = (a, n, why) => { assert.strictEqual(wins(a), n, why + ':窓の数'); assert.strictEqual(a.hist.i, n, why + ':履歴の段'); assert.strictEqual(a.run('navAt'), n, why); assert(!a.hist.left, why + ':外へ出ない'); };
test('版246 戻る:窓1枚は1回で閉じ、重なれば上から1枚ずつ。窓が無ければ外へ出る', () => {
  const a = backApp(); fit(a, 0, 'はじめ');
  a.click('fab'); a.settle(); fit(a, 1, '＋'); a.back(); fit(a, 0, '＋を戻る');
  a.run('exSheet()'); a.settle(); fit(a, 1, '下の窓'); a.run("ask('a',()=>{globalThis.__yes=1},{nay:()=>{globalThis.__nay=1}})"); a.settle(); fit(a, 2, '重ねる');
  a.back(); fit(a, 1, '確かめの窓だけ閉じる'); assert.deepStrictEqual(a.json('[globalThis.__yes||0,globalThis.__nay||0]'), [0, 1], '「やめる」と同じ');
  a.back(); fit(a, 0, '下の窓も閉じる');
  a.back(); assert(a.hist.left, '窓が無い時は、今までどおり外へ');
  const b = backApp(); b.run("tell('1');tell('2')"); b.settle(); fit(b, 1, '順番を待つお知らせは、1枚と数える'); b.back(); fit(b, 1, '次のお知らせ'); b.back(); fit(b, 0, '終わり');
});
test('版246 戻る:× や幕で閉じた後に、空の履歴を残さない。閉じてすぐ別の窓を開いても増えない', () => {
  const a = backApp();
  for (let i = 0; i < 5; i++) { a.run('exSheet()'); a.settle(); a.click('close'); a.settle(); fit(a, 0, '×'); }
  a.click('fab'); a.settle(); a.click('fabgo', { v: 'ex' }); a.settle(); fit(a, 1, '＋から運動の窓'); const n = a.hist.pushes;
  a.run('closeSheet();foodSheet(0)'); a.settle(); fit(a, 1, '開き直し'); assert.strictEqual(a.hist.pushes, n, '履歴は動かさない');
  a.click('close'); a.settle(); a.forward(); fit(a, 0, 'ブラウザの「進む」で、空の段に残らない');
  assert(a.hist.L.length <= 2); a.back(); assert(a.hist.left, '1回で外へ');
});
test('版246 戻る:書きかけは × と同じに聞く。「残す」なら窓が残り、次の「戻る」も効く', () => {
  const a = backApp(); a.run('foodSheet(0);bulkOpen("")'.replace('bulkOpen("")', "fs.bulk={text:'卵2個'}")); a.settle(); fit(a, 1, '書きかけ');
  a.back(); fit(a, 2, '聞く窓が重なる'); const html = a.$('#dlg').innerHTML;
  a.back(); fit(a, 1, '「残す」と同じ'); assert.strictEqual(a.run('fs.bulk.text'), '卵2個');
  a.click('close'); a.settle(); assert.strictEqual(a.$('#dlg').innerHTML, html, '× と同じ文'); a.click('dlgno'); a.settle(); fit(a, 1, '残す');
  a.back(); a.click('dlgok'); a.settle(); fit(a, 0, '消して閉じる'); a.back(); assert(a.hist.left);
});
test('版246 戻る:読み直し・#付きのリンクでも、段が合う', () => {
  const a = backApp(); a.run("exSheet();tell('x')"); a.settle(); fit(a, 2, '2枚');
  const b = backApp({}, a.hist); fit(b, 0, '窓を開いたまま読み直した'); b.back(); assert(b.hist.left, '空の段が残らない');
  const c = backApp(); c.openHash('#id=' + 'ab'.repeat(24)); assert.strictEqual(c.run('location.hash'), '', 'IDは住所から消す'); fit(c, 1, 'リンクで窓が開く'); c.back(); fit(c, 0, '閉じる');
  c.run('exSheet()'); c.settle(); c.openHash('#id=' + 'cd'.repeat(24)); fit(c, 1, '窓を開いたまま、リンク'); c.back(); fit(c, 0, '閉じる'); c.openHash('#nazo'); fit(c, 0, '知らない#');
  c.back(); assert(c.hist.left);
  const d = withHistory(load({ guide: 1 }, null, null, null, '#id=' + 'ab'.repeat(24))); fit(d, 1, '開いた時からリンク'); d.back(); fit(d, 0, '閉じる');
});
test('版246 戻る:履歴が使えない・途中で断る・返事が無い時も動く。画面の位置は、ブラウザに動かさせない', () => {
  const a = load({ guide: 1 }); a.run('navInit()'); assert.strictEqual(a.run('navOn'), false); a.run('exSheet();closeSheet()');
  const b = backApp(); b.hist.deny = true; b.run('exSheet()'); b.settle(); assert.strictEqual(wins(b), 1); assert.strictEqual(b.hist.i, 0); b.hist.deny = false; b.run("tell('x')"); b.settle(); fit(b, 2, '次に動いた時に合う');
  b.run('history.scrollRestoration="auto";dlgClose(true)'); b.settle(); assert.strictEqual(b.run('history.scrollRestoration'), 'manual'); b.click('close'); b.settle(); fit(b, 0, '閉じた');
  const c = backApp(); c.run('exSheet()'); c.settle(); c.click('close'); c.settle(() => true); assert.strictEqual(c.run('navTo'), 0); c.lose(); c.slow(3000); assert.strictEqual(c.run('navTo'), null, 'あきらめる'); assert.strictEqual(c.hist.i, 1, '2回は戻らない'); c.run('exSheet()'); c.settle(); fit(c, 1, '残った段を使う'); c.back(); fit(c, 0, '閉じる');
  const d = load({ guide: 1 }); d.put({ history: { get state() { throw new Error('x'); }, pushState() {}, go() {} } }); d.run('navInit();exSheet();closeSheet()'); assert.strictEqual(d.run('navOn'), false);
});
test('版246 戻る:でたらめに開け閉めと「戻る」「進む」を500手。窓の数と履歴の段が、いつも合う', () => {
  for (const seed of [1, 2, 3]) {
    let x = seed * 7919, a = backApp(), log = []; const rnd = n => (x = (x * 48271) % 2147483647) % n;
    for (let i = 0; i < 500; i++) {
      const k = rnd(12); log.push(k);
      if (k === 0 && !a.run('dlg')) a.click('fab');
      else if (k === 1) a.run('fabOn&&fabSet(false);exSheet()'); else if (k === 2) a.run("fabOn&&fabSet(false);foodSheet(0);fs.bulk={text:'卵'}"); else if (k === 3) a.run('fabOn&&fabSet(false);weightSheet(TODAY())');
      else if (k === 4) a.run("ask('a',()=>closeSheet())"); else if (k === 5) a.run("tell('b')"); else if (k === 6) a.click('dlgok'); else if (k === 7) a.click('dlgno');
      else if (k === 8 && !a.run('dlg')) a.click('close'); else if (k === 9) { a.settle(); a.forward(); } else if (k === 10 && rnd(6) === 0) { a.settle(); a = backApp({}, a.hist); }
      else if (k > 9) { a.settle(); const n = wins(a); if (n) { const before = a.json('[dlgQ.length,!!dlg]'); a.back(); if (!before[1]) assert(wins(a) !== n || a.run('!!dlg'), '閉じるか、聞く'); } }
      if (rnd(3)) { a.settle(); fit(a, wins(a), `種${seed} ${i}手目 ${log.slice(-8)}`); }
    }
  }
});
test('版246 戻る:読み直しを始めたら、履歴を動かさない(「はい」で切りかえた時に、取り消されない)', () => {
  const late = a => { const h = a.run('history'), go = h.go, push = h.pushState; a.moved = 0; h.go = d => { if (a.reloads) a.moved++; go(d); }; h.pushState = x => { if (a.reloads) a.moved++; push(x); }; return a; };
  const a = late(withHistory(load({ guide: 1, weights: {} }, { 'karada.slots': '1', 'karada.v1~3': '{"weights":{"2026-12-30":60}}' }))); realDlg(a);
  a.click('slot', { v: '3' }); a.settle(); fit(a, 1, '聞く窓'); a.click('dlgok'); a.settle(); assert.strictEqual(a.reloads, 1); assert.strictEqual(a.store['karada.slot'], '3'); assert.strictEqual(a.moved, 0, '読み直しの後に、履歴を動かした');
  a.run('exSheet()'); a.settle(); assert.strictEqual(a.moved, 0);
  const b = withHistory(load({ guide: 1 }), a.hist); fit(b, 0, '読み直した先で、余った段を戻す'); b.back(); assert(b.hist.left, '1回で外へ');
  for (const go of ['deviceClear()', "document.body.classList.remove('open');slotMoved()", 'pageAgain()']) { const c = late(backApp()); c.run('exSheet()'); c.settle(); c.run('closeSheet();' + go); c.settle(); assert.strictEqual(c.reloads, 1, go); assert.strictEqual(c.moved, 0, go); }
  const d = late(backApp()); d.run('exSheet()'); d.settle(); d.click('close'); d.settle(() => { d.run('pageAgain()'); return true; }); d.settle(); assert.strictEqual(d.reloads, 2, '先に頼んだ分が着いたら、もう1度読み直す'); assert.strictEqual(d.moved, 0);
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('location.reload()').length, 2, '読み直しは pageAgain の1か所から');
});
/* ===== 入れた時の楽しさ(版246。ONLY='版246' node tests/run.js) ===== */
const rollApp = () => { const a = load({ guide: 1 }); a.run("var RAF=[],TMO=[],NOW=1e12;Date.now=()=>NOW;requestAnimationFrame=f=>{RAF.push(f);return 1};setTimeout=(f,ms)=>{TMO.push([f,ms]);return 1};getComputedStyle=()=>({getPropertyValue:()=>'400ms'});foodSheet(1)"); return a; };
const addOne = (a, kcal) => a.run(`addCopies([{n:'品${kcal}',g:100,v:vec({kcal:${kcal}})}],1)`);
test('版246 入れた時:食事の合計が数え上がって弾み、続けて入れても最後は正しい数で止まる', () => {
  const a = rollApp(), shown = () => a.$('#fbar .roll').textContent, step = ms => a.run(`NOW+=${ms};RAF.splice(0).forEach(f=>f())`);
  addOne(a, 100); step(1000); a.run('RAF.length=0;TMO.length=0');
  addOne(a, 200);
  assert(a.$('#fbar').innerHTML.includes('<span class="roll">300</span>'), '帯には、はじめから正しい数がある');
  assert.strictEqual(shown(), 100, '前の数から数える');
  assert(a.json('jlNow.map(j=>j.q)').includes('#fbar p b') && a.json('jlNow.map(j=>j.q)').includes('#fgo'), '合計と品数のボタンがいっしょに弾む');
  step(200); assert.strictEqual(shown(), 200);
  addOne(a, 50); assert.strictEqual(shown(), 200, '続けて入れたら、今見えている数から');
  step(100); addOne(a, 25); step(1000); assert.strictEqual(shown(), 375);
  addOne(a, 10); a.run('TMO.splice(0).forEach(([f])=>f())'); assert.strictEqual(shown(), 385, 'rAF が止まっても、最後の数が入る');
  addOne(a, 15); a.click('unadd', { i: String(a.run('fs.added.length-1')) }); a.$('#fbar .roll').textContent = 'x'; step(1000);
  assert.strictEqual(a.$('#fbar .roll').textContent, 'x', '戻したら、途中の数え上げは書かない(帯の正しい数のまま)'); assert(a.$('#fbar').innerHTML.includes('<span class="roll">385</span>'));
});
test('版246 入れた時:動きを減らす設定では、数えないし弾まない', () => {
  const a = rollApp(); a.run('matchMedia=()=>({matches:true})');
  addOne(a, 100); addOne(a, 200);
  assert.deepStrictEqual(a.json('[RAF.length,roll,jlNow.length]'), [0, null, 0]); assert(a.$('#fbar').innerHTML.includes('<span class="roll">300</span>'));
});
test('版246 入れた後:よく一緒に食べる物を1押しで足せる。お酒は出さず、2回押しても増えない', () => {
  const a = load({ guide: 1 });
  a.run("for(const k of [1,2]){food(k,vec({kcal:150}),{n:'ごはん',m:0});food(k,vec({kcal:40}),{n:'みそ汁',m:0,g:180});food(k,vec({kcal:90}),{n:'納豆',m:0,g:50});food(k,vec({kcal:40,alc:5}),{n:'ビール',m:0,g:350})}food(3,vec({kcal:70}),{n:'一回だけ',m:0});food(3,vec({kcal:150}),{n:'ごはん',m:0});foodSheet(0)");
  const box = () => a.$('#fadd').innerHTML, names = () => a.json('getDay(TODAY()).foods.map(f=>f.n)');
  a.run("addCopies([{n:'ごはん',g:100,v:vec({kcal:150})}],0)");
  assert(box().includes('よく一緒に食べる物') && box().includes('みそ汁') && box().includes('納豆'), box());
  assert(!box().includes('ビール') && !box().includes('一回だけ'), 'お酒と、1回だけの物は出さない');
  const j = a.json("fs.added[0].mates.map(e=>e.n)").indexOf('みそ汁');
  a.click('mate', { j: String(j) }); a.click('mate', { j: String(j) });
  assert.deepStrictEqual(names(), ['ごはん', 'みそ汁']); assert.strictEqual(a.run('getDay(TODAY()).foods[1].g'), 180, '量は前と同じ');
  assert.strictEqual((box().match(/data-act="mate"/g) || []).length, 2, '場所は動かない'); assert(box().includes('disabled aria-label="みそ汁は入っています"'));
  a.click('unadd', { i: '1' }); assert.deepStrictEqual(names(), ['ごはん'], '今ある「元に戻す」で戻せる');
});
test('版246 一緒に食べる物は、押した指の下には出さない(同じ「＋」を2回押しても、別の食品が入らない)', () => {
  const a = load({ guide: 1 });
  a.run("for(const k of [1,2]){food(k,vec({kcal:150}),{n:'ごはん',m:0});food(k,vec({kcal:90}),{n:'納豆',m:0})}foodSheet(0);var GONE=0;var BOX=$('#fadd');BOX.querySelector=q=>!BOX.innerHTML.includes('class=\"mates\"')?null:q==='.mates'?{remove:()=>{GONE++;BOX.innerHTML=BOX.innerHTML.replace(/<div class=\"mates\"[^]*$/,'')}}:{getBoundingClientRect:()=>({top:500,bottom:540})}");
  const add = (y, mate) => a.run(`S.days[TODAY()]={foods:[],ex:[]};foodSheet(0);GONE=0;tapAt={y:${y},mate:${!!mate}};addCopies([{n:'ごはん',g:100,v:vec({kcal:150})}],0);[GONE,BOX.innerHTML.includes('class="mates"'),fs.added[0].mates.length]`);
  for (const y of [490, 515, 545]) assert.deepStrictEqual([...add(y)], [1, false, 0], '指の下・すぐそば ' + y);
  for (const y of [0, 300, 600]) assert.deepStrictEqual([...add(y)], [0, true, 1], '指から離れていれば出す ' + y);
  a.run('drawAdded(false,0)'); assert(a.$('#fadd').innerHTML.includes('class="mates"'));
  assert.deepStrictEqual([...add(515, true)], [0, true, 1], '段のボタンを押した時は、そのまま');
});
test('版246 一緒に食べる物:アルコールの数字が無いお店の飲み物は出さない(食品表の、カロリーだけの飲み物)', () => {
  const a = load({ guide: 1 });
  const got = a.json("(()=>{const row=n=>{const i=FOODS.findIndex(f=>f[0]===n);if(i<0)throw Error(n);return i};const rec=n=>({n,fid:FID[row(n)],g:100,v:FOODS[row(n)].slice(FV)});" +
    "const bad=FOODS.filter(f=>f[1]===CAT.drink&&/ハイボール|サワー\\(|グラスワイン|ウーロンハイ|ジョッキ\\(|生ジョッキ\\(|冷酒/.test(f[0])&&f[FV+IX.alc]==null).map(f=>f[0]);" +
    "const miss=bad.filter(n=>!isBooze(rec(n)));const ok=['ごはん(白米)','納豆'].filter(n=>isBooze(rec(n)));return {n:bad.length,miss,ok,hand:isBooze({n:'手で入れた定食',v:vec({kcal:800})}),mine:isBooze({n:'自分の品',fid:'my-x',v:vec({kcal:80})})}})()");
  assert(got.n >= 9, JSON.stringify(got)); assert.deepStrictEqual([got.miss, got.ok, got.hand, got.mine], [[], [], false, false]);
});
test('版246 記録が無い人には、一緒に食べる物の段を出さない', () => {
  const a = load({ guide: 1 }); a.run("foodSheet(0);addCopies([{n:'ごはん',g:100,v:vec({kcal:150})}],0)");
  assert(!a.$('#fadd').innerHTML.includes('class="mates"'));
});
test('版246 運動を入れた後:まだの食事を楽しみにする一言。そろっていたら足さない', () => {
  const say = code => { const a = load({ guide: 1 }); a.run("var saidTx;cheerOn=()=>false;undoBar=u=>{if(u)saidTx=u.tx};" + code + "exBar(100,['x'])"); return a.run('saidTx'); };
  assert(say('').includes('昼食の記録も楽しみにしています。'), say(''));
  assert(say('food(0,vec({kcal:1}),{m:1});').includes('夕食の記録も楽しみ'));
  assert(!say('food(0,vec({kcal:1}),{m:1});food(0,vec({kcal:1}),{m:2});').includes('楽しみ'));
  assert(!say("note(0,{id:'s1',text:'x',skip:1});note(0,{id:'s2',text:'x',skip:2});").includes('楽しみ'), '食べなかった食事は言わない');
});

/* 2台の同期(版246)。偽のサーバーは server/draft_foundation.sql の返事の形に合わせる */
function syncServer(save = SAVEFN) { // save=server/draft_conflict.sql の関数(kr_save・kr_drop)がある時。無い時(本番の今の形)は 404 を返す
  const s = { rows: new Map(), seq: new Map(), gone: new Map(), rev: 1, floor: 0, page: 2, off: null, calls: [], noChanges: false, mute: null };
  const say = (body, status = 200) => ({ ok: status === 200, status, text: async () => JSON.stringify(body) });
  const all = () => JSON.parse(JSON.stringify([...s.rows.values()]));
  s.put = (id, day, kind, data) => { s.rows.set(id, { id, day, kind, data }); s.seq.set(id, ++s.rev); s.gone.delete(id); };
  s.del = id => { s.rev++; if (s.rows.delete(id)) s.gone.set(id, s.rev); };
  s.fetch = async (url, init) => {
    const fn = url.split('/rpc/')[1], a = JSON.parse(init.body); s.calls.push([fn, a]);
    if (s.off && s.off(fn, a)) throw new TypeError('net');
    if (fn === 'kr_put') { s.put(a.p_id, a.p_day, a.p_kind, a.p_data); if (s.mute && s.mute(a)) throw new TypeError('net'); return say(null); }
    if (fn === 'kr_del') { s.del(a.p_id); return say(null); }
    if (fn === 'kr_save' || fn === 'kr_drop') {
      if (!save) return say({ code: 'PGRST202', message: `Could not find the function public.${fn}(p_base, p_id) in the schema cache` }, 404);
      const e = s.rows.get(a.p_id), q = s.seq.get(a.p_id), g = s.gone.get(a.p_id), b = a.p_base, no = b == null || b < 0 || b > s.rev ? { c: 'pull', rev: s.rev } : e ? q > b ? { c: 'changed', now: { ...JSON.parse(JSON.stringify(e)), seq: q } } : null : g > b ? { c: 'gone', seq: g } : b < s.floor ? { c: 'pull', rev: s.rev } : null;
      if (no && !(fn === 'kr_drop' && no.c === 'gone')) return say(no);
      if (fn === 'kr_drop') s.del(a.p_id); else s.put(a.p_id, a.p_day, a.p_kind, a.p_data);
      if (s.mute && s.mute(a)) throw new TypeError('net'); return say({ seq: s.rev });
    }
    if (fn === 'kr_settings') { s.rev++; return say(null); }
    if (fn === 'kr_pull' && a.p_rev === s.rev) return say({ rev: s.rev, same: true });
    if (fn === 'kr_pull' || fn === 'kr_join') return say({ rev: s.rev, ai: false, settings: {}, entries: all() });
    if (fn === 'kr_changes') {
      if (s.noChanges) return say({ code: 'PGRST202', message: 'Could not find the function public.kr_changes' }, 404);
      const p = a.p_since; if (p > s.rev || p < s.floor) return say({ rev: s.rev, full: true, entries: all() });
      if (p === s.rev) return say({ rev: s.rev, same: true });
      const es = all().filter(e => s.seq.get(e.id) > p).sort((x, y) => s.seq.get(x.id) - s.seq.get(y.id)).slice(0, s.page), last = es.length < s.page, upto = last ? s.rev : s.seq.get(es[es.length - 1].id);
      return say({ rev: s.rev, upto, more: !last && upto < s.rev, ai: false, entries: es, gone: [...s.gone].filter(([, n]) => n > p && n <= upto).map(([id]) => id) });
    }
    return say(null);
  };
  return s;
}
const SYNCID = 'ab12'.repeat(12), settleNet = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };
const syncDev = (srv, store) => { const a = store ? load(undefined, store) : load({ guide: 1 }); // store=端末に残った物から開き直す
  const TE = a.run('TypeError'); a.run('globalThis').fetch = (u, i) => srv.fetch(u, i).catch(() => { throw new TE('net'); }); return a; }; // 圏外は、アプリの中の TypeError で返す
const syncJoin = async (a, id = SYNCID) => { await a.run(`cloudStart('${id}')`); await settleNet(); };
const syncPull = async a => { await a.run('cloudPull()'); await settleNet(); };
const syncChat = async (a, text, id) => { a.run(`cur=TODAY();chatSheet(${id ? `'${id}'` : ''})`); a.$('#ctx').value = text; a.click('csave'); await settleNet(); };
const syncStop = a => { a.run('stopSheet()'); a.click('cstopgo'); };
const foodIds = a => a.json("getDay(TODAY()).foods.map(f=>f.id).sort()"), chatTexts = a => a.json('chatsOf(TODAY()).map(n=>n.text).sort()');
const syncReady = async (srv = syncServer()) => { // 2台とも、f1〜f4 と体重と朝食の日記を持つ
  const A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B);
  A.run("for(const i of [1,2,3,4])food(0,vec({kcal:100*i}),{id:'f'+i,n:'品'+i,m:0});S.weights={[TODAY()]:66};note(0,{id:postId(TODAY(),'m0'),text:'朝の日記',post:'m0',at:'08:00'});save()"); await settleNet(); await syncPull(A); await syncPull(B);
  assert.deepStrictEqual(foodIds(B), ['f1', 'f2', 'f3', 'f4']); return { srv, A, B };
};
/* 送り方が2つある間(サーバーに kr_save がある・無い)は、どちらでも同じ答えになる事を見る */
let SAVEFN = false; const bothSend = (name, fn) => { test(name, fn); test(name + '(番号を添える送り方)', async () => { SAVEFN = true; try { await fn(); } finally { SAVEFN = false; } }); };
test('版246 入り直し: ほかの端末で消した記録は戻らない。やめている間に足した・直した・一度消して戻した記録は残る', async () => {
  const { srv, A, B } = await syncReady(); syncStop(A);
  assert(A.run('C===null') && !A.store['karada.cloud'] && !A.store['karada.left'].includes(SYNCID.slice(0, 8)), 'IDそのものは控えに書かない');
  B.run("S.days[TODAY()].foods=S.days[TODAY()].foods.filter(f=>!['f1','f2','f3'].includes(f.id));S.days[TODAY()].notes=[];S.weights={};S.days[TODAY()].foods.find(f=>f.id==='f4').g=40;save()"); await settleNet(); await syncPull(B);
  A.run("S.days[TODAY()].foods.find(f=>f.id==='f2').g=55;food(0,vec({kcal:9}),{id:'new',n:'足した',m:1});save();{const D=S.days[TODAY()],x=D.foods.find(f=>f.id==='f3');D.foods=D.foods.filter(f=>f!==x);save();D.foods.push(x);save()}");
  const win = id => { A.run(`joinSheet('${id}')`); return A.sheet().includes('前にも使っていたID'); }; assert.deepStrictEqual([win(SYNCID), win('cd'.repeat(24))], [true, false]); A.run('closeSheet()');
  await syncJoin(A); await syncPull(B); await syncPull(A);
  assert.deepStrictEqual(foodIds(A), ['f2', 'f3', 'f4', 'new']); assert.deepStrictEqual(foodIds(B), foodIds(A)); assert.deepStrictEqual([...srv.rows.keys()].sort(), foodIds(A));
  assert.deepStrictEqual(A.json("['f2','f4'].map(i=>getDay(TODAY()).foods.find(f=>f.id===i).g)"), [55, 40], '直していない方は、ほかの端末の直しが入る');
  assert.deepStrictEqual(A.json('[S.weights,(getDay(TODAY()).notes||[]).length]'), [{}, 0]);
  assert(!A.store['karada.left'], 'つながったら控えは消える');
});
test('版246 入り直し: 両方にある記録は、やめている間にこの端末で直した方が残る。送れていなかった直しも残る', async () => {
  const { srv, A, B } = await syncReady();
  srv.off = (fn, a) => fn === 'kr_put'; A.run("S.days[TODAY()].foods.find(f=>f.id==='f1').g=11;save()"); await settleNet(); syncStop(A); srv.off = null;
  B.run("S.days[TODAY()].foods.find(f=>f.id==='f2').g=99;save()"); await settleNet();
  A.run("S.days[TODAY()].foods.find(f=>f.id==='f2').g=22;S.days[TODAY()].notes[0].text='直した日記';S.weights[TODAY()]=65;save()");
  await syncJoin(A); await syncPull(B);
  for (const d of [A, B]) assert.deepStrictEqual(d.json("[getDay(TODAY()).foods.filter(f=>f.id<'f3').map(f=>f.g).sort(),getDay(TODAY()).notes.map(n=>n.text),S.weights[TODAY()]]"), [[11, 22], ['直した日記'], 65]);
});
bothSend('版246 入り直し: 別のID・控えが無い・こわれた・kr_changes が無い・古すぎる、では1件も減らない', async () => {
  const left = (A, v) => A.run(v === null ? "localStorage.removeItem('karada.left')" : `localStorage.setItem('karada.left',${JSON.stringify(v)})`);
  const cases2 = { 控え無し: A => left(A, null), 字がこわれた: A => left(A, '{"of":'), 形がちがう: A => left(A, '{"of":1,"rev":"x","k":[]}'), しるしがちがう: A => { const L = JSON.parse(A.store['karada.left']); L.k.f1 = 5; left(A, JSON.stringify(L)); },
    関数が無い: (A, s) => { s.noChanges = true; }, 古すぎる: (A, s) => { s.floor = s.rev; } };
  for (const [name, f] of Object.entries(cases2)) {
    const { srv, A, B } = await syncReady(); syncStop(A); B.run("S.days[TODAY()].foods=S.days[TODAY()].foods.filter(f=>f.id!=='f1');save()"); await settleNet(); f(A, srv); srv.calls.length = 0;
    await syncJoin(A); assert.deepStrictEqual(foodIds(A), ['f1', 'f2', 'f3', 'f4'], name); assert(srv.rows.has('f1'), name); assert.strictEqual(A.run('cstat'), 'ok', name);
  }
  const { A, B } = await syncReady(), other = syncServer(); syncStop(A); B.run("S.days[TODAY()].foods=[];save()"); await settleNet(); // 別の保存先で、同じ番号が「消した」になっていても使わない
  other.rev = 50; for (const i of [1, 2, 3, 4]) other.gone.set('f' + i, 40); A.run('globalThis').fetch = other.fetch;
  await syncJoin(A, 'cd'.repeat(24)); assert.deepStrictEqual(foodIds(A), ['f1', 'f2', 'f3', 'f4']); assert(!other.calls.some(c => c[0] === 'kr_changes')); assert.strictEqual(other.rows.size, 6);
});
bothSend('版246 入り直し: 圏外・途中で閉じた・途中で保存した・2回押した・版が変わった、でも同じ答えになる', async () => {
  const drop = B => B.run("S.days[TODAY()].foods=S.days[TODAY()].foods.filter(f=>f.id!=='f1');save()"), want = ['f2', 'f3', 'f4'];
  { const { srv, A, B } = await syncReady(); syncStop(A); A.run('cloudStop();cloudStop()'); drop(B); await settleNet();
    for (const ng of ['kr_join', 'kr_changes']) { srv.off = fn => fn === ng; await syncJoin(A); assert(A.run('C===null') && A.store['karada.left'], ng + ' が圏外なら、控えを残してやめる'); assert.deepStrictEqual(foodIds(A), ['f1', ...want]); }
    srv.off = null; const p = A.run(`cloudStart('${SYNCID}')`); A.run(`cloudStart('${SYNCID}')`); await p; await settleNet(); assert.deepStrictEqual(foodIds(A), want); assert(!srv.rows.has('f1')); }
  { const { srv, A, B } = await syncReady(); syncStop(A); drop(B); await settleNet(); // つなぐ途中で保存し、そのまま閉じた
    let stuck = true; A.run('globalThis').fetch = (u, i) => stuck ? new Promise(() => {}) : srv.fetch(u, i); A.run(`cloudStart('${SYNCID}')`); A.run("food(0,vec({kcal:5}),{id:'mid',n:'途中',m:2});save()");
    const A2 = syncDev(srv, { ...A.store }); assert(A2.run('C&&C.rev==null')); await syncPull(A2); await syncPull(A2);
    assert.deepStrictEqual(foodIds(A2), [...want, 'mid']); assert(!srv.rows.has('f1') && srv.rows.has('mid')); }
  { const { srv, A, B } = await syncReady(); syncStop(A); drop(B); B.run("S.days[TODAY()].foods.find(f=>f.id==='f2').g=77;save()"); await settleNet(); // 版が変わり、しるしの作り方がずれた
    const L = JSON.parse(A.store['karada.left']); L.build = '01-01.1'; for (const k in L.k) L.k[k] += 'x'; A.store['karada.left'] = JSON.stringify(L);
    const A2 = syncDev(srv, { ...A.store }); await syncJoin(A2); assert.deepStrictEqual(foodIds(A2), want); assert.strictEqual(A2.run("getDay(TODAY()).foods.find(f=>f.id==='f2').g"), 77); }
});
bothSend('版246 雑談: 2台で同じ日に別々に書くと、両方残る。同じ分・2つずつでも消えない。直しは増えない', async () => {
  const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B);
  await syncChat(B, 'Bの話'); await syncChat(A, 'Aの話'); await syncPull(B);
  for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), ['Aの話', 'Bの話']);
  const idOf = (d, x) => d.run(`chatsOf(TODAY()).find(n=>n.text==='${x}').id`); assert.deepStrictEqual([idOf(A, 'Bの話'), idOf(A, 'Aの話')], ['chat-2026-03-15-0', 'chat-2026-03-15-1'], '先にある方の番号は変えない');
  await syncChat(B, 'Aの話を直した', idOf(B, 'Aの話')); await syncPull(A); await syncChat(A, 'Bの話を直した', idOf(A, 'Bの話')); await syncPull(B);
  for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), ['Aの話を直した', 'Bの話を直した']); assert.strictEqual(srv.rows.size, 2);
  const s2 = syncServer(), C1 = syncDev(s2), D1 = syncDev(s2); await syncJoin(C1); await syncJoin(D1); s2.off = () => true; for (const x of ['あ', 'い']) await syncChat(C1, x); for (const x of ['う', 'え']) await syncChat(D1, x); s2.off = null;
  await syncPull(C1); await syncPull(D1); await syncPull(C1); for (const d of [C1, D1]) assert.deepStrictEqual(chatTexts(d), ['あ', 'い', 'う', 'え']);
});
bothSend('版246 雑談: 返事が届かなかった送り直しは増えない。送る前に消しても、ほかの端末の雑談は消さない。つなぐ前の雑談も残る', async () => {
  const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B);
  let once = true; srv.mute = () => once && !(once = false); await syncChat(A, '一度目'); assert.strictEqual(A.run('C.queue.length'), 1); await syncChat(A, '直した', 'chat-2026-03-15-0'); await syncPull(A);
  assert.deepStrictEqual([...srv.rows.values()].map(e => e.data.text), ['直した']); assert.deepStrictEqual(chatTexts(A), ['直した']); assert.deepStrictEqual(A.json("Object.values(C.ck).map(x=>x.length)"), [1]);
  srv.del('chat-2026-03-15-0'); await syncPull(A); await syncPull(B); srv.off = () => true; await syncChat(A, '消す'); A.run('S.days[TODAY()].notes=[];save()'); await settleNet(); srv.off = null;
  await syncChat(B, 'Bの話'); await syncPull(A); assert.deepStrictEqual([...srv.rows.values()].map(e => e.data.text), ['Bの話']); assert.deepStrictEqual(chatTexts(A), ['Bの話']);
  await syncChat(A, '消して', 'chat-2026-03-15-0'); A.run('S.days[TODAY()].notes=[];save()'); await syncChat(A, '書き直し'); await syncPull(A); assert.deepStrictEqual(chatTexts(A), ['書き直し'], '自分で消した分は戻らない');
  const N = syncDev(srv); await syncChat(N, 'つなぐ前'); await syncJoin(N); await syncPull(A); for (const d of [N, A]) assert.deepStrictEqual(chatTexts(d), ['つなぐ前', '書き直し'].sort());
});
bothSend('版246 雑談: 入り直しでは、ほかの端末の直しが入り、2つに増えない。やめている間に足した雑談は残る', async () => {
  const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B); await syncChat(A, 'もとの話'); await syncPull(A); await syncPull(B); syncStop(A);
  await syncChat(B, '直した話', 'chat-2026-03-15-0'); await syncChat(B, 'Bの2つめ'); await syncChat(A, 'Aの2つめ'); await syncJoin(A); await syncPull(B);
  for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), ['Aの2つめ', 'Bの2つめ', '直した話']);
});
test('版246 雑談: 番号をずらしても、公開の印と書きかけは付いて行く。一度送ってみた雑談と3つめからは「自分だけ」に戻す', () => {
  const go = (cn, rows, id = 'chat-2026-03-15-0') => { const a = load({ guide: 1 }); a.run(`C={token:'t',rev:1,known:{},queue:[],ck:{'${id}':${JSON.stringify(cn)}}};S.days[TODAY()]={foods:[],ex:[],notes:[{id:'${id}',text:'ぼくの',chat:true,at:'10:00',pub:'flow'}]};C.queue=[{op:'put',id:'${id}',...localEntries()['${id}']}];drPut(TODAY()+'|chat:${id}',{o:'ぼくの',tx:'ぼくの続き'})`);
    a.run(`chatApart(${JSON.stringify(rows.map((text, i) => ({ id: 'chat-2026-03-15-' + i, day: '2026-03-15', kind: 'note', data: { text, chat: true, at: '11:00' } })))})`);
    const n = a.json('S.days[TODAY()].notes[0]'); assert.strictEqual(a.run('C.queue[0].id'), n.id); assert.strictEqual(a.run('C.queue[0].data.pub') || null, n.pub || null); assert.deepStrictEqual(a.json('drAll().map(x=>[x.k,x.tx])'), [['2026-03-15|chat:' + n.id, 'ぼくの続き']]); return [n.id.slice(-1), n.pub || null]; };
  assert.deepStrictEqual(go([], ['ほか']), ['1', 'flow']);
  assert.deepStrictEqual(go(['|10:00'], ['ほか']), ['1', null], '前に出たかもしれない物を、別の番号で出し直さない');
  assert.deepStrictEqual(go([], ['ほか', 'ほか2']), ['2', null], 'サーバーが人に出す番号は 0 と 1 だけ');
});
bothSend('版246 入り直し: サーバーの一時的な不調(503・500・429・中身がHTML)では、控えを残してやめ、次のつなぎで消した記録が外れる', async () => {
  for (const [status, body] of [[503, '<html>'], [500, '{"message":"timeout"}'], [429, '{"message":"x"}'], [200, '<html>login']]) {
    const { srv, A, B } = await syncReady(); syncStop(A); B.run("S.days[TODAY()].foods=S.days[TODAY()].foods.filter(f=>f.id!=='f1');save()"); await settleNet();
    const f = A.run('globalThis').fetch; A.run('globalThis').fetch = (u, i) => u.endsWith('kr_changes') ? Promise.resolve({ ok: status === 200, status, text: async () => body }) : f(u, i);
    await syncJoin(A); assert(A.run('C===null') && A.store['karada.left'], status + ' なら控えを残す'); assert.deepStrictEqual(foodIds(A), ['f1', 'f2', 'f3', 'f4']); assert(!srv.rows.has('f1'));
    A.run('globalThis').fetch = f; await syncJoin(A); await syncPull(B); for (const d of [A, B]) assert.deepStrictEqual(foodIds(d), ['f2', 'f3', 'f4'], String(status));
  }
});
bothSend('版246 雑談: ほかの端末が消して同じ番号で書き直した雑談は、こちらが前の雑談を消しても・直しても・書き直しても消えない', async () => {
  const wipe = d => d.run('S.days[TODAY()].notes=[];save()'), id0 = 'chat-2026-03-15-0';
  for (const off of [true, false]) for (const [what, act, want] of [['消して書く', async A => { wipe(A); await settleNet(); await syncChat(A, 'Aの新しい話'); }, ['Aの新しい話', 'Bの新しい話']],
    ['直す', A => syncChat(A, 'もとを直した', id0), ['Bの新しい話', 'もとを直した']], ['消す', async A => { wipe(A); await settleNet(); }, ['Bの新しい話']]]) {
    const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B); await syncChat(A, 'もと'); await syncPull(A); await syncPull(B);
    wipe(B); await settleNet(); await syncChat(B, 'Bの新しい話'); // 時刻は、全部同じ分
    if (off) srv.off = () => true; await act(A); srv.off = null; await syncPull(A); await syncPull(B); await syncPull(A);
    for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), want, what + off); assert.strictEqual(srv.rows.get(id0).data.text, 'Bの新しい話'); assert.strictEqual(A.run('C.queue.length'), 0);
  }
  const srv = syncServer(), A = syncDev(srv); await syncJoin(A); await syncChat(A, 'もと'); await syncPull(A); srv.off = () => true; wipe(A); await syncChat(A, '書き直し'); srv.off = null; await syncPull(A);
  assert.deepStrictEqual([...srv.rows.values()].map(e => e.data.text), ['書き直し'], '自分で消した分は戻らない');
});
bothSend('版246 雑談: 同じ雑談の直しは、返事が届かなかった後・入り直し・控えが無い時も、2つに増えない', async () => {
  const id0 = 'chat-2026-03-15-0', once = srv => { let on = true; srv.mute = () => on && !(on = false); };
  { const srv = syncServer(), A = syncDev(srv); await syncJoin(A); once(srv); await syncChat(A, '話'); srv.off = () => true; await syncChat(A, '話を直した', id0); syncStop(A); srv.off = null; await syncJoin(A); await syncPull(A); assert.deepStrictEqual(chatTexts(A), ['話を直した']); assert.strictEqual(srv.rows.size, 1); }
  { const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B); once(srv); await syncChat(A, '話'); await syncPull(B); await syncChat(B, '話を直した', id0); await syncPull(A); await syncPull(B); for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), ['話を直した']); }
  for (const old of [false, true]) { const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B); await syncChat(A, 'もと'); if (old) A.run('delete S.days[TODAY()].notes[0].w;save()'); await settleNet(); await syncPull(A); await syncPull(B); // old=版245までの、w の無い雑談
    syncStop(A); A.run("localStorage.removeItem('karada.left')"); await syncChat(B, '直した', id0); await syncJoin(A); await syncPull(B); for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), ['直した'], String(old)); }
});
test('版246 雑談: 版245までの控えでも、開いた時にしるしを作り、まとめて消す時は1件ごとに受け直さない', async () => {
  const srv = syncServer(), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B); await syncChat(A, 'もと'); await syncPull(A); await syncPull(B);
  const st = { ...A.store }, c = JSON.parse(st['karada.cloud']); delete c.ck; st['karada.cloud'] = JSON.stringify(c); const A2 = syncDev(srv, st); assert.strictEqual(A2.run("C.ck['chat-2026-03-15-0'].length"), 1);
  B.run('S.days[TODAY()].notes=[];save()'); await settleNet(); await syncChat(B, 'Bの話'); A2.run('S.days[TODAY()].notes=[];save()'); await settleNet(); await syncPull(A2); assert.deepStrictEqual(chatTexts(A2), ['Bの話']);
  A2.run("for(let i=0;i<10;i++)note(i+1,{id:'chat-'+day(i+1)+'-0',text:'x'+i,chat:true,at:'10:00'});save()"); await settleNet(); await settleNet(); await syncPull(A2); srv.calls.length = 0; A2.run('S.days={};save()'); for (let i = 0; i < 5; i++) await settleNet();
  assert.strictEqual(srv.rows.size, 0); assert(srv.calls.filter(x => x[0] === 'kr_pull').length <= 3, '受け直しの回数');
});
bothSend('版246 入り直し: 前に使ったIDの窓は、体重の言葉が食いちがわない。直した公開中の日記は非公開に戻して知らせる', async () => {
  const { srv, A } = await syncReady(), id = 'post-2026-03-15-m0', e = srv.rows.get(id); srv.put(id, e.day, e.kind, { ...e.data, pub: 'flow', pubn: 1 }); await syncPull(A); assert.strictEqual(A.run('S.days[TODAY()].notes[0].pub'), 'flow');
  const win = x => { A.run(`joinSheet('${x}')`); const s = A.sheet(); A.run('closeSheet()'); return s.includes('同じ日の体重と歩数は、クラウドの値になります'); };
  syncStop(A); assert.deepStrictEqual([win(SYNCID), win('cd'.repeat(24))], [false, true]); A.run("S.days[TODAY()].notes[0].text='直し';save()"); const late = []; A.run('globalThis').setTimeout = f => { late.push(f); return 0; }; const told = async () => { late.length = 0; A.alerts.length = 0; await syncJoin(A); await settleNet(); late.filter(f => String(f).includes('sns.rejoin')).forEach(f => f()); return A.alerts.filter(x => x.includes('(1件)は、非公開に戻しました')).length; }; const n1 = await told();
  assert.deepStrictEqual([srv.rows.get(id).data.text, srv.rows.get(id).data.pub], ['直し', undefined]); assert.strictEqual(n1, 1);
  srv.put(id, e.day, e.kind, { ...e.data, pub: 'flow', pubn: 3 }); await syncPull(A); syncStop(A); A.run('save()'); const n2 = await told(); assert.strictEqual(srv.rows.get(id).data.pub, 'flow', '直していなければ、公開のまま'); assert.strictEqual(n2, 0);
});
test('版250 今日の日記: 1件1行で、合計や食べた物は並べない。押すと読む窓に、文・食べた物・「栄養素」・「修正」。無くなった日記は知らせるだけ。雑談は番号で開く', () => {
  const a = load({ guide: 1 }); realDlg(a);
  a.run("food(0,vec({kcal:500,p:20}),{id:'f0',m:1,n:'カレー'});putPost(TODAY(),'m1','おいしい<b>昼</b>',true);mutDay().notes.push({id:'c1',chat:1,text:'ひとつめ',at:'10:00'},{id:'c2',chat:1,text:'ふたつめ',at:'11:00'})");
  const d = diaryOfView(a.view()); assert.strictEqual((d.match(/data-act="dread"/g) || []).length, 3); assert(!d.includes('kcal') && !d.includes('カレー') && !d.includes('<b>昼</b>') && !d.includes('class="dph"'), plain(d));
  a.click('dread', { d: a.run('TODAY()'), k: 'm1', id: '' }); let h = a.sheet();
  assert(h.includes('カレー') && h.includes('data-act="daynut" data-m="1"') && /class="mbtn" data-act="post" data-k="m1"/.test(h) && h.includes('class="dph"') && !h.includes('<b>昼</b>'), h);
  a.click('dread', { d: a.run('TODAY()'), k: 'chat', id: 'c2' }); h = a.sheet(); assert(h.includes('ふたつめ') && !h.includes('ひとつめ') && h.includes('data-act="chat" data-id="c2"') && !h.includes('daynut'));
  a.run("closeSheet();$('#sheet').innerHTML='そのまま'"); a.click('dread', { d: a.run('TODAY()'), k: 'chat', id: 'nai' }); assert.strictEqual(a.sheet(), 'そのまま'); assert(a.$('#dlg').innerHTML.includes(tx(a, 'diary.gone')));
});
test('版250 みんな: 人のページは「戻る」1回で流れの同じ位置へ(外へ出ない)。窓があれば窓が先。ほかの画面へ移ると閉じ、戻ると流れの続きから', async () => {
  const a = backApp({ snsTry: true }); a.run("snsTook('sn_join',snsMock.call('sn_join',{p_name:'テストの人',p_agree:true}));globalThis.__y=0;scrollTo=(x,y)=>{scrollY=y}");
  a.click('tab', { v: 'sns' }); await tick(); a.settle(); const row = (n, why) => { a.settle(); assert.strictEqual(a.hist.i, n, why); assert(!a.hist.left, why + ':外へ出ない'); }; row(0, '流れ');
  a.run('scrollY=700'); a.click('snspage', { who: 'demo-mame' }); await tick(); row(1, '人のページで1段'); assert(!snsView(a).includes('class="snsfab"'), '人のページに「日記を書く」の丸は出さない');
  a.run("tell('x')"); row(2, '窓が上に1枚'); a.back(); row(1, '窓だけ閉じる'); assert.strictEqual(a.run('snsV.who'), 'demo-mame');
  a.back(); row(0, 'ページが閉じる'); assert.deepStrictEqual(a.json('[snsV.who,scrollY,tab]'), ['', 700, 'sns']);
  a.click('snspage', { who: 'demo-mame' }); await tick(); row(1, 'もう1回'); a.click('snsback'); row(0, '「もどる」でも段が余らない');
  a.click('snspage', { who: 'demo-mame' }); await tick(); a.click('tab', { v: 'today' }); row(0, 'ほかの画面へ'); assert.deepStrictEqual(a.json('[snsV.who,snsV.find]'), ['', false]);
  a.click('tab', { v: 'sns' }); await tick(); row(0, '戻る'); assert.deepStrictEqual(a.json('[snsV.who,scrollY]'), ['', 700], '流れの続きから');
  a.run('snsFindOpen()'); await tick(); row(1, 'さがす画面'); a.click('snspage', { who: 'demo-mame' }); await tick(); row(2, 'さがす→人'); a.back(); assert.deepStrictEqual(a.json('[snsV.who,snsV.find]'), ['', true]); a.back(); row(0, '流れへ'); assert.strictEqual(a.run('scrollY'), 700);
  for (let i = 0; i < 20; i++) { a.click('snspage', { who: 'demo-mame' }); await tick(); a.settle(); a.back(); a.settle(); } row(0, '20回くり返しても外へ出ない'); a.back(); assert(a.hist.left, '流れからの「戻る」は今までどおり');
});
test('版250 読む窓: 中でコメントを消すと書き直し、コメントだけだった窓は閉じる', () => {
  const a = load({ guide: 1 });
  a.run("note(0,{id:'n1',text:'いち',re:'day',ai:true});note(0,{id:'n2',text:'に',re:'day',ai:true});document.querySelector('#drb')");
  a.click('dread', { d: a.run('TODAY()'), k: 'day', id: '' }); assert(a.sheet().includes('いち') && a.sheet().includes('に'));
  a.click('delnote', { k: a.run('TODAY()'), id: 'n1' }); assert(!a.sheet().includes('data-id="n1"') && a.sheet().includes('data-id="n2"'));
  a.click('delnote', { k: a.run('TODAY()'), id: 'n2' }); assert.strictEqual(a.run('dr'), null);
});
test('版251 相手の栄養素: 見せている人の食事にだけボタン。押した時に合計を受け、%は自分の目標と。切った後・見えない時は出さない', async () => {
  const a = snsIn({}), w = () => tick().then(tick); a.click('tab', { v: 'sns' }); await w();
  const L = a.json('snsV.items'), on = L.find(e => e.nut), off = L.find(e => !e.mine && /^m/.test(e.slot) && !e.nut); assert(on && off && L.every(e => !e.nut || /^m[0-3]$/.test(e.slot)));
  const card = e => a.run(`snsCard(snsFind(${JSON.stringify(e.who)},${JSON.stringify(e.id)}))`); assert(card(on).includes('data-act="snsnut"') && !card(off).includes('data-act="snsnut"'));
  a.click('snsnut', { who: on.who, id: on.id }); await w(); const h = a.$('#snb').innerHTML, tx1 = plain(h);
  assert(a.sheet().includes(escH(on.name)) && h.includes('%</b>') && tx1.includes('あなたの1日の目標') && (h.match(/class="nut /g) || []).length >= 30, tx1.slice(0, 300)); assert(!/少なめ|多め|範囲内/.test(tx1), '人の食事を評価しない');
  a.run('S.hideK=true'); a.click('snsnut', { who: on.who, id: on.id }); await w(); assert(!/\d\s*kcal/.test(plain(a.$('#snb').innerHTML)), 'カロリーを隠す人には、人の分も出さない'); a.run('S.hideK=false');
  await assert.rejects(a.run(`snsApi.nut(${JSON.stringify(off.who)},${JSON.stringify(off.id)})`), /not_found/);
  a.run("snsApi.nut=()=>Promise.reject(new Error('not_found'))"); a.click('snsnut', { who: on.who, id: on.id }); await w(); assert(a.$('#snb').innerHTML.includes(tx(a, 'sns.nut.gone')));
  a.run("snsApi.nut=()=>Promise.resolve({v:['<img src=x>',null],miss:[1]})"); a.click('snsnut', { who: on.who, id: on.id }); await w(); assert(!a.$('#snb').innerHTML.includes('<img'), 'おかしい返事は、字にも出さない');
  a.run("snsApi.nut=()=>Promise.resolve(null)"); a.click('snsnut', { who: on.who, id: on.id }); await w(); assert(a.$('#snb').innerHTML.includes(tx(a, 'sns.fail')));
});
test('版251 相手の栄養素: 設定ははじめ「見せない」。返事が来てから切りかわり、やめると消える。関数の無いサーバーでは何も出ない。自分の日記は、いつでも自分の記録から', async () => {
  const a = snsIn({}), w = () => tick().then(tick); a.run("food(0,vec({kcal:300,p:10}),{m:1,n:'カレー',g:200});putPost(day(0),'m1','ひる',false,null,'flow');save()"); a.click('tab', { v: 'sns' }); await w();
  const mine = () => a.json("snsV.items.find(e=>e.mine)"); assert(mine() && mine().nut === false && a.run('SNSME.nut') === false);
  a.click('snsnut', { who: mine().who, id: mine().id }); await w(); assert(/600/.test(plain(a.$('#snb').innerHTML)), '自分の分は、見せていなくても見られる');
  a.click('snscfg'); await w(); assert(/data-act="snsnutset" data-v="0" aria-pressed="true"/.test(a.sheet()) && a.sheet().includes('見当'));
  a.click('snsnutset', { v: '1' }); await w(); assert(a.run('SNSME.nut') === true && /data-act="snsnutset" data-v="1" aria-pressed="true"/.test(a.sheet()));
  const r = a.json("snsMock.call('sn_nut',{p_who:SNSME.who,p_id:postId(day(0),'m1')})"); assert.deepStrictEqual([r.v[a.run('IX.kcal')], r.v[a.run('IX.p')]], [600, 20]); assert(!JSON.stringify(r).includes('カレー'));
  realDlg(a); a.run("globalThis.__o=snsBack.send;snsBack.send=()=>Promise.reject(new Error('net'))"); a.click('snsnutset', { v: '0' }); await w(); assert(a.run('SNSME.nut') === true && a.$('#dlg').innerHTML.includes(tx(a, 'sns.fail')), '圏外で「切れたつもり」を作らない'); a.click('dlgok'); a.run('snsBack.send=__o');
  a.run("snsTook('sn_leave',snsMock.call('sn_leave'));snsTook('sn_join',snsMock.call('sn_join',{p_name:'もどった',p_agree:true}))"); assert.strictEqual(a.run('SNSME.nut'), false, '入り直しても、切のまま');
  a.run('delete SNSME.nut'); assert.strictEqual(a.run('snsNutPick()'), '');
});
test('管理画面 アカウントの切りかえの「付ける」: 欄のIDを読んで送り、欄を空にして、結果を知らせる($ は番号だけで引くので、頭に # を付けない)', async () => {
  const K = fs.readFileSync(path.join(__dirname, '../kanri.html'), 'utf8'); assert(!/[^\w$]\$\(['"`]#/.test(K), '# を付けて引いている所がある');
  const src = K.match(/\nasync function mkDo\([\s\S]*?\n  try\{[^\n]*\n/)[0], ID = 'a1'.repeat(24), sent = [], said = [], box = { value: '' };
  const mk = vm.runInNewContext(`(${src.trim()})`, { $: id => id === 'mkid' ? box : null, alert: m => said.push(m), snsAsk: async (f, b) => { sent.push([f, b.p_token, b.p_on]); if (b.p_token[0] === 'b') throw Error('no_space'); return { ok: true, n: 1 }; } });
  box.value = 'EMZ-' + ID.toUpperCase(); await mk(true); assert.deepStrictEqual(sent, [['kr_admin_master', ID, true]]); assert(box.value === '' && /付けました/.test(said[0]) && /1こ/.test(said[0]));
  box.value = 'みじかい'; await mk(true); assert(sent.length === 1 && /48文字/.test(said[1]) && box.value === ''); box.value = 'b'.repeat(48); await mk(false); assert(/できませんでした/.test(said[2]));
});
test('サーバーの下書き(draft_nut.sql): _sn_me_json と _sn_item は、draft_sns.sql とちがうのが nut の所だけ', () => {
  const rd = f => fs.readFileSync(path.join(__dirname, '../server', f), 'utf8'), fn = (s, n) => { const i = s.indexOf(`create or replace function public.${n}(`); return s.slice(i, s.indexOf('\nend $$;', i)); }, A = rd('draft_sns.sql'), B = rd('draft_nut.sql');
  assert.strictEqual(fn(B, '_sn_me_json').replace("'nut', m.nut, ", ''), fn(A, '_sn_me_json')); assert.strictEqual(fn(B, '_sn_item').split('\n').filter(l => !l.startsWith("    'nut', ")).join('\n'), fn(A, '_sn_item'));
});
test('版249 今日の栄養素の窓: 「食べた」の箱から開き、1日ぜんぶ・朝・昼・夕・間食を切りかえる。1食の時は良し悪しを言わない。足すと1日ぶんになる', () => {
  const a = load({ guide: 1 }); assert(!a.view().includes('data-act="daynut"'), '記録が無い日は、入口を出さない');
  a.run("S.span=3;food(0,vec({kcal:300,p:20,salt:9}),{id:'n1',n:'朝の物',m:0,g:100});food(0,vec({kcal:200,p:10,salt:1}),{id:'n2',n:'昼の物',m:1,g:100});food(1,vec({kcal:1900,p:50}),{id:'n0',n:'前の日',m:1,g:100});save();render()");
  assert((a.view().match(/data-act="daynut" data-m="-1"/g) || []).length === 2 && a.view().includes('data-act="daynut" data-m="1"'));
  const body = () => a.$('#dnb').innerHTML, txt = () => textOf(body());
  a.click('daynut', { m: '-1' }); assert(opened(a) && a.sheet().includes('今日の栄養素')); assert(txt().includes('朝の物') && txt().includes('昼の物') && !txt().includes('前の日')); assert(/class="nut over/.test(body()), '1日ぜんぶの時は、上限をこえた塩分に印');
  a.click('dntab', { m: '0' }); assert(/aria-pressed="true">朝食/.test(body()) && txt().includes('朝の物') && !txt().includes('昼の物') && !/class="nut (over|under|ok)/.test(body()) && !/少なめ|多め/.test(txt()));
  a.click('dntab', { m: '2' }); assert(txt().includes('まだ記録がありません') || txt().includes(a.run("t('common.noRecords')")));
  a.click('dntab', { m: '-2' }); assert(/aria-pressed="true">3日間/.test(body()) && /たんぱく質\s+40\s/.test(txt()), '1日30gと50gの平均');
  const sum = m => a.json(`nutSources(IX.p,[cur],${m}).total`); assert.strictEqual(sum(0) + sum(1) + sum(2) + sum(3), sum(-1)); assert.strictEqual(sum(-1), 30);
  a.run('S.hideK=true'); for (const m of [-1, 0, 1]) { a.click('dntab', { m: String(m) }); assert(!/\d+\s*kcal/.test(txt()), 'カロリーをかくす人には、出さない'); }
});
test('版249 食事の品: 1品ごとに「修正」の字のボタン。量は大きく、押すと直す窓', () => {
  const a = load({ guide: 1 }); a.run("food(0,vec({kcal:300,p:20}),{id:'n1',n:'ビール',m:1,g:100});save();render()");
  const row = a.view().split('class="item fd')[1].split('data-act="daynut"')[0]; assert(/class="mbtn" data-act="editfood" data-id="n1" aria-label="[^"]*ビール[^"]*"><svg.*?<\/svg>修正<\/button>/.test(row) && /class="am">[^<]*100g/.test(row)); a.click('editfood', { id: 'n1' }); assert(opened(a));
});
test('版249 とるとよいもの: うなぎのような高い物を出さない。同じ分類だけにしない(ビタミンDに、きのこも出る)', () => {
  const a = load({ guide: 1 }), L = a.json("N.map((n,i)=>NOSUG.includes(i)||targets()[i][0]==null?null:[n[1],suggFor(i,targets(),allFoods()).map(x=>[x.n,x.f[1]])]).filter(Boolean)");
  assert(!L.some(x => x[1].some(y => /うなぎ|ほたて/.test(y[0])))); const d = L.find(x => x[0] === 'ビタミンD')[1]; assert(d.some(y => /まいたけ|椎茸|しいたけ/.test(y[0])), JSON.stringify(d));
  assert(!L.some(x => x[1].length > 2 && new Set(x[1].map(y => y[1])).size === 1 && a.json(`allFoods().filter(f=>f[1]!==${JSON.stringify(x[1][0][1])}).length`) === 0));
});
bothSend('版246 入り直し: つなぎ終わる前に何か保存しても、やめている間に直した公開中の日記は、公開で出さない', async () => {
  for (const mid of [0, 1]) {
    const { srv, A } = await syncReady(), id = 'post-2026-03-15-m0', e = srv.rows.get(id); srv.put(id, e.day, e.kind, { ...e.data, pub: 'flow', pubn: 1 }); await syncPull(A);
    syncStop(A); A.run("S.days[TODAY()].notes[0].text='直し';save()"); const seen = [], put = srv.put; srv.put = (i, d, k, data, ...r) => { if (i === id) seen.push(data.pub); return put.call(srv, i, d, k, data, ...r); };
    const j = syncJoin(A); if (mid) A.run("food(0,vec({kcal:1}),{id:'mid1',n:'と中'});save()"); await j; await settleNet();
    assert.deepStrictEqual([srv.rows.get(id).data.text, srv.rows.get(id).data.pub, A.run('S.days[TODAY()].notes[0].pub')], ['直し', undefined, undefined], 'つなぐ途中の保存 ' + mid); assert(!seen.includes('flow'), '1度も公開で送らない');
  }
});
/* 2台で同じ記録がぶつかった時(版254。流れの図 4-8)。サーバーに kr_save・kr_drop がある時 */
const gOf = (a, id = 'f1') => a.run(`(getDay(TODAY()).foods.find(f=>f.id==='${id}')||{}).g`), setG = async (a, g, id = 'f1') => { a.run(`getDay(TODAY()).foods.find(f=>f.id==='${id}').g=${g};save()`); await settleNet(); };
const dropF = async (a, id = 'f1') => { a.run(`S.days[TODAY()].foods=S.days[TODAY()].foods.filter(f=>f.id!=='${id}');save()`); await settleNet(); };
const cfs = a => a.json('Object.keys(C.cf||{})'), pickCf = async (a, v) => { a.run('cfSheet()'); const m = a.sheet().match(new RegExp(`data-act="cfpick" data-id="([^"]+)" data-v="${v}" data-k="([^"]+)"`)); a.run(`cfPick(${JSON.stringify({ id: m[1], v, k: m[2] })})`); await settleNet(); };
const all3 = async (A, B) => { await syncPull(A); await syncPull(B); await syncPull(A); };
test('版254 ぶつかった: 2台がちがう量に直すと、だまって上書きせずに聞く。答えるまで、この端末の形のまま・送らない・開き直しても残る', async () => {
  for (const v of ['mine', 'there']) {
    const { srv, A, B } = await syncReady(syncServer(true)); await setG(B, 150); await setG(A, 200);
    assert.deepStrictEqual(cfs(A), ['f1']); assert.strictEqual(srv.rows.get('f1').data.g, 150); assert.strictEqual(gOf(A), 200);
    A.run("tab='today';cur=TODAY();render()"); assert(A.view().includes('2台で、ちがう形に直した記録が1件あります')); assert(!B.view().includes('ちがう形に直した'));
    await syncPull(A); await setG(A, 210); assert.deepStrictEqual([gOf(A), srv.rows.get('f1').data.g, A.run('C.queue.length')], [210, 150, 0], '選ぶ前に直しても、送らない');
    const A2 = syncDev(srv, { ...A.store }); await syncPull(A2); assert.deepStrictEqual([cfs(A2), gOf(A2)], [['f1'], 210]);
    A2.run('cfSheet()'); const s = A2.sheet(); assert(s.includes('どちらを残しますか') && s.includes('210g') && s.includes('150g')); assert.strictEqual((s.match(/class="cfr"/g) || []).length, 4, '2つの箱に出すのは、ちがう行(量とカロリー)だけ: ' + s); assert.strictEqual(s.split('品1').length, 2, '同じ所は、上に1回だけ');
    await pickCf(A2, v); await all3(A2, B); const want = v === 'mine' ? 210 : 150;
    assert.deepStrictEqual([gOf(A2), gOf(B), srv.rows.get('f1').data.g, cfs(A2)], [want, want, want, []]); assert(!A2.view().includes('ちがう形に直した'));
    A2.run('applyUndo(undoIt)'); await settleNet(); await syncPull(B); assert.deepStrictEqual([gOf(A2), gOf(B)], Array(2).fill(v === 'mine' ? 150 : 210), '元に戻すと、選ばなかった方になる');
  }
});
test('版254 ぶつかった: 片方で消し、もう片方で直した時は聞く。同じ形に直した・2台とも消した時は聞かない', async () => {
  for (const [v, left] of [['mine', false], ['there', true]]) { const { srv, A, B } = await syncReady(syncServer(true)); await setG(B, 150); await dropF(A); assert.deepStrictEqual(cfs(A), ['f1']); assert(srv.rows.has('f1')); await syncPull(A); assert.strictEqual(gOf(A), undefined, '消したまま見せる');
    A.run('cfSheet()'); assert(A.sheet().includes('消しました') && A.sheet().includes('消したままにする')); await pickCf(A, v); await all3(A, B); assert.deepStrictEqual([srv.rows.has('f1'), gOf(A), gOf(B)], left ? [true, 150, 150] : [false, undefined, undefined]); }
  for (const [v, left] of [['mine', true], ['there', false]]) { const { srv, A, B } = await syncReady(syncServer(true)); await dropF(B); await setG(A, 200); assert.deepStrictEqual(cfs(A), ['f1']); await pickCf(A, v); await all3(A, B); assert.deepStrictEqual([srv.rows.has('f1'), gOf(A), gOf(B)], left ? [true, 200, 200] : [false, undefined, undefined]); }
  const { srv, A, B } = await syncReady(syncServer(true)); await setG(B, 150); await setG(A, 150); await dropF(B, 'f2'); await dropF(A, 'f2'); assert.deepStrictEqual(cfs(A), []); await all3(A, B); assert.deepStrictEqual([gOf(A), gOf(B), srv.rows.has('f2')], [150, 150, false]);
});
test('版254 ぶつかった: 答えを待っている間・送っている最中に「自分だけ」に戻した・消した日記も、人から見えなくする。中身は消さない', async () => {
  const id = 'post-2026-03-15-m0', acts = ['delete S.days[TODAY()].notes[0].pub;save()', 'S.days[TODAY()].notes=[];save()'];
  for (const act of acts) for (const live of [false, true]) { const { srv, A, B } = await syncReady(syncServer(true)), e = srv.rows.get(id); srv.put(id, e.day, e.kind, { ...e.data, pub: 'flow', pubn: 1 }); await syncPull(A); await syncPull(B);
    B.run("S.days[TODAY()].notes[0].text='B';save()"); await settleNet();
    if (live) { const g = A.run('globalThis'), f = g.fetch; g.fetch = async (u, i) => { const r = await f(u, i); if (/kr_save/.test(u)) { g.fetch = f; A.run(act); } return r; }; }
    A.run("S.days[TODAY()].notes[0].text='A';save()"); await settleNet(); if (!live) { assert.strictEqual(srv.rows.get(id).data.pub, 'flow'); A.run(act); } await settleNet(); await syncPull(A);
    assert.deepStrictEqual([cfs(A), srv.rows.get(id).data.pub, srv.rows.get(id).data.text, A.json('(C.cf||{})')[id].hide], [[id], undefined, 'B', undefined], act + live); }
});
test('版254 ぶつかった: ほかの端末が公開し直しただけの、自分は非公開の日記を、勝手に隠さない。出す所の狭い方を、選んだだけで広げない', async () => {
  const id = 'post-2026-03-15-m0', { srv, A, B } = await syncReady(syncServer(true)); B.run("{const n=S.days[TODAY()].notes[0];n.pub='flow';n.text='B';save()}"); await settleNet(); A.run("S.days[TODAY()].notes[0].text='A';save()"); await settleNet(); await syncPull(A);
  assert.deepStrictEqual([cfs(A), srv.rows.get(id).data.pub], [[id], 'flow']);
  await pickCf(A, 'there'); await syncPull(B); B.run("{const n=S.days[TODAY()].notes[0];n.pub='page';n.text='B2';save()}"); await settleNet(); A.run("S.days[TODAY()].notes[0].text='A2';save()"); await settleNet(); assert.deepStrictEqual(cfs(A), [id]); await pickCf(A, 'mine'); assert.deepStrictEqual([srv.rows.get(id).data.text, srv.rows.get(id).data.pub], ['A2', 'page']);
});
test('版254 ぶつかった: 圏外で続けて直した運動は、最後の形でくらべる。サーバーの番号が戻っても、送り待ちが止まらない', async () => {
  for (const act of ['S.days[TODAY()].ex[0].min=50;S.days[TODAY()].ex[0].kcal=180;save()', 'S.days[TODAY()].ex=[];save()']) { const { srv, A, B } = await syncReady(syncServer(true)); A.run("exr(0,100,{id:'e1',n:'歩く',mets:3,min:30,auto:true});save()"); await settleNet(); await syncPull(B); await syncPull(A);
    B.run('Object.assign(S.days[TODAY()].ex[0],{min:40,kcal:250,auto:false});save()'); await settleNet(); srv.off = (fn, a) => /kr_/.test(fn); A.run('Object.assign(S.days[TODAY()].ex[0],{min:40,kcal:130});save()'); await settleNet(); A.run(act); await settleNet(); srv.off = null; await syncPull(A); assert.deepStrictEqual([cfs(A), srv.rows.get('e1').data.kcal], [['e1'], 250], act); }
  const { srv, A } = await syncReady(syncServer(true)); for (let i = 0; i < 4; i++) { A.run(`S.hk={[TODAY()]:{steps:${10 + i},kcal:null}};save()`); await settleNet(); } srv.rev -= 2; srv.seq.set('hk-2026-03-15', srv.rev); A.run("S.hk[TODAY()].steps=99;save()"); await settleNet(); A.run("food(0,vec({kcal:1}),{id:'F1',n:'りんご',m:0});save()"); await settleNet(); await syncPull(A); assert(srv.rows.has('F1')); assert.strictEqual(srv.rows.get('hk-2026-03-15').data.steps, 99);
});
test('版254 ぶつかった: こわれた形は生の HTML で出さない。数字を隠す設定では、そう言う。続けて選ぶ時は、ひとつ前を変えられる', async () => {
  const { srv, A, B } = await syncReady(syncServer(true)); for (const i of [1, 2]) { B.run(`S.days[TODAY()].foods.find(f=>f.id==='f${i}').g=50;save()`); await settleNet(); A.run(`S.days[TODAY()].foods.find(f=>f.id==='f${i}').g=70;save()`); await settleNet(); } assert.deepStrictEqual(cfs(A), ['f1', 'f2']);
  A.run("cfSheet()"); assert(!A.$('#sheet').innerHTML.includes('cfback')); A.run("cfPick({id:'f1',v:'there',k:cfMark('f1')})"); await settleNet(); assert(A.$('#sheet').innerHTML.includes('cfback')); A.click('cfback'); await settleNet(); assert.strictEqual(srv.rows.get('f1').data.g, 70); assert(!A.$('#sheet').innerHTML.includes('cfback'));
  const bad = '<img src=x>'; for (const e of [{ kind: 'weight', data: { kg: bad } }, { kind: 'ex', data: { n: bad, min: bad, kcal: bad } }, { kind: 'food', data: { n: bad, m: bad, g: bad } }]) { A.run(`globalThis.__e=${JSON.stringify({ day: '2026-03-15', ...e })}`); assert(!A.run('JSON.stringify(cfRows(__e))').includes('<img'), e.kind); }
  B.run('S.weights[TODAY()]=61;save()'); await settleNet(); A.run('S.hideW=true;S.weights[TODAY()]=62;save()'); await settleNet(); await pickCf(A, 'mine'); A.run('cfSheet()'); const h = A.$('#sheet').innerHTML; assert(h.includes(A.run("t('cf.hidden')")) && !h.includes('61') && !h.includes('62'), h);
});
test('版254 ぶつかった: 体重・運動・食事の日記も聞く。ヘルスケアの歩数と、体重から計算した数は聞かない', async () => {
  const { srv, A, B } = await syncReady(syncServer(true)); A.run("exr(0,100,{id:'e1',n:'歩く',mets:3,min:30,auto:true});S.hk={[TODAY()]:{steps:100,kcal:null}};save()"); await settleNet(); await syncPull(B); await syncPull(A);
  const go = (d, n) => d.run(`S.weights[TODAY()]=${60 + n};S.days[TODAY()].notes[0].text='文${n}';S.days[TODAY()].ex[0].kcal=${100 + n};S.hk[TODAY()].steps=${1000 * n};save()`); go(B, 1); await settleNet(); go(A, 2); await settleNet();
  assert.deepStrictEqual(cfs(A).sort(), ['post-2026-03-15-m0', 'w-2026-03-15']); assert.deepStrictEqual([srv.rows.get('hk-2026-03-15').data.steps, srv.rows.get('e1').data.kcal], [2000, 102]);
  await syncPull(B); B.run('S.days[TODAY()].ex[0].min=40;save()'); await settleNet(); A.run('S.days[TODAY()].ex[0].min=50;save()'); await settleNet(); assert.strictEqual(cfs(A).length, 3); for (let i = 0; i < 3; i++) await pickCf(A, 'there'); await all3(A, B);
  for (const d of [A, B]) assert.deepStrictEqual(d.json('[S.weights[TODAY()],S.days[TODAY()].notes[0].text,S.days[TODAY()].ex[0].min]'), [61, '文1', 40]);
});
test('版254 ぶつかった: 返事が届かなかった自分の書きこみ・受け取りの間に直した・圏外で続けて直した、でも正しく見分ける', async () => {
  { const { srv, A, B } = await syncReady(syncServer(true)); let on = true; srv.mute = () => on && !(on = false); await setG(A, 20); assert.strictEqual(A.run('C.queue.length'), 1); await setG(A, 30); await all3(A, B); assert.deepStrictEqual([cfs(A), gOf(B)], [[], 30], '自分が書いた物を、ほかの端末の物と取りちがえない'); }
  { const { srv, A, B } = await syncReady(syncServer(true)); let on = true; srv.mute = () => on && !(on = false); A.run("S.days[TODAY()].notes[0].text='一';save()"); await settleNet(); A.run("S.days[TODAY()].notes[0].text='二';save()"); await all3(A, B); assert.deepStrictEqual([cfs(A), B.run('S.days[TODAY()].notes[0].text')], [[], '二']); }
  { const { srv, A, B } = await syncReady(syncServer(true)); srv.off = (fn, a) => fn === 'kr_save'; await setG(A, 20); srv.off = null; await setG(B, 50); srv.off = fn => fn === 'kr_save'; await syncPull(A); await setG(A, 30); srv.off = null; await syncPull(A); assert.deepStrictEqual([cfs(A), srv.rows.get('f1').data.g], [['f1'], 50], '圏外で直した後に受け取っても、見た事にしない'); }
  { const { srv, A, B } = await syncReady(syncServer(true)); await setG(B, 50); const f = A.run('globalThis').fetch; A.run('globalThis').fetch = async (u, i) => { const r = await f(u, i); if (u.endsWith('kr_pull')) { A.run('globalThis').fetch = f; A.run("getDay(TODAY()).foods.find(f=>f.id==='f1').g=70;save()"); } return r; }; await syncPull(A); await settleNet(); assert.deepStrictEqual([cfs(A), srv.rows.get('f1').data.g], [['f1'], 50], '受け取りの途中で直した'); }
});
test('版254 ぶつかった: 選んでいる間に中身が変わったら、選んだ事にしない。ほかの端末が同じ形にした・消した時も合わせる', async () => {
  const { srv, A, B } = await syncReady(syncServer(true)); await setG(B, 150); await setG(A, 200); A.run('cfSheet()'); const k = A.sheet().match(/data-k="([^"]+)"/)[1]; await setG(B, 160); await syncPull(A);
  A.run(`cfPick(${JSON.stringify({ id: 'f1', v: 'there', k })})`); await settleNet(); assert.deepStrictEqual([cfs(A), gOf(A)], [['f1'], 200]); assert(A.sheet().includes('160g')); assert(A.alerts.some(x => x.includes('中身が変わりました')));
  await setG(B, 170); await pickCf(A, 'mine'); assert.deepStrictEqual([cfs(A), srv.rows.get('f1').data.g], [['f1'], 170], '押した後に、もう変わっていた:もう一度聞く'); await setG(B, 200); await all3(A, B); assert.deepStrictEqual(cfs(A), [], '同じ形になったら聞かない');
  await setG(B, 1); await setG(A, 2); await dropF(B); await syncPull(A); A.run('cfSheet()'); assert(A.sheet().includes('消しました')); await dropF(A); await all3(A, B); assert.deepStrictEqual(cfs(A), []);
});
test('版254 ぶつかった: 「自分だけ」に戻した・消した日記は、答える前でも、人から見えなくする。選んだだけで公開しない', async () => {
  const id = 'post-2026-03-15-m0', mk = async () => { const x = await syncReady(syncServer(true)), e = x.srv.rows.get(id); x.srv.put(id, e.day, e.kind, { ...e.data, pub: 'flow', pubn: 1 }); await syncPull(x.A); await syncPull(x.B); return x; };
  for (const act of ["{const n=S.days[TODAY()].notes[0];delete n.pub;n.text='A';save()}", 'S.days[TODAY()].notes=[];save()']) { const { srv, A, B } = await mk(); B.run("S.days[TODAY()].notes[0].text='B';save()"); await settleNet(); assert.strictEqual(srv.rows.get(id).data.pub, 'flow'); A.run(act); await settleNet(); assert.deepStrictEqual([cfs(A), srv.rows.get(id).data.pub, srv.rows.get(id).data.text], [[id], undefined, 'B']); }
  const { srv, A, B } = await mk(); B.run("{const n=S.days[TODAY()].notes[0];delete n.pub;n.text='B';save()}"); await settleNet(); A.run("S.days[TODAY()].notes[0].text='A';save()"); await settleNet(); assert.deepStrictEqual(cfs(A), [id]); await pickCf(A, 'mine'); assert.deepStrictEqual([srv.rows.get(id).data.text, srv.rows.get(id).data.pub], ['A', undefined]);
});
test('版254 ぶつかった: 前の雑談を消して書き直し、もう1台で前の雑談を直していたら、聞かずに両方残す', async () => {
  const id0 = 'chat-2026-03-15-0', srv = syncServer(true), A = syncDev(srv), B = syncDev(srv); await syncJoin(A); await syncJoin(B); await syncChat(A, 'もと'); await syncPull(A); await syncPull(B);
  await syncChat(B, 'もとを直した', id0); srv.off = () => true; A.run('S.days[TODAY()].notes=[];save()'); await syncChat(A, 'Aの新しい話'); srv.off = null; await all3(A, B); for (const d of [A, B]) assert.deepStrictEqual([chatTexts(d), cfs(d)], [['Aの新しい話', 'もとを直した'], []]);
  await syncChat(B, 'B直し', id0); await syncChat(A, 'A直し', id0); assert.deepStrictEqual(cfs(A), [id0], '同じ雑談を2台で直した時は聞く'); await pickCf(A, 'mine'); await all3(A, B); for (const d of [A, B]) assert.deepStrictEqual(chatTexts(d), ['Aの新しい話', 'A直し']);
});
test('版254 ぶつかった: クラウド保存をやめて入り直しても、両方で直した・消された記録は聞く。やめる窓とログアウトは、残っている事を知らせる', async () => {
  const { srv, A, B } = await syncReady(syncServer(true)); syncStop(A); await setG(B, 50); await dropF(B, 'f2'); A.run("for(const [i,g] of [['f1',60],['f2',61],['f3',62]])getDay(TODAY()).foods.find(f=>f.id===i).g=g;save()"); await syncJoin(A);
  assert.deepStrictEqual(cfs(A).sort(), ['f1', 'f2']); assert.deepStrictEqual([gOf(A), gOf(A, 'f2'), srv.rows.get('f3').data.g], [60, 61, 62]); A.run('stopSheet()'); assert(A.sheet().includes('まだ選んでいない記録が2件')); assert.strictEqual(await A.run('cloudAll(C)'), 'pick'); A.click('cstopgo');
  await syncJoin(A); assert.deepStrictEqual(cfs(A).sort(), ['f1', 'f2'], '答える前にやめても、もう一度聞く'); await pickCf(A, 'mine'); await pickCf(A, 'mine'); await all3(A, B); assert.deepStrictEqual([gOf(B), gOf(B, 'f2')], [60, 61]);
});
test('版254 ぶつかった: サーバーに関数が無ければ、今までの送り方で送る(毎回は聞きに行かない)。番号が古すぎる時は、受け取り直して決める', async () => {
  { const { srv, A, B } = await syncReady(syncServer(false)); srv.calls.length = 0; await setG(A, 20); await dropF(A, 'f2'); const c = srv.calls.map(x => x[0]); assert(c.includes('kr_put') && c.includes('kr_del') && c.filter(x => x === 'kr_save' || x === 'kr_drop').length === 0, c.join()); await syncPull(B); assert.deepStrictEqual([gOf(B), gOf(B, 'f2')], [20, undefined]); }
  { const { srv, A, B } = await syncReady(syncServer(true)); srv.off = () => true; await setG(A, 20); A.run("food(0,vec({kcal:1}),{id:'new',n:'新',m:0});save()"); await settleNet(); srv.off = null; await dropF(B); srv.gone.clear(); srv.floor = srv.rev; await syncPull(A); assert.deepStrictEqual([cfs(A), srv.rows.has('new'), srv.rows.has('f1')], [['f1'], true, false]); assert.strictEqual(A.run('cstat'), 'ok'); }
  { const a = load(undefined, { 'karada.cloud': JSON.stringify({ token: SYNCID, rev: 3, known: {}, queue: [], cf: { f1: { now: 5 } } }), 'karada.v1': JSON.stringify({ days: {} }) }); assert.strictEqual(a.run('C.token'), SYNCID, 'こわれた控えでも開く'); a.run("tab='today';render()"); }
});
const [part, parts] = (process.argv[2] || '1/1').split('/').map(Number);
const only = process.env.ONLY; // ONLY=名前の一部 で、直している所のテストだけを見る(公開の前は、必ず全部)
// 全部の食品をさがす重いテスト(1つ20〜50秒)を先に配り、1つの組に固まらないようにする
const heavy = c => /^(さがす|メーカーの商品|食べない所)/.test(c[0]), dealt = parts > 1 ? [...cases.filter(heavy), ...cases.filter(c => !heavy(c))] : [...cases]; cases.length = 0;
for (const [name, fn] of dealt.filter((c, i) => (only ? c[0].includes(only) : i % parts === part - 1) && all.push(c))) {
  const t0 = Date.now();
  try { await fn(); const w = Math.round((Date.now() - t0) / 1000); console.log('ok   ' + name + (w > 5 ? ` … ${w}秒` : '')); }
  catch (e) {
    failed++;
    console.log('FAIL ' + name);
    console.log('     ' + String((e && e.message) || e).split('\n').slice(0, 12).join('\n     '));
  }
}
console.log(`\n${all.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
})();
