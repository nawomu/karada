/* サーバーの下書き(server/draft_foundation.sql・server/draft_sns.sql)を、手元の PostgreSQL(PGlite。メモリの中)に当てて、
   下書きの終わりの「確かめ」と「点検」の select を、にせの人と日記で流す。本番にも、外にも、つながない。

   回し方:PGlite は、このリポジトリに入れない。一時の置き場に入れて、場所を環境変数で渡す。
     mkdir -p /tmp/pg && cd /tmp/pg && npm init -y && npm i @electric-sql/pglite@0.6.4
     KARADA_PGLITE=/tmp/pg node tests/sql_draft.mjs        (-v で、1本ずつ出す)
   PGlite が無い時は、「入っていないので飛ばします」と言って、終了0。tests/all.js には入れていない。

   台本の側で用意した、にせ物(下書きの SQL には入れていない):
   ・役割 anon・authenticated・service_role(Supabase にある物)。新しい表と関数を、この3つに許す初めの決まり(Supabase と同じ)。
     下書きの revoke が足りないと、ここで見つかる。
   ・auth.users の表(id・email_confirmed_at だけ)と、auth.uid()(request.jwt.claim.sub を読む)。
   ・server/schema.sql は「控え」なので、言葉で書いてある所を足した:kr_space・kr_entry の RLS、関数の許し(終わりの「許し」のとおり)。
     kr_admin と _kr_is_master は server/admin.sql を当てた。
   確かめられない事:2つの接続から同時に送る項目(13b・18c)。PGlite は接続が1つ。順に送る形だけを見た。
   速さ(22)は、参考の数。PGlite は本物より遅い。版も本番とちがう(PGlite 0.6.4 は PostgreSQL 19。本番は Supabase)。 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), SERVER = path.join(HERE, '..', 'server');
const VERBOSE = process.argv.includes('-v');
let PGlite;
try {
  const dir = process.env.KARADA_PGLITE;
  if (!dir) throw new Error('no dir');
  const req = createRequire(path.join(path.resolve(dir), 'package.json'));
  ({ PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href));
} catch (e) {
  console.log('PGlite が入っていないので飛ばします(KARADA_PGLITE に、npm i @electric-sql/pglite をした場所を渡してください)');
  process.exit(0);
}
const read = f => fs.readFileSync(path.join(SERVER, f), 'utf8');
for (const f of ['schema.sql', 'admin.sql', 'draft_foundation.sql', 'draft_sns.sql']) {
  if (!fs.existsSync(path.join(SERVER, f))) { console.log(`server/${f} が無いので飛ばします(下書きは、本番に当てた後に消します)`); process.exit(0); }
}

/* ---------- にせ物と、当てる順 ---------- */
const FAKE = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`;
/* schema.sql が言葉で書いている所(RLS と許し) */
const SCHEMA_WORDS = `
alter table public.kr_space enable row level security; alter table public.kr_entry enable row level security;
revoke all on table public.kr_space, public.kr_entry from public, anon, authenticated;
revoke all on function public._kr_h(text), public._kr_sid(text), public._kr_ai_sid(text), public._kr_state(uuid, bigint),
  public._kr_put(uuid, text, date, text, jsonb, text), public._kr_ai_pull(text), public._kr_ai_put(text, text, date, text, jsonb) from public, anon, authenticated;
revoke all on function public.kr_join(text), public.kr_pull(text, bigint), public.kr_put(text, text, date, text, jsonb), public.kr_del(text, text),
  public.kr_settings(text, jsonb), public.kr_ai_make(text), public.kr_ai_off(text) from public, authenticated;`;
const ANON_OK = ['kr_join', 'kr_pull', 'kr_put', 'kr_del', 'kr_settings', 'kr_ai_make', 'kr_ai_off', 'kr_create', 'kr_delete', 'kr_rotate', 'kr_changes', 'sn_put',
  'sn_me', 'sn_join', 'sn_rename', 'sn_bio', 'sn_face', 'sn_leave', 'sn_flow', 'sn_page', 'sn_people', 'sn_seen', 'sn_suggest', 'sn_follow', 'sn_block', 'sn_mute', 'sn_react', 'sn_report'];
const AUTH_OK = ['kr_admin', 'sn_admin_list', 'sn_admin_rule', 'sn_admin_gate', 'sn_admin_seen_name'];

const lit = v => v === null || v === undefined ? 'null' : typeof v === 'boolean' || typeof v === 'number' ? String(v)
  : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : `'${String(v).replace(/'/g, "''")}'`;
/* PGlite の時計は 1/1000 秒きざみ。「判断より後の通報」「判断より後の直し」を見る所で、同じ時刻にならないように、少し待つ(本物は 1/1000000 秒きざみ) */
const SLOW = /^(sn_report|sn_admin_rule)$/, sleep = ms => new Promise(r => setTimeout(r, ms));
const tokOf = n => String(n).padStart(48, '0');   // にせの引き継ぎ用ID(形だけ合わせた物)

let passed = 0, failed = 0; const fails = [], items = new Set();
function ok(name, cond, extra) {
  items.add(name.split(':')[0]);
  if (cond) { passed++; if (VERBOSE) console.log('  ok  ' + name); }
  else { failed++; fails.push(name + (extra === undefined ? '' : ' → ' + JSON.stringify(extra))); console.log('  NG  ' + name + (extra === undefined ? '' : ' → ' + JSON.stringify(extra))); }
}
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;   // 鍵の順は見ない
const eq = (name, a, b) => ok(name, JSON.stringify(canon(a)) === JSON.stringify(canon(b)), { got: a, want: b });

