#!/usr/bin/env node
/* でたらめ操作(モンキーテスト)。画面に出ているボタンと欄を、種を決めた乱数で押し続ける。
   node tests/monkey.js                         … 種1〜3、各3000手
   node tests/monkey.js --seed 7 --steps 5000   … 種7だけ。同じ種なら同じ操作
   node tests/monkey.js --seeds 20              … 種1〜20
   --every N   N手ごとに確かめる(はじめは 10)
   --sync      偽のサーバーを使い、2台の端末の操作と同期も試す(--rejoin を足すと、とちゅうでクラウド保存をやめて、同じIDで入り直す)
   --sns       みんなの日記(試し)のスイッチを入れて、参加した所から始める。出す・反応・通報・運営の判断・やめる、も混ぜる
   --lineup F  --sns と一緒に。種ごとの終わりの、見本の裏側の表の控えを、ファイル F に書く(node tests/sns_lineup.js --from F で並べる)
   --trace     手を1つずつ出す
   失敗すると、種・何手目・直前の15手を出し、終了コード1。同じ中身の失敗は1回だけ数える。
   本物のクラウドにはつながない(通信は全部、この中の偽物)。 */
'use strict';
const nodeCrypto = require('crypto');
const { makeHarness, rng, tags, datasetOf, shownHTML } = require('./harness.js');
const LINEUP = require('./sns_lineup.js');

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i < 0 ? def : argv[i + 1]; };
const has = name => argv.includes('--' + name);
const STEPS = +opt('steps', 3000), EVERY = +opt('every', 10);
const SEEDS = opt('seed') != null ? [+opt('seed')] : Array.from({ length: +opt('seeds', 3) }, (_, i) => i + 1);

const h = makeHarness();
const SNSMODE = has('sns');
/* --sns のはじめの形:スイッチを入れて、参加して、最初の3件は済んだ人(=出した日記が、ほかの人の流れにも出る) */
const SNSSTART = "S.type=cleanType({goal:'lose',pace:'easy',tags:[]});snsSwitch(true);snsTook('sn_join',snsMock.call('sn_join',{p_name:'モンキー',p_agree:true}));for(const i of [1,2,3])snsMock.call('sn_admin_rule',{p_who:SNSME.who,p_id:'seen-'+i,p_verdict:'ok'})";

/* 欄に入れる言葉と数。印 <xss と "onxss=" が画面の HTML にそのまま出たら、逃がし忘れ */
const WORDS = ['卵', 'ごはん', 'なっとう', '鮭と卵焼き 1杯', 'ラーメン2杯とビール', 'とても長い名前の食べ物'.repeat(6),
  '<xss1 onerror=1>', '"onxss="1', "' onxss='1", '</textarea><xss2>', '🍣👨‍👩‍👧‍👦', 'مرحبا', '１２３', '&amp;', '$& $1 %s', '　', '', 'a\nb\nc', '納豆、ごはん大盛り、味噌汁'];
const NUMS = ['', '0', '1', '-5', '30', '100', '150.5', '１２０', '１．５', '1,200', '99999', '1e9', '0.0001', 'abc', '5000', '5001', '10000', '10001', '299.9', '20', '19.9', 'Infinity', 'NaN'];

const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined && !(v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]) && !Object.keys(v[k]).length)).map(k => [k, canon(v[k])])) : v);
function firstDiff(a, b, at = 'S') {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDiff(a[k], b[k], `${at}.${k}`);
      if (d) return d;
    }
  }
  return `${at}: いま ${JSON.stringify(a)?.slice(0, 80)} / 読み直すと ${JSON.stringify(b)?.slice(0, 80)}`;
}

