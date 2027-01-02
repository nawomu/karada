/* server/draft_conflict.sql(2台で同じ記録がぶつかった時の関数3つ。流れの図 4-8)を、手元の PostgreSQL(PGlite。メモリの中)で流して確かめる。本番にも、外にも、つながない。
   回し方・にせ物の中身・確かめられない事は tests/sql_draft.mjs の頭と同じ:KARADA_PGLITE=/tmp/pg node tests/sql_conflict.mjs */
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

const w=await world(); const SQL=read('draft_conflict.sql'); await w.db.exec(SQL);
const day=(await w.one("select to_char(current_date,'YYYY-MM-DD')"));let n=100;
const mk=async()=>{const k=tokOf(n++);await w.call('kr_join',{p_token:k});return k};
const pull=async k=>(await w.call('kr_pull',{p_token:k})); const row=(st,id)=>(st.entries||[]).find(e=>e.id===id);
const save=(k,id,d,b,kind='food',names)=>w.call('kr_save',{p_token:k,p_id:id,p_day:day,p_kind:kind,p_data:d,p_base:b,...(names?{p_names:names}:{})});
const drop=(k,id,b)=>w.call('kr_drop',{p_token:k,p_id:id,p_base:b});
{const k=await mk(),b0=(await pull(k)).rev;
 const r1=await save(k,'f1',{g:100},b0);ok('新しい記録は入り、番号が返る',r1.seq>b0,r1);
 const r2=await save(k,'f1',{g:110},r1.seq);ok('自分で続けて直しても、ぶつからない',r2.seq>r1.seq,r2);
 const A=(await pull(k)).rev,B=A; const a=await save(k,'f1',{g:200},A),b=await save(k,'f1',{g:50},B);
 ok('2台で直す:後の方は changed。今の中身が返る',a.seq&&b.c==='changed'&&b.now.data.g===200,b);eq('先の方が残っている',row(await pull(k),'f1').data.g,200);
 const rv=(await pull(k)).rev;await save(k,'f1',{g:50},B);eq('断った時は、番号も上がらない',(await pull(k)).rev,rv);
 const b2=await save(k,'f1',{g:50},b.now.seq);ok('「こちらを残す」は、返った番号で送れば入る',!!b2.seq,b2);
 const other=await save(k,'f2',{g:1},B);ok('ちがう記録は、じゃましない',!!other.seq,other);
 const c=(await pull(k)).rev;await drop(k,'f1',c);const d=await save(k,'f1',{g:9},c);eq('消した後に、もう1台が直す:gone',d.c,'gone');
 const e=await save(k,'f1',{g:9},d.seq);ok('「残す」を選ぶと、戻せる',!!e.seq,e);
 const f=await drop(k,'f1',c);eq('直した後に、もう1台が消す:changed',f.c,'changed');
 const g=(await pull(k)).rev;await drop(k,'f1',g);const h2=await drop(k,'f1',g);ok('2台とも消した時は、聞かない',!!h2.seq,h2);}
{const k=await mk(),b=(await pull(k)).rev,id='chat-'+day+'-0';
 const a=await save(k,id,{chat:true,text:'A',w:11},b,'note'),c=await save(k,id,{chat:true,text:'B',w:22},b,'note');
 ok('2台で同時に雑談:後の方に、別の雑談(w)がいると分かる',a.seq&&c.c==='changed'&&c.now.data.w===11,c);
 const m=await save(k,'chat-'+day+'-1',{chat:true,text:'B',w:22},b,'note');ok('空いている番号なら、そのまま入る=両方残る',!!m.seq,m);eq('雑談は2つ',(await pull(k)).entries.length,2);}
{const k=await mk(),b=(await pull(k)).rev;await w.call('kr_put',{p_token:k,p_id:'z',p_day:day,p_kind:'food',p_data:{g:1}});
 const r=await save(k,'z',{g:2},b);eq('古い版が書いた物とも、ぶつかりが分かる',r.c,'changed');
 const o=await w.call('kr_put',{p_token:k,p_id:'z',p_day:day,p_kind:'food',p_data:{g:3}});ok('古い版は今のまま:だまって上書きする',!(o&&o.ERR)&&row(await pull(k),'z').data.g===3);
 eq('番号がおかしい時は、受け取り直し',(await save(k,'z',{g:2},99999)).c,'pull');
 const key=await w.call('kr_ai_make',{p_token:k});const b3=(await pull(k)).rev;await w.as('service_role','_kr_ai_put',{p_key:key,p_id:'z',p_day:day,p_kind:'food',p_data:{g:7}});
 const q=await save(k,'z',{g:8},b3);ok('AIが直した物ともぶつかりが分かる',q.c==='changed'&&q.now.data.g===7,q);console.log('   AIが直した後の src =',q.now&&q.now.src);}
{const k=await mk();for(let i=0;i<30;i++){const d=await w.one(`select to_char(current_date-${i},'YYYY-MM-DD')`);for(let m=0;m<3;m++)await w.call('kr_put',{p_token:k,p_id:`j${i}-${m}`,p_day:d,p_kind:'food',p_data:{n:'a',kcal:100,meal:m}})}await w.db.exec("update public.kr_entry set created_at=now()-interval '40 days'; update public.kr_space set created_at=now()-interval '40 days'");const me=await w.call('sn_join',{p_token:k,p_name:'ためし',p_agree:true});const m2=await w.call('sn_me',{p_token:k});console.log('   参加の返事',JSON.stringify(me).slice(0,160));
 const ep=(m2&&m2.epoch)??(me&&me.epoch),id='chat-'+day+'-0',b=(await pull(k)).rev;
 const p=await save(k,id,{chat:true,text:'出した',w:1,at:'10:00',pub:'flow',pubn:0,pube:ep},b,'note',[]);ok('公開の日記も同じ入口で出せる',p.pub==='flow'&&!!p.seq,p);
 const v=(await pull(k)).rev,n1=row(await pull(k),id).data.pubn;const x=await save(k,id,{chat:true,text:'Bの直し',w:1,at:'10:00',pub:'flow',pubn:n1,pube:ep},v,'note',[]);
 const y=await save(k,id,{chat:true,text:'Aの新しい文',w:2,at:'11:00',pub:'flow',pubn:n1,pube:ep},v,'note',[]);ok('公開中を消して書き直した方も、だまって消えない(w がちがう)',x.seq&&y.c==='changed'&&y.now.data.w===1,y);}
{const r=await w.raw('anon',"select public._kr_clash(null,'a',1)");ok('中の関数は、外から呼べない',!!r.ERR,r);const z=await w.as('authenticated','kr_save',{p_token:tokOf(1),p_id:'a',p_day:day,p_kind:'food',p_data:{},p_base:0});ok('許していない役は呼べない',!!z.ERR,z);}
const un=SQL.match(/-- drop function.*/)[0].slice(3);await w.db.exec(un);ok('戻せる',true);
console.log('通った',passed,'落ちた',failed);
process.exit(failed ? 1 : 0);
