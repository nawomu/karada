#!/usr/bin/env node
/* みんなの日記(SNS。試し)の、並べて確かめる点検。
   見本の裏側(index.html の snsMock)の全部の表を、全部の行と列で並べて、次の5つを数える。
     抜け     … 入っているはずの列が空
     重複     … 同じ鍵の行が2つ
     相手なし … つながる相手のいない行(いない人へのフォロー、無い日記への気持ちの絵 など)
     一覧に無い … 定義の一覧に無い鍵(気持ちの絵・通報の理由・出し方・状態・タイプ など)
     食い違い … 2つの表が合っていない(止めた印と判断、ブロックした相手へのフォロー など)
   「知らせ」は、決まりどおり残る行(消した日記への通報・判断・ブー、はじめて出した時刻)。数えるだけで、失敗にしない。

   node tests/sns_lineup.js                      … 見本の初めの状態(参加の前と、参加した直後)を並べる。--at 23:55 で、開く時刻を変えられる
   node tests/sns_lineup.js --monkey             … でたらめ操作(node tests/monkey.js --sns)の後の状態を並べる(--seed 1 --steps 600 で変えられる)
   node tests/sns_lineup.js --from <控え.json>   … monkey.js --lineup <ファイル> が書いた控えを並べる
   node tests/sns_lineup.js --csv [フォルダー]    … 表を CSV に書き出す(Excel で開ける)。初めの置き先は、OS の一時の置き場。リポジトリの中には書かない
   node tests/sns_lineup.js --short              … 表を出さず、数だけ出す
   node tests/sns_lineup.js --map                … 見本の列と、サーバーの下書き(server/draft_sns.sql)の列の対応表を出す(流れの図.md の 10-0b と同じ物)
   見つかった物が1件でもあれば、終了コード1。本物のクラウドにはつながない。

   列の定義(SHEETS)は、ここ1か所。tests/run.js のテストと tests/monkey.js の確かめも、ここを読む。 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.join(__dirname, '..');

/* アプリの中で動かして、表と、定義の一覧を集める文(見るだけ。何も変えない) */
const COLLECT = `(()=>{const T=snsMock.tables();return {tables:T,
  lists:{face:SNSFACES.map(x=>x[0]),feel:SNSFEELS.map(x=>x[0]),why:SNSWHYS.map(x=>x[0]),pub:SNSPUBS.map(x=>x[0]).filter(Boolean),mark:[0,1,2,3,4,5,6,7].map(n=>n.toString(2).padStart(3,'0')).filter(x=>starsOn(x)),
    types:Object.fromEntries(TYPES.map(x=>[x[0],x[2].map(y=>y[0])]))},
  names:LIMITS.snsNames,bio:[LIMITS.snsBio,LIMITS.snsBioLines],
  notes:Object.keys(S.days).flatMap(day=>(S.days[day].notes||[]).filter(n=>n.post||n.chat).map(n=>({id:n.id,day,pub:pubOf(n)||''}))),
  demo:{people:SNSDEMO.people.map(p=>p[0]),posts:SNSDEMO.posts.map(p=>[p[0],p[2],p[4].length]),reports:SNSDEMO.reports}}})()`;