/* ===== 1台の端末 ===== */
let SERVER = null; // --sync の間は、開き直した端末もはじめから偽のサーバーにつなぐ
function device(r, store, server = SERVER) {
  const app = h.load(store && store['karada.v1'], store);
  const g = app.run('globalThis');
  app.r = r;
  app.exported = null;
  app.run('Math').random = () => r();
  g.confirm = () => r.chance(0.8);
  g.prompt = () => (r.chance(0.15) ? null : r.pick(WORDS));
  g.alert = m => app.alerts.push(String(m));
  g.crypto = { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = r.int(256); return a; } };
  g.FileReader = class { readAsText(f) { this.result = f.text; this.onload(); } };
  g.Intl = Intl;
  if (server) g.fetch = server.fetch;
  if (SNSMODE && !(store && store['karada.v1'])) app.run(SNSSTART);
  return app;
}
/* 偽のサーバー(アプリの crpc が呼ぶ関数だけ) */
function fakeServer() {
  const s = { entries: new Map(), settings: {}, rev: 1, calls: 0, seq: new Map(), gone: new Map() };
  const reply = body => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(body)) });
  s.fetch = (url, init) => {
    s.calls++;
    const fn = url.split('/rpc/')[1], a = JSON.parse(init.body);
    if (fn === 'kr_put') { s.entries.set(a.p_id, { id: a.p_id, day: a.p_day, kind: a.p_kind, data: a.p_data }); s.rev++; s.seq.set(a.p_id, s.rev); s.gone.delete(a.p_id); return reply(null); }
    if (fn === 'kr_del') { s.rev++; if (s.entries.delete(a.p_id)) s.gone.set(a.p_id, s.rev); return reply(null); }
    if (fn === 'kr_settings') { s.settings = a.p_settings; s.rev++; return reply(null); }
    if (fn === 'kr_join' || fn === 'kr_pull') {
      if (fn === 'kr_pull' && a.p_rev === s.rev) return reply({ same: true, ai: false, rev: s.rev, settings: s.settings });
      return reply({ rev: s.rev, ai: false, settings: JSON.parse(JSON.stringify(s.settings)), entries: JSON.parse(JSON.stringify([...s.entries.values()])) });
    }
    if (has('rejoin') && /^sn_(?!put$)/.test(fn)) return Promise.resolve({ ok: false, status: 400, text: () => Promise.resolve('{"message":"off"}') }); // みんなの日記は無いサーバー(やめると見本から本物へ切りかわり、空の返事で止まるため)
    if (fn === 'kr_changes') { // 変わった分だけ(server/draft_foundation.sql の kr_changes と同じ形。ページ分けは無し)
      if (a.p_since > s.rev) return reply({ rev: s.rev, full: true, entries: [...s.entries.values()] });
      if (a.p_since === s.rev) return reply({ rev: s.rev, same: true });
      return reply({ rev: s.rev, upto: s.rev, more: false, ai: false, entries: [...s.entries.values()].filter(e => s.seq.get(e.id) > a.p_since), gone: [...s.gone].filter(([, n]) => n > a.p_since).map(([id]) => id) });
    }
    return reply(null);
  };
  return s;
}

/* ===== 画面に出ている物 ===== */
function controls(app) {
  const html = shownHTML(app), open = app.run('document.body.classList.contains("open")');
  const acts = [], fields = [];
  for (const t of tags(html)) {
    if (t.attrs['data-act']) acts.push({ ...datasetOf(t.attrs) });
    if (t.tag === 'input' || t.tag === 'textarea') fields.push({ id: t.attrs.id || '', data: datasetOf(t.attrs), type: t.attrs.type || t.tag, value: t.attrs.value, max: +t.attrs.maxlength || 0 });
  }
  if (!open) for (const v of ['today', 'history', 'goals', 'settings'].concat(app.run('snsOn()') ? ['sns'] : [])) acts.push({ act: 'tab', v });
  return { acts, fields, open };
}
// クラウドと AI の住所は --sync で別に試す。ファイルを選ぶ欄は、ここでは開けない
const SKIP = new Set(['cstart', 'cjoin', 'cjoingo', 'cstopgo', 'cout', 'cswitch', 'aimake', 'aioff']);

function type(app, f) {
  const r = app.r;
  if (f.type === 'file') return '';
  const numeric = /^(g|min|kc|xg|wt|gw|gdw|w|dk|dm|em|ek|plankc|nf-per|nf-\d+|rg-\d+)$/.test(f.id) || f.data.t != null || f.data.si != null || f.data.bg != null || (f.data.xi != null && f.data.f !== 'n');
  let value = numeric ? (r.chance(0.75) ? r.pick(NUMS) : String(r.int(600))) : r.pick(WORDS);
  if (f.max) value = value.slice(0, f.max); // ブラウザは maxlength より長くは打てない(長すぎる値は tests/hostile.js で試す)
  let el;
  if (f.id) el = app.$('#' + f.id);
  else if (f.data.si != null) el = app.$(`[data-si="${f.data.si}"]`);
  else el = app.$(`[data-t="${f.data.t}"][data-j="${f.data.j}"][data-xi="${f.data.xi}"]`);
  el.value = value;
  el.dataset = { ...f.data };
  el.id = f.id;
  // 欄そのものを渡す(アプリが el.value を書き直すため)
  app.input(el);
  if (r.chance(0.8)) app.change(el);
  return `入力 ${f.id || JSON.stringify(f.data)} = ${JSON.stringify(value).slice(0, 30)}`;
}

