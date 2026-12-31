#!/usr/bin/env node
/* データのつじつまの点検(継ぎ足しで、ずれていないか)。
   node tests/run.js と node tools/build_foods.js --check が見ている所は、ここでは見ない
   (言葉の鍵の欠け・余り、表と index.html の一致、番号の控え、言いかえの行き先、栄養素の並び)。
   ここで見るのは:
   ・受け口(server/mcp.ts)を偽のサーバーの上で実際に動かし、AI が書いた記録をアプリが変えずに読めるか、
     アプリの記録を受け口が同じ合計で読めるか
   ・資料に書いた数と場所が、いまもそのとおりか
   ・ホーム画面とオフラインの控えが指すファイルがあるか
   ・食品の表の、同じ物らしい行と、ありえなさそうな値(一覧にするだけ。直さない)
   node tests/consistency.js          … 食い違いがあれば終了コード1
   node tests/consistency.js --list   … 一覧にするだけの分も全部出す
   何も書きかえない。通信しない。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const { makeHarness } = require('./harness.js');
const build = require('../tools/build_foods.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const h = makeHarness();
const errors = [], notes = [];
const err = (area, msg) => errors.push(`[${area}] ${msg}`);
const note = (area, msg) => notes.push(`[${area}] ${msg}`);
const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x));

/* ===== アプリ ↔ 受け口 ===== */
async function contract() {
  if (!Module.stripTypeScriptTypes) return note('受け口', 'この node では mcp.ts を動かせません(node 22.13 以上)');
  const app = h.load({ guide: 1 });
  // アプリの時計(固定)に合わせる。受け口は日本時間の今日を使う
  const NOWMS = h.getNow();
  const store = new Map();
  let settings = {}, handler = null, pulls = 0, broken = null, failAt = 0, skew = 0, foodsUp = false, foodsGot = 0;   // skew: 時計を進める分。foodsUp: 食品の表(foods-ai.json)が取れるか   // broken: 読むときに起こす失敗('net'=つながらない、500=サーバーの失敗、'off'=鍵が切られた)
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(NOWMS + skew); } static now() { return NOWMS + skew; } }
  const reply = x => Promise.resolve(new Response(JSON.stringify(x)));
  const ctx = vm.createContext({
    console, Date: D, URL, Response, Request, AbortSignal, crypto: require('crypto').webcrypto,
    Deno: { env: { get: () => 'x' }, serve: f => { handler = f; } },
    fetch: (url, init) => {
      // 食品の表は、公開サイトでなく手元のファイルを読ませる(通信しない)
      if (url.endsWith('/foods-ai.json')) { foodsGot++; return foodsUp ? Promise.resolve(new Response(read('foods-ai.json'))) : foodsGot % 2 ? Promise.reject(new TypeError('net')) : Promise.resolve(new Response('<html>', { status: 404 })); }
      const fn = url.split('/rpc/')[1], a = JSON.parse(init.body);
      if (fn === '_kr_ai_put' && failAt && --failAt === 0) return Promise.resolve(new Response('{}', { status: 500 }));
      if (fn === '_kr_ai_put') { store.set(a.p_id, { id: a.p_id, day: a.p_day, kind: a.p_kind, data: a.p_data }); return reply({}); }
      if (fn === '_kr_ai_pull') { pulls++; if (broken === 'net') return Promise.reject(new TypeError('net')); if (broken === 500) return Promise.resolve(new Response('<html>', { status: 500 })); if (broken === 'off') return reply(null); }
      if (fn === '_kr_ai_pull') return reply({ entries: [...store.values()], settings });
      return reply(null);
    },
  });
  new vm.Script(Module.stripTypeScriptTypes(read('server/mcp.ts')), { filename: 'server/mcp.ts' }).runInContext(ctx);
  const KEY = 'a'.repeat(48);
  const call = async (name, args) => {
    const res = await handler(new Request(`https://example.invalid/mcp/${KEY}`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }));
    const j = await res.json(), r = j.result;
    if (!r || r.isError) throw new Error(`${name}: ${r ? r.content[0].text : JSON.stringify(j.error)}`);
    return JSON.parse(r.content[0].text);
  };
  const post = async (body, tail = '') => { const res = await handler(new Request(`https://example.invalid/mcp/${KEY}${tail}`, { method: 'POST', body: JSON.stringify(body) })); return { status: res.status, body: await res.json().catch(() => null) }; };
  // 鍵を認証の欄で渡す(Muse など)。住所に鍵があるときは、そちらだけを見る
  {
    const ask = async (url, headers) => (await handler(new Request('https://example.invalid' + url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) }))).status;
    for (const [url, headers, want] of [['/mcp', { authorization: 'Bearer ' + KEY }, 200], ['/mcp', { authorization: 'bearer ' + KEY }, 200], ['/mcp', { 'x-api-key': KEY }, 200], ['/mcp', {}, 401], ['/mcp', { authorization: 'Bearer xyz' }, 401], ['/mcp', { authorization: 'Basic ' + KEY }, 401], ['/mcp/' + KEY, {}, 200], ['/mcp/xyz', { authorization: 'Bearer ' + KEY }, 404]]) {
      const got = await ask(url, headers); if (got !== want) err('受け口', `認証の欄: ${url.replace(KEY, '<鍵>')} ${Object.keys(headers)} は ${want} のはずが ${got}`);
    }
  }
  const today = app.run('TODAY()');
  const long = '長'.repeat(60) + '🍣';
  await call('add_food', { date: today, items: [{ meal: 'lunch', name: long, g: 250, kcal: 600, p: 30, f: 20, c: 70 }, { name: '量の無い品', kcal: 100 }] });
  await call('add_exercise', { date: today, items: [{ name: long, minutes: 40, kcal: 220 }] });
  await call('set_weight', { date: today, kg: 66.66 });
  await call('leave_note', { date: today, text: 'めも'.repeat(200) });
  const memo = [...store.values()].find(e => e.kind === 'note' && e.data.ai && !e.data.re);
  await call('leave_note', { text: '返事です', by: 'Muse', reply_to: memo.id });
  if (![...store.values()].some(e => e.data.to === memo.id && e.data.by === 'Muse' && e.day === today)) err('受け口', '伝言への返事が、元の伝言につながりません');
  store.set('mine1', { ...memo, id: 'mine1', data: { text: '鶏肉がない', me: true, to: memo.id, at: '23:59' } });
  { const r = await call('get_records', { days: 1 }), s = JSON.stringify(r), W = 'unanswered_messages';
    if (!s.includes(W) || !s.includes('鶏肉がない')) err('受け口', '返事待ちの伝言が、AI に渡りません'); }
  const ex = [...store.values()].find(e => e.kind === 'ex');
  await call('add_comment', { date: today, about: 'lunch', text: '😀'.repeat(400), by: 'あ'.repeat(30) });
  await call('add_comment', { date: today, about: 'exercise', exercise_id: ex.id, text: 'いいね' });
  // AI が書いた形を、アプリが取りこんでも中身が変わらない
  for (const e of store.values()) {
    app.run('globalThis').__e = JSON.stringify(e);
    app.run('{const e=JSON.parse(__e);putLocal(e.id,e)}');
    const back = app.json('localEntries()')[e.id];
    if (!back) { err('受け口', `AI が書いた ${e.kind} が、アプリに入りません: ${JSON.stringify(e).slice(0, 100)}`); continue; }
    if (canon(back.data) !== canon(e.data)) err('受け口', `AI が書いた ${e.kind} を、アプリが変えて読みます: 受け口 ${canon(e.data).slice(0, 120)} / アプリ ${canon(back.data).slice(0, 120)}`);
  }
  // アプリの記録と設定を、受け口が同じ合計で読む
  const mix = h.load({ guide: 1 });
  mix.run(h.mixed(20));
  mix.run("S.exRate=50;S.type=cleanType({goal:'keep'})");
  store.clear();
  for (const [id, e] of Object.entries(mix.json('localEntries()'))) store.set(id, { id, ...e });
  settings = mix.json('settingsOut()');
  const got = await call('get_records', { days: 14 });
  for (const d of got.days) {
    if (!d.eaten_total) continue;
    const x = mix.json(`totals(getDay('${d.date}'))`);
    const kcal = Math.round(x.t[0] * 10) / 10;
    if (Math.abs(kcal - d.eaten_total.kcal) > 0.11) err('受け口', `${d.date} の合計カロリーが違います: アプリ ${kcal} / 受け口 ${d.eaten_total.kcal}`);
    if (x.ex !== d.burned_by_exercise_kcal) err('受け口', `${d.date} の運動が違います: アプリ ${x.ex} / 受け口 ${d.burned_by_exercise_kcal}`);
  }
  const T = mix.json('targets()');
  if (got.daily_targets.kcal.min !== T[0][0] || got.daily_targets.kcal.max !== T[0][1]) err('受け口', '目標カロリーが違います');
  await foodList({ store, call, app, setFoods: v => { foodsUp = v; }, foodsGot: () => foodsGot, wait: ms => { skew += ms; } }); skew = 0;
  await requests({ store, call, failPut: n => { failAt = n; } });
  await edits({ store, call, setSettings: v => { settings = v; }, failPut: n => { failAt = n; } });
  await missing({ store, call, setSettings: v => { settings = v; }, failPut: n => { failAt = n; } });
  await gate({ store, post, call, setSettings: v => { settings = v; }, setBroken: v => { broken = v; }, pullsOf: () => pulls });
}