/* 1つの世界=メモリの中のデータベース1つ。drafts=false なら、今の本番の形(schema.sql + admin.sql)だけ */
async function world(drafts = true, { review = true } = {}) {   // review: 「確かめ待ち」のスイッチ(sn_review)。下書きの初めの値は 0(切)。前からの項目は入にして見る。切の時は「確かめ待ち 切」の項目が見る
  const files = Array.isArray(drafts) ? drafts : drafts ? ['draft_foundation.sql', 'draft_sns.sql'] : [];
  const db = new PGlite();
  await db.exec(FAKE);
  const applied = [];
  for (const f of ['schema.sql', 'admin.sql', ...files]) {
    try { await db.exec(read(f)); applied.push(f); if (f === 'schema.sql') await db.exec(SCHEMA_WORDS); }
    catch (e) { try { await db.exec('rollback'); } catch (_) {} throw new Error(`server/${f} が当たらない: ${e.message}${e.position ? '(' + e.position + '字目)' : ''}`); }
  }
  if (review && applied.includes('draft_sns.sql')) {
    const lim = read('draft_sns.sql').match(/create or replace function public\._kr_lim\([\s\S]*?\$\$;/)[0], on = lim.replace(/(when 'sn_review'\s+then )0/, '$11');
    if (on === lim) throw new Error('sn_review の行(初めの値 0)が見つからない');
    await db.exec(on);
  }
  const seen = [];   // sn_ の返事を、全部ためる(もれの点検に使う)
  let nTok = 0, masterUid = null;
  const w = { db, seen, applied };
  w.q = async (sql) => (await db.query(sql)).rows;
  w.one = async (sql) => { const r = await w.q(sql); return r[0] ? Object.values(r[0])[0] : undefined; };
  /* 役割を切りかえて、関数を呼ぶ。断られた時は {ERR:言葉} */
  w.as = async (role, fn, args = {}, sub = '') => {
    const sql = `select public.${fn}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')}) as r`;
    try {
      if (SLOW.test(fn)) await sleep(3);
      await db.exec(`select set_config('request.jwt.claim.sub', ${lit(sub)}, false); set role ${role}`);
      const r = (await db.query(sql)).rows[0].r;
      if (/^sn_/.test(fn)) seen.push(JSON.stringify(r));
      return r;
    } catch (e) { return { ERR: e.message }; }
    finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`); if (SLOW.test(fn)) await sleep(3); }
  };
  w.raw = async (role, sql) => { try { await db.exec(`set role ${role}`); return (await db.query(sql)).rows; } catch (e) { return { ERR: e.message }; } finally { await db.exec('reset role'); } };
  w.call = (fn, args) => w.as('anon', fn, args);
  w.master = async () => { if (!masterUid) { masterUid = await w.one(`insert into auth.users (email_confirmed_at) values (now()) returning id`); await db.exec(`insert into public.kr_master (uid) values ('${masterUid}')`); } return masterUid; };
  w.admin = async (fn, args) => w.as('authenticated', fn, args, await w.master());
  w.day = async n => w.one(`select to_char((now() at time zone 'Asia/Tokyo')::date - ${n}, 'YYYY-MM-DD')`);
  /* にせの人。days=参加してからの日数(通報の「7日以上」に使う)。clear=運営の「問題なし」3件ぶん */
  /* 参加の条件(保存先を作って3日・記録3日)を満たした形にする。記録は、ずっと前の日に直接入れる */
  w.ready = async p => db.exec(`update public.kr_space set created_at = now() - interval '10 days' where id = '${p.space}';
    insert into public.kr_entry (space, id, day, kind, data) select '${p.space}', 'ready-' || g, current_date - 300 - g, 'food', '{"n":"a","m":0}'::jsonb from generate_series(1, 3) g`);
  w.person = async (name, { days = 10, clear = true, join = true, type } = {}) => {
    const t = tokOf(++nTok), p = { t, name };
    const c = await w.call('kr_create', { p_token: t }); if (c && c.ERR) throw new Error('kr_create: ' + c.ERR);
    p.space = await w.one(`select id from public.kr_space where token_hash = public._kr_h('${t}')`);
    p.hash = await w.one(`select public._kr_h('${t}')`);
    if (type) await w.call('kr_settings', { p_token: t, p_settings: { type, nick: 'よびな' + name, weight: 61.5 } });
    await w.ready(p);
    if (!join) return p;
    const j = await w.call('sn_join', { p_token: t, p_name: name, p_agree: true }); if (j.ERR) throw new Error('sn_join: ' + j.ERR);
    await db.exec(`delete from public.kr_entry where space = '${p.space}' and id like 'ready-%'`);
    p.who = j.who;
    if (days) await db.exec(`update public.sn_member set joined_at = now() - interval '${days} days' where id = '${p.who}'`);
    if (clear) for (const i of [1, 2, 3]) await w.admin('sn_admin_rule', { p_who: p.who, p_id: 'seen-' + i, p_verdict: 'ok' });
    return p;
  };
  w.put = (p, id, day, kind, data) => w.call('kr_put', { p_token: p.t, p_id: id, p_day: day, p_kind: kind, p_data: data });
  w.food = (p, id, day, m, n = 'ごはん') => w.put(p, id, day, 'food', { n, m, g: 150, v: { kcal: 252 }, fid: 'rice' });
  /* いちばん新しい端末が知っている版の番号と参加の回 */
  w.fresh = async (p, id) => {
    const n = await w.one(`select coalesce((select n from public.sn_out where space='${p.space}' and entry=${lit(id)}), 0)`);
    const e = await w.one(`select public._sn_epoch(agreed_at) from public.sn_member where space='${p.space}'`);
    return { pubn: n, ...(e === undefined ? {} : { pube: Number(e) }) };
  };
  /* その欄の、本人が画面で見る名前の並び */
  w.names = async (p, day, post) => w.q(/^x:/.test(post || '')
    ? `select id, data->>'n' as n from public.kr_entry where space='${p.space}' and kind='ex' and id=${lit(post.slice(2))}`
    : `select id, data->>'n' as n from public.kr_entry where space='${p.space}' and kind='food' and day=${lit(day)} and data->>'m'=${lit(String(post || '').slice(1))} order by created_at, id`);
  /* 「出す」を押して送る(sn_put)。extra で、版の番号などを古い物に差しかえる */
  w.post = async (p, id, day, data, extra = {}) => w.call('sn_put', { p_token: p.t, p_id: id, p_day: day, p_data: { ...data, ...(await w.fresh(p, id)), ...extra }, p_names: await w.names(p, day, data.post) });
  const note = (p, id, day, data) => data.pub ? w.post(p, id, day, data) : w.put(p, id, day, 'note', data);
  w.diary = (p, day, slot, text, pub, more = {}) => note(p, `post-${day}-${slot}`, day, { post: slot, text, at: '08:10', ...(pub ? { pub } : {}), ...more });
  w.chat = (p, day, i, text, pub) => note(p, `chat-${day}-${i}`, day, { chat: true, text, at: '21:00', ...(pub ? { pub } : {}) });
  /* 出した日を1日前にする(1日に出せる数の試験用) */
  w.age = p => db.exec(`update public.sn_out set at = at - interval '25 hours' where space='${p.space}'; update public.kr_entry set pub_at = pub_at - interval '25 hours' where space='${p.space}' and pub_at is not null`);
  w.col = async (p, id) => (await w.q(`select pub, pub_at::text as pub_at, data from public.kr_entry where space='${p.space}' and id=${lit(id)}`))[0];
  /* 流れ・ページを、終わりまで読む。重なりがあれば投げる */
  w.flow = async (p, tab = 'all', same = false) => {
    const out = [], pages = []; let next = null, guard = 0;
    do {
      const r = await w.call('sn_flow', { p_token: p.t, p_tab: tab, p_same: same, p_next: next }); if (r.ERR) throw new Error('sn_flow: ' + r.ERR);
      out.push(...r.items); pages.push(r.items.length); next = r.next; w.today = r.today;
    } while (next && ++guard < 1000);
    const keys = out.map(x => x.who + '/' + x.id); if (new Set(keys).size !== keys.length) throw new Error('流れに重なり');
    out.pages = pages; return out;
  };
  w.page = async (p, who = null) => {
    const out = []; let next = null, guard = 0, person;
    do {
      const r = await w.call('sn_page', { p_token: p.t, p_who: who, p_next: next }); if (r.ERR) return r;
      out.push(...r.items); next = r.next; person = r.person;
    } while (next && ++guard < 1000);
    out.person = person; return out;
  };
  w.has = async (viewer, owner, id, tab, same) => (await w.flow(viewer, tab, same)).some(x => x.who === owner.who && x.id === id);
  /* 下書きの終わりの、点検の select 3つ */
  w.lineup = async () => {
    const src = read('draft_sns.sql'), blk = src.slice(src.lastIndexOf('/*') + 2, src.lastIndexOf('*/'));
    const parts = blk.split(/^-- その[123]:.*$/m).slice(1);
    if (parts.length !== 3) throw new Error('点検の select が3つ見つからない');
    const r = []; for (const s of parts) r.push(await w.q(s));
    return r;
  };
  return w;
}

const DKEYS = ['who', 'name', 'face', 'type', 'id', 'day', 'slot', 'at', 'text', 'ats', 'names', 'photo', 'pub', 'out_at', 'nth', 'mark', 'mine'];
const section = s => { if (VERBOSE) console.log('\n■ ' + s); };
const t0 = Date.now();

/* ============================================================ 当てる ============================================================ */
let W;
try { W = await world(); } catch (e) { console.log('NG 当たらない: ' + e.message); process.exit(1); }
ok('当てる: schema → admin → draft_foundation → draft_sns の順に、文の誤りなしで当たる', W.applied.length === 4, W.applied);
const D0 = await W.day(0), D1 = await W.day(1), D2 = await W.day(2), D3 = await W.day(3), D4 = await W.day(4), D5 = await W.day(5);

/* ============================================================ 許しと、行の守り ============================================================ */
section('許しと、行の守り(RLS)');
{
  const fns = await W.q(`select p.proname as n, has_function_privilege('anon', p.oid, 'execute') as a, has_function_privilege('authenticated', p.oid, 'execute') as u,
      p.prosecdef as def, coalesce(array_to_string(p.proconfig, ','), '') as cfg from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' order by 1`);
  eq('許し: anon が呼べる関数は、決めた一覧だけ', fns.filter(f => f.a).map(f => f.n).sort(), [...ANON_OK].sort());
  eq('許し: authenticated が呼べる関数は、運営の5つだけ', fns.filter(f => f.u).map(f => f.n).sort(), [...AUTH_OK].sort());
  eq('許し: 全部の関数が search_path を空にしている', fns.filter(f => !/search_path=""?/.test(f.cfg)).map(f => f.n), []);
  const tbs = await W.q(`select c.relname as n, c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as pol,
      has_table_privilege('anon', c.oid, 'select,insert,update,delete') as a, has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as u
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' order by 1`);
  eq('許し: 表の一覧', tbs.map(x => x.n), ['kr_dead', 'kr_entry', 'kr_gone', 'kr_master', 'kr_space', 'sn_block', 'sn_follow', 'sn_gate', 'sn_member', 'sn_mute', 'sn_out', 'sn_photo', 'sn_react', 'sn_report', 'sn_ruling']);
  eq('許し: どの表も RLS 有効・ポリシー0個・anon と authenticated に許し無し', tbs.filter(x => !x.rls || x.pol || x.a || x.u).map(x => x.n), []);
  for (const role of ['anon', 'authenticated']) {
    const bad = [];
    for (const x of tbs) {
      for (const sql of [`select * from public.${x.n} limit 1`, `delete from public.${x.n}`, `update public.sn_gate set closed = true`, `insert into public.sn_gate (one) values (true)`]) {
        const r = await W.raw(role, sql); if (!r.ERR || !/permission denied/.test(r.ERR)) bad.push(sql);
      }
    }
    eq(`許し: ${role} は、表を直接 読めない・書けない`, bad, []);
    const r1 = await W.as(role, '_sn_me', { p_token: tokOf(1) }), r2 = await W.as(role, '_kr_sid', { p_token: tokOf(1) }), r3 = await W.as(role, '_sn_sweep');
    ok(`許し: ${role} は、中だけの関数(_sn_me・_kr_sid・_sn_sweep)を呼べない`, [r1, r2, r3].every(r => r && /permission denied/.test(r.ERR || '')), [r1, r2, r3]);
  }
  const r = await W.as('authenticated', 'sn_me', { p_token: tokOf(1) });
  ok('許し: authenticated は、アプリの関数(sn_me)を呼べない', /permission denied/.test(r.ERR || ''), r);
}

/* ============================================================ 参加・やめる(1〜4) ============================================================ */
section('参加・やめる');
{
  /* 1. 当てる前と、返事の形が同じ */
  const W0 = await world(false), T = tokOf(900), outs = [[], []];
  for (const [i, w] of [W0, W].entries()) {
    const c = (fn, a) => w.call(fn, a).then(r => { outs[i].push([fn, r]); return r; });
    await c('kr_join', { p_token: T });
    await c('kr_put', { p_token: T, p_id: 'f1', p_day: D0, p_kind: 'food', p_data: { n: 'ごはん', m: 0, g: 150 } });
    await c('kr_put', { p_token: T, p_id: `post-${D0}-m0`, p_day: D0, p_kind: 'note', p_data: { post: 'm0', text: 'おいしい' } });
    await c('kr_put', { p_token: T, p_id: 'bad id', p_day: D0, p_kind: 'note', p_data: {} });
    await c('kr_settings', { p_token: T, p_settings: { nick: 'ねこ' } });
    await c('kr_pull', { p_token: T, p_rev: null });
    await c('kr_pull', { p_token: T, p_rev: 3 });
    await c('kr_del', { p_token: T, p_id: 'f1' });
    await c('kr_pull', { p_token: T });
    await c('kr_pull', { p_token: tokOf(901) });
    const key = await w.call('kr_ai_make', { p_token: T }); outs[i].push(['kr_ai_make', /^[0-9a-f]{48}$/.test(key)]);
    outs[i].push(['_kr_ai_put', await w.as('service_role', '_kr_ai_put', { p_key: key, p_id: 'ai1', p_day: D0, p_kind: 'note', p_data: { text: 'AIのメモ', ai: 1 } })]);
    outs[i].push(['_kr_ai_pull', await w.as('service_role', '_kr_ai_pull', { p_key: key })]);
    outs[i].push(['kr_admin(運営でない)', await w.as('authenticated', 'kr_admin')]);
  }
  const noMark = v => JSON.parse(JSON.stringify(v, (k, x) => k === 'mark' ? undefined : x));
  eq('1: 参加していない保存先で、kr_join・kr_put・kr_pull・kr_del・kr_settings・受け口の返事が、当てる前と同じ(ちがいは保存先の印 mark だけ)', noMark(outs[1]), outs[0]);
  const Z = { t: T, space: await W.one(`select id from public.kr_space where token_hash = public._kr_h('${T}')`) };
  await W.diary(Z, D0, 'm1', '出したい', 'flow');
  const z = await W.col(Z, `post-${D0}-m1`);
  ok('1: 参加していない人が data.pub を付けて書いても、列 pub は null。data.pub も落ちる', z.pub === null && !('pub' in z.data) && z.data.text === '出したい', z);
  const ch = await W.call('kr_changes', { p_token: T, p_since: 0 });
  ok('1: kr_changes の返事の鍵は rev・upto・more・ai・mark・entries・gone(と settings)だけ', Object.keys(ch).sort().join() === 'ai,entries,gone,mark,more,rev,settings,upto', Object.keys(ch));

  /* 2 */
  const A = await W.person('あ', { join: false });
  eq('2: 参加前の sn_me', await W.call('sn_me', { p_token: A.t }), { closed: false, member: false });
  const j1 = await W.call('sn_join', { p_token: A.t, p_name: '  あ \u0007 さん\n  ', p_agree: true });
  ok('2: sn_join → member:true・state:on・cleared:false・名前はそろえる', j1.member === true && j1.state === 'on' && j1.cleared === false && j1.name === 'あ さん', j1);
  eq('2: 自分の返事の鍵', Object.keys(j1).sort(), ['bio', 'cleared', 'epoch', 'face', 'joined_at', 'member', 'n', 'name', 'news', 'state', 'type', 'who']);
  eq('2: 参加したばかりの人数と知らせは 0', [j1.n, j1.news], [{ follows: 0, followers: 0, got: 0 }, { fol: 0, name: '' }]);
  const j2 = await W.call('sn_join', { p_token: A.t, p_name: 'べつの名前', p_agree: true });
  ok('2: もう1回 → 同じ who・名前は変えない・人の行は1つ', j2.who === j1.who && j2.name === 'あ さん' && await W.one(`select count(*)::int from public.sn_member where space='${A.space}'`) === 1, j2);
  const B0 = await W.person('い', { join: false });
  eq('2: 印なし → bad_agree', (await W.call('sn_join', { p_token: B0.t, p_name: 'い', p_agree: false })).ERR, 'bad_agree');
  eq('2: 印が null → bad_agree', (await W.call('sn_join', { p_token: B0.t, p_name: 'い', p_agree: null })).ERR, 'bad_agree');
  eq('2: 名前が空 → bad_name', (await W.call('sn_join', { p_token: B0.t, p_name: '   ', p_agree: true })).ERR, 'bad_name');
  eq('2: 名前が21字 → bad_name', (await W.call('sn_join', { p_token: B0.t, p_name: 'あ'.repeat(21), p_agree: true })).ERR, 'bad_name');
  ok('2: 名前が20字(絵文字入り)は通る', (await W.call('sn_join', { p_token: B0.t, p_name: 'あ'.repeat(19) + '🍙', p_agree: true })).member === true);
  eq('2: 無いID → no_space', (await W.call('sn_join', { p_token: tokOf(999), p_name: 'う', p_agree: true })).ERR, 'no_space');
  eq('2: 形のちがうID → bad_token', (await W.call('sn_me', { p_token: 'xyz' })).ERR, 'bad_token');
  const rn = await W.call('sn_rename', { p_token: A.t, p_name: 'あ' });
  ok('2: sn_rename で名前が変わる。21字は bad_name', rn.name === 'あ' && (await W.call('sn_rename', { p_token: A.t, p_name: 'x'.repeat(21) })).ERR === 'bad_name', rn);

  /* 3 */
  const C0 = await W.person('う', { join: false });
  const g1 = await W.admin('sn_admin_gate', { p_closed: true, p_why: 'ためし' }), g2 = await W.admin('sn_admin_gate', { p_closed: true, p_why: 'ためし' });
  eq('3: sn_admin_gate(true) を2回送っても同じ', [g1, g2], [{ ok: true, closed: true }, { ok: true, closed: true }]);
  eq('3: 止めている間、新しい人の sn_join → closed', (await W.call('sn_join', { p_token: C0.t, p_name: 'う', p_agree: true })).ERR, 'closed');
  eq('3: 止めている間、参加前の sn_me は closed:true', await W.call('sn_me', { p_token: C0.t }), { closed: true, member: false });
  ok('3: 参加ずみの人の sn_flow・sn_page は通る', !(await W.call('sn_flow', { p_token: A.t })).ERR && !(await W.call('sn_page', { p_token: A.t })).ERR);
  await W.admin('sn_admin_gate', { p_closed: false });
  ok('3: 戻すと参加できる', (await W.call('sn_join', { p_token: C0.t, p_name: 'う', p_agree: true })).member === true);
}

/* ============================================================ 出し方(5〜8) ============================================================ */
section('出し方');
const A = await W.person('えー', { type: { goal: 'lose', pace: 'easy', tags: ['veg'], tone: 'tough' } });
const B = await W.person('びー', { type: { goal: 'lose', pace: '', tags: [] } });
const C = await W.person('しー', { type: { goal: 'muscle', pace: '', tags: [] } });
const D = await W.person('でー');
{
  await W.food(A, 'f0', D0, 0, 'ごはん'); await W.food(A, 'f0b', D0, 0, 'みそしる'); await W.food(A, 'f1', D0, 1, 'そば'); await W.food(A, 'f2', D0, 2, 'カレー');
  await W.diary(A, D0, 'm0', '自分だけの朝', null); await W.diary(A, D0, 'm1', 'ページだけの昼', 'page'); await W.diary(A, D0, 'm2', '流れに出す夕', 'flow');
  const id0 = `post-${D0}-m0`, id1 = `post-${D0}-m1`, id2 = `post-${D0}-m2`;
  const fb = (await W.flow(B)).filter(x => x.who === A.who).map(x => x.id);
  eq('5: B の流れに出る A の日記は、flow の1件だけ', fb, [id2]);
  for (const [tab, same] of [['all', true], ['follow', false]]) ok(`5: 切りかえ ${tab}/${same} でも、page と印なしは出ない`, !(await W.has(B, A, id1, tab, same)) && !(await W.has(B, A, id0, tab, same)));
  const pb = await W.page(B, A.who);
  eq('5: B が見る A のページには、page と flow', pb.map(x => x.id).sort(), [id1, id2]);
  const own = await W.page(A), priv = own.find(x => x.id === id0);
  eq('5: A 自身のページには、非公開(印なし)の日記も出る', own.map(x => x.id).sort(), [id0, id1, id2]);
  ok('5: 非公開の日記は state:private・pub と out_at は null。食べた物の名前は本人に全部出る', priv.state === 'private' && priv.pub === null && priv.out_at === null && priv.mine === true && priv.names.join() === 'ごはん,みそしる' && JSON.stringify(priv.got) === '{}', priv);
  ok('5: 非公開の日記は、ほかの人のどこにも出ない(流れ・ページ・反応・通報)', !(await W.has(B, A, id0)) && !(await W.page(B, A.who)).some(x => x.id === id0)
    && (await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: id0, p_gb: 1 })).ERR === 'not_found' && (await W.call('sn_report', { p_token: B.t, p_who: A.who, p_id: id0, p_why: 'ad' })).ERR === 'not_found');
  const it = pb.find(x => x.id === id2);
  eq('5: 日記1件の鍵(人の日記)', Object.keys(it).sort(), [...DKEYS, 'my'].sort());
  ok('5: 日記1件の中身(欄・日・時刻・文・食べた物の名前・タイプ。量は無い)', it.slot === 'm2' && it.day === D0 && it.at === '08:10' && it.text === '流れに出す夕' && JSON.stringify(it.names) === '["カレー"]'
    && JSON.stringify(it.type) === '{"goal":"lose","pace":"easy","tags":["veg"]}' && it.mine === false && it.pub === 'flow' && it.ats === null && it.photo === null, it);
  const mineIt = (await W.page(A)).find(x => x.id === id2);
  eq('5: 日記1件の鍵(自分の日記)', Object.keys(mineIt).sort(), [...DKEYS, 'state', 'got'].sort());
  eq('5: 朝の日記の names は、記録した順', (await W.flow(A)).length >= 1 && (await (async () => { await W.diary(A, D0, 'm0', '朝', 'page'); const r = (await W.page(A)).find(x => x.id === id0).names; await W.diary(A, D0, 'm0', '自分だけの朝', null); return r; })()), ['ごはん', 'みそしる']);

  /* 6 */
  const at0 = (await W.col(A, id2)).pub_at;
  await W.diary(B, D0, 'm0', 'B の朝', 'flow');
  await W.diary(A, D0, 'm2', '直した夕', 'flow');
  const order = (await W.flow(C)).filter(x => [A.who, B.who].includes(x.who)).map(x => x.name);
  ok('6: flow の日記を直しても、out_at が変わらず、並びが上がらない', (await W.col(A, id2)).pub_at === at0 && order[0] === 'びー' && order[1] === 'えー', order);
  const at1 = (await W.col(A, id1)).pub_at;
  await W.diary(A, D0, 'm1', 'ページだけの昼', 'flow');
  ok('6: page → flow でも out_at は同じ', (await W.col(A, id1)).pub_at === at1 && (await W.col(A, id1)).pub === 'flow');
  await W.diary(A, D0, 'm1', 'ページだけの昼', null); const mid = await W.col(A, id1);
  await W.diary(A, D0, 'm1', 'ページだけの昼', 'page');
  ok('6: 外して付け直しても out_at は同じ(外している間は、列 pub が null)', mid.pub === null && !('pub' in mid.data) && (await W.col(A, id1)).pub_at === at1 && (await W.col(A, id1)).pub === 'page', mid);

  /* 7・7b */
  const r1 = await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: id2, p_gb: 1, p_em: 'joy' });
  const r2 = await W.call('sn_react', { p_token: C.t, p_who: A.who, p_id: id2, p_gb: -1, p_em: 'love' });
  eq('7: 反応の返事', [r1, r2], [{ ok: true, gb: 1, em: 'joy' }, { ok: true, gb: -1, em: 'love' }]);
  await W.db.exec(`insert into public.sn_photo (space, entry, path) values ('${A.space}', '${id2}', 'p/えー/1.jpg')`);
  ok('7: 写真の置き場所が返事に出る(30日の中)', (await W.page(B, A.who)).find(x => x.id === id2).photo === 'p/えー/1.jpg');
  eq('7: 持ち主の got に、気持ちの絵の数', (await W.page(A)).find(x => x.id === id2).got, { love: 1, joy: 1 });
  await W.diary(A, D0, 'm2', '直した夕', null);
  const rows = async () => W.q(`select m.name, c.gb, c.em from public.sn_react c join public.sn_member m on m.id = c.who where c.space='${A.space}' and c.entry='${id2}' order by 1`);
  const both = [{ name: 'しー', gb: -1, em: 'love' }, { name: 'びー', gb: 1, em: 'joy' }].sort((x, y) => (x.name < y.name ? -1 : 1));
  eq('7: data.pub を外す → 反応の行は、そのまま残る(かくすだけ)', (await rows()).sort((x, y) => (x.name < y.name ? -1 : 1)), both);
  /* ★非公開の間は、人から絶対に見えない */
  eq('7h: 持ち主の got も、非公開の間は空', (await W.page(A)).find(x => x.id === id2).got, {});
  const seen = async P => JSON.stringify([await W.flow(P), await W.page(P, A.who)]);
  ok('7h: ほかの人のどの返事にも、非公開の日記の番号も文も無い(反応した人も、していない人も)', ![await seen(B), await seen(C), await seen(D)].some(x => x.includes(id2) || x.includes('直した夕')));
  for (const [n, P] of [['B', B], ['C', C], ['D', D]]) eq(`7h: 非公開の日記への反応(付ける・外す)と通報は not_found(${n})`, [
    (await W.call('sn_react', { p_token: P.t, p_who: A.who, p_id: id2, p_gb: 1, p_em: 'joy' })).ERR, (await W.call('sn_react', { p_token: P.t, p_who: A.who, p_id: id2, p_gb: 0, p_em: '' })).ERR,
    (await W.call('sn_report', { p_token: P.t, p_who: A.who, p_id: id2, p_why: 'ad' })).ERR], ['not_found', 'not_found', 'not_found']);
  eq('7h: 断った後も、反応の行は変わらない', (await rows()).length, 2);
  eq('7h: 点検その1 で、相手なしにしない(かくしている反応は、知らせ)', (await W.lineup())[0].filter(x => x.what.includes('日記に、気持ちの絵かグー')).map(x => Number(x.n)), [0]);
  ok('7: 写真の行が消え、流れとページから消える', await W.one(`select count(*)::int from public.sn_photo where space='${A.space}'`) === 0 && !(await W.has(B, A, id2)) && !(await W.page(B, A.who)).some(x => x.id === id2));
  await W.diary(A, D0, 'm2', '直した夕', 'flow');
  eq('7h: 公開に戻すと、もらった反応がまた出る', [(await W.page(A)).find(x => x.id === id2).got, (await W.page(B, A.who)).find(x => x.id === id2).my], [{ joy: 1, love: 1 }, { gb: 1, em: 'joy' }]);
  ok('7b: 外して付け直しても、ブーした人の流れに戻らない。ほかの人には出る。out_at は前のまま', !(await W.has(C, A, id2)) && await W.has(B, A, id2) && (await W.col(A, id2)).pub_at === at0);
  eq('7b: ブーした人が、その人のページを開くと my.gb=-1 で出る', (await W.page(C, A.who)).find(x => x.id === id2).my, { gb: -1, em: 'love' });
  await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: id2, p_em: 'shock' });
  await W.db.exec(`insert into public.sn_photo (space, entry, path) values ('${A.space}', '${id2}', 'p/えー/2.jpg')`);
  await W.call('kr_del', { p_token: A.t, p_id: id2 });
  eq('7: kr_del(日記を消した)→ 気持ちの絵とグーは消え、ブーの行だけ em 無しで残る', await rows(), [{ name: 'しー', gb: -1, em: null }]);
  ok('7: kr_del で写真の行も消える', await W.one(`select count(*)::int from public.sn_photo where space='${A.space}'`) === 0);
  await W.diary(A, D0, 'm2', '書き直した夕', 'flow');
  ok('7b: 消して同じ番号で書き直しても、ブーした人の流れに戻らない。out_at も前のまま(上に上がらない)', !(await W.has(C, A, id2)) && await W.has(B, A, id2) && (await W.col(A, id2)).pub_at === at0, [(await W.col(A, id2)).pub_at, at0]);
  const fl = (await W.flow(D)).filter(x => [A.who, B.who].includes(x.who)).map(x => x.name);
  eq('7b: 書き直した日記は、B の日記より下のまま', fl, ['びー', 'えー']);

  /* 7c */
  await W.post(A, 'a1', D0, { post: 'm3', text: '番号がちがう', pub: 'flow' });
  let c = await W.col(A, 'a1');
  ok('7c: 番号の形がちがう日記は、保存はできるが、列 pub は null・data に pub が無い', c && c.pub === null && !('pub' in c.data) && c.data.text === '番号がちがう', c);
  await W.post(A, `post-${D1}-m3`, D0, { post: 'm3', text: '日がちがう番号', pub: 'flow' });
  ok('7c: 番号の日と、日記の日がちがう → 出ない', (await W.col(A, `post-${D1}-m3`)).pub === null);
  await W.post(A, `post-${D0}-m3`, D0, { post: 'm2', text: '欄がちがう番号', pub: 'flow' });
  ok('7c: 番号の欄と、data.post がちがう → 出ない', (await W.col(A, `post-${D0}-m3`)).pub === null);
  await W.put(A, 'ex1', D0, 'ex', { n: 'ジョギング', min: 30, kcal: 200 });
  await W.post(A, `post-${D0}-x-ex1`, D0, { post: 'x:ex1', text: '走った', pub: 'flow' });
  await W.post(A, `post-${D0}-x-zz`, D0, { post: 'x:ex1', text: '同じ欄の2件目', pub: 'flow' });
  ok('7c: 同じ日・同じ欄で2件目 → 出ない(1件目は出る)', (await W.col(A, `post-${D0}-x-ex1`)).pub === 'flow' && (await W.col(A, `post-${D0}-x-zz`)).pub === null);
  const ex = (await W.flow(B)).find(x => x.id === `post-${D0}-x-ex1`);
  ok('7c: 運動の日記は slot=x・names は運動の名前1つ', ex && ex.slot === 'x' && JSON.stringify(ex.names) === '["ジョギング"]', ex);
  await W.chat(A, D0, 0, '雑談', 'flow'); await W.chat(A, D0, 1, '雑談2', 'flow'); await W.chat(A, D0, 2, '雑談3', 'flow');
  ok('7c: 雑談は1日2件まで(chat-日-0 と 1)。3件目の番号は出ない', (await W.col(A, `chat-${D0}-0`)).pub === 'flow' && (await W.col(A, `chat-${D0}-1`)).pub === 'flow' && (await W.col(A, `chat-${D0}-2`)).pub === null);
  const chat = (await W.flow(B)).find(x => x.id === `chat-${D0}-0`);
  ok('7c: 雑談の日記は slot=chat・names は []', chat && chat.slot === 'chat' && JSON.stringify(chat.names) === '[]', chat);
  /* 1日に新しく出せる数 */
  const F = await W.person('えふ'); const cand = [];
  for (const d of [D0, D1, D2, D3, D4, D5, await W.day(6), await W.day(7)]) for (const s of ['m0', 'm1', 'm2', 'm3']) cand.push([d, s]);
  const lim = await W.one(`select public._kr_lim('sn_out_day')`);
  await W.db.exec('begin'); for (const [d, s] of cand.slice(0, lim)) await W.diary(F, d, s, 'たくさん', 'flow'); await W.db.exec('commit');
  ok('7c: 1日に sn_out_day 件までは出る', await W.one(`select count(*)::int from public.kr_entry where space='${F.space}' and pub='flow'`) === lim);
  const [d31, s31] = cand[lim]; await W.diary(F, d31, s31, '31件目', 'flow');
  ok('7c: こえた分は出ない(保存はできる)', (await W.col(F, `post-${d31}-${s31}`)).pub === null && (await W.col(F, `post-${d31}-${s31}`)).data.text === '31件目');
  await W.diary(F, cand[0][0], cand[0][1], '直し', 'page');
  await W.call('kr_del', { p_token: F.t, p_id: `post-${cand[1][0]}-${cand[1][1]}` }); await W.diary(F, cand[1][0], cand[1][1], '書き直し', 'flow');
  ok('7c: 前に出した事のある番号は、数えない(直し・消して書き直しは出る)', (await W.col(F, `post-${cand[0][0]}-${cand[0][1]}`)).pub === 'page' && (await W.col(F, `post-${cand[1][0]}-${cand[1][1]}`)).pub === 'flow');
  await W.db.exec(`update public.sn_out set at = at - interval '25 hours' where space='${F.space}'; update public.kr_entry set pub_at = pub_at - interval '25 hours' where space='${F.space}' and pub_at is not null`);
  await W.diary(F, d31, s31, '次の日', 'flow');
  ok('7c: 1日たつと、また出せる', (await W.col(F, `post-${d31}-${s31}`)).pub === 'flow');

  /* 7d・8 */
  const key = await W.call('kr_ai_make', { p_token: A.t });
  await W.as('service_role', '_kr_ai_put', { p_key: key, p_id: `post-${D1}-m0`, p_day: D1, p_kind: 'note', p_data: { post: 'm0', text: 'AIが書いた', pub: 'flow', ...(await W.fresh(A, `post-${D1}-m0`)) } });
  c = await W.col(A, `post-${D1}-m0`);
  ok('7d: 受け口(src=ai)から pub つきで書く → data.pub が落ちて保存される', c.pub === null && !('pub' in c.data) && c.data.text === 'AIが書いた', c);
  await W.diary(A, D1, 'm1', 'きのうの昼', 'flow');
  await W.as('service_role', '_kr_ai_put', { p_key: key, p_id: `post-${D1}-m1`, p_day: D1, p_kind: 'note', p_data: { post: 'm1', text: 'AIが直した', pub: 'flow', ...(await W.fresh(A, `post-${D1}-m1`)) } });
  c = await W.col(A, `post-${D1}-m1`);
  ok('7d: 出している日記を、受け口が直す → 出し方が外れる(直した文が、そのまま出ない)', c.pub === null && !('pub' in c.data) && !(await W.has(B, A, `post-${D1}-m1`)), c);
  const rev0 = (await W.call('kr_pull', { p_token: A.t })).rev;
  await W.post(A, `post-${D1}-m2`, D1, { post: 'm2', text: 'AIのコメント', pub: 'flow', re: 'x', ai: 1 });
  ok('8: AIのコメント(re・ai つき)に pub を付けても出ない', (await W.col(A, `post-${D1}-m2`)).pub === null);
  for (const k of ['ask', 'undo']) { await W.post(A, `post-${D1}-m2`, D1, { post: 'm2', text: 'x', pub: 'flow', [k]: 1 }); ok(`8: ${k} つきの日記は出ない`, (await W.col(A, `post-${D1}-m2`)).pub === null); }
  const chg = await W.call('kr_changes', { p_token: A.t, p_since: rev0 });
  ok('7d: kr_changes で、pub の無い形が届く', chg.entries.length === 1 && !('pub' in chg.entries[0].data), chg.entries);
  const fits = async (text, ats) => { await W.diary(A, D1, 'm3', text, 'flow', ats ? { ats } : {}); const r = await W.col(A, `post-${D1}-m3`); return r.pub === 'flow' && r.data.text === text ? true : r.pub === null && r.data.text === text ? false : 'こわれた'; };
  eq('8: 80字は出る', await fits('あ'.repeat(80)), true);
  eq('8: 81字は出ない(保存はできる)', await fits('あ'.repeat(81)), false);
  eq('8: 絵文字も1字(80個は出る)', await fits('🍙'.repeat(80)), true);
  eq('8: ats の無い日記は、改行で分けても全部で80字(40+改行+40=81字は出ない)', await fits('あ'.repeat(40) + '\n' + 'い'.repeat(40)), false);
  eq('8: ats の無い 40+改行+39=80字は出る', await fits('あ'.repeat(40) + '\n' + 'い'.repeat(39)), true);
  eq('8: ats つきは、1回ぶんごとに80字', await fits('あ'.repeat(80) + '\n' + 'い'.repeat(80), ['08:00', '09:00']), true);
  eq('8: ats つきでも、1回ぶんが81字なら出ない', await fits('あ'.repeat(80) + '\n' + 'い'.repeat(81), ['08:00', '09:00']), false);
  eq('8: ats の空の所は、前の1回ぶんの続き(40+改行+40=81字は出ない)', await fits('あ'.repeat(40) + '\n' + 'い'.repeat(40) + '\nう', ['08:00', '', '09:00']), false);
  eq('8: 5回までは出る', await fits('1\n2\n3\n4\n5', ['08:00', '09:00', '10:00', '11:00', '12:00']), true);
  eq('8: 6回は出ない', await fits('1\n2\n3\n4\n5\n6', ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00']), false);
  eq('8: ats の数が行と合わない時は、全部で1回ぶん', await fits('あ'.repeat(50) + '\n' + 'い'.repeat(50), ['08:00']), false);
  eq('8: ats の1つ目が空の時も、全部で1回ぶん', await fits('あ'.repeat(50) + '\n' + 'い'.repeat(50), ['', '09:00']), false);
  await W.diary(A, D1, 'm3', 'つぎたし\n2回目', 'flow', { ats: ['08:00', '09:30'] });
  eq('8: 返事の ats は、時刻の並び', (await W.page(B, A.who)).find(x => x.id === `post-${D1}-m3`).ats, ['08:00', '09:30']);
  await W.diary(A, D1, 'm3', 'へんな時刻', 'flow', { ats: ['<b>'], at: '99:99' });
  const odd = (await W.page(B, A.who)).find(x => x.id === `post-${D1}-m3`);
  ok('8: 形の合わない at・ats は null で返す', odd.at === null && odd.ats === null, odd);
}

/* ============================================================ 関係(10〜12) ============================================================ */
section('関係');
{
  const idB = `post-${D0}-m0`;
  const f1 = await W.call('sn_follow', { p_token: A.t, p_who: B.who }), f2 = await W.call('sn_follow', { p_token: A.t, p_who: B.who, p_on: true });
  eq('10: sn_follow を2回 → 返事は同じ・行は1つ', [f1, f2, await W.one(`select count(*)::int from public.sn_follow where a='${A.who}'`)], [{ ok: true, following: true }, { ok: true, following: true }, 1]);
  const ff = await W.flow(A, 'follow');
  ok('10: 「フォロー中」に、フォローした人の flow と、自分の flow が出る。ほかの人は出ない', ff.some(x => x.who === B.who && x.id === idB) && ff.every(x => [A.who, B.who].includes(x.who)) && ff.some(x => x.who === A.who), ff.map(x => x.name));
  ok('10: 人のページの person.following', (await W.page(A, B.who)).person.following === true && (await W.page(B, A.who)).person.following === false);
  eq('10: sn_people の follows', (await W.call('sn_people', { p_token: A.t })).follows, [{ who: B.who, name: 'びー', face: '', following: true }]);
  await W.call('sn_follow', { p_token: A.t, p_who: B.who, p_on: false });
  ok('10: p_on=false で消える', !(await W.has(A, B, idB, 'follow')) && await W.one(`select count(*)::int from public.sn_follow where a='${A.who}'`) === 0);
  eq('10: 自分自身 → cannot', (await W.call('sn_follow', { p_token: A.t, p_who: A.who })).ERR, 'cannot');
  eq('10: いない人 → cannot', (await W.call('sn_follow', { p_token: A.t, p_who: '00000000-0000-4000-8000-000000000000' })).ERR, 'cannot');
  eq('10: null → cannot', (await W.call('sn_follow', { p_token: A.t, p_who: null })).ERR, 'cannot');

  /* 11 */
  await W.call('sn_follow', { p_token: A.t, p_who: B.who }); await W.call('sn_follow', { p_token: B.t, p_who: A.who });
  await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: `post-${D0}-m2`, p_em: 'joy' });
  await W.call('sn_react', { p_token: D.t, p_who: A.who, p_id: `post-${D0}-m2`, p_em: 'joy' });
  const b1 = await W.call('sn_block', { p_token: A.t, p_who: B.who }), b2 = await W.call('sn_block', { p_token: A.t, p_who: B.who });
  eq('11: sn_block を2回 → 返事は同じ・行は1つ', [b1, b2, await W.one(`select count(*)::int from public.sn_block`)], [{ ok: true, blocked: true }, { ok: true, blocked: true }, 1]);
  const bad = [];
  for (const [tab, same] of [['all', false], ['all', true], ['follow', false]]) {
    if ((await W.flow(A, tab, same)).some(x => x.who === B.who)) bad.push(`A ${tab} ${same}`);
    if ((await W.flow(B, tab, same)).some(x => x.who === A.who)) bad.push(`B ${tab} ${same}`);
  }
  eq('11: ブロック → A にも B にも、たがいの日記が、どの切りかえでも出ない', bad, []);
  eq('11: たがいのページは not_found', [(await W.page(A, B.who)).ERR, (await W.page(B, A.who)).ERR], ['not_found', 'not_found']);
  eq('11: たがいのフォローが消える', await W.one(`select count(*)::int from public.sn_follow where (a='${A.who}' and b='${B.who}') or (a='${B.who}' and b='${A.who}')`), 0);
  eq('11: ブロックされた側からの sn_follow → cannot', (await W.call('sn_follow', { p_token: B.t, p_who: A.who })).ERR, 'cannot');
  eq('11: ブロックされた側の反応・通報 → not_found', [(await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: `post-${D0}-m2`, p_gb: 1 })).ERR, (await W.call('sn_report', { p_token: B.t, p_who: A.who, p_id: `post-${D0}-m2`, p_why: 'ad' })).ERR], ['not_found', 'not_found']);
  eq('12b: ブロックすると、相手が自分の日記に付けていた気持ちの絵が got から消える(ほかの人の分は残る)', (await W.page(A)).find(x => x.id === `post-${D0}-m2`).got, { joy: 1 });
  ok('11: C には両方見える', (await W.flow(C)).some(x => x.who === B.who) && (await W.flow(D)).some(x => x.who === A.who) && (await W.flow(D)).some(x => x.who === B.who));
  const pp = await W.call('sn_people', { p_token: A.t });
  eq('11: sn_people の blocks(外す入口)。相手の側には出ない', [pp.blocks, (await W.call('sn_people', { p_token: B.t })).blocks], [[{ who: B.who, name: 'びー' }], []]);
  await W.call('sn_block', { p_token: A.t, p_who: B.who, p_on: false });
  ok('11: 外すと戻る', await W.has(A, B, idB) && await W.has(B, A, `post-${D0}-m2`) && !(await W.page(A, B.who)).ERR);
  eq('11: 自分自身・いない人 → cannot', [(await W.call('sn_block', { p_token: A.t, p_who: A.who })).ERR, (await W.call('sn_block', { p_token: A.t, p_who: '00000000-0000-4000-8000-000000000000' })).ERR], ['cannot', 'cannot']);

  /* 12 */
  const before = JSON.stringify((await W.flow(B)).map(x => x.who + x.id));
  const m1 = await W.call('sn_mute', { p_token: A.t, p_who: B.who }), m2 = await W.call('sn_mute', { p_token: A.t, p_who: B.who });
  eq('12: sn_mute を2回 → 返事は同じ・行は1つ', [m1, m2, await W.one(`select count(*)::int from public.sn_mute`)], [{ ok: true, muted: true }, { ok: true, muted: true }, 1]);
  const pg = await W.page(A, B.who);
  ok('12: ミュート → A の流れに B が出ない。B のページは開ける(person.muted)', !(await W.flow(A)).some(x => x.who === B.who) && !pg.ERR && pg.some(x => x.id === idB) && pg.person.muted === true);
  ok('12: B には何も変わらない', JSON.stringify((await W.flow(B)).map(x => x.who + x.id)) === before);
  await W.call('sn_mute', { p_token: A.t, p_who: B.who, p_on: false });
  ok('12: 外すと戻る', await W.has(A, B, idB));
}