const SHEETS = [
  ['食事を足す', a => `foodSheet(${a.r.int(4)})`], ['運動を足す', () => 'exSheet()'], ['予定', () => 'planSheet()'],
  ['投稿', a => `postSheet('m${a.r.int(4)}')`], ['雑談', () => 'chatSheet()'], ['理由', () => 'whySheet()'],
  ['栄養の内訳', a => `nutSheet(${a.r.int(37)},${a.r.pick([0, 3, 7, 30])})`], ['画像カード', () => 'cardSheet(cur)'],
  ['セットに保存', a => `(m=>{foodSheet(m);fs.setRet='close';setOpen(null,mealIts())})(${a.r.int(4)})`],
  ['AIの取り込み', () => 'aiSheet()'], ['記録を直す', () => '{const d=getDay(cur),e=d.foods[0];if(e)editFood(e.id)}'],
  ['運動を直す', () => '{const d=getDay(cur),e=d.ex[0];if(e)editEx(e.id)}'],
  ['投稿(運動)', () => "{const e=getDay(cur).ex[0];if(e)postSheet('x:'+e.id)}"],
  // みんなの日記(試し):スイッチを入れる・参加する・開く・人のページ・メニュー・設定。返事は約束なので、少し後の手で画面に出る
  ['みんな:入れる', () => "snsSwitch(true);tab='sns';render()"], ['みんな:参加', a => `if(snsOn())snsApi.join(${JSON.stringify(a.r.pick(WORDS).slice(0, 20) || 'x')},true).then(()=>{tab='sns';render()},()=>{})`],
  ['みんな:開く', () => "if(snsOn()){tab='sns';render()}"], ['みんな:人', a => `if(snsMember())snsOpenPage(${a.r.chance(0.3) ? "''" : "'demo-'+SNSDEMO.people[" + a.r.int(12) + "][0]"})`],
  ['みんな:メニュー', () => "{const e=(snsV.items||[]).find(e=>!e.mine);if(e)snsMenuSheet(e.who,e.id)}"], ['みんな:設定', () => 'snsSetSheet()'], ['みんな:歯車', () => 'snsSetSheet(false,true)'], ['みんな:切る', a => (a.r.chance(0.2) ? 'snsSwitch(false)' : '0')],
];
/* --sns の時だけ混ぜる手。裏側が断るのは、ふつうの事(not_found など)。それ以外の失敗は、そのまま落とす */
const SNSSAFE = code => `try{${code}}catch(e){if(!/^(off|not_member|stopped|not_found|cannot|busy|closed|bad_arg|bad_name|bad_agree)$/.test(e&&e.message))throw e}`;
const snsOther = a => "'demo-'+SNSDEMO.people[" + a.r.int(12) + "][0]";
const snsMine = a => `(L=>L[${a.r.int(50)}%Math.max(1,L.length)])(snsMock.tables().posts.filter(e=>SNSME&&e.who===SNSME.who))`;
const snsAny = a => `(L=>L[${a.r.int(500)}%Math.max(1,L.length)])(snsMock.tables().posts)`;
const SNSMOVES = [
  ['開く', () => "if(snsOn()){if(document.body.classList.contains('open'))closeSheet();tab='sns';render()}"],
  ['日記を出す', a => `if(cur<=TODAY())putPost(cur,'m${a.r.int(4)}',${JSON.stringify(a.r.pick(WORDS) || 'ひとこと')},false,null,${JSON.stringify(a.r.pick(['flow', 'flow', 'page', '']))});render()`],
  ['運動の日記を出す', a => `{const e=getDay(cur).ex[${a.r.int(5)}];if(e&&cur<=TODAY())putPost(cur,'x:'+e.id,'やった',false,null,${JSON.stringify(a.r.pick(['flow', 'flow', 'page', '']))});render()}`],
  ['ほかの人が反応する', a => `{const e=${snsMine(a)};if(e)snsMock.call('sn_react',{p_who:e.who,p_id:e.id,p_gb:${a.r.pick([1, -1, 0, null])},p_em:${JSON.stringify(a.r.pick(['joy', 'love', 'shock', '', null]))}},${snsOther(a)})}`],
  ['ほかの人が通報する', a => `{const e=${a.r.chance(0.5) ? snsMine(a) : snsAny(a)};if(e)snsMock.call('sn_report',{p_who:e.who,p_id:e.id,p_why:${JSON.stringify(a.r.pick(['harass', 'starve', 'ad', 'other']))}},${snsOther(a)})}`],
  ['ほかの人がフォロー・ブロックする', a => `if(SNSME&&SNSME.who)snsMock.call(${JSON.stringify(a.r.pick(['sn_follow', 'sn_follow', 'sn_block', 'sn_mute']))},{p_who:SNSME.who,p_on:${a.r.chance(0.6)}},${snsOther(a)})`],
  ['自分がフォロー・流れに出さない・見えなくする', a => `if(snsMember())snsApi[${JSON.stringify(a.r.pick(['follow', 'follow', 'mute', 'block']))}](${snsOther(a)},${a.r.chance(0.7)}).then(()=>{if(tab==='sns'){snsV.items=null;render()}},()=>{})`],
  ['自分が反応・通報する', a => `{const e=${snsAny(a)};if(e&&snsMember())${a.r.chance(0.75) ? `snsApi.react(e.who,e.id,${a.r.pick([1, -1, -1, 0])},${JSON.stringify(a.r.pick(['joy', 'sad', '', null]))})` : "snsApi.report(e.who,e.id,'other')"}.catch(()=>{})}`],
  ['運営が日記を判断する', a => `{const e=${snsAny(a)};if(e)snsMock.call('sn_admin_rule',{p_who:e.who,p_id:e.id,p_verdict:${JSON.stringify(a.r.pick(['ok', 'ok', 'hide']))}})}`],
  ['運営が人を止める・戻す', a => `snsMock.call('sn_admin_rule',{p_who:${a.r.chance(0.25) ? '(SNSME&&SNSME.who)||' + snsOther(a) : snsOther(a)},p_id:null,p_verdict:${JSON.stringify(a.r.pick(['stop', 'restore', 'restore']))}})`],
  ['新しい参加を止める・戻す', a => `snsMock.call('sn_admin_gate',{p_closed:${a.r.chance(0.3)},p_why:''})`],
  ['やめる', a => (a.r.chance(0.3) ? "if(snsMember())snsApi.leave().then(()=>render(),()=>{})" : '0')],
  ['入り直す', () => "if(snsOn()&&!snsMember())snsApi.join('モンキー2',true).then(()=>render(),()=>{})"],
  ['スイッチ', a => `snsSwitch(${a.r.chance(0.75)})`],
  ['圏外にする・戻す', a => `{if(!globalThis.__send)globalThis.__send=snsBack.send;snsBack.send=${a.r.chance(0.4)}?()=>Promise.reject(new Error('Failed to fetch')):globalThis.__send}`],
];
function snsMove(app) { const [name, code] = app.r.pick(SNSMOVES); app.run(SNSSAFE(code(app))); return `みんな ${name}`; }
/* みんなの日記の決まり(設計の9章)を、今の状態で確かめる。見つけた物を、文の並びで返す。スイッチを入れていなければ、何も見ない。
   表の抜け・重複・相手のいない行は、tests/sns_lineup.js が見る(check の中で呼ぶ。決まりは、そちらの1か所) */