/* AI も、食品の表からさがして入れる(流れの図.md の 6-A):search_foods で候補 → add_food に food_id と g → 表の名前と数字が入る。表が取れない時・番号が無い時は、何も書かない */
const FOODWORDS = ['食パン', '卵', '納豆', 'ごはん', 'ローストビーフ', 'きんぴら', '味噌汁', 'サニーレタス', 'コーヒー', '牛乳', 'バナナ', '鮭', '鶏むね', '豆腐', 'ヨーグルト', 'りんご', 'みかん', 'うどん', 'そば', 'カレーライス', 'ラーメン', '餃子', 'キャベツ', 'トマト', 'ブロッコリー', 'チーズ', 'おにぎり', 'さば', 'バター', 'ビール'];
async function foodList({ store, call, app, setFoods, foodsGot, wait }) {
  const want = (ok, msg) => { if (!ok) err('食品をさがす', msg); }, today = app.run('TODAY()');
  const no = async (name, args, re, msg) => { const n = store.size; let e = ''; try { await call(name, args); } catch (x) { e = x.message; } want(re.test(e) && store.size === n, `${msg}: ${e || '通ってしまいました'}${store.size === n ? '' : '(記録が書かれた)'}`); };
  store.clear();
  // 表が1回も取れていない時:さがすと見積もりの案内。food_id 付きは断る。見積もりは入る
  let r = await call('search_foods', { queries: ['ローストビーフ'] });
  want(r.food_list_available === false && !r.results && /Estimate/.test(r.note) && /protein/.test(r.note), `表が取れない時の案内が違います: ${canon(r)}`);
  await no('add_food', { date: today, items: [{ meal: 'breakfast', name: '見積もりの品', kcal: 100 }, { meal: 'breakfast', food_id: 'jp-0461', g: 70 }] }, /cannot be read/, '表が取れない時の food_id');
  await call('add_food', { date: today, items: [{ meal: 'breakfast', name: '見積もりの品', g: 80, kcal: 100, p: 5, f: 3, c: 12, salt: 0.5 }] }); want(store.size === 1, '表が取れない時に、見積もりが入りません');
  await no('search_foods', { queries: [] }, /Give 1 to 20/, '言葉なし'); await no('search_foods', {}, /Give 1 to 20/, '言葉なし');
  // 表が取れる時
  setFoods(true); store.clear();
  r = await call('search_foods', { queries: ['ローストビーフ', 'きんぴら', 'なめこ 味噌汁', 'ろーすとびーふ', 'ﾛｰｽﾄﾋﾞｰﾌ', 'このよにないたべもの', ' '] });
  const ids = i => r.results[i].candidates.map(c => c.food_id), F = app.json('FOODS'), FID = app.json('FID'), U = app.json('UNIT'), NOWT = app.json('NOWT'), kc = app.run('IX.kcal+FV'), row = id => F[FID.indexOf(id)];
  want(r.food_list_available === true && r.results.length === 7 && r.results.every(x => x.candidates.length <= 5), `候補の形が違います: ${canon(r).slice(0, 300)}`);
  [['jp-0461', 0], ['jp-0425', 1], ['jp-0968', 2], ['jp-0461', 3], ['jp-0461', 4]].forEach(([id, i]) => want(ids(i).includes(id), `「${r.results[i].query}」の候補に ${id} がありません: ${ids(i)}`));
  want(ids(0)[0] === 'jp-0461' && !ids(5).length && !ids(6).length, `ぴったり同じ名前が1番目でない、または、無い言葉に候補が出ます: ${ids(0)} / ${ids(5)}`);
  for (const x of r.results) for (const c of x.candidates) {
    const f = row(c.food_id), u = U[c.food_id];
    want(f && c.name === f[0] && c.kcal_per_100g === f[kc] && canon(c.serving) === canon(u ? { amount: u[0], g: u[1] } : undefined) && !!c.weight_not_published === NOWT.includes(c.food_id), `候補がアプリの表と違います: ${canon(c)}`);
  }
  // 表の数と中身が、アプリの食品(ふつうの食品+会社の商品)と同じ
  const J = JSON.parse(read('foods-ai.json')), N = app.json('N').map(n => n[0]), FVn = app.run('FV');
  want(J.f.length === F.length && canon(J.k) === canon(N), `foods-ai.json の食品の数か栄養素の並びが、アプリと違います: ${J.f.length} / ${F.length}`);
  // アプリは開く時に、炭水化物・糖質・食物繊維を埋める(fillCarb)。表の生の値に同じ事をして比べる
  const fill = v => app.json(`fillCarb(${JSON.stringify(v)})`), raw = x => N.map((k, j) => { const v = x[5].split(',')[j]; return v === undefined || v === '' ? null : +v; }), CB = app.json('CARB'), cut = f => f.slice(FVn, FVn + N.length).map(v => v ?? null);
  const badRow = J.f.findIndex((x, i) => { if (x[0] !== FID[i] || x[1] !== F[i][0]) return true; const a = raw(x), b = cut(F[i]); return a.some((v, j) => !CB.includes(j) && v !== b[j]) || ((i % 97 === 0 || x[0] === 'jp-0461') && canon(fill(a).map(v => v ?? null)) !== canon(b)); });
  want(J.co === app.run('FROM[1]'), `会社の商品が始まる位置が、アプリと違います: ${J.co}`);
  want(badRow < 0, `foods-ai.json の ${badRow + 1} 番目の食品が、アプリと違います: ${canon(J.f[Math.max(0, badRow)]).slice(0, 120)}`);
  // 番号と量で入れる:表の名前・番号・100g あたりの37個が入り、アプリが変えずに読む
  r = await call('add_food', { date: today, items: [{ meal: 'breakfast', food_id: 'jp-0461', g: 70, name: 'ローストビーフ(約70g)', kcal: 1 }, { meal: 'breakfast', name: 'カロリーだけの品', kcal: 100 }, { meal: 'lunch', name: '見積もりの品', g: 50, kcal: 80, p: 4, f: 2, sug: 9, fib: 1 }] });
  const rec = [...store.values()].find(e => e.data.fid === 'jp-0461'), beef = row('jp-0461');
  want(rec && rec.kind === 'food' && rec.day === today && canon(rec.data) === canon({ n: beef[0], g: 70, m: 0, v: beef.slice(FVn, FVn + N.length).map(v => v ?? null), fid: 'jp-0461' }), `番号で入れた記録が、アプリが食品を入れた時の形と違います: ${canon(rec && rec.data).slice(0, 200)}`);
  want(rec && rec.data.v.length === 37 && rec.data.v[N.indexOf('p')] > 0, 'たんぱく質が入っていません');
  want(canon(r.saved.map(x => [x.name, x.kcal, x.source, x.saved_without])) === canon([[beef[0], Math.round(beef[kc] * 0.7), 'food_list', undefined], ['カロリーだけの品', 100, 'your_estimate', ['protein', 'fat', 'carbohydrate']], ['見積もりの品', 80, 'your_estimate', undefined]]), `返事が違います: ${canon(r.saved)}`);
  want(/protein, fat, carbohydrate: カロリーだけの品\./.test(r.missing_nutrients || ''), `空の栄養素を伝えていません: ${r.missing_nutrients}`);
  for (const e of store.values()) { app.run('globalThis').__e = JSON.stringify(e); app.run('{const e=JSON.parse(__e);delLocals(new Set([e.id]));putLocal(e.id,e)}'); want(canon((app.json('localEntries()')[e.id] || {}).data) === canon(e.data), `アプリが変えて読みます: ${canon(e.data).slice(0, 120)}`); }
  { const d = (await call('get_records', { days: 1 })).days[0], f = d.foods.find(x => x.name === beef[0]); want(f && f.kcal === Math.round(beef[kc] * 0.7) && d.some_foods_lack_values_for.includes('p'), `読み直した記録が違います: ${canon(d.foods)}`); }
  r = await call('add_food', { date: today, items: [{ meal: 'dinner', name: '全部ある品', kcal: 80, p: 4, f: 2, c: 10 }] }); want(!r.missing_nutrients, '空が無いのに、空と伝えています');
  // 断る時は、その回は何も書かない(1品でも)
  const ok1 = { meal: 'dinner', food_id: 'jp-0425', g: 60 };
  await no('add_food', { date: today, items: [ok1, { meal: 'dinner', food_id: 'jp-0000', g: 50 }] }, /not in the food list.*search_foods/, '表に無い番号');
  await no('add_food', { date: today, items: [ok1, { meal: 'dinner', food_id: 5, g: 50 }] }, /not in the food list/, '番号が文字でない');
  await no('add_food', { date: today, items: [ok1, { meal: 'dinner', food_id: 'jp-0461' }] }, /needs g/, '量なし');
  await no('add_food', { date: today, items: [ok1, { meal: 'dinner', food_id: 'jp-0461', g: 6000 }] }, /needs g/, '量が多すぎ');
  await no('add_food', { date: today, items: [ok1, { meal: 'dinner', g: 50 }] }, /either food_id and g/, '名前もカロリーも番号も無い');
  // 重さが公表されていない食品は、候補に、そう書く
  { const id = NOWT[0], x = (await call('search_foods', { queries: [row(id)[0]] })).results[0].candidates.find(c => c.food_id === id); want(x && /g = 100/.test(x.weight_not_published) && x.serving.g === 100, `重さの無い食品の案内がありません: ${canon(x)}`); }
  // アプリでさがして1番目に出る物が、受け口の候補に入る(よく使う言葉で。さがし方は2か所にあるので、ここで見張る)
  r = await call('search_foods', { queries: FOODWORDS.slice(0, 20) }); const r2 = await call('search_foods', { queries: FOODWORDS.slice(20) }), res = r.results.concat(r2.results);
  want(FOODWORDS.length === 30 && res.length === 30, 'よく使う言葉が30個でない');
  FOODWORDS.forEach((w, i) => { const top = app.json(`(()=>{const R=rankFoods(${JSON.stringify(w)},matchCtx(0)),x=R[0]||(y=>y&&{f:y[0],i:y[1]})(findFoods(allFoods().map((f,i)=>[f,i]),qForms(${JSON.stringify(w)}))[0]);return x?[FID[x.i],x.f[0]]:null})()`), got = res[i].candidates.map(c => c.food_id);
    want(top && got.includes(top[0]), `「${w}」: アプリの1番目 ${top && top.join(' ')} が、受け口の候補にありません: ${res[i].candidates.map(c => c.name).join(' / ')}`); });
  // 「AIにまかせる」の答えも、番号で入れられる
  store.set('ask-ff1', { id: 'ask-ff1', day: today, kind: 'note', data: { text: 'きんぴらを小鉢で', ask: 2, at: '19:00' } });
  await call('add_food', { request_id: 'ask-ff1', items: [ok1] });
  want(canon([...store.values()].filter(e => e.id.startsWith('aiff1-')).map(e => [e.data.fid, e.data.g, e.data.m])) === canon([['jp-0425', 60, 2]]) && store.get('ask-ff1').data.done === true, '頼みごとの答えが、番号で入りません');
  // 10分たって取り直す時にサイトが落ちていても、持っている古い表で答える。10分の内は、取りに行かない
  let n = foodsGot(); await call('search_foods', { queries: ['卵'] }); want(foodsGot() === n, '10分の内に、表を取り直しています');
  setFoods(false); wait(11 * 60e3); n = foodsGot();
  r = await call('search_foods', { queries: ['ローストビーフ'] }); want(foodsGot() === n + 1 && r.food_list_available === true && r.results[0].candidates[0].food_id === 'jp-0461', '取り直せない時に、古い表で答えていません');
  await call('search_foods', { queries: ['卵'] }); want(foodsGot() === n + 1, '取り直せなかった直後に、また取りに行っています');
  wait(2 * 60e3); setFoods(true); await call('search_foods', { queries: ['卵'] }); want(foodsGot() === n + 2, '取り直せなかった1分あとに、取り直していません');
  store.clear();
}

