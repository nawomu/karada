#!/usr/bin/env node
/* 意地悪な入力の点検。とても長い文・絵文字・右から左の言葉・HTML の形・とんでもない数・
   ずっと前や先の日付・壊れたファイル・保存がいっぱい、を、画面の欄・読み込み・サーバーからの形で入れる。
   node tests/hostile.js            … 全部
   node tests/hostile.js 読み込み    … 名前に「読み込み」を含むものだけ
   本物のクラウドにはつながない。 */
'use strict';
const assert = require('assert');
const nodeCrypto = require('crypto');
const { makeHarness, tags, datasetOf } = require('./harness.js');

const h = makeHarness();
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

function open(state) {
  const a = h.load(state);
  const g = a.run('globalThis');
  g.FileReader = class { readAsText(f) { this.result = f.text; this.onload(); } };
  g.Intl = Intl;
  g.crypto = { getRandomValues: x => nodeCrypto.webcrypto.getRandomValues(x) };
  g.fetch = () => Promise.reject(new Error('net'));
  return a;
}
const importText = (a, text) => a.change({ id: 'imp', files: [{ text }], value: '' });
const set = (a, sel, value) => { a.$(sel).value = value; };

/* 名前や文に入れる、意地悪な文字 */
const XSS = '<xss a="1">"onxss="1\' onxss=\'2</textarea><xss b>';
const LONG = 'あ'.repeat(12000);
const EMOJI = '👨‍👩‍👧‍👦'.repeat(300);
const RTL = 'مرحبا بالعالم שלום‮'.repeat(20);
const raw = /<xss|"onxss="|' onxss='/;

/* どの画面にも、NaN・Infinity・[object・{…} が出ないこと */
function cleanScreen(a, where) {
  const all = Object.entries(a.els).map(([, e]) => e.innerHTML).filter(Boolean).concat(a.lastCreated ? a.lastCreated.innerHTML : '');
  for (const html of all) {
    h.clean(html, where);
    const x = html.match(raw);
    assert(!x, `${where}: HTML が逃がされていない: ${html.slice(Math.max(0, x && x.index - 60), x && x.index + 60)}`);
  }
}
/* いまの記録で、開ける画面とシートを全部開く */
const SCREENS = [
  "tab='today';cur=TODAY();render()", "S.span=7;render()", "cur=day(1);render()", "cur=TODAY();tab='history';hview='sum';render()", "hview='flow';render()", "hview='sum';tab='settings';openG.add('type');openG.add('ref');openG.add('ailist');render()", "tab='goals';render()",
  'whySheet()', 'planSheet()', 'nutSheet(IX.kcal)', 'nutSheet(IX.p,7)', 'foodSheet(0)', "foodSheet(1);fs.q='xss';foodRows()", "foodSheet(0);fs.q=S.myFoods[0]?S.myFoods[0][0]:'';foodRows()",
  "foodSheet(0);fs.cat=CAT.mine;foodList()", 'foodSheet(0);foodDetail(S.myFoods.length?FOODS.length:0)', 'foodSheet(0);newFoodForm(S.myFoods.length?0:null)', "foodSheet(0);setOpen(S.sets[0])", "foodSheet(0);roughForm(S.sets[0]?S.sets[0].items[0].n:'')",
  "foodSheet(0);fs.bulk={text:S.myFoods[0]?S.myFoods[0][0]:'',lines:null};bulkDraw();fs.bulk.lines=parseBulk(fs.bulk.text,0);bulkList()",
  'exSheet()', 'exSheet();exsOpen(S.exSets[0])', "{const e=getDay(TODAY()).foods[0];if(e)editFood(e.id)}", "{const e=getDay(TODAY()).foods.find(x=>x.rough);if(e)editFood(e.id)}", "{const e=getDay(TODAY()).ex[0];if(e)editEx(e.id)}",
  "postSheet('m0')", "{const e=getDay(TODAY()).ex[0];if(e)postSheet('x:'+e.id)}", "{const n=chatsOf(TODAY())[0];if(n)chatSheet(n.id)}", "{const n=diaryNotes(TODAY()).find(n=>n.post);if(n)zoomSheet(n.id)}", 'cardSheet(TODAY())', 'aiSheet()',
  "delRecs(TODAY(),getDay(TODAY()).foods.slice(0,1).map(e=>({key:'foods',id:e.id})))",
];
function visitAll(a, where) {
  for (const code of SCREENS) {
    a.run('if(document.body.classList.contains("open"))closeSheet()');
    for (const e of Object.values(a.els)) e.innerHTML = '';
    a.lastCreated = null;
    try { a.run(code); } catch (e) { throw new Error(`${where} ${code}: ${e.message}`); }
    cleanScreen(a, `${where} ${code.slice(0, 50)}`);
  }
}
/* 1件ずつの全部の場所に、同じ文字を入れた記録(読み込むファイルの形) */
function stateWith(s) {
  const t = h.load().run('TODAY()');
  const v = [100, 5, 5, 10];
  return {
    guide: 1, firstHint: s, pace: s, weights: { [t]: 60 }, goalW: 55, nick: s, pid: s,
    days: { [t]: {
      foods: [{ id: 'a1', n: s, g: 100, m: 0, v }, { id: 'ai2', n: s, g: 100, m: 1, v, rough: true, ai: true }],
      ex: [{ id: 'e1', n: s, mets: null, min: 30, kcal: 100 }],
      notes: [{ id: 'n1', text: s }, { id: 'p1', text: s, post: 'm0', at: '08:00' }, { id: 'c1', text: s, re: 'm0', ai: true, at: '09:00', by: s }, { id: 'c2', text: s, re: 'day', ai: true, by: s }, { id: 'h1', text: s, chat: true, at: '10:00' }, { id: 'p2', text: s, post: 'x:e1', at: '11:00' }],
    } },
    myFoods: [[s, 100, 1, 1, 1]], sets: [{ n: s, items: [{ n: s, g: 10, v }, { n: s, g: 100, v, rough: true }] }], exSets: [{ n: s, items: [{ n: s, mets: null, min: 10, kcal: 10 }] }],
  };
}