const SNSCHECK = `(()=>{if(!snsOn())return [];const out=[],T=snsMock.tables(),who=new Set(T.people.map(p=>p.who)),me=T.me&&T.me.state==='on'?T.me.who:null;
  const note=id=>{for(const D of Object.values(S.days))for(const n of D.notes||[])if(n.id===id)return n;return null};
  const flow=(tab,same,as)=>{const L=[];let next=null,i=0;try{do{const r=snsMock.call('sn_flow',{p_tab:tab,p_same:same,p_next:next},as);L.push(...r.items);next=r.next}while(next&&++i<100)}catch(e){if(!/^(not_member|stopped)$/.test(e.message))throw e}if(next)out.push('流れの続きが終わらない');return L};
  if(me&&snsMember())for(const [tab,same] of [['all',false],['all',true],['follow',false]]){const seen=new Set();let prev=null;
    for(const e of flow(tab,same)){const k=e.who+'|'+e.id,w=tab+(same?'(同じタイプ)':'')+' '+k;
      if(seen.has(k))out.push('流れに同じ日記が2回: '+w);seen.add(k);
      if(e.pub!=='flow')out.push('流れに、流れへ出していない日記: '+w);
      if(prev&&e.out_at>prev)out.push('流れが新しい順でない: '+w);prev=e.out_at;
      if(!String(e.text).split('\\n').every(l=>Array.from(l).length<=LIMITS.snsSay))out.push('流れに長い文: '+w);
      if(e.mine){const n=note(e.id);if(!n||n.pub!=='flow')out.push('出す印の無い自分の日記が流れに: '+w)}
      else{if(T.block.some(b=>(b[0]===me&&b[1]===e.who)||(b[1]===me&&b[0]===e.who)))out.push('ブロックの相手の日記が流れに: '+w);
        if(T.mute.some(b=>b[0]===me&&b[1]===e.who))out.push('流れに出さない人の日記が流れに: '+w);
        if(T.react.some(r=>r[0]===me&&r[1]===e.who&&r[2]===e.id&&r[3]===-1))out.push('ブーした日記が流れに: '+w);
        if(T.report.some(r=>r[0]===me&&r[1]===e.who&&r[2]===e.id))out.push('通報した日記が流れに: '+w);
        if(T.stop.includes(e.who))out.push('止められた人の日記が流れに: '+w);
        if(tab==='follow'&&!T.follow.some(f=>f[0]===me&&f[1]===e.who))out.push('フォローしていない人の日記が「フォロー中」に: '+w)}}}
  // ほかの人から見た流れ:自分の日記は、参加中で、流れに出す印の付いた物だけ
  if(T.me)for(const as of ['demo-mame','demo-yuru'])for(const e of flow('all',false,as))if(e.who===T.me.who){const n=note(e.id);
    if(!me||!snsMember())out.push('参加していないのに、ほかの人の流れに自分の日記: '+e.id);else if(!n||n.pub!=='flow')out.push('ほかの人の流れに、出す印の無い日記: '+e.id)}
  // 端末の置き場:記録に見本を混ぜない。SNS の置き場に、引き継ぎ用のIDを入れない
  if(/"demo-[a-z0-9]+"/.test(localStorage.getItem(KEY)||''))out.push('記録に、見本の番号が入っている');
  if(typeof C!=='undefined'&&C&&C.token&&((localStorage.getItem(SNSKEY)||'')+(localStorage.getItem(SNSMOCKKEY)||'')).includes(C.token))out.push('SNS の置き場に、引き継ぎ用のIDが入っている');
  return out})()`;