/* ============================================================ 反応(13・14) ============================================================ */
section('反応');
{
  const id = `post-${D0}-m0`, cnt = () => W.one(`select count(*)::int from public.sn_react where who='${A.who}' and space='${B.space}'`);
  const before = JSON.stringify((await W.flow(C)).map(x => x.who + x.id));
  const a1 = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 1 }), a2 = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 1 });
  eq('13: sn_react(gb=1) を2回 → 返事は同じ・行は1つ', [a1, a2, await cnt()], [{ ok: true, gb: 1, em: null }, { ok: true, gb: 1, em: null }, 1]);
  await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: -1 });
  ok('13: gb=-1 に変える → A の流れ(どの切りかえでも)からその日記が消える', !(await W.has(A, B, id)) && !(await W.has(A, B, id, 'all', true)) && await cnt() === 1);
  ok('13: C の流れは変わらない', JSON.stringify((await W.flow(C)).map(x => x.who + x.id)) === before);
  eq('13: A が B のページを開くと my.gb=-1 で出る', (await W.page(A, B.who)).find(x => x.id === id).my, { gb: -1, em: null });
  const off = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 0 });
  ok('13: gb=0 で流れに戻り、行が消える', off.gb === null && await W.has(A, B, id) && await cnt() === 0, off);
  await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_em: 'joy' }); const both = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 1 });
  eq('13b: 気持ちの絵 → グーを、順に送る → 両方が残る(★同時は確かめていない)', both, { ok: true, gb: 1, em: 'joy' });
  const both2 = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: -1 });
  eq('13b: ブーと気持ちの絵でも同じ', [both2, await W.q(`select gb, em from public.sn_react where who='${A.who}' and space='${B.space}'`)], [{ ok: true, gb: -1, em: 'joy' }, [{ gb: -1, em: 'joy' }]]);
  const sw = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 1, p_em: 'love' });
  eq('14: 気持ちの絵は1つだけ(付けかえると、前の絵は消える)', [sw.em, (await W.page(B)).find(x => x.id === id).got], ['love', { love: 1 }]);
  await W.call('sn_react', { p_token: C.t, p_who: B.who, p_id: id, p_em: 'love' });
  eq('14: 持ち主の got に数が出る', (await W.page(B)).find(x => x.id === id).got, { love: 2 });
  const others = (await W.page(D, B.who)).find(x => x.id === id), mineB = (await W.page(B)).find(x => x.id === id);
  ok('14: ほかの人の返事に、gb・em の数も、押した人も出ない。持ち主の返事にも、グー・ブーの数と押した人は無い', !('got' in others) && others.my.gb === null && others.my.em === null
    && !JSON.stringify(others).includes(A.who) && !JSON.stringify(mineB).includes(A.who) && !JSON.stringify(mineB).includes(C.who) && !/"gb"/.test(JSON.stringify(mineB)), [others, mineB]);
  eq('14: 自分の日記に sn_react → cannot', (await W.call('sn_react', { p_token: B.t, p_who: B.who, p_id: id, p_gb: 1 })).ERR, 'cannot');
  const e0 = await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 0, p_em: '' });
  ok('14: 両方外すと、行が消える', e0.gb === null && e0.em === null && await cnt() === 0, e0);
  eq('14: 形のちがう値 → bad_arg', [(await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_gb: 2 })).ERR, (await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: id, p_em: 'YUM!' })).ERR, (await W.call('sn_react', { p_token: A.t, p_who: null, p_id: id, p_gb: 1 })).ERR], ['bad_arg', 'bad_arg', 'bad_arg']);
  eq('14: 無い日記・出していない日記・ページだけでない印なし → not_found', [(await W.call('sn_react', { p_token: A.t, p_who: B.who, p_id: 'none', p_gb: 1 })).ERR, (await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: `post-${D0}-m0`, p_gb: 1 })).ERR], ['not_found', 'not_found']);
  await W.put(A, 'ai-c1', D0, 'note', { text: 'AIのコメント', re: `post-${D0}-m2`, ai: 1 });
  eq('14: AIのコメントには、反応も通報も付かない', [(await W.call('sn_react', { p_token: B.t, p_who: A.who, p_id: 'ai-c1', p_gb: 1 })).ERR, (await W.call('sn_report', { p_token: B.t, p_who: A.who, p_id: 'ai-c1', p_why: 'ad' })).ERR], ['not_found', 'not_found']);
  await W.call('sn_react', { p_token: C.t, p_who: B.who, p_id: id, p_em: '' });
}