/* AIが直す・消す:許したときだけ、番号と名前が合う1件だけ。元の中身が控えに残り、アプリで戻すと元どおり */
async function edits({ store, call, setSettings, failPut }) {
  const want = (ok, msg) => { if (!ok) err('AIが直す・消す', msg); };
  const a = makeHarness().load({ guide: 1 }), day = a.run('day(0)');
  a.run("S.days={};food(0,vec({kcal:1,p:2}),{m:0});food(0,vec({kcal:300}),{m:1});S.days[TODAY()].ex.push({id:'e1',n:'歩く',mets:null,min:30,kcal:100},{id:'e2',n:'泳ぐ',mets:null,min:30,kcal:200});S.days[TODAY()].notes=[{id:'post-x',text:'楽しい',post:'x:e2',at:'09:00'}]");
  for (const [id, e] of (store.clear(), Object.entries(a.json('localEntries()')))) store.set(id, { id, ...e });
  const snap = () => canon([...store.values()].sort((x, y) => (x.id < y.id ? -1 : 1))), first = snap();
  const no = async (name, args, re, msg) => { const b = snap(); let e = ''; try { await call(name, args); } catch (x) { e = x.message; } want(re.test(e) && snap() === b, `${msg}: ${e || '断らない'}${snap() === b ? '' : '(記録が変わった)'}`); };
  setSettings({});
  let d = (await call('get_records', { days: 1 })), fs2 = d.days[0].foods; want(d.can_edit_and_delete === false && fs2.every(f => f.id), '番号が無い、または許していないのに許した扱い');
  const [f1, f2] = fs2;
  await no('delete_record', f1, /not allowed/, '許していないとき'); await no('update_record', { id: f1.id, name: f1.name, kcal: 5 }, /not allowed/, '許していないとき');
  for (const bad of [1, 'true']) { setSettings({ aiEdit: bad }); await no('delete_record', { id: f1.id, name: f1.name }, /not allowed/, 'true でない値'); }
  setSettings({ aiEdit: true });
  want((await call('get_records', { days: 1 })).can_edit_and_delete === true, '許したのに、許した扱いにならない');
  await no('delete_record', { id: 'none', name: f1.name }, /must be the id/, '無い番号'); await no('delete_record', { id: 'post-x', name: '' }, /must be the id/, '日記');
  await no('delete_record', { id: f1.id, name: '別の物' }, /does not match/, '名前ちがい'); await no('delete_record', { id: 'e2', name: '泳ぐ' }, /diary/, '日記の付いた運動');
  await no('update_record', { id: f1.id, name: f1.name }, /nothing to change/i, '変える所なし'); await no('update_record', { id: f1.id, name: f1.name, kcal: -1 }, /kcal is not valid/, 'マイナス');
  await no('update_record', { id: 'e1', name: '歩く', g: 5 }, /exercise/, '運動の重さ'); await no('update_record', { id: f1.id, name: f1.name, meal: 'x' }, /meal/, '食事');
  failPut(1); await no('delete_record', { id: f1.id, name: f1.name }, /./, '消す途中の失敗');
  const u = await call('update_record', { id: f1.id, name: f1.name, new_name: '生八つ橋', g: 75, kcal: 200, p: 3, f: 1, c: 40, by: 'Claude' });
  want(u.after.kcal === 200 && u.after.g === 75 && u.after.name === '生八つ橋' && u.before.name === f1.name, '直した中身が違います: ' + canon(u));
  await call('delete_record', { id: f2.id, name: f2.name }); await call('update_record', { id: 'e1', name: '歩く', kcal: 150, minutes: 40 });
  d = (await call('get_records', { days: 1 })).days[0];
  want(d.foods.length === 1 && d.eaten_total.kcal === 200 && d.burned_by_exercise_kcal === 350 && !d.notes, '直した・消したあとの合計が違います: ' + canon([d.foods, d.eaten_total && d.eaten_total.kcal, d.burned_by_exercise_kcal, d.notes]));
  await no('delete_record', { id: f2.id, name: f2.name }, /must be the id/, '2回目');
  // アプリに取りこんで、全部戻す
  a.run('S.days={}'); a.run('globalThis').__e = JSON.stringify([...store.values()]); a.run('recvEntries(JSON.parse(__e))');
  for (const e of store.values()) want(canon(a.json('localEntries()')[e.id].data) === canon(e.data), `${e.kind} を、アプリが変えて読みます: ${canon(e.data).slice(0, 200)}`);
  want(a.json('undosOf(TODAY())').length === 3, '控えが3件ない');
  for (const n of a.json('undosOf(TODAY()).map(n=>n.id)')) a.run(`undoBack(TODAY(),${JSON.stringify(n)})`);
  want(canon(Object.entries(a.json('localEntries()')).map(([id, e]) => ({ id, ...e })).sort((x, y) => (x.id < y.id ? -1 : 1))) === first, '戻しても、元と同じになりません');
  // 1日の上限
  for (let i = 0; i < 27; i++) store.set('u' + i, { id: 'u' + i, day, kind: 'note', data: { text: '', undo: { act: 'del', id: 'q', kind: 'food', data: {}, on: day } } });
  await no('delete_record', { id: f1.id, name: '生八つ橋' }, /At most 30/, '1日の上限'); setSettings({});
}