for (const [name, s] of [['HTML の形', XSS], ['1万字をこえる文', LONG], ['絵文字', EMOJI], ['右から左の言葉', RTL], ['置き換えの記号', "$& $1 $$ %s {n} {name} \\n"]]) {
  test(`読み込み: 全部の名前と文が${name}でも、どの画面も崩れず、長さの決まりを守る`, () => {
    const a = open();
    importText(a, JSON.stringify(stateWith(s)));
    const lim = a.json('({nameMax:LIMITS.nameMax,textMax:LIMITS.textMax,byMax:LIMITS.byMax,setName:LIMITS.setName})');
    const d = a.json('S.days[TODAY()]');
    assert(d, '読み込めていない');
    for (const e of [...d.foods, ...d.ex]) assert(Array.from(e.n).length <= lim.nameMax, `名前が ${Array.from(e.n).length} 字`);
    for (const e of d.notes) assert(Array.from(e.text).length <= lim.textMax && Array.from(e.by || '').length <= lim.byMax, '文か書いた人が長すぎる');
    assert(a.json('S.sets').every(x => Array.from(x.n).length <= lim.setName), 'セットの名前が長すぎる');
    assert(a.run('Array.from(S.nick).length') <= 20 && !a.run('/[\\u0000-\\u001f]/.test(S.nick)'), 'ニックネーム');
    assert(a.run("S.pid===''||/^[A-Za-z0-9-]{8,40}$/.test(S.pid)"), '人の番号は決まった形だけ');
    if (s.includes('{n}')) {
      // {…} は人が打った字なので、画面に出てよい。逃がし忘れと例外だけ見る
      for (const code of SCREENS) a.run(code);
      return;
    }
    visitAll(a, name);
    for (const out of [a.run('csvText(0)'), a.run('mdText(90)'), a.run('aiText()')]) assert(!/NaN|undefined|\[object /.test(out));
  });
}

test('サーバーから届く: 名前・文・AIのコメントが HTML の形でも、逃がして出す', () => {
  const a = open({ guide: 1 });
  const t = a.run('TODAY()'), s = stateWith(XSS), d = s.days[Object.keys(s.days)[0]];
  const entries = [...d.foods.map(x => ['food', x]), ...d.ex.map(x => ['ex', x]), ...d.notes.map(x => ['note', x])];
  a.run('globalThis').__in = JSON.stringify(entries);
  a.run(`JSON.parse(__in).forEach(([kind,{id,...data}])=>putLocal(id,{day:'${t}',kind,data}))`);
  a.run('globalThis').__set = JSON.stringify({ myFoods: s.myFoods, sets: s.sets, exSets: s.exSets, course: XSS, ref: { sex: XSS }, type: { goal: XSS }, pins: [XSS] });
  a.run('useSettings(JSON.parse(__set),null)');
  visitAll(a, 'サーバー');
});

test('画面の欄: 長い文と HTML の形を打つと、切らずに断る。決まりの長さなら保存して、逃がして出す(食品・運動・日記・雑談・セット)', () => {
  const a = open({ guide: 1 });
  const long = XSS + LONG;
  const put = s => {
    a.run('closeSheet();foodSheet(0)'); a.run('newFoodForm(null)');
    set(a, '#nf-n', s(40)); set(a, '#nf-0', '100'); set(a, '#nf-per', ''); a.click('savefood');
    a.run('closeSheet();foodSheet(0);roughForm()'); set(a, '#rg-n', s(40)); set(a, '#rg-0', '100'); a.click('addrough');
    a.run('closeSheet();exSheet()'); set(a, '#dn', s(40)); set(a, '#dk', '100'); set(a, '#dm', '10'); a.click('adddirect');
    a.run("closeSheet();postSheet('m0')"); set(a, '#ptx', s(400)); a.click('psave');
    a.run('closeSheet();chatSheet()'); set(a, '#ctx', s(400)); a.click('csave');
    a.run("closeSheet();tab='settings';render()"); a.change({ id: 'nick', value: s(20) });
  };
  const count = () => a.json('[S.myFoods.length,(S.days[TODAY()]||{foods:[]}).foods.length,(S.days[TODAY()]||{ex:[]}).ex.length,((S.days[TODAY()]||{}).notes||[]).length,S.nick.length>0]');
  const before = count();
  put(() => long);
  assert.deepStrictEqual(count(), before, '長すぎる入力は何も保存しない');
  put(n => Array.from(long).slice(0, n).join(''));
  a.flush();
  visitAll(a, '欄');
  assert.strictEqual(a.run('S.myFoods.length'), 1);
  const d = a.json('S.days[TODAY()]');
  assert(d.ex.length && d.notes.length >= 2 && a.run('S.nick'), '決まりの長さなら保存する');
  for (const e of [...d.foods, ...d.ex]) assert(Array.from(e.n).length <= 40, `記録の名前が ${Array.from(e.n).length} 字(${e.kcal != null ? '運動' : '食事'})`);
  for (const e of d.notes) assert(Array.from(e.text).length <= 400, '日記の文');
});

test('画面の欄: まとめて入れるに1万字を超える文を入れても、5秒以内で止まらない', () => {
  const a = open({ guide: 1 });
  for (const text of [LONG, '納豆、'.repeat(4000), 'ごはん納豆コーヒー'.repeat(1200), 'と'.repeat(3000), XSS.repeat(100), '1'.repeat(10000)]) {
    a.run('foodSheet(0)');
    a.run('globalThis').__t = text;
    a.run('fs.bulk={text:__t,lines:null};bulkDraw()');
    set(a, '#bulk', text);
    const t0 = Date.now();
    a.click('bulkread');
    const ms = Date.now() - t0;
    assert(ms < 5000, `${text.slice(0, 8)}…(${text.length}字) の読み取りに ${ms}ms`);
    cleanScreen(a, 'まとめて');
    a.run('closeSheet()');
  }
});

/* 量の欄に打てる、おかしい数。貼り付けと、パソコンのキーボードでは何でも入る */
const BIG = ['0', '-1', 'abc', '', '1e999', 'Infinity', '99999999', '1e308', '１０００００００'];
function assertFinite(a, where) {
  const bad = a.run(`(()=>{const out=[];const walk=(v,p)=>{if(typeof v==='number'&&!Number.isFinite(v))out.push(p+'='+v);else if(v&&typeof v==='object')Object.keys(v).forEach(k=>walk(v[k],p+'.'+k))};walk(S,'S');return out.slice(0,3).join()})()`);
  assert.strictEqual(bad, '', `${where}: ${bad}`);
}
test('数: 食品の量(g)は、受けつける幅(5000gまで)の外を入れない', () => {
  for (const x of BIG) {
    const a = open({ guide: 1 });
    a.run('foodSheet(0);foodDetail(0)'); set(a, '#g', x); a.click('addfood');
    const g = a.json('(S.days[TODAY()]||{foods:[]}).foods.map(e=>e.g)');
    assert(g.every(v => v > 0 && v <= 5000), `「${x}」で ${g} g が入る`);
    assertFinite(a, x); a.run('closeSheet()'); visitAll(a, `量 ${x}`);
    a.run("if(document.body.classList.contains('open'))closeSheet();food(0,ideal(),{id:'q1',g:100})");
    a.run("editFood('q1')"); set(a, '#g', x); a.click('upfood');
    const g2 = a.run("findRec('foods','q1')?findRec('foods','q1').g:100");
    assert(g2 > 0 && g2 <= 5000, `直す画面で「${x}」が ${g2} g になる`);
  }
});
test('数: 運動の時間とカロリーは、ありえない値を入れない', () => {
  for (const x of BIG) {
    const a = open({ guide: 1 });
    a.run('exSheet();exDetail(0)'); set(a, '#min', x); a.click('addex');
    a.run('closeSheet();exSheet()'); set(a, '#dk', x); set(a, '#dm', x); a.click('adddirect');
    a.run('closeSheet();exSheet()'); set(a, '#dk', '100'); set(a, '#dm', x); set(a, '#dn', 'a'); a.click('adddirect');
    for (const e of a.json('(S.days[TODAY()]||{ex:[]}).ex')) {
      assert(e.kcal >= 0 && e.kcal < 10000 && (e.min == null || (e.min > 0 && e.min <= 1440)), `「${x}」で ${e.min}分 ${e.kcal}kcal が入る`);
    }
    assertFinite(a, x); a.run('closeSheet()'); visitAll(a, `運動 ${x}`);
  }
});
test('数: 目標・目安・体重・予定・ざっくり・自分の食品の欄', () => {
  for (const x of BIG) {
    const a = open({ guide: 1 });
    a.run('foodSheet(0);foodDetail(0)'); set(a, '#g', '100'); a.click('addfood'); a.run('closeSheet()');
    const change = (id, value, dataset) => a.change({ id, value, dataset: dataset || {} });
    for (const id of ['kc', 'xg', 'wt', 'w', 'gw', 'gdw']) change(id, x);
    for (const i of [0, 1, 13]) for (const j of [0, 1]) change('', x, { t: String(i), j: String(j) });
    a.run('planSheet()'); set(a, '#plankc', x); a.click('saveplan'); a.run('closeSheet()');
    a.run('foodSheet(0);roughForm()'); set(a, '#rg-0', x); a.click('addrough'); a.run('closeSheet()');
    a.run('foodSheet(0);newFoodForm(null)'); set(a, '#nf-n', 'x'); set(a, '#nf-0', x); set(a, '#nf-per', ''); a.click('savefood'); a.run('closeSheet()');
    a.run('foodSheet(0);newFoodForm(null)'); set(a, '#nf-n', 'y'); set(a, '#nf-0', '100'); set(a, '#nf-per', x); a.click('savefood'); a.run('closeSheet()');
    assertFinite(a, `「${x}」`);
    visitAll(a, `欄に ${x}`);
  }
});
test('数: とても小さい1食の重さと大きい値で、自分の食品が無限大にならない', () => {
  const a = open({ guide: 1 });
  a.run('foodSheet(0);newFoodForm(null)'); set(a, '#nf-n', 'z'); set(a, '#nf-0', '1e307'); set(a, '#nf-per', '0.001'); a.click('savefood');
  assertFinite(a, '1食 0.001g');
});
test('数: AIの答えに大きすぎる数があっても、無限大にならない', () => {
  const a = open({ guide: 1 });
  a.run('aiSheet()'); set(a, '#aiin', '{"foods":[{"name":"x","g":1,"kcal":100,"p":1e308,"f":"1e999"}],"ex":[{"name":"y","kcal":100,"min":1e308}]}');
  a.click('aiparse'); a.click('aiadd');
  assertFinite(a, 'AI');
  visitAll(a, 'AI の大きい数');
});

test('日付: ずっと前・先の日や、無い日付のファイルを読み込んでも崩れない', () => {
  const a = open();
  const keys = ['0001-01-01', '1900-01-01', '1970-01-01', '2999-12-31', '9999-12-31', '2026-13-45', '2026-02-30'];
  const rec = { foods: [{ id: 'z1', n: '卵', g: 50, m: 0, v: [100] }], ex: [] };
  importText(a, JSON.stringify({
    guide: 1, goalW: 50,
    days: Object.fromEntries(keys.map((k, i) => [k, { foods: [{ ...rec.foods[0], id: 'z' + i }], ex: [] }])),
    weights: Object.fromEntries(keys.map(k => [k, 60])), hk: Object.fromEntries(keys.map(k => [k, { steps: 100, kcal: 100 }])),
  }));
  const bad = a.json('[...Object.keys(S.days),...Object.keys(S.weights),...Object.keys(S.hk)].filter(k=>shift(k,0)!==k)');
  visitAll(a, '日付');
  for (const code of ["cur='9999-12-31';tab='today';render()", "cur='1900-01-01';render()", 'mdText(0)', 'csvText(0)']) { a.run(code); cleanScreen(a, code); }
  assert.deepStrictEqual(bad, [], '無い日付が残る');
});
test('読み込み: 設定の数がおかしいファイルで、固まらない・おかしな目安にならない', () => {
  const a = open({ guide: 1 });
  a.run('food(0,ideal(),{m:0})');
  const base = a.json('S');
  // 直す前は span の数だけ日をさかのぼり、画面が固まった。描く前に値を確かめる
  a.run('render=()=>{}');
  importText(a, JSON.stringify({ ...base, span: 100000000, kcal: -5000, exGoal: -1, weight: -3 }));
  const s = a.json('({span:S.span,kcal:S.kcal,exGoal:S.exGoal,weight:S.weight})');
  assert([1, 2, 3, 7].includes(s.span) && s.kcal >= 800 && s.kcal <= 5000 && s.exGoal >= 0 && s.exGoal <= 5000 && s.weight >= 20 && s.weight <= 300, JSON.stringify(s));
});
test('読み込み: 壊れたファイルは断って、いまの記録を変えない', () => {
  const a = open({ guide: 1 });
  a.run('food(0,ideal(),{m:0});save()');
  const before = a.run('JSON.stringify(S)');
  for (const text of ['', '{', 'null', '[]', '{}', '"x"', '{"days":[]}', '{"days":null}', '{"days":"x"}', 'こんにちは', '{"days":{}', '﻿{"days":{}}x']) {
    const n = a.alerts.length;
    importText(a, text);
    assert.strictEqual(a.run('JSON.stringify(S)'), before, `「${text}」で記録が変わる`);
    assert(a.alerts.length > n, `「${text}」で知らせが出ない`);
  }
});
test('読み込み: 形のおかしい中身でも開ける', () => {
  const a = open();
  for (const o of [{ days: {}, sets: 'x', myFoods: [1, [null], ['a']], exSets: [null, { n: 1, items: 'x' }], my: { 0: 'x', 99: [1, 2] }, pins: [999, -1, 'x'], weights: 'x', hk: 5, custom: 'x', type: 3, ref: 'x', course: {} },
    { days: { '2026-01-01': null, '2026-01-02': { foods: 'x', ex: [null, 1, 'x'], notes: {} } } },
    { days: { '2026-03-15': { foods: [{}], ex: [{}], notes: [{}] } } }]) {
    importText(a, JSON.stringify(o));
    visitAll(a, JSON.stringify(o).slice(0, 40));
  }
});

test('保存がいっぱい: 止まらず、画面に出し続け、空けば消える', () => {
  const a = open({ guide: 1 });
  const ls = a.run('localStorage'), real = ls.setItem;
  ls.setItem = () => { throw new Error('QuotaExceededError'); };
  a.run('foodSheet(0);foodDetail(0)'); set(a, '#g', '100'); a.click('addfood'); a.run('closeSheet()');
  assert.strictEqual(a.run('unsaved'), true);
  assert.strictEqual(a.run('S.days[TODAY()].foods.length'), 1, '画面の記録は残る');
  assert(a.view().includes('role="status"'), '知らせの行が出ない');
  visitAll(a, '保存できない');
  ls.setItem = real;
  a.run("if(document.body.classList.contains('open'))closeSheet();save()");
  assert.strictEqual(a.run('unsaved'), false);
});

/* 端末の保存がこわれている(流れの図.md の 8) */
const parkedOf = a => Object.entries(a.store).filter(([k]) => k.startsWith('karada.v1.broken-')).map(([, v]) => v);
test('保存がこわれている: 途中で切れた中身は、消さずに別の名前で残し、開けて、1回だけ知らせる', () => {
  const src = open(); importText(src, JSON.stringify(stateWith('卵')));
  const full = src.store['karada.v1'], bad = full.slice(0, full.length >> 1);
  const a = open(bad);
  assert.deepStrictEqual(parkedOf(a), [bad], '元の中身が残っていない');
  a.run('brokenSay()');
  assert.strictEqual(a.alerts.length + a.files.length, 1, '知らせは1つ');
  assert.strictEqual(a.files[0], bad, '元の中身を書き出せる');
  a.run('S.guide=1'); visitAll(a, '途中切れ');
  a.run("food(0,ideal());save()");
  const b = open(a.store['karada.v1']);
  b.run('brokenSay()');
  assert.strictEqual(b.files.length + b.alerts.length, 0, '次に開いたときは知らせない');
  assert.strictEqual(b.run('S.days[TODAY()].foods.length'), 1);
});
test('保存がこわれている: 1か所だけ形がちがうときは、ほかの記録を使って開く', () => {
  const src = open(); importText(src, JSON.stringify(stateWith('卵')));
  const good = JSON.parse(src.store['karada.v1']), t = src.run('TODAY()');
  const broke = JSON.stringify({ ...good, days: { ...good.days, '2026-03-01': null } });
  const a = open(broke);
  assert.deepStrictEqual(parkedOf(a), [broke]);
  assert.deepStrictEqual(a.json(`S.days['${t}']`), good.days[t], 'こわれていない日は、そのまま');
  assert.deepStrictEqual(a.json('S.myFoods'), good.myFoods);
  assert.deepStrictEqual(JSON.parse(a.store['karada.v1']).days[t], good.days[t], '読めた分は、すぐ端末に保存する');
  assert.deepStrictEqual(parkedOf(open(JSON.stringify(good))), [], 'こわれていない保存には、さわらない');
});
test('保存がこわれている: どの項目がどんな形でも、開けて、どの画面も止まらない', () => {
  const src = open(); importText(src, JSON.stringify(stateWith('卵')));
  const good = JSON.parse(src.store['karada.v1']), t = src.run('TODAY()'), odd = [null, 5, 'x', true, [], {}, [null], [5], [{}], { a: null }, { a: 5 }];
  const states = ['null', '5', '"x"', '[]', '[1]', '{'].concat(odd.map(v => JSON.stringify({ ...good, days: { ...good.days, [t]: v } })));
  for (const k of src.json('Object.keys(SETTINGS)')) for (const v of odd) states.push(JSON.stringify({ ...good, [k]: v }));
  for (const k of ['foods', 'ex', 'notes']) for (const v of odd) states.push(JSON.stringify({ ...good, days: { [t]: { ...good.days[t], [k]: v } } }));
  for (const st of states) {
    let a; try { a = open(st); a.run('S.guide=1'); } catch (e) { throw new Error(`開けない ${e.message}: ${st.slice(0, 60)}`); }
    for (const code of SCREENS.slice(0, 8)) try { a.run(code); } catch (e) { const g = JSON.parse(st); throw new Error(`${code} ${e.message}: ${Object.keys(good).filter(k => JSON.stringify(g[k]) !== JSON.stringify(good[k])).map(k => k + '=' + JSON.stringify(g[k]).slice(0, 80))}`); }
  }
});
test('保存がこわれている: 別の名前に移せないときは、元の場所の中身に上書きしない', () => {
  const store = { 'karada.v1': '{"days":{"2026' };
  const a = open({ guide: 1 }), g = a.run('globalThis');
  g.__s = store;
  a.run("localStorage.getItem=k=>k in __s?__s[k]:null;localStorage.removeItem=k=>{delete __s[k]};localStorage.setItem=(k,v)=>{if(k.includes('.broken-'))throw new Error('QuotaExceededError');__s[k]=String(v)}");
  a.run('readStored(KEY,okState);food(0,ideal());save()');
  assert.strictEqual(store['karada.v1'], '{"days":{"2026');
  assert.strictEqual(a.run('unsaved'), true, '保存できていないことを出す');
});

test('画像カード: 長い名前と文でも、字が画像の幅からはみ出さない', () => {
  const a = open();
  const wide = 'W'.repeat(80) + 'あ'.repeat(80);
  importText(a, JSON.stringify(stateWith(wide)));
  a.run('globalThis').__measure = (s, size) => Array.from(s).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 0.62 : 1) * size, 0);
  const out = a.json("(()=>{const d=cardData(TODAY(),{weight:true,nums:true,photo:false,words:true});return cardLayout(d,__measure,0).ops.filter(o=>o.op==='text').filter(o=>{const w=__measure(o.t,o.size);return o.right?o.x-w<0||o.x>CW:o.x+w>CW||o.x<0}).map(o=>o.t.slice(0,20))})()");
  assert.deepStrictEqual(out, []);
});

