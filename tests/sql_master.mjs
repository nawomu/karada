/* 本番に当てた下書き(server/draft_master.sql)を、手元の PostgreSQL(PGlite)に当てて確かめる。にせ物は tests/sql_draft.mjs の物を読む。外にはつながない。
   KARADA_PGLITE=〈PGlite を入れた場所〉 node tests/sql_master.mjs */
import fs from 'fs'; import path from 'path'; import assert from 'assert'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
if (!process.env.KARADA_PGLITE) { console.log('KARADA_PGLITE が無いので飛ばします'); process.exit(0); }
const ROOT = path.join(import.meta.dirname, '..'), SQL = path.join(ROOT, 'server/draft_face.sql'), req = createRequire(path.join(process.env.KARADA_PGLITE, 'package.json'));
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href);
const T = fs.readFileSync(path.join(ROOT, 'tests/sql_draft.mjs'), 'utf8'), pick = n => T.match(new RegExp('const ' + n + ' = `([\\s\\S]*?)`;'))[1], rd = f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
const db = new PGlite();
for (const s of [pick('FAKE'), rd('schema.sql'), pick('SCHEMA_WORDS'), rd('admin.sql'), rd('draft_foundation.sql'), rd('draft_sns.sql'), fs.readFileSync(SQL, 'utf8')]) await db.exec(s);
const as = async (role, sql, p = []) => { await db.exec('set role ' + role); try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); } };
const call = async (fn, ...a) => (await as('anon', `select public.${fn}(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`, a))[0].r, err = async f => { try { await f(); } catch (e) { return e.message; } return ''; };
const tok = c => c.repeat(48), img = n => 'data:image/jpeg;base64,/9j/' + String(n).padStart(200, 'A');
const mk = async (c, name) => { const r = await call('kr_create', tok(c)).catch(() => null); if (!r) throw new Error('kr_create'); await db.query('insert into public.sn_member (space,name) values (public._kr_sid($1),$2)', [tok(c), name]); return call('sn_me', tok(c)); }; // 参加の決まり(3日・3件)は sql_draft.mjs が見る
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

await db.exec(rd('draft_master.sql'));
for (const c of ['a','b']) await call('kr_create', tok(c));
ok(await call('kr_mine', tok('a')) === false); ok(await call('kr_mine', tok('z')) === false && await call('kr_mine', null) === false);
ok(/permission denied/.test(await err(() => as('anon', 'select public.kr_admin_master($1,true)', [tok('a')])))); ok(/permission denied/.test(await err(() => as('anon', 'select master from public.kr_space'))));
const adm = async (c, on) => (await as('authenticated', 'select public.kr_admin_master($1,$2) r', [tok(c), on]))[0].r;
ok((await adm('a', true)).ok === false && await call('kr_mine', tok('a')) === false, '運営でない人は付けられない');
await db.exec('create or replace function public._kr_is_master() returns boolean language sql as $$ select true $$');
ok((await adm('a', true)).n === 1); ok(await call('kr_mine', tok('a')) === true && await call('kr_mine', tok('b')) === false);
await call('kr_put', tok('a'), 'x1', '2026-12-31', 'food', JSON.stringify({n:'a'})); const pl = await call('kr_pull', tok('a'), null); ok(!JSON.stringify(pl).includes('master'), '同期の返事には出さない');
await call('kr_rotate', tok('a'), tok('c')); ok(await call('kr_mine', tok('c')) === true && await call('kr_mine', tok('a')) === false, 'IDを作り直しても残る');
ok((await adm('c', false)).n === 0 && await call('kr_mine', tok('c')) === false); ok(/no_space/.test(await err(() => adm('z', true))));
console.log(n + ' こ、全部よし');