/* 食品の表に足す候補:さがして無かった言葉と、食品の番号なしで入った物だけを出す */
async function missing({ store, call, setSettings }) {
  const want = (ok, msg) => { if (!ok) err('足す候補', msg); };
  const a = makeHarness().load({ guide: 1 }), day = a.run('day(1)'), old = a.run('day(70)'); store.clear();
  const put = (id, d, data) => store.set(id, { id, day: d, kind: 'food', data: { m: 0, g: 200, v: [150], ...data } });
  setSettings({}); put('a1', day, { n: 'バナナ', fid: 'jp-0372' });
  want(!(await call('get_records', {})).not_in_food_list, '候補が無いのに出ています');
  put('a2', day, { n: 'パエリア' }); put('a3', a.run('TODAY()'), { n: 'パエリア' }); put('a4', day, { n: '謎の菓子' }); put('a6', day, { n: '自分の飲み物', fid: 'xm-abc123' }); put('a5', old, { n: '古い物' });
  setSettings({ miss: [{ w: 'ばにらもなか', n: 2, d: day }, { w: 5 }] });
  const m = (await call('get_records', { days: 1 })).not_in_food_list;
  want(canon(m.searched_but_not_found) === canon([{ word: 'ばにらもなか', times: 2, last: day }]), canon(m));
  want(canon(m.recorded_by_name_only.map(x => [x.name, x.times, x.g, x.kcal])) === canon([['パエリア', 2, 200, 300], ['謎の菓子', 1, 200, 300], ['自分の飲み物', 1, 200, 300]]), canon(m));
  setSettings({}); store.clear();
}