test('みんなの日記: 公開用の名前・ひとこと・裏側の返事が、長い文や HTML の形でも、切らずに断るか、逃がして出す', () => {
  const a = open({ guide: 1, snsTry: true });
  const call = (fn, args) => a.run(`(()=>{try{return JSON.stringify(snsMock.call(${JSON.stringify(fn)},${JSON.stringify(args)}))}catch(e){return e.message}})()`);
  // 名前:長い・空・制御文字だけは、参加できない(切って入れない)
  for (const bad of [XSS + LONG, '', '\u0000\u0007', ' '.repeat(30), EMOJI]) assert.strictEqual(call('sn_join', { p_name: bad, p_agree: true }), 'bad_name', JSON.stringify(bad).slice(0, 30));
  a.run("tab='sns';render()"); a.click('snsstep', { v: '1' }); a.input({ id: 'snsname', value: XSS + LONG }); a.click('snsstep', { v: '2' });
  assert.strictEqual(a.run('snsV.step'), 1, '長い名前では、次へ進まない');
  const name = Array.from(XSS).slice(0, 20).join('');
  a.run(`snsTook('sn_join',snsMock.call('sn_join',{p_name:${JSON.stringify(name)},p_agree:true}))`);
  assert(a.run('snsMember()') && Array.from(a.run('SNSME.name')).length <= 20);
  // 自己紹介:81字は断る。決まりの長さなら、HTML の形でも逃がして出す
  assert.strictEqual(call('sn_bio', { p_bio: XSS + LONG }), 'bad_bio');
  a.run(`snsTook('sn_bio',snsMock.call('sn_bio',{p_bio:${JSON.stringify(Array.from(XSS + RTL).slice(0, 80).join(''))}}))`);
  assert(a.run('SNSME.bio').length > 0);
  // ひとこと:出す日記は、1回80字まで。こえたら保存しない。決まりの長さなら、逃がして出す
  a.run("tab='today';render();postSheet('m0')"); a.click('pubsel', { v: 'flow' }); set(a, '#ptx', Array.from(XSS + LONG).slice(0, 81).join('')); a.click('psave');
  assert.strictEqual(a.run("postOf(TODAY(),'m0')"), undefined, '81字は出せない(切って保存しない)');
  set(a, '#ptx', Array.from(XSS + RTL).slice(0, 80).join('')); a.click('psave');
  assert.strictEqual(a.run("postOf(TODAY(),'m0').pub"), 'flow');
  a.run('closeSheet();chatSheet()'); a.click('pubsel', { v: 'page' }); set(a, '#ctx', Array.from(EMOJI).slice(0, 80).join('')); a.click('csave');
  // 読んだ返事を画面に入れて(裏側は同期で呼べる)、全部の画面を開く
  const show = where => {
    for (const code of ["snsV.who='';snsV.page=null;snsV.items=snsMock.call('sn_flow',{p_tab:'all',p_same:false,p_next:null}).items;tab='sns';render()",
      "snsV.who=SNSME.who;snsV.page=snsMock.call('sn_page',{p_who:null,p_next:null});render()", "snsV.who='demo-mame';snsV.page=snsMock.call('sn_page',{p_who:'demo-mame',p_next:null});render()",
      "{const e=snsV.page.items[0];snsMenuSheet(e.who,e.id);snsWhy('ad')}", "snsS={name:SNSME.name,bio:SNSME.bio,...snsMock.call('sn_people',{})};snsSetDraw()", "{const e=snsV.page.items[0];snsZoom(e.who,e.id)}",
      "snsV.who='';snsV.page=null;snsV.gone[snsKey(snsV.items[0].who,snsV.items[0].id)]='block';render()", "tab='today';cur=TODAY();render()", "postSheet('m0')"]) {
      a.run('if(document.body.classList.contains("open"))closeSheet()');
      for (const e of Object.values(a.els)) e.innerHTML = '';
      a.run(code); cleanScreen(a, `${where} ${code.slice(0, 40)}`);
    }
  };
  show('自分の文'); a.run("closeSheet();tab='today';render()"); assert(a.$('#view').innerHTML.includes('pubtag'), '出した日記に、公開中の印');
  // 裏側が、意地悪な名前と文を返した時(本物のサーバーに替えた後も、画面は逃がして出す)
  a.run(`{const send=snsMock.call;snsMock.call=(fn,args,as)=>{const r=send(fn,args,as),bad=${JSON.stringify(XSS)};
    const fix=e=>Object.assign(e,{name:bad,text:bad+'\\n'+bad,ats:['<xss>','<xss>'],at:bad,names:[bad,bad],type:{goal:bad,pace:bad,tags:[bad]},slot:bad,photo:'https://x.test/"onxss="1'});
    if(r&&Array.isArray(r.items))r.items.forEach(fix);if(r&&r.person)Object.assign(r.person,{name:bad,bio:bad+'\\n'+bad,type:{goal:bad}});
    for(const k of ['follows','blocks','mutes'])if(r&&r[k])r[k].forEach(p=>{p.name=bad});return r}}`);
  call('sn_follow', { p_who: 'demo-mame' }); call('sn_mute', { p_who: 'demo-kome' }); call('sn_block', { p_who: 'demo-niku' });
  show('裏側の返事');
});

let pass = 0, failed = 0;
// node tests/hostile.js 1/4 で、4つに分けた1つめだけ(4つを同時に回せば、全部を見たことになる)。数字/数字 でなければ、名前の一部で選ぶ
const only = process.argv[2], cutBy = /^(\d+)\/(\d+)$/.exec(only || '');
for (const [i, [name, fn]] of cases.entries()) {
  if (cutBy ? i % +cutBy[2] !== +cutBy[1] - 1 : only && !name.includes(only)) continue;
  try { fn(); console.log('ok   ' + name); pass++; }
  catch (e) { console.log('NG   ' + name + '\n     ' + String(e.message).split('\n')[0].slice(0, 300)); failed++; }
}
console.log(`\n${pass} passed, ${failed} failed(${h.htmlFile})`);
process.exit(failed ? 1 : 0);