/* ============================================================ 通報・判断(15〜19) ============================================================ */
section('通報・判断');
{
  const P = await W.person('ぴー'), id = `post-${D0}-m0`;
  await W.diary(P, D0, 'm0', '通報される日記', 'flow');
  const G = await W.person('じー', { days: 6 }), H = await W.person('えいち', { days: 6 }), I = await W.person('あい'), J = await W.person('じぇー');
  const rc = () => W.one(`select count(*)::int from public.sn_report where owner='${P.who}'`);
  await W.call('sn_report', { p_token: G.t, p_who: P.who, p_id: id, p_why: 'ad' }); await W.call('sn_report', { p_token: H.t, p_who: P.who, p_id: id, p_why: 'ad' });
  ok('15: 参加6日の人2人の通報では隠れない', await W.has(D, P, id) && await rc() === 2);
  ok('15: 通報した人の画面からは、1人目でもすぐ消える(流れ・ページ)', !(await W.has(G, P, id)) && !(await W.page(G, P.who)).some(x => x.id === id));
  const r1 = await W.call('sn_report', { p_token: B.t, p_who: P.who, p_id: id, p_why: 'harass' }), r1b = await W.call('sn_report', { p_token: B.t, p_who: P.who, p_id: id, p_why: 'other' });
  eq('15: 同じ人が2回通報しても1件。返事も同じ', [r1, r1b, await rc()], [{ ok: true }, { ok: true }, 3]);
  ok('15: 参加7日以上が1人では隠れない', await W.has(D, P, id));
  await W.call('sn_report', { p_token: C.t, p_who: P.who, p_id: id, p_why: 'starve' });
  ok('15: 参加7日以上の2人が通報 → 3人目の流れとページから消える', !(await W.has(D, P, id)) && !(await W.has(D, P, id, 'all', true)) && !(await W.page(D, P.who)).some(x => x.id === id));
  eq('15: 隠れた日記への反応 → not_found', (await W.call('sn_react', { p_token: D.t, p_who: P.who, p_id: id, p_gb: 1 })).ERR, 'not_found');
  ok('15: 持ち主には state:hidden で出る(流れ・ページ)', (await W.flow(P)).find(x => x.who === P.who && x.id === id).state === 'hidden' && (await W.page(P)).find(x => x.id === id).state === 'hidden');
  eq('15: 自分の日記の通報 → cannot。理由の形がちがう → bad_arg', [(await W.call('sn_report', { p_token: P.t, p_who: P.who, p_id: id, p_why: 'ad' })).ERR, (await W.call('sn_report', { p_token: D.t, p_who: P.who, p_id: id, p_why: 'BAD WHY' })).ERR], ['cannot', 'bad_arg']);
  let list = await W.admin('sn_admin_list'), row = list.wait.find(x => x.who === P.who && x.id === id);
  ok('15: 運営の一覧の wait に、hidden:true と理由ごとの数で出る', row && row.hidden === true && row.ruled === null && JSON.stringify([...row.reports].map(x => x.why + x.n).sort()) === '["ad2","harass1","starve1"]', row);
  eq('15: 運営の一覧の日記1件の鍵', Object.keys(row).sort(), [...DKEYS, 'hidden', 'first', 'ruled', 'edited', 'reports', 'reporters'].sort());

  /* 16 */
  eq('16: sn_admin_rule(ok)', await W.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'ok', p_note: 'みた' }), { ok: true });
  ok('16: 「問題なし」→ 3人目に戻る。持ち主の state は out', await W.has(D, P, id) && (await W.page(P)).find(x => x.id === id).state === 'out');
  ok('16: 通報した人には、戻らない(自分が通報した日記は、どこにも出ない)', !(await W.has(B, P, id)) && !(await W.page(B, P.who)).some(x => x.id === id));
  await W.call('sn_report', { p_token: B.t, p_who: P.who, p_id: id, p_why: 'ad' });
  ok('16: 同じ人がもう1回通報しても、行は増えず、隠れない', await rc() === 4 && await W.has(D, P, id));
  await W.call('sn_report', { p_token: I.t, p_who: P.who, p_id: id, p_why: 'ad' });
  ok('16: 新しい1人では隠れない', await W.has(D, P, id));
  await W.call('sn_report', { p_token: J.t, p_who: P.who, p_id: id, p_why: 'ad' });
  ok('16: 新しい2人が通報すると、また隠れる', !(await W.has(D, P, id)));
  const rl = () => W.one(`select count(*)::int from public.sn_ruling where member='${P.who}' and entry='${id}'`);
  await W.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'ok' });
  ok('16: 新しい通報の後の「問題なし」は、行が足されて、戻る', await rl() === 2 && await W.has(D, P, id));
  await W.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'ok' });
  ok('16: 同じ判断を2回送っても、sn_ruling の行は1つ', await rl() === 2);
  await W.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'hide' }); await W.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'hide' });
  await W.diary(P, D0, 'm0', '直した', 'flow');
  ok('16: hide → 直しても隠れたまま。2回送っても行は1つ', await rl() === 3 && !(await W.has(D, P, id)) && (await W.page(P)).find(x => x.id === id).state === 'hidden');
  await W.call('kr_del', { p_token: P.t, p_id: id }); await W.diary(P, D0, 'm0', '消して書き直した', 'flow');
  ok('16: 消して同じ番号で書き直しても、隠れたまま(通報と判断は残る)', !(await W.has(D, P, id)) && await rc() === 6);
  eq('16: 形のちがう判断 → bad_arg。いない人 → not_found', [(await W.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'zzz' })).ERR, (await W.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'ok' })).ERR, (await W.admin('sn_admin_rule', { p_who: '00000000-0000-4000-8000-000000000000', p_id: id, p_verdict: 'ok' })).ERR], ['bad_arg', 'bad_arg', 'not_found']);

  /* 通報の1日の数 */
  const lim = await W.one(`select public._kr_lim('sn_report_day')`);
  await W.db.exec(`insert into public.sn_report (who, owner, entry, why) select '${J.who}', '${D.who}', 'x-' || g, 'ad' from generate_series(1, ${lim - 1}) g`);
  await W.diary(I, D0, 'm0', 'あいの日記', 'flow');
  eq('15: 1日の通報が sn_report_day 件をこえる → busy', (await W.call('sn_report', { p_token: J.t, p_who: I.who, p_id: id, p_why: 'ad' })).ERR, 'busy');
  await W.db.exec(`delete from public.sn_report where who='${J.who}' and entry like 'x-%'`);

  /* 17 */
  const E = await W.person('いー', { clear: false }), ids = ['m0', 'm1', 'm2'].map(s => `post-${D0}-${s}`);
  await W.call('sn_follow', { p_token: D.t, p_who: E.who });
  for (const s of ['m0', 'm1', 'm2']) await W.diary(E, D0, s, '新しい人の ' + s, 'flow');
  await W.age(E); await W.diary(E, D0, 'm3', '新しい人のページだけ', 'page');   // 最初の3件が済む前は、1日3件まで
  const none = async () => { for (const v of [A, B, C, D]) for (const [tab, same] of [['all', false], ['all', true], ['follow', false]]) if ((await W.flow(v, tab, same)).some(x => x.who === E.who)) return false; return true; };
  ok('17: 新しい人の flow の日記は、だれの流れにも出ない(フォローしていても)', await none());
  const mineE = (await W.flow(E)).filter(x => x.who === E.who);
  ok('17: 本人の流れには state:wait で出る。ページだけの日記は out', mineE.length === 3 && mineE.every(x => x.state === 'wait') && (await W.page(E)).find(x => x.id === `post-${D0}-m3`).state === 'out', mineE.map(x => x.state));
  eq('17: その人のページには出る(ほかの人が開いても)', (await W.page(D, E.who)).map(x => x.id).sort(), [...ids, `post-${D0}-m3`].sort());
  list = await W.admin('sn_admin_list');
  const we = list.wait.filter(x => x.who === E.who);
  ok('17: 運営の一覧の wait に first:true で出る(1人3件まで)', we.length === 3 && we.every(x => x.first === true && x.ruled === null && x.hidden === false), we);
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[0], p_verdict: 'ok' }); await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[1], p_verdict: 'ok' });
  ok('17: 2件の「問題なし」では出ない。sn_me の cleared は false', await none() && (await W.call('sn_me', { p_token: E.t })).cleared === false);
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[1], p_verdict: 'ok' });
  ok('17: 同じ日記の「問題なし」を2回送っても、3件にならない', await none());
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[2], p_verdict: 'ok' });
  ok('17: 3件めの「問題なし」で、flow が全部流れに出る。cleared は true・state は out', (await W.flow(A)).filter(x => x.who === E.who).length === 3 && (await W.call('sn_me', { p_token: E.t })).cleared === true && (await W.flow(E)).filter(x => x.who === E.who).every(x => x.state === 'out'));
  ok('17: 「フォロー中」にも出る', (await W.flow(D, 'follow')).filter(x => x.who === E.who).length === 3);
  ok('17: 3件たまった人の日記は、運営の一覧の wait から外れる', !(await W.admin('sn_admin_list')).wait.some(x => x.who === E.who));

  /* 気づいた事:「問題なし」3件のうちの1件を、後で「隠す」にすると、3件に足りなくなり、その人の日記が全部また流れから外れる(見本の裏側も同じ決まり) */
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[2], p_verdict: 'hide' });
  ok('17: (今の決まり)3件のうち1件を「隠す」にすると、問題なしが2件に戻り、その人の日記が流れから外れる。cleared は false', await none() && (await W.call('sn_me', { p_token: E.t })).cleared === false);
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[2], p_verdict: 'ok' });
  ok('17: 「問題なし」に戻すと、また出る', (await W.flow(A)).filter(x => x.who === E.who).length === 3);
  /* 18b の後ろ半分:「問題なし」の後に文を直す */
  await W.diary(E, D0, 'm0', '問題なしの後に直した', 'flow');
  list = await W.admin('sn_admin_list'); row = list.wait.find(x => x.who === E.who);
  ok('18b: 「問題なし」の後に text を直す → wait に edited:true で出る', row && row.id === ids[0] && row.edited === true && row.ruled === 'ok' && row.first === false, row);
  await W.diary(E, D0, 'm1', '新しい人の m1', 'flow');
  ok('18b: 文を変えずに書き直した日記は、edited にならない', (await W.admin('sn_admin_list')).wait.filter(x => x.who === E.who).length === 1);
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[0], p_verdict: 'ok' });
  ok('18b: 直した日記を、もう一度「問題なし」にすると、wait から外れる(判断の行が1つ足される)', !(await W.admin('sn_admin_list')).wait.some(x => x.who === E.who) && await W.one(`select count(*)::int from public.sn_ruling where member='${E.who}' and entry='${ids[0]}'`) === 2);
  await W.admin('sn_admin_rule', { p_who: E.who, p_id: ids[0], p_verdict: 'ok' });
  ok('18b: その後に同じ判断をもう1回送っても、行は増えない', await W.one(`select count(*)::int from public.sn_ruling where member='${E.who}' and entry='${ids[0]}'`) === 2);

  /* 18 */
  await W.call('sn_follow', { p_token: D.t, p_who: P.who });
  await W.diary(P, D0, 'm1', 'ぴーの昼', 'flow'); const idp = `post-${D0}-m1`;
  await W.diary(I, D0, 'm1', 'あいの昼', 'flow');
  await W.call('sn_report', { p_token: P.t, p_who: I.who, p_id: idp, p_why: 'ad' }); await W.call('sn_report', { p_token: C.t, p_who: I.who, p_id: idp, p_why: 'ad' });
  ok('18: (くらべ方の確かめ)止める前は、P と C の通報で隠れている', !(await W.has(D, I, idp)) && await W.has(D, P, idp));
  eq('18: sn_admin_rule(stop)', await W.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'stop' }), { ok: true });
  const gone = [];
  for (const v of [A, B, C, D]) for (const [tab, same] of [['all', false], ['all', true], ['follow', false]]) if ((await W.flow(v, tab, same)).some(x => x.who === P.who)) gone.push(v.name + tab + same);
  eq('18: 止めた人の日記が、どの流れにも出ない', gone, []);
  eq('18: ページは not_found。反応・通報も not_found。フォローは cannot', [(await W.page(D, P.who)).ERR, (await W.call('sn_react', { p_token: D.t, p_who: P.who, p_id: idp, p_gb: 1 })).ERR, (await W.call('sn_report', { p_token: D.t, p_who: P.who, p_id: idp, p_why: 'ad' })).ERR, (await W.call('sn_follow', { p_token: A.t, p_who: P.who })).ERR], ['not_found', 'not_found', 'not_found', 'cannot']);
  list = await W.admin('sn_admin_list');
  ok('18: 運営の一覧の wait に出ず、stopped に名前が出る。数も合う', !list.wait.some(x => x.who === P.who) && JSON.stringify(list.stopped) === JSON.stringify([{ who: P.who, name: 'ぴー' }]) && list.counts.stopped === 1, list.stopped);
  ok('18: 止めた人の名前が、フォローした人の一覧に出ない', !JSON.stringify(await W.call('sn_people', { p_token: D.t })).includes('ぴー'));
  eq('18: 止められた人の sn_flow・sn_page・sn_react・sn_rename → stopped', [(await W.call('sn_flow', { p_token: P.t })).ERR, (await W.call('sn_page', { p_token: P.t })).ERR, (await W.call('sn_react', { p_token: P.t, p_who: A.who, p_id: `post-${D0}-m2`, p_gb: 1 })).ERR, (await W.call('sn_rename', { p_token: P.t, p_name: 'x' })).ERR, (await W.call('sn_bio', { p_token: P.t, p_bio: 'x' })).ERR], ['stopped', 'stopped', 'stopped', 'stopped', 'stopped']);
  const meP = await W.call('sn_me', { p_token: P.t });
  ok('18: sn_me → state:stopped', meP.member === true && meP.state === 'stopped', meP);
  ok('18: 止められた人の通報は数えない(I の日記が戻る)', await W.has(D, I, idp));
  await W.diary(P, D0, 'm2', '止められている間に出す', 'flow');
  let c = await W.col(P, `post-${D0}-m2`);
  ok('7d: 止められている間に pub つきで書く → data.pub が落ちて保存される', c.pub === null && !('pub' in c.data), c);
  eq('18: 止められた人の sn_join → stopped', (await W.call('sn_join', { p_token: P.t, p_name: 'ぴー', p_agree: true })).ERR, 'stopped');
  await W.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'restore' });
  ok('18: restore で戻る(日記が流れに出て、通報もまた数える)', await W.has(D, P, idp) && !(await W.has(D, I, idp)) && (await W.call('sn_me', { p_token: P.t })).state === 'on');
  await W.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'stop' });
  eq('18: 止められたまま sn_leave → {ok:true}。入り直せない(stopped)', [await W.call('sn_leave', { p_token: P.t }), (await W.call('sn_join', { p_token: P.t, p_name: 'ぴー', p_agree: true })).ERR], [{ ok: true }, 'stopped']);
  ok('18: 止められたまま やめると、出し方の印は外れる', await W.one(`select count(*)::int from public.kr_entry where space='${P.space}' and (pub is not null or data ? 'pub')`) === 0);
  await W.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'restore' });
  eq('18: やめた人を restore すると、やめた状態に戻る(参加中にはならない)', await W.call('sn_me', { p_token: P.t }), { closed: false, member: false });

  /* 19 */
  const before = JSON.stringify(await W.q(`select (select count(*) from public.sn_ruling) as r, (select closed from public.sn_gate) as g, (select count(*) from public.sn_member where state='stopped') as s`));
  const plain = await W.one(`insert into auth.users (email_confirmed_at) values (now()) returning id`);
  const unconf = await W.one(`insert into auth.users (email_confirmed_at) values (null) returning id`); await W.db.exec(`insert into public.kr_master (uid) values ('${unconf}')`);
  for (const [what, sub] of [['ログインしただけの人', plain], ['メールを確かめていない運営', unconf], ['ログインの番号が無い', '']]) {
    eq(`19: ${what}の sn_admin_list・sn_admin_rule・sn_admin_gate → {ok:false}`, [await W.as('authenticated', 'sn_admin_list', {}, sub), await W.as('authenticated', 'sn_admin_rule', { p_who: A.who, p_id: null, p_verdict: 'stop' }, sub), await W.as('authenticated', 'sn_admin_gate', { p_closed: true }, sub)], [{ ok: false }, { ok: false }, { ok: false }]);
  }
  const an = [await W.call('sn_admin_list'), await W.call('sn_admin_rule', { p_who: A.who, p_id: null, p_verdict: 'stop' }), await W.call('sn_admin_gate', { p_closed: true })];
  ok('19: anon は、運営の関数を呼べない(permission denied)', an.every(r => /permission denied/.test(r.ERR || '')), an);
  ok('19: 何も変わっていない', JSON.stringify(await W.q(`select (select count(*) from public.sn_ruling) as r, (select closed from public.sn_gate) as g, (select count(*) from public.sn_member where state='stopped') as s`)) === before);
  eq('19: sn_admin_gate(null) → bad_arg', (await W.admin('sn_admin_gate', { p_closed: null })).ERR, 'bad_arg');
  const al = await W.admin('sn_admin_list');
  eq('19: 運営の一覧の鍵', [Object.keys(al).sort(), Object.keys(al.gate).sort(), Object.keys(al.counts).sort()], [['counts', 'gate', 'ok', 'renamed', 'stopped', 'wait'], ['at', 'closed', 'why'], ['first', 'on', 'out', 'reported', 'stopped']]);
  ok('19: counts.on・counts.out は、表の数と同じ', al.counts.on === await W.one(`select count(*)::int from public.sn_member where state='on'`) && al.counts.out === await W.one(`select count(*)::int from public.kr_entry where pub is not null`), al.counts);
}

/* ============================================================ 同じタイプ(21)・写真(23) ============================================================ */
section('同じタイプ・写真');
{
  const sameA = await W.flow(A, 'all', true), goals = new Set(sameA.map(x => x.who === A.who ? 'me' : x.type.goal));
  ok('21: p_same=true → goal が自分と同じ人と、自分の日記だけ', [...goals].every(g => g === 'me' || g === 'lose') && sameA.some(x => x.who === B.who) && sameA.some(x => x.who === A.who) && !sameA.some(x => x.who === C.who), [...goals]);
  await W.diary(D, D0, 'm0', 'でーの朝', 'flow');
  const sameD = await W.flow(D, 'all', true);
  ok('21: 自分の goal が空 → 自分の日記だけ', sameD.length >= 1 && sameD.every(x => x.who === D.who), sameD.map(x => x.name));
  await W.call('kr_settings', { p_token: D.t, p_settings: { type: { goal: 'A'.repeat(500), pace: ['x'], tags: 'veg', tone: 'tough', secret: 1 } } });
  eq('21: 設定 type に変な値 → 返事の type は決まった形', (await W.call('sn_me', { p_token: D.t })).type, { goal: '', pace: '', tags: [] });
  await W.call('kr_settings', { p_token: D.t, p_settings: { type: { goal: 'lose', pace: 'easy', tags: ['veg', 'BAD', 3, 'x'.repeat(21), ...Array(20).fill('ok')] } } });
  const ty = (await W.call('sn_me', { p_token: D.t })).type;
  ok('21: tags は、形の合う物だけ・10個まで', ty.goal === 'lose' && ty.tags.length === 10 && ty.tags[0] === 'veg' && ty.tags.every(x => /^[a-z]{1,20}$/.test(x)), ty);
  await W.call('kr_settings', { p_token: D.t, p_settings: { type: 'text' } });
  eq('21: type が物でない時も、決まった形', (await W.call('sn_me', { p_token: D.t })).type, { goal: '', pace: '', tags: [] });
  eq('20: tab がちがう → bad_arg', (await W.call('sn_flow', { p_token: A.t, p_tab: 'zzz' })).ERR, 'bad_arg');

  /* 23 */
  const id = `post-${D0}-m0`;
  await W.db.exec(`insert into public.sn_photo (space, entry, path, at) values ('${D.space}', '${id}', 'p/でー/old.jpg', now() - interval '31 days')`);
  const it = (await W.page(A, D.who)).find(x => x.id === id);
  ok('23: 31日前の写真 → 返事の photo が null。文は残る', it.photo === null && it.text === 'でーの朝', it);
  await W.db.exec(`insert into public.sn_photo (space, entry, path, at) values ('${B.space}', '${id}', 'p/びー/new.jpg', now() - interval '29 days')`);
  const n = await W.one(`select public._sn_sweep()`);
  ok('23: _sn_sweep で、古い行だけ消える(29日の行は残り、返事に出る)', n === 1 && await W.one(`select count(*)::int from public.sn_photo`) === 1 && (await W.page(A, B.who)).find(x => x.id === id).photo === 'p/びー/new.jpg', n);
  ok('23: 日記の文は残っている', (await W.col(D, id)).data.text === 'でーの朝');
}

/* ============================================================ 点検の select(ひととおり使った後) ============================================================ */
section('点検の select');
let lineupFirst;
{
  const [one, two, three] = lineupFirst = await W.lineup();
  ok('点検: その1 の文が動き、35行(点検1つ=1行)を返す', one.length === 35 && one.every(r => 'tbl' in r && 'kind' in r && 'what' in r && 'n' in r), one.length);
  eq('点検: ひととおり使った後、「知らせ」でない行は全部 0', one.filter(r => r.kind !== '知らせ' && Number(r.n) !== 0).map(r => `${r.tbl} ${r.what}=${r.n}`), []);
  ok('点検: 「知らせ」の行は、終わりに並ぶ', one.map(r => r.kind === '知らせ').join().replace(/^(false,)*(true,?)*$/, '') === '');
  ok('点検: 「知らせ」(消した日記へのブー・通報・判断・時刻)が、決まりどおり残っている', one.filter(r => r.kind === '知らせ' && Number(r.n) > 0).length >= 3, one.filter(r => r.kind === '知らせ'));
  eq('点検: その2(一覧に無い鍵)は 0行', two, []);
  const cnt = {}; for (const r of three) cnt[r.tbl] = [Number(r.n_rows), r.n_part === null ? null : Number(r.n_part)];
  const real = async t => Number(await W.one(`select count(*) from public.${t}`));
  ok('点検: その3 の行の数が、表の数と同じ(11行)', three.length === 11 && cnt.sn_member[0] === await real('sn_member') && cnt.sn_out[0] === await real('sn_out') && cnt.sn_react[0] === await real('sn_react')
    && cnt.sn_report[0] === await real('sn_report') && cnt.sn_ruling[0] === await real('sn_ruling') && cnt.sn_gate[0] === 1 && cnt.sn_gate[1] === 0
    && cnt['kr_entry(出している日記)'][0] === Number(await W.one(`select count(*) from public.kr_entry where pub is not null`)), cnt);
  /* 点検そのものの点検:わざと入れた誤りを見つける(後で元に戻す) */
  const base = Object.fromEntries(one.map(r => [r.what, Number(r.n)]));
  const bugs = [
    ['列 pub と、日記の中の pub がちがう', `update public.kr_entry set pub = 'page' where space='${B.space}' and id='post-${D0}-m0'`],
    ['出しているのに sn_out の行が無い', `delete from public.sn_out where space='${B.space}' and entry='post-${D0}-m0'`],
    ['消した日記に、気持ちの絵かグーが残っている', `insert into public.sn_react (who, space, entry, gb) values ('${A.who}', '${B.space}', 'post-nothing-m0', 1)`],
    ['自分の日記への反応', `insert into public.sn_react (who, space, entry, em) values ('${B.who}', '${B.space}', 'post-${D0}-m0', 'joy')`],
    ['止めた印(state)と、人への今の判断が合わない', `update public.sn_member set state = 'stopped' where id='${C.who}'`],
    ['同じ判断が続けて2つ(間に新しい通報も、文の直しも無い)', `insert into public.sn_ruling (member, entry, verdict) values ('${C.who}', null, 'restore'), ('${C.who}', null, 'restore')`],
    ['同じ判断が続けて2つ(間に新しい通報も、文の直しも無い)', `insert into public.sn_ruling (member, entry, verdict, at) values ('${B.who}', 'post-${D0}-m0', 'ok', now() + interval '1 hour'), ('${B.who}', 'post-${D0}-m0', 'ok', now() + interval '2 hours')`],
    ['同じ保存先・同じ日・同じ欄で、出している日記が2件', `insert into public.kr_entry (space, id, day, kind, data, pub, pub_at) select space, 'dup', day, kind, data, pub, pub_at from public.kr_entry where space='${B.space}' and id='post-${D0}-m0'`],
    ['やめたのに、やめた時 left_at が空', `update public.sn_member set state = 'left' where id='${C.who}'`],
    ['行が1つでない', `delete from public.sn_gate`],
  ];
  const missed = [];
  for (const [what, sql] of bugs) {
    await W.db.exec('begin'); await W.db.exec(sql);
    const r = (await W.lineup())[0].find(x => x.what === what);
    await W.db.exec('rollback');
    if (!r || !(Number(r.n) > base[what])) missed.push(what);
  }
  eq(`点検: わざと入れた誤り ${bugs.length} 個を、その1が見つける`, missed, []);
  await W.db.exec('begin'); await W.db.exec(`alter table public.sn_react drop constraint sn_react_em_check; alter table public.sn_report drop constraint sn_report_why_check;
    update public.sn_react set em = 'zzz' where ctid = (select ctid from public.sn_react limit 1); update public.sn_report set why = 'zzz' where ctid = (select ctid from public.sn_report limit 1)`);
  const t2 = (await W.lineup())[1]; await W.db.exec('rollback');
  eq('点検: 一覧に無い鍵を、その2が見つける', t2.map(r => [r.col, r.val, Number(r.n)]), [['sn_react.em', 'zzz', 1], ['sn_report.why', 'zzz', 1]]);
}

