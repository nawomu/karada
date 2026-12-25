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
    assert.strictEqual(app2.run('cbusy'), 'send', '送っている間は、通信中の印が「送り」');
    app2.run("C={token:'new',known:{},queue:[],rev:2,sent:JSON.stringify(settingsOut())}; cstat='ok'; cbusy='recv'; cown=C"); // 新しい控えが、受けている途中とする
    hold(new TypeError('net')); await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(app2.run('cstat'), 'ok', '古い通信の失敗で、新しい側を「つながっていない」にしない');
    assert.strictEqual(app2.run('cbusy'), 'recv', '古い通信が、新しい側の通信中の印を下ろさない');
    console.log('ok  つなぎ直したあと、古い通信が新しい側の印を変えない');
  }
})().catch(e => { console.error('NG', e.message); process.exit(1); });