const AIJSON = [
  '{"foods":[{"meal":"朝食","name":"<xss3>","g":100,"kcal":200,"p":5}],"ex":[{"name":"歩く","kcal":100,"min":30}]}',
  '前置き {“foods”:[{“name”:“卵”,“kcal”:80}]} 後ろ', '{"date":"2020-01-01","foods":[{"name":"卵","kcal":1e99}]}',
  '{"foods":[{"name":"卵","kcal":-1,"g":-5}]}', '{broken', '[]', '{"foods":"x","ex":null}',
];
const SERVER_ENTRIES = (r, day) => [
  ['ai' + r.int(1e9), { day, kind: 'food', data: { n: r.pick(WORDS) || 'x', g: r.pick([0, 100, '50', -1, null]), m: r.pick([0, 1, 9, -1, '2']), v: [r.pick([0, 500, null, '120', 'x'])] } }],
  ['ai' + r.int(1e9), { day, kind: 'ex', data: { n: r.pick(WORDS), kcal: r.pick([100, -50, '200', null]), min: r.pick([30, null, -1]) } }],
  ['ai' + r.int(1e9), { day, kind: 'note', data: { text: r.pick(WORDS), re: r.pick(['m0', 'day', 'm9', '<xss>']), ai: true, at: r.pick(['09:00', '99:99']), by: r.pick(['', 'Claude', '<xss4>', 'x'.repeat(50)]) } }],
  ['ai' + r.int(1e9), { day, kind: 'note', data: { text: r.pick(WORDS) } }],
  ['w-' + day, { day, kind: 'weight', data: { kg: r.pick([60, 0, -1, '70', 1e9]) } }],
  ['hk-' + day, { day, kind: 'ex', data: { hk: true, steps: r.pick([8000, -1, '100', null]), kcal: r.pick([300, null, 1e9]) } }],
];