/* ============================================================ やめる(4)・消す(24)・もれない事(9) ============================================================ */
section('やめる・消す・もれない事');
{
  /* 4 */
  const L = await W.person('える'), id = `post-${D0}-m0`;
  await W.food(L, 'f0', D0, 0); await W.diary(L, D0, 'm0', 'えるの朝', 'flow'); await W.diary(L, D0, 'm1', 'えるの昼', 'page'); await W.diary(L, D1, 'm0', 'きのう', null);
  await W.call('sn_follow', { p_token: L.t, p_who: A.who }); await W.call('sn_follow', { p_token: A.t, p_who: L.who }); await W.call('sn_mute', { p_token: L.t, p_who: C.who });
  await W.call('sn_block', { p_token: B.t, p_who: L.who });
  await W.call('sn_react', { p_token: A.t, p_who: L.who, p_id: id, p_gb: 1, p_em: 'joy' }); await W.call('sn_react', { p_token: C.t, p_who: L.who, p_id: id, p_gb: -1, p_em: 'joy' });
  await W.call('sn_react', { p_token: L.t, p_who: A.who, p_id: `post-${D0}-m2`, p_em: 'love' });
  await W.db.exec(`insert into public.sn_photo (space, entry, path) values ('${L.space}', '${id}', 'p/える/1.jpg')`);
  const rev0 = (await W.call('kr_pull', { p_token: L.t })).rev;
  const l1 = await W.call('sn_leave', { p_token: L.t });
  eq('4: sn_leave の返事', l1, { ok: true });
  ok('4: 日記の pub の列と data.pub が全部無い。日記そのものは残る', await W.one(`select count(*)::int from public.kr_entry where space='${L.space}' and (pub is not null or data ? 'pub')`) === 0 && await W.one(`select count(*)::int from public.kr_entry where space='${L.space}' and kind='note'`) === 3);
  eq('4: フォロー・ミュート・自分の付けた反応・写真の行が無い。自分の日記に付いた反応は残る(非公開になるだけ)', await W.q(`select (select count(*)::int from public.sn_follow where a='${L.who}' or b='${L.who}') as f, (select count(*)::int from public.sn_mute where a='${L.who}') as m,
      (select count(*)::int from public.sn_react where who='${L.who}') as r, (select count(*)::int from public.sn_photo where space='${L.space}') as p,
      (select jsonb_agg(jsonb_build_array(gb, em) order by gb) from public.sn_react where space='${L.space}') as on_mine`), [{ f: 0, m: 0, r: 0, p: 0, on_mine: [[-1, 'joy'], [1, 'joy']] }]);
  const chg = await W.call('kr_changes', { p_token: L.t, p_since: rev0 });
  ok('4: kr_changes で、その日記が「pub の無い形」で届く(印の付いていた2件だけ)', chg.entries.length === 2 && chg.entries.every(e => !('pub' in e.data) && e.data.text), chg.entries);
  eq('4: もう1回 → {ok:true}', await W.call('sn_leave', { p_token: L.t }), { ok: true });
  eq('4: やめた後の sn_flow・sn_page・sn_follow → not_member。sn_me は member:false', [(await W.call('sn_flow', { p_token: L.t })).ERR, (await W.call('sn_page', { p_token: L.t })).ERR, (await W.call('sn_follow', { p_token: L.t, p_who: A.who })).ERR, await W.call('sn_me', { p_token: L.t })], ['not_member', 'not_member', 'not_member', { closed: false, member: false }]);
  ok('4: やめた人の日記は、だれの流れにもページにも出ない', !(await W.flow(A)).some(x => x.who === L.who) && (await W.page(A, L.who)).ERR === 'not_found');
  await W.diary(L, D0, 'm2', 'やめた後に出す', 'flow');
  let c = await W.col(L, `post-${D0}-m2`);
  ok('7d: やめた後に pub つきで書く → data.pub が落ちて保存される', c.pub === null && !('pub' in c.data), c);
  const back = await W.call('sn_join', { p_token: L.t, p_name: 'える2', p_agree: true });
  ok('4: 入り直すと who は同じ。名前は新しい。出し方の印は外れたまま(入り直しただけでは、1件も出ない)', back.who === L.who && back.name === 'える2' && back.cleared === true && await W.one(`select count(*)::int from public.kr_entry where space='${L.space}' and pub is not null`) === 0, back);
  ok('4: 入り直しても、前のブロックが効いている', (await W.page(L, B.who)).ERR === 'not_found' && (await W.call('sn_follow', { p_token: L.t, p_who: B.who })).ERR === 'cannot');
  await W.diary(L, D0, 'm0', 'えるの朝', 'flow');
  ok('7b: やめる前にブーした人の流れには、入り直して出し直しても戻らない。ほかの人には出る', !(await W.has(C, L, id)) && await W.has(A, L, id));
  /* 18c(順に送る形だけ) */
  await W.diary(L, D0, 'm1', '先に書く', 'flow'); await W.call('sn_leave', { p_token: L.t });
  const n1 = await W.one(`select count(*)::int from public.kr_entry where space='${L.space}' and (pub is not null or data ? 'pub')`);
  await W.diary(L, D0, 'm1', '後に書く', 'flow');
  const n2 = await W.one(`select count(*)::int from public.kr_entry where space='${L.space}' and (pub is not null or data ? 'pub')`);
  ok('18c: sn_leave と、pub つきの kr_put を、順に(どちらが先でも)→ pub の付いた日記が1件も無い(★同時は確かめていない)', n1 === 0 && n2 === 0, [n1, n2]);

  /* 24 */
  const K = await W.person('けー');
  await W.diary(K, D0, 'm0', 'けーの朝', 'flow');
  await W.call('sn_follow', { p_token: K.t, p_who: A.who }); await W.call('sn_follow', { p_token: A.t, p_who: K.who }); await W.call('sn_block', { p_token: K.t, p_who: C.who }); await W.call('sn_mute', { p_token: D.t, p_who: K.who });
  await W.call('sn_react', { p_token: K.t, p_who: A.who, p_id: `post-${D0}-m2`, p_em: 'joy' }); await W.call('sn_react', { p_token: A.t, p_who: K.who, p_id: `post-${D0}-m0`, p_gb: -1 });
  await W.call('sn_report', { p_token: K.t, p_who: B.who, p_id: `post-${D0}-m0`, p_why: 'ad' }); await W.call('sn_report', { p_token: D.t, p_who: K.who, p_id: `post-${D0}-m0`, p_why: 'ad' });
  eq('24: kr_delete', await W.call('kr_delete', { p_token: K.t }), '');
  eq('24: フォロー・ブロック・ミュート・反応・時刻・記録は消える。人の行(名前は空)と、通報・判断は残る', await W.q(`select (select count(*)::int from public.sn_member where id='${K.who}' and space is null and name = '' and state = 'left') as m,
      (select count(*)::int from public.sn_follow where a='${K.who}' or b='${K.who}') as f, (select count(*)::int from public.sn_block where a='${K.who}' or b='${K.who}') as b,
      (select count(*)::int from public.sn_mute where a='${K.who}' or b='${K.who}') as u, (select count(*)::int from public.sn_react where who='${K.who}' or space='${K.space}') as r,
      (select count(*)::int from public.sn_report where who='${K.who}' or owner='${K.who}') as p, (select count(*)::int from public.sn_ruling where member='${K.who}') as g,
      (select count(*)::int from public.sn_out where space='${K.space}') as o, (select count(*)::int from public.kr_entry where space='${K.space}') as e`), [{ m: 1, f: 0, b: 0, u: 0, r: 0, p: 2, g: 3, o: 0, e: 0 }]);
  let fine = true; for (const v of [A, B, C, D]) { const f = await W.flow(v); if (f.some(x => x.who === K.who)) fine = false; if ((await W.call('sn_people', { p_token: v.t })).ERR) fine = false; }
  ok('24: ほかの人の流れと一覧が、こわれずに返る', fine);
  eq('24: 消した後の sn_me・sn_join → gone', [(await W.call('sn_me', { p_token: K.t })).ERR, (await W.call('sn_join', { p_token: K.t, p_name: 'けー', p_agree: true })).ERR], ['gone', 'gone']);
  eq('点検: やめる・消すの後も、「知らせ」でない行は全部 0', (await W.lineup())[0].filter(r => r.kind !== '知らせ' && Number(r.n) !== 0).map(r => `${r.tbl} ${r.what}=${r.n}`), []);

  /* 9 */
  const all = W.seen.join('\n'), people = [A, B, C, D, L, K];
  const leak = [];
  for (const p of people) for (const [what, v] of [['引き継ぎ用のID', p.t], ['IDの sha256', p.hash], ['保存先の番号', p.space]]) if (all.includes(v)) leak.push(p.name + ' ' + what);
  for (const [what, v] of [['呼び名', 'よびな'], ['体重', '61.5'], ['量', '"g"'], ['栄養の値', 'kcal'], ['食品の番号', '"fid"'], ['言い方', 'tough'], ['言い方の鍵', '"tone"'], ['控え', '"undo"'], ['運動の分', '"min"'], ['token', 'token'], ['space', '"space"']]) if (all.includes(v)) leak.push(what);
  eq(`9: sn_ の返事 ${W.seen.length} 個を全部文字にしても、ID・その sha256・保存先の番号・呼び名・体重・量・栄養の値が入っていない`, leak, []);
  ok('9: (くらべ方の確かめ)返事には、人の番号と名前は入っている', all.includes(A.who) && all.includes('えー') && W.seen.length > 300, W.seen.length);
  const keys = new Set(); for (const s of W.seen) { const j = JSON.parse(s); for (const it of (j && (j.items || j.wait)) || []) for (const k of Object.keys(it)) keys.add(k); }
  eq('9: 日記1件の鍵は、頭の一覧の鍵だけ', [...keys].filter(k => ![...DKEYS, 'state', 'got', 'my', 'hidden', 'first', 'ruled', 'edited', 'reports', 'reporters'].includes(k)), []);
}

/* ============================================================ 流れの続き(20)・運営の一覧が100件をこえる時(18b)・数の上限(12b) ============================================================ */
section('流れの続き・運営の一覧・数の上限');
{
  const X = await world(), d = []; for (let i = 0; i < 12; i++) d.push(await X.day(i));
  /* 0人・1人 */
  const P1 = await X.person('ひとり');
  const f0 = await X.call('sn_flow', { p_token: P1.t });
  eq('22: 人が1人・日記0件でも、流れとページが返る', [f0, (await X.call('sn_page', { p_token: P1.t })).items, await X.call('sn_people', { p_token: P1.t })], [{ items: [], next: null, today: 0 }, [], { follows: [], followers: [], feels: [], blocks: [], mutes: [] }]);
  eq('22: 運営の一覧(日記0件)', (await X.admin('sn_admin_list')).wait, []);
  const P2 = await X.person('ふたり'), slots = ['m0', 'm1', 'm2', 'm3'], made = [];
  /* 45件。3件ずつ同じ時刻(同じまとまりの中で書く) */
  for (let i = 0; i < 45; i++) {
    if (i % 3 === 0) await X.db.exec('begin');
    const p = i % 2 ? P1 : P2, day = d[Math.floor(i / 8)], s = slots[Math.floor(i / 2) % 4];
    await X.diary(p, day, s, '日記 ' + i, 'flow'); made.push(p.who + '/' + `post-${day}-${s}`);
    if (i % 3 === 2) await X.db.exec('commit');
  }
  ok('20: (くらべ方の確かめ)45件が出ていて、同じ時刻の日記が並んでいる', await X.one(`select count(*)::int from public.kr_entry where pub='flow'`) === 45 && await X.one(`select count(distinct pub_at)::int from public.kr_entry where pub='flow'`) <= 15, await X.q(`select count(*)::int n, count(distinct pub_at)::int d from public.kr_entry where pub='flow'`));
  const all = await X.flow(P1);
  eq('20: 45件 → 20・20・5件。next が null で終わる', all.pages, [20, 20, 5]);
  eq('20: 重なりも抜けも無い(同じ時刻に出た日記が並んでも)', all.map(x => x.who + '/' + x.id).sort(), [...made].sort());
  ok('20: 新しく出した順', all.every((x, i) => i === 0 || all[i - 1].out_at >= x.out_at));
  const pg1 = await X.call('sn_flow', { p_token: P1.t });
  await X.diary(P2, d[10], 'm0', '途中で出た日記', 'flow');
  const rest = []; let nx = pg1.next; while (nx) { const r = await X.call('sn_flow', { p_token: P1.t, p_next: nx }); rest.push(...r.items); nx = r.next; }
  ok('20: 途中で新しい日記が出ても、続きに重なりも抜けも出ない', rest.length === 25 && new Set([...pg1.items, ...rest].map(x => x.who + '/' + x.id)).size === 45 && !rest.some(x => x.text === '途中で出た日記'), rest.length);
  eq('20: こわれた p_next → bad_arg', [(await X.call('sn_flow', { p_token: P1.t, p_next: { at: 'x', who: 'y', id: 'z' } })).ERR, (await X.call('sn_flow', { p_token: P1.t, p_next: { at: pg1.next.at } })).ERR, (await X.call('sn_flow', { p_token: P1.t, p_next: [1, 2] })).ERR, (await X.call('sn_page', { p_token: P1.t, p_next: { day: 'x' } })).ERR], ['bad_arg', 'bad_arg', 'bad_arg', 'bad_arg']);
  const pgs = []; let n2 = null, guard = 0; const got = [];
  do { const r = await X.call('sn_page', { p_token: P1.t, p_who: P2.who, p_next: n2 }); pgs.push(r.items.length); got.push(...r.items); n2 = r.next; } while (n2 && ++guard < 10);
  ok('20: 人のページも 20件ずつ。日の新しい順で、重なりも抜けも無い', JSON.stringify(pgs) === '[20,4]' && new Set(got.map(x => x.id)).size === 24 && got.every((x, i) => i === 0 || got[i - 1].day >= x.day), pgs);

  /* 18b:確かめ待ちが100件をこえている時 */
  const news = [];
  for (let k = 0; k < 40; k++) { const p = await X.person('しんじん' + k, { clear: false }); news.push(p); await X.db.exec('begin'); for (let i = 0; i < 3; i++) await X.diary(p, d[0], slots[i], 'まち ' + i, 'flow'); await X.db.exec('commit'); }
  await X.diary(P1, d[11], 'm0', '後から出て、通報される', 'flow');
  await X.call('sn_report', { p_token: P2.t, p_who: P1.who, p_id: `post-${d[11]}-m0`, p_why: 'ad' });
  const al = await X.admin('sn_admin_list');
  ok('18b: 待ちが100件をこえていても、後から出て通報された日記が wait の先頭に出る。一覧は100件まで', al.wait.length === 100 && al.wait[0].who === P1.who && al.wait[0].id === `post-${d[11]}-m0` && al.wait[0].first === false && JSON.stringify(al.wait[0].reports.map(x => x.why + x.n)) === '["ad1"]', [al.wait.length, al.wait[0]]);
  eq('18b: counts.reported・counts.first は、100件で切る前の数', [al.counts.reported, al.counts.first], [1, 120]);
  ok('18b: 2件目からは、古い順', al.wait.slice(1).every((x, i, a) => i === 0 || a[i - 1].out_at <= x.out_at));

  /* 12b:ブロック・ミュートの数の上限。フォローの数の上限。人の行は、まとめて直接入れる(にせの人) */
  const lim = await X.one(`select public._kr_lim('sn_hide_max')`), fl = await X.one(`select public._kr_lim('sn_follow_max')`), n = Math.max(lim, fl) + 1;
  await X.db.exec(`with s as (insert into public.kr_space (token_hash, created_at) select 'bulk-' || g, now() - interval '30 days' from generate_series(1, ${n}) g returning id, token_hash)
    insert into public.sn_member (space, name) select id, token_hash from s`);
  await X.db.exec(`insert into public.sn_block (a, b) select '${P1.who}', id from public.sn_member where name like 'bulk-%' order by name limit ${lim};
    insert into public.sn_mute (a, b) select '${P1.who}', id from public.sn_member where name like 'bulk-%' order by name limit ${lim};
    insert into public.sn_follow (a, b) select '${P2.who}', id from public.sn_member where name like 'bulk-%' order by name limit ${fl}`);
  const last = await X.one(`select id from public.sn_member where name like 'bulk-%' order by name desc limit 1`), first = await X.one(`select id from public.sn_member where name like 'bulk-%' order by name limit 1`);
  eq('12b: ブロック・ミュートが sn_hide_max 人をこえる → busy', [(await X.call('sn_block', { p_token: P1.t, p_who: last })).ERR, (await X.call('sn_mute', { p_token: P1.t, p_who: last })).ERR], ['busy', 'busy']);
  eq('12b: もう付けている人への2回目は、上限でも通る。外すのも通る', [await X.call('sn_block', { p_token: P1.t, p_who: first }), await X.call('sn_mute', { p_token: P1.t, p_who: first, p_on: false })], [{ ok: true, blocked: true }, { ok: true, muted: false }]);
  eq('10: フォローが sn_follow_max 人をこえる → busy', (await X.call('sn_follow', { p_token: P2.t, p_who: last })).ERR, 'busy');
  await X.db.exec(`delete from public.kr_space where token_hash like 'bulk-%'`);

  /* 22:200人・日記1万件(仮のデータを、まとめて直接入れる)。速さは参考 */
  await X.db.exec(`
    with s as (insert into public.kr_space (token_hash, created_at, settings) select 'big-' || g, now() - interval '30 days',
        jsonb_build_object('type', jsonb_build_object('goal', (array['lose','muscle','keep','health'])[1 + g % 4], 'pace', 'easy', 'tags', '[]'::jsonb)) from generate_series(1, 200) g returning id, token_hash),
      m as (insert into public.sn_member (space, name, joined_at) select id, token_hash, now() - interval '30 days' from s returning id, space)
    insert into public.sn_ruling (member, entry, verdict) select m.id, 'seen-' || i, 'ok' from m, generate_series(1, 3) i;
    insert into public.kr_entry (space, id, day, kind, data, pub, pub_at, pub_edit)
      select m.space, 'post-' || to_char(current_date - dd, 'YYYY-MM-DD') || '-m' || sl, current_date - dd, 'note',
        jsonb_build_object('post', 'm' || sl, 'text', 'しごとのあとの ' || dd, 'pub', case when (dd + sl) % 7 = 0 then 'page' else 'flow' end, 'at', '12:00'),
        case when (dd + sl) % 7 = 0 then 'page' else 'flow' end, now() - make_interval(days => dd, mins => sl * 60 + (row_number() over ())::int % 50), now()
      from public.sn_member m, generate_series(1, 13) dd, generate_series(0, 3) sl where m.name like 'big-%' and not (dd = 13 and sl >= 2);
    insert into public.sn_out (space, entry, at) select space, id, pub_at from public.kr_entry e where pub is not null and not exists (select 1 from public.sn_out o where o.space = e.space and o.entry = e.id);
    insert into public.kr_entry (space, id, day, kind, data) select m.space, 'f-' || dd || '-' || sl, current_date - dd, 'food', jsonb_build_object('n', 'ごはん', 'm', sl, 'g', 150)
      from public.sn_member m, generate_series(1, 13) dd, generate_series(0, 2) sl where m.name like 'big-%';`);
  const total = await X.one(`select count(*)::int from public.kr_entry where pub is not null`);
  const tA = Date.now(); const big1 = await X.call('sn_flow', { p_token: P1.t }); const ms1 = Date.now() - tA;
  const tB = Date.now(); const big2 = await X.call('sn_flow', { p_token: P1.t, p_next: big1.next }); const ms2 = Date.now() - tB;
  const tC = Date.now(); const bigS = await X.call('sn_flow', { p_token: P1.t, p_tab: 'all', p_same: true }); const ms3 = Date.now() - tC;
  const tD = Date.now(); const bigP = await X.call('sn_page', { p_token: P1.t, p_who: await X.one(`select id from public.sn_member where name = 'big-7'`) }); const ms4 = Date.now() - tD;
  const tE = Date.now(); const bigA = await X.admin('sn_admin_list'); const ms5 = Date.now() - tE;
  ok(`22: 人が200人あまり・出している日記 ${total} 件で、sn_flow・sn_page・sn_admin_list が返る(参考:流れ1回目 ${ms1}ms・続き ${ms2}ms・同じタイプ ${ms3}ms・ページ ${ms4}ms・運営 ${ms5}ms。PGlite の数)`,
    total > 10000 && big1.items.length === 20 && big2.items.length === 20 && bigP.items.length === 20 && !bigS.ERR && bigA.ok === true && new Set([...big1.items, ...big2.items].map(x => x.who + x.id)).size === 40, [total, big1.ERR, big2.ERR, bigS.ERR, bigP.ERR, bigA.ERR]);
  ok('22: 人のページの nth・mark は、記録から数えた数(3食の日が13日)', bigP.items.every(x => x.mark === '111') && bigP.items[0].nth === 13 && bigP.items[19].nth < 13, bigP.items.map(x => [x.day, x.nth, x.mark]));
  X.speed = { total, ms1, ms2, ms3, ms4, ms5 }; W.speed = X.speed;
  eq('点検: 200人・1万件の世界でも、点検の select が動き、「知らせ」でない行は全部 0', (await X.lineup())[0].filter(r => r.kind !== '知らせ' && Number(r.n) !== 0).map(r => `${r.tbl} ${r.what}=${r.n}`), []);
  await X.db.close();
}