/* 表と列(元はここ1か所)。k=見本の列 / need=空ではいけない / sql=下書きの「表.列」('' は、下書きに列が無い)/ note=対応のしかた */
const SHEETS = [
  { key: 'people', ja: '人', sql: 'sn_member', id: ['who'], cols: [
    { k: 'who', need: 1, sql: 'sn_member.id', note: '人の番号。見本は端末が作り、下書きはサーバーが出す' },
    { k: 'name', need: 1, sql: 'sn_member.name', note: '公開用の名前' },
    { k: 'bio', sql: 'sn_member.bio', note: '自己紹介(空でよい。やめた人は空)' },
    { k: 'face', sql: 'sn_member.face', note: '顔の絵の番号(SNSFACES の鍵。空は表示名の1字。やめた人は空)' },
    { k: 'nut', sql: 'sn_member.nut', note: '食事の栄養素を見せる印(1=見せる。やめた人は空。列は server/draft_nut.sql が足す)' },
    { k: 'state', need: 1, sql: 'sn_member.state', note: 'on / left / stopped' },
    { k: 'joined', need: 1, sql: 'sn_member.joined_at', note: 'はじめて参加した時' },
    { k: 'goal', sql: '', note: '持たない。設定のタイプを読む(下書きは _sn_type)' },
    { k: 'pace', sql: '', note: '持たない。設定のタイプを読む' },
    { k: 'tags', sql: '', note: '持たない。設定のタイプを読む' },
    { k: 'demo', sql: '', note: '見本の人の印。見本だけ' },
    { k: 'rec', sql: '', note: '見本の人の「記録◯日目」(作り物)。下書きは _sn_nth が記録から数える' }] },
  { key: 'me', ja: '自分(この端末の人の行)', sql: 'sn_member', id: ['who'], cols: [
    { k: 'who', need: 1, sql: 'sn_member.id', note: '人の表と同じ番号' },
    { k: 'name', need: 1, sql: 'sn_member.name', note: '' },
    { k: 'bio', sql: 'sn_member.bio', note: '' },
    { k: 'face', sql: 'sn_member.face', note: '' },
    { k: 'nut', sql: 'sn_member.nut', note: '' },
    { k: 'state', need: 1, sql: 'sn_member.state', note: '' },
    { k: 'joined', need: 1, sql: 'sn_member.joined_at', note: '' },
    { k: 'agreed', need: 1, sql: 'sn_member.agreed_at', note: '決まりと年齢に印を付けた時' },
    { k: 'left', sql: 'sn_member.left_at', note: 'やめた時。参加中は空' },
    { k: 'seen', sql: 'sn_member.fol_seen_at', note: 'フォロワーの一覧を最後に開いた時。空=まだ開いていない(新しいフォロワーを数える線)' }] },
  { key: 'posts', ja: '日記の出し方(出している日記)', sql: 'kr_entry', id: ['who', 'id'], cols: [
    { k: 'who', need: 1, sql: 'kr_entry.space', note: '持ち主。見本は人の番号、下書きは保存先(sn_member.space でつなぐ)' },
    { k: 'id', need: 1, sql: 'kr_entry.id', note: '日記の番号(日と欄で決まる)' },
    { k: 'day', need: 1, sql: 'kr_entry.day', note: '' },
    { k: 'slot', need: 1, sql: 'kr_entry.data', note: '日記の中の post・chat から決める' },
    { k: 'at', sql: 'kr_entry.data', note: '日記の中の at(時刻。古い日記は空)' },
    { k: 'text', sql: 'kr_entry.data', note: '日記の中の text' },
    { k: 'ats', sql: 'kr_entry.data', note: '日記の中の ats(継ぎ足した時だけ)' },
    { k: 'names', sql: '', note: '持たない。その欄の記録から、読むたびに作る' },
    { k: 'photo', sql: 'sn_photo.path', note: '見本は、端末の写真を指す印か、絵文字の絵。置き方は未決定' },
    { k: 'pub', need: 1, sql: 'kr_entry.pub', note: 'flow / page(元は日記の中の pub)' },
    { k: 'out', need: 1, sql: 'kr_entry.pub_at', note: 'はじめて出した時刻(下の表と同じ値)' },
    { k: 'nth', need: 1, sql: '', note: '持たない。記録から数える(下書きは _sn_nth)' },
    { k: 'mark', need: 1, sql: '', note: '持たない。記録から数える(下書きは _sn_mark)。朝・昼・夕の3字' }] },
  { key: 'out', ja: 'はじめて出した時刻', sql: 'sn_out', id: ['id'], cols: [
    { k: 'id', need: 1, sql: 'sn_out.entry', note: '日記の番号。日記を消しても残る' },
    { k: 'at', need: 1, sql: 'sn_out.at', note: '' }] },
  { key: 'follow', ja: 'フォロー', sql: 'sn_follow', id: ['a', 'b'], cols: [
    { k: 'a', need: 1, sql: 'sn_follow.a', note: 'した人' }, { k: 'b', need: 1, sql: 'sn_follow.b', note: '相手' }, { k: 'at', need: 1, sql: 'sn_follow.at', note: '' }] },
  { key: 'block', ja: 'ブロック', sql: 'sn_block', id: ['a', 'b'], cols: [
    { k: 'a', need: 1, sql: 'sn_block.a', note: 'した人' }, { k: 'b', need: 1, sql: 'sn_block.b', note: '相手' }, { k: 'at', need: 1, sql: 'sn_block.at', note: '' }] },
  { key: 'mute', ja: 'ミュート', sql: 'sn_mute', id: ['a', 'b'], cols: [
    { k: 'a', need: 1, sql: 'sn_mute.a', note: 'した人' }, { k: 'b', need: 1, sql: 'sn_mute.b', note: '相手' }, { k: 'at', need: 1, sql: 'sn_mute.at', note: '' }] },
  { key: 'react', ja: '反応(気持ちの絵・グー・ブー)', sql: 'sn_react', id: ['a', 'owner', 'id'], cols: [
    { k: 'a', need: 1, sql: 'sn_react.who', note: '押した人' },
    { k: 'owner', need: 1, sql: 'sn_react.space', note: '日記の持ち主。★見本は人の番号、下書きは保存先' },
    { k: 'id', need: 1, sql: 'sn_react.entry', note: '日記の番号' },
    { k: 'gb', sql: 'sn_react.gb', note: '1=グー / -1=ブー' },
    { k: 'em', sql: 'sn_react.em', note: '気持ちの絵の鍵' },
    { k: 'at', need: 1, sql: 'sn_react.at', note: '' }] },
  { key: 'report', ja: '通報', sql: 'sn_report', id: ['a', 'owner', 'id'], cols: [
    { k: 'a', need: 1, sql: 'sn_report.who', note: '通報した人' },
    { k: 'owner', need: 1, sql: 'sn_report.owner', note: '日記の持ち主(人の番号)' },
    { k: 'id', need: 1, sql: 'sn_report.entry', note: '日記の番号' },
    { k: 'why', need: 1, sql: 'sn_report.why', note: '理由の鍵' },
    { k: 'at', need: 1, sql: 'sn_report.at', note: '' }] },
  { key: 'ruling', ja: '運営の判断', sql: 'sn_ruling', id: null, cols: [
    { k: 'member', need: 1, sql: 'sn_ruling.member', note: '判断された人' },
    { k: 'entry', sql: 'sn_ruling.entry', note: '日記の番号。人への判断(stop・restore)は空' },
    { k: 'verdict', need: 1, sql: 'sn_ruling.verdict', note: 'ok / hide / stop / restore' },
    { k: 'at', need: 1, sql: 'sn_ruling.at', note: '見本の人の「問題なし」は 0(作り物)' }] },
  { key: 'stop', ja: '止められた見本の人', sql: '', id: ['who'], cols: [
    { k: 'who', need: 1, sql: 'sn_member.state', note: '下書きに表は無い。人の state が stopped' }] },
  { key: 'gate', ja: '新しい参加を止める弁', sql: 'sn_gate', id: null, cols: [
    { k: 'closed', need: 1, sql: 'sn_gate.closed', note: '' }, { k: 'why', sql: 'sn_gate.why', note: '' }, { k: 'at', need: 1, sql: 'sn_gate.at', note: '' }] },
];
/* 下書きにだけある列(見本には無い)。ここにも SHEETS にも無い列が下書きに増えたら、テストが知らせる */
const DRAFTONLY = {
  'sn_out.n': '版の番号(古い端末が、外した・消した日記をまた出せないように)。見本は、まだ持たない',
  'sn_member.renamed_at': '公開用の名前を最後に変えた時。見本は、まだ持たない',
  'sn_member.bio_at': '自己紹介を最後に変えた時(運営の一覧に出すため)。見本は、まだ持たない',
  'sn_member.name_seen_at': '運営が、変えた名前・自己紹介を見た時。見本は、まだ持たない',
  'sn_member.space': '保存先につなぐ列。見本は、端末1つ=1人なので持たない',
  'sn_out.space': '保存先につなぐ列。見本は、端末1つ=1人なので持たない',
  'kr_entry.pub_edit': '出している文が最後に変わった時(「問題なし」の後に直されたかを見る)。見本は追わない',
  'sn_photo.space': '写真の表。見本は表を持たない(端末の写真を指す印だけ)',
  'sn_photo.entry': '写真の表の、日記の番号',
  'sn_photo.at': '写真の表の、置いた時刻(30日の期限を数える)',
  'sn_ruling.id': '通し番号(並びの順)。見本は、行の並びが順',
  'sn_ruling.note': '運営のメモ。見本は持たない',
  'sn_ruling.by': '判断した運営の人。見本は持たない',
  'sn_gate.one': '「全体で1行」にするための列',
};
const KINDS = ['抜け', '重複', '相手なし', '一覧に無い', '食い違い'];
const STATES = ['on', 'left', 'stopped'], VERDICTS = ['ok', 'hide', 'stop', 'restore'], SLOTS = ['m0', 'm1', 'm2', 'm3', 'x', 'chat'];