/* 受け口の入口。読めなかったときと、鍵が切られたときの返し方・読む回数・「食べなかった」 */
/* 「AIにまかせる」:待ちの一覧を渡す → 答えると食べ物が入り済みになる → もう一度は入らない → 途中で失敗しても、二重に入らない */
async function requests({ store, call, failPut }) {
  const want = (ok, msg) => { if (!ok) err('AIにまかせる', msg); }, no = async (args, re, msg) => { const n = store.size; let e = ''; try { await call('add_food', args); } catch (x) { e = x.message; } want(re.test(e) && store.size === n, `${msg}: ${e || '通ってしまいました'}`); };
  const h = makeHarness(), a = h.load({ guide: 1 }), day = a.run('day(1)');
  a.run("S.days={};food(1,vec({kcal:3000}),{m:0});note(1,{id:'ask-aa1',text:'鶏むね肉を手のひらくらい、ごはん軽く1杯',ask:1,at:'12:10'});note(1,{id:'ask-aa2',text:'カレー',ask:2,at:'19:00'})");
  const fill = () => { store.clear(); for (const [id, e] of Object.entries(a.json('localEntries()'))) store.set(id, { id, ...e }); }; fill();
  let got = await call('get_records', { days: 1 });
  want(canon(got.waiting_requests.map(w => [w.request_id, w.date, w.meal])) === canon([['ask-aa1', day, 'lunch'], ['ask-aa2', day, 'dinner']]), `待ちの一覧が違います: ${canon(got.waiting_requests)}`);
  got = await call('get_records', { days: 3 }); want(!got.days.some(d => (d.notes || []).length), '待ちの文が、ふつうのメモにも出ています');
  want(got.week_review.last_7_days.days_averaged === 0, '待ちが残る日を、平均に入れています');
  const items = [{ meal: 'snack', name: '鶏むね肉', g: 100, kcal: 170 }, { meal: 'snack', name: 'ごはん', g: 120, kcal: 187 }];
  await no({ request_id: 'ask-none', items }, /not among/, '無い番号'); await no({ request_id: 'w-' + day, items }, /not among/, '頼みごとでない番号');
  await no({ request_id: 'ask-aa1', items: Array(21).fill(items[0]) }, /at most 20/, '21品');
  // 2品目で失敗 → 1品だけ入り、待ちのまま。もう一度送ると、残りだけ入って済みになる
  failPut(2); let msg = ''; try { await call('add_food', { request_id: 'ask-aa1', items }); } catch (e) { msg = e.message; } failPut(0);
  const foods = () => [...store.values()].filter(e => e.id.startsWith('aiaa1-'));
  want(/Already saved/.test(msg) && foods().length === 1 && !store.get('ask-aa1').data.done, `途中の失敗: ${msg}`);
  want(canon((await call('get_records', {})).waiting_requests[0].already_saved) === canon(['鶏むね肉']), '途中まで入った物を伝えていません');
  await call('add_food', { date: '2020-01-01', request_id: 'ask-aa1', items });
  want(foods().length === 2 && foods().every(e => e.day === day && e.data.m === 1) && store.get('ask-aa1').data.done === true && store.get('ask-aa1').data.text.startsWith('鶏むね肉'), `答えが違います: ${canon(foods())}`);
  await no({ request_id: 'ask-aa1', items }, /already answered/, '2回目の答え');
  // 済みの印を付ける所で失敗 → もう一度送っても、食べ物は増えない
  failPut(2); try { await call('add_food', { request_id: 'ask-aa2', items: [{ meal: 'dinner', name: 'カレー', kcal: 700 }] }); want(false, '失敗を伝えていません'); } catch (e) { want(/marked as done/.test(e.message), e.message); } failPut(0);
  await call('add_food', { request_id: 'ask-aa2', items: [{ meal: 'dinner', name: 'カレー', kcal: 700 }] });
  want([...store.values()].filter(e => e.data.n === 'カレー').length === 1, '食べ物が二重に入りました');
  got = await call('get_records', { days: 3 }); want(!got.waiting_requests && got.week_review.last_7_days.days_averaged === 1, '済んだあとも、待ちが残っています');
  // アプリが取りこんでも、形が変わらない
  for (const e of store.values()) { a.run('globalThis').__e = JSON.stringify(e); a.run('{const e=JSON.parse(__e);delLocals(new Set([e.id]));putLocal(e.id,e)}'); want(canon(a.json('localEntries()')[e.id].data) === canon(e.data), `アプリが変えて読みます: ${e.id}`); }
  a.run('cur=day(1)'); want(a.view().includes('もとの文') && a.view().includes('AI推定') && !a.run('asking(cur)'), 'アプリの画面に、入った物が出ません');
}

