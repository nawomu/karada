#!/usr/bin/env node
/* サーバーに断られた記録が、件数が多くても端末から消えないことの点検(偽のサーバー)。
   node tests/sync_reject.js */
'use strict';
const assert = require('assert');
const { makeHarness } = require('./harness.js');
const h = makeHarness();
const N = 260; // 前は控えが200件までで、はみ出した分が次の受け取りで消えていた

(async () => {
  const app = h.load(), g = app.run('globalThis');
  let refuse = true, rev = 1;
  const got = new Map();
  const reply = (body, status = 200) => Promise.resolve({ ok: status === 200, status, text: () => Promise.resolve(JSON.stringify(body)) });
  g.alert = () => {};
  g.fetch = (url, init) => {
    const fn = url.split('/rpc/')[1], a = JSON.parse(init.body);
    if (fn === 'kr_put') {
      if (refuse) return reply({ message: 'refused' }, 400);
      got.set(a.p_id, { id: a.p_id, day: a.p_day, kind: a.p_kind, data: a.p_data }); rev++;
    }
    if (fn === 'kr_join' || fn === 'kr_pull') return reply({ rev: ++rev, ai: false, settings: {}, entries: [...got.values()] });
    return reply(null);
  };
  const count = () => app.run('getDay(TODAY()).foods.length');
  app.run(`C={token:'t',known:{},queue:[],rev:1,sent:JSON.stringify(settingsOut())};
    S.days={[TODAY()]:{foods:Array.from({length:${N}},(_,i)=>({id:'f'+i,n:'品'+i,g:100,m:0,v:N.map(()=>1)})),ex:[]}};
    {const now=localEntries();Object.keys(now).forEach(id=>{C.known[id]=sig(now[id]);C.queue.push({op:'put',id,...now[id]})})}`);
  await app.run('cloudPull()');
  assert.strictEqual(count(), N, `断られた記録 ${N} 件のうち、端末に残ったのは ${count()} 件`);
  await app.run('cloudPull()');
  assert.strictEqual(count(), N, 'もう一度受け取っても残る');
  refuse = false; // 直した記録は、次から送られて控えから外れる
  app.run("getDay(TODAY()).foods[0].g=50; cloudPush()");
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(got.size, 1);
  assert.strictEqual(app.run('C.rej.length'), N - 1);
  console.log(`ok  サーバーに断られた ${N} 件が、端末に残る`);

  /* 割り込み: 送っている途中で、つなぎ直す。古い通信が終わっても、新しい側の印(つながり・通信中)を変えない */
  {
    const app2 = h.load(), g2 = app2.run('globalThis'); let hold; g2.alert = () => {};
    g2.fetch = (url) => url.includes('kr_put') ? new Promise((_, rej) => { hold = rej; }) : reply({ rev: 5, ai: false, settings: {}, entries: [] });
    app2.run("C={token:'old',known:{},queue:[{op:'put',id:'x',day:TODAY(),kind:'food',data:{}}],rev:1,sent:JSON.stringify(settingsOut())}; cloudFlush()");
    await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(app2.run('comm.get("old").kind'), 'send', '送っている間は、通信中の印が「送り」');
    app2.run("C={token:'new',known:{},queue:[],rev:2,sent:JSON.stringify(settingsOut())}; cstat='ok'; commStart('recv',C)"); // 新しい控えが、受けている途中とする
    hold(new TypeError('net')); await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(app2.run('cstat'), 'ok', '古い通信の失敗で、新しい側を「つながっていない」にしない');
    assert.strictEqual(app2.run('comm.get("new").kind'), 'recv', '古い通信が、新しい側の通信中の印を下ろさない');
    console.log('ok  つなぎ直したあと、古い通信が新しい側の印を変えない');
  }

  /* つなぎ直した直後に、古い通信が残っていても、初めての取りこみが次の見回り(20秒)まで待たない */
  const wait = () => new Promise(r => setTimeout(r, 10));
  const rejoin = async (tok, oldFn, end) => { // 古い側の oldFn の返事を止めておき、やめて tok でつなぐ。end=古い返事の返し方
    const b = h.load(), g3 = b.run('globalThis'), calls = []; let release; g3.alert = () => {};
    g3.fetch = (url, init) => {
      const fn = url.split('/rpc/')[1], token = JSON.parse(init.body).p_token; calls.push(`${token}:${fn}`);
      if (token === 'old' && fn === oldFn && !release) return new Promise((ok, ng) => { release = { ok: (body, st) => ok({ ok: st === 200, status: st, text: () => Promise.resolve(JSON.stringify(body)) }), ng }; });
      return reply({ rev: 5, ai: false, settings: {}, entries: [{ id: 'cl', day: b.run('TODAY()'), kind: 'food', data: { n: 'クラウド', g: 100, m: 0, v: [1] } }] });
    };
    b.run(`C={token:'old',known:{},queue:${oldFn === 'kr_put' ? "[{op:'put',id:'x',day:TODAY(),kind:'food',data:{}}]" : '[]'},rev:1,sent:JSON.stringify(settingsOut())}`);
    if (oldFn === 'kr_settings') b.run('S.kcal=1999;C.sdirty=true');
    b.run('cloudPull()'); await wait();
    assert(release, '古い通信が始まっている');
    b.run('C=null;csave()'); // この端末でやめる
    b.run(`cloudStart('${tok}')`); await wait();
    const before = b.run('C.rev') === 5;
    end(release); await wait(); await wait();
    return { b, before, calls };
  };
  const fails = { 失敗: r => r.ng(new TypeError('net')), 断り: r => r.ok({ message: 'refused' }, 400), 成功: r => r.ok({ rev: 99, ai: false, settings: { course: 'std', kcal: 1234 }, entries: [] }, 200) };
  for (const fn of ['kr_put', 'kr_pull', 'kr_settings']) for (const [name, end] of Object.entries(fails)) for (const tok of ['new', 'old']) {
    const { b, before, calls } = await rejoin(tok, fn, end), what = `${fn} の${name}・${tok === 'new' ? 'ちがうID' : '同じID'}`;
    assert.strictEqual(before, tok === 'new', `${what}: ちがうIDは待たずに始め、同じIDは古い通信が終わるまで待つ`);
    assert.strictEqual(b.run('C.token+C.rev'), tok + '5', `${what}: 古い通信が終わった時点で、つながっている`);
    assert.strictEqual(calls.filter(c => c.endsWith('kr_join')).length, 1, `${what}: 初めての取りこみは1回だけ`);
    assert.deepStrictEqual(b.json('[cstat,comm.size>0,getDay(TODAY()).foods.map(f=>f.id)]'), ['ok', false, ['cl']], what);
    assert.notStrictEqual(b.run('S.kcal'), 1234, `${what}: 古い返事の中身を入れない`);
  }
  console.log('ok  つなぎ直した直後の初めての取りこみは、次の見回りを待たない(18通り)');

  /* A→B→A とつなぎ直しても、残っている A の古い送りを忘れない(古い送りが後から届いて、直した記録を戻さない) */
  {
    const b = h.load(), g8 = b.run('globalThis'), m = { a: new Map(), b: new Map() }, rev = { a: 1, b: 1 }; let late; g8.alert = () => {};
    g8.fetch = (url, init) => {
      const fn = url.split('/rpc/')[1], q = JSON.parse(init.body), T = q.p_token;
      const put = () => { if (fn === 'kr_put') { m[T].set(q.p_id, { id: q.p_id, day: q.p_day, kind: q.p_kind, data: q.p_data }); rev[T]++; } if (fn === 'kr_del') { m[T].delete(q.p_id); rev[T]++; } };
      if (T === 'a' && fn === 'kr_put' && !late) return new Promise(ok => { late = () => { put(); ok({ ok: true, status: 200, text: () => Promise.resolve('null') }); }; });
      put(); return reply(fn === 'kr_pull' || fn === 'kr_join' ? { rev: rev[T], ai: false, settings: {}, entries: [...m[T].values()] } : null);
    };
    b.run("cloudStart('a')"); await wait();
    b.run("food(0,vec({kcal:100}),{id:'rice',n:'ごはん',g:100}); cloudPush()"); await wait(); assert(late, 'A への送りが止まっている');
    b.run('C=null;csave()'); b.run("cloudStart('b')"); await wait(); assert(b.run('C.rev') != null, 'B は待たずにつながる');
    b.run('C=null;csave()'); b.run("cloudStart('a')"); await wait();
    b.run("getDay(TODAY()).foods.find(e=>e.id==='rice').g=250; cloudPush()"); await wait();
    late(); await wait(); for (let i = 0; i < 3; i++) { b.run('cloudPull()'); await wait(); }
    assert.deepStrictEqual([b.run("getDay(TODAY()).foods.find(e=>e.id==='rice').g"), m.a.get('rice').data.g], [250, 250], '直した量が、端末でもクラウドでも残る');
    console.log('ok  A→B→A とつなぎ直しても、古い送りが直した記録を戻さない');
  }

  /* つなぐ途中でやめて、別のIDを入れたら、古い返事を待たずにつながる */
  for (const end of [x => x.ng(new TypeError('net')), x => x.ok()]) {
    const b = h.load(), g9 = b.run('globalThis'); let hold3; g9.alert = () => {};
    g9.fetch = (url, init) => { const T = JSON.parse(init.body).p_token, ans = { rev: 5, ai: false, settings: {}, entries: [] };
      return T === 'old' ? new Promise((ok, ng) => { hold3 = { ok: () => ok({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ ...ans, rev: 99 })) }), ng }; }) : reply(ans); };
    b.run("cloudStart('old'); cloudStart('twice')"); await wait(); assert.strictEqual(b.run('C.token'), 'old', '2回押しても、作り直さない');
    b.run('C=null;csave()'); b.run("cloudStart('new')"); await wait();
    assert.deepStrictEqual(b.json('[C.token,C.rev]'), ['new', 5]);
    end(hold3); await wait(); assert.deepStrictEqual(b.json('[C.token,C.rev,cstat,comm.size]'), ['new', 5, 'ok', 0]);
  }
  console.log('ok  つなぐ途中でやめても、別のIDにすぐつながる');

  /* まだ送っていない設定は、受けた設定で上書きしない(初めてつなぐときだけ、クラウドの設定を使う) */
  for (const [merge, dirty, want] of [[false, true, 1999], [false, false, 1500], [true, true, 1500]]) {
    const b = h.load(); b.run('globalThis').fetch = () => new Promise(() => {});
    b.run(`S.kcal=1999;C={token:'t',known:{},queue:[],rev:1,sdirty:${dirty}};applyServer({rev:2,ai:false,settings:{course:'std',kcal:1500},entries:[]},${merge})`);
    assert.strictEqual(b.run('S.kcal'), want, `初めて=${merge}・送る印=${dirty}`);
  }
  console.log('ok  まだ送っていない設定は、受けた設定で上書きしない');

  /* 同じIDの控えが別のタブで入れかわったときは、古い通信が終わるまで送らない(同じ記録を2つの通信で送らない) */
  {
    const b = h.load(), g4 = b.run('globalThis'), puts = []; let hold2; g4.alert = () => {};
    g4.fetch = (url, init) => { puts.push(JSON.parse(init.body).p_id); return new Promise(ok => { hold2 = ok; }); };
    b.run("C={token:'t',known:{},queue:[{op:'put',id:'x',day:TODAY(),kind:'food',data:{}}],rev:1,sent:JSON.stringify(settingsOut())}; cloudFlush(); C=JSON.parse(JSON.stringify(C)); cloudFlush()");
    await wait();
    assert.deepStrictEqual(puts, ['x']); assert(hold2);
    b.run("C={token:'t2',known:{},queue:[],rev:1}"); assert.strictEqual(b.run('commBusy()'), false);
    console.log('ok  同じIDの通信は、重ねて始めない');
  }

  /* 古い側の設定が断られて終わっても、新しい側の「つながっていない」を消さない */
  {
    const b = h.load(), g5 = b.run('globalThis'), told = []; let no; g5.alert = x => told.push(x);
    g5.fetch = url => url.includes('kr_settings') ? new Promise(ok => { no = ok; }) : reply({ rev: 1, ai: false, settings: {}, entries: [] });
    b.run("C={token:'old',known:{},queue:[],rev:1,sdirty:true}; cloudFlush()"); await wait();
    b.run("C={token:'new',known:{},queue:[],rev:1}; cstat='off'");
    no({ ok: false, status: 400, text: () => Promise.resolve('{"message":"refused"}') }); await wait();
    assert.strictEqual(b.run('cstat'), 'off');
    console.log('ok  古い側の設定が断られても、新しい側の印を変えない');
  }

  /* 断られた設定(大きすぎるなど)は、中身もクラウド側も同じうちは送り直さない。記録の同期は続ける。どちらかが変われば、もう一度ためす */
  {
    const b = h.load(), g8 = b.run('globalThis'), calls = [], told = []; g8.alert = x => told.push(x); let max = 3000, cloud = { course: 'std', kcal: 1900 }, rev = 1;
    g8.fetch = (url, init) => {
      const fn = url.split('/rpc/')[1], a = JSON.parse(init.body); calls.push(fn);
      if (fn === 'kr_settings') { if (JSON.stringify(a.p_settings).length > max) return reply({ message: 'too big' }, 400); cloud = a.p_settings; rev++; }
      if (fn === 'kr_put') rev++;
      return reply(fn === 'kr_pull' ? { rev, ai: false, settings: cloud, entries: [] } : null);
    };
    const n = fn => calls.splice(0).filter(x => x === fn).length, act = async js => { b.run(js); await wait(); await wait(); };
    b.run("S.days={};C={token:'t',known:{},queue:[],rev:1,sent:JSON.stringify(settingsOut())}");
    await act("S.kcal=1950;S.myFoods=Array.from({length:60},(_,i)=>['品'+i,...vec({kcal:4}),100]);migrate();save();cloudPush()");
    assert.strictEqual(b.run('S.myFoods.length'), 60); assert.strictEqual(n('kr_settings'), 1, '1回目は送ってみる');
    for (let i = 0; i < 3; i++) await act(`food(0,ideal(),{id:'r${i}'});save();cloudPush()`);
    { const c = calls.splice(0); assert.deepStrictEqual([c.filter(x => x === 'kr_settings').length, c.filter(x => x === 'kr_pull').length], [0, 0], '記録を足すたびに、断られた設定を送り直さない'); assert(c.filter(x => x === 'kr_put').length >= 3, '記録は送り続ける'); }
    await act('S.kcal=1960;save();cloudPush()'); assert.strictEqual(n('kr_settings'), 1, '設定を変えたら、もう一度ためす');
    cloud = { ...cloud, kcal: 1800 }; rev++; await b.run('cloudPull()'); await wait(); await wait(); assert.strictEqual(n('kr_settings'), 1, 'ほかの端末が設定を変えたら、もう一度ためす');
    await act('S.myFoods=S.myFoods.slice(0,2);save();cloudPush()'); assert.strictEqual(n('kr_settings'), 1);
    assert.strictEqual(b.run('!!C.sdirty'), false, '小さくすれば届く'); assert.strictEqual(cloud.myFoods.length, 2);
    console.log('ok  断られた設定は、同じ中身のうちは送り直さない');
  }

  /* 開いたとき: ヘルスケアの分を合わせるのは1回だけ。受けた内容を入れなかったときも、必ず合わせる */
  for (const [name, answer] of [['変わった', { rev: 2, ai: false, settings: {}, entries: [] }], ['前と同じ', { rev: 1, same: true, ai: false }], ['圏外', null]]) {
    const b = h.load(), g6 = b.run('globalThis'); g6.alert = () => {};
    g6.fetch = (url, init) => !answer ? Promise.reject(new TypeError('net')) : url.includes('kr_pull') ? reply({ ...answer, ...(answer.entries ? { entries: [{ id: 'hk-' + b.run('TODAY()'), day: b.run('TODAY()'), kind: 'ex', data: { hk: true, steps: 9, kcal: 200 } }] } : {}) }) : reply(null);
    b.run("S.guide=1;S.hkAuto=true;S.hk={[TODAY()]:{steps:9,kcal:200}};C={token:'t',known:{},queue:[],rev:1,sent:JSON.stringify(settingsOut())};{const now=localEntries();Object.keys(now).forEach(id=>{C.known[id]=sig(now[id])})}var hkN=0;{const f=hkSync;hkSync=()=>{hkN++;return f()}}");
    await b.run('cloudOpen()');
    assert.deepStrictEqual(b.json('[hkN,getDay(TODAY()).ex.map(e=>e.kcal)]'), [1, [200]], name);
    assert.strictEqual(b.run('hkSync()'), false, `${name}: もう一度呼んでも、変わる物は無い`);
  }
  console.log('ok  開いたときのヘルスケアの合わせは、1回だけ(変わった・前と同じ・圏外)');

  /* クラウドの門(putLocal)で断った記録は、クラウドからも消える。だから、断る条件を足さない。暦に無い日の記録は、今までどおり受け取って残す */
  {
    const b = h.load(), g7 = b.run('globalThis'), dels = []; g7.alert = () => {};
    const entries = [{ id: 'ai1', day: '2026-02-30', kind: 'food', data: { n: '品', g: 100, m: 0, v: [100] } }, { id: 'w-2026-02-30', day: '2026-02-30', kind: 'weight', data: { kg: 60 } }, { id: 'zz', day: '2026-03-14', kind: 'note', data: { text: '文', post: 'm1' } }];
    g7.fetch = (url, init) => { if (url.includes('kr_del')) dels.push(JSON.parse(init.body).p_id); return reply(url.includes('kr_pull') ? { rev: 2, ai: false, settings: {}, entries } : null); };
    b.run("C={token:'t',known:{},queue:[],rev:1,sent:JSON.stringify(settingsOut())}");
    await b.run('cloudPull()'); await wait();
    assert.deepStrictEqual(b.json('Object.keys(localEntries()).sort()'), ['ai1', 'w-2026-02-30', 'zz']);
    assert.deepStrictEqual(dels, []);
    console.log('ok  クラウドから届いた記録を、端末の都合で消さない');
  }

  /* 端末の保存がこわれた・消えた端末から、クラウドの記録に「消す」を送らない(流れの図.md の 8) */
  {
    const wait = () => new Promise(r => setTimeout(r, 15));
    const TOKEN = 'ab'.repeat(24);
    const server = () => {
      const s = { m: new Map(), settings: {}, rev: 1, calls: [], net: true };
      s.fetch = (url, init) => {
        const fn = url.split('/rpc/')[1], a = JSON.parse(init.body);
        if (!s.net) return Promise.reject(new TypeError('net'));
        s.calls.push([fn, a.p_id]);
        if (fn === 'kr_put') { s.m.set(a.p_id, { id: a.p_id, day: a.p_day, kind: a.p_kind, data: a.p_data }); s.rev++; }
        if (fn === 'kr_del') { s.m.delete(a.p_id); s.rev++; }
        if (fn === 'kr_settings') { s.settings = a.p_settings; s.rev++; }
        if (fn === 'kr_pull' && a.p_rev === s.rev) return reply({ same: true, ai: false, rev: s.rev });
        if (fn === 'kr_join' || fn === 'kr_pull') return reply({ rev: s.rev, ai: false, settings: s.settings, entries: [...s.m.values()] });
        return reply(null);
      };
      return s;
    };
    const boot = (srv, store) => { // 通信を始める前に、偽のサーバーへ向ける(起動のときの取りこみは、harness の「つながらない」で終わる)
      const a = h.load(store['karada.v1'], store); a.run('globalThis').fetch = srv.fetch; return a;
    };
    const srv = server(), first = boot(srv, {});
    first.run(`${h.mixed(40)}; S.kcal=1800; save(); cloudStart('${TOKEN}')`); await wait(); await first.run('cloudPull()'); await wait();
    const full = { ...first.store }, before = JSON.stringify([...srv.m].sort()), want = first.json('S.days');
    assert(srv.m.size > 40 && srv.settings.kcal === 1800 && JSON.parse(full['karada.cloud']).rev != null, '下ごしらえ');
    const txt = full['karada.v1'], ck = full['karada.cloud'], one = JSON.parse(txt); one.days[Object.keys(one.days)[3]] = null;
    const { 'karada.v1': _gone, ...noState } = full;
    const cases = {
      '途中切れ': { ...full, 'karada.v1': txt.slice(0, 5000) },
      'days が無い形': { ...full, 'karada.v1': JSON.stringify({ ...JSON.parse(txt), days: null }) },
      'days そのものが無い形': { ...full, 'karada.v1': JSON.stringify({ ...JSON.parse(txt), days: undefined }) },
      '空の形 {}': { ...full, 'karada.v1': '{}' },
      'null': { ...full, 'karada.v1': 'null' },
      '1日だけこわれている': { ...full, 'karada.v1': JSON.stringify(one) },
      '記録だけ無い': noState,
      '記録も控えも途中切れ': { ...full, 'karada.v1': txt.slice(0, 5000), 'karada.cloud': ck.slice(0, 300) },
      '控えだけ途中切れ': { ...full, 'karada.cloud': ck.slice(0, 300) },
      '控えの形ちがい': { ...full, 'karada.cloud': JSON.stringify({ ...JSON.parse(ck), known: { a: null }, queue: 5 }) },
    };
    for (const [name, store] of Object.entries(cases)) for (const early of [false, true]) {
      const where = name + (early ? '(電波が無いうちに1件足して、開き直す)' : '');
      srv.calls.length = 0;
      srv.net = !early; // 起動の取りこみも、つながらない所から始める
      let a = boot(srv, { ...store }); await wait();
      if (early) { a.run("food(0,ideal(),{id:'early'});save()"); await wait(); a = boot(srv, { ...a.store }); await wait(); srv.net = true; }
      await a.run('cloudPull()'); await wait(); await a.run('cloudPull()'); await wait();
      assert.deepStrictEqual(srv.calls.filter(c => c[0] === 'kr_del'), [], `${where}: 「消す」を送った`);
      if (early) { assert(srv.m.has('early'), `${where}: 足した記録が届かない`); a.run('delLocals(new Set(["early"]));save()'); await wait(); assert(!srv.m.has('early'), `${where}: 自分で消した記録は、消える`); }
      assert.strictEqual(JSON.stringify([...srv.m].sort()), before, `${where}: クラウドの記録が変わった`);
      assert.strictEqual(srv.settings.kcal, 1800, `${where}: クラウドの設定を、初めの値で上書きした`);
      const got = a.json('S.days'), ids = d => Object.values(d).flatMap(x => [...x.foods, ...x.ex, ...(x.notes || [])].map(e => e.id)).sort();
      assert.deepStrictEqual(ids(got), ids(want), `${where}: 端末に記録が戻らない`);
      assert.strictEqual(a.run('S.kcal'), 1800, `${where}: 設定が戻らない`);
    }
    console.log(`ok  保存がこわれた・消えた端末(${Object.keys(cases).length}とおり)から「消す」を送らず、クラウドから記録が戻る`);
    const lost = boot(srv, { ...full, 'karada.cloud': '{"tok' });
    assert.strictEqual(lost.run('C'), null); lost.run('brokenSay()');
    assert.strictEqual(lost.alerts.length, 1, 'IDも読めないときは、入れ直しを知らせる');
    assert.deepStrictEqual(lost.json('S.days'), want);
    console.log('ok  IDも読めないときは、記録を残して、IDの入れ直しを知らせる');
    { // 別のタブが、こわれた中身を書いても、いまの記録を使い続ける
      const a = boot(srv, { ...full }), n = Object.keys(want).length, put = v => a.handlers.storage.forEach(f => f({ key: 'karada.v1', newValue: v }));
      for (const v of ['{"days', 'null', '{"days":null}', '{"days":{"2026-03-01":null}}']) { put(v); assert.strictEqual(Object.keys(a.json('S.days')).length, n, v); }
      put(JSON.stringify({ ...JSON.parse(txt), kcal: 1900 })); assert.strictEqual(a.run('S.kcal'), 1900);
      console.log('ok  別のタブからこわれた中身が届いても、いまの記録を使い続ける');
    }
    { // ログアウト・切りかえ:全部がクラウドにあると確かめたときだけ片づける。「消す」は送らない
      const out = async (a, act, code) => { a.run('globalThis').setTimeout = f => setTimeout(f, 1); a.run(act === 'cswitch' ? `switchSheet('${code}')` : 'stopSheet()'); if (act === 'cswitch') { assert(a.run('joinMust'), '記録がある端末は、印を付けるまで切りかえられない'); a.click(act); assert(!a.reloads, '印を付けていなければ、押しても片づけない'); a.change({ id: 'mine', checked: true }); } a.click(act); await wait(); await new Promise(ok => setTimeout(ok, 400)); await wait(); };
      const run = async prep => { srv.calls.length = 0; const a = boot(srv, { ...full }); await wait(); await a.run('cloudPull()'); await wait(); if (prep) await prep(a); return a; };
      const kept = a => a.run('!!C') && Object.keys(a.json('S.days')).length >= Object.keys(want).length && !a.reloads;
      let a = await run(); await out(a, 'cout');
      assert(a.reloads === 1 && !a.store['karada.cloud'] && !Object.keys(JSON.parse(a.store['karada.v1']).days).length, '片づけて、開き直す');
      assert.deepStrictEqual(srv.calls.filter(c => c[0] === 'kr_del'), []); assert.strictEqual(JSON.stringify([...srv.m].sort()), before);
      const again = boot(srv, { ...a.store }); again.run(`cloudStart('${TOKEN}')`); await wait(); await wait(); assert.strictEqual(Object.keys(again.json('S.days')).length, Object.keys(want).length, 'もう一度ログインすると、記録が戻る');
      a = await run(b => { srv.net = false; b.run("food(0,ideal(),{id:'late'});save()"); return wait(); }); await out(a, 'cout'); srv.net = true;
      assert(kept(a) && a.alerts.length === 1, '送れていない記録があれば、片づけない');
      a = await run(b => { b.run("C.rej=[{op:'put',id:'r',day:day(0),kind:'food',data:{}}]"); }); await out(a, 'cout'); assert(kept(a) && a.alerts.length === 1, '断られた記録があれば、片づけない');
      const had = [...srv.m]; a = await run(b => { b.run('food(500,ideal(),{});save()'); return wait(); }); await out(a, 'cout'); assert(kept(a) && a.alerts.length === 1, 'サーバーが返さない古い記録があれば、片づけない');
      srv.m.clear(); had.forEach(([k, v]) => srv.m.set(k, v)); // 古い記録は、この場合だけ
      a = await run(); a.run('globalThis').setTimeout = f => setTimeout(f, 1); a.run('stopSheet()'); a.click('cout'); a.run('closeSheet()'); await new Promise(ok => setTimeout(ok, 400)); assert(kept(a), '確かめている間に窓を閉じたら、片づけない');
      a = await run(); await out(a, 'cswitch', 'e'.repeat(48)); assert(a.reloads === 1 && a.run("sessionStorage.getItem('karada.next')") === 'e'.repeat(48) && !a.store['karada.cloud']);
      console.log('ok  ログアウトと切りかえは、全部がクラウドにあるときだけ片づけ、クラウドの記録は消さない');
    }
  }
})().catch(e => { console.error('NG', e.message); process.exit(1); });