/* 1手。何をしたかを文で返す */
function step(app, ctx) {
  const r = app.r, x = r();
  if (!app.hist) h.withHistory(app);
  h.setNow(h.getNow() + 1000 + r.int(60000));
  if (SNSMODE && r.chance(0.2)) return snsMove(app);
  if (r.chance(0.04)) { // 端末の「戻る」。窓が無ければ外へ出るだけなので、押さない
    app.settle(); if (app.run('winN()+pageN()')) app.back(); return '端末の「戻る」'; }
  const { acts, fields, open } = controls(app);
  if (x < 0.55 && acts.length) {
    let list = acts.filter(a => !SKIP.has(a.act));
    // 閉じる・戻るばかりにならないように、押す回数を減らす
    if (r.chance(0.8)) { const inner = list.filter(a => !['close', 'back', 'tab'].includes(a.act)); if (inner.length) list = inner; }
    const byAct = [...new Set(list.map(a => a.act))];
    if (!byAct.length) return '(押す物なし)';
    const name = r.pick(byAct), a = r.pick(list.filter(y => y.act === name));
    const { act, ...data } = a;
    app.click(act, data);
    return `押す ${act} ${JSON.stringify(data).slice(0, 60)}`;
  }
  if (x < 0.75 && fields.length) return type(app, r.pick(fields));
  if (x < 0.86) {
    if (open && r.chance(0.6)) { app.run('userClose()'); return '閉じる'; }
    const [name, code] = r.pick(SHEETS);
    if (open) app.run('closeSheet()');
    app.run(code(app));
    return `開く ${name}`;
  }
  if (x < 0.90) { // 記録をまとめて足す(はじめの画面ばかりにならないように)
    const n = 1 + r.int(5);
    app.run(`{const k=${r.int(20)};for(let i=0;i<${n};i++)food(k,FOODS[${r.int(900)}+i].slice(2),{id:uid(),n:FOODS[${r.int(900)}+i][0],m:${r.int(4)}});if(${r.chance(0.5)})exr(k,${r.int(500)},{id:uid()});if(${r.chance(0.4)})(S.weights||(S.weights={}))[day(k)]=${50 + r.int(30)};save()}`);
    return `記録を足す ${n}件`;
  }
  if (x < 0.92) {
    const d = r.pick([-400, -31, -8, -2, -1, 1, 2, 8, 400]);
    h.setNow(h.getNow() + d * 864e5); app.run('dayCheck()');
    return `時計を${d}日動かす`;
  }
  if (x < 0.93) { app.run(`cur=shift(TODAY(),${r.pick([-500, -30, -7, -1, 0, 1, 7, 60])});if(document.body.classList.contains("open"))closeSheet();render()`); return '日を移る'; }
  if (x < 0.945) {
    const list = SERVER_ENTRIES(r, app.run(`shift(TODAY(),-${r.int(5)})`));
    const [id, e] = r.pick(list);
    app.run('globalThis').__e = JSON.stringify(e);
    app.run(`{const id=${JSON.stringify(id)};delLocals(new Set([id]));putLocal(id,JSON.parse(__e));hkSync();save()}`); // アプリの取りこみと同じで、ヘルスケアの分も運動に反映する
    return `サーバーから届く ${id} ${JSON.stringify(e).slice(0, 80)}`;
  }
  if (x < 0.955) { // AI の答えを貼る
    if (open) app.run('closeSheet()');
    app.run('aiSheet()');
    const t = r.pick(AIJSON);
    app.$('#aiin').value = t;
    app.click('aiparse');
    if (r.chance(0.7)) app.click('aiadd');
    return `AIの答え ${t.slice(0, 40)}`;
  }
  if (x < 0.97) { // 書き出して、読み込みなおす
    const n = app.files.length;
    app.click('export');
    if (app.files.length === n) return '書き出し(なし)';
    let text = app.files[app.files.length - 1];
    app.files.length = 0;
    const broken = r.chance(0.25);
    if (broken) text = r.pick([text.slice(0, r.int(text.length)), '{"days":[]}', 'null', '{}', '{"days":{"2026-01-01":null},"sets":"x","myFoods":[1,2]}', text.replace(/"days":\{/, '"days":{"zzz":{},'), '{"days":{},"kcal":"abc","my":{"0":"x"},"pins":[999,-1],"weights":{"2026-01-01":"x"}}']);
    app.run('globalThis').confirm = () => true;
    const before = JSON.parse(text === app.run(`localStorage.getItem(KEY)`) ? text : app.run('JSON.stringify(S)'));
    app.change({ id: 'imp', files: [{ text }], value: '' });
    app.run('globalThis').confirm = () => r.chance(0.8);
    if (!broken) {
      const after = app.json('S');
      Object.values(before.days || {}).forEach(D => (D.notes || []).forEach(n => { delete n.pub; })); // 読み込みは、公開の印を落とす(読み直した後に残っていたら、ここで違いになる)
      for (const k of ['days', 'myFoods', 'sets', 'exSets', 'weights', 'my']) {
        const d = firstDiff(canon(before[k]), canon(after[k]), k);
        if (d) throw new Error(`書き出して読み込むと変わる: ${d}`);
      }
    }
    return broken ? `壊れたファイルを読み込む ${text.slice(0, 40)}` : '書き出して読み込む';
  }
  if (x < 0.985) { // 開き直す
    // 案内の段階(guide)は、画面を描くと進むので比べない
    // ヘルスケアの分は、開いたときに hkSync が運動へ入れる(ほかの運動を消した日など)。同じ処理をしてから比べる。端末に残した物(app.store)は、そのまま
    const store = { ...app.store }; app.run('hkSync()');
    const before = canon({ ...app.json('S'), guide: 0 });
    const next = device(r, store); h.withHistory(next, app.hist); // 履歴は、読み直しても残る
    const d = firstDiff(before, canon({ ...next.json('S'), guide: 0 }));
    ctx.app = next;
    if (d) throw new Error(`開き直すと変わる: ${d}`);
    return '開き直す';
  }
  // 別の端末へ送る形にして戻す
  const other = h.load();
  other.run('globalThis').__in = JSON.stringify({ e: app.json('localEntries()'), s: app.json('settingsOut()') });
  other.run('{const {e,s}=JSON.parse(__in);useSettings(s,null);Object.entries(e).forEach(([id,x])=>putLocal(id,x))}');
  const d1 = firstDiff(canon(app.json('localEntries()')), canon(other.json('localEntries()')), '記録');
  if (d1) throw new Error(`送る形にして戻すと変わる: ${d1}`);
  const d2 = firstDiff(canon(app.json('settingsOut()')), canon(other.json('settingsOut()')), '設定');
  if (d2) throw new Error(`送る形にして戻すと変わる: ${d2}`);
  return '送って戻す';
}

/* ===== 確かめること ===== */
function check(app) {
  const bad = [];
  const state = app.json('S');
  const cleaned = canon(app.json('cleanState(JSON.parse(JSON.stringify(S)))'));
  const d = firstDiff(canon(state), cleaned);
  if (d) bad.push(`自分の読み込みの決まりを通らない値がある: ${d}`);
  const nonfinite = app.run(`(()=>{const out=[];Object.keys(S.days).forEach(k=>{const x=totals(S.days[k]);if(![...x.t,x.ex].every(Number.isFinite))out.push(k)});
    const walk=(v,p)=>{if(typeof v==='number'&&!Number.isFinite(v))out.push(p+'='+v);else if(v&&typeof v==='object')Object.keys(v).forEach(k=>walk(v[k],p+'.'+k))};walk(S,'S');return out.slice(0,3).join(',')})()`);
  if (nonfinite) bad.push(`数でない値: ${nonfinite}`);
  const dup = app.run(`(()=>{const seen=new Set(),out=[];Object.values(S.days).forEach(d=>[...d.foods,...d.ex,...(d.notes||[])].forEach(e=>{if(seen.has(e.id))out.push(e.id);seen.add(e.id)}));return out.slice(0,3).join(',')})()`);
  if (dup) bad.push(`同じ id が2つ: ${dup}`);
  for (const m of app.json(SNSCHECK)) bad.push(`みんなの日記: ${m}`);
  if (SNSMODE) {
    const snap = app.json(LINEUP.COLLECT), T = snap.tables, rows = T.follow.length + T.block.length + T.mute.length + T.react.length + T.report.length + T.posts.length;
    for (const m of LINEUP.problems(snap)) bad.push(`みんなの日記の表: ${m}`);
    if (rows >= RICH.rows) RICH = { rows, snap };   // 行がいちばん多かった時の控え(終わりは、やめた後・スイッチを切った後で、行が少ない事が多い)
  }
  let size = 0;
  for (const [k, v] of Object.entries(app.store)) {
    size += k.length + String(v).length;
    if (/^karada\.bulk/.test(k)) continue; // 「まとめて書く」の書きかけは、打った文のまま置く(JSON ではない)
    try { JSON.parse(v); } catch (e) { bad.push(`保存の中身が JSON でない: ${k}`); }
  }
  if (size > 4.5e6) bad.push(`保存が大きすぎる: ${size}字`);
  // 画面:いま出ている物と、3つの画面
  const screens = [['いまの画面', shownHTML(app)]];
  const tab = app.run('tab');
  for (const v of ['today', 'history', 'goals', 'settings'].concat(app.run('snsOn()') ? ['sns'] : [])) { app.run(`tab='${v}'`); screens.push([v, app.view()]); }
  app.run(`tab='${tab}';render()`);
  for (const [where, html] of screens) {
    try { h.clean(html, where); } catch (e) { bad.push(`画面に出てはいけない字: ${e.message.slice(0, 160)}`); }
    const xss = html.match(/.{0,50}(<xss|"onxss="|' onxss=').{0,30}/);
    if (xss) bad.push(`逃がし忘れ(${where}): ${xss[0]}`);
    // 言葉の差しこみ忘れ。入力した言葉に {…} は入れていない
    const ph = h.textOf(html).match(/.{0,30}\{[a-zA-Z_]+\}.{0,20}/);
    if (ph) bad.push(`{…} がそのまま(${where}): ${ph[0].trim()}`);
  }
  for (const a of app.alerts.splice(0)) if (/NaN|undefined|\[object |\{[a-z]+\}/.test(a)) bad.push(`お知らせの文がおかしい: ${a}`);
  const out = app.run("csvText(0)+mdText(XSPANS[0][0])+aiText()").match(/.{0,40}(NaN|undefined|\[object ).{0,40}/);
  if (out) bad.push(`書き出しの文がおかしい: ${out[0]}`);
  return bad;
}

const SNAPS = []; // --lineup:種ごとに、行がいちばん多かった時と、終わりの、表の控え
let RICH = { rows: 0, snap: null };
const failures = new Map();
function fail(seed, n, msg, log) {
  // 数や id の違いだけの失敗は、同じものとして数える
  const key = msg.replace(/(ai)?\d+|[a-z0-9]{8,}/g, '#').slice(0, 70);
  if (failures.has(key)) { failures.get(key).count++; return; }
  failures.set(key, { seed, n, msg, log: log.slice(-15), count: 1 });
}
process.on('unhandledRejection', e => fail(-1, 0, '受け止めていない失敗: ' + (e && e.stack || e).toString().slice(0, 300), []));

async function runSeed(seed) {
  SERVER = null;
  const r = rng(SNSMODE ? seed * 104729 + 7 : seed);
  h.setNow(new Date(2026, 2, 15, 12, 0).getTime());
  const ctx = { app: device(r) };
  let log = [];
  for (let n = 1; n <= STEPS; n++) {
    let did = '';
    try {
      did = step(ctx.app, ctx);
      ctx.app.flush();
      if (ctx.app.hist) { ctx.app.settle(); const w = ctx.app.run('winN()+pageN()'), i = ctx.app.hist.i; if (w !== i || ctx.app.hist.left) throw new Error(`窓の数と履歴の段が合わない: 窓と重ねた画面${w} 履歴${i}`); }
      if (SNSMODE) for (let i = 0; i < 12; i++) await null;   // 裏側の返事(約束)を、次の手の前に届ける
      log.push(`${n}: ${did}`);
      if (has('trace')) console.log(`${n}: ${did}`);
      if (n % EVERY === 0 || n === STEPS) {
        const bad = check(ctx.app);
        if (bad.length) { bad.forEach(b => fail(seed, n, b, log)); ctx.app = device(r); log = []; }
      }
    } catch (e) {
      const where = String(e.stack || '').match(/index\.html<script>:\d+:\d+/);
      fail(seed, n, `${e.message}${where ? ' @ ' + where[0] : ''}`, log.concat(`${n}: (この手で失敗) ${did}`));
      ctx.app = device(r); log = [];
    }
    if (n % 200 === 0) await new Promise(ok => setImmediate(ok));
    // 記録が増えすぎると遅いので、ときどき新しい端末に
    if (n % 1500 === 0) { ctx.app = device(r); log = []; }
  }
  if (SNSMODE) { if (RICH.snap) SNAPS.push({ seed, n: '行がいちばん多かった時', snap: RICH.snap }); SNAPS.push({ seed, n: STEPS + '手目(終わり)', snap: ctx.app.json(LINEUP.COLLECT) }); RICH = { rows: 0, snap: null }; }
}

/* ===== 2台の端末と偽のサーバー ===== */
async function syncSeed(seed, rounds) {
  const r = rng(seed * 7919);
  h.setNow(new Date(2026, 2, 15, 12, 0).getTime());
  const server = fakeServer(), token = 'ab'.repeat(24);
  SERVER = server;
  const devs = [device(r, null, server), device(r, null, server)];
  const settle = async a => { for (let i = 0; i < 40; i++) await new Promise(ok => setImmediate(ok)); if (a) await a.run('cloudPull()'); for (let i = 0; i < 40; i++) await new Promise(ok => setImmediate(ok)); };
  for (const d of devs) { d.run(`cloudStart('${token}')`); await settle(d); }
  let log = [], past = ''; // past = これまでに「395日より前」になったことのある、いちばん新しい日(時計は前にも後ろにも動く)
  const limitNow = () => devs.map(d => d.run('shift(TODAY(),-CLOUDKEEP)')).sort()[1];
  for (let n = 1; n <= rounds; n++) {
    const who = r.int(2), ctx = { app: devs[who] };
    try {
      for (let i = 0, m = 1 + r.int(8); i < m; i++) {
        const did = step(ctx.app, ctx);
        ctx.app.flush();
        log.push(`${n}.${who}: ${did}`);
        if (limitNow() > past) past = limitNow();
        if (ctx.app !== devs[who]) { ctx.app.run('globalThis').fetch = server.fetch; devs[who] = ctx.app; }
      }
      if (devs[who].run('!!C')) await settle(devs[who]);
      if (has('rejoin') && r.chance(0.3)) { devs[who].run('cloudStop();closeSheet();render()'); log.push(`${n}.${who}: クラウド保存をやめる`); }
      if (n % 5) continue;
      for (const d of devs) if (d.run('!C')) {
        // やめている間に足した・直した記録(控えのしるしと今がちがう物)は、入り直しても1件も減らない。雑談は番号が変わることがあるので、文で見る
        const keep = has('rejoin') ? d.json("(L=>L?Object.entries(localEntries()).filter(([id,e])=>L.k[id]!==leftSig(e)).map(([id,e])=>[id,CHATID.test(id)?e.data.text:leftSig(e)]):[])(leftRead())") : [];
        d.run(`cloudStart('${token}')`); await settle(d);
        const lost = keep.filter(([id, v]) => !d.run(`(id=>CHATID.test(id)?Object.values(localEntries()).some(e=>e.data.chat&&e.data.text===${JSON.stringify(v)}):localEntries()[id]&&leftSig(localEntries()[id])===${JSON.stringify(v)})(${JSON.stringify(id)})`));
        if (lost.length) throw new Error(`入り直したら、やめている間の記録が無い: ${JSON.stringify(lost.slice(0, 3))}`);
      }
      for (let i = 0; i < 4; i++) for (const d of devs) { d.run('comm.clear()'); await settle(d); }
      // 395日より前の日は、端末に残す決まり(applyServer。確認事項「残す範囲」)なので、2台で違ってよい
      // 時計が進んでいる間に残した日は、時計が戻ると範囲の中に入る。サーバーの版が同じままだと取り直さないので、その日だけは、取り直させてからくらべる
      const same = (from, what) => {
        const [a, b] = devs.map(d => canon(Object.fromEntries(Object.entries(d.json('localEntries()')).filter(([, e]) => e.day > from))));
        const d1 = firstDiff(a, b, '記録');
        if (d1) throw new Error(`2台の記録が合わない${what}: ${d1}`);
      };
      const limit = limitNow();
      same(past > limit ? past : limit, '');
      if (past > limit) { for (let i = 0; i < 2; i++) for (const d of devs) { d.run('C.rev=-1'); await settle(d); } same(limit, '(取り直した後)'); }
      const [sa, sb] = devs.map(d => canon(d.json('settingsOut()')));
      // いまの体重は「いちばん新しい体重の記録」から決まる。その記録が395日より前なら、端末ごとに違ってよい
      if (devs.some(d => d.run("(Object.keys(S.weights||{}).sort().pop()||'')<=shift(TODAY(),-CLOUDKEEP)"))) { delete sa.weight; delete sb.weight; }
      if (has('rejoin')) continue; // 入り直しは、記録だけを見る。設定は、オフの項目やこの端末で登録した番号が、入り直しで合わないことがある(版246の前から。確認事項.md)
      const d2 = firstDiff(sa, sb, '設定');
      if (d2) throw new Error(`2台の設定が合わない: ${d2}`);
    } catch (e) {
      fail(seed, n, '[同期] ' + e.message, log);
      return;
    }
  }
}

(async () => {
  const t0 = Date.now();
  for (const seed of SEEDS) await runSeed(seed);
  if (has('sync')) for (const seed of SEEDS) await syncSeed(seed, +opt('rounds', 60));
  console.log(`でたらめ操作${SNSMODE ? '(みんなの日記)' : ''}: 種 ${SEEDS.join(',')} × ${STEPS}手${has('sync') ? ' + 2台の同期' : ''}(${Math.round((Date.now() - t0) / 1000)}秒、${h.htmlFile})`);
  for (const f of failures.values()) console.log(`\nNG 種${f.seed} ${f.n}手目(同じ失敗 ${f.count}回)\n   ${f.msg}\n   直前の手:\n     ${f.log.join('\n     ')}`);
  if (opt('lineup')) require('fs').writeFileSync(opt('lineup'), JSON.stringify(SNAPS));
  console.log(failures.size ? `\n失敗 ${failures.size}種類` : '失敗 0');
  process.exit(failures.size ? 1 : 0);
})();