async function gate({ store, setSettings, setBroken, pullsOf, post, call }) {
  const tool = (id, name, args = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  const textOf = m => JSON.parse(m.result.content[0].text);
  const want = (ok, msg) => { if (!ok) err('受け口', msg); };
  for (const [how, status] of [['net', 502], [500, 502], ['off', 404]]) for (const tail of ['', '/health']) {
    setBroken(how);
    const r = await post(tail ? { steps: 1 } : tool(1, 'get_records'), tail);
    want(r.status === status && r.body, `読めないとき(${how}${tail})の返事が ${status} でなく ${r.status}`);
    if (status === 502) want(/Try again/.test(tail ? r.body.error : r.body.error.message), `読めないとき(${how}${tail})に、もう一度と伝えていません`);
  }
  setBroken(null);
  const h = makeHarness(), a = h.load({ guide: 1 });
  a.run("const F=(k,kcal,m)=>food(k,vec({kcal,p:10}),{m}); F(1,300,2); [0,1].forEach(m=>note(1,{id:'skip-'+day(1)+'-m'+m,text:'x',skip:m})); [0,1,2].forEach(m=>note(2,{id:'skip-'+day(2)+'-m'+m,text:'x',skip:m})); F(3,300,2); F(4,100,0); note(4,{id:'skip-'+day(4)+'-m0',text:'x',skip:0})");
  store.clear();
  for (const [id, e] of Object.entries(a.json('localEntries()'))) store.set(id, { id, ...e });
  setSettings(a.json('settingsOut()'));
  let n = pullsOf();
  const got = await call('get_records', { days: 7 });
  want(pullsOf() - n === 1, `get_records 1回で、記録を ${pullsOf() - n} 回読みます`);
  const on = k => got.days.find(d => d.date === a.run(`day(${k})`)), w = got.week_review.last_7_days, s = a.json('spanStats(7)');
  want(canon([on(1), on(2), on(3), on(4)].map(d => d.skipped_meals)) === canon([['breakfast', 'lunch'], ['breakfast', 'lunch', 'dinner'], undefined, undefined]), 'skipped_meals がアプリの印と違います');
  want(w.days_averaged === 2 && w.days_averaged === s.ks.length && w.days_with_food === a.json('wkStat(0)').fd, `平均に入れる日がアプリと違います: ${canon(w)}`);
  want(w.avg_eaten_kcal === Math.round(s.avg[0]) && w.avg_eaten_kcal === 150, `平均がアプリと違います: ${canon(w)}`);
  // まとめて送る:前の書きこみが、同じまとまりの後ろの読み取りに見える
  const r = await post([tool(1, 'add_exercise', { items: [{ name: 'まとめて', kcal: 77 }] }), tool(2, 'get_records', { days: 1 })]);
  want(textOf(r.body[1]).days[0].burned_by_exercise_kcal === 77, 'まとめて送ると、直前に書いた記録が読めません');
  const x = [...store.values()].find(e => e.kind === 'ex');
  n = pullsOf();
  await call('add_comment', { about: 'exercise', exercise_id: x.id, text: 'いいね' });
  want(pullsOf() - n === 1, `add_comment 1回で、記録を ${pullsOf() - n} 回読みます`);
}

/* ===== 資料 ↔ いまの中身 ===== */
function documents() {
  const app = h.load();
  const n = app.json('({FOODS:FOODS.length,UNIT:Object.keys(UNIT).length,ALIAS:ALIAS.length,N:N.length,EX:EX.length,US:0})');
  const rules = read('データの決まり.md');
  const row = key => (rules.split('\n').find(l => l.startsWith('|') && l.includes(`\`${key}\``)) || '').split('|').map(x => x.trim());
  const num = s => Number((String(s).match(/[\d,]+/) || [''])[0].replace(/,/g, ''));
  for (const [key, want] of [['FOODS', n.FOODS], ['UNIT', n.UNIT], ['ALIAS', n.ALIAS], ['EX', n.EX]]) {
    const r = row(key);
    if (r.length < 5) err('資料', `データの決まり.md に ${key} の行がありません`);
    else if (num(r[3]) !== want) err('資料', `データの決まり.md の ${key} の数が古いです: 資料 ${r[3]} / いま ${want}`);
  }
  // 「どこに何があるか」の表に書いた場所が、いまもある
  const src = read('index.html');
  for (const line of rules.split('\n').filter(l => l.startsWith('| `'))) {
    const cells = line.split('|');
    for (const m of cells[1].matchAll(/`([A-Za-z_]\w*)`/g)) if (!new RegExp(`(const|let|var)\\s[^;]*?\\b${m[1]}\\b\\s*=|\\b${m[1]}=|function\\s+${m[1]}\\b`).test(src)) err('資料', `データの決まり.md の \`${m[1]}\` が index.html にありません`);
  }
  // 流れの図に書いた名前(`dayKind` など)が、プログラムにあること。名前を変えたら、図も直す。「前の姿:」の行は昔の話なので見ない
  // 印の台帳:端末に置く鍵と、設定(SETTINGS)の印は、どれも資料のどこかに書いてある(付く時・消える時を決めずに足さないため)
  const book = ['データの決まり.md', '流れの図.md', '仕様書.md'].map(read).join('\n'), at = src.indexOf('const SETTINGS='), named = k => new RegExp(`\\bS\\.${k}\\b|\`${k}[\`(]`).test(book);
  const flags = [...src.slice(at, src.indexOf('\n};', at)).matchAll(/^  (\w+):\{on:/gm)].map(m => m[1]); if (flags.length < 30) err('資料', 'SETTINGS の印を読めません');
  for (const k of flags) if (!named(k)) err('資料', `設定の印 ${k} が、流れの図.md にありません(付く時・消える時を書く)`);
  for (const k of new Set(src.match(/karada\.[a-z][A-Za-z0-9.]*[A-Za-z0-9]/g))) if (!book.includes(k)) err('資料', `端末に置く ${k} が、流れの図.md にありません(付く時・消える時を書く)`);
  const both = read('index.html') + read('server/mcp.ts');
  for (const line of read('流れの図.md').split('\n').filter(l => !l.includes('前の姿:')))
    for (const m of line.matchAll(/`([A-Za-z_$][\w$]*)(?:\([^`]*\))?`/g))
      if (!both.split(m[1]).slice(1).length) err('資料', `流れの図.md の \`${m[1]}\` が、プログラムにありません`);
  const mds = ['README.md', 'CLAUDE.md', 'データの決まり.md', '流れの図.md', '経緯.md', '確認事項.md', 'tools/README.md', 'テストのやり方.md', 'ヘルスケア連携.md', '食品を足す手順.md', '引き継ぎ.md', '仕様書.md', ...fs.readdirSync(path.join(ROOT, '記録')).filter(f => f.endsWith('.md')).map(f => '記録/' + f)].filter(f => fs.existsSync(path.join(ROOT, f)));
  for (const f of mds) {
    const text = read(f), dir = path.dirname(f);
    for (const m of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
      const to = m[1];
      if (/^[a-z]+:/i.test(to)) continue;
      if (!fs.existsSync(path.join(ROOT, dir, decodeURIComponent(to)))) err('資料', `${f} のリンク先がありません: ${to}`);
    }
    // 経緯・確認事項・記録/ は昔の事も書いてあるので、昔の場所が書いてあってよい
    if (!['経緯.md', '確認事項.md'].includes(f) && !f.startsWith('記録/')) for (const m of text.matchAll(/`((?:tests|tools|server|データ)\/[^`\s*<>{}]+\.[a-z]{1,4})`/g)) if (!fs.existsSync(path.join(ROOT, m[1]))) err('資料', `${f} に書いたファイルがありません: ${m[1]}`);
  }
}

/* ===== ホーム画面とオフライン ===== */
function assets() {
  const files = new Set();
  const mf = JSON.parse(read('manifest.webmanifest'));
  for (const i of mf.icons || []) files.add(i.src);
  for (const m of read('index.html').matchAll(/<link[^>]+href="([^"$]+\.(png|svg|webmanifest))"/g)) files.add(m[1]);
  for (const m of read('sw.js').matchAll(/['"](\.\/[^'"]*\.[a-z]+)['"]/g)) files.add(m[1]);
  for (const f of files) if (!/^(data:|https?:)/.test(f) && !fs.existsSync(path.join(ROOT, f.replace(/^\.?\//, '')))) err('控え', `指しているファイルがありません: ${f}`);
}

/* ===== 食品の表:一覧にするだけ ===== */
function foods() {
  const r = build.generate();
  if (!fs.existsSync(build.AIFILE) || fs.readFileSync(build.AIFILE, 'utf8') !== r.ai.text) err('食品をさがす', 'foods-ai.json(AI の受け口が読む食品の表)が、表から作った物と違います。node tools/build_foods.js --write で作り直します');
  const app = h.load();
  const F = app.json('FOODS'), N = app.json('N'), U = app.json('UNIT');
  const ix = Object.fromEntries(N.map((x, i) => [x[0], i + 2]));
  const norm = s => s.normalize('NFKC').replace(/[\s・*]/g, '').replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 96));
  const group = (keyOf) => { const m = new Map(); for (const f of F) { const k = keyOf(f); if (k) m.set(k, [...(m.get(k) || []), f[0]]); } return [...m.values()].filter(v => v.length > 1); };
  for (const g of group(f => norm(f[0]))) note('食品', `書き方だけ違う名前: ${g.join(' / ')}`);
  for (const g of group(f => (f.slice(2).filter(v => v).length > 8 ? JSON.stringify(f.slice(2)) : null))) note('食品', `数値が全部同じ: ${g.join(' / ')}`);
  for (const f of F) {
    const v = k => f[ix[k]] ?? 0;
    const bad = [];
    if (v('kcal') > 930) bad.push(`カロリー ${v('kcal')}`);
    for (const k of ['p', 'f', 'c', 'fib', 'sat', 'salt', 'sug', 'alc']) if (v(k) > 110) bad.push(`${k} ${v(k)}g`);
    if (v('sat') > v('f') + 0.5) bad.push(`飽和脂肪酸 ${v('sat')}g が脂質 ${v('f')}g より多い`);
    if (v('sug') > v('c') * 1.15 + 1) bad.push(`糖質 ${v('sug')}g が炭水化物 ${v('c')}g より多い`);
    if (v('fib') > v('c') + 1) bad.push(`食物繊維 ${v('fib')}g が炭水化物 ${v('c')}g より多い`);
    if (bad.length) note('値', `${f[0]}: ${bad.join('、')}(100gあたり)`);
  }
  for (const [name, [label, g]] of Object.entries(U)) if (g < 1 || g > 1200) note('量', `${name}: ${label} = ${g}g`);
  // 熱量の目安との違いは build_foods が数えている(知らせるだけ)
  for (const e of (r.sanity && r.sanity.energy) || []) note('値', `${e.name}: カロリー ${e.kcal} / 目安 ${e.est}`);
}

(async () => {
  for (const [name, fn] of [['受け口', contract], ['資料', documents], ['控え', assets], ['食品', foods]]) {
    try { await fn(); } catch (e) { err(name, '点検が止まりました: ' + e.message); }
  }
  const all = process.argv.includes('--list');
  if (notes.length) console.log(`一覧(直すかは人が決める): ${notes.length}件\n  ` + (all ? notes : notes.slice(0, 12)).join('\n  ') + (!all && notes.length > 12 ? `\n  …(--list で全部)` : ''));
  console.log(errors.length ? `\n食い違い ${errors.length}件\n  ${errors.join('\n  ')}` : '\n食い違い 0');
  process.exit(errors.length ? 1 : 0);
})();