/* ============================================================ 記録の日数と印(25) ============================================================ */
section('記録の日数と星');
{
  const X = await world(), d = []; for (let i = 0; i < 9; i++) d.push(await X.day(i));
  const M = await X.person('まーく');
  const three = async (day, pre) => { for (const m of [0, 1, 2]) await X.food(M, `${pre}${m}`, day, m); };
  await X.food(M, 'a0', d[8], 0);                                                      // 1食だけ → 100
  await three(d[7], 'b');                                                              // 3食 → 111
  await three(d[6], 'c'); await X.put(M, 'cx', d[6], 'ex', { n: 'ジョギング', min: 20 });   // 3食+運動 → 111(運動は星にしない)
  await X.put(M, 'dx', d[5], 'ex', { n: 'さんぽ', min: 20 });                           // 運動だけ → 000
  await X.food(M, 'e0', d[4], 0); for (const m of [1, 2]) await X.put(M, `skip-${d[4]}-m${m}`, d[4], 'note', { text: '食べなかった', skip: m });   // 1食+食べなかった2つ → 111
  for (const m of [0, 1, 2]) await X.put(M, `skip-${d[3]}-m${m}`, d[3], 'note', { text: '食べなかった', skip: m });                              // 3食とも食べなかった → 111
  await X.put(M, `skip-${d[2]}-m0`, d[2], 'note', { text: '食べなかった', skip: 0 });                                                           // 食べなかった1つだけ → 100(星は付く。記録した日には数えない)
  await three(d[1], 'h'); await X.put(M, `hkauto-${d[1]}`, d[1], 'ex', { n: 'ヘルスケア', hk: 1, steps: 8000 });                                // 3食+ヘルスケアの合計だけ → 111
  await X.food(M, 'i0', d[0], 0); await X.food(M, 'i3', d[0], 3, 'おやつ'); await X.put(M, `skip-${d[0]}-m0`, d[0], 'note', { text: '食べなかった', skip: 0 });   // 朝と間食(朝の「食べなかった」は効かない)→ 100
  for (let i = 0; i < 9; i++) await X.chat(M, d[i], 0, '日 ' + i, 'page');
  const pg = await X.page(M), by = Object.fromEntries(pg.map(x => [x.day, [x.mark, x.nth]]));
  eq('25: その日の星 mark(1食・3食・3食+運動・運動だけ・1食+食べなかった・全部食べなかった・食べなかった1つ・3食+ヘルスケアの合計・朝と間食)', [8, 7, 6, 5, 4, 3, 2, 1, 0].map(i => by[d[i]][0]), ['100', '111', '111', '000', '111', '111', '100', '111', '100']);
  eq('25: 記録◯日目 nth は、間の日があいても減らない(記録していない日は、前の数のまま)', [8, 7, 6, 5, 4, 3, 2, 1, 0].map(i => by[d[i]][1]), [1, 2, 3, 3, 4, 5, 5, 6, 7]);
  await X.call('kr_del', { p_token: M.t, p_id: 'a0' });
  eq('25: 記録を消すと、nth が減る', (await X.page(M)).find(x => x.day === d[0]).nth, 6);
  /* アプリの dayStars・recNth と、同じ記録でくらべる(でたらめに作った40日ぶん) */
  {
    const app = createRequire(import.meta.url)('./harness.js').makeHarness().load(), Z = await X.person('くらべ'), days = {}, ds = [];
    let seed = 11; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    await X.db.exec('begin');
    for (let i = 0; i < 40; i++) {
      const k = await X.day(i + 1), D = days[k] = { foods: [], ex: [], notes: [] }; ds.push(k);
      const kind = rnd(6);   // 0=何も無い日 1=運動かメモだけ 2〜5=食事あり
      if (kind === 0) continue;
      for (const m of [0, 1, 2, 3]) {
        const what = kind === 1 ? 9 : rnd(5);   // 0・1=食べ物 2=食べなかった 3=食べ物と「食べなかった」の両方 4=無し
        if (what === 0 || what === 1 || what === 3) { const id = `f${i}-${m}`; D.foods.push({ id, m, n: 'たべもの', g: 100, v: {} }); await X.food(Z, id, k, m, 'たべもの'); }
        if ((what === 2 || what === 3) && m < 3) { const id = `skip-${k}-m${m}`; D.notes.push({ id, text: '食べなかった', skip: m }); await X.put(Z, id, k, 'note', { text: '食べなかった', skip: m }); }
      }
      if (rnd(3) === 0) { const id = `e${i}`; D.ex.push({ id, n: 'あるく', min: 10 }); await X.put(Z, id, k, 'ex', { n: 'あるく', min: 10 }); }
      if (rnd(4) === 0) { const id = `hkauto-${k}`; D.ex.push({ id, n: 'ヘルスケア', hk: 1 }); await X.put(Z, id, k, 'ex', { n: 'ヘルスケア', hk: 1 }); }
      if (rnd(3) === 0) { const id = `memo${i}`; D.notes.push({ id, text: 'ただのメモ' }); await X.put(Z, id, k, 'note', { text: 'ただのメモ' }); }
    }
    await X.db.exec('commit');
    app.run(`S.days=${JSON.stringify(days)}`);
    const mine = ds.map(k => [app.run(`dayStars('${k}')`), app.run(`recNth('${k}')`), app.run(`logged('${k}')`)]);
    const theirs = []; for (const k of ds) theirs.push([await X.one(`select public._sn_mark('${Z.space}', '${k}')`), await X.one(`select public._sn_nth('${Z.space}', '${k}')`), await X.one(`select public._sn_logged('${Z.space}', '${k}')`)]);
    eq('25: アプリの dayStars・recNth・logged と、同じ記録で同じ答え(でたらめに作った40日ぶん)', theirs, mine);
    ok('25: (くらべ方の確かめ)星の形 000・111・1つ・2つ と、記録した日・していない日が、どれも出ている', ['000', '111'].every(v => mine.some(x => x[0] === v)) && [1, 2].every(n => mine.some(x => x[0].split('1').length - 1 === n)) && [true, false].every(v => mine.some(x => x[2] === v)) && mine[0][1] > 5, mine.map(x => x[0]).join(' '));
  }
  /* アプリの snsFits(出せる長さか)と、同じ文でくらべる */
  {
    const app = createRequire(import.meta.url)('./harness.js').makeHarness().load(), cases = [];
    let seed = 5; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    for (let i = 0; i < 80; i++) {
      const lines = 1 + rnd(7), text = Array.from({ length: lines }, () => (rnd(3) ? 'あ' : '🍙').repeat([0, 1, 20, 39, 40, 41, 79, 80, 81][rnd(9)])).join('\n');
      const mode = rnd(4), ats = mode === 0 ? undefined : Array.from({ length: mode === 1 ? lines + rnd(2) : lines }, (_, j) => (j === 0 && mode !== 3) || rnd(2) ? '0' + rnd(10) + ':00' : '');
      cases.push(ats ? { text, ats } : { text });
    }
    const mine = cases.map(c => app.run(`snsFits(${JSON.stringify(c.text)},${JSON.stringify(c.ats)})`)), theirs = [];
    for (const c of cases) theirs.push(await X.one(`select public._sn_fits(${lit(c)})`));
    eq('8: アプリの snsFits と、同じ文で同じ答え(でたらめに作った80個)', theirs, mine);
    ok('8: (くらべ方の確かめ)出せる・出せないの両方がある', mine.filter(Boolean).length > 10 && mine.filter(x => !x).length > 10, mine.filter(Boolean).length);
  }
  /* today */
  const N = await X.person('きょう2'), O = await X.person('きょう3'), Q = await X.person('きょう4'), R = await X.person('きょう5', { clear: false });
  await X.food(N, 'n0', d[0], 0); await X.food(O, 'o0', d[1], 0); await X.food(Q, 'q0', d[0], 0); await X.food(R, 'r0', d[0], 1);
  eq('25: today は、今日の食事を記録した参加中の人の数(出したかどうか・確かめ待ちは見ない)', (await X.call('sn_flow', { p_token: M.t })).today, 4);
  await X.admin('sn_admin_rule', { p_who: Q.who, p_id: null, p_verdict: 'stop' }); await X.call('sn_leave', { p_token: R.t });
  eq('25: 止められた人・やめた人は today に数えない', (await X.call('sn_flow', { p_token: M.t })).today, 2);
  await X.db.close();
}

/* ============================================================ 土台(draft_foundation.sql の確かめ 1〜11。SNS を当てた後の形で) ============================================================ */
section('土台');
{
  const X = await world(), T1 = tokOf(1), T2 = tokOf(2), T3 = tokOf(3), T4 = tokOf(4), c = (fn, a) => X.call(fn, a);
  const st = await c('kr_create', { p_token: T1 });
  ok('土台1: kr_create → 空の中身。もう1回 → exists', st.rev === 0 && st.entries.length === 0 && (await c('kr_create', { p_token: T1 })).ERR === 'exists', st);
  const n0 = await X.one(`select count(*)::int from public.kr_space`);
  ok('土台2: kr_pull(無いID) → no_space。保存先の数は増えない', (await c('kr_pull', { p_token: T2 })).ERR === 'no_space' && await X.one(`select count(*)::int from public.kr_space`) === n0);
  await c('kr_put', { p_token: T1, p_id: 'e1', p_day: D0, p_kind: 'food', p_data: { n: 'a' } }); const key = await c('kr_ai_make', { p_token: T1 });
  eq('土台3: kr_delete', await c('kr_delete', { p_token: T1 }), '');
  eq('土台3: 消した後は kr_pull・kr_put・kr_join・kr_create・kr_delete が、どれも gone', [(await c('kr_pull', { p_token: T1 })).ERR, (await c('kr_put', { p_token: T1, p_id: 'e2', p_day: D0, p_kind: 'food', p_data: {} })).ERR, (await c('kr_join', { p_token: T1 })).ERR, (await c('kr_create', { p_token: T1 })).ERR, (await c('kr_delete', { p_token: T1 })).ERR], ['gone', 'gone', 'gone', 'gone', 'gone']);
  ok('土台3: 記録の行が0件。AI用の鍵は使えない', await X.one(`select count(*)::int from public.kr_entry`) === 0 && await X.as('service_role', '_kr_ai_pull', { p_key: key }) === null);
  await c('kr_create', { p_token: T2 }); await c('kr_put', { p_token: T2, p_id: 'e1', p_day: D0, p_kind: 'food', p_data: { n: 'a' } }); const key2 = await c('kr_ai_make', { p_token: T2 });
  const me = await c('sn_join', { p_token: T2, p_name: 'まわす', p_agree: true });
  const before = (await c('kr_pull', { p_token: T2 })).entries;
  eq('土台4: kr_rotate', await c('kr_rotate', { p_token: T2, p_new: T3 }), '');
  ok('土台4: 新しいIDで、前と同じ記録。前のIDは gone。AI用の鍵は使えない。SNS の人の番号は同じ', JSON.stringify((await c('kr_pull', { p_token: T3 })).entries) === JSON.stringify(before) && (await c('kr_pull', { p_token: T2 })).ERR === 'gone'
    && await X.as('service_role', '_kr_ai_pull', { p_key: key2 }) === null && (await c('sn_me', { p_token: T3 })).who === me.who);
  eq('土台4: もう1回 → gone。10分たたずに → busy', [(await c('kr_rotate', { p_token: T2, p_new: T3 })).ERR, (await c('kr_rotate', { p_token: T3, p_new: T4 })).ERR], ['gone', 'busy']);
  await X.db.exec(`update public.kr_space set rotated_at = now() - interval '11 minutes'`); await c('kr_create', { p_token: T4 });
  eq('土台4: 今ある別のID → exists。消したID → gone。同じID・形のちがうID → bad_token', [(await c('kr_rotate', { p_token: T3, p_new: T4 })).ERR, (await c('kr_rotate', { p_token: T3, p_new: T1 })).ERR, (await c('kr_rotate', { p_token: T3, p_new: T3 })).ERR, (await c('kr_rotate', { p_token: T3, p_new: 'x' })).ERR], ['exists', 'gone', 'bad_token', 'bad_token']);

  /* 6:でたらめに足す・直す・消す。途中の番号から kr_changes をくり返して作った中身が、kr_pull と同じ */
  let seed = 7; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
  const local = new Map(); let since = null, sets = null, bad = 0, fulls = 0;
  const sync = async () => {
    let more = true, guard = 0;
    while (more && ++guard < 50) {
      const r = await c('kr_changes', { p_token: T3, p_since: since });
      if (r.same) return; if (r.full) { fulls++; local.clear(); for (const e of r.entries) local.set(e.id, e); sets = r.settings; since = r.rev; return; }
      for (const e of r.entries) local.set(e.id, e); for (const g of r.gone) local.delete(g); if ('settings' in r) sets = r.settings; since = r.upto; more = r.more;
    }
  };
  await sync();
  for (let i = 0; i < 400; i++) {
    const k = rnd(10), id = 'r' + rnd(40);
    if (k < 6) await c('kr_put', { p_token: T3, p_id: id, p_day: D0, p_kind: 'food', p_data: { n: 'x' + i } });
    else if (k < 9) await c('kr_del', { p_token: T3, p_id: id });
    else await c('kr_settings', { p_token: T3, p_settings: { nick: 'n' + i } });
    if (rnd(7) === 0) {
      await sync(); const p = await c('kr_pull', { p_token: T3 });
      const a = JSON.stringify([...local.values()].sort((x, y) => x.id < y.id ? -1 : 1)), b = JSON.stringify([...p.entries].sort((x, y) => x.id < y.id ? -1 : 1));
      if (a !== b || JSON.stringify(sets) !== JSON.stringify(p.settings)) bad++;
    }
  }
  ok('土台6: 足す・直す・消すを、でたらめに400回。途中の番号から kr_changes で作った中身が、いつも kr_pull と同じ(全部の受け取りは、初めの1回だけ)', bad === 0 && fulls === 1, { bad, fulls });
  await c('kr_put', { p_token: T3, p_id: 'again', p_day: D0, p_kind: 'food', p_data: { n: '1' } }); await sync(); await c('kr_del', { p_token: T3, p_id: 'again' }); await c('kr_put', { p_token: T3, p_id: 'again', p_day: D0, p_kind: 'food', p_data: { n: '2' } });
  let r = await c('kr_changes', { p_token: T3, p_since: since });
  ok('土台7: 消した記録を同じ番号でもう一度書く → gone に出ず、entries に出る', !r.gone.includes('again') && r.entries.some(e => e.id === 'again' && e.data.n === '2'), r);
  await sync(); await X.db.exec('begin'); for (let i = 0; i < 600; i++) await c('kr_put', { p_token: T3, p_id: 'bulk' + i, p_day: D0, p_kind: 'food', p_data: { n: 'b' } }); await X.db.exec('commit');
  const a1 = await c('kr_changes', { p_token: T3, p_since: since }), a2 = await c('kr_changes', { p_token: T3, p_since: a1.upto });
  ok('土台8: 600件を一度に変える → more:true が1回、次で more:false。足して600件', a1.more === true && a2.more === false && a1.entries.length + a2.entries.length === 600 && a2.upto === a2.rev, [a1.entries.length, a2.entries.length]);
  await sync(); const old = since;
  await c('kr_del', { p_token: T3, p_id: 'bulk0' }); await X.db.exec(`update public.kr_gone set at = now() - interval '91 days'`); await c('kr_del', { p_token: T3, p_id: 'bulk1' });
  r = await c('kr_changes', { p_token: T3, p_since: old });
  ok('土台9: 知らせを捨てた後、古い番号で聞く → full:true。大きすぎる番号・負の番号・null も full', r.full === true && (await c('kr_changes', { p_token: T3, p_since: 999999 })).full === true && (await c('kr_changes', { p_token: T3, p_since: -1 })).full === true && (await c('kr_changes', { p_token: T3, p_since: null })).full === true, r);
  since = r.rev; await c('kr_settings', { p_token: T3, p_settings: { nick: 'だけ' } }); r = await c('kr_changes', { p_token: T3, p_since: since });
  ok('土台10: 設定だけ変える → settings だけが返る', r.entries.length === 0 && r.gone.length === 0 && r.settings.nick === 'だけ', r);
  since = r.upto; await c('kr_put', { p_token: T3, p_id: 'only', p_day: D0, p_kind: 'food', p_data: { n: 'o' } }); r = await c('kr_changes', { p_token: T3, p_since: since });
  ok('土台10: 記録だけ変える → settings が無い', r.entries.length === 1 && !('settings' in r), r);
  eq('土台10: 変わっていない → same', await c('kr_changes', { p_token: T3, p_since: r.upto }), { rev: r.rev, same: true });
  /* 5:1時間に作れる数 */
  const lim = await X.one(`select public._kr_lim('create_hour')`); let made = await X.one(`select (select count(*) from public.kr_space where created_at > now() - interval '1 hour')::int + (select count(*) from public.kr_dead where why='deleted' and at > now() - interval '1 hour')::int`), busy = null;
  await X.db.exec(`insert into public.kr_space (token_hash) select 'fill-' || g from generate_series(1, ${lim - made - 1}) g`);
  const okLast = await c('kr_create', { p_token: tokOf(50) }), over = await c('kr_create', { p_token: tokOf(51) }), overJoin = await c('kr_join', { p_token: tokOf(52) });
  ok('土台5: 1時間に create_hour をこえて作る → busy(kr_create も、古い版の kr_join も)。今ある保存先の読み書きは通る', !okLast.ERR && over.ERR === 'busy' && overJoin.ERR === 'busy' && !(await c('kr_pull', { p_token: T3 })).ERR && !(await c('kr_join', { p_token: T3 })).ERR
    && !(await c('kr_put', { p_token: T3, p_id: 'after', p_day: D0, p_kind: 'food', p_data: { n: 'a' } }))?.ERR, [okLast.ERR, over, overJoin]);
  await X.db.close();
}

/* ============================================================ 土台の設計(調査/SNS_土台の設計_1229.md)の穴 ============================================================ */
const F = (day, slot) => `post-${day}-${slot}`;
const pubOf = async (X, p, id) => { const r = await X.col(p, id); return r ? r.pub : undefined; };
const namesFor = async (X, viewer, owner, id) => (await X.page(viewer, owner.who)).find(x => x.id === id)?.names;
section('H1・H9 名前は、出す時に見た物だけ');
{
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる'), id = F(D0, 'm0'), xid = `post-${D0}-x-e1`;
  await X.food(P, 'f1', D0, 0, 'ごはん');
  const r = await X.post(P, id, D0, { post: 'm0', text: '朝', pub: 'flow' });
  eq('H1: sn_put の返事の鍵と中身', [Object.keys(r).sort(), r.pub, r.pubn, r.kept], [['kept', 'pub', 'pube', 'pubn'], 'flow', 1, false]);
  await X.food(P, 'f2', D0, 0, 'ないしょの食べ物');
  eq('H1: 出した後に足した食べ物の名前は、ほかの人に出ない', await namesFor(X, V, P, id), ['ごはん']);
  ok('H1: data.pubf には、名前そのものが入らない', Object.keys((await X.col(P, id)).data.pubf).join() === 'f1' && !JSON.stringify((await X.col(P, id)).data.pubf).includes('ごはん'));
  await X.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'ok' });
  await X.diary(P, D0, 'm0', '朝', 'flow');
  eq('H1: 保存し直すと、足した名前も出る', await namesFor(X, V, P, id), ['ごはん', 'ないしょの食べ物']);
  let row = (await X.admin('sn_admin_list')).wait.find(x => x.who === P.who && x.id === id);
  ok('H9: 文が同じでも、出す名前が増えたら、見回りに edited で上がる', row && row.edited === true, row);
  await X.admin('sn_admin_rule', { p_who: P.who, p_id: id, p_verdict: 'ok' });
  await X.food(P, 'f1', D0, 0, '宣伝 example.invalid');
  eq('H9: 出した後に名前を書きかえると、その名前は出ない', await namesFor(X, V, P, id), ['ないしょの食べ物']);
  const key = await X.call('kr_ai_make', { p_token: P.t });
  await X.as('service_role', '_kr_ai_put', { p_key: key, p_id: 'f2', p_day: D0, p_kind: 'food', p_data: { n: 'AIが書きかえた', m: 0 } });
  eq('H9: AI(受け口)が名前を書きかえても、出ない', await namesFor(X, V, P, id), []);
  await X.put(P, id, D0, 'note', { post: 'm0', text: '朝', at: '08:10', pub: 'flow', ...(await X.fresh(P, id)), pubf: { f1: await X.one(`select public._sn_nh('宣伝 example.invalid')`) } });
  eq('H9: kr_put で pubf を自分で作って送っても、使わない', await namesFor(X, V, P, id), []);
  await X.diary(P, D0, 'm0', '朝', 'flow');
  row = (await X.admin('sn_admin_list')).wait.find(x => x.who === P.who && x.id === id);
  ok('H9: 書きかえた名前は、保存し直すと出て、見回りに上がる', JSON.stringify(row && row.names) === '["宣伝 example.invalid","AIが書きかえた"]' && row.edited === true, row);
  await X.put(P, 'e1', D0, 'ex', { n: 'さんぽ' }); await X.post(P, xid, D0, { post: 'x:e1', text: '歩いた', pub: 'flow' });
  const before = await namesFor(X, V, P, xid);
  await X.put(P, 'e1', D0, 'ex', { n: '書きかえた運動' });
  eq('H9: 運動の名前も、書きかえると出ない', [before, await namesFor(X, V, P, xid)], [['さんぽ'], []]);
  /* 公開用の名前 */
  const rn = await X.call('sn_rename', { p_token: P.t, p_name: 'あたらしい' });
  const al = await X.admin('sn_admin_list');
  ok('H9: 公開用の名前を変えた人は、運営の一覧の renamed に出る', rn.name === 'あたらしい' && al.renamed.length === 1 && al.renamed[0].who === P.who && al.renamed[0].name === 'あたらしい', al.renamed);
  eq('H9: 見た印を付けると、renamed から外れる', [await X.admin('sn_admin_seen_name', { p_who: P.who }), (await X.admin('sn_admin_list')).renamed], [{ ok: true }, []]);
  eq('名前: 7日に1回(こえたら busy)。同じ名前を送るのは通る', [(await X.call('sn_rename', { p_token: P.t, p_name: 'また' })).ERR, (await X.call('sn_rename', { p_token: P.t, p_name: 'あたらしい' })).name], ['busy', 'あたらしい']);
  await X.call('sn_leave', { p_token: P.t });
  eq('名前: やめて入り直して変える、もできない', (await X.call('sn_join', { p_token: P.t, p_name: 'また', p_agree: true })).ERR, 'busy');
  await X.db.exec(`update public.sn_member set renamed_at = now() - interval '8 days' where id = '${P.who}'`);
  ok('名前: 7日たてば変えられて、また renamed に出る', (await X.call('sn_join', { p_token: P.t, p_name: 'また', p_agree: true })).name === 'また' && (await X.admin('sn_admin_list')).renamed.length === 1);
  await X.db.close();
}