const blank = v => v == null || v === '' || (Array.isArray(v) && !v.length);
const cell = v => (v == null ? '' : Array.isArray(v) ? v.join(' ') : String(v));

/* 控え(COLLECT の返事)を、行と列の表にして、点検する。返すのは { sheets:[{key,ja,cols,rows,blanks}], issues:[{sheet,kind,msg}], notes:[{sheet,msg}] } */
function lineup(snap) {
  const T = snap.tables, L = { ...snap.lists, bioMax: snap.bio[0], bioLines: snap.bio[1] }, issues = [], notes = [];
  const bad = (sheet, kind, msg) => issues.push({ sheet, kind, msg });
  const fyi = (sheet, msg) => notes.push({ sheet, msg });
  const rows = {
    people: T.people.map(p => ({ who: p.who, name: p.name, bio: p.bio, face: p.face, nut: p.nut ? 1 : '', state: p.state, joined: p.joined, goal: p.type && p.type.goal, pace: p.type && p.type.pace, tags: p.type && p.type.tags, demo: p.demo ? 1 : '', rec: p.rec })),
    me: T.me ? [{ who: T.me.who, name: T.me.name, bio: T.me.bio, face: T.me.face, nut: T.me.nut ? 1 : '', state: T.me.state, joined: T.me.joined, agreed: T.me.agreed, left: T.me.left, seen: T.me.seen }] : [],
    posts: T.posts.map(e => ({ who: e.who, id: e.id, day: e.day, slot: e.slot, at: e.at, text: e.text, ats: e.ats, names: e.names, photo: e.photo, pub: e.pub, out: e.out, nth: e.nth, mark: e.mark })),
    out: Object.keys(T.out || {}).map(id => ({ id, at: T.out[id] })),
    follow: T.follow.map(r => ({ a: r[0], b: r[1], at: r[2] })),
    block: T.block.map(r => ({ a: r[0], b: r[1], at: r[2] })),
    mute: T.mute.map(r => ({ a: r[0], b: r[1], at: r[2] })),
    react: T.react.map(r => ({ a: r[0], owner: r[1], id: r[2], gb: r[3], em: r[4], at: r[5] })),
    report: T.report.map(r => ({ a: r[0], owner: r[1], id: r[2], why: r[3], at: r[4] })),
    ruling: T.ruling.map(r => ({ member: r[0], entry: r[1], verdict: r[2], at: r[3] })),
    stop: (T.stop || []).map(who => ({ who })),
    gate: [{ closed: T.gate && T.gate.closed, why: T.gate && T.gate.why, at: T.gate && T.gate.at }],
  };
  const P = new Map(rows.people.map(p => [p.who, p])), me = rows.me[0] || null;
  const postKey = (who, id) => who + '|' + id, posts = new Set(rows.posts.map(e => postKey(e.who, e.id)));
  const blocked = (a, b) => rows.block.some(r => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  const listed = (sheet, col, v, list) => { if (!blank(v) && !list.includes(v)) bad(sheet, '一覧に無い', `${col} = ${cell(v)}`); };
  const time = (sheet, col, v, zero) => { if (!blank(v) && !(Number.isFinite(v) && (v > 0 || (zero && v === 0)))) bad(sheet, '食い違い', `${col} が時刻でない: ${cell(v)}`); };

  /* どの表にも当てる点検:空の列・同じ鍵 */
  const sheets = SHEETS.map(sh => {
    const R = rows[sh.key], blanks = {}, seen = new Set();
    sh.cols.forEach(c => { blanks[c.k] = R.filter(r => blank(r[c.k])).length; });
    R.forEach((r, i) => {
      const at = sh.id ? sh.id.map(k => cell(r[k])).join('|') : (i + 1) + '行目';
      sh.cols.forEach(c => { if (c.need && blank(r[c.k])) bad(sh.key, '抜け', `${c.k} が空: ${at}`); });
      if (sh.id) { if (seen.has(at)) bad(sh.key, '重複', `同じ鍵の行が2つ: ${at}`); seen.add(at); }
    });
    return { key: sh.key, ja: sh.ja, cols: sh.cols.map(c => c.k), rows: R, blanks };
  });

  /* 人 */
  rows.people.forEach(p => {
    listed('people', 'face', p.face, L.face);
    if (p.state === 'left' && p.face) bad('people', '食い違い', `やめた人の顔の絵が残っている: ${p.who}`);
    listed('people', 'state', p.state, STATES); listed('people', 'goal', p.goal, L.types.goal); listed('people', 'pace', p.pace, L.types.pace);
    (Array.isArray(p.tags) ? p.tags : []).forEach(x => listed('people', 'tags', x, L.types.tags));
    if (!blank(p.tags) && new Set(p.tags).size !== p.tags.length) bad('people', '重複', `tags に同じ鍵が2つ: ${p.who}`);
    time('people', 'joined', p.joined);
    const bio = String(p.bio || '');
    if (Array.from(bio).length > L.bioMax || bio.split('\n').length > L.bioLines) bad('people', '食い違い', `自己紹介が長い: ${p.who}`);
    if (p.state === 'left' && bio) bad('people', '食い違い', `やめた人の自己紹介が残っている: ${p.who}`);
    if (p.demo) { ['bio', 'goal', 'pace', 'rec'].forEach(k => { if (blank(p[k])) bad('people', '抜け', `見本の人の ${k} が空: ${p.who}`); }); if (!String(p.who).startsWith('demo-')) bad('people', '食い違い', `見本の人の番号の形: ${p.who}`); }
    else if (!me || me.who !== p.who) bad('people', '相手なし', `見本でも自分でもない人: ${p.who}`);
  });
  if (me) {
    const p = P.get(me.who);
    if (!p) bad('me', '相手なし', '自分の行が、人の表に無い');
    else ['name', 'face', 'state', 'joined'].forEach(k => { if (p[k] !== me[k]) bad('me', '食い違い', `人の表と ${k} がちがう`); });
    listed('me', 'state', me.state, STATES); ['joined', 'agreed', 'left'].forEach(k => time('me', k, me[k]));
    if (me.state === 'left' && blank(me.left)) bad('me', '抜け', 'やめたのに、やめた時刻 left が空');
    if (me.state === 'on' && !blank(me.left)) bad('me', '食い違い', '参加中なのに、やめた時刻 left が入っている');
    if (String(me.who).startsWith('demo-')) bad('me', '食い違い', '自分の番号が、見本の人の形');
  }
  if (new Set(snap.demo.people).size !== snap.demo.people.length) bad('people', '重複', '見本の定義に、同じ鍵の人が2人');

  /* 日記 */
  const pubNotes = new Map(snap.notes.filter(n => n.pub).map(n => [n.id, n]));
  rows.posts.forEach(e => {
    const k = postKey(e.who, e.id), mine = me && e.who === me.who;
    if (!P.has(e.who)) bad('posts', '相手なし', `持ち主がいない日記: ${k}`);
    listed('posts', 'slot', e.slot, SLOTS); listed('posts', 'pub', e.pub, L.pub); listed('posts', 'mark', e.mark, L.mark); time('posts', 'out', e.out);
    if (!blank(e.day) && !/^\d{4}-\d\d-\d\d$/.test(e.day)) bad('posts', '食い違い', `day が日付でない: ${k}`);
    if (!blank(e.at) && !/^\d\d:\d\d$/.test(e.at)) bad('posts', '食い違い', `at が時刻でない: ${k}`);
    if (!blank(e.nth) && !(Number.isInteger(e.nth) && e.nth >= (e.mark === '111' ? 1 : 0))) bad('posts', '食い違い', `nth(記録◯日目)が、星 mark と合わない: ${k} nth=${e.nth} mark=${e.mark}`);
    if (!Array.isArray(e.names) || e.names.length > snap.names || e.names.some(blank)) bad('posts', '食い違い', `names(食べた物の名前)の形: ${k}`);
    if (e.ats != null && !Array.isArray(e.ats)) bad('posts', '食い違い', `ats(継ぎ足しの時刻)が、並びでない: ${k}`);
    if (mine) {
      const n = pubNotes.get(e.id);
      if (!n) bad('posts', '相手なし', `元の日記(端末の記録)が無い、または出し方の印が無い: ${k}`);
      else if (n.pub !== e.pub || n.day !== e.day) bad('posts', '食い違い', `元の日記と、出し方か日がちがう: ${k}`);
      if (!T.out || T.out[e.id] !== e.out) bad('posts', '食い違い', `out が「はじめて出した時刻」の表とちがう: ${k}`);
    }
  });
  /* 同じ人の同じ日:食事の欄は1件ずつ。「記録◯日目」とその日の星は、日に1つ。日が進んで、日数が減る事は無い */
  const byDay = new Map(), slots = new Set();
  rows.posts.forEach(e => {
    const dk = e.who + '|' + e.day, sk = dk + '|' + e.slot, d = byDay.get(dk);
    if (/^m[0-3]$/.test(e.slot || '')) { if (slots.has(sk)) bad('posts', '重複', `同じ人の同じ日・同じ欄に、日記が2件: ${sk}`); slots.add(sk); }
    if (!d) byDay.set(dk, e); else { if (d.nth !== e.nth) bad('posts', '食い違い', `同じ人の同じ日なのに、nth(記録◯日目)がちがう: ${dk} ${d.nth} と ${e.nth}`); if (d.mark !== e.mark) bad('posts', '食い違い', `同じ人の同じ日なのに、mark(その日の星)がちがう: ${dk} ${d.mark} と ${e.mark}`); }
  });
  [...byDay.values()].sort((x, y) => (x.who + x.day < y.who + y.day ? -1 : 1)).forEach((e, i, A) => { const b = A[i - 1];
    if (b && b.who === e.who && e.nth < b.nth) bad('posts', '食い違い', `日が進んだのに、nth(記録◯日目)が減っている: ${e.who} ${b.day} の ${b.nth} → ${e.day} の ${e.nth}`); });
  if (me) pubNotes.forEach(n => { if (!posts.has(postKey(me.who, n.id))) bad('posts', '抜け', `出し方の印が付いた日記が、表に無い: ${n.id}`); });
  const lone = me && me.state !== 'on' ? rows.posts.filter(e => e.who === me.who).length : !me ? pubNotes.size : 0;
  if (lone) fyi('posts', `参加中でない人の日記に、出し方の印が残っている(だれにも出ない。読みこみ・ほかの端末から入る事がある): ${lone}件`);
  snap.demo.posts.forEach(([who, slot, n], i) => {
    if (!who) return;
    const id = 'demo-' + i, e = rows.posts.find(e => e.id === id);
    if (!snap.demo.people.includes(who)) bad('posts', '相手なし', `見本の定義:いない人の日記 ${id}`);
    else if (!e) bad('posts', '抜け', `見本の定義の日記が、表に無い: ${id}`);
    else if (slot !== 'chat' && e.names.length !== n) bad('posts', '相手なし', `見本の定義:無い食品・運動の番号がある ${id}(${n}個のうち ${e.names.length}個だけ名前になった)`);
  });
  snap.demo.reports.forEach(([i, who]) => { if (!snap.demo.posts[i] || !snap.demo.posts[i][0] || !snap.demo.people.includes(who)) bad('report', '相手なし', `見本の定義:無い日記・いない人の通報 ${i} ${who}`); });

  /* はじめて出した時刻 */
  rows.out.forEach(o => { time('out', 'at', o.at); });
  const gone = rows.out.filter(o => !me || !posts.has(postKey(me.who, o.id))).length;
  if (gone) fyi('out', `今は出していない日記の時刻(決まりどおり残す。出し直しても上に上げないため): ${gone}件`);

  /* フォロー・ブロック・ミュート */
  ['follow', 'block', 'mute'].forEach(key => rows[key].forEach(r => {
    const k = r.a + '|' + r.b;
    if (!P.has(r.a) || !P.has(r.b)) bad(key, '相手なし', `いない人との行: ${k}`);
    if (r.a === r.b) bad(key, '食い違い', `自分あての行: ${k}`);
    time(key, 'at', r.at);
    const left = w => P.has(w) && P.get(w).state === 'left';
    if (key !== 'block' && (left(r.a) || (key === 'follow' && left(r.b)))) bad(key, '食い違い', `やめた人の行が残っている: ${k}`);
    if (key === 'follow' && blocked(r.a, r.b)) bad(key, '食い違い', `ブロックした相手とのフォローが残っている: ${k}`);
  }));

  /* 反応 */
  let boo = 0, hid = 0; const kept = new Set((snap.notes || []).map(n => n.id)); // kept=消していない自分の日記の番号
  rows.react.forEach(r => {
    const k = [r.a, r.owner, r.id].join('|'), warm = r.gb === 1 || !blank(r.em);
    if (blank(r.gb) && blank(r.em)) bad('react', '抜け', `gb も em も空の行: ${k}`);
    listed('react', 'gb', r.gb, [1, -1]); listed('react', 'em', r.em, L.feel); time('react', 'at', r.at);
    if (!P.has(r.a) || !P.has(r.owner)) bad('react', '相手なし', `いない人の行: ${k}`);
    if (r.a === r.owner) bad('react', '食い違い', `自分の日記への反応: ${k}`);
    if (!posts.has(postKey(r.owner, r.id))) { if (!warm) boo++; else if (me && r.owner === me.who && kept.has(r.id)) hid++; else bad('react', '相手なし', `消した日記に、気持ちの絵かグーが残っている: ${k}`); }
    if (P.has(r.a) && P.get(r.a).state === 'left') bad('react', '食い違い', `やめた人の反応が残っている: ${k}`);
    if (warm && blocked(r.a, r.owner)) bad('react', '食い違い', `ブロックした相手との、気持ちの絵かグーが残っている: ${k}`);
  });
  if (hid) fyi('react', `非公開の日記の、かくしている反応(決まりどおり残す): ${hid}件`);
  if (boo) fyi('react', `今は出していない日記へのブー(決まりどおり残す。出し直しても、押した人の流れに戻さないため): ${boo}件`);

  /* 通報 */
  let oldRep = 0;
  rows.report.forEach(r => {
    const k = [r.a, r.owner, r.id].join('|');
    listed('report', 'why', r.why, L.why); time('report', 'at', r.at);
    if (!P.has(r.a) || !P.has(r.owner)) bad('report', '相手なし', `いない人の行: ${k}`);
    if (r.a === r.owner) bad('report', '食い違い', `自分の日記への通報: ${k}`);
    if (!posts.has(postKey(r.owner, r.id))) oldRep++;
  });
  if (oldRep) fyi('report', `今は出していない日記への通報(決まりどおり残す): ${oldRep}件`);

  /* 運営の判断 */
  let oldRule = 0;
  const last = new Map(), lastPerson = new Map(), whole = new Set();
  rows.ruling.forEach((r, i) => {
    const k = `${i + 1}行目 ${r.member}|${cell(r.entry)}|${r.verdict}`;
    listed('ruling', 'verdict', r.verdict, VERDICTS); time('ruling', 'at', r.at, true);
    if (!P.has(r.member)) bad('ruling', '相手なし', `いない人への判断: ${k}`);
    if ((r.verdict === 'ok' || r.verdict === 'hide') !== (r.entry != null)) bad('ruling', '食い違い', `日記の番号の有り無しが、判断と合わない: ${k}`);
    const full = JSON.stringify([r.member, r.entry, r.verdict, r.at]);
    if (whole.has(full)) bad('ruling', '重複', `まったく同じ行が2つ: ${k}`); whole.add(full);
    const tk = r.member + '|' + (r.entry == null ? '\u0000' : r.entry), prev = last.get(tk);
    /* 今の判断と同じ判断は足さない決まり。足してよいのは、前の判断の後に新しい通報が来た時だけ */
    if (prev && prev.verdict === r.verdict && !(r.entry != null && rows.report.some(x => x.owner === r.member && x.id === r.entry && x.at > prev.at)))
      bad('ruling', '重複', `同じ判断が続けて2つ(間に新しい通報が無い): ${k}`);
    last.set(tk, r);
    if (r.entry == null) lastPerson.set(r.member, r.verdict);
    else if (!posts.has(postKey(r.member, r.entry))) oldRule++;
  });
  if (oldRule) fyi('ruling', `今は出していない日記への判断(決まりどおり残す。見本の人の「問題なし」3件ぶんは、日記を並べていない作り物): ${oldRule}件`);

  /* 止めた印 */
  rows.stop.forEach(s => {
    const p = P.get(s.who);
    if (!p) bad('stop', '相手なし', `いない人: ${s.who}`); else if (!p.demo) bad('stop', '食い違い', `見本でない人が入っている: ${s.who}`);
  });
  rows.people.forEach(p => {
    const stopped = p.demo ? rows.stop.some(s => s.who === p.who) : p.state === 'stopped';
    if (stopped !== (lastPerson.get(p.who) === 'stop')) bad('stop', '食い違い', `止めた印と、人への今の判断が合わない: ${p.who}`);
    if (p.demo && stopped !== (p.state === 'stopped')) bad('stop', '食い違い', `止めた印と、人の state が合わない: ${p.who}`);
  });

  /* 弁 */
  const g = rows.gate[0];
  if (typeof g.closed !== 'boolean') bad('gate', '一覧に無い', `closed = ${cell(g.closed)}`);
  time('gate', 'at', g.at, true);
  if (g.closed === true && !(g.at > 0)) bad('gate', '抜け', '止めているのに、止めた時刻が無い');

  return { sheets, issues, notes };
}

/* 数だけの表:表ごと・種類ごとの件数 */
function counts(res) {
  return SHEETS.map(sh => { const o = { key: sh.key, ja: sh.ja, rows: res.sheets.find(s => s.key === sh.key).rows.length };
    KINDS.forEach(k => { o[k] = res.issues.filter(i => i.sheet === sh.key && i.kind === k).length; }); return o; });
}
/* テストと monkey.js が使う形:見つかった物を、文の並びで返す(空なら合格) */
const problems = snap => lineup(snap).issues.map(i => `${i.sheet}: ${i.kind} ${i.msg}`);

/* ===== 下書きの列(server/draft_sns.sql)と、見本の列の対応 ===== */
/* 下書きの「create table」と「alter table … add column」から、表.列 の一覧を作る */
const DRAFTS = ['draft_sns.sql', 'draft_nut.sql'];   // 列を作る・足す下書き
function sqlColumns(sql) {
  const out = [];
  for (const m of sql.matchAll(/^create table public\.(\w+) \([^\n]*\n([\s\S]*?)\n\);/gm)) for (const line of m[2].split('\n')) {
    const c = line.match(/^  ([a-z_]+) /);
    if (c && !['primary', 'foreign', 'check', 'unique', 'constraint'].includes(c[1])) out.push(m[1] + '.' + c[1]);
  }
  for (const m of sql.matchAll(/^alter table public\.(\w+) add column (\w+) /gm)) out.push(m[1] + '.' + m[2]);
  return out;
}
/* 食い違いを文の並びで返す(空なら合格):対応表が指す列が下書きに無い / 下書きの列が、対応表にも「下書きにだけ」にも無い */
function mapProblems(sql, baseSql) {
  const draft = sqlColumns(sql), old = baseSql ? sqlColumns(baseSql).filter(k => k.startsWith('kr_entry.')) : [];   // kr_entry の前からある列は、今の土台(server/schema.sql)から読む
  const have = draft.concat(old), out = [], used = new Set(Object.keys(DRAFTONLY).concat(old));
  SHEETS.forEach(sh => sh.cols.forEach(c => { if (!c.sql) return; used.add(c.sql); if (!have.includes(c.sql)) out.push(`下書きに無い列: ${c.sql}(見本の ${sh.key}.${c.k})`); }));
  Object.keys(DRAFTONLY).forEach(k => { if (!have.includes(k)) out.push(`下書きに無い列: ${k}(「下書きにだけある列」の一覧)`); });
  have.forEach(k => { if (!used.has(k)) out.push(`対応表に無い、下書きの列: ${k}`); });
  SHEETS.forEach(sh => { if (sh.sql && !have.some(k => k.startsWith(sh.sql + '.'))) out.push(`下書きに無い表: ${sh.sql}`); });
  return out;
}
/* 対応表(流れの図.md の 10-0b に、このまま入れる) */
function mapTable() {
  const L = ['| 見本の表 | 見本の列 | 空でよいか | 下書きの表と列 | 対応のしかた |', '|---|---|---|---|---|'];
  SHEETS.forEach(sh => sh.cols.forEach(c => L.push(`| ${sh.key}(${sh.ja}) | ${c.k} | ${c.need ? 'だめ' : 'よい'} | ${c.sql || '無い'} | ${c.note || 'そのまま'} |`)));
  Object.keys(DRAFTONLY).forEach(k => L.push(`| 無い | 無い | — | ${k} | 下書きにだけある。${DRAFTONLY[k]} |`));
  return L.join('\n');
}

/* ===== 出す ===== */
const wide = s => Array.from(s).reduce((n, c) => n + (c.codePointAt(0) > 0x2e7f ? 2 : 1), 0);
const fit = (s, w) => { let out = '', n = 0; for (const c of Array.from(s.replace(/\s+/g, ' '))) { const k = c.codePointAt(0) > 0x2e7f ? 2 : 1; if (n + k > w - 1) return out + '…' + ' '.repeat(Math.max(0, w - n - 1)); out += c; n += k; } return out + ' '.repeat(w - n); };
function show(res, short) {
  const L = [];
  if (!short) for (const sh of res.sheets) {
    L.push(`\n■ ${sh.key}(${sh.ja})  ${sh.rows.length}行 × ${sh.cols.length}列`);
    const w = sh.cols.map(k => Math.min(26, Math.max(wide(k), ...sh.rows.map(r => wide(cell(r[k]).replace(/\s+/g, ' '))))) + 2);
    L.push('  ' + sh.cols.map((k, i) => fit(k, w[i])).join(''));
    sh.rows.forEach(r => L.push('  ' + sh.cols.map((k, i) => fit(cell(r[k]), w[i])).join('')));
    L.push('  空の数: ' + sh.cols.map(k => `${k} ${sh.blanks[k]}`).join(' / '));
  }
  L.push('\n■ 点検(表ごとの件数)');
  L.push('  ' + fit('表', 34) + fit('行', 6) + KINDS.map(k => fit(k, 12)).join(''));
  counts(res).forEach(c => L.push('  ' + fit(`${c.key}(${c.ja})`, 34) + fit(String(c.rows), 6) + KINDS.map(k => fit(String(c[k]), 12)).join('')));
  if (res.notes.length) { L.push('\n■ 知らせ(決まりどおり残る行。失敗に数えない)'); res.notes.forEach(n => L.push(`  ${n.sheet}: ${n.msg}`)); }
  if (res.issues.length) { L.push('\n■ 見つかった物'); res.issues.forEach(i => L.push(`  ${i.sheet}: ${i.kind} ${i.msg}`)); }
  L.push(`\n見つかった物 ${res.issues.length}件(抜け・重複・相手なし・一覧に無い・食い違い)、知らせ ${res.notes.length}件`);
  return L.join('\n');
}
/* CSV(Excel で開ける。頭に BOM)。1枚に全部の表を縦に並べた物と、点検の数 */
const q = v => { const s = cell(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function toCsv(res) {
  const A = [];
  res.sheets.forEach(sh => { A.push([sh.key, sh.ja, `${sh.rows.length}行`].map(q).join(',')); A.push(['', ...sh.cols].map(q).join(','));
    sh.rows.forEach((r, i) => A.push([i + 1, ...sh.cols.map(k => r[k])].map(q).join(','))); A.push(['空の数', ...sh.cols.map(k => sh.blanks[k])].map(q).join(',')); A.push(''); });
  const B = [['表', '名前', '行', ...KINDS].join(',')].concat(counts(res).map(c => [c.key, c.ja, c.rows, ...KINDS.map(k => c[k])].map(q).join(',')), '',
    '種類,表,中身', res.issues.map(i => [i.kind, i.sheet, i.msg].map(q).join(',')), res.notes.map(n => ['知らせ', n.sheet, n.msg].map(q).join(','))).flat();
  return { all: '\ufeff' + A.join('\r\n') + '\r\n', check: '\ufeff' + B.join('\r\n') + '\r\n' };
}
function writeCsv(res, dir, name) {
  const to = path.resolve(dir), rel = path.relative(ROOT, to);
  if (!rel || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error('CSV は、リポジトリの外(一時の置き場)に書いてください: ' + to);
  fs.mkdirSync(to, { recursive: true });
  const c = toCsv(res), files = [path.join(to, `sns_lineup_${name}.csv`), path.join(to, `sns_lineup_${name}_点検.csv`)];
  fs.writeFileSync(files[0], c.all); fs.writeFileSync(files[1], c.check);
  return files;
}

/* 見本の初めの状態:新しい端末で、試しのスイッチを入れて、参加した直後 */
const START = "S.type=cleanType({goal:'lose',pace:'easy',tags:[]});snsSwitch(true);snsTook('sn_join',snsMock.call('sn_join',{p_name:'ならべる',p_agree:true}))";
function startSnap(hm = '12:00') {
  const h = require('./harness.js').makeHarness(), [hh, mm] = hm.split(':').map(Number);
  h.setNow(new Date(2026, 2, 15, hh, mm).getTime());   // 見本の日記は「今日から何日前の何時」で決まるので、時刻で並びが変わる
  const app = h.load(null, null);
  const before = app.json(COLLECT);           // スイッチを入れる前(見本の定義だけ)
  app.run(START);
  return [['はじめ(参加の前)', before], ['はじめ(参加した直後)', app.json(COLLECT)]];
}
/* でたらめ操作の後の状態:monkey.js --sns を別の Node で回して、終わりの控えを受け取る。返すのは { ok, out, snaps:[[名前, 控え]] } */
function monkeySnaps(seed, steps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emz-sns-lineup-')), file = path.join(dir, 'snap.json');
  try {
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'monkey.js'), '--sns', '--seed', String(seed), '--steps', String(steps), '--lineup', file],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const snaps = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || ''), snaps: snaps.map(s => [`でたらめ操作の後(種${s.seed}・${s.n})`, s.snap]) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { COLLECT, SHEETS, DRAFTONLY, DRAFTS, KINDS, lineup, problems, counts, sqlColumns, mapProblems, mapTable, show, toCsv, writeCsv, startSnap, monkeySnaps };

if (require.main === module) {
  const argv = process.argv.slice(2), has = n => argv.includes('--' + n);
  const opt = (n, def) => { const i = argv.indexOf('--' + n); return i < 0 || argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? def : argv[i + 1]; };
  if (has('map')) {
    console.log(mapTable());
    const p = mapProblems(DRAFTS.map(f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8')).join('\n'), fs.readFileSync(path.join(ROOT, 'server', 'schema.sql'), 'utf8'));
    if (p.length) { console.error('\n下書きとの食い違い:\n  ' + p.join('\n  ')); process.exit(1); }
    process.exit(0);
  }
  let snaps, fail = false;
  if (has('from')) snaps = JSON.parse(fs.readFileSync(opt('from'), 'utf8')).map(s => [`控え(種${s.seed}・${s.n})`, s.snap]);
  else if (has('monkey')) { const m = monkeySnaps(+opt('seed', 1), +opt('steps', 600)); snaps = m.snaps; if (!m.ok) { fail = true; console.log(m.out); } }
  else snaps = startSnap(opt('at', '12:00'));
  let total = 0;
  snaps.forEach(([name, snap], i) => {
    const res = lineup(snap); total += res.issues.length;
    console.log(`\n========== ${name} ==========` + show(res, has('short')));
    if (has('csv')) try { console.log('CSV: ' + writeCsv(res, opt('csv', path.join(os.tmpdir(), 'emz-sns-lineup')), String(i + 1)).join(' , ')); } catch (e) { console.error(e.message); fail = true; }
  });
  if (!snaps.length) { console.log('並べる控えがありません。'); fail = true; }
  console.log(`\n合計:見つかった物 ${total}件`);
  process.exit(total || fail ? 1 : 0);
}