section('自己紹介');
{
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる'), O = await X.person('ほか');
  const bio = (who, t) => X.call('sn_bio', { p_token: who.t, p_bio: t }), seen = async v => (await X.page(v, P.who)).person?.bio;
  const renamed = async () => (await X.admin('sn_admin_list')).renamed;
  eq('自己紹介: はじめは空。運営の一覧にも出ない', [await seen(V), await renamed()], ['', []]);
  eq('自己紹介: そろえる(空の行・制御文字を落とす、空白をまとめる)', (await bio(P, '  朝型です。  よろしく\r\n\n\u2028夜は\u0007軽く ')).bio, '朝型です。 よろしく\n夜は軽く');
  eq('自己紹介: 行は sn_bio_lines まで', (await bio(P, '1\n2\n3\n4\n5\n6\n7')).bio, '1\n2\n3\n4\n5 6 7');
  eq('自己紹介: 81字は bad_bio。80字(絵文字入り)は通る', [(await bio(P, 'あ'.repeat(81))).ERR, Array.from((await bio(P, 'あ'.repeat(79) + '🍙')).bio).length], ['bad_bio', 80]);
  await bio(P, '自己紹介です');
  eq('自己紹介: ほかの人の人のページに出る', await seen(V), '自己紹介です');
  ok('自己紹介: 流れの返事には入らない', !JSON.stringify(await X.call('sn_flow', { p_token: V.t })).includes('自己紹介です'));
  let L = await renamed();
  ok('自己紹介: 変えた人は、運営の一覧の renamed に出る', L.length === 1 && L[0].who === P.who && L[0].bio === '自己紹介です' && L[0].name === 'ぬし', L);
  await X.admin('sn_admin_seen_name', { p_who: P.who });
  await bio(P, '自己紹介です');
  eq('自己紹介: 見た印の後、同じ文を送り直しても出ない', await renamed(), []);
  await sleep(5); await bio(P, '書きなおし');
  ok('自己紹介: 書き直すと、また出る(名前とちがい、日の間かくは無い)', (await renamed())[0]?.bio === '書きなおし', await renamed());
  ok('自己紹介: 書き直しは、名前の 7日に1回を使わない', (await X.call('sn_rename', { p_token: P.t, p_name: 'ぬし2' })).name === 'ぬし2');
  await X.admin('sn_admin_seen_name', { p_who: P.who }); await sleep(5);
  eq('自己紹介: 空にすると消える。消しただけでは、一覧に出ない', [(await bio(P, '')).bio, await seen(V), await renamed()], ['', '', []]);
  await bio(P, '自己紹介です');
  await X.diary(P, D0, 'm0', '朝', 'flow');
  eq('自己紹介: その人の日記を通報した人には、空。ほかの人には見える', [await X.call('sn_report', { p_token: V.t, p_who: P.who, p_id: F(D0, 'm0'), p_why: 'ad' }), await seen(V), await seen(O), await seen(P)], [{ ok: true }, '', '自己紹介です', '自己紹介です']);
  await X.call('sn_block', { p_token: O.t, p_who: P.who });
  eq('自己紹介: ブロックした間は、ページごと not_found', (await X.page(O, P.who)).ERR, 'not_found');
  await X.call('sn_leave', { p_token: P.t });
  eq('自己紹介: やめると消える。やめた後は not_member', [await X.one(`select bio from public.sn_member where id='${P.who}'`), (await bio(P, 'x')).ERR], ['', 'not_member']);
  await X.call('sn_join', { p_token: P.t, p_name: 'ぬし2', p_agree: true }); await bio(P, '消える前');
  await X.call('kr_delete', { p_token: P.t });
  eq('自己紹介: 保存先を消すと、名前と同じに空になる', await X.one(`select name || '|' || bio from public.sn_member where id='${P.who}'`), '|');
  await X.db.close();
}

section('顔の絵');
{
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる');
  const face = (who, f) => X.call('sn_face', { p_token: who.t, p_face: f }), seen = async () => (await X.page(V, P.who)).person?.face;
  const stored = () => X.one(`select face from public.sn_member where id='${P.who}'`);
  eq('顔の絵: はじめは空(名前の1字)', [(await X.call('sn_me', { p_token: P.t })).face, await seen()], ['', '']);
  eq('顔の絵: 一覧の値は通る。自分の返事と、人のページに出る', [(await face(P, 'z:pink')).face, await seen()], ['z:pink', 'z:pink']);
  await X.diary(P, D0, 'm0', '朝', 'flow');
  eq('顔の絵: 流れの日記にも出る', (await X.call('sn_flow', { p_token: V.t })).items.filter(e => e.who === P.who).map(e => e.face), ['z:pink']);
  eq('顔の絵: 一覧に無い値・null は bad_face。今の値は変わらない', [(await face(P, 'z:red')).ERR, (await face(P, 'e:11')).ERR, (await face(P, '<b>')).ERR, (await face(P, null)).ERR, await stored()], ['bad_face', 'bad_face', 'bad_face', 'bad_face', 'z:pink']);
  eq('顔の絵: 空を送ると、名前の1字に戻る', [(await face(P, '')).face, (await face(P, 'e:10')).face], ['', 'e:10']);
  await X.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'stop' });
  eq('顔の絵: 止められた人は変えられない', [(await face(P, 'e:1')).ERR, await stored()], ['stopped', 'e:10']);
  await X.admin('sn_admin_rule', { p_who: P.who, p_id: null, p_verdict: 'restore' });
  await X.call('sn_leave', { p_token: P.t });
  eq('顔の絵: やめると消える。やめた後は not_member', [await stored(), (await face(P, 'e:1')).ERR], ['', 'not_member']);
  await X.call('sn_join', { p_token: P.t, p_name: 'ぬし', p_agree: true }); await face(P, 'z:blue');
  await X.call('kr_delete', { p_token: P.t });
  eq('顔の絵: 保存先を消すと空になる', await stored(), '');
  await X.db.close();
}

section('H2・H11 古い端末');
{
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる'), id = F(D0, 'm0');
  const data = (text, pub, more = {}) => ({ post: 'm0', text, at: '08:10', ...(pub ? { pub } : {}), ...more });
  const send = (d, extra) => X.call('sn_put', { p_token: P.t, p_id: id, p_day: D0, p_data: { ...d, ...extra }, p_names: [] });
  const r1 = await X.post(P, id, D0, data('朝', 'flow')), old = { pubn: r1.pubn, pube: r1.pube };
  const again = await send(data('朝', 'flow'), { pubn: 0, pube: r1.pube });
  ok('H2: はじめの送りが2回届いても、中身は同じで kept は false', again.pub === 'flow' && again.kept === false && again.pubn === 1, again);
  await X.diary(P, D0, 'm0', '朝', null);
  const s1 = await send(data('朝', 'flow'), old);
  ok('H2: 外した後、古い控えを持つ端末が送っても、出ない', s1.pub === null && s1.pubn === 2 && !(await X.has(V, P, id)), s1);
  ok('H2: 断った時も、data.pubn は今の版になる', (await X.col(P, id)).data.pubn === 2);
  await X.put(P, id, D0, 'note', data('朝', 'flow', old));
  eq('H2: kr_put で古い版を送っても、出ない', await pubOf(X, P, id), null);
  await X.put(P, id, D0, 'note', data('朝', 'flow'));
  eq('H2: 版の番号の無い送り(版119〜126の古い印)は、出ない', await pubOf(X, P, id), null);
  const a = await X.post(P, id, D0, data('朝\n病院の名前', 'flow')), stale = { pubn: a.pubn, pube: a.pube };
  ok('H11: (くらべ方の確かめ)新しい版なら、出せる', a.pub === 'flow', a);
  await X.diary(P, D0, 'm0', '朝', 'flow');
  const s2 = await send(data('朝\n病院の名前', 'flow'), stale);
  ok('H11: 1行消して保存した後、古い端末が送っても、消した文は戻らない。出たまま・kept:true', s2.pub === 'flow' && s2.kept === true && (await X.col(P, id)).data.text === '朝' && (await X.page(V, P.who)).find(x => x.id === id).text === '朝', s2);
  const s3 = await send(data('朝\n病院の名前', 'page'), stale);
  ok('H11: 古い端末でも「ページだけ」に狭くするのは通る。文は今のまま', s3.pub === 'page' && (await X.col(P, id)).data.text === '朝', s3);
  const s4 = await send(data('朝', 'flow'), { pubn: stale.pubn, pube: stale.pube });
  eq('H11: 古い端末は「ページだけ」を「流れ」に広げられない', s4.pub, 'page');
  await X.put(P, id, D0, 'note', data('朝'));
  eq('H2: 外すのは、版が古くても(無くても)いつでも通る', await pubOf(X, P, id), null);
  const b = await X.post(P, id, D0, data('朝', 'flow')), pre = { pubn: b.pubn, pube: b.pube };
  await X.call('kr_del', { p_token: P.t, p_id: id });
  eq('H2: 消した日記を、別の端末が作り直しても出ない', (await send(data('朝', 'flow'), pre)).pub, null);
  await X.call('kr_del', { p_token: P.t, p_id: id });
  const c1 = await send(data('書き直し', 'flow'), pre), c2 = await send(data('書き直し', 'flow'), { pubn: c1.pubn, pube: c1.pube });
  eq('H2: 消して同じ欄に書き直す → 1回目は断って今の版を返し、2回目で出る', [c1.pub, c2.pub], [null, 'flow']);
  /* 一度も出していない日記を消した後 */
  const id1 = F(D0, 'm1'), e = await X.fresh(P, id1);
  await X.diary(P, D0, 'm1', '昼', null); await X.call('kr_del', { p_token: P.t, p_id: id1 });
  eq('H2: 圏外で「出す」を押した端末より後に、消した → 出ない', (await X.call('sn_put', { p_token: P.t, p_id: id1, p_day: D0, p_data: { post: 'm1', text: '昼', pub: 'flow', ...e }, p_names: [] })).pub, null);
  const c3 = await X.post(P, id1, D0, { post: 'm1', text: '昼', pub: 'flow' });
  ok('H2: 消しただけの番号も、押し直せば出て、出た時刻は今', c3.pub === 'flow' && await X.one(`select (at > now() - interval '1 minute') from public.sn_out where space='${P.space}' and entry='${id1}'`) === true, c3);
  /* 参加の回 */
  const ep = (await X.call('sn_me', { p_token: P.t })).epoch, id2 = F(D0, 'm2');
  await X.call('sn_leave', { p_token: P.t });
  await sleep(5); await X.call('sn_join', { p_token: P.t, p_name: 'ぬし', p_agree: true });
  const s5 = await X.call('sn_put', { p_token: P.t, p_id: id2, p_day: D0, p_data: { post: 'm2', text: '前の参加の時の控え', pub: 'flow', pubn: 0, pube: ep }, p_names: [] });
  ok('H2: やめて入り直した後、前の回の控えは出ない', s5.pub === null && s5.pube !== ep, s5);
  eq('H2: 古い端末のやりとりの後も、点検は0', (await X.lineup())[0].filter(r => r.kind !== '知らせ' && Number(r.n) !== 0).map(r => `${r.tbl} ${r.what}=${r.n}`), []);
  await X.db.close();
}

section('H5・H8 変わった分の受け取り');
{
  const X = await world(), P = await X.person('ぬし');
  await X.db.exec(`insert into public.kr_entry (space, id, day, kind, data, pub, pub_at) select '${P.space}', 'post-x-' || g, current_date, 'note', '{"pub":"flow","text":"a"}'::jsonb, 'flow', now() from generate_series(1, 601) g`);
  const since = (await X.call('kr_pull', { p_token: P.t })).rev;
  await X.call('sn_leave', { p_token: P.t });
  const r = await X.call('kr_changes', { p_token: P.t, p_since: since });
  ok('H5: 同じ通し番号が500件をこえても、全部届く(more は false)', r.entries.length === 601 && r.more === false && r.upto === r.rev && r.entries.every(e => !('pub' in e.data)), [r.entries.length, r.more, r.upto, r.rev]);
  await X.db.exec(`insert into public.kr_gone (space, id, seq) select '${P.space}', 'g' || g, g from generate_series(1, 30000) g`);
  await X.put(P, 'del-me', D0, 'food', { n: 'a' }); await X.call('kr_del', { p_token: P.t, p_id: 'del-me' });
  eq('H8: 消した知らせが上限をこえたら、古い順にこえた分だけ捨てる', await X.q(`select count(*)::int as n, min(seq)::int as lo, (select gone_floor::int from public.kr_space where id='${P.space}') as fl from public.kr_gone where space='${P.space}'`), [{ n: 30000, lo: 2, fl: 1 }]);
  await X.db.close();
}

section('H10 通報の数え方');
{
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる'), id = F(D0, 'm0');
  await X.diary(P, D0, 'm0', '朝', 'flow');
  const rep2 = async (a, b, e = id) => { for (const p of [a, b]) await X.call('sn_report', { p_token: p.t, p_who: P.who, p_id: e, p_why: 'ad' }); };
  const n1 = await X.person('なし1', { clear: false }), n2 = await X.person('なし2', { clear: false });
  await rep2(n1, n2);
  ok('H10: 最初の3件が済んでいない2人の通報では、隠れない', await X.has(V, P, id));
  let row = (await X.admin('sn_admin_list')).wait.find(x => x.id === id);
  ok('H10: 運営の一覧に、通報した人(番号・名前・参加日・却下された数・数えたか)が出る', row && row.reporters.length === 2 && JSON.stringify(Object.keys(row.reporters[0]).sort()) === '["counted","joined_at","name","rejected","who"]' && row.reporters.every(x => x.counted === false && x.rejected === 0), row && row.reporters);
  const s1 = await X.person('やく1'), s2 = await X.person('やく2');
  for (const s of ['m1', 'm2', 'm3']) { await X.diary(P, D0, s, '昼 ' + s, 'flow'); await rep2(s1, s2, F(D0, s)); await X.admin('sn_admin_rule', { p_who: P.who, p_id: F(D0, s), p_verdict: 'ok' }); }
  await X.diary(P, D1, 'm0', 'きのう', 'flow'); await rep2(s1, s2, F(D1, 'm0'));
  ok('H10: 却下が3件ある2人の通報では、隠れなくなる', await X.has(V, P, F(D1, 'm0')));
  row = (await X.admin('sn_admin_list')).wait.find(x => x.id === F(D1, 'm0'));
  ok('H10: 運営には、却下された数が出る。一覧には通報として上がる', row && row.reporters.every(x => x.rejected === 3 && x.counted === false), row && row.reporters);
  const g1 = await X.person('よい1'), g2 = await X.person('よい2');
  await rep2(g1, g2, F(D1, 'm0'));
  ok('H10: 却下の無い2人の通報なら、隠れる', !(await X.has(V, P, F(D1, 'm0'))));
  await X.db.close();
}

section('H12 見回りの行列');
{
  const X = await world(), Q = await X.person('ごみ', { clear: false }), Z = await X.person('ふつう', { clear: false }), slots = ['m0', 'm1', 'm2', 'm3'];
  for (let i = 0; i < 4; i++) await X.diary(Q, D0, slots[i], 'ごみ ' + i, 'flow');
  eq('H12: 最初の3件が済む前の人は、1日に新しく出せるのは3件', await X.one(`select count(*)::int from public.kr_entry where space='${Q.space}' and pub is not null`), 3);
  for (const d of [D1, D2]) { await X.age(Q); for (let i = 0; i < 3; i++) await X.diary(Q, d, slots[i], 'ごみ', 'flow'); }
  await X.diary(Z, D0, 'm0', 'ふつうの人', 'flow');
  const al = await X.admin('sn_admin_list');
  ok('H12: 待ちの一覧は1人3件まで。ほかの人が埋もれない。counts.first は切る前の数', al.wait.filter(x => x.who === Q.who).length === 3 && al.wait.some(x => x.who === Z.who) && al.counts.first === 10, [al.wait.length, al.counts]);
  const id = F(D2, 'm2'), V = await X.person('みる');
  await X.call('sn_report', { p_token: V.t, p_who: Q.who, p_id: id, p_why: 'ad' });
  ok('H12: 通報の付いた日記は、3件の外でも出る', (await X.admin('sn_admin_list')).wait.some(x => x.id === id && x.who === Q.who));
  await X.db.close();
}

section('H7 保存先を消した人');
{
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる'), r1 = await X.person('つう1'), r2 = await X.person('つう2'), id = F(D0, 'm0');
  await X.diary(P, D0, 'm0', '朝', 'flow');
  for (const p of [r1, r2]) await X.call('sn_report', { p_token: p.t, p_who: P.who, p_id: id, p_why: 'ad' });
  for (const p of [r1, r2]) await X.call('kr_delete', { p_token: p.t });
  ok('H7: 通報した人が保存先を消しても、隠れた日記は戻らない', !(await X.has(V, P, id)));
  eq('H7: 人の行は残り、名前は空。通報も残る', await X.q(`select (select count(*)::int from public.sn_member where space is null and name = '' and state = 'left' and left_at is not null) as m, (select count(*)::int from public.sn_report) as r`), [{ m: 2, r: 2 }]);
  eq('H7: 運営は、消えた人も止められる(戻すと、やめた状態)', [await X.admin('sn_admin_rule', { p_who: r1.who, p_id: null, p_verdict: 'stop' }), await X.has(V, P, id)], [{ ok: true }, true]);
  await X.admin('sn_admin_rule', { p_who: r1.who, p_id: null, p_verdict: 'restore' });
  eq('H7: (restore)また数える', [await X.one(`select state from public.sn_member where id='${r1.who}'`), await X.has(V, P, id)], ['left', false]);
  await X.db.exec(`update public.sn_member set left_at = now() - interval '15 days' where space is null`);
  ok('H7: 消えた人の通報を数えるのは、14日まで', await X.has(V, P, id));
  const S = await X.person('とめ');
  await X.admin('sn_admin_rule', { p_who: S.who, p_id: null, p_verdict: 'stop' }); await X.call('kr_delete', { p_token: S.t });
  eq('H7: 止められた人が保存先を消しても、止められたまま残る', await X.one(`select state from public.sn_member where id='${S.who}'`), 'stopped');
  eq('H7: 消した人がいても、点検は0', (await X.lineup())[0].filter(r => r.kind !== '知らせ' && Number(r.n) !== 0).map(r => `${r.tbl} ${r.what}=${r.n}`), []);
  await X.db.close();
}

section('段2の残り:参加の条件・作り直し・書きこみの上限・3万件・保存先の印');
{
  const X = await world(), t = tokOf(700), j = () => X.call('sn_join', { p_token: t, p_name: 'はじめ', p_agree: true });
  await X.call('kr_create', { p_token: t });
  const sp = await X.one(`select id from public.kr_space where token_hash = public._kr_h('${t}')`);
  eq('参加: 作ったばかりの保存先 → early', (await j()).ERR, 'early');
  await X.db.exec(`update public.kr_space set created_at = now() - interval '4 days' where id='${sp}'`);
  for (const d of [D0, D1]) await X.call('kr_put', { p_token: t, p_id: 'f-' + d, p_day: d, p_kind: 'food', p_data: { n: 'a', m: 0 } });
  eq('参加: 記録が2日 → early', (await j()).ERR, 'early');
  await X.call('kr_put', { p_token: t, p_id: 'f-3', p_day: D2, p_kind: 'food', p_data: { n: 'a', m: 0 } });
  await X.db.exec(`insert into public.sn_member (space, name) select null, '' from generate_series(1, 50)`);
  eq('参加: 1日に50人をこえる → busy', (await j()).ERR, 'busy');
  await X.db.exec(`delete from public.sn_member`);
  const me = await j();
  ok('参加: 3日・記録3日で参加できる', me.member === true, me);
  /* 作り直し */
  const mark = (await X.call('kr_pull', { p_token: t })).mark;
  await X.call('kr_rotate', { p_token: t, p_new: tokOf(701) });
  const after = await X.call('sn_me', { p_token: tokOf(701) });
  ok('作り直し: 参加中の人は「止めた」になる。運営の restore で戻る', after.state === 'stopped' && (await X.admin('sn_admin_rule', { p_who: me.who, p_id: null, p_verdict: 'restore' })).ok === true && (await X.call('sn_me', { p_token: tokOf(701) })).state === 'on', after);
  const p2 = await X.call('kr_pull', { p_token: tokOf(701) }), ch = await X.call('kr_changes', { p_token: tokOf(701), p_since: 1 });
  ok('保存先の印: 作り直しても同じ。kr_changes にも入る。別の保存先はちがう', /^[0-9a-f]{32}$/.test(mark) && p2.mark === mark && ch.mark === mark && (await X.call('kr_create', { p_token: tokOf(702) })).mark !== mark, [mark, p2.mark, ch.mark]);
  /* 書きこみの上限 */
  const put = (id, n = 'a') => X.call('kr_put', { p_token: tokOf(701), p_id: id, p_day: D0, p_kind: 'food', p_data: { n } });
  await X.db.exec(`update public.kr_space set w_from = now(), w_n = 5000 where id='${sp}'`);
  eq('上限: 10分で5000回をこえる → busy(kr_put・kr_del)。何も変わらない', [(await put('over')).ERR, (await X.call('kr_del', { p_token: tokOf(701), p_id: 'f-3' })).ERR, await X.one(`select count(*)::int from public.kr_entry where space='${sp}' and (id='over' or id='f-3')`)], ['busy', 'busy', 1]);
  await X.db.exec(`update public.kr_space set w_from = now() - interval '11 minutes' where id='${sp}'`);
  eq('上限: 10分たつと通る', (await put('over'))?.ERR, undefined);
  /* 3万件 */
  await X.db.exec(`insert into public.kr_entry (space, id, day, kind, data) select '${sp}', 'm' || g, current_date, 'food', '{}'::jsonb from generate_series(1, 30000) g`);
  eq('3万件: 今ある記録の直しは通る。新しい番号は full', [(await put('m1', 'b'))?.ERR, (await put('brand-new')).ERR], [undefined, 'full']);
  await X.db.close();
}

section('H15 もどす順番');
{
  const block = (file, name) => { const m = read(file).match(new RegExp(`/\\* ${name}\\n([\\s\\S]*?)\\n${name}ここまで \\*/`)); if (!m) throw new Error(name + ' が無い'); return m[1]; };
  const schemaFn = n => read('schema.sql').match(new RegExp(`create or replace function public\\.${n}\\([\\s\\S]*?\\$\\$;`))[0];
  /* 全部当てた後:その2はもどせない。アプリだけを kr_pull に戻しても、外すとやめるが効く */
  const X = await world(), P = await X.person('ぬし'), V = await X.person('みる'), id = F(D0, 'm0');
  let err = ''; try { await X.db.exec(block('draft_foundation.sql', '戻し2')); } catch (e) { err = e.message; }
  eq('H15: SNS を当てた後に「その2の戻し方」を流すと、sns_applied で止まる', err, 'sns_applied');
  await X.diary(P, D0, 'm0', '朝', 'flow'); const seen = await X.has(V, P, id);
  await X.put(P, id, D0, 'note', { post: 'm0', text: '朝' });
  ok('H15: 段8まで当てて、同期を kr_pull に戻しても、外すと流れから消える', seen && !(await X.has(V, P, id)) && !('pub' in (await X.call('kr_pull', { p_token: P.t })).entries.find(e => e.id === id).data));
  await X.diary(P, D0, 'm0', '朝', 'flow');
  eq('H15: やめるも効く', [await X.call('sn_leave', { p_token: P.t }), await X.one(`select count(*)::int from public.kr_entry where space='${P.space}' and pub is not null`)], [{ ok: true }, 0]);
  await X.db.close();
  /* SNS の前:その2 → その1 の順にもどす。消したID・前のIDは、もどした後も gone */
  const Y = await world(['draft_foundation.sql']), c = (fn, a) => Y.call(fn, a), [T1, T2, T3] = [tokOf(1), tokOf(2), tokOf(3)];
  await c('kr_create', { p_token: T1 }); await c('kr_delete', { p_token: T1 });
  await c('kr_create', { p_token: T2 }); await c('kr_rotate', { p_token: T2, p_new: T3 });
  await Y.db.exec(['begin;', block('draft_foundation.sql', '戻し2'), ...['_kr_state', '_kr_put', 'kr_del', 'kr_settings'].map(schemaFn), 'commit;'].join('\n'));
  const p1 = await c('kr_put', { p_token: T3, p_id: 'a', p_day: D0, p_kind: 'food', p_data: {} }), d1 = await c('kr_del', { p_token: T3, p_id: 'a' }), s1 = await c('kr_settings', { p_token: T3, p_settings: {} });
  ok('H15: その2をもどした後も、今のアプリの読み書きが通る。kr_changes は無い', ![p1, d1, s1].some(r => r && r.ERR) && !(await c('kr_pull', { p_token: T3 })).ERR && /does not exist/.test((await c('kr_changes', { p_token: T3, p_since: 0 })).ERR), [p1, d1, s1]);
  await Y.db.exec(block('draft_foundation.sql', '戻し1'));
  eq('H15: その1をもどした後も、消したID・前のIDは gone(kr_pull・kr_join・kr_put)', [(await c('kr_pull', { p_token: T1 })).ERR, (await c('kr_join', { p_token: T1 })).ERR, (await c('kr_join', { p_token: T2 })).ERR, (await c('kr_put', { p_token: T2, p_id: 'a', p_day: D0, p_kind: 'food', p_data: {} })).ERR], ['gone', 'gone', 'gone', 'gone']);
  ok('H15: ボタンの先の関数は無くなり、今ある人は kr_join で開ける', /does not exist/.test((await c('kr_delete', { p_token: T3 })).ERR) && !(await c('kr_join', { p_token: T3 })).ERR);
  await Y.db.close();
}

section('確かめ待ち 切');
{
  const X = await world(true, { review: false }), d0 = await X.day(0);
  ok('切: 下書きの初めの値は 0', await X.one(`select public._kr_lim('sn_review')`) === 0);
  const N = await X.person('あたら', { clear: false, days: 0 }), V = await X.person('みる', { clear: false }), W2 = await X.person('みる2', { clear: false });
  eq('切: 参加した人は cleared:true', (await X.call('sn_me', { p_token: N.t })).cleared, true);
  await X.food(N, 'f0', d0, 0); await X.diary(N, d0, 'm0', '朝', 'flow'); await X.food(N, 'f1', d0, 1); await X.diary(N, d0, 'm1', '昼', 'flow');
  await X.food(N, 'f2', d0, 2); await X.diary(N, d0, 'm2', '夕', 'flow'); await X.food(N, 'f3', d0, 3); await X.diary(N, d0, 'm3', '間', 'flow');
  const id = `post-${d0}-m0`, mine = (await X.page(N)).filter(x => x.pub === 'flow');
  ok('切: 新しい人の日記も、出したらすぐ流れに出る。本人の state は out', (await X.flow(V)).filter(x => x.who === N.who).length === 4 && mine.length === 4 && mine.every(x => x.state === 'out'), mine.map(x => x.state));
  const al = await X.admin('sn_admin_list');
  ok('切: 運営の一覧に、確かめ待ちは並ばない', al.wait.length === 0 && al.counts.first === 0, al.counts);
  await X.db.exec(`update public.sn_member set joined_at = now() - interval '10 days' where id in ('${V.who}', '${W2.who}')`);
  for (const p of [V, W2]) await X.call('sn_report', { p_token: p.t, p_who: N.who, p_id: id, p_why: 'ad' });
  ok('切: 参加7日以上の2人の通報で、先に隠れる(確かめが無くても数える)', (await X.page(N)).find(x => x.id === id).state === 'hidden' && (await X.admin('sn_admin_list')).wait.some(x => x.id === id));
  await X.db.close();
}

section('人とつながる(10-6):人をさがす・フォロワー・フォローの知らせ');
{
  const X = await world(true, { review: false }), d0 = await X.day(0), id0 = `post-${d0}-m0`;
  const lose = { goal: 'lose', pace: '', tags: [] };
  const P1 = await X.person('いち', { type: lose }), P2 = await X.person('に', { type: lose }), P3 = await X.person('さん', { type: { goal: 'muscle', pace: '', tags: [] } }),
    P4 = await X.person('よん'), P5 = await X.person('ご', { type: lose }), P6 = await X.person('ろく', { join: false });
  for (const p of [P1, P2, P3, P4, P5]) await X.food(p, 'f0', d0, 0);
  await X.food(P4, 'fold', await X.day(100), 0);                                     // よん は、ずっと前から記録している
  for (const p of [P1, P2, P3, P4]) await X.diary(p, d0, 'm0', 'あさ', 'flow');        // ご は、流れに何も出していない
  const sug = async p => { const r = await X.call('sn_suggest', { p_token: p.t }); return r.ERR ? r : r.items.map(x => [x.name, x.why]); };
  const me = async p => X.call('sn_me', { p_token: p.t }), ppl = async p => X.call('sn_people', { p_token: p.t });
  const s1 = await X.call('sn_suggest', { p_token: P1.t });
  eq('さがす: 目的が同じ → 同じころ始めた → 最近書いた、の順。自分と、流れに出していない人は出ない', s1.items.map(x => [x.name, x.why]), [['に', 'type'], ['さん', 'start'], ['よん', 'recent']]);
  eq('さがす: 人の行の鍵', Object.keys(s1.items[0]).sort(), ['face', 'following', 'name', 'nth', 'type', 'who', 'why']);
  ok('さがす: 記録◯日目が付く。保存先の番号は出ない', s1.items.every(x => x.nth >= 1 && x.following === false) && !JSON.stringify(s1).includes(P2.space), s1.items.map(x => x.nth));
  eq('さがす: 目的を選んでいない人には、type の理由が付かない', (await sug(P4)).map(x => x[1]).includes('type'), false);
  eq('さがす: 参加していない人 → not_member', [(await X.call('sn_suggest', { p_token: P6.t })).ERR, (await X.call('sn_seen', { p_token: P6.t })).ERR], ['not_member', 'not_member']);
  await X.call('sn_follow', { p_token: P1.t, p_who: P2.who });
  await X.call('sn_mute', { p_token: P1.t, p_who: P3.who });
  eq('さがす: フォロー中の人・非表示にした人は出ない', await sug(P1), [['よん', 'recent']]);
  await X.call('sn_mute', { p_token: P1.t, p_who: P3.who, p_on: false });
  await X.call('sn_block', { p_token: P4.t, p_who: P1.who });
  eq('さがす: ブロックされた相手は出ない(どちら向きも)', [await sug(P1), (await sug(P4)).some(x => x[0] === 'いち')], [[['さん', 'start']], false]);
  await X.call('sn_block', { p_token: P4.t, p_who: P1.who, p_on: false });
  await X.db.exec(`update public.kr_entry set pub_at = now() - interval '31 days' where space = '${P3.space}' and id = '${id0}'`);
  eq('さがす: 30日より前に出しただけの人は出ない', (await sug(P1)).some(x => x[0] === 'さん'), false);
  await X.db.exec(`update public.kr_entry set pub_at = now() where space = '${P3.space}' and id = '${id0}'`);
  await X.admin('sn_admin_rule', { p_who: P3.who, p_id: null, p_verdict: 'stop' });
  eq('さがす: 止められた人は出ない', (await sug(P1)).some(x => x[0] === 'さん'), false);
  await X.admin('sn_admin_rule', { p_who: P3.who, p_id: null, p_verdict: 'restore' });

  /* フォローの知らせ */
  eq('知らせ: フォローした側の人数', (await me(P1)).n, { follows: 1, followers: 0, got: 0 });
  const m2 = await me(P2);
  eq('知らせ: フォローされた側に、新しいフォロワーが1人(名前つき)', [m2.n, m2.news], [{ follows: 0, followers: 1, got: 0 }, { fol: 1, name: 'いち' }]);
  await X.call('sn_follow', { p_token: P3.t, p_who: P2.who });
  eq('知らせ: 2人目。名前は新しい方', (await me(P2)).news, { fol: 2, name: 'さん' });
  const pp = await ppl(P2);
  eq('一覧: フォロワーは新しい順。こちらがフォロー中かと、新しいかが付く', pp.followers, [{ who: P3.who, name: 'さん', face: '', following: false, fresh: true }, { who: P1.who, name: 'いち', face: '', following: false, fresh: true }]);
  eq('一覧: 読んだだけでは、知らせは消えない', (await me(P2)).news.fol, 2);
  const sn1 = await X.call('sn_seen', { p_token: P2.t }), sn2 = await X.call('sn_seen', { p_token: P2.t });
  eq('一覧: 開いた印(sn_seen)を2回送っても同じ。知らせが 0 になる', [sn1.news, sn2.news, sn1.member, sn1.n.followers], [{ fol: 0, name: '' }, { fol: 0, name: '' }, true, 2]);
  eq('一覧: 見た後は、新しいの札が付かない', (await ppl(P2)).followers.map(x => x.fresh), [false, false]);
  await X.call('sn_follow', { p_token: P2.t, p_who: P1.who });
  eq('一覧: 返すと、その行が「フォロー中」になる(たがいにフォロー)', (await ppl(P2)).followers.map(x => [x.name, x.following]), [['さん', false], ['いち', true]]);
  await X.call('sn_follow', { p_token: P4.t, p_who: P2.who });
  eq('知らせ: 見た後の、新しいフォローだけを数える', (await me(P2)).news, { fol: 1, name: 'よん' });
  await X.call('sn_follow', { p_token: P4.t, p_who: P2.who, p_on: false });
  eq('知らせ: 相手が見る前に外すと、知らせも消える', (await me(P2)).news, { fol: 0, name: '' });
  await X.call('sn_follow', { p_token: P4.t, p_who: P2.who });
  await X.call('sn_block', { p_token: P2.t, p_who: P4.who });
  eq('知らせ: ブロックすると、知らせ・一覧・人数から消える', [(await me(P2)).news.fol, (await ppl(P2)).followers.length, (await me(P2)).n.followers], [0, 2, 2]);
  await X.admin('sn_admin_rule', { p_who: P3.who, p_id: null, p_verdict: 'stop' });
  eq('知らせ: 止められた人は、フォロワーの一覧と人数に出ない', [(await ppl(P2)).followers.map(x => x.name), (await me(P2)).n.followers], [['いち'], 1]);
  await X.admin('sn_admin_rule', { p_who: P3.who, p_id: null, p_verdict: 'restore' });
  eq('知らせ: ほかの人の fol_seen_at は動かない(自分の行だけ)', await X.one(`select count(*)::int from public.sn_member where fol_seen_at is not null`), 1);

  /* 気持ちをくれた人 */
  await X.call('sn_react', { p_token: P1.t, p_who: P2.who, p_id: id0, p_em: 'joy' });
  await X.call('sn_react', { p_token: P3.t, p_who: P2.who, p_id: id0, p_gb: 1 });
  const fe = await ppl(P2);
  eq('気持ち: くれた人が出る(絵と、こちらがフォロー中か)。グーだけの人は出ない', [fe.feels, (await me(P2)).n.got], [[{ who: P1.who, name: 'いち', face: '', following: true, em: 'joy' }], 1]);
  await X.call('sn_react', { p_token: P3.t, p_who: P2.who, p_id: id0, p_em: 'love' });
  eq('気持ち: 新しい順。1人1行', (await ppl(P2)).feels.map(x => [x.name, x.em]), [['さん', 'love'], ['いち', 'joy']]);
  ok('気持ち: グー・ブーは、返事のどこにも出ない', !/"gb"/.test(JSON.stringify(await ppl(P2))));
  await X.diary(P2, d0, 'm0', 'あさ', '');
  eq('気持ち: 日記を非公開にした間は、くれた人も数も返さない', [(await ppl(P2)).feels, (await me(P2)).n.got], [[], 0]);
  await X.diary(P2, d0, 'm0', 'あさ', 'flow');
  eq('気持ち: 公開に戻すと、また出る', [(await ppl(P2)).feels.length, (await me(P2)).n.got], [2, 2]);
  eq('形: sn_people の鍵', Object.keys(fe).sort(), ['blocks', 'feels', 'followers', 'follows', 'mutes']);
  ok('形: 返事に、保存先の番号・ID が出ない', ![P1, P2, P3].some(p => JSON.stringify([fe, m2, s1]).includes(p.space) || JSON.stringify([fe, m2, s1]).includes(p.t)));
  await X.db.close();
}

section('無かった食べ物を、知らせる(draft_foodreq.sql)');
{
  const X = await world(['draft_foodreq.sql']);
  const send = items => X.call('kr_foodreq_send', { p_items: items }), rows = async () => (await X.db.query('select word, people, searched, named from public.kr_foodreq order by key')).rows;
  const list = async () => X.as('authenticated', 'kr_foodreq_admin', undefined, await X.master());
  eq('知らせ: anon が送れる(IDは要らない)', await send([{ word: 'ヌヌもなか', kind: 'search' }, { word: 'ぬぬもなか', kind: 'name' }]), { ok: true });
  eq('知らせ: 1回の中の同じ言葉(かな・カナ)は1回', (await rows()).map(r => r.people), [1]);
  await send([{ word: ' ぬぬもなか ', kind: 'name' }]);
  eq('知らせ: 2人では、一覧に出ない', (await list()).items, []);
  await send([{ word: 'ぬぬもなか', kind: 'search' }]);
  const L = (await list()).items;
  ok('知らせ: 3人で一覧に出る', L.length === 1 && L[0].people === 3 && L[0].searched + L[0].named === 3, L);
  await send([{ word: 'a@example.com' }, { word: 'https://example.com' }, { word: '090-1234-5678' }, { word: 'あ' }, { word: '' }, 'x', null]);
  eq('知らせ: 個人の情報らしい物と、形のちがう物は入らない', (await rows()).length, 1);
  await send([{ word: 'ぬ'.repeat(99), kind: 'name' }]);
  ok('知らせ: 長い言葉は40字まで', (await rows()).every(r => r.word.length <= 40));
  ok('知らせ: 21件は断る', !!(await send(Array.from({ length: 21 }, (_, i) => ({ word: 'ぬぬ' + i })))).ERR);
  ok('知らせ: 配列でない物は断る', !!(await send({ word: 'ぬぬ' })).ERR);
  eq('知らせ: 列は、言葉と人数だけ(だれが・いつ、が無い)', (await X.db.query("select column_name from information_schema.columns where table_name='kr_foodreq' order by ordinal_position")).rows.map(r => r.column_name), ['key', 'word', 'people', 'searched', 'named']);
  ok('知らせ: 表は直に読めない', !!(await X.raw('anon', 'select * from public.kr_foodreq')).ERR && !!(await X.raw('authenticated', 'select * from public.kr_foodreq')).ERR);
  ok('知らせ: anon は一覧を呼べない', !!(await X.as('anon', 'kr_foodreq_admin')).ERR);
  eq('知らせ: 許可の無い人には ok:false', await X.as('authenticated', 'kr_foodreq_admin'), { ok: false });
  await X.db.close();
}

await W.db.close();
const sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\nサーバーの下書き(PGlite): 通った ${passed} / 流した ${passed + failed}(項目の種類 ${items.size})。${sec} 秒`);
if (W.speed) console.log(`参考(PGlite の速さ。本物とはちがう):出している日記 ${W.speed.total} 件で、流れ ${W.speed.ms1}ms・続き ${W.speed.ms2}ms・同じタイプ ${W.speed.ms3}ms・ページ ${W.speed.ms4}ms・運営の一覧 ${W.speed.ms5}ms`);
if (failed) { console.log('失敗:\n  ' + fails.join('\n  ')); process.exit(1); }
